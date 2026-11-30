import type { BusEnvelope } from "@keywork-app/protocol";
import { describe, expect, it } from "vitest";
import { notSealedLine } from "./copy.ts";
import { workshopChangeOf } from "./port.ts";
import {
  closedWindow,
  costOf,
  displayLine,
  folderUrlOf,
  ledgerRoom,
  neighbourOf,
  newestThread,
  paneText,
  pickWorkshop,
  threadRows,
  threadStateOf,
  type WorkshopFacts,
  type WorkshopKeys,
} from "./rooms.ts";
import { refusalWords } from "./sealing.ts";
import {
  atMinutesBeforeNoon,
  bareWorkshop,
  noon,
  sealedDetail,
  sealedWorkshop,
  threadRow,
} from "./testing.ts";

const keys: WorkshopKeys = {
  start: "s",
  stop: "shift+s",
  display: "d",
  files: "f",
  terminal: "t",
  move: "m",
  next: "]",
  previous: "[",
};

const wrenThreads = [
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
];

const bareFacts: WorkshopFacts = {
  workshop: bareWorkshop,
  health: "up",
  watching: closedWindow,
  threads: wrenThreads,
  notSealed: notSealedLine({
    sealable: false,
    reason: refusalWords({
      code: "sbx-missing",
      error: "the sbx CLI is not installed on this node",
    }),
  }),
  keys,
  now: noon,
  offsetMinutes: 0,
};

const sealedFacts: WorkshopFacts = {
  workshop: sealedWorkshop,
  health: "up",
  watching: { phase: "watching", frame: { png: "AAAA", at: atMinutesBeforeNoon(0) } },
  threads: [],
  keys,
  now: noon,
  offsetMinutes: 0,
};

describe("the workshop as text", () => {
  it("renders the bare host workshop, limitations and all, as its golden", async () => {
    await expect(paneText(bareFacts)).toMatchFileSnapshot("./goldens/bare-host.txt");
  });

  it("renders a sealed workshop being watched as its golden", async () => {
    await expect(paneText(sealedFacts)).toMatchFileSnapshot("./goldens/sealed-watching.txt");
  });
});

describe("the display line", () => {
  it("says what the window shows in every phase", () => {
    expect(displayLine(bareFacts)).toBe("no display · a bare workshop has none");
    expect(displayLine({ ...sealedFacts, watching: closedWindow })).toBe(
      "d opens the window · view only",
    );
    expect(
      displayLine({
        ...sealedFacts,
        watching: closedWindow,
        workshop: { ...sealedWorkshop, state: "stopped" },
      }),
    ).toBe("display dark while the workshop is stopped · s starts it");
    expect(displayLine({ ...sealedFacts, watching: { phase: "opening" } })).toBe(
      "opening the window",
    );
    expect(displayLine(sealedFacts)).toBe(
      "view only · a still picture every second or two, the last at 12:00 · it stays awake while you watch · d closes it",
    );
    expect(displayLine({ ...sealedFacts, watching: { phase: "ended", detail: undefined } })).toBe(
      "the display went away",
    );
    expect(
      displayLine({ ...sealedFacts, watching: { phase: "refused", error: "no Xvfb inside" } }),
    ).toBe("no display · no Xvfb inside");
  });
});

describe("disk and memory", () => {
  it("shows the last reading with its age, no memory while it rests, and says when it was never read", () => {
    const measuredAt = (at: string | null, memory: number | null) => ({
      ...sealedDetail,
      resources: {
        ...sealedDetail.resources,
        measured: {
          ...sealedDetail.resources.measured,
          memory: { usedBytes: memory, totalBytes: memory === null ? null : 4_294_967_296 },
          at,
        },
      },
    });
    const rows = (facts: WorkshopFacts) => {
      const room = ledgerRoom(facts);
      return room.kind === "table"
        ? room.rows.slice(0, 3).map((row) => `${row.label} ${row.value}`)
        : [];
    };
    expect(
      rows({ ...sealedFacts, health: "resting", detail: measuredAt(atMinutesBeforeNoon(4), null) }),
    ).toEqual([
      "disk 3.0 GB used of 20.0 GB",
      "memory none while it rests",
      "measured 4 minutes ago",
    ]);
    expect(
      rows({ ...sealedFacts, detail: measuredAt(atMinutesBeforeNoon(0), 536_870_912) }),
    ).toEqual(["disk 3.0 GB used of 20.0 GB", "memory 512 MB used of 4.0 GB", "measured just now"]);
    expect(rows({ ...sealedFacts, detail: measuredAt(null, null) }).slice(0, 2)).toEqual([
      "disk not measured yet · it is read inside when it wakes and while it works",
      "memory not measured yet · it is read inside when it wakes and while it works",
    ]);
  });
});

describe("the creature's threads", () => {
  it("orders them needs-you, working, live, idle, newest first within a state", () => {
    const rows = threadRows(
      [
        ...wrenThreads,
        threadRow("t3", "nightly", "wren", {
          lastActivityAt: atMinutesBeforeNoon(50),
          waiting: { asks: 1, tools: ["bash"] },
        }),
        threadRow("t4", "tidy", "wren", { lastActivityAt: atMinutesBeforeNoon(1), live: true }),
      ],
      noon,
      0,
    );
    expect(rows.map((row) => `${row.id} ${row.state} ${row.time}`)).toEqual([
      "t3 needs you 11:10 (50m ago)",
      "t2 working 11:58",
      "t4 live 11:59",
      "t1 idle 11:35 (25m ago)",
    ]);
    expect(newestThread(wrenThreads)?.id).toBe("t2");
    expect(newestThread([])).toBeUndefined();
    expect(threadStateOf(threadRow("t", "x", "wren"))).toBe("idle");
  });

  it("sums the cost of the priced threads and admits when none is priced", () => {
    expect(costOf(wrenThreads)).toBe(420_000_000);
    expect(costOf([threadRow("t", "x", "wren")])).toBeUndefined();
  });
});

describe("choosing a workshop", () => {
  const both = [bareWorkshop, sealedWorkshop];

  it("takes the named creature's, else the first on the node", () => {
    expect(pickWorkshop(both, "tam")).toBe(sealedWorkshop);
    expect(pickWorkshop(both, undefined)).toBe(bareWorkshop);
    expect(pickWorkshop(both, "moss")).toBeUndefined();
  });

  it("walks the node's workshops in a ring", () => {
    expect(neighbourOf(both, bareWorkshop, 1)).toBe(sealedWorkshop);
    expect(neighbourOf(both, sealedWorkshop, 1)).toBe(bareWorkshop);
    expect(neighbourOf(both, bareWorkshop, -1)).toBe(sealedWorkshop);
    expect(neighbourOf([bareWorkshop], bareWorkshop, 1)).toBeUndefined();
  });
});

describe("the wire", () => {
  it("turns a host working directory into a file URL the OS can open", () => {
    expect(folderUrlOf(bareWorkshop.workdir)).toBe(
      "file:///C:/Users/keeper/.keywork/state/workshops/wren-0a1b2c/home",
    );
    expect(folderUrlOf("/home/keeper/.keywork/state/workshops/a b/home")).toBe(
      "file:///home/keeper/.keywork/state/workshops/a%20b/home",
    );
  });

  it("reads workshop.changed from the bus and nothing else", () => {
    const changed = {
      id: 9,
      ts: "t",
      sessionId: "",
      type: "workshop.changed",
      payload: { change: "started", workshop: sealedWorkshop },
    } as unknown as BusEnvelope;
    expect(workshopChangeOf(changed)).toEqual({ change: "started", workshop: sealedWorkshop });
    expect(workshopChangeOf({ ...changed, payload: { change: "started" } })).toBeUndefined();
    expect(workshopChangeOf({ type: "session.state", payload: {} })).toBeUndefined();
  });
});
