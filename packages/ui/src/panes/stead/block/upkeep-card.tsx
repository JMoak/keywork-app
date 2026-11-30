import type { PromiseAnswer, PromiseChoice, PromiseQuestion } from "@keywork-app/protocol";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  on,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { KeyAct } from "../../../chrome/key-act.tsx";
import { modelsMatching, narrowHint, referenceOf, rowsAround } from "../../../shell/models.ts";
import { listenInEveryWindow } from "../../../surfaces/runtime/windows.ts";
import type { UpkeepAnswered } from "../upkeep-questions.ts";
import "./porch-cards.css";

export interface UpkeepCardProps {
  readonly question: PromiseQuestion;
  readonly keysWithin: () => HTMLElement | undefined;
  readonly listening: () => boolean;
  readonly refused: string | undefined;
  answer(answer: PromiseAnswer): Promise<UpkeepAnswered>;
  onRefused(questionId: string, reason: string | undefined): void;
  onDone(choice: PromiseChoice["id"], done: string): void;
}

export const upkeepCardWidthPx = 400;
export const backWord = "back";
export const backKey = "esc";
export const moreWord = "more";
export const moreKey = "?";
export const pickKey = "enter";
export const pickWord = "picks it";
export const modelsShownAtOnce = 3;

export function UpkeepCard(props: UpkeepCardProps) {
  const [listing, setListing] = createSignal<readonly string[]>();
  const [typed, setTyped] = createSignal("");
  const [at, setAt] = createSignal(0);
  const [detailed, setDetailed] = createSignal(false);
  const [sending, setSending] = createSignal(false);
  const detail = createMemo(() => upkeepDetail(props.question));
  const matching = createMemo(() => modelsMatching(listing() ?? [], typed()));
  const narrows = (): boolean => (listing()?.length ?? 0) > keys.length;
  const shown = createMemo(() => rowsAround(matching(), at(), modelsShownAtOnce));
  let field: HTMLInputElement | undefined;

  const narrow = (text: string): void => {
    setTyped(text);
    setAt(0);
  };
  const list = (models: readonly string[]): void => {
    setListing(models);
    narrow("");
  };
  const stopListing = (): void => {
    const typing = field !== undefined && field.ownerDocument.activeElement === field;
    setListing(undefined);
    narrow("");
    if (typing) props.keysWithin()?.focus({ preventScroll: true });
  };
  createEffect(
    on(
      () => props.question.id,
      () => {
        stopListing();
        setDetailed(false);
      },
      { defer: true },
    ),
  );
  const [sent, setSent] = createSignal<PromiseChoice["id"]>();
  const send = async (choice: PromiseChoice["id"], answer: PromiseAnswer): Promise<void> => {
    if (sending()) return;
    const asked = props.question.id;
    setSent(choice);
    setSending(true);
    props.onRefused(asked, undefined);
    const outcome = await props.answer(answer).finally(() => setSending(false));
    stopListing();
    if (outcome.ok) props.onDone(choice, outcome.done);
    else props.onRefused(asked, outcome.reason);
  };
  const choose = (choice: PromiseChoice): void => {
    if (choice.id === "model") list(choice.models.map(referenceOf));
    else void send(choice.id, { choice: choice.id });
  };
  const pick = (reference: string): void => {
    const chosen = modelOffered(props.question, reference);
    if (chosen !== undefined) void send("model", { choice: "model", model: chosen });
  };
  const step = (by: number): boolean => {
    setAt((index) => Math.min(matching().length - 1, Math.max(0, index + by)));
    return true;
  };
  const pressedWhileNarrowing = (key: string): boolean => {
    if (key === "Escape") return closes(typed() === "" ? stopListing : () => narrow(""));
    if (key === "ArrowUp") return step(-1);
    if (key === "ArrowDown") return step(1);
    return key === "Enter" && closes(() => acts(matching()[at()], pick));
  };
  const pressed = (key: string): boolean => {
    const models = listing();
    if (models !== undefined && narrows()) return pressedWhileNarrowing(key);
    if (models !== undefined && key === "Escape") return closes(stopListing);
    if (models === undefined && key === moreKey && detail().length > 0) {
      return closes(() => setDetailed((open) => !open));
    }
    const position = positionOf(key);
    if (position === undefined) return false;
    if (models === undefined) return acts(props.question.choices[position], choose);
    return acts(models[position], pick);
  };

  createEffect(() => {
    if (!props.listening()) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      if (!within(props.keysWithin(), event.target) || !pressed(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    onCleanup(listenInEveryWindow("keydown", onKey, true));
  });

  return (
    <fieldset
      class="kw-stead-bubble kw-stead-upkeep"
      aria-label={props.question.sentence}
      data-question={props.question.id}
      data-sending={sending() ? "" : undefined}
      data-native-activation
    >
      <Show when={!narrows()}>
        <span class="kw-stead-upkeep-sentence">{props.question.sentence}</span>
        <Show when={props.refused}>
          {(why) => (
            <span class="kw-stead-upkeep-refused" role="alert">
              {why()}
            </span>
          )}
        </Show>
        <Show when={sending() ? sent() : undefined}>
          {(choice) => (
            <span class="kw-stead-upkeep-sending" role="status">
              {answeringLine(props.question, choice())}
            </span>
          )}
        </Show>
      </Show>
      <Show when={detailed() && listing() === undefined}>
        <For each={detail()}>{(line) => <span class="kw-stead-upkeep-detail">{line}</span>}</For>
      </Show>
      <Show
        when={listing()}
        fallback={
          <span class="kw-stead-answers">
            <For each={props.question.choices}>
              {(choice, position) => (
                <KeyAct
                  class="kw-stead-answer"
                  chord={keyAt(position())}
                  label={choice.label}
                  keyLeads
                  offTheTabPath
                  onPress={() => choose(choice)}
                />
              )}
            </For>
            <Show when={detail().length > 0}>
              <KeyAct
                class="kw-stead-answer"
                chord={moreKey}
                label={moreWord}
                keyLeads
                offTheTabPath
                pressed={detailed()}
                onPress={() => setDetailed((open) => !open)}
              />
            </Show>
          </span>
        }
      >
        {(models) => (
          <Show
            when={narrows()}
            fallback={
              <span class="kw-stead-answers">
                <For each={models()}>
                  {(reference, position) => (
                    <KeyAct
                      class="kw-stead-answer"
                      chord={keyAt(position())}
                      label={reference}
                      keyLeads
                      offTheTabPath
                      onPress={() => pick(reference)}
                    />
                  )}
                </For>
                <BackAct onPress={stopListing} />
              </span>
            }
          >
            <NarrowField
              typed={typed()}
              onNarrow={narrow}
              held={(input) => {
                field = input;
              }}
            />
            <span class="kw-stead-upkeep-models">
              <For each={shown().rows}>
                {(reference, row) => (
                  <KeyAct
                    class="kw-stead-answer kw-stead-upkeep-model"
                    label={reference}
                    offTheTabPath
                    pressed={shown().first + row() === at()}
                    onPress={() => pick(reference)}
                  />
                )}
              </For>
            </span>
            <span class="kw-stead-answers">
              <KeyAct
                class="kw-stead-answer"
                chord={pickKey}
                label={pickWord}
                keyLeads
                offTheTabPath
                onPress={() => acts(matching()[at()], pick)}
              />
              <BackAct onPress={stopListing} />
              <Show when={shown().more > 0}>
                <span class="kw-stead-upkeep-detail">{moreModels(shown().more)}</span>
              </Show>
            </span>
          </Show>
        )}
      </Show>
    </fieldset>
  );
}

export function modelOffered(
  question: PromiseQuestion,
  reference: string,
): { provider: string; model: string } | undefined {
  return question.choices
    .flatMap((choice) => (choice.id === "model" ? choice.models : []))
    .find((model) => referenceOf(model) === reference);
}

export function upkeepDetail(
  question: Pick<PromiseQuestion, "about" | "address" | "lastFailure">,
): string[] {
  const model = question.about.model === null ? "" : referenceOf(question.about.model);
  const where = [model, question.address ?? ""].filter((part) => part !== "").join(" · ");
  return [where, question.lastFailure ?? ""].filter((line) => line !== "");
}

export function moreModels(more: number): string {
  return `${more} more`;
}

function BackAct(props: { onPress(): void }) {
  return (
    <KeyAct
      class="kw-stead-answer"
      chord={backKey}
      label={backWord}
      keyLeads
      offTheTabPath
      onPress={props.onPress}
    />
  );
}

const keys = "123456789";

function keyAt(at: number): string {
  return keys[at] ?? "";
}

function positionOf(key: string): number | undefined {
  const at = keys.indexOf(key);
  return key.length === 1 && at >= 0 ? at : undefined;
}

function acts<Chosen>(chosen: Chosen | undefined, act: (chosen: Chosen) => void): boolean {
  if (chosen === undefined) return false;
  act(chosen);
  return true;
}

function closes(close: () => void): boolean {
  close();
  return true;
}

function within(root: HTMLElement | undefined, target: EventTarget | null): boolean {
  return root !== undefined && target instanceof Node && root.contains(target);
}

function NarrowField(props: {
  typed: string;
  onNarrow(text: string): void;
  held(field: HTMLInputElement): void;
}) {
  let field: HTMLInputElement | undefined;
  onMount(() => {
    if (field === undefined) return;
    props.held(field);
    field.focus({ preventScroll: true });
  });
  return (
    <input
      class="kw-stead-upkeep-field"
      aria-label={narrowHint}
      placeholder={narrowHint}
      value={props.typed}
      spellcheck={false}
      autocomplete="off"
      ref={field}
      onInput={(event) => props.onNarrow(event.currentTarget.value)}
    />
  );
}

// Said at once on the card, while the engine writes the answer down (a host's rules take seconds).
export function answeringLine(question: PromiseQuestion, choice: PromiseChoice["id"]): string {
  const host = question.about.host ?? undefined;
  const label = question.choices.find((each) => each.id === choice)?.label ?? choice;
  if (host === undefined) return `answering: ${label.toLowerCase()}`;
  if (choice === "refuse") return `keeping ${host} refused`;
  return question.about.sends === true
    ? `letting it send to ${host}`
    : `letting it read from ${host}`;
}
