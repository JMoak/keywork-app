import {
  type ChildLineage,
  emptyChangesState,
  emptyProjection,
  emptyTreeState,
  PromptRefusal,
  projectAll,
  ServerRefusal,
  type SessionControls,
  type SessionProjection,
  unknownControls,
} from "@keywork-app/client";
import type {
  ContextReport,
  CostReport,
  CreatureLedgerEntry,
  EffortLevel,
  PresetName,
  PresetReading,
  PromptBehavior,
  PromptOutcome,
  SessionSummary,
} from "@keywork-app/protocol";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import recordedAnswers from "../../../../client/src/fixtures/controls.json";
import delegatedStream from "../../../../client/src/fixtures/delegated.jsonl?raw";
import { parseJsonl } from "../../dev/replay.ts";
import { browserHost } from "../../host/browser.ts";
import type { SaveOutcome } from "../../host/port.ts";
import type { SessionReadings } from "../../shell/controls-store.ts";
import { inertFeed } from "../../shell/trust-testing.ts";
import type { ShellSeams } from "../registry.ts";
import { childAtWorkNotice, presetStep, unsteppableNotice } from "./controls.ts";
import {
  type ConversationSpec,
  childStartingLine,
  conversationPane,
  nothingToRetryNotice,
} from "./index.tsx";

const recordedCost = recordedAnswers.cost.body as CostReport;
const recordedContext = recordedAnswers.context.body as ContextReport;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

interface Sent {
  prompts: Array<[string, string, PromptBehavior]>;
  verbs: string[];
  followed: string[];
}

interface Fakes {
  controls?: Partial<SessionControls>;
  readings?: SessionReadings;
  preset?: PresetName;
  presetAnswer?: (name: PresetName, confirmed: boolean) => PresetReading;
  seed?: { text: string };
  models?: string[];
  saved?: SaveOutcome;
  saveFails?: string;
  promptOutcome?: PromptOutcome;
  title?: string;
  trashed?: boolean;
  gone?: boolean;
  live?: LiveSession;
  child?: ChildLineage;
  loading?: boolean;
  ledger?: CreatureLedgerEntry[];
}

interface LiveSession {
  summary(): SessionSummary | undefined;
  projection(): SessionProjection;
  trashed(): boolean;
}

function shellOver(sent: Sent, fakes: Fakes = {}): ShellSeams {
  const controls = {
    ...unknownControls,
    ...fakes.controls,
    ...(fakes.title !== undefined && { title: fakes.title }),
  };
  const store = {
    projection: (): SessionProjection => fakes.live?.projection() ?? emptyProjection,
    summary: () => fakes.live?.summary(),
    childOf: () => fakes.child,
    controlsOf: () => controls,
    prompt: async (id: string, text: string, behavior: PromptBehavior) => {
      sent.prompts.push([id, text, behavior]);
      return fakes.promptOutcome ?? "started";
    },
    state: { summaries: [{ id: "s1" }], loading: { s1: fakes.loading === true } },
    open: async (id: string) => {
      sent.followed.push(id);
    },
    gone: () => fakes.gone === true,
    trashed: () => fakes.live?.trashed() ?? fakes.trashed === true,
    restore: async (id: string) => {
      sent.verbs.push(`restore ${id}`);
      return { id, title: "Lights", createdAt: "t", lastActivityAt: "t", messageCount: 2 };
    },
    abort: async () => undefined,
    answerAsk: async () => "settled",
    tree: () => emptyTreeState,
    openTree: async () => undefined,
    changes: () => emptyChangesState,
    openChanges: async () => undefined,
    surfaces: { state: { bots: [{ name: "researcher", sigil: "◇" }], ordinals: {} } },
    controls: {
      state: { preset: fakes.preset },
      readings: () => fakes.readings ?? { context: undefined, cost: undefined },
      watchReadings: async () => undefined,
      seed: () => fakes.seed,
      models: () => fakes.models ?? [],
      setModel: async (id: string, reference: string) => {
        sent.verbs.push(`model ${id} ${reference}`);
        return reference === "mock/gamma"
          ? { refused: "unresolved", detail: "no model matches mock/gamma" }
          : { model: { provider: "mock", model: "beta" }, notice: `model → ${reference}` };
      },
      setThinking: async (_id: string, on: boolean) => {
        sent.verbs.push(`thinking ${on}`);
        return { thinking: on };
      },
      setEffort: async (_id: string, level: EffortLevel | null) => {
        sent.verbs.push(`effort ${level}`);
        return { effort: level };
      },
      compact: async () => ({ compacted: null, notices: [] }),
      rename: async (_id: string, title: string) => {
        sent.verbs.push(`rename ${title}`);
        return { title };
      },
      exportSession: async (_id: string, request?: { out?: string }) =>
        request?.out === undefined
          ? { html: "<!doctype html><title>Lights</title>" }
          : { file: "<cwd>/Lights.html" },
      undo: async () => ({ refused: "nothing", detail: "nothing to undo" }),
      redo: async () => ({ refused: "nothing", detail: "nothing to redo" }),
      setPreset: async (name: PresetName, confirmed = false) => {
        sent.verbs.push(`preset ${name}${confirmed ? " confirmed" : ""}`);
        return fakes.presetAnswer?.(name, confirmed) ?? { from: "standard", to: name };
      },
    },
  };
  const shell: Partial<ShellSeams> = {
    store: store as unknown as ShellSeams["store"],
    keys: { chord: (action) => `ctrl+k ${action}`, leader: () => "ctrl+k" },
    sessions: {
      openSession: (id: string) => {
        sent.verbs.push(`open ${id}`);
      },
      newSession: async () => {},
      startSession: async (paneId: string, text: string) => {
        sent.verbs.push(`start ${paneId} ${text}`);
      },
    },
    rebind: (paneId: string, spec: { kind: string }) => {
      sent.verbs.push(`rebind ${paneId} ${JSON.stringify(spec)}`);
    },
    host: {
      ...browserHost(),
      saveAs: async (name: string, text: string) => {
        sent.verbs.push(`save ${name} ${text.length}`);
        if (fakes.saveFails !== undefined) throw new Error(fakes.saveFails);
        return fakes.saved ?? { saved: false, refused: "cancelled" };
      },
    },
    trust: { untrusted: () => false } as ShellSeams["trust"],
    openPane: () => {},
    unseen: () => false,
    client: {
      creatureLedger: async (creature: string) => ({
        creature,
        entries: fakes.ledger ?? [],
        folded: 0,
      }),
    } as unknown as ShellSeams["client"],
    feed: inertFeed(),
  };
  return shell as ShellSeams;
}

function mount(
  fakes: Fakes = {},
  spec: ConversationSpec = { kind: "conversation", sessionId: "s1" },
) {
  const sent: Sent = { prompts: [], verbs: [], followed: [] };
  let handle: (action: string, argument?: string) => void = () => {};
  const shell = shellOver(sent, fakes);
  render(() => (
    <conversationPane.component
      id="conversation-1"
      spec={spec}
      focused={true}
      shell={shell}
      onAction={(handler) => {
        handle = handler;
      }}
    />
  ));
  const act = async (action: string, argument?: string) => {
    handle(action, argument);
    await settle();
  };
  return { sent, act, shell };
}

function lines(): string[] {
  return [...document.querySelectorAll(".kw-controls-line")].map((line) => line.textContent ?? "");
}

function answer(text: string): void {
  const input = document.querySelector(".kw-controls-input") as HTMLInputElement;
  input.value = text;
  fireEvent.input(input);
  fireEvent.keyDown(input, { key: "Enter" });
}

describe("the control words", () => {
  it("steps the preset one place and refuses to guess an unknown or custom one", () => {
    expect(presetStep("standard", "looser")).toBe("open");
    expect(presetStep("standard", "tighter")).toBe("careful");
    expect(presetStep("open", "looser")).toBeUndefined();
    expect(presetStep("custom", "tighter")).toBeUndefined();
    expect(presetStep(undefined, "looser")).toBeUndefined();
    expect(unsteppableNotice("open", "looser")).toBe("already on open, the loosest");
    expect(unsteppableNotice(undefined, "looser")).toMatch(/has not said which preset/);
  });
});

describe("the conversation pane's controls", () => {
  it("queues on enter and steers on alt+enter, naming the behavior on the wire", () => {
    const { sent } = mount();
    const input = document.querySelector(".kw-composer-input") as HTMLTextAreaElement;
    input.value = "later";
    fireEvent.input(input);
    fireEvent.keyDown(input, { key: "Enter" });
    input.value = "now instead";
    fireEvent.input(input);
    fireEvent.keyDown(input, { key: "Enter", altKey: true });
    expect(sent.prompts).toEqual([
      ["s1", "later", "queue"],
      ["s1", "now instead", "steer"],
    ]);
  });

  it("holds the draft while this pane's session is a child still working for its parent", () => {
    const working: ChildLineage = {
      sessionId: "s1",
      parentId: "p1",
      callId: "d1",
      title: "audit the trust rules",
      bot: undefined,
      state: "running",
      costNanos: undefined,
    };
    const { sent } = mount({ child: working });
    const input = document.querySelector(".kw-composer-input") as HTMLTextAreaElement;
    input.value = "also check the callers";
    fireEvent.input(input);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(sent.prompts).toEqual([]);
    expect(input.value).toBe("also check the callers");
    expect(document.querySelector(".kw-composer-hold")?.textContent).toBe(childAtWorkNotice);
    expect(document.querySelector(".kw-empty")?.textContent).toBe(childStartingLine);
  });

  it("opens a delegated child from its transcript row by the session-opening path", () => {
    const delegated = projectAll(emptyProjection, parseJsonl(delegatedStream));
    const { sent } = mount({
      live: { summary: () => undefined, projection: () => delegated, trashed: () => false },
    });
    const row = document.querySelector(".kw-tool[data-child]") as HTMLElement;
    expect(row.textContent).toContain('child "audit the trust rules" · ◇ researcher');
    fireEvent.keyDown(row, { key: "Enter" });
    expect(sent.verbs).toEqual(["open q2"]);
  });

  it("sends a failed prompt again from its ending row or the retry command, and says when none waits", async () => {
    const at = "2026-11-12T12:00:00.000Z";
    const failed = projectAll(emptyProjection, [
      { id: 1, ts: at, sessionId: "s1", type: "turn.started", payload: { userText: "failnow" } },
      {
        id: 2,
        ts: at,
        sessionId: "s1",
        type: "engine.error",
        payload: { error: { name: "Error", message: "upstream 529 overloaded" } },
      },
    ]);
    const { sent, act } = mount({
      live: { summary: () => undefined, projection: () => failed, trashed: () => false },
    });
    fireEvent.keyDown(document.querySelector(".kw-ending") as HTMLElement, { key: "Enter" });
    await act("conversation.retry");
    expect(sent.prompts).toEqual([
      ["s1", "failnow", "steer"],
      ["s1", "failnow", "steer"],
    ]);
    cleanup();
    const quiet = mount();
    await quiet.act("conversation.retry");
    expect(lines()).toEqual([nothingToRetryNotice]);
  });

  it("keeps an ended ledger conversation read-only: no composer, one line on how it ended, and no prompt sent", async () => {
    const at = "2026-11-22T12:00:00.000Z";
    const failed = projectAll(emptyProjection, [
      { id: 1, ts: at, sessionId: "s1", type: "turn.started", payload: { userText: "and then?" } },
      {
        id: 2,
        ts: at,
        sessionId: "s1",
        type: "engine.error",
        payload: { error: { name: "Error", message: "upstream 529 overloaded" } },
      },
    ]);
    const about: SessionSummary = {
      id: "s1",
      title: "About: Wire the new route",
      createdAt: at,
      lastActivityAt: at,
      messageCount: 3,
      bot: "wren",
    };
    const { sent, act } = mount({
      live: { summary: () => about, projection: () => failed, trashed: () => false },
      ledger: [
        {
          id: "e1",
          kind: "task",
          state: "finished",
          title: "Wire the new route",
          directory: "C:/work",
          session: "t1",
          openedAt: at,
          closedAt: at,
          answer: null,
          about: { kind: "thread" },
          conversation: {
            session: "s1",
            state: "ended",
            openedAt: at,
            endedAt: at,
            endedBy: "keeper",
          },
          project: null,
        },
      ],
    });
    await settle();
    await settle();
    expect(document.querySelector(".kw-composer-input")).toBeNull();
    expect(document.querySelector(".kw-talk-ended")?.textContent).toBe(
      "This conversation has ended: you closed it.",
    );
    fireEvent.keyDown(document.querySelector(".kw-ending") as HTMLElement, { key: "Enter" });
    await act("conversation.retry");
    expect(sent.prompts).toEqual([]);
  });

  it("seeds the composer with an undone prompt", () => {
    mount({ seed: { text: "turn on the lights" } });
    const input = document.querySelector(".kw-composer-input") as HTMLTextAreaElement;
    expect(input.value).toBe("turn on the lights");
  });

  it("toggles thinking from what the server last said and cycles effort", async () => {
    const { sent, act } = mount({ controls: { thinking: true, effort: "max" } });
    await act("conversation.thinking");
    expect(lines()).toEqual([
      "thinking hidden · progress notes still show where the model writes them",
    ]);
    await act("conversation.effort");
    expect(sent.verbs).toEqual(["thinking false", "effort null"]);
    expect(lines()).toEqual(["effort at the provider default · from your next prompt on"]);
  });

  it("picks a model from a list of what the server reported, and takes a typed one only as the command's argument", async () => {
    const { sent, act } = mount({ models: ["mock/alpha", "mock/beta"] });
    await act("conversation.model");
    await settle();
    const listed = [...document.querySelectorAll(".kw-controls-option")];
    expect(listed.map((option) => option.textContent)).toEqual(["mock/alpha", "mock/beta"]);
    expect(document.querySelector(".kw-controls-input")).toBeNull();
    fireEvent.click(listed[1] as HTMLElement);
    await settle();
    expect(lines()).toEqual(["model → mock/beta"]);
    await act("conversation.model", "mock/gamma");
    await settle();
    expect(sent.verbs).toEqual(["model s1 mock/beta", "model s1 mock/gamma"]);
    expect(lines()).toEqual(["no model matches mock/gamma"]);
  });

  it("renames inline from the current title", async () => {
    const { sent, act } = mount({ controls: { title: "Lights" } });
    await act("conversation.rename");
    const input = document.querySelector(".kw-controls-input") as HTMLInputElement;
    expect(input.value).toBe("Lights");
    answer("Lights, dimmed");
    await settle();
    expect(sent.verbs).toEqual(["rename Lights, dimmed"]);
    expect(lines()).toEqual(["renamed · Lights, dimmed"]);
  });

  it("confirms a loosening preset in keywork's words and sends confirmed only after y", async () => {
    const { sent, act } = mount({
      preset: "standard",
      presetAnswer: (name, confirmed) =>
        confirmed
          ? { from: "standard", to: name }
          : { refused: "needs-confirmation", detail: "loosening needs confirmed: true" },
    });
    await act("conversation.preset-looser");
    const confirm = screen.getByRole("alertdialog");
    expect(confirm.textContent).toBe(
      "switching standard → open loosens permissions. continue? y/n",
    );
    expect(sent.verbs).toEqual(["preset open"]);
    fireEvent.keyDown(confirm, { key: "y" });
    await settle();
    expect(sent.verbs).toEqual(["preset open", "preset open confirmed"]);
    expect(lines()).toEqual(["permissions preset → open"]);
  });

  it("leaves the preset unchanged when the loosening is declined", async () => {
    const { sent, act } = mount({
      preset: "careful",
      presetAnswer: () => ({
        refused: "needs-confirmation",
        detail: "loosening needs confirmed: true",
      }),
    });
    await act("conversation.preset-looser");
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "n" });
    await settle();
    expect(sent.verbs).toEqual(["preset standard"]);
    expect(lines()).toEqual(["left unchanged"]);
  });

  it("tightens without asking and will not step from an unknown preset", async () => {
    const { sent, act } = mount();
    await act("conversation.preset-tighter");
    expect(sent.verbs).toEqual([]);
    expect(lines()[0]).toMatch(/has not said which preset is active/);
    await act("conversation.preset-careful");
    expect(sent.verbs).toEqual(["preset careful"]);
    expect(lines()).toEqual(["permissions preset → careful"]);
  });

  it("offers a save named for the session and says where the page went", async () => {
    const { act, sent } = mount({
      title: "Lights & beta",
      saved: { saved: true, path: "C:/work/lights-beta.html" },
    });
    await act("conversation.export");
    expect(sent.verbs).toEqual(["save lights-beta.html 36"]);
    expect(lines()).toEqual(["session page saved to C:/work/lights-beta.html · 36 B"]);
    await act("conversation.export-file");
    expect(lines()).toEqual(["session page written to <cwd>/Lights.html"]);
  });

  it("says why a save dialog that fails wrote nothing, instead of failing silently", async () => {
    const { act } = mount({
      saveFails:
        "Error invoking remote method 'host:save-as': Error: Failed to get 'downloads' path",
    });
    await act("conversation.export");
    expect(lines()).toEqual([
      "the save dialog failed · Failed to get 'downloads' path · export-file writes the page into the workspace instead",
    ]);
  });

  it("reads the cost lineage per model and never hides unpriced turns", async () => {
    const { act } = mount({
      readings: { context: recordedContext, cost: recordedCost },
      controls: { model: "mock/beta" },
    });
    await act("conversation.cost");
    expect(lines()).toEqual([
      "tokens 12▸5",
      "cost unknown · no pricing for mock/beta",
      "  mock/alpha · 1 turn · 12▸5 · no pricing",
    ]);
  });
});

describe("a session the server no longer knows", () => {
  it("offers to restore a session moved to the trash, in keywork's words", async () => {
    const { sent } = mount({ trashed: true });
    await settle();
    const confirm = document.querySelector(".kw-controls-confirm") as HTMLElement;
    expect(confirm.textContent).toBe(
      'removed "this session" · it is in the trash, memory notes stay · restore it? y/n',
    );
    fireEvent.keyDown(confirm, { key: "y" });
    await settle();
    expect(sent.verbs).toEqual(["restore s1"]);
    expect(lines()).toEqual(['restored "Lights" · it is back in the session tree']);
  });

  it("starts a new session with the prompt instead of dropping it", async () => {
    const { sent } = mount({ promptOutcome: "missing" });
    const input = document.querySelector(".kw-composer-input") as HTMLTextAreaElement;
    input.value = "are you there";
    fireEvent.input(input);
    fireEvent.keyDown(input, { key: "Enter" });
    await settle();
    await settle();
    expect(sent.prompts).toEqual([["s1", "are you there", "queue"]]);
    expect(sent.verbs).toEqual(["start conversation-1 are you there"]);
    expect(lines()).toEqual([
      "that session was gone from the server · your prompt started a new one",
    ]);
  });
});

describe("prompts set aside by ctrl+enter", () => {
  it("keeps the refused prompt and its tail for an explicit retry, without replaying the accepted prefix", async () => {
    const { setAside, restore, prompt } = queuePane();
    await setAside("first", "second", "third");
    prompt
      .mockResolvedValueOnce("started")
      .mockRejectedValueOnce(new PromptRefusal("offline", "unreachable"));
    restore();
    restore();
    await settle();
    expect(lines()[0]).toBe("offline");
    expect(lines()[1]).toContain("2 queued prompts set aside");
    restore(true);
    await settle();
    expect(prompt).toHaveBeenCalledTimes(2);
    restore();
    await settle();
    restore();
    expect(prompt.mock.calls).toEqual([
      ["s1", "first", "queue"],
      ["s1", "second", "queue"],
      ["s1", "second", "queue"],
      ["s1", "third", "queue"],
    ]);
  });

  it("leaves a later set of prompts for the next gesture", async () => {
    const { setAside, restore, prompt } = queuePane();
    await setAside("first", "second");
    let accept!: (outcome: PromptOutcome) => void;
    prompt.mockReturnValueOnce(
      new Promise((resolve) => {
        accept = resolve;
      }),
    );
    restore();
    await setAside("later");
    accept("queued");
    await settle();
    expect(prompt.mock.calls.map(([, text]) => text)).toEqual(["first", "second"]);
    expect(lines().at(-1)).toContain("1 queued prompt set aside");
    restore();
    expect(prompt.mock.lastCall).toEqual(["s1", "later", "queue"]);
  });

  it.each([new TypeError("disconnected"), new ServerRefusal(500, "internal fault")])(
    "offers an uncertain prompt as a draft before restoring the tail after %s",
    async (failure) => {
      const { setAside, restore, prompt, input, type } = queuePane();
      await setAside("check first", "next");
      prompt.mockRejectedValueOnce(failure);
      restore();
      type("still writing");
      await settle();
      expect(lines()[0]).toContain("may have arrived");
      restore();
      expect(input.value).toBe("still writing");
      type("");
      restore();
      expect(input.value).toBe("check first");
      expect(prompt).toHaveBeenCalledTimes(1);
      type("");
      restore();
      expect(prompt.mock.lastCall).toEqual(["s1", "next", "queue"]);
    },
  );

  it("stops at a missing session and recovers the text without starting another", async () => {
    const { setAside, restore, prompt, input, sent } = queuePane();
    await setAside("keep", "later");
    prompt.mockResolvedValueOnce("missing");
    restore();
    await settle();
    expect(lines()[0]).toContain("session is gone");
    restore();
    expect(input.value).toBe("keep");
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(sent.verbs).toEqual([]);
  });

  it("keeps a removed session open for review until its last draft is cleared", async () => {
    const [gone, setGone] = createSignal(false);
    const { setAside, restore, prompt, input, type, sent } = queuePane({
      get gone() {
        return gone();
      },
    });
    await setAside("first", "last");
    prompt.mockImplementationOnce(async () => {
      setGone(true);
      return "missing";
    });
    restore();
    await settle();
    restore();
    expect(input.value).toBe("first");
    type("edited");
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    expect(input.value).toBe("edited");
    type("");
    restore();
    expect(input.value).toBe("last");
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(sent.verbs).toEqual([]);
    type("");
    expect(sent.verbs).toEqual(['rebind conversation-1 {"kind":"conversation"}']);
  });

  it.each(["queue", "now"] as const)(
    "keeps the current draft and earlier batch when %s discovers the session is gone",
    async (behavior) => {
      const { setAside, restore, prompt, input, type, sent, shell } = queuePane();
      await setAside("earlier");
      prompt.mockResolvedValueOnce("missing");
      shell.store.sendNow = async () => "missing";
      type("current");
      fireEvent.keyDown(input, { key: "Enter", ctrlKey: behavior === "now" });
      await settle();
      expect(input.value).toBe("current");
      expect(sent.verbs).toEqual([]);
      type("");
      restore();
      expect(input.value).toBe("earlier");
      expect(prompt).toHaveBeenCalledTimes(behavior === "now" ? 0 : 1);
    },
  );

  it("keeps the batch that arrives after its session disappears", async () => {
    const [gone, setGone] = createSignal(false);
    const { shell, restore, prompt, input, type, sent } = queuePane({
      get gone() {
        return gone();
      },
    });
    shell.store.sendNow = async () => {
      setGone(true);
      return [{ id: "old", text: "held", behavior: "queue" }];
    };
    type("urgent");
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    await settle();
    restore();
    expect(input.value).toBe("held");
    expect(prompt).not.toHaveBeenCalled();
    expect(sent.verbs).toEqual([]);
  });

  it("holds the rest across a server loss until another explicit restore", async () => {
    const { shell, setAside, restore, prompt } = queuePane();
    await setAside("first", "second");
    restore();
    shell.server = () => ({ kind: "lost", reason: "offline", reattaching: true });
    await settle();
    expect(lines()[0]).toContain("still set aside");
    shell.server = () => ({ kind: "up" });
    expect(prompt).toHaveBeenCalledTimes(1);
    restore();
    expect(prompt.mock.lastCall).toEqual(["s1", "second", "queue"]);
  });

  it("stops an in-flight restore when the pane switches sessions", async () => {
    const { setAside, restore, prompt, rebind } = queuePane();
    await setAside("first", "second");
    restore();
    rebind("s2");
    await settle();
    restore();
    expect(lines()).toEqual([]);
    expect(prompt.mock.calls).toEqual([["s1", "first", "queue"]]);
  });
});

function queuePane(fakes: Fakes = {}) {
  const [session, rebind] = createSignal("s1");
  const { shell, sent } = mount(fakes, {
    kind: "conversation",
    get sessionId() {
      return session();
    },
  });
  const prompt = vi.spyOn(shell.store, "prompt");
  const input = document.querySelector(".kw-composer-input") as HTMLTextAreaElement;
  const type = (text: string) => fireEvent.input(input, { target: { value: text } });
  const setAside = async (...texts: string[]) => {
    shell.store.sendNow = async () => texts.map((text) => ({ id: text, text, behavior: "queue" }));
    type("urgent");
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    await settle();
  };
  const restore = (repeat = false) =>
    fireEvent.keyDown(input, { key: "ArrowUp", altKey: true, repeat });
  return { prompt, input, type, setAside, restore, sent, rebind, shell };
}

describe("the session a pane shows", () => {
  it("leaves the old scroll position behind when opening another saved conversation", () => {
    const [session, rebind] = createSignal("s1", { equals: false });
    const projection = () =>
      projectAll(emptyProjection, [
        {
          id: 1,
          ts: "2026-11-12T12:00:00.000Z",
          sessionId: session(),
          type: "turn.started",
          payload: { userText: `saved in ${session()}`, replay: true },
        },
      ]);
    mount(
      { live: { summary: () => undefined, projection, trashed: () => false } },
      {
        kind: "conversation",
        get sessionId() {
          return session();
        },
      },
    );
    const pane = screen.getByRole("region", { name: "conversation" });
    expect(pane.textContent).toContain("saved in s1");
    Object.defineProperty(pane, "scrollHeight", { value: 1000 });
    Object.defineProperty(pane, "clientHeight", { value: 200 });
    pane.scrollTop = 123;
    fireEvent.scroll(pane);
    rebind("s1");
    expect(document.querySelector(".kw-latest")).not.toBeNull();
    rebind("s2");
    expect(screen.getByRole("log").textContent).toContain("saved in s2");
    expect(document.querySelector(".kw-latest")).toBeNull();
  });

  it("is followed however the pane came to show it: mounted, rebound or bound after a first prompt", async () => {
    const sent: Sent = { prompts: [], verbs: [], followed: [] };
    const shell = shellOver(sent);
    const [spec, setSpec] = createSignal<ConversationSpec>({ kind: "conversation" });
    render(() => (
      <conversationPane.component
        id="conversation-1"
        spec={spec()}
        focused={true}
        shell={shell}
        onAction={() => undefined}
      />
    ));
    await settle();
    expect(sent.followed).toEqual([]);
    setSpec({ kind: "conversation", sessionId: "s1" });
    setSpec({ kind: "conversation", sessionId: "s2" });
    await settle();
    expect(sent.followed).toEqual(["s1", "s2"]);
  });
});

describe("the conversation pane's keyboard home", () => {
  it("puts the keys in the composer when the pane is focused, so typing is never dropped", () => {
    mount();
    expect(document.activeElement).toBe(document.querySelector(".kw-composer-input"));
  });
});

describe("the conversation pane's title row", () => {
  it("shows the inference words, the reported context basis and the server's usage", () => {
    const shell = shellOver(
      { prompts: [], verbs: [], followed: [] },
      {
        controls: { model: "mock/beta", thinking: true, effort: "high" },
        readings: { context: { ...recordedContext, used: 4000 }, cost: recordedCost },
      },
    );
    const adornments = conversationPane.adornments?.(
      { kind: "conversation", sessionId: "s1" },
      shell,
    );
    expect(adornments?.inference).toBe("mock/beta · thinking · effort high");
    expect(adornments?.telemetry).toBe("17 tokens · unpriced");
    expect(adornments?.context).toMatchObject({
      used: 4000,
      basis: "reported",
      declared: false,
      flushAt: 177_289,
    });
  });
});
