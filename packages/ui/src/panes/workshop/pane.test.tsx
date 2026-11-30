import type { BusEnvelope, SessionRow } from "@keywork-app/protocol";
import { cleanup, fireEvent, render, waitFor } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type CompanionController, createCompanionController } from "../../companion/floating.ts";
import { browserHost } from "../../host/browser.ts";
import type { HostPort, ServerRequestInit, ServerResponseHead } from "../../host/port.ts";
import { inertFeed, inertShellExtras } from "../../shell/trust-testing.ts";
import type { PaneSpecBase, ShellSeams } from "../registry.ts";
import { clockOffsetMinutes } from "../stead/habitat.ts";
import { raisedWord } from "./copy.ts";
import { detailEveryMs, healthEveryMs, type WorkshopSpec, workshopPane } from "./index.tsx";
import type { WorkshopRecord } from "./port.ts";
import {
  atMinutesBeforeNoon,
  bareDetail,
  bareWorkshop,
  healthOf,
  sealedDetail,
  sealedWorkshop,
  threadRow,
} from "./testing.ts";

afterEach(cleanup);

interface Answer {
  readonly status: number;
  readonly body?: unknown;
  readonly stream?: SseStream;
}

type Route = Answer | ((body: unknown) => Answer);

interface FakeServer {
  readonly serverFetch: HostPort["serverFetch"];
  readonly calls: string[];
  set(key: string, route: Route): void;
}

interface SseStream {
  readonly head: ServerResponseHead;
  push(text: string): void;
  end(): void;
  cancelled(): boolean;
}

function fakeServer(routes: Record<string, Route>): FakeServer {
  const table = new Map(Object.entries(routes));
  const calls: string[] = [];
  const serverFetch = async (
    _workspace: string,
    path: string,
    init: ServerRequestInit,
  ): Promise<ServerResponseHead> => {
    const key = `${init.method ?? "GET"} ${path}`;
    calls.push(key);
    const route = table.get(key);
    const answer =
      route === undefined
        ? { status: 404, body: { refused: "missing", error: `no route ${key}` } }
        : typeof route === "function"
          ? route(init.body === undefined ? undefined : JSON.parse(init.body))
          : route;
    return answer.stream?.head ?? jsonHead(answer);
  };
  return { serverFetch, calls, set: (key, route) => void table.set(key, route) };
}

function jsonHead(answer: Answer): ServerResponseHead {
  const chunks = [new TextEncoder().encode(JSON.stringify(answer.body ?? null))];
  return {
    status: answer.status,
    statusText: "",
    headers: [["content-type", "application/json"]],
    read: async () => chunks.shift(),
    cancel: () => undefined,
  };
}

function sseStream(status = 200): SseStream {
  const waiting: Array<(chunk: Uint8Array | undefined) => void> = [];
  const queued: Array<Uint8Array | undefined> = [];
  let cancelled = false;
  const hand = (chunk: Uint8Array | undefined): void => {
    const waiter = waiting.shift();
    if (waiter === undefined) queued.push(chunk);
    else waiter(chunk);
  };
  return {
    head: {
      status,
      statusText: "",
      headers: [["content-type", "text/event-stream; charset=utf-8"]],
      read: () =>
        new Promise((resolve) => {
          if (queued.length > 0) resolve(queued.shift());
          else waiting.push(resolve);
        }),
      cancel: () => {
        cancelled = true;
        hand(undefined);
      },
    },
    push: (text) => hand(new TextEncoder().encode(text)),
    end: () => hand(undefined),
    cancelled: () => cancelled,
  };
}

function fakeFeed() {
  const listeners = new Set<(envelopes: readonly BusEnvelope[]) => void>();
  return {
    feed: {
      ...inertFeed(),
      subscribe: (listener: (envelopes: readonly BusEnvelope[]) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    emit: (envelopes: readonly BusEnvelope[]): void => {
      for (const listener of [...listeners]) listener(envelopes);
    },
  };
}

const chordWords: Readonly<Record<string, string>> = {
  "workshop.start": "s",
  "workshop.stop": "shift+s",
  "workshop.display": "d",
  "workshop.files": "f",
  "workshop.terminal": "t",
  "workshop.raise": "r",
  "workshop.remove": "x",
  "workshop.next": "]",
  "workshop.previous": "[",
};

interface Harness {
  readonly shell: ShellSeams;
  readonly companion: CompanionController;
  readonly server: FakeServer;
  readonly opened: PaneSpecBase[];
  readonly rebound: PaneSpecBase[];
  readonly external: string[];
  emit(envelopes: readonly BusEnvelope[]): void;
}

function harness(server: FakeServer, summaries: readonly SessionRow[] = []): Harness {
  const feed = fakeFeed();
  const opened: PaneSpecBase[] = [];
  const rebound: PaneSpecBase[] = [];
  const external: string[] = [];
  const host = browserHost({ server: { url: "http://127.0.0.1:4770", token: "t" } });
  host.serverFetch = server.serverFetch;
  host.openExternal = async (url) => void external.push(url);
  const companion = createCompanionController();
  const shell: ShellSeams = {
    companion,
    store: {
      state: { summaries, projections: {}, loading: {}, gap: undefined, lost: undefined },
      summary: (id: string | undefined) => summaries.find((summary) => summary.id === id),
    } as unknown as ShellSeams["store"],
    keys: { chord: (action) => chordWords[action] ?? `ctrl+k ${action}`, leader: () => "ctrl+k" },
    sessions: { openSession: () => {}, newSession: async () => {}, startSession: async () => {} },
    host,
    workspace: "C:/work",
    currentSession: () => undefined,
    focusedPane: () => undefined,
    rebind: (_paneId, spec) => void rebound.push(spec),
    unseen: () => false,
    ...inertShellExtras({ feed: feed.feed, openPane: (spec) => void opened.push(spec) }),
  };
  return { shell, companion, server, opened, rebound, external, emit: feed.emit };
}

function mount(spec: WorkshopSpec, h: Harness) {
  let act: (action: string) => void = () => {};
  const view = render(() => (
    <workshopPane.component
      id="p1"
      spec={spec}
      focused={true}
      shell={h.shell}
      onAction={(handler) => {
        act = handler;
      }}
    />
  ));
  return { ...view, act: (action: string) => act(action) };
}

function servingWorkshops(records: readonly WorkshopRecord[]): FakeServer {
  const routes: Record<string, Route> = {
    "GET /workshops": { status: 200, body: { workshops: records } },
    "GET /doc": { status: 200, body: { paths: {} } },
  };
  for (const record of records) {
    routes[`GET /workshops/${record.id}/health`] = { status: 200, body: healthOf(record, "up") };
  }
  return fakeServer(routes);
}

function changed(change: string, workshop: WorkshopRecord): BusEnvelope {
  return {
    id: 1,
    ts: "t",
    sessionId: "",
    type: "workshop.changed",
    payload: { change, workshop },
  } as unknown as BusEnvelope;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const detailDoc = {
  paths: {
    "/workshops/{id}": { get: { operationId: "readWorkshop" } },
    "/workshops/{id}/exec": { post: { operationId: "execInWorkshop" } },
  },
};

const headText = (container: HTMLElement) =>
  container.querySelector(".kw-workshop-lead")?.textContent ?? "";
const noticeText = (container: HTMLElement) =>
  container.querySelector(".kw-ov-line")?.textContent ?? "";
const roomLines = (container: HTMLElement, room: string) =>
  [...container.querySelectorAll(`[data-room="${room}"] .kw-workshop-line`)].map(
    (line) => line.textContent,
  );
const elsewhereLines = (container: HTMLElement) =>
  [...container.querySelectorAll(".kw-workshop-elsewhere .kw-workshop-line")].map(
    (line) => line.textContent,
  );

const neighbourWorkshop: WorkshopRecord = {
  ...bareWorkshop,
  id: "bea-dc1057",
  creature: "bea",
  state: "stopped",
  workdir: "C:\\Users\\keeper\\.keywork\\node\\workshops\\bea-dc1057\\home",
  createdAt: "2026-11-05T06:21:41.700Z",
};

const wrenHome = { slug: "wren", workshop: bareWorkshop.id };
const tamHome = { slug: "tam", workshop: sealedWorkshop.id };

const limits = (container: HTMLElement) =>
  [...container.querySelectorAll(".kw-workshop-limit")].map((item) => item.textContent);

describe("the workshop pane", () => {
  it("shows a bare workshop plainly: what it lacks, why it is not sealed, and its health", async () => {
    const server = servingWorkshops([bareWorkshop]);
    server.set("GET /workshops/substrates", {
      status: 200,
      body: {
        substrates: [
          {
            kind: "sbx",
            supported: false,
            version: null,
            reason:
              "sbx 0.54.1 is not the qualified 0.45.1; qualify it and move the pin before workshops use it",
            code: "sbx-unqualified",
            installed: "0.54.1",
            qualified: "0.45.1",
            limitations: [],
          },
          { kind: "host", supported: true, version: null, reason: null, limitations: [] },
        ],
        preferred: "host",
      },
    });
    const h = harness(server);
    const { container } = mount({ kind: "workshop", creature: "wren" }, h);
    await waitFor(() => expect(headText(container)).toContain("· up ·"));
    expect(headText(container)).toBe(
      `bare workshop · running · up · raised ${raisedWord(bareWorkshop.createdAt, clockOffsetMinutes())}`,
    );
    await waitFor(() => expect(limits(container)).toHaveLength(3));
    expect(limits(container)).toEqual([
      "its commands run directly on this computer and can reach any address",
      "nothing holds its commands to its own folder",
      "not sealed: this engine seals with Docker Sandboxes 0.45.1, and 0.54.1 is installed",
    ]);
    expect(roomLines(container, "display")).toEqual(["no display · a bare workshop has none"]);
    expect(roomLines(container, "files")).toEqual([
      bareWorkshop.workdir,
      "f opens it in your file browser",
    ]);
    expect(roomLines(container, "network")).toEqual(["none · a bare workshop reaches any address"]);
    expect(roomLines(container, "brokers")).toEqual([
      "anthropic · its commands see placeholders, not the keys",
    ]);
    expect(container.querySelector('[data-room="disk and memory"]')?.textContent).toContain(
      "disknot reported by this node",
    );
    expect(container.querySelector(".kw-workshop")?.getAttribute("data-health")).toBe("up");
    expect(h.server.calls).toEqual([
      "GET /workshops",
      "GET /creatures",
      "GET /doc",
      "GET /workshops/substrates",
      "GET /workshops/wren-0a1b2c/health",
    ]);
    expect(workshopPane.adornments?.({ kind: "workshop", creature: "wren" }, h.shell)).toEqual({
      modeWord: "bare",
    });
  });

  it("starts and stops from its keys and follows workshop.changed from the feed", async () => {
    const stopped = { ...bareWorkshop, state: "stopped" as const };
    const server = servingWorkshops([stopped]);
    server.set("POST /workshops/wren-0a1b2c/start", { status: 200, body: bareWorkshop });
    server.set("POST /workshops/wren-0a1b2c/stop", { status: 200, body: stopped });
    const h = harness(server);
    const { container, act } = mount({ kind: "workshop", creature: "wren" }, h);
    await waitFor(() => expect(headText(container)).toContain("stopped"));
    act("workshop.start");
    await waitFor(() => expect(headText(container)).toContain("· running ·"));
    act("workshop.stop");
    await waitFor(() => expect(headText(container)).toContain("· stopped ·"));
    expect(h.server.calls).toContain("POST /workshops/wren-0a1b2c/start");
    expect(h.server.calls).toContain("POST /workshops/wren-0a1b2c/stop");
    h.emit([changed("created", sealedWorkshop)]);
    await settle();
    expect(container.querySelector(".kw-workshop-place")?.textContent).toBe(
      "1 of 2 on this node · ] next · [ previous",
    );
    act("workshop.next");
    expect(h.rebound.at(-1)).toEqual({ kind: "workshop", creature: "tam" });
    h.emit([changed("removed", stopped)]);
    await settle();
    expect(container.querySelector(".kw-empty")?.textContent).toBe(
      "No workshop for wren yet · raise one with r",
    );
  });

  it("says why a start was refused, in the node's words", async () => {
    const server = servingWorkshops([{ ...bareWorkshop, state: "stopped" }]);
    server.set("POST /workshops/wren-0a1b2c/start", {
      status: 502,
      body: {
        refused: "failed",
        error: "workshop wren-0a1b2c started but its setup script failed",
      },
    });
    const h = harness(server);
    const { container, act } = mount({ kind: "workshop", creature: "wren" }, h);
    await waitFor(() => expect(headText(container)).toContain("stopped"));
    act("workshop.start");
    await waitFor(() =>
      expect(noticeText(container)).toBe(
        "could not start it · workshop wren-0a1b2c started but its setup script failed",
      ),
    );
  });

  it("opens the window on a sealed display as a snapshot stream, shows watching, and closes it", async () => {
    const server = servingWorkshops([sealedWorkshop]);
    const stream = sseStream();
    server.set("GET /workshops/tam-9f8e7d/display", { status: 200, stream });
    const h = harness(server);
    const { container, act } = mount({ kind: "workshop", creature: "tam" }, h);
    await waitFor(() => expect(headText(container)).toContain("sealed workshop"));
    expect(roomLines(container, "display")).toEqual(["d opens the window · view only"]);
    act("workshop.display");
    await waitFor(() => expect(roomLines(container, "display")).toEqual(["opening the window"]));
    stream.push(": connected\n\n");
    stream.push(`event: frame\ndata: {"png":"AAAA","at":"${atMinutesBeforeNoon(0)}"}\n\n`);
    await waitFor(() =>
      expect(container.querySelector("img.kw-workshop-frame")?.getAttribute("src")).toBe(
        "data:image/png;base64,AAAA",
      ),
    );
    const line = container.querySelector('[data-room="display"] .kw-workshop-line');
    expect(line?.textContent).toMatch(
      /^view only · a still picture every second or two, the last at .* · it stays awake while you watch · d closes it$/,
    );
    expect(line?.getAttribute("data-tone")).toBe("live");
    fireEvent.click(line?.querySelector(".kw-workshop-press") as Element);
    await waitFor(() =>
      expect(roomLines(container, "display")).toEqual(["d opens the window · view only"]),
    );
    expect(stream.cancelled()).toBe(true);
    expect(container.querySelector("img.kw-workshop-frame")).toBeNull();
  });

  it("names a folder being shared in, brings a watched display back by itself, and says where it works and that it cannot commit", async () => {
    const server = servingWorkshops([sealedWorkshop]);
    server.set("GET /doc", { status: 200, body: detailDoc });
    server.set("GET /workshops/tam-9f8e7d", {
      status: 200,
      body: {
        ...sealedDetail,
        workspace: {
          access: "working-copy",
          path: "C:\\stead\\home",
          returns: "the node's sentence for builders",
          unshared: { code: "share-state", words: "the node's own words" },
          shares: [{ path: "C:\\work\\garden", inside: "/c/work/garden", readOnly: [".git"] }],
        },
      },
    });
    const streams = [sseStream(), sseStream()];
    let watched = 0;
    server.set("GET /workshops/tam-9f8e7d/display", () => {
      const stream = streams[watched] ?? sseStream();
      watched += 1;
      return { status: 200, stream };
    });
    const h = harness(server);
    const { container, act } = mount({ kind: "workshop", creature: "tam" }, h);
    await waitFor(() =>
      expect(roomLines(container, "files")).toEqual([
        "/home/agent/workspace inside the sealed workshop",
        "it starts empty, on a disk of its own",
        "besides its own disk, it works in garden in place, and nowhere else on this computer",
        "its .git is read-only to it: it cannot commit; its changes are yours to commit",
        "f lists what is in it",
      ]),
    );
    act("workshop.display");
    streams[0]?.push(`event: frame
data: {"png":"AAAA","at":"${atMinutesBeforeNoon(0)}"}

`);
    await waitFor(() => expect(container.querySelector("img.kw-workshop-frame")).not.toBeNull());
    const progress = () =>
      container.querySelector('.kw-workshop-note[data-tone="live"]')?.textContent;
    h.emit([
      {
        id: 3,
        ts: "t",
        sessionId: "",
        type: "workshop.raising",
        payload: {
          creature: "tam",
          substrate: "sbx",
          at: "2026-11-29T22:10:03.664Z",
          stage: "sharing",
          folder: "C:\\work\\garden",
        },
      } as unknown as BusEnvelope,
    ]);
    await waitFor(() =>
      expect(progress()).toBe("making its workshop again with garden shared in, its disk kept"),
    );
    streams[0]?.end();
    await waitFor(() =>
      expect(roomLines(container, "display")).toEqual(["d opens the window · view only"]),
    );
    h.emit([changed("shared", sealedWorkshop)]);
    await waitFor(() => expect(watched).toBe(2));
    expect(progress()).toBeUndefined();
    await waitFor(() => expect(roomLines(container, "display")).toEqual(["opening the window"]));
    h.emit([changed("unanswered", sealedWorkshop)]);
    await waitFor(() => expect(headText(container)).toContain("not responding"));
  });

  it("says what a sealed workshop may reach in plain words, folds the everyday hosts, and takes an answer back by key or pointer", async () => {
    const server = servingWorkshops([sealedWorkshop]);
    server.set("GET /doc", { status: 200, body: detailDoc });
    const egress = {
      ...sealedDetail.egress,
      rules: [],
      brokerHosts: [],
      everyday: [
        { host: "registry.npmjs.org", for: "npm packages" },
        { host: "github.com", for: "cloning and fetching code" },
      ],
      allowed: [
        {
          host: "raw.githubusercontent.com",
          sends: false,
          at: "2026-11-29T11:00:00.000Z",
          rules: ["r1"],
        },
        { host: "registry.npmjs.org", sends: true, at: "2026-11-29T11:10:00.000Z", rules: ["r2"] },
      ],
      refused: [{ host: "github.com", sends: true, at: "2026-11-29T11:20:00.000Z" }],
      asking: [{ host: "example.com", sends: false, since: "2026-11-29T11:30:00.000Z" }],
    };
    let reads = 0;
    server.set("GET /workshops/tam-9f8e7d", () => {
      reads += 1;
      return { status: 200, body: { ...sealedDetail, egress } };
    });
    const taken: string[] = [];
    const takeBack = (path: string) => () => {
      taken.push(path);
      return {
        status: 200,
        body: { ...sealedDetail, egress: { ...egress, allowed: [], refused: [] } },
      };
    };
    server.set(
      "DELETE /workshops/tam-9f8e7d/reach/registry.npmjs.org?only=send",
      takeBack("npm sending"),
    );
    server.set("DELETE /workshops/tam-9f8e7d/reach/github.com", takeBack("github"));
    const h = harness(server);
    const { container } = mount({ kind: "workshop", creature: "tam" }, h);
    await waitFor(() =>
      expect(roomLines(container, "network")).toEqual([
        "it reads packages and code from the everyday hosts, and sends to none of them unless you say so",
        "anything else it reaches for asks you once, at the porch",
        "what tam may reach, as you answered",
        "raw.githubusercontent.com · reads · you let it, 29 Novtake back 1",
        "registry.npmjs.org · reads and sends · you let it, 29 Novtake back 2take back sending shift+2",
        "github.com · sending kept refused, 29 Novforget 3",
        "example.com · asked you · the question is at the porch",
      ]),
    );
    const pane = container.querySelector(".kw-workshop") as HTMLElement;
    fireEvent.keyDown(pane, { key: "e", code: "KeyE" });
    await waitFor(() =>
      expect(roomLines(container, "network")).toContain("registry.npmjs.org · npm packages"),
    );
    fireEvent.keyDown(pane, { key: "@", code: "Digit2", shiftKey: true });
    await waitFor(() => expect(taken).toEqual(["npm sending"]));
    await waitFor(() =>
      expect(noticeText(container)).toBe(
        "sending to registry.npmjs.org is refused again; reading from it stays",
      ),
    );
    server.set("GET /workshops/tam-9f8e7d", { status: 200, body: { ...sealedDetail, egress } });
    h.emit([changed("reach", sealedWorkshop)]);
    await waitFor(() => expect(container.querySelectorAll("[data-reach]")).toHaveLength(4));
    const forget = [...container.querySelectorAll("[data-reach] .kw-key-act")].find((act) =>
      act.textContent?.includes("forget"),
    ) as HTMLElement;
    fireEvent.click(forget);
    await waitFor(() => expect(taken).toEqual(["npm sending", "github"]));
    expect(reads).toBeGreaterThan(0);
  });

  it("says when the display goes away and when the node refuses to stream it", async () => {
    const server = servingWorkshops([sealedWorkshop]);
    const stream = sseStream();
    server.set("GET /workshops/tam-9f8e7d/display", { status: 200, stream });
    const h = harness(server);
    const { container, act } = mount({ kind: "workshop", creature: "tam" }, h);
    await waitFor(() => expect(headText(container)).toContain("sealed workshop"));
    act("workshop.display");
    await settle();
    stream.push('event: ended\ndata: {"error":"Xvfb exited"}\n\n');
    await waitFor(() =>
      expect(roomLines(container, "display")).toEqual(["the display went away · Xvfb exited"]),
    );
    server.set("GET /workshops/tam-9f8e7d/display", {
      status: 503,
      body: { refused: "unavailable", error: "a sbx workshop has no display" },
    });
    act("workshop.display");
    await waitFor(() =>
      expect(roomLines(container, "display")).toEqual([
        "no display · a sbx workshop has no display",
      ]),
    );
  });

  it("opens a bare workshop's files in the file browser, and reads a sealed one's inside it", async () => {
    const server = servingWorkshops([bareWorkshop, sealedWorkshop]);
    server.set("GET /workshops/tam-9f8e7d/files?path=.", {
      status: 200,
      body: {
        workshop: "tam-9f8e7d",
        kind: "directory",
        path: "/home/agent/workspace",
        entries: [{ name: "note.md", kind: "file", sizeBytes: 56 }],
      },
    });
    server.set("GET /workshops/tam-9f8e7d/files?path=%2Fhome%2Fagent%2Fworkspace%2Fnote.md", {
      status: 200,
      body: {
        workshop: "tam-9f8e7d",
        kind: "file",
        path: "/home/agent/workspace/note.md",
        sizeBytes: 56,
        content: "written inside the sealed workshop",
      },
    });
    const h = harness(server);
    const bare = mount({ kind: "workshop", creature: "wren" }, h);
    await waitFor(() => expect(headText(bare.container)).toContain("bare workshop"));
    bare.act("workshop.files");
    await settle();
    expect(h.external).toEqual([
      "file:///C:/Users/keeper/.keywork/state/workshops/wren-0a1b2c/home",
    ]);
    bare.unmount();
    const sealed = mount({ kind: "workshop", creature: "tam" }, h);
    await waitFor(() => expect(headText(sealed.container)).toContain("sealed workshop"));
    expect(roomLines(sealed.container, "files")).toEqual([
      "/home/agent/workspace inside the sealed workshop",
      "f lists what is in it",
    ]);
    sealed.act("workshop.files");
    const entries = () =>
      [...sealed.container.querySelectorAll(".kw-workshop-entry")].map(
        (entry) => entry.textContent,
      );
    await waitFor(() => expect(entries()).toEqual(["note.md · 56 bytes"]));
    fireEvent.click(sealed.container.querySelector(".kw-workshop-entry") as Element);
    await waitFor(() =>
      expect(
        sealed.container.querySelector(".kw-workshop-files .kw-workshop-output")?.textContent,
      ).toBe("written inside the sealed workshop"),
    );
    expect(h.external).toHaveLength(1);
  });

  it("opens on a delivered file read inside the sealed workshop, as the pane first finds it", async () => {
    const server = servingWorkshops([sealedWorkshop]);
    server.set("GET /doc", { status: 200, body: detailDoc });
    server.set("GET /workshops/tam-9f8e7d", { status: 200, body: sealedDetail });
    server.set("GET /workshops/tam-9f8e7d/files?path=home-note.md", {
      status: 200,
      body: {
        workshop: "tam-9f8e7d",
        kind: "file",
        path: "/home/agent/workspace/home-note.md",
        sizeBytes: 10,
        content: "kept here",
      },
    });
    const { container } = mount(
      { kind: "workshop", creature: "tam", file: "home-note.md" },
      harness(server),
    );
    await waitFor(() =>
      expect(container.querySelector(".kw-workshop-files .kw-workshop-output")?.textContent).toBe(
        "kept here",
      ),
    );
    expect(container.querySelector(".kw-workshop-files-path")?.textContent).toBe(
      "/home/agent/workspace/home-note.md",
    );
  });

  it("lists the creature's threads in the workshop and mirrors the newest in a terminal pane", async () => {
    const rows = [
      threadRow("t1", "docs index", "wren", {
        lastActivityAt: atMinutesBeforeNoon(25),
        costNanos: 120_000_000,
      }),
      threadRow("t2", "fix the flaky trash test", "wren", {
        lastActivityAt: atMinutesBeforeNoon(2),
        working: true,
        live: true,
        costNanos: 300_000_000,
      }),
      threadRow("t3", "nightly", "tam", { working: true }),
    ];
    const h = harness(servingWorkshops([bareWorkshop]), rows);
    const { container, act } = mount({ kind: "workshop", creature: "wren" }, h);
    await waitFor(() => expect(headText(container)).toContain("bare workshop"));
    expect(roomLines(container, "terminal")).toEqual([
      "2 threads of wren in the workshop · t mirrors the newest bash",
    ]);
    expect(
      [...container.querySelectorAll(".kw-workshop-thread")].map(
        (row) => row.querySelector(".kw-workshop-thread-title")?.textContent,
      ),
    ).toEqual(["fix the flaky trash test", "docs index"]);
    expect(container.querySelector('[data-room="disk and memory"]')?.textContent).toContain(
      "threads2cost0.42 USD",
    );
    act("workshop.terminal");
    expect(h.opened).toEqual([{ kind: "terminal", mode: "mirror", sessionId: "t2" }]);
  });

  it("raises a workshop sealed when the node can and bare when it cannot, then binds to it", async () => {
    const server = servingWorkshops([]);
    const asked: unknown[] = [];
    server.set("POST /workshops", (body) => {
      asked.push(body);
      const spec = body as { substrate: string };
      return spec.substrate === "sbx"
        ? {
            status: 503,
            body: {
              refused: "unavailable",
              code: "no-substrate",
              kind: "sbx",
              error: "this node has no sbx substrate",
            },
          }
        : { status: 201, body: { ...bareWorkshop, state: "stopped" } };
    });
    server.set("GET /workshops/wren-0a1b2c/health", {
      status: 200,
      body: healthOf(bareWorkshop, "down"),
    });
    const h = harness(server);
    const { container, act } = mount({ kind: "workshop", creature: "wren" }, h);
    await waitFor(() =>
      expect(container.querySelector(".kw-empty")?.textContent).toBe(
        "No workshop for wren yet · raise one with r",
      ),
    );
    act("workshop.raise");
    await waitFor(() => expect(headText(container)).toContain("bare workshop · stopped · down"));
    expect(asked).toEqual([
      { creature: "wren", substrate: "sbx" },
      { creature: "wren", substrate: "host" },
    ]);
    expect(noticeText(container)).toBe(
      "raised a bare workshop for wren · wren-0a1b2c · not sealed: this engine cannot raise sealed workshops",
    );
    expect(h.rebound).toContainEqual({ kind: "workshop", creature: "wren" });
  });

  it("moves a bare creature into a sealed workshop: busy is no fault, the raise shows its stages, then it works on the same folder", async () => {
    const server = servingWorkshops([bareWorkshop]);
    const folder = "C:\\work\\app";
    server.set("GET /doc", { status: 200, body: detailDoc });
    server.set("GET /workshops/wren-0a1b2c", {
      status: 200,
      body: {
        ...bareDetail,
        workspace: { access: "direct", path: folder, returns: "in place", unshared: null },
      },
    });
    server.set("GET /workshops/substrates", {
      status: 200,
      body: {
        substrates: [
          { kind: "sbx", supported: true, version: "0.54.1", reason: null, code: null },
          { kind: "host", supported: true, version: null, reason: null, code: null },
        ],
        preferred: "sbx",
      },
    });
    const answering = sseStream();
    const moves: unknown[] = [];
    server.set("PUT /creatures/wren/workshop", (body) => {
      moves.push(body);
      return moves.length === 1
        ? { status: 409, body: { refused: "conflict", code: "busy", error: "wren is working" } }
        : { status: 200, stream: answering };
    });
    const moved: WorkshopRecord = { ...sealedWorkshop, id: "wren-5ea1ed", creature: "wren" };
    const raising = (stage: string): BusEnvelope =>
      ({
        id: 2,
        ts: "t",
        sessionId: "",
        type: "workshop.raising",
        payload: { creature: "wren", substrate: "sbx", at: "2026-11-29T20:45:33.400Z", stage },
      }) as unknown as BusEnvelope;
    const h = harness(server);
    const { container, act } = mount({ kind: "workshop", creature: "wren" }, h);
    await waitFor(() =>
      expect(roomLines(container, "network")).toContain("brokers reach api.anthropic.com"),
    );
    const askToMove = async () => {
      const act = await waitFor(() => {
        const found = [...container.querySelectorAll(".kw-workshop-act .kw-key-act")].find(
          (button) => button.textContent?.includes("move into a sealed workshop"),
        );
        expect(found).toBeDefined();
        return found as HTMLElement;
      });
      fireEvent.click(act);
      const question = container.querySelector('[data-tone="ask"]') as HTMLElement;
      expect(question.textContent).toContain(
        "it goes on working on the files in app, and nothing else on this computer stays in its reach",
      );
      fireEvent.keyDown(question, { key: "y" });
    };
    await askToMove();
    await waitFor(() =>
      expect(noticeText(container)).toBe(
        "it is in the middle of something · the move is here when it is done",
      ),
    );
    expect(container.querySelector('.kw-ov-line[data-tone="error"]')).toBeNull();
    await askToMove();
    await waitFor(() => expect(headText(container)).toBe("moving into a sealed workshop"));
    expect(container.querySelector('[data-tone="live"]')).toBeNull();
    h.emit([raising("building")]);
    await waitFor(() =>
      expect(container.querySelector('[data-tone="live"]')?.textContent).toBe(
        "building its workshop",
      ),
    );
    expect(container.querySelector(".kw-workshop-act")).toBeNull();
    h.emit([raising("sealing")]);
    await waitFor(() =>
      expect(container.querySelector('[data-tone="live"]')?.textContent).toBe("sealing it"),
    );
    expect(headText(container)).toBe("moving into a sealed workshop");
    h.emit([changed("created", { ...moved, state: "stopped" })]);
    await waitFor(() =>
      expect(container.querySelector('[data-tone="live"]')?.textContent).toBe("waking it"),
    );
    expect(headText(container)).toBe("moving into a sealed workshop");
    server.set("GET /workshops", { status: 200, body: { workshops: [moved] } });
    server.set(`GET /workshops/${moved.id}/health`, { status: 200, body: healthOf(moved, "up") });
    server.set(`GET /workshops/${moved.id}`, {
      status: 200,
      body: {
        ...sealedDetail,
        ...moved,
        workspace: {
          access: "shared",
          path: folder,
          returns: "in place: the workspace is shared into the microVM",
          unshared: null,
        },
      },
    });
    answering.push(JSON.stringify({ slug: "wren", workshop: moved.id }));
    answering.end();
    await waitFor(() =>
      expect(container.querySelector(".kw-workshop-note")?.textContent).toBe(
        "wren works in a sealed workshop now, on the same files in app; nothing else on this computer is in its reach",
      ),
    );
    expect(headText(container)).toMatch(/^sealed workshop · running · up · raised/);
    expect(container.querySelector('[data-tone="live"]')).toBeNull();
    expect(moves).toEqual([{ substrate: "sbx" }, { substrate: "sbx" }]);
    await waitFor(() =>
      expect(roomLines(container, "files")).toEqual([
        folder,
        "shared in place: it works on the files in app, and nothing else on this computer is in its reach",
        "f opens it in your file browser",
      ]),
    );
    act("workshop.files");
    await settle();
    expect(h.external).toEqual(["file:///C:/work/app"]);
  });

  it("removes the workshop after one question, keeping or wiping its disk", async () => {
    const server = servingWorkshops([bareWorkshop]);
    server.set("DELETE /workshops/wren-0a1b2c?keepDisk=true", {
      status: 200,
      body: { id: "wren-0a1b2c", keptDisk: true },
    });
    const h = harness(server);
    const { container, act } = mount({ kind: "workshop", creature: "wren" }, h);
    await waitFor(() => expect(headText(container)).toContain("bare workshop"));
    act("workshop.remove");
    const question = container.querySelector('.kw-ov-line[data-tone="ask"]') as HTMLElement;
    expect(question.textContent).toBe(
      "remove the workshop of wren? keeps its disk k wipes everything inside w not now esc",
    );
    fireEvent.keyDown(question, { key: "Escape" });
    expect(container.querySelector('.kw-ov-line[data-tone="ask"]')).toBeNull();
    act("workshop.remove");
    const notNow = [...container.querySelectorAll(".kw-workshop-question .kw-key-act")].find(
      (button) => button.textContent === "not now esc",
    );
    fireEvent.click(notNow as Element);
    expect(container.querySelector('.kw-ov-line[data-tone="ask"]')).toBeNull();
    expect(h.server.calls.some((call) => call.startsWith("DELETE"))).toBe(false);
    act("workshop.remove");
    fireEvent.keyDown(container.querySelector('.kw-ov-line[data-tone="ask"]') as Element, {
      key: "k",
    });
    await waitFor(() =>
      expect(noticeText(container)).toBe(
        "removed · its disk is kept under workshops-kept on the node",
      ),
    );
    expect(h.server.calls).toContain("DELETE /workshops/wren-0a1b2c?keepDisk=true");
    expect(container.querySelector(".kw-empty")?.textContent).toBe(
      "No workshop for wren yet · raise one with r",
    );
  });

  it("reads the detail a node serves: egress, refusals, disk and memory, and the terminal grant rule", async () => {
    const server = servingWorkshops([bareWorkshop]);
    server.set("GET /doc", { status: 200, body: detailDoc });
    server.set("GET /workshops/wren-0a1b2c", { status: 200, body: bareDetail });
    const h = harness(server);
    const { container, act } = mount({ kind: "workshop", creature: "wren" }, h);
    await waitFor(() =>
      expect(roomLines(container, "network")).toEqual([
        "none · a bare workshop reaches any address",
        "brokers reach api.anthropic.com",
      ]),
    );
    expect(roomLines(container, "refusals")).toEqual([
      expect.stringMatching(/^.* · typing refused: it would run directly on this computer$/),
    ]);
    const ledger = container.querySelector('[data-room="disk and memory"]')?.textContent ?? "";
    expect(ledger).toContain("disk1.5 GB used");
    expect(ledger).toContain("memoryshared with this computer");
    expect(roomLines(container, "terminal").at(-1)).toBe(
      "typing is off: in a bare workshop it would run directly on this computer",
    );
    act("workshop.terminal");
    expect(noticeText(container)).toBe("no thread of wren to mirror yet");
    expect(container.querySelector(".kw-ov-draft")).toBeNull();
    expect(h.opened).toEqual([]);
    expect(h.server.calls.filter((call) => call.startsWith("POST"))).toEqual([]);
  });

  it("reads health often and the detail seldom, so watching a sealed workshop never keeps it awake", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const detail = `/workshops/${sealedWorkshop.id}`;
      const server = servingWorkshops([sealedWorkshop]);
      server.set("GET /doc", { status: 200, body: detailDoc });
      server.set(`GET ${detail}`, { status: 200, body: sealedDetail });
      mount({ kind: "workshop", creature: "tam" }, harness(server));
      const reads = (path: string) => server.calls.filter((call) => call === `GET ${path}`).length;
      await waitFor(() => expect(reads(detail)).toBe(1));
      vi.advanceTimersByTime(3 * healthEveryMs);
      await settle();
      expect(reads(`${detail}/health`)).toBeGreaterThanOrEqual(4);
      expect(reads(detail)).toBe(1);
      server.set(`GET ${detail}/health`, {
        status: 200,
        body: healthOf(sealedWorkshop, "resting"),
      });
      vi.advanceTimersByTime(healthEveryMs);
      await waitFor(() => expect(reads(detail)).toBe(2));
      vi.advanceTimersByTime(detailEveryMs);
      await waitFor(() => expect(reads(detail)).toBe(3));
    } finally {
      vi.useRealTimers();
    }
  });

  it("types a command into a workshop whose node allows it, shows the run, and re-reads the log", async () => {
    const server = servingWorkshops([sealedWorkshop]);
    server.set("GET /doc", { status: 200, body: detailDoc });
    server.set("GET /workshops/tam-9f8e7d", { status: 200, body: sealedDetail });
    const typedIn: unknown[] = [];
    server.set("POST /workshops/tam-9f8e7d/exec", (body) => {
      typedIn.push(body);
      return {
        status: 200,
        body: {
          workshop: "tam-9f8e7d",
          code: 0,
          stdout: "home\nwork\n",
          stderr: "",
          timedOut: false,
        },
      };
    });
    const h = harness(server);
    const { container, act } = mount({ kind: "workshop", creature: "tam" }, h);
    await waitFor(() =>
      expect(roomLines(container, "terminal")).toEqual([
        "no thread of tam runs in the workshop yet · t types a command into it",
        expect.stringMatching(/^.* · pwd · exit 0$/),
      ]),
    );
    expect(roomLines(container, "network")).toEqual([
      "it reaches no host you have not let it reach",
      "anything else it reaches for asks you once, at the porch",
      "its own rules also let it reach registry.npmjs.org:443",
      "its model keys reach api.anthropic.com, openrouter.ai, and only through the seal",
    ]);
    expect(container.querySelector('[data-room="disk and memory"]')?.textContent).toContain(
      "disk3.0 GB used of 20.0 GBmemory512 MB used of 4.0 GB",
    );
    act("workshop.terminal");
    const input = container.querySelector(".kw-ov-draft input") as HTMLInputElement;
    expect(input.getAttribute("aria-label")).toBe("type a command for the workshop");
    fireEvent.input(input, { target: { value: "ls" } });
    fireEvent.submit(container.querySelector(".kw-ov-draft") as HTMLFormElement);
    await waitFor(() =>
      expect(container.querySelector(".kw-workshop-output")?.textContent).toBe(
        "$ ls\nhome\nwork\nexit 0",
      ),
    );
    expect(typedIn).toEqual([{ command: "ls" }]);
    expect(h.server.calls.filter((call) => call === "GET /workshops/tam-9f8e7d")).toHaveLength(2);
    expect(h.opened).toEqual([]);
  });

  it("never binds a bare summon to another stead's workshop", async () => {
    const server = servingWorkshops([neighbourWorkshop]);
    server.set("GET /creatures", {
      status: 200,
      body: { creatures: [{ slug: "osk", workshop: "osk-eb9e61" }] },
    });
    const h = harness(server);
    const { container } = mount({ kind: "workshop" }, h);
    await waitFor(() => expect(elsewhereLines(container)).toHaveLength(1));
    expect(container.textContent).toContain("No workshop yet · raise one with r");
    expect(h.rebound).toEqual([]);
  });

  it("shows another stead's workshop only when named, and walks this stead's alone", async () => {
    const server = servingWorkshops([neighbourWorkshop, bareWorkshop, sealedWorkshop]);
    server.set("GET /creatures", { status: 200, body: { creatures: [wrenHome, tamHome] } });
    const h = harness(server);
    const named = mount({ kind: "workshop", creature: "bea" }, h);
    await waitFor(() => expect(headText(named.container)).toContain("stopped"));
    expect(named.container.querySelector(".kw-workshop-place")).toBeNull();
    expect(elsewhereLines(named.container)).toEqual([]);
    named.unmount();
    const ours = mount({ kind: "workshop", creature: "tam" }, h);
    await waitFor(() => expect(headText(ours.container)).toContain("sealed workshop"));
    ours.act("workshop.next");
    expect(h.rebound).toEqual([{ kind: "workshop", creature: "wren" }]);
  });
});
