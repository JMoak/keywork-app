import { beforeAll, describe, expect, it, vi } from "vitest";
import { type SmallSteadPort, smallSteadChannels } from "../main/small-stead/channels.ts";
import { hostChannels } from "../shared/channels.ts";
import { appPage, loadedOn } from "./page-testing.ts";

const exposed = new Map<string, unknown>();
const invoked: Array<[string, unknown[]]> = [];
const sent: Array<[string, unknown]> = [];
const watching = new Map<string, (event: unknown, data: unknown) => void>();

vi.mock("electron", () => ({
  contextBridge: {
    exposeInMainWorld: (name: string, api: unknown) => exposed.set(name, api),
  },
  ipcRenderer: {
    on: (channel: string, listener: (event: unknown, data: unknown) => void) =>
      watching.set(channel, listener),
    removeListener: (channel: string, listener: (event: unknown, data: unknown) => void) => {
      if (watching.get(channel) === listener) watching.delete(channel);
    },
    send: (channel: string, data: unknown) => sent.push([channel, data]),
    invoke: async (channel: string, ...payload: unknown[]) => {
      invoked.push([channel, payload]);
      return { saved: false, refused: "cancelled" };
    },
  },
}));

beforeAll(async () => {
  await loadedOn(appPage, () => import("./index.ts"));
});

describe("the preload bridge", () => {
  it("exposes exactly one host port and nothing else", () => {
    expect([...exposed.keys()]).toEqual(["keyworkHost"]);
  });

  it("keeps preview revisions together with the scene and relays only the press payload", () => {
    const { smallStead } = exposed.get("keyworkHost") as { smallStead: SmallSteadPort };
    const receive = vi.fn();
    const stop = smallStead.onPreviewPress?.(receive);
    smallStead.previewFeed?.("old");
    smallStead.previewFeed?.("new", 25);
    smallStead.previewFeed?.(null);
    expect(sent.filter(([channel]) => channel === smallSteadChannels.previewFeed)).toEqual([
      [smallSteadChannels.previewFeed, "old"],
      [smallSteadChannels.previewFeed, { scene: "new", revision: 25 }],
      [smallSteadChannels.previewFeed, null],
    ]);
    const press = { revision: 25, token: 4 };
    watching.get(smallSteadChannels.previewPress)?.({ sender: "private" }, press);
    stop?.();
    expect(watching.has(smallSteadChannels.previewPress)).toBe(false);
    expect(receive).toHaveBeenCalledExactlyOnceWith(press);
  });

  it("keeps result controls and drawing revisions independent of the feed", () => {
    const { smallStead } = exposed.get("keyworkHost") as { smallStead: SmallSteadPort };
    const onFeed = vi.fn();
    const onResult = vi.fn();
    const stopFeed = smallStead.onPreviewPress?.(onFeed);
    const stopResult = smallStead.onResultPress?.(onResult);
    smallStead.previewResult?.("file", 25);
    smallStead.previewResult?.(null);
    expect(sent.filter(([channel]) => channel === smallSteadChannels.previewResult)).toEqual([
      [smallSteadChannels.previewResult, { scene: "file", revision: 25 }],
      [smallSteadChannels.previewResult, null],
    ]);
    const press = { revision: 25, token: 4 };
    watching.get(smallSteadChannels.resultPress)?.({ sender: "private" }, press);
    expect(onResult).toHaveBeenCalledExactlyOnceWith(press);
    expect(onFeed).not.toHaveBeenCalled();
    stopResult?.();
    expect(watching.has(smallSteadChannels.resultPress)).toBe(false);
    watching.get(smallSteadChannels.previewPress)?.({}, press);
    expect(onFeed).toHaveBeenCalledExactlyOnceWith(press);
    stopFeed?.();
  });

  it("relays a save as one typed request, the text never split from its name", async () => {
    const host = exposed.get("keyworkHost") as {
      saveAs(name: string, text: string): Promise<unknown>;
    };
    await expect(host.saveAs("lights.html", "<html>")).resolves.toEqual({
      saved: false,
      refused: "cancelled",
    });
    expect(invoked).toEqual([
      [hostChannels.saveAs, [{ suggestedName: "lights.html", text: "<html>" }]],
    ]);
  });
});
