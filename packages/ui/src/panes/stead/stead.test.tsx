import { emptyProjection, projectAll, type SessionProjection } from "@keywork-app/client";
import type {
  AnswerOutcome,
  AskScope,
  AskVerdict,
  BotSummary,
  BusEnvelope,
  CreatureLedgerEntry,
  CreatureSummary,
  DenyReason,
  PendingAsk,
  PermissionRule,
  SessionRow,
} from "@keywork-app/protocol";
import { cleanup, fireEvent, waitFor } from "@solidjs/testing-library";
import { createRoot, createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stripLine } from "../../chrome/needs-you-strip.tsx";
import { createCompanionController } from "../../companion/floating.ts";
import { keymapFromConfig } from "../../keys/index.ts";
import { answersNeverWait } from "../../page/ask-card-guard-testing.ts";
import { stopAskingWhy } from "../../page/ask-card-why.ts";
import { inertGarden, type MemoryStore } from "../../shell/memory-store.ts";
import { type ChoreWaiting, choreAcceptedLine, type NeedsYouItem } from "../../shell/needs-you.ts";
import {
  createNeedsYouQueue,
  createWaiting,
  type NeedsYouQueue,
} from "../../shell/needs-you-queue.ts";
import { decidedItem } from "../../shell/needs-you-testing.ts";
import { createSessionReads } from "../../shell/session-reads.ts";
import { morningTriage } from "../chores/testing.ts";
import { mountPane, overviewShell, settle } from "../overview/testing.tsx";
import type { ShellSeams } from "../registry.ts";
import { acceptHint, acceptsOnly, overturnHint, overturnsOnly } from "./copy.ts";
import { steadPane } from "./index.tsx";
import { projectOpenHere } from "./project-open-testing.ts";

answersNeverWait();

afterEach(() => {
  cleanup();
  stopAskingWhy("c1");
});

const keymap = keymapFromConfig();
const keys = {
  chord: (action: string) => keymap.describe(action) ?? action,
  leader: () => keymap.leader,
};

describe("the stead pane", () => {
  it("names a sky phase only when the town follows the clock", async () => {
    const { container, act } = mount(steadHarness({}));
    await settle();
    const head = () => container.querySelector(".kw-ov-head-lead")?.textContent;
    const clock = /· \d\d:\d\d$/;
    expect(head()).toMatch(clock);
    act("stead.light");
    expect(head()).toMatch(clock);
    act("stead.light");
    expect(head()).toMatch(clock);
    act("stead.light");
    expect(head()).toMatch(/· (night|dawn|day|dusk) \d\d:\d\d$/);
    act("stead.light");
    expect(head()).toMatch(clock);
  });

  it("offers a held chore's accept in the bubble ahead of a finished crate, by the companion's rule, and y accepts its grants", async () => {
    const posted: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "POST") {
          posted.push(`${init.method} ${String(input)} ${String(init.body)}`);
        }
        return new Response(JSON.stringify({ routine: morningTriage }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );
    try {
      const stead = steadHarness({
        summaries: [row("t1", "docs changes", "reviewer")],
        waiting: [heldChore],
      });
      const { container, act } = mount(stead);
      stead.emit([
        envelope(7, "t1", "turn.started", { userText: "go" }),
        envelope(8, "t1", "turn.completed", {
          message: { role: "assistant", parts: [{ type: "text", text: "the docs changed" }] },
        }),
      ]);
      await settle();
      const bubble = container.querySelector(".kw-stead-bubble");
      expect(bubble?.querySelector(".kw-stead-bubble-title")?.textContent).toBe(
        "reviewer · triage",
      );
      expect(bubble?.querySelector(".kw-stead-bubble-line")?.textContent).toBe(
        "asks to accept its grants",
      );
      expect(answers(container)).toEqual(["accept y"]);
      expect(lineText(container)).toBe(acceptHint("y"));
      act("stead.deny");
      expect(lineText(container)).toBe(acceptsOnly("y"));
      expect(posted).toEqual([]);
      act("stead.approve");
      await waitFor(() => expect(lineText(container)).toBe(choreAcceptedLine("triage")));
      expect(posted).toEqual([
        'POST http://127.0.0.1:4770/creatures/reviewer/routines/triage/accept {"digest":"3f9c1a2b"}',
      ]);
      fireEvent.click(bubble?.querySelector(".kw-stead-bubble-open") as Element);
      expect(stead.panes).toEqual(["chores"]);
      expect(stead.opened).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("stands the creature at the porch for a decision made in the keeper's name, and x overturns it through the route", async () => {
    const decided = decidedItem("r7", {
      workspace: "C:/work",
      creature: "reviewer",
      sessionId: "t1",
      since: "2026-11-06T09:00:00.000Z",
    });
    const stead = steadHarness({
      summaries: [row("t1", "rename the ledger", "reviewer")],
      waiting: [decided],
    });
    const { container, act } = mount(stead);
    await settle();
    const bubble = container.querySelector(".kw-stead-bubble");
    expect(bubble?.querySelector(".kw-stead-bubble-title")?.textContent).toBe("rename the ledger");
    expect(bubble?.querySelector(".kw-stead-bubble-line")?.textContent).toBe(
      "decided for you · approved bash",
    );
    expect(answers(container)).toEqual(["overturn x"]);
    expect(lineText(container)).toBe(overturnHint("x", "enter"));
    act("stead.approve");
    expect(lineText(container)).toBe(overturnsOnly("x"));
    expect(stead.overturned).toEqual([]);
    act("stead.overturn");
    await waitFor(() =>
      expect(lineText(container)).toBe("overturned · every shell.read ask waits for you again"),
    );
    expect(stead.overturned).toEqual(["reviewer/r7"]);
    expect(stead.dismissed).toEqual([decided.key]);
    fireEvent.click(bubble?.querySelector(".kw-stead-bubble-open") as Element);
    expect(stead.opened).toEqual(["t1"]);
  });

  it("brings a creature to the porch when its thread asks: the bubble, the vocabulary and the desk keys", async () => {
    const stead = steadHarness({
      summaries: [row("t1", "fix the flaky trash test", "reviewer")],
      projections: { t1: asking("c1", [bashRule("bun test *")]) },
    });
    const { container, act } = mount(stead);
    stead.emit([
      envelope(7, "t1", "gate.ask", {
        ask: {
          tool: "bash",
          callId: "c1",
          arguments: { command: "bun test src/shell/trash.test.ts" },
          rule: "default",
          rules: [bashRule("bun test *")],
        },
      }),
    ]);
    await settle();
    const bubble = container.querySelector(".kw-stead-bubble");
    expect(bubble?.querySelector(".kw-stead-bubble-title")?.textContent).toBe("reviewer");
    expect(bubble?.querySelector(".kw-stead-bubble-line")?.textContent).toMatch(
      /^asks to run .*trash\.test\.ts$/,
    );
    expect(answers(container)).toEqual(["once y", "this session s", "this workspace w", "deny n"]);
    expect(stead.loaded).toEqual(["t1"]);
    expect(onTheLine(container)).toEqual([...answers(container), "opens enter"]);
    expect(steadPane.title({ kind: "stead" }, stead.shell)).toBe("stead");
    act("stead.session");
    await settle();
    expect(stead.answered).toEqual([["c1", "granted", "session"]]);
    act("stead.deny");
    await settle();
    expect(answers(container)).toEqual(["unsafe u", "not now n", "other o", "back esc"]);
    expect(onTheLine(container)).toEqual([...answers(container), "opens enter"]);
    fireEvent.keyDown(container.querySelector(".kw-stead") as Element, { key: "u" });
    await settle();
    expect(stead.answered.at(-1)).toEqual(["c1", "denied", undefined, "unsafe"]);
    fireEvent.click(bubble?.querySelector(".kw-stead-bubble-open") as Element);
    expect(stead.opened).toEqual(["t1"]);
  });

  it("shows no question in the strip or at the porch once the engine lists nothing waiting", async () => {
    const waited: PendingAsk = {
      sessionId: "t1",
      callId: "c1",
      tool: "bash",
      arguments: { command: "bun test --silent" },
      askedAt: minutesAgo(9),
      carried: true,
    };
    const stead = steadHarness({
      summaries: [row("t1", "fix the flaky trash test", "reviewer")],
      pending: [waited],
    });
    const { container } = mount(stead);
    const strip = () => {
      const queue = stead.shell.needsYou?.queue;
      return stripLine({
        shown: true,
        count: queue?.count() ?? 0,
        head: queue?.head(),
        paneOpen: false,
        hint: "",
        where: () => "",
      });
    };
    await settle();
    expect(strip()?.count).toBe("1 needs you");
    expect(container.querySelector(".kw-stead-bubble-line")?.textContent).toBe(
      "asks to run bun test --silent",
    );

    stead.pending.length = 0;
    stead.emit([
      envelope(9, "t1", "turn.started", {
        userText: "The keeper answered the question that waited while the engine was stopped.",
        origin: { kind: "external", client: "porch" },
      }),
    ]);
    await settle();
    expect(strip()).toBeUndefined();
    expect(container.querySelector(".kw-stead-bubble")).toBeNull();
  });

  it("stands a creature at the porch for its question waiting in a bound project, and answers it on that project's server", async () => {
    const stead = steadHarness({});
    const asked: CreatureLedgerEntry = {
      id: "6d8f0b2c4e6a8193",
      kind: "question",
      state: "waiting",
      title: "Allow bash bun test?",
      directory: "C:/work/orchard",
      session: "p1",
      openedAt: minutesAgo(1),
      closedAt: null,
      answer: null,
      about: { kind: "ask", callId: "c7", tool: "bash" },
      conversation: null,
      project: "4e1c0d9a7b23",
    };
    const home: ShellSeams = {
      ...stead.shell,
      client: {
        ...stead.shell.client,
        creatureLedger: async (slug: string) => ({
          creature: slug,
          entries: slug === "reviewer" ? [asked] : [],
          folded: 0,
        }),
      } as ShellSeams["client"],
    };
    const orchard = projectOpenHere(home, {
      workspace: "4e1c0d9a7b23",
      label: "orchard",
      sessions: {
        p1: { title: "run the orchard tests", projection: asking("c7", [bashRule("bun test *")]) },
      },
    });
    const { container, act } = mountPane(
      steadPane.component,
      { kind: "stead" },
      { ...home, steadHome: orchard.scope },
    );
    const bubble = await waitFor(() => {
      const shown = container.querySelector(".kw-stead-bubble");
      expect(shown).not.toBeNull();
      return shown as Element;
    });
    expect(bubble.querySelector(".kw-stead-bubble-title")?.textContent).toBe("reviewer");
    expect(bubble.querySelector(".kw-stead-bubble-line")?.textContent).toMatch(
      /^asks to run .*trash\.test\.ts$/,
    );
    expect(answers(container)).toEqual(["once y", "this session s", "this workspace w", "deny n"]);
    expect(container.querySelector(".kw-ov-head-lead")?.textContent).toMatch(/1 needs you/);
    expect(orchard.loaded).toContain("p1");

    act("stead.session");
    await settle();
    expect(orchard.answered).toEqual([["c7", "granted", "session"]]);
    expect(stead.answered).toEqual([]);
    fireEvent.click(bubble.querySelector(".kw-stead-bubble-open") as Element);
    expect(orchard.went).toEqual([{ workspace: "4e1c0d9a7b23", session: "p1" }]);
  });

  it("sends from a press on the porch line exactly what the key sends: each answer, and a denial with its reason", async () => {
    const grants = [
      ["once y", "stead.approve"],
      ["this session s", "stead.session"],
      ["this workspace w", "stead.workspace"],
    ] as const;
    for (const [label, action] of grants) {
      const byKey = await askedAtThePorch();
      byKey.act(action);
      const byPress = await askedAtThePorch();
      pressOnTheLine(byPress.container, label);
      await settle();
      expect(byPress.stead.answered).toEqual(byKey.stead.answered);
      expect(byPress.stead.answered).toHaveLength(1);
    }
    const deniedByKey = await askedAtThePorch();
    deniedByKey.act("stead.deny");
    fireEvent.keyDown(deniedByKey.container.querySelector(".kw-stead") as Element, { key: "n" });
    const deniedByPress = await askedAtThePorch();
    pressOnTheLine(deniedByPress.container, "deny n");
    pressOnTheLine(deniedByPress.container, "not now n");
    await settle();
    expect(deniedByPress.stead.answered).toEqual(deniedByKey.stead.answered);
    expect(deniedByPress.stead.answered).toEqual([["c1", "denied", undefined, "not-now"]]);
  });
});

async function askedAtThePorch() {
  stopAskingWhy("c1");
  const stead = steadHarness({
    summaries: [row("t1", "fix the flaky trash test", "reviewer")],
    projections: { t1: asking("c1", [bashRule("bun test *")]) },
  });
  const mounted = mount(stead);
  stead.emit([
    envelope(7, "t1", "gate.ask", {
      ask: {
        tool: "bash",
        callId: "c1",
        arguments: { command: "bun test src/shell/trash.test.ts" },
        rule: "default",
        rules: [bashRule("bun test *")],
      },
    }),
  ]);
  await settle();
  return { ...mounted, stead };
}

function pressOnTheLine(container: HTMLElement, label: string): void {
  const control = [...container.querySelectorAll(".kw-stead-line button")].find(
    (button) => textOf(button) === label,
  );
  if (control === undefined) throw new Error(`nothing to press on the porch line: ${label}`);
  fireEvent.pointerDown(control);
  fireEvent.click(control, { detail: 1 });
}

type Answered =
  | [string, AskVerdict, AskScope | undefined]
  | [string, AskVerdict, AskScope | undefined, DenyReason];

interface Staging {
  bots?: BotSummary[];
  creatures?: CreatureSummary[];
  summaries?: SessionRow[];
  projections?: Record<string, SessionProjection>;
  waiting?: NeedsYouItem[];
  pending?: PendingAsk[];
}

function steadHarness(staging: Staging) {
  return createRoot(() => {
    const bots = staging.bots ?? [bot("reviewer"), bot("scribe")];
    const creatures = staging.creatures ?? bots.map(creatureOnTheWire);
    const [summaries] = createSignal<SessionRow[]>(staging.summaries ?? []);
    const projections = staging.projections ?? {};
    const listeners = new Set<(batch: readonly BusEnvelope[]) => void>();
    const opened: string[] = [];
    const loaded: string[] = [];
    const panes: string[] = [];
    const answered: Answered[] = [];
    const overturned: string[] = [];
    const dismissed: string[] = [];
    const [items] = createSignal<readonly NeedsYouItem[]>(staging.waiting ?? []);
    const pending = staging.pending ?? [];
    const base = overviewShell({ summaries: summaries() }).shell;
    const feed: ShellSeams["feed"] = {
      ...base.feed,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const store = {
      ...base.store,
      state: {
        ...base.store.state,
        get summaries() {
          return summaries();
        },
        projections,
      },
      summary: (id: string | undefined) => summaries().find((held) => held.id === id),
      surfaces: { state: { bots, ordinals: {} } },
      projection: (id: string | undefined) =>
        (id === undefined ? undefined : projections[id]) ?? emptyProjection,
      open: async (id: string) => void loaded.push(id),
      answerAsk: async (
        callId: string,
        verdict: AskVerdict,
        scope?: AskScope,
        reason?: DenyReason,
      ): Promise<AnswerOutcome> => {
        answered.push(
          reason === undefined ? [callId, verdict, scope] : [callId, verdict, scope, reason],
        );
        return "settled";
      },
    };
    const staged: NeedsYouQueue = {
      items,
      count: () => items().length,
      head: () => items()[0],
      where: () => "",
      dismiss: (item) => {
        dismissed.push(item.key);
        return "dismissed";
      },
      attach: () => () => undefined,
    };
    const queue = staging.pending === undefined ? staged : followingTheEngine(pending, feed);
    const client = {
      ...base.client,
      creatures: async () => creatures,
      routines: async () => [],
      overturnCreatureDecision: async (slug: string, recordId: string) => {
        overturned.push(`${slug}/${recordId}`);
        return { overturned: true, recordId, ruleClass: "shell.read", demoted: [] };
      },
      creatureHandoffs: async () => [],
    } as unknown as ShellSeams["client"];
    const companion = createCompanionController();
    const shell: ShellSeams = {
      ...base,
      companion,
      client,
      store: store as unknown as ShellSeams["store"],
      keys,
      sessions: { ...base.sessions, openSession: (id) => void opened.push(id) },
      openPane: (spec) => void panes.push(spec.kind),
      feed,
      needsYou: {
        queue,
        reads: createSessionReads(),
        revealing: () => undefined,
        jump: () => undefined,
        visit: () => undefined,
        dressed: () => undefined,
      },
    };
    const emit = (envelopes: readonly BusEnvelope[]): void => {
      for (const listener of listeners) listener(envelopes);
    };
    return { shell, opened, loaded, panes, answered, overturned, dismissed, pending, emit };
  });
}

function followingTheEngine(pending: readonly PendingAsk[], feed: ShellSeams["feed"]) {
  const queue = createNeedsYouQueue();
  queue.attach(
    createWaiting({
      workspace: "C:/work",
      feed,
      asks: async () => [...pending],
      memory: {
        state: { garden: inertGarden, loaded: true },
        refresh: async () => undefined,
      } as unknown as Pick<MemoryStore, "state" | "refresh">,
      sessionName: (sessionId) => sessionId,
    }),
  );
  return queue;
}

function mount(stead: ReturnType<typeof steadHarness>) {
  return mountPane(steadPane.component, { kind: "stead" }, stead.shell);
}

const heldChore: ChoreWaiting = {
  kind: "chore",
  key: "C:/work:chore:reviewer/triage/grants",
  workspace: "C:/work",
  since: "2026-11-06T09:00:00.000Z",
  creature: "reviewer",
  routineId: "triage",
  need: "grants",
  reason: "accept the write grant set 3f9c1a2b",
  runId: "run-1",
  digest: "3f9c1a2b",
};

function bot(name: string): BotSummary {
  return { name, sigil: "◆", source: "project", sessions: 1, lastUsed: minutesAgo(90) };
}

function creatureOnTheWire(bot: BotSummary): CreatureSummary {
  return {
    slug: bot.name,
    name: bot.name,
    sigil: bot.sigil,
    created: bot.lastUsed ?? minutesAgo(90),
    skin: "kid",
    seed: 0,
    workshop: "host",
    models: { strong: "inherit", loop: "inherit", decide: "inherit", vision: "inherit" },
    conversation: null,
    threads: 0,
  };
}

function row(
  id: string,
  title: string,
  botName: string,
  extra: Partial<SessionRow> = {},
): SessionRow {
  const at = minutesAgo(3);
  return {
    id,
    title,
    createdAt: at,
    lastActivityAt: at,
    messageCount: 4,
    bot: botName,
    ...extra,
  };
}

function asking(callId: string, rules: PermissionRule[], tool = "bash"): SessionProjection {
  const ask = {
    tool,
    callId,
    arguments: { command: "bun test src/shell/trash.test.ts" },
    rule: "default",
    rules,
  };
  return projectAll(emptyProjection, [
    envelope(1, "s", "turn.started", { userText: "go" }),
    envelope(2, "s", "gate.ask", { ask }),
  ]);
}

function bashRule(resource: string): PermissionRule {
  return { action: "bash", resource, effect: "allow" };
}

function envelope(id: number, sessionId: string, type: string, payload: unknown): BusEnvelope {
  return { id, ts: minutesAgo(0), sessionId, type, payload } as BusEnvelope;
}

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function answers(container: HTMLElement): string[] {
  return [...container.querySelectorAll(".kw-stead-answer")].map(textOf);
}

function onTheLine(container: HTMLElement): string[] {
  return [...container.querySelectorAll(".kw-stead-line button")].map(textOf);
}

function textOf(element: Element): string {
  return element.textContent?.replace(/\s+/g, " ").trim() ?? "";
}

function lineText(container: HTMLElement): string | undefined {
  return container.querySelector(".kw-ov-line")?.textContent ?? undefined;
}
