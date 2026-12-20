import { describe, expect, it, vi } from "vitest";
import { smallSteadChannels as channel, type PreviewPress } from "./channels.ts";
import { type PlacePreview, type SenderLike, startSmallStead } from "./service.ts";
import { type PanelWindowLike, panelFirstSize } from "./window.ts";

const bounds = { x: 0, y: 0, width: 1920, height: 1080 };
const reserved = { x: 972, y: 704, width: 560, height: 360 };
const resultReserved = { ...reserved, x: 400 };
const owner = { id: 1, isDestroyed: () => false };

function panel() {
  let at = { x: 0, y: 0, width: 360, height: 260 };
  let visible = false;
  let destroyed = false;
  let closed = () => {};
  const popup = vi.fn<PanelWindowLike["popup"]>();
  const window: PanelWindowLike = {
    contentsId: 3,
    getBounds: () => at,
    setBounds: vi.fn((next: typeof at) => {
      at = next;
    }),
    setBackgroundColor: vi.fn(),
    floatAbove: vi.fn(),
    fadeTo: async () => {},
    showInactive: () => {
      visible = true;
    },
    hide: () => {
      visible = false;
    },
    isVisible: () => visible,
    takeKeyboard: vi.fn(),
    yieldKeyboard: vi.fn(),
    isFocused: () => false,
    isDestroyed: () => destroyed,
    destroy: () => {
      destroyed = true;
      closed();
    },
    on: (event, listener) => {
      if (event === "closed") closed = listener;
    },
    popup,
  };
  return { window, popup };
}

function setup(room = true, previewOnShow = false, workspace = false) {
  let changed = () => {};
  const { window, popup } = panel();
  const opener = { ...owner, send: vi.fn() };
  type Listener = (sender: SenderLike, payload: unknown) => unknown;
  const listeners = new Map<string, Listener>();
  const register = (name: string, listener: Listener) => {
    listeners.set(name, listener);
  };
  const send = (name: string, payload: unknown, sender: SenderLike = opener) => {
    const handler = listeners.get(name);
    if (!handler) throw new Error(name);
    return handler(sender, payload);
  };
  const isConsole = vi.fn((sender: SenderLike) => sender.id === 1 || sender.id === 2);
  const result = vi.fn((...[ended, pressed, panel]: Parameters<PlacePreview>) => ({
    reserved: resultReserved,
    panel,
    update: vi.fn(),
    close: vi.fn(),
    ended,
    pressed,
  }));
  const opened = (index: number) => {
    const call = result.mock.results[index];
    if (call?.type !== "return") throw new Error("missing result window");
    return call.value;
  };
  const preview = vi.fn(
    (
      ended: (failed: boolean) => void,
      pressed: (press: PreviewPress) => void,
      panel: typeof bounds,
    ) => ({
      panel,
      visible: window.isVisible(),
      ...(workspace && { result }),
      reserved,
      update: vi.fn(),
      close: vi.fn(),
      ended,
      pressed,
    }),
  );
  const session = (index: number) => {
    const result = preview.mock.results[index];
    if (result?.type !== "return") throw new Error("missing preview");
    return result.value;
  };
  const service = startSmallStead({
    previewOnShow,
    preview: room ? preview : () => undefined,
    screen: {
      displays: () => [{ id: 1, bounds, workArea: bounds, scaleFactor: 1 }],
      cursor: () => undefined,
      onChange: (listener) => {
        changed = listener;
        return vi.fn();
      },
    },
    book: { read: async () => ({}), write: async () => {} },
    ipc: { handle: register, on: register, release: vi.fn() },
    isConsole,
    showConsole: vi.fn(),
    log: vi.fn(),
  });
  service.adopt(opener, window);
  const stand = (shown: boolean) => send(channel.stand, { shown, ...panelFirstSize });
  const menu = (sender?: SenderLike) =>
    send(channel.menu, { x: 2, y: 3, companion: true, large: false }, sender);
  const frame = (value: string | null | { scene: string; revision: number }, sender?: SenderLike) =>
    send(channel.previewFeed, value, sender);
  const toggle = () => {
    menu();
    const last = popup.mock.calls.at(-1);
    if (!last) throw new Error("missing panel menu");
    last[2]("preview");
  };
  return {
    opener,
    window,
    popup,
    preview,
    result,
    opened,
    resultFrame: (value: Parameters<typeof frame>[0], sender?: SenderLike) =>
      send(channel.previewResult, value, sender),
    service,
    menu,
    frame,
    stand,
    toggle,
    session,
    isConsole,
    displayChange: () => changed(),
    resize: () => send(channel.stand, { shown: true, width: panelFirstSize.width, height: 300 }),
    drag: (dx: number, dy: number) => send(channel.drag, { dx, dy }),
  };
}

describe("developer preview on panel arrival", () => {
  it("opens only on a visible arrival and ignores exits from an older turn", async () => {
    const { stand, preview, resize, drag, session } = setup(true, true);
    const cancelled = stand(true);
    await stand(false);
    await cancelled;
    expect(preview).not.toHaveBeenCalled();
    await stand(true);
    const first = session(0);
    expect(first.visible).toBe(true);
    await resize();
    drag(0, -10);
    await stand(true);
    expect(preview).toHaveBeenCalledOnce();
    await stand(false);
    expect(first.close).toHaveBeenCalledOnce();
    await stand(true);
    first.ended(true);
    await stand(false);
    await stand(true);
    expect(preview).toHaveBeenCalledTimes(3);
  });

  it.each(["menu", "native", "error"])(
    "honors %s dismissal until restart but keeps the menu available",
    async (how) => {
      const { stand, toggle, preview, session } = setup(true, true);
      await stand(true);
      if (how === "menu") toggle();
      else session(0).ended(how === "error");
      await stand(false);
      await stand(true);
      expect(preview).toHaveBeenCalledOnce();
      toggle();
      expect(preview).toHaveBeenCalledTimes(2);
      await stand(false);
      await stand(true);
      expect(preview).toHaveBeenCalledTimes(2);
    },
  );

  it("reports a lack of room once and still accepts explicit retries", async () => {
    const { stand, opener, toggle } = setup(false, true);
    const failures = () => opener.send.mock.calls.filter(([, event]) => event === "previewFailed");
    await stand(true);
    await stand(false);
    await stand(true);
    expect(failures()).toHaveLength(1);
    toggle();
    expect(failures()).toHaveLength(2);
  });
});

describe("a native result window beside the feed", () => {
  it("uses a second host for only the owning console and drops late events after replacement", async () => {
    const r = setup(true, true, true);
    const frame = { scene: "result", revision: 8 };
    r.resultFrame(frame);
    await r.stand(true);
    expect(r.opener.send).toHaveBeenCalledWith(channel.menuChose, "previewWorkspace");
    r.resultFrame(frame, { id: 2 });
    expect(r.result).not.toHaveBeenCalled();
    r.resultFrame(frame);
    const first = r.opened(0);
    expect(first.panel).toEqual(r.window.getBounds());
    expect(r.service.keptFree()).toEqual([first.panel, reserved, resultReserved]);
    expect(first.update).toHaveBeenCalledExactlyOnceWith("result", 8);
    expect(r.session(0).update).not.toHaveBeenCalled();
    r.resultFrame({ scene: "page 2", revision: 9 });
    expect(r.result).toHaveBeenCalledOnce();
    const press = { token: 6, revision: 9 };
    r.opener.send.mockClear();
    first.pressed(press);
    expect(r.opener.send).toHaveBeenCalledExactlyOnceWith(channel.resultPress, press);
    r.opener.send.mockClear();
    r.resultFrame(null);
    expect(first.close).toHaveBeenCalledOnce();
    r.resultFrame({ scene: "another", revision: 10 });
    first.ended(true);
    first.pressed(press);
    expect(r.opener.send).not.toHaveBeenCalled();
    expect(r.session(0).close).not.toHaveBeenCalled();
    r.opened(1).ended(false);
    expect(r.opener.send).toHaveBeenCalledExactlyOnceWith(channel.menuChose, "resultClosed");
    expect(r.service.keptFree()).toEqual([r.window.getBounds(), reserved]);
  });

  it("keeps the feed available when the result fails or the town moves into it", async () => {
    const r = setup(true, true, true);
    await r.stand(true);
    r.resultFrame("first");
    r.opened(0).ended(true);
    expect(r.opener.send).toHaveBeenCalledWith(channel.menuChose, "resultFailed");
    r.resultFrame("second");
    r.drag(-1000, 0);
    expect(r.opened(1).close).toHaveBeenCalledOnce();
    expect(r.opener.send).toHaveBeenCalledWith(channel.menuChose, "resultClosed");
    r.frame("another update");
    expect(r.session(0).update).toHaveBeenCalledExactlyOnceWith("another update");
    expect(r.session(0).close).not.toHaveBeenCalled();
  });

  it.each(["hide", "exit", "panel", "dispose"])(
    "releases both panes together on %s",
    async (how) => {
      const r = setup(true, true, true);
      await r.stand(true);
      r.resultFrame("first");
      const first = r.opened(0);
      if (how === "hide") await r.stand(false);
      else if (how === "exit") r.session(0).ended(false);
      else if (how === "panel") r.window.destroy();
      else r.service.dispose();
      expect(first.close).toHaveBeenCalledOnce();
      first.ended(true);
      expect(r.opener.send).not.toHaveBeenCalledWith(channel.menuChose, "resultFailed");
      r.resultFrame("late frame");
      expect(r.result).toHaveBeenCalledOnce();
    },
  );
});

describe("the native feed belongs to the visible small stead", () => {
  it("uses the panel's real position, reserves the feed and releases it on a display change", async () => {
    const { stand, window, session, toggle, service, displayChange, opener } = setup();
    await stand(true);
    toggle();
    const first = session(0);
    expect(first.panel).toEqual(window.getBounds());
    expect(service.keptFree()).toEqual([window.getBounds(), reserved]);
    displayChange();
    expect(first.close).toHaveBeenCalledOnce();
    expect(opener.send).toHaveBeenCalledWith(channel.menuChose, "previewClosed");
    expect(service.keptFree()).toEqual([window.getBounds()]);
  });

  it("retains a clear preview until the panel moves over it", async () => {
    const { stand, toggle, session, drag } = setup();
    await stand(true);
    toggle();
    drag(0, -10);
    expect(session(0).close).not.toHaveBeenCalled();
    drag(-25, 0);
    expect(session(0).close).toHaveBeenCalledOnce();
  });

  it("leaves the regular panel available when there is no room for a native feed", async () => {
    const { stand, window, toggle, service, opener } = setup(false);
    await stand(true);
    toggle();
    expect(opener.send).toHaveBeenCalledWith(channel.menuChose, "previewFailed");
    expect(opener.send).not.toHaveBeenCalledWith(channel.menuChose, "preview");
    expect(service.keptFree()).toEqual([window.getBounds()]);
    expect(window.isVisible()).toBe(true);
  });

  it("only its console can open, update or close the preview", async () => {
    const { popup, stand, menu, frame, toggle, session } = setup();
    menu();
    await stand(true);
    menu({ id: 2 });
    menu({ id: 3 });
    expect(popup).not.toHaveBeenCalled();
    toggle();
    expect(popup.mock.calls.at(-1)?.[0]).toContainEqual(
      expect.objectContaining({ label: "Show the feed window (preview)" }),
    );
    const first = session(0);
    frame("wrong console", { id: 2 });
    frame("panel", { id: 3 });
    frame(null, { id: 2 });
    frame("owner");
    expect(first.update.mock.calls).toEqual([["owner"]]);
    expect(first.close).not.toHaveBeenCalled();
    toggle();
    expect(popup.mock.calls.at(-1)?.[0]).toContainEqual(
      expect.objectContaining({ label: "Close the feed window" }),
    );
    frame("after close");
    expect(first.close).toHaveBeenCalledOnce();
    expect(first.update).toHaveBeenCalledOnce();
  });

  it("closes immediately on hide and ignores stale choices and process exits after reopening", async () => {
    const { opener, popup, preview, stand, menu, frame, toggle, session } = setup();
    await stand(true);
    menu();
    const stale = popup.mock.calls.at(-1)?.[2];
    if (!stale) throw new Error("menu did not open");
    toggle();
    const first = session(0);
    const hiding = stand(false);
    frame("during fade");
    expect(first.close).toHaveBeenCalledOnce();
    expect(opener.send).toHaveBeenCalledWith(channel.menuChose, "previewClosed");
    await hiding;
    frame("hidden");
    expect(first.update).not.toHaveBeenCalled();
    stale("preview");
    await stand(true);
    stale("preview");
    expect(preview).toHaveBeenCalledOnce();
    toggle();
    const second = session(1);
    first.ended(true);
    expect(opener.send).not.toHaveBeenCalledWith(channel.menuChose, "previewFailed");
    frame("new session");
    expect(second.update).toHaveBeenCalledWith("new session");
    second.ended(false);
    frame("after native dismissal");
    expect(second.update).toHaveBeenCalledOnce();
  });

  it("sends a native press only to the current authorized console of the visible session", async () => {
    const { opener, window, stand, frame, toggle, session, isConsole } = setup();
    await stand(true);
    toggle();
    const first = session(0);
    const press = { revision: 8, token: 3 };
    frame({ scene: "other", revision: 8 }, { id: 2 });
    frame({ scene: "owner", revision: 8 });
    expect(first.update).toHaveBeenCalledExactlyOnceWith("owner", 8);
    opener.send.mockClear();
    first.pressed(press);
    expect(opener.send).toHaveBeenCalledExactlyOnceWith(channel.previewPress, press);
    isConsole.mockReturnValueOnce(false);
    first.pressed(press);
    expect(opener.send).toHaveBeenCalledOnce();
    toggle();
    toggle();
    opener.send.mockClear();
    first.pressed(press);
    window.hide();
    session(1).pressed(press);
    expect(opener.send).not.toHaveBeenCalled();
  });

  it("releases each host once on panel closure or service disposal", async () => {
    const { opener, window, preview, stand, service, toggle, menu, session } = setup();
    await stand(true);
    toggle();
    const first = session(0);
    window.destroy();
    service.dispose();
    menu();
    expect(preview).toHaveBeenCalledOnce();
    expect(first.close).toHaveBeenCalledOnce();
    expect(opener.send).toHaveBeenCalledWith(channel.menuChose, "previewClosed");
  });
});
