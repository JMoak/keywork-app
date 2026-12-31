import {
  forgottenPromptIds,
  PromptRefusal,
  type SessionControls,
  type SessionProjection,
  type ToolRun,
} from "@keywork-app/client";
import {
  type ActivePreset,
  type ControlRefusal,
  isControlRefusal,
  type PresetName,
  type QueueRefusal,
  type SendBehavior,
} from "@keywork-app/protocol";
import { createEffect, createMemo, createSignal, on, onCleanup, Show } from "solid-js";
import { z } from "zod";
import { FirstRun } from "../../chrome/first-run.tsx";
import { arcHueRank, botNamed, titleBot } from "../../chrome/identity.ts";
import type { LifecycleState } from "../../chrome/pane-frame.tsx";
import { sessionName } from "../../chrome/session-name.ts";
import { telemetry } from "../../chrome/telemetry.ts";
import { Composer } from "../../composer/composer.tsx";
import { createQueueEditor, type QueueEdits, queueHint } from "../../composer/queue-editor.ts";
import type { SaveOutcome } from "../../host/port.ts";
import { sessionContextLevel } from "../../instruments/context.ts";
import { costReadout } from "../../instruments/cost-report.ts";
import { askChordsOf } from "../../page/ask-card.tsx";
import type { TailFollow } from "../../page/follow.ts";
import { ConversationPane } from "../../page/pane.tsx";
import type { DraftSeed } from "../../shell/controls-store.ts";
import { useKeyboardScope } from "../../shell/keyboard-claim.ts";
import { composerHold, promptReturnedNotice } from "../../shell/server-standing.ts";
import { sessionWait } from "../../shell/session-waits.ts";
import { EmptyState } from "../empty-state.tsx";
import { spillOpening } from "../file/spill.ts";
import { keepKeyboardHome } from "../keyboard-home.ts";
import { definePane, type PaneProps, type ShellSeams } from "../registry.ts";
import { restoreNotice } from "../tree/trash.ts";
import { Announcements } from "./announcements.tsx";
import {
  effortChoices,
  effortFrom,
  effortUsage,
  type ModelsKnown,
  modelChoices,
  thinkingChoices,
  thinkingFrom,
  thinkingUsage,
} from "./arguments.ts";
import { ControlRow, type PendingAsk } from "./control-row.tsx";
import {
  childAtWorkNotice,
  compactingNotice,
  compactNotice,
  effortNotice,
  exportedNotice,
  inferenceWords,
  isSettled,
  leftInTrashNotice,
  leftUnchanged,
  looseningQuestion,
  type PresetDirection,
  pageNameFor,
  presetNotice,
  presetStep,
  promptRehomedNotice,
  refusalNotice,
  sessionGoneNotice,
  thinkingNotice,
  trashedQuestion,
  unsteppableNotice,
} from "./controls.ts";
import { copyActions, copyVerbs } from "./copy.ts";
import { createSetAside } from "./deferred-prompts.ts";
import {
  forgetNotice,
  forgetOptions,
  forgetPickerHint,
  forgottenWhat,
  nothingToForgetNotice,
  replacementOf,
  turnRunningNotice,
} from "./forget.ts";
import { followLedgerTalk, LedgerBand } from "./ledger-talk.tsx";
import { conversationModel, ModelHelp } from "./model.tsx";
import { revealWhatWaits } from "./reveal.ts";
import { createTurnLedger, turnRibbon } from "./turn-ledger.ts";
import { conversationHistory } from "./undo.ts";
import { walkTranscript } from "./walk.ts";

const conversationSpec = z.object({
  kind: z.literal("conversation"),
  sessionId: z.string().optional(),
});

export type ConversationSpec = z.output<typeof conversationSpec>;

export const conversationPane = definePane<ConversationSpec>({
  kind: "conversation",
  heading: "in a session pane",
  spec: conversationSpec,
  home: "main",
  attire: "work",
  title: (spec, shell) =>
    spec.sessionId === undefined
      ? "new session"
      : sessionName(shell.store.summary(spec.sessionId), shell.store.projection(spec.sessionId)),
  emptyState: (keys) =>
    `no session yet · type a prompt and enter starts one, or ${keys.chord("tree.summon")} picks one`,
  component: ConversationSlot,
  summon: {
    action: "pane.split",
    chords: "leader s",
    help: "new session pane",
    command: { name: "split", description: "open a new session pane beside this one" },
    spec: () => ({ kind: "conversation" }),
  },
  localActions: {
    "conversation.model": {
      chords: "leader o",
      help: "switch the model",
      command: {
        name: "model",
        aliases: ["models"],
        description: "switch this session's model",
        argument: {
          hint: "[provider/model]",
          choices: (shell) => modelChoices(modelsKnown(shell)),
        },
      },
    },
    "conversation.thinking": {
      chords: "leader v",
      help: "show or hide thinking",
      command: {
        name: "thinking",
        description: "show or hide the model's reasoning",
        argument: {
          hint: "[on|off]",
          choices: (shell) => thinkingChoices(focusedControls(shell).thinking),
        },
      },
    },
    "conversation.effort": {
      chords: "leader e",
      help: "next effort level",
      command: {
        name: "effort",
        description: "how much work each reply gets, low to max or the provider's default",
        argument: {
          hint: "[level]",
          choices: (shell) => effortChoices(focusedControls(shell).effort),
        },
      },
    },
    "conversation.compact": {
      chords: "leader shift+c",
      help: "compact the context",
      command: { name: "compact", description: "fold the older conversation into a summary" },
    },
    "conversation.rename": {
      chords: "leader shift+r",
      help: "rename the session",
      command: { name: "rename", description: "give this session a title" },
    },
    "conversation.export": {
      chords: "leader shift+e",
      help: "save the session as a page",
      command: {
        name: "export",
        description: "save this session as a self-contained page",
      },
    },
    "conversation.export-file": {
      chords: "none",
      help: "export into the workspace",
      command: {
        name: "export-file",
        description: "write this session's page into the workspace folder",
      },
    },
    "conversation.undo": {
      chords: "none",
      help: "undo the last prompt",
      command: { name: "undo", description: "take back the last prompt, its turn and its files" },
    },
    "conversation.redo": {
      chords: "none",
      help: "redo what undo took",
      command: { name: "redo", description: "bring back what the last undo took" },
    },
    "conversation.restore-turn": {
      chords: "none",
      help: "restore to before a turn",
      command: {
        name: "restore-turn",
        description: "put the session and its files back to before the focused turn, or the latest",
      },
    },
    "conversation.retry": {
      chords: "none",
      help: "send a stopped or failed prompt again",
      command: {
        name: "retry",
        description: "send the latest interrupted or failed prompt again",
      },
    },
    "conversation.fork-turn": {
      chords: "none",
      help: "fork at a turn",
      command: {
        name: "fork-turn",
        description: "start a new session from the end of the focused turn, or the latest",
      },
    },
    "conversation.latest": {
      chords: "leader end",
      help: "jump to the latest",
      command: { name: "latest", description: "scroll to the newest line and follow it again" },
    },
    "conversation.cost": {
      chords: "none",
      help: "cost per model",
      command: { name: "cost", description: "tokens and spend for each model this session ran" },
    },
    "conversation.forget": {
      chords: "leader shift+x",
      help: "forget a prompt or tool result",
      command: {
        name: "forget",
        description:
          "take an earlier prompt or tool result out of the model's context: /forget [replacement]",
        argument: { hint: "[replacement]" },
      },
    },
    "conversation.preset-tighter": {
      chords: "leader [",
      help: "tighter permissions",
      command: { name: "preset-tighter", description: "move the permission preset toward careful" },
    },
    "conversation.preset-looser": {
      chords: "leader ]",
      help: "looser permissions",
      command: { name: "preset-looser", description: "move the permission preset toward open" },
    },
    "conversation.preset-careful": {
      chords: "none",
      help: "careful preset",
      command: { name: "preset-careful", description: "ask before each core tool" },
    },
    "conversation.preset-standard": {
      chords: "none",
      help: "standard preset",
      command: { name: "preset-standard", description: "follow the configured rules" },
    },
    "conversation.preset-open": {
      chords: "none",
      help: "open preset",
      command: { name: "preset-open", description: "allow the core tools without asking" },
    },
    ...copyActions,
  },
  adornments: (spec, shell) => {
    const projection = shell.store.projection(spec.sessionId);
    const summary = shell.store.summary(spec.sessionId);
    const readings = shell.store.controls.readings(spec.sessionId);
    return {
      telemetry: telemetry(projection, readings.cost),
      context: sessionContextLevel(readings.context, projection.usage),
      arc: summary?.arc,
      bot: titleBot(summary, shell.store.surfaces.state.bots),
      inference: inferenceWords(shell.store.controlsOf(spec.sessionId)),
      hueRank: arcHueRank(summary, shell.store.surfaces.state.ordinals),
      quiet: shell.quiet?.has(spec.sessionId),
      ribbon: turnRibbon(shell, spec.sessionId),
      modeWord: shell.trust.untrusted()
        ? "untrusted"
        : projection.mode === undefined || projection.mode === "agent"
          ? undefined
          : projection.mode,
    };
  },
  lifecycle: (view, shell) => {
    const projection = shell.store.projection(view.spec.sessionId);
    const settled = settledState(projection);
    if (settled !== undefined) return settled;
    return shell.unseen(view, projection.usage.turns) ? "finished-unseen" : "idle";
  },
});

function ConversationSlot(props: PaneProps<ConversationSpec>) {
  const projection = () => props.shell.store.projection(props.spec.sessionId);
  const [pending, setPending] = createSignal<PendingAsk>();
  const [lines, setLines] = createSignal<readonly string[]>([]);
  const say = (...said: string[]): void => {
    setLines(said);
  };
  const knownName = lastKnownName(props.shell, () => props.spec.sessionId);
  let composerInput: HTMLTextAreaElement | undefined;
  let holdIfWriting: ((text: string) => boolean) | undefined;
  let page: HTMLDivElement | undefined;
  let pane: HTMLDivElement | undefined;
  const keyboard = useKeyboardScope();
  keepKeyboardHome(
    () => composerInput,
    () => props.focused && pending() === undefined,
  );
  revealWhatWaits({
    pane: () => props.id,
    root: () => page,
    revealing: () => props.shell.needsYou?.revealing(),
    painted: () => projection().entries.length,
  });

  createEffect(() => {
    const id = props.spec.sessionId;
    if (id === undefined) return;
    void props.shell.store.open(id);
    void props.shell.store.controls.watchReadings(id);
  });

  const [drafting, setDrafting] = createSignal(false);
  createEffect(() =>
    props.shell.drafts?.mark(props.id, drafting() ? props.spec.sessionId : undefined),
  );
  onCleanup(() => props.shell.drafts?.mark(props.id, undefined));

  const [sending, setSending] = createSignal(0);
  const [lostItsSession, setLostItsSession] = createSignal(false);
  createEffect(() => {
    if (held().protects(drafting())) return;
    const id = props.spec.sessionId;
    if (id === undefined || sending() > 0 || drafting() || !props.shell.store.gone(id)) return;
    props.shell.rebind(props.id, { kind: "conversation" });
    setLostItsSession(true);
  });
  const emptyLine = (): string =>
    lostItsSession() ? sessionGoneNotice : conversationPane.emptyState(props.shell.keys);

  createEffect(
    on(
      () => props.spec.sessionId,
      (id, previous) => {
        if (id !== previous) setPending(undefined);
      },
    ),
  );
  createEffect(() => {
    const id = props.spec.sessionId;
    if (id === undefined || !props.shell.store.trashed(id)) return;
    setPending(restoreOffer(props.shell, id, knownName(), say));
  });

  const talk = followLedgerTalk(props.shell, () => props.spec.sessionId, {
    root: () => pane,
    say,
    returnHome: () => keyboard?.returnHome(),
  });
  const leave = props.shell.closePane;
  const [returned, setReturned] = createSignal<DraftSeed>();
  const bound = createMemo(() => props.spec.sessionId);
  const model = conversationModel(props.shell, bound, say);
  let revision = 0;
  let closed = false;
  onCleanup(() => {
    closed = true;
  });
  createEffect(
    on(
      bound,
      () => {
        revision++;
        setSending(0);
        model.setRefusal(undefined);
        setReturned(undefined);
        setLines([]);
      },
      { defer: true },
    ),
  );
  const memory = (id: string | undefined) => props.shell.drafts?.memory(props.id, id);
  const here = (id: string | undefined) => !closed && bound() === id;
  const preserve = (id: string | undefined, text: string) => {
    if (here(id)) {
      if (!composerInput?.value) setReturned({ text });
      return;
    }
    const held = memory(id);
    if (held && !held.recall()) held.keep({ text, pastes: [] });
  };
  const failed = (id: string | undefined, text: string, cause: unknown) => {
    const writing = !!composerInput?.value;
    preserve(id, text);
    if (!here(id)) return;
    if (cause instanceof PromptRefusal) {
      model.setRefusal({
        title: writing ? "earlier message not sent" : "message not sent",
        detail: cause.message,
      });
      if (writing) say("↑ in an empty prompt recalls earlier messages");
    } else say(writing ? messageOf(cause) : promptReturnedNotice(messageOf(cause)));
  };
  const carryNextDraft = (from: string | undefined, session: string) => {
    if (from === session) return;
    const pending = memory(from);
    const draft = pending?.recall();
    if (!draft) return;
    memory(session)?.keep(draft);
    pending?.keep({ text: "", pastes: [] });
  };
  const start = async (id: string | undefined, text: string, visit: number) => {
    let recipient = id;
    const current = () => here(id) && visit === revision;
    const accept = (session: string) => {
      if (!current()) {
        recipient = undefined;
        preserve(id, text);
        return false;
      }
      recipient = session;
      carryNextDraft(id, session);
      return true;
    };
    if (!current()) return preserve(id, text);
    try {
      await props.shell.sessions.startSession(props.id, text, accept);
      if (id !== undefined && recipient !== undefined && here(recipient)) say(promptRehomedNotice);
    } catch (cause) {
      failed(recipient, text, cause);
    }
  };
  const delivering =
    (deliver: (text: string) => Promise<void>) =>
    async (text: string): Promise<void> => {
      if (talk.ended()) return say(talk.endedLine());
      const id = bound();
      const visit = revision;
      setSending((count) => count + 1);
      setLines([]);
      model.setRefusal(undefined);
      setReturned(undefined);
      try {
        await deliver(text);
      } catch (cause) {
        failed(id, text, cause);
      } finally {
        if (visit === revision) setSending((count) => count - 1);
      }
    };
  const send = (behavior: SendBehavior) =>
    delivering(async (text) => {
      const sending = held().sendIfWaiting(text, behavior);
      if (sending) return sending;
      const id = props.spec.sessionId;
      const visit = revision;
      if (id === undefined) return start(id, text, visit);
      const outcome = await props.shell.store.prompt(id, text, behavior);
      if (outcome === "missing") await start(id, text, visit);
    });
  const sessionId = createMemo(() => props.spec.sessionId);
  const hold = (): string | undefined =>
    held().hold() ??
    composerHold(props.shell.server?.()) ??
    (props.shell.store.childOf(sessionId())?.state === "running" ? childAtWorkNotice : undefined);
  const paused = () => hold() !== undefined || talk.ended();
  const held = createMemo(() =>
    createSetAside(sessionId(), props.shell.store, paused, say, (text) => {
      if (!composerInput?.value) setReturned({ text });
    }),
  );
  const sendNow = delivering(async (text) => {
    const batch = held();
    const sending = batch.sendIfWaiting(text, "now");
    if (sending) return sending;
    const id = props.spec.sessionId;
    const visit = revision;
    if (id === undefined) return start(id, text, visit);
    const aside = await props.shell.store.sendNow(id, text);
    if (aside !== "missing" && (closed || visit !== revision)) return;
    if (aside === "missing") {
      return start(id, text, visit);
    }
    batch.keep(aside);
  });
  const queueKeys = createQueueEditor(
    queueEditsOf(props.shell, sessionId, projection, say, (draft) => held().bringBack(draft)),
  );
  const openSpill = (run: ToolRun): void => {
    const id = props.spec.sessionId;
    if (id !== undefined && run.spill !== undefined) {
      props.shell.openPane(spillOpening(id, run, run.spill));
    }
  };
  const resend = (text: string): void =>
    void send(projection().turn === undefined ? "steer" : "queue")(text);
  const retryLatest = (): void => {
    const prompt = latestResendable(projection());
    if (prompt === undefined) say(nothingToRetryNotice);
    else resend(prompt);
  };
  const interrupt = (): void => {
    const id = props.spec.sessionId;
    const replying = projection().turn !== undefined;
    if (id !== undefined) void props.shell.store.abort(id);
    if (!replying) props.shell.keysToTheStead?.();
  };

  const currentSession = () => props.spec.sessionId;
  const withSession = commandIn(currentSession, say);
  const history = conversationHistory(
    props.shell,
    currentSession,
    say,
    setPending,
    (text) => holdIfWriting?.(text) ?? false,
  );
  const turns = createTurnLedger(
    props.shell,
    () => props.spec.sessionId,
    say,
    setPending,
    (text) => setReturned({ text }),
  );
  const forgotten = createMemo(() =>
    forgottenPromptIds(props.shell.store.tree(props.spec.sessionId).snapshot),
  );
  const shownProjection = (): SessionProjection | undefined =>
    props.spec.sessionId === undefined ? undefined : projection();
  let tail: TailFollow | undefined;
  const controls: Record<string, (argument?: string) => void> = {
    ...sessionControlsOf(props.shell, () => props.spec.sessionId, say, setPending, model),
    ...turns.actions,
    "conversation.undo": withSession(history.undo),
    "conversation.redo": withSession(history.redo),
    ...copyVerbs(props.shell.host, shownProjection, say),
    "conversation.latest": () => tail?.resume(),
    "conversation.retry": retryLatest,
  };
  props.onAction((action, argument) => controls[action]?.(argument));

  const answerPending = (reply: string | boolean): void => {
    const asked = pending();
    setPending(undefined);
    void asked?.answer(reply);
  };

  const walkSeams = { page: () => pane, composer: () => composerInput };

  return (
    <div
      class="kw-conversation"
      ref={(root) => {
        pane = root;
        onCleanup(walkTranscript(root, walkSeams));
      }}
    >
      <div class="kw-page" ref={page}>
        <Show
          keyed
          when={props.spec.sessionId}
          fallback={
            <>
              <EmptyState line={emptyLine()} />
              <Show when={props.shell.store.state.summaries.length === 0}>
                <FirstRun keys={props.shell.keys} />
              </Show>
            </>
          }
        >
          <Announcements projection={projection()} />
          <Show when={blankSessionLine(props.shell, props.spec.sessionId)}>
            {(line) => <EmptyState line={line()} />}
          </Show>
          <ConversationPane
            projection={projection()}
            onAnswerAsk={(callId, verdict, scope, reason, note) =>
              props.shell.client.answerAsk(callId, verdict, scope, reason, note)
            }
            askChords={askChordsOf(props.shell.keys)}
            quiet={props.shell.quiet?.has(props.spec.sessionId)}
            onOpenSession={props.shell.sessions.openSession}
            botLabel={(name) => botNamed(name, props.shell.store.surfaces.state.bots)}
            askAccepted={props.shell.trustSetup?.acceptedScopeOf}
            ledger={turns.ledger()}
            ledgerVerbs={turns.verbs}
            redoable={props.shell.store.controlsOf(props.spec.sessionId).redoable}
            forgotten={forgotten()}
            onOpenSpill={openSpill}
            latestChord={props.shell.keys.chord("conversation.latest")}
            tailRef={(following) => {
              tail = following;
              onCleanup(() => {
                if (tail === following) tail = undefined;
              });
            }}
            onResend={resend}
            untrusted={props.shell.trust.untrusted()}
            waiting={
              props.spec.sessionId === undefined ? undefined : sessionWait(props.spec.sessionId)
            }
          />
        </Show>
      </div>
      <Show when={!talk.ended() && !pending() && model.note()}>
        {(note) => <ModelHelp note={note()} settings={model.settings} />}
      </Show>
      <ControlRow
        ask={pending()?.ask}
        lines={queueKeys.editing() ? [queueHint] : lines()}
        onAnswer={answerPending}
        onConfirm={answerPending}
        onDismiss={() => setPending(undefined)}
      />
      <LedgerBand
        talk={talk}
        leaveKey={props.shell.keys.chord("pane.close")}
        onLeave={leave === undefined ? undefined : () => leave(props.id)}
        returnHome={() => keyboard?.returnHome()}
      />
      <Show when={!talk.ended()}>
        <Composer
          queue={projection().queue}
          busy={projection().turn !== undefined}
          seed={returned() ?? props.shell.store.controls.seed(props.spec.sessionId)}
          hold={hold()}
          onSteer={(text) => void send("steer")(text)}
          onQueue={(text) => void send("queue")(text)}
          onNow={(text) => void held().receive(() => sendNow(text))}
          onInterrupt={interrupt}
          queueKeys={queueKeys}
          commands={props.shell.commands}
          commandScope="conversation"
          onCommands={
            props.shell.commands === undefined
              ? undefined
              : () => props.shell.commands?.find("palette")?.run()
          }
          inputRef={(input, hold) => {
            composerInput = input;
            holdIfWriting = hold;
            onCleanup(() => {
              if (composerInput !== input) return;
              composerInput = undefined;
              holdIfWriting = undefined;
            });
          }}
          onDraft={setDrafting}
          memory={memory(bound())}
        />
      </Show>
    </div>
  );
}

type Say = (...lines: string[]) => void;

function queueEditsOf(
  shell: ShellSeams,
  sessionId: () => string | undefined,
  projection: () => SessionProjection,
  say: Say,
  bringBack: QueueEdits["bringBack"],
): QueueEdits {
  const store = shell.store;
  const inSession = (run: (id: string) => Promise<void>): void => {
    const id = sessionId();
    if (id !== undefined) void run(id);
  };
  return {
    queue: () => projection().queue,
    move: (prompt, to) =>
      inSession(async (id) => {
        const moved = await store.moveQueued(id, prompt.id, to);
        if (typeof moved === "string") say(queueRefusalNotice(moved));
      }),
    cancel: (prompt) =>
      inSession(async (id) => {
        const cancelled = await store.cancelQueued(id, prompt.id);
        if (typeof cancelled === "string") say(queueRefusalNotice(cancelled));
      }),
    sendNow: (prompt) =>
      inSession(async (id) => {
        const cancelled = await store.cancelQueued(id, prompt.id);
        if (typeof cancelled === "string") return say(queueRefusalNotice(cancelled));
        await store.prompt(id, prompt.text, "steer");
      }),
    bringBack,
  };
}

function queueRefusalNotice(refusal: QueueRefusal): string {
  switch (refusal) {
    case "crosses-steer":
      return "steered prompts run before queued ones · that move would cross one";
    case "out-of-range":
      return "that prompt is already at the end of the queue";
    case "missing":
      return sessionGoneNotice;
    case "unknown-item":
      return "that prompt already left the queue";
  }
}

function commandIn(sessionId: () => string | undefined, say: Say) {
  return (run: (id: string, argument?: string) => Promise<void> | void) =>
    (argument?: string): void => {
      const id = sessionId();
      if (id === undefined) say("no session here yet · send a prompt first");
      else void run(id, argument);
    };
}

function sessionControlsOf(
  shell: ShellSeams,
  sessionId: () => string | undefined,
  say: Say,
  ask: (pending: PendingAsk | undefined) => void,
  model: ReturnType<typeof conversationModel>,
): Record<string, (argument?: string) => void> {
  const store = shell.store;
  const verbs = store.controls;
  const withSession = commandIn(sessionId, say);
  const report = <Reading,>(
    reading: Reading,
    settled: (answer: Exclude<Reading, "missing" | ControlRefusal>) => string,
  ): void => {
    if (isSettled(reading)) say(settled(reading));
    else say(refusalNotice(reading as "missing" | ControlRefusal));
  };

  const choosePreset = async (name: PresetName): Promise<void> => {
    const reading = await verbs.setPreset(name);
    if (!isControlRefusal(reading)) return say(presetNotice(reading.from, reading.to));
    if (reading.refused !== "needs-confirmation") return say(reading.detail);
    ask({
      ask: { kind: "confirm", question: looseningQuestion(verbs.state.preset, name) },
      answer: async (agreed) => {
        if (agreed !== true) return say(leftUnchanged);
        const confirmed = await verbs.setPreset(name, true);
        say(
          isControlRefusal(confirmed)
            ? confirmed.detail
            : presetNotice(confirmed.from, confirmed.to),
        );
      },
    });
  };
  const stepPreset = (direction: PresetDirection) => (): void => {
    const active: ActivePreset | undefined = verbs.state.preset;
    const target = presetStep(active, direction);
    if (target === undefined) say(unsteppableNotice(active, direction));
    else void choosePreset(target);
  };

  const beginForget = async (id: string, argument?: string): Promise<void> => {
    if (store.projection(id).turn !== undefined) return say(turnRunningNotice);
    const replacement = replacementOf(argument);
    await store.openTree(id, { force: true });
    const snapshot = store.tree(id).snapshot;
    const options = snapshot === undefined ? [] : forgetOptions(snapshot);
    if (snapshot === undefined || options.length === 0) return say(nothingToForgetNotice);
    ask({
      ask: {
        kind: "pick",
        label: replacement === undefined ? "forget" : "rewrite",
        hint: forgetPickerHint(replacement !== undefined),
        options,
      },
      answer: async (chosen) => {
        const entryId = String(chosen);
        report(await verbs.forget(id, entryId, replacement), () =>
          forgetNotice(forgottenWhat(snapshot, entryId), replacement),
        );
      },
    });
  };

  return {
    "conversation.model": withSession((id, reference) => model.choose(id, reference, ask)),
    "conversation.thinking": withSession(async (id, argument) => {
      const on = thinkingFrom(argument, store.controlsOf(id).thinking === true);
      if (on === undefined) return say(`thinking takes on or off · ${thinkingUsage}`);
      report(await verbs.setThinking(id, on), (answer) =>
        thinkingNotice(answer.thinking, shell.keys.chord("conversation.thinking")),
      );
    }),
    "conversation.effort": withSession(async (id, argument) => {
      const choice = effortFrom(argument, store.controlsOf(id).effort);
      if (choice.kind === "unknown") return say(`unknown effort ${choice.word} · ${effortUsage}`);
      report(await verbs.setEffort(id, choice.level), (answer) => effortNotice(answer.effort));
    }),
    "conversation.compact": withSession(async (id) => {
      say(compactingNotice);
      report(await verbs.compact(id), compactNotice);
    }),
    "conversation.rename": withSession((id) =>
      ask({
        ask: { kind: "text", label: "title", initial: currentTitle(shell, id), choices: [] },
        answer: async (title) => {
          report(await verbs.rename(id, String(title)), (renamed) => `renamed · ${renamed.title}`);
        },
      }),
    ),
    "conversation.export": withSession(async (id) => {
      const reading = await verbs.exportSession(id);
      if (!isSettled(reading)) return say(refusalNotice(reading));
      if (!("html" in reading)) return say(`session page written to ${reading.file}`);
      const saved = await shell.host
        .saveAs(pageNameFor(currentTitle(shell, id)), reading.html)
        .catch(saveFailedWith);
      say(exportedNotice(reading.html, saved));
    }),
    "conversation.export-file": withSession(async (id) => {
      report(await verbs.exportSession(id, { out: "." }), (exported) =>
        "file" in exported
          ? `session page written to ${exported.file}`
          : "the server sent the page inline",
      );
    }),
    "conversation.forget": withSession((id, argument) => beginForget(id, argument)),
    "conversation.cost": withSession(async (id) => {
      await verbs.watchReadings(id);
      const cost = verbs.readings(id).cost;
      if (cost === undefined) say("this session is gone");
      else say(...costReadout(cost, store.controlsOf(id).model));
    }),
    "conversation.preset-tighter": stepPreset("tighter"),
    "conversation.preset-looser": stepPreset("looser"),
    "conversation.preset-careful": () => void choosePreset("careful"),
    "conversation.preset-standard": () => void choosePreset("standard"),
    "conversation.preset-open": () => void choosePreset("open"),
  };
}

function focusedControls(shell: ShellSeams): SessionControls {
  return shell.store.controlsOf(shell.currentSession());
}

function modelsKnown(shell: ShellSeams): ModelsKnown {
  const current = focusedControls(shell).model;
  const sessionId = shell.currentSession();
  const others = shell.store.state.summaries.filter((summary) => summary.id !== sessionId);
  return {
    models: shell.store.controls.models(),
    current,
    elsewhere: (model) => others.filter((summary) => summary.model === model).length,
  };
}

function currentTitle(shell: ShellSeams, id: string): string {
  const title = shell.store.controlsOf(id).title;
  return title === undefined || title === untitled ? "" : title;
}

const untitled = "(untitled session)";

function settledState(projection: SessionProjection): LifecycleState | undefined {
  if (projection.turn !== undefined) return "working";
  if (projection.entries.some((entry) => entry.kind === "tool" && entry.run.phase === "asking")) {
    return "needs-you";
  }
  const last = projection.entries.at(-1);
  if (last?.kind === "ending") return last.outcome === "failed" ? "failed" : undefined;
  return last?.kind === "notice" && last.level === "error" ? "failed" : undefined;
}

export const nothingToRetryNotice = "no interrupted or failed prompt to send again here";

export const loadingSessionLine = "reading this session from the server";

export const childStartingLine = "this child has not said anything yet · its work streams here";

export const emptySessionLine = "nothing in this session yet · type a prompt below to start it";

function blankSessionLine(shell: ShellSeams, sessionId: string | undefined): string | undefined {
  const projection = shell.store.projection(sessionId);
  if (sessionId === undefined || projection.entries.length > 0 || projection.turn !== undefined) {
    return undefined;
  }
  if (shell.store.state.loading[sessionId] === true) return loadingSessionLine;
  return shell.store.childOf(sessionId)?.state === "running" ? childStartingLine : emptySessionLine;
}

function latestResendable(projection: SessionProjection): string | undefined {
  const ending = projection.entries.findLast((entry) => entry.kind === "ending");
  return ending?.kind === "ending" ? ending.prompt : undefined;
}

function restoreOffer(
  shell: ShellSeams,
  sessionId: string,
  name: string | undefined,
  say: Say,
): PendingAsk {
  return {
    ask: { kind: "confirm", question: trashedQuestion(name ?? "this session") },
    answer: async (agreed) => {
      if (agreed !== true) return say(leftInTrashNotice);
      say(restoreNotice(await shell.store.restore(sessionId), name));
    },
  };
}

interface KnownName {
  readonly sessionId: string;
  readonly name: string;
}

function lastKnownName(
  shell: ShellSeams,
  sessionId: () => string | undefined,
): () => string | undefined {
  const known = createMemo<KnownName | undefined>((previous) => {
    const id = sessionId();
    const summary = shell.store.summary(id);
    if (summary !== undefined) {
      return { sessionId: summary.id, name: sessionName(summary, shell.store.projection(id)) };
    }
    return previous?.sessionId === id ? previous : undefined;
  });
  return () => known()?.name;
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function saveFailedWith(cause: unknown): SaveOutcome {
  const reason = messageOf(cause).replace(relayedPrefix, "");
  return { saved: false, refused: "failed", detail: `the save dialog failed · ${reason}` };
}

const relayedPrefix = /^Error invoking remote method '[^']*': (?:\w*Error: )?/;
