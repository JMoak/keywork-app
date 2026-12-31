import type { KeyworkClient, ServerFeed } from "@keywork-app/client";
import type {
  BusEnvelope,
  ChangesReading,
  Message,
  RestorePreviewReading,
  RestoreScope,
  SessionDetail,
  SessionEntries,
  SessionSummary,
  TurnRestored,
  TurnRestoreReading,
} from "@keywork-app/protocol";
import { cleanup, fireEvent, render, waitFor } from "@solidjs/testing-library";
import { createRoot, createSignal } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import recordedChanges from "../../../../client/src/fixtures/changes.json";
import recordedRestore from "../../../../client/src/fixtures/restored.json";
import restoredStream from "../../../../client/src/fixtures/restored.jsonl?raw";
import { parseJsonl } from "../../dev/replay.ts";
import { browserHost } from "../../host/browser.ts";
import { createSessionStore } from "../../shell/session-store.ts";
import type { ShellSeams } from "../registry.ts";
import { conversationPane } from "./index.tsx";
import { forkedNotice, type LedgerConfirm, restoredNotice, unplacedNotice } from "./turn-ledger.ts";
import { conversationHistory } from "./undo.ts";

afterEach(cleanup);

const stream = parseJsonl(restoredStream);
const twoTurns = stream.filter((envelope) => envelope.id <= 18);
const afterRestore = stream.filter((envelope) => envelope.id >= 19 && envelope.id <= 22);
const afterRedo = stream.filter((envelope) => envelope.id === 23);
const recordedLog = recordedRestore.entries.body as SessionEntries;
const restored = recordedRestore.restored.body as TurnRestored;

type Phase = "before" | "restored" | "redone";

const logs: Readonly<Record<Phase, SessionEntries>> = {
  before: {
    ...recordedLog,
    leafId: "q5",
    activePath: recordedLog.activePath.filter((id) => id !== "q7"),
  },
  restored: { ...recordedLog, leafId: "q6", activePath: ["q1", "q6"] },
  redone: recordedLog,
};

interface ServerOptions {
  restore?: TurnRestoreReading;
  log?: SessionEntries | undefined;
  preview?: RestorePreviewReading;
  everything?: RestorePreviewReading;
}

interface Server {
  readonly client: KeyworkClient;
  readonly feed: ServerFeed;
  readonly sent: string[];
  emit(envelopes: readonly BusEnvelope[]): void;
}

function scriptedServer(options: ServerOptions = {}): Server {
  let phase: Phase = "before";
  const sent: string[] = [];
  const listeners: Array<(envelopes: readonly BusEnvelope[]) => void> = [];
  const client = {
    sessions: async () => [summary],
    session: async () => detailIn(phase),
    asks: async () => [],
    entries: async () => ("log" in options ? options.log : logs[phase]),
    changes: async (): Promise<ChangesReading> => recordedChanges,
    context: async () => "missing",
    cost: async () => "missing",
    previewRestore: async (_id: string, _turn: number, scope?: RestoreScope) =>
      (scope === "everything" ? options.everything : options.preview) ?? "missing",
    restoreTurn: async (id: string, turn: number, scope?: RestoreScope) => {
      sent.push(scope === undefined ? `restore ${id} ${turn}` : `restore ${id} ${turn} ${scope}`);
      const answer = options.restore ?? { ...restored, scope: scope ?? "session" };
      if (typeof answer !== "string" && !("refused" in answer)) phase = "restored";
      return answer;
    },
    undo: async (id: string) => {
      sent.push(`undo ${id}`);
      return {
        prompt: { entryId: "q4", text: "one more turn" },
        filesNote: "files put back",
        undoable: true,
        redoable: true,
      };
    },
    redo: async (id: string) => {
      sent.push(`redo ${id}`);
      phase = "redone";
      return { restored: true, undoable: true, redoable: false };
    },
    fork: async (id: string, entryId: string) => {
      sent.push(`fork ${id} at ${entryId}`);
      return { sessionId: "s9" };
    },
  } as unknown as KeyworkClient;
  const feed = {
    subscribe: (listener: (envelopes: readonly BusEnvelope[]) => void) => {
      listeners.push(listener);
      return () => undefined;
    },
    onNotice: () => () => undefined,
    whenLost: () => () => undefined,
  } as unknown as ServerFeed;
  return {
    client,
    feed,
    sent,
    emit: (envelopes) => {
      for (const listener of listeners) listener(envelopes);
    },
  };
}

const summary: SessionSummary = {
  id: "s1",
  title: "notes",
  createdAt: "2026-09-07T12:00:00.000Z",
  lastActivityAt: "2026-09-07T12:00:00.000Z",
  messageCount: 0,
};

function detailIn(phase: Phase): SessionDetail {
  return { ...summary, cwd: "<cwd>", live: true, asOf: 0, messages: messagesIn(phase) };
}

function messagesIn(phase: Phase): Message[] {
  if (phase !== "redone") return [];
  const onPath = new Set(recordedLog.activePath);
  return recordedLog.entries.flatMap((entry) =>
    entry.type === "message" && onPath.has(entry.id) ? [entry.message] : [],
  );
}

async function mounted(options: ServerOptions = {}) {
  const server = scriptedServer(options);
  const store = createRoot(() => createSessionStore(server.client, server.feed));
  const [session, show] = createSignal("s1");
  const opened: string[] = [];
  const shell = {
    store,
    client: server.client,
    keys: { chord: (action: string) => `ctrl+k ${action}`, leader: () => "ctrl+k" },
    sessions: {
      openSession: (id: string) => opened.push(id),
      newSession: async () => {},
      startSession: async () => {},
    },
    rebind: () => {},
    host: browserHost(),
    trust: { untrusted: () => false },
    unseen: () => false,
  } as unknown as ShellSeams;
  let handle: (action: string) => void = () => {};
  render(() => (
    <conversationPane.component
      id="conversation-1"
      spec={{ kind: "conversation", sessionId: session() }}
      focused
      shell={shell}
      onAction={(handler) => {
        handle = handler;
      }}
    />
  ));
  await store.open("s1");
  server.emit(twoTurns);
  await waitFor(() => {
    expect(document.querySelectorAll(".kw-user")).toHaveLength(2);
    expect(ledgerLines()).not.toHaveLength(0);
  });
  return {
    server,
    shell,
    opened,
    show,
    act: (action: string) => handle(action),
  };
}

function ledgerLines(): string[] {
  return [...document.querySelectorAll(".kw-ledger-facts")].map((line) => line.textContent ?? "");
}

function ledgerOf(turn: number): HTMLElement {
  return document.querySelector(`.kw-ledger[data-turn='${turn}']`) as HTMLElement;
}

function said(): string[] {
  return [...document.querySelectorAll(".kw-controls-line")].map((line) => line.textContent ?? "");
}

function confirmLine(): HTMLElement | null {
  return document.querySelector(".kw-controls-confirm");
}

describe("undo and redo from the composer", () => {
  const preview = {
    turn: 2,
    prompt: { entryId: "q4", text: "one more turn" },
    scope: "session",
    undoneTurns: 1,
    files: [
      { path: "brief.md", added: 2, deleted: 3, touched: true, goesBack: true },
      { path: "outside.md", added: 0, deleted: 1, touched: false, goesBack: false },
    ],
    others: [{ sessionId: "s2", title: "revise", paths: ["brief.md"] }],
  } as const;

  it("keeps words typed while an approved undo is still applying", async () => {
    const { act, server } = await mounted({ preview });
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const undo = server.client.undo;
    server.client.undo = async (id) => {
      const answer = await undo(id);
      await pending;
      return answer;
    };
    act("conversation.undo");
    await waitFor(() => expect(confirmLine()).toBeTruthy());
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "y" });
    await waitFor(() => expect(server.sent).toEqual(["undo s1"]));
    const input = document.querySelector(".kw-composer-input") as HTMLTextAreaElement;
    fireEvent.input(input, { target: { value: "a newer draft" } });
    finish();
    await waitFor(() => expect(said()[0]).toContain("undone"));
    expect(input.value).toBe("a newer draft");
    expect(said()[0]).toContain("↑");
    fireEvent.input(input, { target: { value: "" } });
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input.value).toBe("one more turn");
    expect(server.sent).toEqual(["undo s1"]);
  });

  it("names only files at risk, keeps them on Escape and sends one undo on approval", async () => {
    const { act, server } = await mounted({ preview });
    act("conversation.undo");
    await waitFor(() => expect(confirmLine()).toBeTruthy());
    const warning = confirmLine()?.textContent;
    expect(warning).toContain("brief.md");
    expect(warning).toContain("revise");
    expect(warning).toContain("later edits");
    expect(warning).not.toContain("outside.md");
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "Enter", repeat: true });
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "y", repeat: true });
    expect(confirmLine()).toBeTruthy();
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "Escape" });
    expect(server.sent).toEqual([]);
    act("conversation.undo");
    await waitFor(() => expect(confirmLine()).toBeTruthy());
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "y" });
    await waitFor(() => expect(server.sent).toEqual(["undo s1"]));
    await waitFor(() => expect(said()[0]).toContain("prompt is back"));
  });

  it("does not apply an old answer to a changed file list", async () => {
    const options: ServerOptions = { preview };
    const { act, server } = await mounted(options);
    act("conversation.undo");
    await waitFor(() => expect(confirmLine()).toBeTruthy());
    options.preview = { ...preview, files: [{ ...preview.files[0], path: "next.md" }] };
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "y" });
    await waitFor(() => expect(said()[0]).toContain("changed"));
    expect(server.sent).toEqual([]);
  });

  it("reviews every saved redo path even if the undo left it alone", async () => {
    const options: ServerOptions = {};
    const { act, server } = await mounted(options);
    const log = (paths: string[]): SessionEntries => ({
      ...logs.restored,
      entries: logs.restored.entries.map((entry) =>
        entry.id === "q6" && entry.type === "custom"
          ? { ...entry, data: { from: "q5", files: "then", redo: "saved", paths } }
          : entry,
      ),
    });
    options.log = log(["brief.md", "dormant.md"]);
    act("conversation.redo");
    await waitFor(() => expect(confirmLine()?.textContent).toContain("dormant.md"));
    expect(confirmLine()?.textContent).toContain("brief.md");
    options.log = log(["brief.md", "other.md"]);
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "y" });
    await waitFor(() => expect(said()[0]).toContain("changed"));
    expect(server.sent).toEqual([]);
  });

  it("calls out the workspace checkpoint when there is no staged prompt", async () => {
    const options: ServerOptions = {};
    const { act, server } = await mounted(options);
    // The restore in the journal is on an abandoned branch.
    act("conversation.redo");
    await waitFor(() => expect(confirmLine()?.textContent).toContain("workspace"));
    expect(confirmLine()?.textContent).not.toContain("notes.txt");
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "n" });
    options.log = { ...logs.before, leafId: null, activePath: [] };
    act("conversation.undo");
    await waitFor(() => expect(confirmLine()?.textContent).toContain("workspace"));
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "n" });
    expect(server.sent).toEqual([]);
  });

  it("dismisses the file review when another session takes the pane", async () => {
    const { act, show, server } = await mounted({ preview });
    act("conversation.undo");
    await waitFor(() => expect(confirmLine()?.textContent).toContain("brief.md"));
    show("s2");
    expect(confirmLine()).toBeNull();
    show("s1");
    expect(confirmLine()).toBeNull();
    expect(server.sent).toEqual([]);
  });

  it("ignores an answer after the pane visits another session and comes back", async () => {
    const { shell, server } = await mounted({ preview });
    const [sessionId, setSession] = createSignal("s1");
    const asked: LedgerConfirm[] = [];
    const { history, dispose } = createRoot((dispose) => ({
      history: conversationHistory(
        shell,
        sessionId,
        () => {},
        (ask) => asked.push(ask),
      ),
      dispose,
    }));
    try {
      await history.undo("s1");
      expect(asked).toHaveLength(1);
      setSession("s2");
      setSession("s1");
      await asked[0]?.answer(true);
      expect(server.sent).toEqual([]);
    } finally {
      dispose();
    }
  });

  it("checks the journal head again even when the preview is identical", async () => {
    const options: ServerOptions = { preview };
    const { act, server } = await mounted(options);
    act("conversation.undo");
    await waitFor(() => expect(confirmLine()).toBeTruthy());
    options.log = logs.redone;
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "y" });
    await waitFor(() => expect(said()[0]).toContain("changed"));
    expect(server.sent).toEqual([]);
  });

  it("refuses stale or missing previews and keeps file-free undo immediate", async () => {
    const options: ServerOptions = { preview: "unknown-turn" };
    const { act, server } = await mounted(options);
    act("conversation.undo");
    await waitFor(() => expect(said()[0]).toContain("preview"));
    expect(server.sent).toEqual([]);
    options.preview = { ...preview, files: [preview.files[1]], others: [] };
    act("conversation.undo");
    await waitFor(() => expect(server.sent).toEqual(["undo s1"]));
    expect(confirmLine()).toBeNull();
  });
});

describe("the turn ledger in a live conversation", () => {
  it("asks before restoring, naming the turns and files that go back, then restores on y", async () => {
    const { server } = await mounted();
    await waitFor(() => expect(ledgerOf(1)).toBeTruthy());
    fireEvent.keyDown(ledgerOf(1), { key: "u" });
    await waitFor(() => expect(confirmLine()).toBeTruthy());
    expect(confirmLine()?.textContent).toBe(
      'restore to before turn 1, "write two lines to notes.txt"? 2 turns and 1 file go back · redo brings them back · y/n',
    );
    expect(server.sent).toEqual([]);
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "y" });
    await waitFor(() => expect(said()).toEqual([restoredNotice(restored)]));
    expect(said()).toEqual([
      "restored to before turn 1 · 2 turns went back · 1 file put back · the prompt is back in the composer",
    ]);
    expect(server.sent).toEqual(["restore s1 1"]);
    const composer = document.querySelector(".kw-composer-input") as HTMLTextAreaElement;
    expect(composer.value).toBe("write two lines to notes.txt");

    server.emit(afterRestore);
    await waitFor(() =>
      expect(document.querySelector("[data-mark='restore']")?.textContent).toBe(
        "restored to before turn 1 · redo brings the turns back",
      ),
    );
    expect(ledgerLines()).toEqual([]);
  });

  const sessionScoped: RestorePreviewReading = {
    turn: 1,
    prompt: { entryId: "q2", text: "write two lines to notes.txt" },
    undoneTurns: 2,
    scope: "session",
    files: [
      { path: "notes.txt", added: 0, deleted: 2, touched: true, goesBack: true },
      { path: "docs/plan.md", added: 0, deleted: 4, touched: true, goesBack: true },
      { path: "README.md", added: 0, deleted: 1, touched: false, goesBack: false },
    ],
    others: [{ sessionId: "s2", title: "plan the docs", paths: ["docs/plan.md"] }],
  };
  const everythingScoped: RestorePreviewReading = {
    ...sessionScoped,
    scope: "everything",
    files: sessionScoped.files.map((file) => ({ ...file, goesBack: true })),
    others: [{ sessionId: "s2", title: "plan the docs", paths: ["docs/plan.md", "README.md"] }],
  };

  function confirmItems(): [string | null, string][] {
    return [...document.querySelectorAll(".kw-controls-item")].map((item) => [
      item.textContent,
      item.hasAttribute("data-flagged")
        ? "flagged"
        : item.hasAttribute("data-staying")
          ? "stays"
          : "",
    ]);
  }

  it("by default puts back only this session's files and lists the others as staying", async () => {
    const { server } = await mounted({ preview: sessionScoped, everything: everythingScoped });
    fireEvent.keyDown(ledgerOf(1), { key: "u" });
    await waitFor(() => expect(confirmLine()).toBeTruthy());
    expect(confirmLine()?.firstChild?.textContent).toBe(
      'restore to before turn 1, "write two lines to notes.txt"? 2 turns and 2 files go back · it also undoes 1 file "plan the docs" changed · 1 file this session never changed stays as it is · redo brings them back · y/n · e for everything',
    );
    expect(confirmItems()).toEqual([
      ["notes.txt+0 −2 · goes back", ""],
      ['docs/plan.md+0 −4 · goes back · "plan the docs" changed it too', ""],
      ["README.md+0 −1 · stays · this session never changed it", "stays"],
    ]);
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "Enter" });
    await waitFor(() => expect(server.sent).toEqual(["restore s1 1"]));
  });

  it("restores everything only through a second, explicit step that names what else goes back", async () => {
    const { server } = await mounted({ preview: sessionScoped, everything: everythingScoped });
    fireEvent.keyDown(ledgerOf(1), { key: "u" });
    await waitFor(() => expect(confirmLine()).toBeTruthy());
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "e" });
    expect(confirmLine()?.firstChild?.textContent).toBe(
      'restore everything to before turn 1? 2 turns and 3 files go back, 1 of them never changed by this session · it also undoes 2 files "plan the docs" changed · redo brings them back · y restores everything · n steps back',
    );
    expect(confirmItems()[0]).toEqual([
      "README.md+0 −1 · also goes back · this session never changed it",
      "flagged",
    ]);
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "Enter" });
    expect(server.sent).toEqual([]);
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "Escape" });
    expect(confirmLine()?.firstChild?.textContent).toMatch(/^restore to before turn 1,/);
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "e" });
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "y" });
    await waitFor(() => expect(server.sent).toEqual(["restore s1 1 everything"]));
    await waitFor(() =>
      expect(said()[0]).toMatch(/^restored everything to before turn 1 · 2 turns went back/),
    );
    const composer = document.querySelector(".kw-composer-input") as HTMLTextAreaElement;
    await waitFor(() => expect(composer.value).toBe("write two lines to notes.txt"));
  });

  it("shows the restore taken back once redo brings the turns home", async () => {
    const { server, act } = await mounted();
    expect(ledgerLines()).toEqual(["turn 1 · 1 file · +2 −0 · 500ms in tools", "turn 2"]);
    fireEvent.keyDown(ledgerOf(1), { key: "u" });
    await waitFor(() => expect(confirmLine()).toBeTruthy());
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "y" });
    await waitFor(() => expect(server.sent).toEqual(["restore s1 1"]));
    server.emit(afterRestore);
    await waitFor(() => expect(document.querySelector("[data-mark='restore']")).toBeTruthy());

    act("conversation.redo");
    await waitFor(() => expect(confirmLine()?.textContent).toContain("notes.txt"));
    expect(confirmLine()?.textContent).toContain("edits since");
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "Escape" });
    expect(server.sent).toEqual(["restore s1 1"]);
    act("conversation.redo");
    await waitFor(() => expect(confirmLine()).toBeTruthy());
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "y" });
    await waitFor(() => expect(server.sent).toEqual(["restore s1 1", "redo s1"]));
    // The live duration belongs to the feed. Wait for the journal reload to finish.
    await waitFor(() => expect(said()[0]).toContain("redone"));
    server.emit(afterRedo);
    await waitFor(() =>
      expect(document.querySelector("[data-mark='restore-undone']")?.textContent).toBe(
        "the restore to before turn 1 was taken back",
      ),
    );
    expect(ledgerLines()).toEqual(["turn 1 · 1 file · +2 −0", "turn 2"]);
  });

  it("leaves everything as it was when the restore is declined", async () => {
    const { server } = await mounted();
    fireEvent.keyDown(ledgerOf(2), { key: "u" });
    await waitFor(() => expect(confirmLine()).toBeTruthy());
    expect(confirmLine()?.textContent).toBe(
      'restore to before turn 2, "now say done"? 1 turn goes back · redo brings them back · y/n',
    );
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "n" });
    await waitFor(() => expect(said()).toEqual(["left unchanged"]));
    expect(server.sent).toEqual([]);
  });

  it("says a refusal in the words undo uses", async () => {
    const { server } = await mounted({ restore: { refused: "busy", detail: "a turn is running" } });
    fireEvent.keyDown(ledgerOf(1), { key: "u" });
    await waitFor(() => expect(confirmLine()).toBeTruthy());
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "y" });
    await waitFor(() => expect(said()).toEqual(["a turn is running"]));
    expect(server.sent).toEqual(["restore s1 1"]);
    const composer = document.querySelector(".kw-composer-input") as HTMLTextAreaElement;
    expect(composer.value).toBe("");
  });

  it("forks at the turn's last message and opens the fork", async () => {
    const { server, opened } = await mounted();
    fireEvent.keyDown(ledgerOf(1), { key: "f" });
    await waitFor(() => expect(opened).toEqual(["s9"]));
    expect(server.sent).toEqual(["fork s1 at q11"]);
    expect(said()).toEqual([forkedNotice(1)]);
  });

  it("runs the palette verbs on the line that last held focus, else on the latest turn", async () => {
    const { server, act } = await mounted();
    act("conversation.restore-turn");
    await waitFor(() => expect(confirmLine()?.textContent).toMatch(/^restore to before turn 2,/));
    fireEvent.keyDown(confirmLine() as HTMLElement, { key: "n" });
    fireEvent.focus(ledgerOf(1));
    act("conversation.fork-turn");
    await waitFor(() => expect(server.sent).toEqual(["fork s1 at q11"]));
    act("conversation.fork-turn");
    await waitFor(() => expect(server.sent).toEqual(["fork s1 at q11", "fork s1 at q12"]));
  });
});

describe("the turn ledger without the server's path", () => {
  it("shows the facts it has, offers no verbs, and says why the palette cannot place a turn", async () => {
    const { act } = await mounted({ log: undefined });
    expect(ledgerLines()).toEqual(["500ms in tools"]);
    expect(document.querySelector(".kw-ledger-hint")).toBeNull();
    act("conversation.restore-turn");
    await waitFor(() => expect(said()).toEqual([unplacedNotice]));
  });
});
