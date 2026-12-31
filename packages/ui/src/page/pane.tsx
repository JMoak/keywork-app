import {
  type AssistantEntry,
  detailLineLimit,
  type EndingEntry,
  type FlushEntry,
  type NoticeEntry,
  type PathMark,
  type RowSpan,
  type SessionProjection,
  summaryKindOf,
  type ThinkingEntry,
  type ToolEntry,
  type ToolRun,
  type TranscriptEntry,
  type TranscriptLedger,
  type TurnLedger,
  toolRowSpans,
  type UserEntry,
} from "@keywork-app/client";
import { keyworkProfile, type ProductProfile } from "@keywork-app/product";
import type {
  AnswerOutcome,
  AskScope,
  AskVerdict,
  DenyReason,
  PermissionAsk,
  RememberedScope,
  SummaryKind,
} from "@keywork-app/protocol";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Index,
  type JSX,
  Match,
  on,
  onCleanup,
  onMount,
  Show,
  Switch,
} from "solid-js";
import { createStore } from "solid-js/store";
import { useProductProfile } from "../chrome/product.ts";
import { AskCard, type AskChords } from "./ask-card.tsx";
import { type BotLabel, childRowSpans, openChildHint, plainBot } from "./child-row.ts";
import { type DisplayRun, displayRunLine, displayRuns } from "./display-run.ts";
import { followTail, type TailFollow } from "./follow.ts";
import { LedgerLine, type LedgerVerbs, ledgerFacts, markText } from "./ledger.tsx";
import { Markdown } from "./markdown.tsx";
import { answerLine, originLabel, reachLine } from "./origin.ts";
import "./page.css";

export type AskAnswerHandler = (
  callId: string,
  verdict: AskVerdict,
  scope?: AskScope,
  reason?: DenyReason,
  note?: string,
) => Promise<AnswerOutcome> | undefined;

export type AskAcceptance = (ask: PermissionAsk) => RememberedScope | undefined;

export interface ConversationPaneProps {
  projection: SessionProjection;
  title?: string | undefined;
  onAnswerAsk?: AskAnswerHandler | undefined;
  askChords?: AskChords | undefined;
  quiet?: boolean | undefined;
  onOpenSession?: ((sessionId: string) => void) | undefined;
  botLabel?: BotLabel | undefined;
  askAccepted?: AskAcceptance | undefined;
  ledger?: TranscriptLedger | undefined;
  ledgerVerbs?: LedgerVerbs | undefined;
  redoable?: boolean | undefined;
  forgotten?: ReadonlySet<string> | undefined;
  onOpenSpill?: ((run: ToolRun) => void) | undefined;
  latestChord?: string | undefined;
  tailRef?: ((tail: TailFollow) => void) | undefined;
  onResend?: ((prompt: string) => void) | undefined;
  untrusted?: boolean | undefined;
  waiting?: string | undefined;
}

export type Voice = "user" | "agent" | "machine" | "summary" | "blank";

export const voiceGlyph: Record<Voice, string> = {
  user: "█",
  agent: "▓",
  machine: "░",
  summary: "¶",
  blank: " ",
};

export const summaryWords: Readonly<Record<SummaryKind, string>> = {
  compaction: "compacted history",
  branch_summary: "branch summary",
};

export const forgottenTag = "forgotten · out of the model's context";

export function flushLine(flush: Pick<FlushEntry, "facts" | "settled">): string {
  if (!flush.settled) return "memory flush · the model is choosing what to keep";
  const kept = flush.facts.length;
  if (kept === 0) return "memory flush · nothing worth keeping";
  return `memory flush · ${kept === 1 ? "1 fact" : `${kept} facts`} kept`;
}

export const openSpillHint: RowSpan = {
  text: " ·· o opens the spill",
  tone: "meta",
  part: "spill",
};

export function ConversationPane(props: ConversationPaneProps) {
  const profile = useProductProfile();
  const [folds, setFolds] = createStore<Record<number, boolean>>({});
  const unfolded = (index: number): boolean => folds[index] === true;
  const toggle = (index: number): void => setFolds(index, !unfolded(index));
  const [ledgerFolds, setLedgerFolds] = createStore<Record<number, boolean>>({});
  const [runFolds, setRunFolds] = createStore<Record<number, boolean>>({});
  const displayed = createMemo(() => displayRuns(props.projection.entries));
  const runHeadedAt = (index: number): DisplayRun | undefined => {
    const run = displayed().get(index);
    return run?.head === index ? run : undefined;
  };
  const foldedIntoItsRun = (index: number): boolean => {
    const run = displayed().get(index);
    return run !== undefined && runFolds[run.head] !== true;
  };
  const closingAt = createMemo(
    () => new Map((props.ledger?.turns ?? []).map((turn) => [turn.end, turn])),
  );
  const closing = (index: number): TurnLedger | undefined =>
    props.waiting !== undefined && index === props.projection.entries.length - 1
      ? undefined
      : closingAt().get(index);
  let scroller: HTMLElement | undefined;
  let transcript: HTMLOListElement | undefined;
  let tail: TailFollow | undefined;
  const [behind, setBehind] = createSignal(false);
  onMount(() => {
    if (scroller === undefined || transcript === undefined) return;
    const following = followTail(scroller, transcript, (now) => setBehind(!now));
    tail = following;
    props.tailRef?.(following);
    onCleanup(() => following.dispose());
  });
  const questionCarried = createMemo(() => props.projection.entries.some(asksAcrossAStop));
  const answeredByItsQuestion = (entry: TranscriptEntry, index: number): boolean =>
    entry.kind === "ending" &&
    entry.outcome === "shutdown" &&
    (questionCarried() || carriedOnByAnAnswer(props.projection.entries, index));
  // The first size notification can precede the saved history. An empty pane
  // and a replay with no live prompt must be different states for following.
  const sentAt = createMemo(() =>
    props.projection.entries.length === 0 ? undefined : lastSentPrompt(props.projection),
  );
  createEffect(
    on(sentAt, (sent, before) => {
      if (sent !== undefined && (before === undefined || sent > before)) tail?.resume();
    }),
  );
  return (
    <section class="kw-pane" aria-label="conversation" ref={scroller}>
      <ol class="kw-transcript" role="log" aria-live="off" ref={transcript}>
        <For each={props.ledger?.opening ?? []}>
          {(mark) => <MarkRow mark={mark} redoable={props.redoable} />}
        </For>
        <Index each={props.projection.entries}>
          {(entry, index) => (
            <>
              <Show when={runHeadedAt(index)}>
                {(run) => (
                  <DisplayRunRow
                    run={run()}
                    unfolded={runFolds[index] === true}
                    onToggle={() => setRunFolds(index, (open) => !open)}
                  />
                )}
              </Show>
              <Show when={!foldedIntoItsRun(index) && !answeredByItsQuestion(entry(), index)}>
                <Entry
                  entry={entry()}
                  forgotten={isForgotten(entry(), props.forgotten)}
                  summary={summaryKindOf(props.projection, entry())}
                  streaming={props.projection.streaming === index}
                  unfolded={unfolded(index)}
                  onToggle={() => toggle(index)}
                  onAnswerAsk={props.onAnswerAsk}
                  askChords={props.askChords}
                  quiet={props.quiet}
                  onOpenSession={props.onOpenSession}
                  botLabel={props.botLabel}
                  askAccepted={props.askAccepted}
                  onOpenSpill={props.onOpenSpill}
                  onResend={props.onResend}
                  untrusted={props.untrusted}
                  queuedBehind={callsQueuedBehind(props.projection.entries, index)}
                  callAnswered={callAnsweredBy(props.projection.entries, entry())}
                />
              </Show>
              <Show when={closing(index)}>
                {(turn) => (
                  <TurnClose
                    turn={turn()}
                    verbs={props.ledgerVerbs}
                    redoable={props.redoable}
                    unfolded={ledgerFolds[turn().head] === true}
                    onToggle={() => setLedgerFolds(turn().head, (open) => !open)}
                  />
                )}
              </Show>
            </>
          )}
        </Index>
        <Show
          when={props.waiting ?? (awaitingTheModel(props.projection) ? workingLine : undefined)}
        >
          {(line) => (
            <Row voice="agent" streaming>
              <p class="kw-working">{line()}</p>
            </Row>
          )}
        </Show>
      </ol>
      <Show when={behind()}>
        <button
          type="button"
          class="kw-latest"
          tabIndex={-1}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => tail?.resume()}
        >
          {latestLine(props.latestChord)}
        </button>
      </Show>
      <p class="kw-masthead-tier" aria-hidden="true">
        <span class="kw-masthead-name">{props.title ?? headline(props.projection, profile)}</span>
      </p>
    </section>
  );
}

export function lastSentPrompt(projection: SessionProjection): number {
  return projection.entries.findLastIndex((entry) => entry.kind === "user" && !entry.replay);
}

export const workingLine = "working";

export function latestLine(chord: string | undefined): string {
  return chord === undefined ? "↓ latest" : `↓ latest · ${chord}`;
}

export function awaitingTheModel(projection: SessionProjection): boolean {
  if (projection.turn === undefined || projection.streaming !== undefined) return false;
  const last = projection.entries.at(-1);
  if (last?.kind === "thinking") return last.sealed === true;
  return last?.kind !== "tool" || (last.run.phase !== "running" && last.run.phase !== "asking");
}

export interface PromptFold {
  readonly head: string;
  readonly rest: string;
}

export const promptFoldLines = 12;
export const promptFoldChars = 2_000;

export function promptFold(text: string): PromptFold | undefined {
  const cut = Math.min(lineBreakAfter(text, promptFoldLines), promptFoldChars);
  if (cut >= text.length) return undefined;
  const hiddenLines = linesIn(text.slice(cut)) - 1;
  const rest =
    hiddenLines > 0
      ? `${hiddenLines} more ${hiddenLines === 1 ? "line" : "lines"}`
      : `${text.length - cut} more characters`;
  return { head: text.slice(0, cut), rest };
}

export function headline(
  projection: SessionProjection,
  profile: ProductProfile = keyworkProfile,
): string {
  const first = projection.entries.find(
    (entry) => entry.kind === "user" && summaryKindOf(projection, entry) === undefined,
  );
  return first?.kind === "user" ? first.text : profile.name;
}

export function wordCount(text: string): string {
  const words = text.split(/\s+/).filter((word) => word !== "").length;
  return words === 1 ? "1 word" : `${words} words`;
}

interface EntryProps {
  entry: TranscriptEntry;
  forgotten: boolean;
  summary: SummaryKind | undefined;
  streaming: boolean;
  unfolded: boolean;
  onToggle: () => void;
  onAnswerAsk?: AskAnswerHandler | undefined;
  askChords?: AskChords | undefined;
  quiet?: boolean | undefined;
  onOpenSession?: ((sessionId: string) => void) | undefined;
  botLabel?: BotLabel | undefined;
  askAccepted?: AskAcceptance | undefined;
  onOpenSpill?: ((run: ToolRun) => void) | undefined;
  onResend?: ((prompt: string) => void) | undefined;
  queuedBehind?: number | undefined;
  untrusted?: boolean | undefined;
  callAnswered?: string | undefined;
}

function Entry(props: EntryProps) {
  const entry = () => props.entry;
  return (
    <Switch>
      <Match when={props.summary !== undefined && as<UserEntry>(entry(), "user")}>
        {(user) => (
          <Row voice="summary" replay={user().replay}>
            <button
              type="button"
              class="kw-summary"
              data-walk=""
              aria-expanded={props.unfolded}
              onClick={() => props.onToggle()}
            >
              {summaryWords[props.summary ?? "compaction"]} · {wordCount(user().text)}
            </button>
            <Show when={props.unfolded}>
              <p class="kw-summary-text">{user().text}</p>
            </Show>
          </Row>
        )}
      </Match>
      <Match when={as<UserEntry>(entry(), "user")}>
        {(user) => (
          <PromptRow
            user={user()}
            forgotten={props.forgotten}
            unfolded={props.unfolded}
            onToggle={() => props.onToggle()}
            callAnswered={props.callAnswered}
          />
        )}
      </Match>
      <Match when={as<FlushEntry>(entry(), "flush")}>
        {(flush) => (
          <Row voice="machine" replay={flush().replay}>
            <button
              type="button"
              class="kw-flush"
              data-walk=""
              aria-expanded={props.unfolded}
              onClick={() => props.onToggle()}
            >
              {flushLine(flush())}
            </button>
            <Show when={props.unfolded && flush().facts.length > 0}>
              <ul class="kw-flush-facts">
                <For each={flush().facts}>{(fact) => <li>{fact}</li>}</For>
              </ul>
            </Show>
          </Row>
        )}
      </Match>
      <Match when={as<AssistantEntry>(entry(), "assistant")}>
        {(assistant) => (
          <Row
            voice="agent"
            replay={assistant().replay}
            streaming={props.streaming && !assistant().settled}
          >
            <div class="kw-prose">
              <Markdown source={assistant().text} />
            </div>
          </Row>
        )}
      </Match>
      <Match when={as<ThinkingEntry>(entry(), "thinking")}>
        {(thinking) => (
          <Row voice="agent" replay={thinking().replay}>
            <button
              type="button"
              class="kw-thinking"
              data-walk=""
              aria-expanded={props.unfolded}
              onClick={() => props.onToggle()}
            >
              thinking · {wordCount(thinking().text)}
            </button>
            <Show when={props.unfolded}>
              <p class="kw-thinking-text">{thinking().text}</p>
            </Show>
          </Row>
        )}
      </Match>
      <Match when={as<ToolEntry>(entry(), "tool")}>
        {(tool) => (
          <ToolRow
            tool={tool()}
            queuedBehind={props.queuedBehind}
            untrusted={props.untrusted}
            unfolded={props.unfolded}
            onToggle={() => props.onToggle()}
            onAnswerAsk={props.onAnswerAsk}
            askChords={props.askChords}
            quiet={props.quiet}
            onOpenSession={props.onOpenSession}
            botLabel={props.botLabel}
            askAccepted={props.askAccepted}
            onOpenSpill={props.onOpenSpill}
          />
        )}
      </Match>
      <Match when={as<EndingEntry>(entry(), "ending")}>
        {(ending) => <EndingRow ending={ending()} onResend={props.onResend} />}
      </Match>
      <Match when={as<NoticeEntry>(entry(), "notice")}>
        {(notice) => (
          <Row voice={notice().level === "error" ? "machine" : "blank"}>
            <p class="kw-notice" data-level={notice().level}>
              {notice().text}
            </p>
          </Row>
        )}
      </Match>
    </Switch>
  );
}

export function asksAcrossAStop(entry: TranscriptEntry): boolean {
  return entry.kind === "tool" && entry.run.phase === "asking" && entry.run.ask?.carried === true;
}

export function callAnsweredBy(
  entries: readonly TranscriptEntry[],
  entry: TranscriptEntry,
): string | undefined {
  if (entry.kind !== "user" || entry.origin?.kind !== "answer") return undefined;
  const { callId } = entry.origin;
  const asked = entries.find((each) => each.kind === "tool" && each.run.callId === callId);
  return asked?.kind === "tool" ? toolRowSpans(asked.run)[0]?.text : undefined;
}

export function carriedOnByAnAnswer(entries: readonly TranscriptEntry[], ending: number): boolean {
  const next = entries.slice(ending + 1).find((entry) => entry.kind === "user");
  return next?.kind === "user" && next.origin?.kind === "answer";
}

export function endingLine(ending: Pick<EndingEntry, "outcome" | "text">): string {
  if (ending.outcome !== "failed") return `· ${ending.text}`;
  const step = failureNextStep(ending.text);
  return step === undefined ? `failed · ${ending.text}` : `failed · ${ending.text} · ${step}`;
}

export function resendHint(ending: Pick<EndingEntry, "outcome">): string {
  return ending.outcome === "failed" ? " · enter tries again" : " · enter sends it again";
}

export function failureNextStep(error: string): string | undefined {
  return failureSteps.find(([pattern]) => pattern.test(error))?.[1];
}

const failureSteps: readonly (readonly [RegExp, string])[] = [
  [/\b(429|529|overloaded|rate.?limit)/i, "the provider is busy · give it a moment"],
  [
    /\b(401|403|api.?key|unauthori[sz]ed|credential)/i,
    "the model's connection was refused · /model picks another",
  ],
  [
    /\b(ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|network|fetch failed)/i,
    "the provider could not be reached",
  ],
];

function EndingRow(props: {
  ending: EndingEntry;
  onResend?: ((prompt: string) => void) | undefined;
}) {
  const level = () => (props.ending.outcome === "failed" ? "error" : "info");
  const resendable = () => (props.onResend === undefined ? undefined : props.ending.prompt);
  const resend = (prompt: string): void => props.onResend?.(prompt);
  const onKey = (event: KeyboardEvent, prompt: string): void => {
    if (event.key !== "Enter" || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    event.stopPropagation();
    resend(prompt);
  };
  return (
    <Row voice={level() === "error" ? "machine" : "blank"} replay={props.ending.replay}>
      <Show
        when={resendable()}
        fallback={
          <p class="kw-notice" data-level={level()} data-ending={props.ending.outcome}>
            {endingLine(props.ending)}
          </p>
        }
      >
        {(prompt) => (
          <button
            type="button"
            class="kw-notice kw-ending"
            data-walk=""
            data-level={level()}
            data-ending={props.ending.outcome}
            onClick={() => resend(prompt())}
            onKeyDown={(event) => onKey(event, prompt())}
          >
            {endingLine(props.ending)}
            <span class="kw-ending-hint">{resendHint(props.ending)}</span>
          </button>
        )}
      </Show>
    </Row>
  );
}

interface PromptRowProps {
  user: UserEntry;
  forgotten: boolean;
  unfolded: boolean;
  onToggle: () => void;
  callAnswered?: string | undefined;
}

function PromptRow(props: PromptRowProps) {
  const answer = () => (props.user.origin?.kind === "answer" ? props.user.origin : undefined);
  const reach = () => (props.user.origin?.kind === "reach" ? props.user.origin : undefined);
  const wentOnByItself = () => props.user.origin?.kind === "program";
  return (
    <Switch fallback={<PromptWords {...props} />}>
      <Match when={answer()}>
        {(given) => (
          <Row voice="user" replay={props.user.replay}>
            <p class="kw-user kw-user-answer">{answerLine(given(), props.callAnswered)}</p>
          </Row>
        )}
      </Match>
      <Match when={reach()}>
        {(reached) => (
          <Row voice="user" replay={props.user.replay}>
            <p class="kw-user kw-user-answer">{reachLine(reached())}</p>
          </Row>
        )}
      </Match>
      <Match when={wentOnByItself()}>
        <Row voice="blank" replay={props.user.replay}>
          <p class="kw-notice">{`· ${props.user.text}`}</p>
        </Row>
      </Match>
    </Switch>
  );
}

function PromptWords(props: PromptRowProps) {
  const fold = createMemo(() => promptFold(props.user.text));
  const shown = () => {
    const folded = fold();
    return folded === undefined || props.unfolded ? props.user.text : `${folded.head}…`;
  };
  const cameFrom = () =>
    props.user.origin === undefined ? undefined : originLabel(props.user.origin);
  return (
    <Row voice="user" replay={props.user.replay}>
      <p class="kw-user" data-forgotten={props.forgotten ? "" : undefined}>
        {shown()}
        <Show when={cameFrom()}>{(label) => <span class="kw-origin">{label()}</span>}</Show>
        <Show when={props.forgotten}>
          <span class="kw-forgotten">{forgottenTag}</span>
        </Show>
      </p>
      <Show when={fold()}>
        {(folded) => (
          <button
            type="button"
            class="kw-prompt-fold"
            data-walk=""
            aria-expanded={props.unfolded}
            onClick={() => props.onToggle()}
          >
            {props.unfolded ? "show less" : `${folded().rest} · show all`}
          </button>
        )}
      </Show>
    </Row>
  );
}

interface RowProps {
  voice: Voice;
  replay?: boolean | undefined;
  asking?: boolean | undefined;
  streaming?: boolean | undefined;
  stampLabel?: string | undefined;
  onStamp?: (() => void) | undefined;
  children: JSX.Element;
}

function Row(props: RowProps) {
  return (
    <li
      class="kw-entry"
      data-voice={props.voice}
      data-replay={props.replay ? "" : undefined}
      data-asking={props.asking ? "" : undefined}
    >
      <Show
        when={props.onStamp}
        fallback={
          <span
            class="kw-stamp"
            data-voice={props.voice}
            data-streaming={props.streaming ? "" : undefined}
            aria-hidden="true"
          >
            {voiceGlyph[props.voice]}
          </span>
        }
      >
        {(onStamp) => (
          <button
            type="button"
            class="kw-stamp kw-stamp-fold"
            tabIndex={-1}
            data-voice={props.voice}
            aria-label={props.stampLabel}
            onClick={() => onStamp()()}
          >
            {voiceGlyph[props.voice]}
          </button>
        )}
      </Show>
      <div class="kw-body">{props.children}</div>
    </li>
  );
}

interface ToolRowProps {
  tool: ToolEntry;
  queuedBehind?: number | undefined;
  untrusted?: boolean | undefined;
  unfolded: boolean;
  onToggle: () => void;
  onAnswerAsk?: AskAnswerHandler | undefined;
  askChords?: AskChords | undefined;
  quiet?: boolean | undefined;
  onOpenSession?: ((sessionId: string) => void) | undefined;
  botLabel?: BotLabel | undefined;
  askAccepted?: AskAcceptance | undefined;
  onOpenSpill?: ((run: ToolRun) => void) | undefined;
}

function ToolRow(props: ToolRowProps) {
  const run = () => props.tool.run;
  const openableChild = (): string | undefined =>
    props.onOpenSession === undefined ? undefined : run().child?.sessionId;
  const openableSpill = (): boolean => props.onOpenSpill !== undefined && run().spill !== undefined;
  const openSpill = (): void => props.onOpenSpill?.(run());
  const now = clockWhile(() => run().phase === "running" && !run().replay);
  const spans = () => {
    const child = run().child;
    const row =
      child === undefined
        ? toolRowSpans(run(), { now: now(), queuedBehind: props.queuedBehind })
        : childRowSpans(run(), child, props.botLabel ?? plainBot);
    return [
      ...row,
      ...(openableChild() === undefined ? [] : [openChildHint]),
      ...(openableSpill() ? [openSpillHint] : []),
    ];
  };
  const asking = () => run().phase === "asking" && props.onAnswerAsk !== undefined;
  const disclosable = () => run().detail !== undefined && run().detail?.length !== 0;
  const actionable = () => disclosable() || openableChild() !== undefined || openableSpill();
  const activate = (): void => {
    const child = openableChild();
    if (child !== undefined) props.onOpenSession?.(child);
    else if (disclosable()) props.onToggle();
    else if (openableSpill()) openSpill();
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === "o" && openableSpill()) openSpill();
    else if (event.key === "Enter") activate();
    else if (event.key === " " && disclosable()) props.onToggle();
    else if (event.key !== " ") return;
    event.preventDefault();
    event.stopPropagation();
  };
  const onClick = (event: MouseEvent): void => {
    if (spanPartOf(event.target) === "spill") openSpill();
    else activate();
  };
  const spanElements = () => (
    <For each={spans()}>
      {(span) => (
        <span class="kw-tool-span" data-tone={span.tone} data-part={span.part}>
          {span.text}
        </span>
      )}
    </For>
  );
  return (
    <Row
      voice="machine"
      replay={run().replay}
      asking={asking()}
      stampLabel={props.unfolded ? "fold tool detail" : "unfold tool detail"}
      onStamp={disclosable() ? props.onToggle : undefined}
    >
      <Show
        when={actionable()}
        fallback={
          <div class="kw-tool" data-phase={run().phase}>
            {spanElements()}
          </div>
        }
      >
        <button
          type="button"
          class="kw-tool"
          data-walk=""
          data-phase={run().phase}
          data-child={run().child === undefined ? undefined : ""}
          aria-expanded={disclosable() ? props.unfolded : undefined}
          onClick={onClick}
          onKeyDown={onKey}
        >
          {spanElements()}
        </button>
      </Show>
      <Show when={asking()}>
        <AskCard
          run={run()}
          onAnswer={(verdict, scope, reason, note) =>
            props.onAnswerAsk?.(run().callId, verdict, scope, reason, note)
          }
          chords={props.askChords}
          quiet={props.quiet}
          accepted={acceptedScopeOf(run(), props.askAccepted)}
          untrusted={props.untrusted}
        />
      </Show>
      <Show when={props.unfolded && disclosable()}>
        <ToolDetail lines={run().detail ?? []} />
      </Show>
    </Row>
  );
}

function DisplayRunRow(props: { run: DisplayRun; unfolded: boolean; onToggle: () => void }) {
  return (
    <Row voice="machine" replay={props.run.runs.every((run) => run.replay)}>
      <button
        type="button"
        class="kw-tool"
        data-walk=""
        data-display-run=""
        aria-expanded={props.unfolded}
        onClick={() => props.onToggle()}
      >
        <span class="kw-tool-span" data-tone="meta" data-part="head">
          {displayRunLine(props.run.runs)}
        </span>
      </button>
    </Row>
  );
}

function ToolDetail(props: { lines: readonly string[] }) {
  const [whole, setWhole] = createSignal(false);
  const hidden = () => (whole() ? 0 : Math.max(0, props.lines.length - detailLineLimit));
  const shown = () => (hidden() === 0 ? props.lines : props.lines.slice(0, detailLineLimit));
  return (
    <>
      <pre class="kw-tool-detail">{shown().join("\n")}</pre>
      <Show when={hidden() > 0}>
        <button
          type="button"
          class="kw-prompt-fold kw-tool-more"
          data-walk=""
          aria-expanded="false"
          onClick={() => setWhole(true)}
        >
          {moreLinesLine(hidden())}
        </button>
      </Show>
    </>
  );
}

export function moreLinesLine(hidden: number): string {
  return `${hidden} more ${hidden === 1 ? "line" : "lines"} · show all`;
}

function clockWhile(running: () => boolean): () => number | undefined {
  const [now, setNow] = createSignal<number>();
  createEffect(() => {
    if (!running()) return setNow(undefined);
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), clockTickMs);
    onCleanup(() => clearInterval(timer));
  });
  return now;
}

const clockTickMs = 1000;

interface TurnCloseProps {
  turn: TurnLedger;
  verbs?: LedgerVerbs | undefined;
  redoable?: boolean | undefined;
  unfolded: boolean;
  onToggle: () => void;
}

function TurnClose(props: TurnCloseProps) {
  return (
    <>
      <Show when={ledgerFacts(props.turn).length > 0}>
        <Row voice="blank">
          <LedgerLine
            turn={props.turn}
            verbs={props.verbs}
            unfolded={props.unfolded}
            onToggle={() => props.onToggle()}
          />
        </Row>
      </Show>
      <For each={props.turn.place?.marks ?? []}>
        {(mark) => <MarkRow mark={mark} redoable={props.redoable} />}
      </For>
    </>
  );
}

function MarkRow(props: { mark: PathMark; redoable?: boolean | undefined }) {
  return (
    <Row voice="blank">
      <p class="kw-notice" data-mark={props.mark.kind}>
        {markText(props.mark, props.redoable === true)}
      </p>
    </Row>
  );
}

export function callsQueuedBehind(entries: readonly TranscriptEntry[], at: number): number {
  const entry = entries[at];
  if (entry?.kind !== "tool" || entry.run.phase !== "asking") return 0;
  let queued = 0;
  for (const later of entries.slice(at + 1)) {
    if (later.kind === "user") break;
    if (later.kind === "tool" && later.run.phase === "proposed") queued += 1;
  }
  return queued;
}

function isForgotten(entry: TranscriptEntry, forgotten: ReadonlySet<string> | undefined): boolean {
  return (
    entry.kind === "user" && entry.entryId !== undefined && forgotten?.has(entry.entryId) === true
  );
}

function acceptedScopeOf(
  run: ToolEntry["run"],
  accepted: AskAcceptance | undefined,
): RememberedScope | undefined {
  return run.ask === undefined ? undefined : accepted?.(run.ask);
}

function lineBreakAfter(text: string, lines: number): number {
  let at = -1;
  for (let line = 0; line < lines; line += 1) {
    at = text.indexOf("\n", at + 1);
    if (at === -1) return text.length;
  }
  return at;
}

function linesIn(text: string): number {
  let count = 1;
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) count += 1;
  return count;
}

function spanPartOf(target: EventTarget | null): string | undefined {
  return target instanceof HTMLElement ? target.dataset.part : undefined;
}

function as<T extends TranscriptEntry>(entry: TranscriptEntry, kind: T["kind"]): T | undefined {
  return entry.kind === kind ? (entry as T) : undefined;
}
