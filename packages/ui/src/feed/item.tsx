import type { FeedItem } from "@keywork-app/protocol";
import { createEffect, createMemo, createSignal, For, type JSX, onCleanup, Show } from "solid-js";
import { KeyHint } from "../chrome/key-act.tsx";
import { waitWhenItAppears } from "../page/ask-card-answers.tsx";
import { admitsAnswer, answersTakeKeys, answersTakePresses } from "../page/ask-card-guard.ts";
import { isElement, observeSize } from "../surfaces/runtime/realm.ts";
import type { FeedWho } from "./cast.ts";
import {
  type AnswerKey,
  answerKeysOf,
  type FeedForm,
  feedCopy,
  feedLook,
  placeOf,
  saidOnce,
  setChipOf,
  stateWords,
  whenStands,
  whenWord,
} from "./look.ts";
import { PutAwayMark, QuietMark, StateMark } from "./mark.tsx";
import { needsHim } from "./order.ts";

export interface FeedItemProps {
  item: FeedItem;
  command?: string | null | undefined;
  form: FeedForm;
  who: FeedWho | undefined;
  now: number;
  optionId: string;
  cursor: boolean;
  undoable: boolean;
  askingWhy: boolean;
  shortChip: boolean;
  history?: boolean | undefined;
  standsOut?: ((settingId: string) => boolean) | undefined;
  held: (element: HTMLElement) => void;
  onPressing(down: boolean): void;
  onPress(element: HTMLElement): void;
  onAnswer(key: AnswerKey): void;
  onUndo(): void;
  onQuiet(): void;
  onPutAway(): void;
}

// One item of the feed in either form: who and its colour, what the work is, the state's mark
// and word, one line, when it last changed, what is ready or out, and the keys that answer it. A
// row has no room for the title beside its line, so until there is a line the title stands there.
export function FeedItemView(props: FeedItemProps) {
  let root: HTMLDivElement | undefined;
  const keys = createMemo(() => answerKeysOf(props.item, props.askingWhy, props.command));
  const [fits, setFits] = createSignal(false);
  const compactCommand = () => props.form === "row" && !!props.command;
  const opensOnly = () => compactCommand() && !fits();
  const watchCommand = () => {
    if (!root || !compactCommand()) return;
    const row = root;
    const measure = () => setFits(commandFits(row));
    measure();
    const parts = row.querySelectorAll(".kw-feed-command, .kw-feed-command > span, .kw-feed-keys");
    for (const part of parts) onCleanup(observeSize(part, measure));
  };
  waitWhenItAppears(() =>
    keys().length && !opensOnly()
      ? JSON.stringify([props.item.needs, props.cursor, props.askingWhy])
      : undefined,
  );
  const chip = createMemo(() =>
    setChipOf(props.item, props.shortChip || props.form === "row", props.standsOut),
  );
  const quieted = (): boolean => props.item.quietedAt !== null && !needsHim(props.item);
  const stale = (): boolean => props.item.stale && props.item.state === "working";
  const press = (event: MouseEvent): void => {
    if (root === undefined || pressedAControl(event)) return;
    props.onPress(root);
  };
  const pressing = (event: PointerEvent): void => {
    if (event.button === 0 && !pressedAControl(event)) props.onPressing(true);
  };
  const tools = (
    <span class="kw-feed-tools">
      <ToolButton
        label={quieted() ? feedCopy.unquiet : feedCopy.quiet}
        hint="q"
        pressed={quieted()}
        onPress={() => props.onQuiet()}
      >
        <QuietMark />
      </ToolButton>
      <Show when={!needsHim(props.item) || props.item.needs?.kind !== "ask"}>
        <ToolButton label={feedCopy.putAway} hint="x" onPress={() => props.onPutAway()}>
          <PutAwayMark />
        </ToolButton>
      </Show>
    </span>
  );
  const undo = (
    <Show when={props.undoable}>
      <button
        type="button"
        tabIndex={-1}
        class="kw-feed-chip kw-feed-undo"
        onClick={() => props.onUndo()}
      >
        {feedCopy.undo}
      </button>
    </Show>
  );
  const set = (
    <Show when={chip()}>
      {(shown) => (
        <span class="kw-feed-chip kw-feed-set" data-out={shown().out ? "" : undefined}>
          {shown().words}
        </span>
      )}
    </Show>
  );
  const once = createMemo(() => saidOnce(props.item.title, props.item.line?.text));
  const placeBesideTitle = () => {
    const place = placeOf(props.item);
    return place && props.item.title.split(" · ").includes(place) ? undefined : place;
  };
  const missing = () => (
    <span class="kw-feed-line kw-feed-missing" title={feedCopy.commandMissing}>
      {props.form === "row" ? feedCopy.openForCommand : feedCopy.commandMissing}
    </span>
  );
  const command = (
    <code class="kw-feed-line kw-feed-command" title={props.command ?? undefined}>
      <Show
        when={compactCommand()}
        fallback={
          <For each={props.command?.match(/\s+|[^\s/\\]+[/\\]?|[/\\]/gu)}>
            {(part) => (/^\s/u.test(part) ? part : <span class="kw-feed-part">{part}</span>)}
          </For>
        }
      >
        <span>{props.command?.replace(/[\r\n][\s\S]*/, "…")}</span>
      </Show>
    </code>
  );
  const line = (
    <span class="kw-feed-line" data-by={props.item.line?.by} title={props.item.line?.text}>
      {props.item.line?.text}
    </span>
  );
  const lineOnce = (
    <Show when={once().line}>
      <span class="kw-feed-line" data-by={props.item.line?.by} title={props.item.line?.text}>
        {props.item.line?.text}
      </span>
    </Show>
  );
  const lineOrTitle = (
    <Show
      when={props.item.line !== null}
      fallback={
        <span class="kw-feed-title" data-in-the-line="" title={props.item.title}>
          {props.item.title}
        </span>
      }
    >
      {line}
    </Show>
  );
  const row = (shown: string): string | undefined => (props.form === "row" ? shown : undefined);
  const chips = [undo, set];
  const name = (
    <Show when={props.who}>
      {(who) => (
        <span class="kw-feed-name" title={who().name}>
          {who().name}
        </span>
      )}
    </Show>
  );
  const mark = (
    <StateMark state={props.item.state} stale={stale()} word={stateWords[props.item.state]} />
  );
  const titleSteppedBack = (): boolean =>
    feedLook.titleInk === "quiet-beside-a-line" && once().line && once().title;

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the list it stands in takes its keys
    <div
      ref={(element) => {
        root = element;
        props.held(element);
      }}
      id={props.optionId}
      class="kw-feed-item"
      role="option"
      tabIndex={-1}
      aria-selected={props.cursor}
      aria-label={labelOf(props.item, props.who, props.command)}
      data-form={props.form}
      data-item={props.item.id}
      data-state={props.item.state}
      data-cursor={props.cursor ? "" : undefined}
      data-quieted={quieted() ? "" : undefined}
      data-stale={stale() ? "" : undefined}
      data-keys={keys().length > 0 && !opensOnly() ? "" : undefined}
      data-history={props.history === true ? "" : undefined}
      data-plate={feedLook.plates}
      data-when={whenStands(props.item.changedAt, props.now)}
      data-title={titleSteppedBack() ? "quiet" : undefined}
      data-row-ready={row(feedLook.rowReady)}
      data-row-keys={row(feedLook.rowKeys)}
      data-row-line={row(feedLook.rowNeedsLine)}
      style={whoStyle(props.who)}
      onClick={press}
      onPointerDown={pressing}
      onPointerUp={() => props.onPressing(false)}
      onPointerLeave={() => props.onPressing(false)}
      onPointerCancel={() => props.onPressing(false)}
    >
      <span class="kw-feed-plate" aria-hidden="true" />
      <Show
        when={props.form === "card"}
        fallback={
          <div class="kw-feed-body">
            <span class="kw-feed-dot" aria-hidden="true" />
            {name}
            {mark}
            <Show when={props.command} fallback={props.command === null ? missing() : lineOrTitle}>
              {command}
            </Show>
            {tools}
            {undo}
            <Show when={keys().length > 0} fallback={set}>
              <span class="kw-feed-row-actions" ref={() => createEffect(watchCommand)}>
                <AnswerKeys
                  keys={keys()}
                  numbersOnly={props.item.needs?.kind === "question"}
                  hidden={opensOnly()}
                  onAnswer={props.onAnswer}
                />
                <Show when={opensOnly()}>
                  <span class="kw-feed-open">
                    <KeyHint>enter</KeyHint> opens
                  </span>
                </Show>
              </span>
            </Show>
          </div>
        }
      >
        <div class="kw-feed-body">
          <span class="kw-feed-dot" aria-hidden="true" />
          <div class="kw-feed-head">
            {name}
            <Show
              when={once().title}
              fallback={
                <Show when={placeOf(props.item)}>
                  {(place) => <span class="kw-feed-title kw-feed-place">{place()}</span>}
                </Show>
              }
            >
              <span class="kw-feed-title" title={props.item.title}>
                {props.item.title}
                <Show when={placeBesideTitle()}>
                  {(place) => <span class="kw-feed-place"> · {place()}</span>}
                </Show>
              </span>
            </Show>
            {tools}
            <Show when={quieted()}>
              <span class="kw-feed-quieted" role="img" aria-label={feedCopy.quieted}>
                <QuietMark />
              </span>
            </Show>
            {feedLook.chipsStand === "by-the-title" && chips}
            <time class="kw-feed-when" dateTime={props.item.changedAt}>
              {whenWord(props.item.changedAt, props.now)}
            </time>
          </div>
          {mark}
          <div class="kw-feed-tail">
            <Show when={feedLook.stateWord === "always"}>
              <span class="kw-feed-word">{stateWords[props.item.state]}</span>
            </Show>
            <Show when={stale()}>
              <span class="kw-feed-stale" title={feedCopy.staleMeans}>
                {feedCopy.stale}
              </span>
            </Show>
            <Show when={props.command} fallback={lineOnce}>
              {command}
            </Show>
            {feedLook.chipsStand === "by-the-line" && chips}
          </div>
          <Show when={props.command === null}>{missing()}</Show>
          <Show when={keys().length > 0}>
            <AnswerKeys keys={keys()} why={props.askingWhy} onAnswer={props.onAnswer} />
          </Show>
        </div>
      </Show>
    </div>
  );
}

export function commandFits(row: HTMLElement): boolean {
  const code = row.querySelector<HTMLElement>(".kw-feed-command");
  const text = code?.firstElementChild;
  const keys = row.querySelector<HTMLElement>(".kw-feed-keys");
  const actions = keys?.parentElement;
  if (!code || !text || !keys || !actions || /[\r\n]/.test(code.title)) return false;
  const width = (element: Element) => element.getBoundingClientRect().width;
  const commandWidth = width(text);
  const keyWidth = width(keys);
  return (
    commandWidth > 0 && keyWidth > 0 && commandWidth + keyWidth <= width(code) + width(actions)
  );
}

function AnswerKeys(props: {
  keys: readonly AnswerKey[];
  numbersOnly?: boolean;
  hidden?: boolean;
  why?: boolean;
  onAnswer(key: AnswerKey): void;
}) {
  let pressedReady = true;
  return (
    <span class="kw-feed-keys" inert={props.hidden} aria-hidden={props.hidden}>
      <Show when={props.why === true}>
        <span class="kw-feed-why">{feedCopy.whyPrompt}</span>
      </Show>
      <For each={props.keys}>
        {(key) => (
          <button
            type="button"
            tabIndex={-1}
            class="kw-quiet-button kw-answer kw-feed-key"
            data-waiting={key.gives !== "back" && !answersTakePresses() ? "" : undefined}
            aria-disabled={key.gives !== "back" && !answersTakePresses() ? "true" : undefined}
            title={`${key.key} ${key.label}`}
            aria-label={key.label}
            disabled={props.hidden}
            onPointerDown={() => {
              pressedReady = admitsAnswer("pointer");
            }}
            onClick={() => {
              if (pressedReady || key.gives === "back") props.onAnswer(key);
              pressedReady = true;
            }}
          >
            <KeyHint waiting={key.gives !== "back" && !answersTakeKeys()}>{key.key}</KeyHint>
            <Show when={!props.numbersOnly}>
              {" "}
              <span>{key.label}</span>
            </Show>
          </button>
        )}
      </For>
    </span>
  );
}

function ToolButton(props: {
  label: string;
  hint: string;
  pressed?: boolean;
  onPress(): void;
  children: JSX.Element;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      class="kw-feed-tool"
      title={`${props.label} (${props.hint})`}
      aria-label={props.label}
      aria-pressed={props.pressed}
      onClick={() => props.onPress()}
    >
      {props.children}
    </button>
  );
}

function pressedAControl(event: Pick<MouseEvent, "target">): boolean {
  const pressed = event.target;
  return isElement(pressed) && pressed.closest("button") !== null;
}

function whoStyle(who: FeedWho | undefined): JSX.CSSProperties | undefined {
  return who === undefined ? undefined : { "--kw-feed-who": `var(--kw-ramp-${who.hue})` };
}

function labelOf(item: FeedItem, who: FeedWho | undefined, command?: string | null): string {
  const stale = item.stale && item.state === "working" ? `, ${feedCopy.stale}` : "";
  const once = saidOnce(item.title, item.line?.text);
  const parts = [
    who?.name,
    once.title ? item.title : undefined,
    `${stateWords[item.state]}${stale}`,
    command ?? (once.line ? item.line?.text : undefined),
    command === null ? feedCopy.commandMissing : undefined,
  ];
  return parts.filter((part) => part !== undefined && part !== "").join(", ");
}
