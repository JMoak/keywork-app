import { createMemo, createSignal, For, Match, onMount, Show, Switch } from "solid-js";
import { matchesTyped, typedAfter } from "../../shell/models.ts";
import { keepInView } from "../overview/rows.tsx";
import "./conversation.css";

export type ControlAsk =
  | {
      readonly kind: "text";
      readonly label: string;
      readonly initial: string;
      readonly choices: readonly string[];
    }
  | {
      readonly kind: "confirm";
      readonly question: string;
      readonly items?: readonly ConfirmItem[] | undefined;
      readonly widen?: ConfirmWidening | undefined;
    }
  | {
      readonly kind: "pick";
      readonly label: string;
      readonly hint: string;
      readonly options: readonly PickOption[];
      readonly reason?: string | undefined;
      readonly first?: true | undefined;
      readonly narrows?: true | undefined;
    };

export interface ConfirmItem {
  readonly text: string;
  readonly note: string;
  readonly flagged?: boolean | undefined;
  readonly staying?: boolean | undefined;
}

export interface ConfirmWidening {
  readonly key: string;
  readonly question: string;
  readonly items: readonly ConfirmItem[];
}

export type ConfirmAnswer = boolean | typeof widenedAnswer;

export const widenedAnswer = "widened";

export interface PickOption {
  readonly key: string;
  readonly text: string;
  readonly note?: string | undefined;
}

export interface PendingAsk {
  readonly ask: ControlAsk;
  readonly answer: (reply: string | boolean) => Promise<void>;
}

export interface ControlRowProps {
  ask: ControlAsk | undefined;
  lines: readonly string[];
  onAnswer: (text: string) => void;
  onConfirm: (answer: ConfirmAnswer) => void;
  onDismiss: () => void;
}

export function ControlRow(props: ControlRowProps) {
  return (
    <div class="kw-controls">
      <Switch>
        <Match when={textAskOf(props.ask)} keyed>
          {(ask) => <TextAsk ask={ask} onAnswer={props.onAnswer} onDismiss={props.onDismiss} />}
        </Match>
        <Match when={confirmAskOf(props.ask)} keyed>
          {(ask) => <ConfirmLine ask={ask} onConfirm={props.onConfirm} />}
        </Match>
        <Match when={pickAskOf(props.ask)} keyed>
          {(ask) => <PickAsk ask={ask} onAnswer={props.onAnswer} onDismiss={props.onDismiss} />}
        </Match>
      </Switch>
      <Show when={props.lines.length > 0}>
        <output class="kw-controls-lines" aria-live="polite">
          <For each={props.lines}>{(line) => <span class="kw-controls-line">{line}</span>}</For>
        </output>
      </Show>
    </div>
  );
}

type TextAskShape = Extract<ControlAsk, { kind: "text" }>;
type ConfirmAskShape = Extract<ControlAsk, { kind: "confirm" }>;
type PickAskShape = Extract<ControlAsk, { kind: "pick" }>;

function TextAsk(props: {
  ask: TextAskShape;
  onAnswer: (text: string) => void;
  onDismiss: () => void;
}) {
  const [text, setText] = createSignal(props.ask.initial);
  const [picked, setPicked] = createSignal(-1);
  const matching = createMemo(() =>
    choicesMatching(props.ask.choices, picked() === -1 ? text() : ""),
  );
  let input: HTMLInputElement | undefined;
  onMount(() => input?.focus());

  const pick = (step: number): void => {
    const choices = matching();
    if (choices.length === 0) return;
    const next = (picked() + step + choices.length) % choices.length;
    setPicked(next);
    setText(choices[next] ?? text());
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "ArrowDown") pick(1);
    else if (event.key === "ArrowUp") pick(-1);
    else if (event.key === "Escape") props.onDismiss();
    else if (event.key === "Enter" && text().trim() !== "") props.onAnswer(text().trim());
    else return;
    event.preventDefault();
  };

  return (
    <div class="kw-controls-ask">
      <span class="kw-controls-mark" aria-hidden="true">
        ?
      </span>
      <input
        ref={input}
        class="kw-controls-input"
        type="text"
        aria-label={props.ask.label}
        placeholder={props.ask.label}
        value={text()}
        onInput={(event) => {
          setPicked(-1);
          setText(event.currentTarget.value);
        }}
        onKeyDown={onKeyDown}
      />
      <Show when={matching().length > 0}>
        <ol class="kw-controls-choices" aria-label="known choices">
          <For each={matching()}>
            {(choice) => (
              <li class="kw-controls-choice" data-picked={choice === text() ? "" : undefined}>
                {choice}
              </li>
            )}
          </For>
        </ol>
      </Show>
    </div>
  );
}

function ConfirmLine(props: { ask: ConfirmAskShape; onConfirm: (answer: ConfirmAnswer) => void }) {
  const [widened, setWidened] = createSignal(false);
  const shown = () => {
    const widen = props.ask.widen;
    return widened() && widen !== undefined ? widen : props.ask;
  };
  let line: HTMLDivElement | undefined;
  onMount(() => line?.focus());
  const onKeyDown = (event: KeyboardEvent): void => {
    const key = event.key.toLowerCase();
    if (!confirmKeys.has(key) && key !== props.ask.widen?.key) return;
    event.preventDefault();
    event.stopPropagation();
    // Holding Enter to run a command must not also answer its confirmation.
    if (event.repeat || event.isComposing) return;
    if (widened()) answerWidened(key);
    else answerNarrow(key);
  };
  const answerNarrow = (key: string): void => {
    if (key === "y" || key === "enter") props.onConfirm(true);
    else if (key === "n" || key === "escape") props.onConfirm(false);
    else if (key === props.ask.widen?.key) setWidened(true);
  };
  const answerWidened = (key: string): void => {
    if (key === "y") props.onConfirm(widenedAnswer);
    else if (key === "n" || key === "escape") setWidened(false);
  };
  return (
    <div
      ref={line}
      class="kw-controls-confirm"
      role="alertdialog"
      aria-label={shown().question}
      data-widened={widened() ? "" : undefined}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      {shown().question}
      <Show when={(shown().items ?? []).length > 0}>
        <ul class="kw-controls-items">
          <For each={shown().items}>
            {(item) => (
              <li
                class="kw-controls-item"
                data-flagged={item.flagged ? "" : undefined}
                data-staying={item.staying ? "" : undefined}
              >
                <span class="kw-controls-item-text">{item.text}</span>
                <span class="kw-controls-item-note">{item.note}</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}

const confirmKeys: ReadonlySet<string> = new Set(["y", "n", "enter", "escape"]);

function PickAsk(props: {
  ask: PickAskShape;
  onAnswer: (key: string) => void;
  onDismiss: () => void;
}) {
  const [typed, setTyped] = createSignal("");
  const options = createMemo(() => optionsMatching(props.ask.options, typed()));
  const [at, setAt] = createSignal(props.ask.first ? 0 : props.ask.options.length - 1);
  let picker: HTMLDivElement | undefined;
  onMount(() => picker?.focus());

  const step = (by: number): void => {
    setAt((index) => Math.min(options().length - 1, Math.max(0, index + by)));
  };
  const choose = (index: number): void => {
    const option = options()[index];
    if (option !== undefined) props.onAnswer(option.key);
  };
  const narrow = (text: string): void => {
    setTyped(text);
    setAt(0);
  };
  const narrowedBy = (key: string): boolean => {
    const text = props.ask.narrows ? typedAfter(typed(), key) : undefined;
    if (text === undefined) return false;
    narrow(text);
    return true;
  };
  const answeredBy = (key: string): boolean => {
    if (key === "ArrowUp" || key === "k") step(-1);
    else if (key === "ArrowDown" || key === "j") step(1);
    else if (key === "Enter") choose(at());
    else if (key === "Escape" && typed() !== "") narrow("");
    else if (key === "Escape") props.onDismiss();
    else return false;
    return true;
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (!narrowedBy(event.key) && !answeredBy(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      ref={picker}
      class="kw-controls-pick"
      role="dialog"
      aria-label={props.ask.label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <Show when={props.ask.reason}>
        {(reason) => <span class="kw-controls-reason">{reason()}</span>}
      </Show>
      <Show when={typed() !== ""}>
        <span class="kw-controls-typed" role="status">
          {options().length === 0 ? nothingMatches(typed()) : typed()}
        </span>
      </Show>
      <ol class="kw-controls-options">
        <For each={options()}>
          {(option, index) => (
            <li ref={(row) => keepInView(row, () => index() === at())}>
              <button
                type="button"
                tabIndex={-1}
                class="kw-controls-option"
                aria-current={index() === at() ? "true" : undefined}
                data-picked={index() === at() ? "" : undefined}
                onClick={() => choose(index())}
              >
                <span class="kw-controls-option-text">{option.text}</span>
                <Show when={option.note}>
                  {(note) => <span class="kw-controls-option-note">{note()}</span>}
                </Show>
              </button>
            </li>
          )}
        </For>
      </ol>
      <span class="kw-controls-hint">{props.ask.hint}</span>
    </div>
  );
}

export function nothingMatches(typed: string): string {
  return `nothing matches ${typed}`;
}

function optionsMatching(options: readonly PickOption[], typed: string): readonly PickOption[] {
  return options.filter((option) => matchesTyped(option.text, typed));
}

function choicesMatching(choices: readonly string[], needle: string): readonly string[] {
  const lowered = needle.trim().toLowerCase();
  return lowered === ""
    ? choices
    : choices.filter((choice) => choice.toLowerCase().includes(lowered));
}

function textAskOf(ask: ControlAsk | undefined): TextAskShape | undefined {
  return ask?.kind === "text" ? ask : undefined;
}

function confirmAskOf(ask: ControlAsk | undefined): ConfirmAskShape | undefined {
  return ask?.kind === "confirm" ? ask : undefined;
}

function pickAskOf(ask: ControlAsk | undefined): PickAskShape | undefined {
  return ask?.kind === "pick" ? ask : undefined;
}
