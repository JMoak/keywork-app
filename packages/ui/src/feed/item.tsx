import type { FeedItem } from "@keywork-app/protocol";
import { createMemo, For, type JSX, Show } from "solid-js";
import { isElement } from "../surfaces/runtime/realm.ts";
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
  const keys = createMemo(() => answerKeysOf(props.item, props.askingWhy));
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
      <ToolButton label={feedCopy.putAway} hint="x" onPress={() => props.onPutAway()}>
        <PutAwayMark />
      </ToolButton>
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
      aria-label={labelOf(props.item, props.who)}
      data-form={props.form}
      data-item={props.item.id}
      data-state={props.item.state}
      data-cursor={props.cursor ? "" : undefined}
      data-quieted={quieted() ? "" : undefined}
      data-stale={stale() ? "" : undefined}
      data-keys={keys().length > 0 ? "" : undefined}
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
            <Show when={props.who}>{(who) => <span class="kw-feed-name">{who().name}</span>}</Show>
            {mark}
            {lineOrTitle}
            {tools}
            {undo}
            <Show when={keys().length > 0} fallback={set}>
              <AnswerKeys keys={keys()} letters onAnswer={props.onAnswer} />
            </Show>
          </div>
        }
      >
        <div class="kw-feed-body">
          <span class="kw-feed-dot" aria-hidden="true" />
          <div class="kw-feed-head">
            <Show when={props.who}>{(who) => <span class="kw-feed-name">{who().name}</span>}</Show>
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
                <Show when={placeOf(props.item)}>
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
            {lineOnce}
            {feedLook.chipsStand === "by-the-line" && chips}
          </div>
          <Show when={keys().length > 0}>
            <AnswerKeys keys={keys()} why={props.askingWhy} onAnswer={props.onAnswer} />
          </Show>
        </div>
      </Show>
    </div>
  );
}

function AnswerKeys(props: {
  keys: readonly AnswerKey[];
  letters?: boolean;
  why?: boolean;
  onAnswer(key: AnswerKey): void;
}) {
  return (
    <span class="kw-feed-keys">
      <Show when={props.why === true}>
        <span class="kw-feed-why">{feedCopy.whyPrompt}</span>
      </Show>
      <For each={props.keys}>
        {(key) => (
          <button
            type="button"
            tabIndex={-1}
            class="kw-feed-key"
            title={`${key.key} ${key.label}`}
            aria-label={key.label}
            onClick={() => props.onAnswer(key)}
          >
            <kbd>{key.key}</kbd>
            <Show when={props.letters !== true}>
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

function labelOf(item: FeedItem, who: FeedWho | undefined): string {
  const stale = item.stale && item.state === "working" ? `, ${feedCopy.stale}` : "";
  const once = saidOnce(item.title, item.line?.text);
  const parts = [
    who?.name,
    once.title ? item.title : undefined,
    `${stateWords[item.state]}${stale}`,
    once.line ? item.line?.text : undefined,
  ];
  return parts.filter((part) => part !== undefined && part !== "").join(", ");
}
