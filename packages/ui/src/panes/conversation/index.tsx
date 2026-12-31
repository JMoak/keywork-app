import {
  type EndingEntry,
  forgottenPromptIds,
  type SessionControls,
  type SessionProjection,
  type ToolRun,
} from "@keywork-app/client";
import {
  type ActivePreset,
  type ControlRefusal,
  isControlRefusal,
  type PresetName,
  type QueuedPrompt,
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
import {
  broughtBackNotice,
  createQueueEditor,
  type QueueEdits,
  queueHint,
  setAsideNotice,
} from "../../composer/queue-editor.ts";
import type { SaveOutcome } from "../../host/port.ts";
import { sessionContextLevel } from "../../instruments/context.ts";
import { costReadout } from "../../instruments/cost-report.ts";
import { askChordsOf } from "../../page/ask-card.tsx";
import type { TailFollow } from "../../page/follow.ts";
import { ConversationPane } from "../../page/pane.tsx";
import type { DraftSeed } from "../../shell/controls-store.ts";
import { useKeyboardScope } from "../../shell/keyboard-claim.ts";
import {
  candidateOf,
  type ModelsReading,
  modelsOffered,
  modelsReadingOf,
  onlyTalksNote,
  startingModelOnlyTalksNote,
  talkingReadingOf,
  whyNoModelAnswers,
} from "../../shell/models.ts";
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
import { type ControlAsk, ControlRow } from "./control-row.tsx";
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
import {
  connectAsk,
  modelsAsk,
  type RefusedPrompt,
  refusedPromptOf,
  setTalkingModel,
  wayOnAfter,
} from "./refused.ts";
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

interface PendingAsk {
  readonly ask: ControlAsk;
  readonly answer: (reply: string | boolean) => Promise<void>;
}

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

  const [lostItsSession, setLostItsSession] = createSignal(false);
  createEffect(() => {
    const id = props.spec.sessionId;
    if (id === undefined || !props.shell.store.gone(id)) return;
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
  const models = (): ModelsReading => modelsReadingOf(props.shell);
  const creatureHere = (): string | undefined =>
    props.shell.store.summary(props.spec.sessionId)?.bot;
  const offerTheWayOn = async (refused: RefusedPrompt, text: string): Promise<void> => {
    const way = wayOnAfter(refused, modelsOffered(await models().read()));
    if (way.kind === "words") return say(refused.reason);
    if (way.kind === "connect") offerToConnect(refused.reason);
    else offerModels(refused.reason, way.models, text);
  };
  const offerToConnect = (reason: string | undefined): void => {
    setPending({ ask: connectAsk(reason), answer: async () => openConnect() });
  };
  const offerModels = (
    reason: string | undefined,
    offered: readonly string[],
    text: string | undefined,
  ): void => {
    setPending({
      ask: modelsAsk(reason, offered),
      answer: (chosen) => talkOn(String(chosen), text),
    });
  };
  const openConnect = (): void =>
    props.shell.onboarding?.connect(props.shell.workspace, (model) => talkOn(model, undefined));
  const chatOnly = (): string | undefined => {
    const creature = creatureHere();
    if (creature === undefined) return undefined;
    const talking = talkingReadingOf(props.shell).of(creature);
    return talking === undefined
      ? startingModelOnlyTalksNote(
          models().report()?.conversation,
          candidateOf(props.shell.store.controlsOf(props.spec.sessionId).model ?? ""),
        )
      : onlyTalksNote(talking);
  };
  const failedForWantOfAModel = async (prompt: string | undefined): Promise<void> => {
    const report = await models().read();
    const code = whyNoModelAnswers(report);
    if (code === undefined) return;
    const way = wayOnAfter({ reason: "", code }, modelsOffered(report));
    if (way.kind === "connect") offerToConnect(undefined);
    else if (way.kind === "models") offerModels(undefined, way.models, prompt);
  };
  createEffect(
    on(
      () => liveFailure(projection()),
      (failed) => {
        if (failed !== undefined) void failedForWantOfAModel(failed.prompt);
      },
      { defer: true },
    ),
  );
  const talkOn = async (reference: string, text: string | undefined): Promise<void> => {
    const id = props.spec.sessionId;
    if (id === undefined) return;
    const setting = { client: props.shell.client, controls: props.shell.store.controls };
    const set = await setTalkingModel(setting, id, creatureHere(), reference);
    if (!set.ok && set.usable.length > 0) return offerModels(set.reason, set.usable, text);
    if (!set.ok) return say(set.reason);
    if (text !== undefined) void send("queue")(text);
  };
  const delivering =
    (deliver: (text: string) => Promise<void>) =>
    async (text: string): Promise<void> => {
      if (talk.ended()) return say(talk.endedLine());
      setLines([]);
      setReturned(undefined);
      try {
        await deliver(text);
      } catch (cause) {
        setReturned({ text });
        const refused = refusedPromptOf(cause);
        if (refused === undefined) say(promptReturnedNotice(messageOf(cause)));
        else await offerTheWayOn(refused, text);
      }
    };
  const send = (behavior: SendBehavior) =>
    delivering(async (text) => {
      const id = props.spec.sessionId;
      if (id === undefined) return props.shell.sessions.startSession(props.id, text);
      const outcome = await props.shell.store.prompt(id, text, behavior);
      if (outcome !== "missing") return;
      await props.shell.sessions.startSession(props.id, text);
      say(promptRehomedNotice);
    });
  const [setAside, setSetAside] = createSignal<readonly QueuedPrompt[]>([]);
  const sendNow = delivering(async (text) => {
    const id = props.spec.sessionId;
    if (id === undefined) return props.shell.sessions.startSession(props.id, text);
    const aside = await props.shell.store.sendNow(id, text);
    if (aside === "missing") {
      await props.shell.sessions.startSession(props.id, text);
      return say(promptRehomedNotice);
    }
    if (aside.length === 0) return;
    setSetAside((held) => [...held, ...aside]);
    say(setAsideNotice(setAside().length));
  });
  const queueKeys = createQueueEditor(
    queueEditsOf(props.shell, () => props.spec.sessionId, projection, say, {
      held: setAside,
      clear: () => setSetAside([]),
    }),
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
    ...sessionControlsOf(props.shell, () => props.spec.sessionId, say, setPending),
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

  const walkSeams = { page: () => page, composer: () => composerInput };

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
          when={props.spec.sessionId !== undefined}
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
          <Show when={chatOnly()}>{(why) => <p class="kw-conversation-note">{why()}</p>}</Show>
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
            }}
            onResend={resend}
            untrusted={props.shell.trust.untrusted()}
            waiting={
              props.spec.sessionId === undefined ? undefined : sessionWait(props.spec.sessionId)
            }
          />
        </Show>
      </div>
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
          hold={
            composerHold(props.shell.server?.()) ??
            (props.shell.store.childOf(props.spec.sessionId)?.state === "running"
              ? childAtWorkNotice
              : undefined)
          }
          onSteer={(text) => void send("steer")(text)}
          onQueue={(text) => void send("queue")(text)}
          onNow={(text) => void sendNow(text)}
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
          memory={props.shell.drafts?.memory(props.id, props.spec.sessionId)}
        />
      </Show>
    </div>
  );
}

type Say = (...lines: string[]) => void;

interface SetAside {
  held(): readonly QueuedPrompt[];
  clear(): void;
}

function queueEditsOf(
  shell: ShellSeams,
  sessionId: () => string | undefined,
  projection: () => SessionProjection,
  say: Say,
  aside: SetAside,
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
    bringBack: () => {
      const held = aside.held();
      const id = sessionId();
      if (held.length === 0 || id === undefined) return false;
      aside.clear();
      void requeue(store, id, held).then(() => say(broughtBackNotice(held.length)));
      return true;
    },
  };
}

async function requeue(
  store: ShellSeams["store"],
  sessionId: string,
  prompts: readonly QueuedPrompt[],
): Promise<void> {
  for (const prompt of prompts) await store.prompt(sessionId, prompt.text, "queue");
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

  const switchModel = async (id: string, reference: string): Promise<void> => {
    report(await verbs.setModel(id, reference), (switched) => switched.notice);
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
    "conversation.model": withSession(async (id, reference) => {
      if (reference !== undefined) return switchModel(id, reference);
      const report = await modelsReadingOf(shell).read();
      const offered = report === undefined ? verbs.models() : modelsOffered(report);
      ask(
        offered.length === 0
          ? {
              ask: connectAsk(nothingConnected),
              answer: async () =>
                shell.onboarding?.connect(shell.workspace, (model) => switchModel(id, model)),
            }
          : {
              ask: modelsAsk(undefined, offered),
              answer: (chosen) => switchModel(id, String(chosen)),
            },
      );
    }),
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

export const nothingConnected = "no model is connected yet";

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

function liveFailure(projection: SessionProjection): EndingEntry | undefined {
  const last = projection.entries.at(-1);
  return last?.kind === "ending" && last.outcome === "failed" && !last.replay ? last : undefined;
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
