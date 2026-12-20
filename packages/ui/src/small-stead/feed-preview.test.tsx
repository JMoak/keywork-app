import "../panes/index.ts";
import type { FeedItem, FileSlice } from "@keywork-app/protocol";
import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFeedKeys } from "../feed/actions.ts";
import { createFeedActs } from "../feed/acts.ts";
import { createFeedCast } from "../feed/cast.ts";
import { feedItemsOf } from "../feed/index.ts";
import { FeedList } from "../feed/list.tsx";
import { feedPicks } from "../feed/picks.ts";
import { createFeedStore } from "../feed/store.ts";
import { feedEnvelope, feedItem, inState, servedFeed } from "../feed/testing.ts";
import { feedOf } from "../shell/memory-store-testing.ts";
import { keyworkNight, themeVariables } from "../theme/index.ts";
import { mixOklab } from "../theme/oklab.ts";
import { createFeedPreview } from "./feed-preview.ts";
import { panelFeedChords } from "./keys.ts";
import type { PreviewPress } from "./port.ts";

afterEach(cleanup);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const night = themeVariables(keyworkNight);
const bounds = { x: 12, y: 40, width: 360, height: 260 };
const ask = inState(
  feedItem("map", 1, { needs: { kind: "ask", callId: "w", tool: "write" } }),
  "needs-you",
  1,
);
const done = inState(
  feedItem("tests", 6, {
    set: {
      by: "engine",
      out: false,
      things: [
        { setting: null, standing: "planned", kind: "diff", ref: "tests.md", title: "tests.md" },
      ],
    },
  }),
  "delivered",
  6,
);

async function replay(size = 3, explorer = false, files = false) {
  const file = vi.fn(
    async (path: string): Promise<FileSlice> => ({
      path,
      bytes: 17,
      from: 0,
      to: 17,
      text: "Local test output",
      truncated: false,
      encoding: "utf-8",
    }),
  );
  let result: string | null = null;
  let resultRevision = 0;
  let resultPress!: (input: PreviewPress) => void;
  const served = servedFeed([
    ask,
    done,
    feedItem("pip", 5),
    feedItem("four", 4),
    feedItem("five", 3),
    feedItem("six", 2),
    { ...feedItem("seven", 0), seq: 7 },
  ]);
  const bus = feedOf();
  const keys = createFeedKeys();
  const answer = vi.fn(() => {
    throw new Error("the preview cannot authorize");
  });
  const keyboard = vi.fn(async () => ({ shown: true, holdsKeyboard: true, bounds }));
  const opens = vi.fn(async () => ({ panes: [], inside: [], arranged: undefined }));
  const open = vi.fn(async (id: string) => ({
    item: served.keep({
      ...done,
      id,
      seq: served.cursor() + 1,
      putAwayAt: served.posted.includes("put-away tests") ? done.stateAt : null,
    }),
    settings: [],
  }));
  const say = vi.fn();
  const openCommands = vi.fn();
  const [typing, setTyping] = createSignal(false);
  let preview!: ReturnType<typeof createFeedPreview>;
  let acts!: ReturnType<typeof createFeedActs>;
  let press!: (input: PreviewPress) => void;
  let scene = "",
    revision = 0;
  const screen = render(() => {
    const store = createFeedStore({
      client: {
        ...served.client,
        setOutFeedItem: open,
        takeInFeedItem: async () => ({
          item: served.keep({ ...done, seq: served.cursor() + 1 }),
          settings: [],
        }),
      },
      feed: bus,
    });
    acts = createFeedActs({
      store,
      picks: () => feedPicks,
      answering: {
        homeStore: answer,
        approveKey: () => "y",
        acceptGrants: async () => undefined,
        answerQuestion: async () => undefined,
      },
      setOutSet: opens,
      takeInSet: async () => ({ seats: [] }),
      bringSetForward: () => false,
      paneShowing: (id) =>
        id === "diff" ? { pane: id, spec: { kind: "diff" }, outside: true } : undefined,
      holdForAPress: () => () => {},
      keepOffTheRail: () => () => {},
    });
    const feed = feedItemsOf({ store, acts, picks: () => feedPicks, stands: () => "in-front" });
    const view = feed.view();
    const cast = createFeedCast({ creatures: async () => [] });
    preview = createFeedPreview({
      reader: { client: { file, session: vi.fn() }, workspace: "/work/app" },
      port: {
        keyboard,
        previewResult(value, n) {
          result = value;
          resultRevision = n ?? 0;
        },
        onResultPress(listener) {
          resultPress = listener;
          return () => {};
        },
        previewFeed(value, n) {
          scene = value ?? "";
          revision = n ?? 0;
        },
        onPreviewPress(listener) {
          press = listener;
          return () => {};
        },
      },
      keys,
      feed: () => feed,
      view: () => view,
      shown: () => true,
      openCommands,
      typing,
      size: () => size,
      from: () => ({ rect: bounds }),
      portrait: (name) => ({ name, skin: "beaver", seed: 1, hue: 4 }),
      colors: () => ({ read: (name) => night[name] ?? "", appearance: "dark", mix: mixOklab }),
      say,
    });
    preview.show(true, explorer, files);
    return (
      <FeedList
        feed={feed}
        view={view}
        items={view.items()}
        form="row"
        cast={cast}
        keys={keys}
        viewport={preview.viewport()}
        chordsOf={panelFeedChords}
        label="Feed"
        looked={false}
        reducedMotion={true}
        say={say}
      />
    );
  });
  await settle();
  const list = screen.container.querySelector(".kw-feed-items") as HTMLElement;
  return {
    preview,
    navigate: (key: string, ctrlKey = false) =>
      preview.handle(new KeyboardEvent("keydown", { key, ctrlKey })),
    openCommands,
    file,
    result: () => result,
    resultRevision: () => resultRevision,
    actResult: (token: number, revision = resultRevision) => resultPress({ token, revision }),
    takeIn: () => acts.takeIn(done.id, { rect: bounds }),
    keyboard,
    open,
    opens,
    answer,
    setTyping,
    keys,
    say,
    act: (token: number, n = revision) => press({ revision: n, token }),
    revision: () => revision,
    scene: () =>
      scene
        .split("\n")
        .filter((line) => line.startsWith("text "))
        .join("\n"),
    posted: served.posted,
    selected: () => list.querySelector("[data-cursor]")?.getAttribute("data-item"),
    key: (key: string, shiftKey = false) => fireEvent.keyDown(list, { key, shiftKey }),
    update: (item: FeedItem) => bus.push([feedEnvelope(item.seq, served.keep(item))]),
    rows: () => [...list.querySelectorAll("[data-item]")].map((n) => n.getAttribute("data-item")),
  };
}

describe("the native pane uses the small stead’s existing feed", () => {
  it("opens a separate preview only on demand and rejects a press from a previous read", async () => {
    const r = await replay(3, true, true);
    expect(r.file).not.toHaveBeenCalled();
    r.act(1);
    await settle();
    expect(r.scene()).toContain("Needs you");
    expect(r.result()).toBeNull();
    expect(r.file).not.toHaveBeenCalled();
    r.act(17);
    r.act(2);
    await settle();
    expect(r.selected()).toBe("tests");
    expect(r.scene()).toContain("Preview");
    expect(r.result()).toContain("Local test output");
    expect(r.open).not.toHaveBeenCalled();
    const revision = r.resultRevision();
    r.actResult(21);
    await settle();
    expect(r.file).toHaveBeenCalledTimes(2);
    r.actResult(18, revision);
    await settle();
    expect(r.open).not.toHaveBeenCalled();
    r.navigate("Escape");
    expect(r.result()).toBeNull();
    expect(r.selected()).toBe("tests");
    r.navigate("Enter");
    await settle();
    r.actResult(18);
    await settle();
    expect(r.open).toHaveBeenCalledExactlyOnceWith("tests");
    expect(r.answer).not.toHaveBeenCalled();
  });
  it("discards late reads after closure, falls back to details on failure and drops changed items", async () => {
    const r = await replay(3, true, true);
    let complete!: (file: FileSlice) => void;
    r.file.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    r.act(2);
    await settle();
    expect(r.result()).toContain("Loading");
    r.preview.resultEnded(false);
    complete({
      path: "tests.md",
      bytes: 4,
      from: 0,
      to: 4,
      truncated: false,
      encoding: "utf-8",
      text: "late",
    });
    await settle();
    r.actResult(18);
    expect(r.open).not.toHaveBeenCalled();
    expect(r.selected()).toBe("tests");
    r.navigate("Enter");
    await settle();
    r.preview.resultEnded(true);
    expect(r.scene()).toContain("Esc  Back");
    expect(r.scene()).toContain("tests.md");
    r.navigate("Escape");
    r.navigate("Enter");
    await settle();
    expect(r.result()).toContain("Local test output");
    r.update(inState(done, "needs-you", 8));
    await settle();
    expect(r.result()).toBeNull();
    expect(r.open).not.toHaveBeenCalled();
    expect(r.answer).not.toHaveBeenCalled();
  });
  it("searches display names and output paths, keeps the filtered cursor and separates inspecting from opening", async () => {
    const r = await replay(2, true);
    expect(r.navigate("f", true)).toBe(true);
    r.preview.type("ＯＳＫ tests.MD");
    expect(r.rows()).toEqual(["tests"]);
    r.navigate("Enter");
    expect(r.preview.editing()).toBe(false);
    expect(r.selected()).toBe("tests");
    expect(r.open).not.toHaveBeenCalled();
    r.navigate("Enter");
    expect(r.scene()).toContain("Back");
    expect(r.scene()).toContain("tests.md");
    const old = r.revision();
    r.navigate("x");
    r.navigate("Escape");
    r.act(18, old);
    expect(r.posted).toEqual([]);
    expect(r.preview.query()).toBe("ＯＳＫ tests.MD");
    expect(r.selected()).toBe("tests");
    r.act(1);
    await settle();
    expect(r.scene()).toContain("Back");
    expect(r.open).not.toHaveBeenCalled();
    r.navigate("Enter");
    await settle();
    expect(r.open).toHaveBeenCalledExactlyOnceWith("tests");
    expect(r.answer).not.toHaveBeenCalled();
  });
  it("keeps filtered paging, inspection and back on the same result without opening anything", async () => {
    const r = await replay(2, true);
    r.navigate("/");
    r.preview.type("work");
    r.navigate("Enter");
    const old = r.revision();
    r.act(5);
    expect(r.selected()).toBe("four");
    r.act(5, old);
    expect(r.selected()).toBe("four");
    r.navigate("ArrowRight");
    expect(r.scene()).toContain("work four");
    expect(r.scene()).toContain("Esc  Back");
    r.navigate("ArrowLeft");
    expect(r.selected()).toBe("four");
    expect(r.preview.query()).toBe("work");
    r.act(4);
    expect(r.selected()).toBe("map");
    expect(r.open).not.toHaveBeenCalled();
    expect(r.answer).not.toHaveBeenCalled();
  });
  it("accepts text only after the panel receives focus and drops stale search attempts", async () => {
    const r = await replay(3, true);
    const old = r.revision();
    r.act(5);
    r.act(15, old);
    expect(r.keyboard).not.toHaveBeenCalled();
    r.keyboard.mockResolvedValueOnce({ shown: true, holdsKeyboard: false, bounds });
    r.act(15);
    await settle();
    expect(r.preview.editing()).toBe(false);
    r.setTyping(true);
    expect(r.navigate("/")).toBe(false);
    r.act(15);
    r.setTyping(false);
    expect(r.keyboard).toHaveBeenCalledTimes(1);
    r.act(15);
    await settle();
    expect(r.preview.editing()).toBe(true);
    r.preview.type("no matches");
    expect(r.rows()).toEqual([]);
    r.navigate("Enter");
    expect(r.preview.editing()).toBe(true);
    r.navigate("Escape");
    expect(r.preview.query()).toBe("");
    expect(r.selected()).toBe("map");
    r.navigate("Enter");
    r.navigate("y");
    r.navigate("Enter");
    await settle();
    expect(r.answer).not.toHaveBeenCalled();
    expect(r.posted).toEqual([]);
  });
  it("retains separate live and History searches and leaves no filter after closing", async () => {
    const r = await replay(3, true);
    r.act(11);
    await settle();
    r.navigate("/");
    r.preview.type("pip");
    r.navigate("Enter");
    expect(r.rows()).toEqual(["pip"]);
    r.act(6);
    expect(r.rows()).toEqual(["tests"]);
    r.navigate("/");
    r.preview.type("absent");
    r.navigate("Escape");
    r.navigate("/");
    r.preview.type("md");
    r.navigate("Enter");
    r.act(6);
    expect(r.preview.query()).toBe("pip");
    r.act(6);
    expect(r.preview.query()).toBe("md");
    r.preview.show(false);
    expect(r.preview.query()).toBe("");
    expect(r.navigate("/")).toBe(false);
    expect(r.rows()).toContain("map");
  });
  it("opens only the console palette from a current Commands hit and leaves talk alone", async () => {
    const r = await replay();
    expect(r.scene()).toContain("Commands");
    const old = r.revision();
    r.setTyping(true);
    expect(r.scene()).not.toContain("Commands");
    r.act(14);
    r.setTyping(false);
    r.act(14, old);
    expect(r.openCommands).not.toHaveBeenCalled();
    r.act(14);
    expect(r.openCommands).toHaveBeenCalledTimes(1);
    expect(r.keyboard).not.toHaveBeenCalled();
    expect(r.answer).not.toHaveBeenCalled();
    expect(r.posted).toEqual([]);
  });
  it("sends one revision per admitted status or keyboard page change, keeping held items stable", async () => {
    const r = await replay();
    let before = r.revision();
    r.update(inState(done, "working", 8));
    await settle();
    expect(r.revision()).toBe(before + 1);
    r.preview.enter();
    before = r.revision();
    r.key("End");
    expect(r.selected()).toBe("seven");
    expect(r.revision()).toBe(before + 1);
    before = r.revision();
    r.update(inState(done, "delivered", 9));
    await settle();
    expect(r.revision()).toBe(before);
  });
  it("opens the delivered set once, keeps the cursor for subsequent actions and never answers a request", async () => {
    const r = await replay();
    expect(r.keyboard).not.toHaveBeenCalled();
    const old = r.revision();
    r.act(2);
    r.act(2);
    await settle();
    expect(r.open).toHaveBeenCalledExactlyOnceWith("tests");
    expect(r.opens).toHaveBeenCalledTimes(1);
    expect(r.selected()).toBe("tests");
    expect(r.scene()).toContain("J / K");
    r.key("j");
    expect(r.selected()).toBe("pip");
    r.key("k");
    r.key("x");
    await settle();
    expect(r.posted).toContain("put-away tests");
    expect(r.selected()).toBe("pip");
    r.act(2, old);
    r.act(1);
    await settle();
    expect(r.selected()).toBe("map");
    expect(r.answer).not.toHaveBeenCalled();
    expect(r.open).toHaveBeenCalledTimes(1);
  });
  it("walks across pages, jumps to a request and returns to a draft without resetting selection", async () => {
    const r = await replay();
    const draft = document.createElement("input");
    document.body.append(draft);
    try {
      draft.value = "unfinished";
      draft.focus();
      r.act(5);
      expect(r.scene()).toContain("4–6 of 7");
      expect(r.keyboard).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(draft);
      r.preview.enter();
      expect(r.selected()).toBe("four");
      r.key("j");
      r.key("Escape");
      expect(document.activeElement).toBe(draft);
      expect(draft.value).toBe("unfinished");
      r.preview.enter();
      expect(r.selected()).toBe("five");
      r.key("j");
      r.key("j");
      expect(r.selected()).toBe("seven");
      expect(r.scene()).toContain("work seven");
      r.key("F6", true);
      expect(r.selected()).toBe("map");
      expect(r.scene()).toContain("1–3 of 7");
      r.key("End");
      expect(r.selected()).toBe("seven");
      r.act(4);
      expect(r.selected()).toBe("four");
      r.key("Home");
      expect(r.selected()).toBe("map");
      r.key("F6");
      expect(r.keys.active()).toBe(false);
    } finally {
      draft.remove();
    }
  });
  it("pages beyond the first sixty retained updates in the small stead", async () => {
    const r = await replay();
    for (let seq = 8; seq <= 68; seq++) {
      const item = inState(feedItem(`past-${seq}`, seq), "delivered", seq);
      r.update({ ...item, putAwayAt: item.stateAt });
    }
    await settle();
    r.preview.enter();
    expect(r.scene()).toContain("History · 61");
    r.act(6);
    expect(r.scene()).toContain("1–3 of 61");
    r.key("End");
    expect(r.selected()).toBe("past-8");
    expect(r.scene()).toContain("61 of 61");
  });
  it("reopens history, protects filed rows and returns to the same active item", async () => {
    const r = await replay();
    r.preview.enter();
    r.key("j");
    r.key("x");
    await settle();
    expect(r.selected()).toBe("pip");
    expect(r.scene()).toContain("History");
    r.act(6);
    expect(r.selected()).toBe("tests");
    expect(r.rows()).toEqual(["tests"]);
    r.key("x");
    r.key("q");
    r.key("Enter");
    await settle();
    expect(r.open).toHaveBeenCalledExactlyOnceWith("tests");
    expect(r.posted.filter((line) => line.startsWith("put-away"))).toEqual(["put-away tests"]);
    r.key("Escape");
    expect(r.selected()).toBe("pip");
    expect(r.keys.active()).toBe(true);
    r.key("End");
    r.key("Enter");
    expect(r.selected()).toBe("tests");
    r.key("F6", true);
    expect(r.selected()).toBe("map");
  });
  it("lets a pointer browse past work and come back without requesting the keyboard", async () => {
    const r = await replay();
    r.preview.enter();
    r.key("j");
    r.key("x");
    await settle();
    r.key("Escape");
    r.act(6);
    expect(r.rows()).toEqual(["tests"]);
    r.act(6);
    expect(r.rows()).toEqual(["map", "pip", "four"]);
    expect(r.keyboard).not.toHaveBeenCalled();
  });
  it("reflects quiet and unquiet, and can revisit the same request after each action", async () => {
    const r = await replay();
    r.preview.enter();
    r.key("j");
    r.key("q");
    await settle();
    expect(r.scene()).toContain("Q  Unquiet");
    expect(r.selected()).toBe("tests");
    r.key("F6", true);
    expect(r.selected()).toBe("map");
    r.key("j");
    r.key("q");
    await settle();
    expect(r.scene()).toContain("Q  Quiet");
    r.key("F6", true);
    expect(r.selected()).toBe("map");
    expect(r.scene()).toContain("Review in panel");
    expect(r.answer).not.toHaveBeenCalled();
  });
  it("quiets, unquiets and files from the native row without opening or answering anything", async () => {
    const r = await replay();
    const before = r.revision();
    r.act(7);
    r.act(10);
    expect(r.keyboard).not.toHaveBeenCalled();
    r.act(8);
    await settle();
    expect(r.selected()).toBe("tests");
    expect(r.scene()).toContain("Q  Unquiet");
    r.act(11, before);
    r.act(8);
    await settle();
    expect(r.scene()).toContain("Q  Quiet");
    expect(r.posted).toEqual([]);
    r.act(11);
    await settle();
    expect(r.posted).toEqual(["put-away tests"]);
    expect(r.selected()).toBe("pip");
    r.act(6);
    r.act(7);
    r.act(10);
    await settle();
    expect(r.rows()).toEqual(["tests"]);
    expect(r.posted).toEqual(["put-away tests"]);
    expect(r.open).not.toHaveBeenCalled();
    expect(r.answer).not.toHaveBeenCalled();
  });
  it("offers one Undo only for windows just taken in and invalidates the previous offer", async () => {
    const r = await replay();
    r.update({
      ...done,
      seq: 8,
      set: {
        by: "engine",
        out: true,
        things: [
          {
            kind: "diff",
            setting: "diff",
            ref: "tests.md",
            title: null,
            standing: "out",
          },
        ],
      },
    });
    await settle();
    expect(await r.takeIn()).toEqual({ ok: true });
    expect(r.scene()).toContain("U  Undo");
    const n = r.revision();
    r.act(13);
    await settle();
    expect(r.scene()).not.toContain("U  Undo");
    r.act(13, n);
    r.act(13);
    await settle();
    expect(r.open).toHaveBeenCalledExactlyOnceWith("tests");
    expect(r.opens).toHaveBeenCalledTimes(1);
  });
  it("rejects native tools while typing, during focus refusal, or after a held row changes", async () => {
    const r = await replay();
    r.setTyping(true);
    r.act(11);
    r.setTyping(false);
    expect(r.keyboard).not.toHaveBeenCalled();
    r.keyboard.mockResolvedValueOnce({ shown: true, holdsKeyboard: false, bounds });
    r.act(11);
    await settle();
    expect(r.keys.active()).toBe(false);
    r.preview.enter();
    r.key("ArrowDown");
    const n = r.revision();
    r.act(11);
    r.update(inState(done, "needs-you", 9));
    await settle();
    expect(r.revision()).toBe(n);
    expect(r.posted).toEqual([]);
    expect(r.answer).not.toHaveBeenCalled();
  });
  it("pages by native page size even when only two rows fit below the town", async () => {
    const r = await replay(2);
    r.preview.enter();
    r.key("ArrowDown");
    r.key("PageDown");
    expect(r.selected()).toBe("five");
    expect(r.scene()).toContain("4–6 of 7");
    r.key("ArrowDown");
    expect(r.selected()).toBe("six");
    r.key("PageDown");
    expect(r.selected()).toBe("seven");
    r.key("PageUp");
    expect(r.selected()).toBe("four");
    r.key("PageUp");
    expect(r.selected()).toBe("map");
    r.key("Escape");
    expect(r.keys.active()).toBe(false);
  });
  it("leaves the result closed when Windows cannot give the panel the keyboard", async () => {
    const r = await replay();
    r.keyboard.mockResolvedValueOnce({ shown: true, holdsKeyboard: false, bounds });
    r.act(2);
    await settle();
    expect(r.keys.active()).toBe(false);
    expect(r.open).not.toHaveBeenCalled();
    r.act(2);
    await settle();
    expect(r.open).toHaveBeenCalledExactlyOnceWith("tests");
  });
  it("drops delayed input after a reorder or close and never takes over the talk line", async () => {
    const r = await replay();
    const first = r.revision();
    r.setTyping(true);
    r.act(2);
    r.setTyping(false);
    r.act(63);
    expect(r.keyboard).not.toHaveBeenCalled();
    r.act(2);
    r.update(inState(feedItem("new", 8), "needs-you", 8));
    await settle();
    expect(r.revision()).not.toBe(first);
    r.act(2, first);
    expect(r.open).not.toHaveBeenCalled();
    const next = r.revision();
    r.act(3);
    r.preview.show(false);
    r.preview.show(true);
    await settle();
    r.act(3, next);
    await settle();
    expect(r.open).not.toHaveBeenCalled();
    expect(r.keys.active()).toBe(false);
  });
  it("refuses even an unchanged frame when the store has advanced beyond a held visible item", async () => {
    const r = await replay();
    r.preview.enter();
    r.key("j");
    const n = r.revision();
    r.update(inState(done, "working", 9));
    r.act(2, n);
    await settle();
    expect(r.open).not.toHaveBeenCalled();
    expect(r.keyboard).not.toHaveBeenCalled();
  });
});
