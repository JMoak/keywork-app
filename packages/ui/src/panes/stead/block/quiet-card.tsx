import type { NotificationSettings, NotificationSettingsChange } from "@keywork-app/protocol";
import { createEffect, createSignal, on, onMount, Show } from "solid-js";
import { KeyAct } from "../../../chrome/key-act.tsx";
import type { Rect } from "../../../layout/index.ts";
import "./porch-cards.css";
import {
  quietKeys,
  quietWords,
  sameStartAndEnd,
  timeStepMinutes,
  timeStepped,
  timeTyped,
} from "./quiet-words.ts";

export interface QuietCardProps {
  readonly settings: NotificationSettings;
  readonly seat: Record<string, string>;
  change(change: NotificationSettingsChange): Promise<string | undefined>;
  close(): void;
}

export const quietCardWidthPx = 320;

export function QuietCard(props: QuietCardProps) {
  let card: HTMLElement | undefined;
  const [said, setSaid] = createSignal<string>();
  const [settled, setSettled] = createSignal(0);
  const say = (line: string | undefined): void => {
    setSaid(line);
    setSettled((count) => count + 1);
  };
  const ask = (change: NotificationSettingsChange): void => {
    setSaid(undefined);
    void props.change(change).then(say);
  };
  const hours = () => props.settings.quietHours;
  const setSpan = (edge: "start" | "end", time: string): void => {
    const other = edge === "start" ? hours().end : hours().start;
    if (time === other) say(sameStartAndEnd);
    else ask({ quietHours: { [edge]: time } });
  };
  const field = (name: string): void => {
    card?.querySelector<HTMLInputElement>(`input[data-time="${name}"]`)?.focus();
  };
  const acts: Readonly<Record<string, () => void>> = {
    [quietKeys.now]: () => ask({ doNotDisturb: !props.settings.doNotDisturb }),
    [quietKeys.hours]: () => ask({ quietHours: { on: !hours().on } }),
    [quietKeys.from]: () => field("start"),
    [quietKeys.to]: () => field("end"),
    q: () => props.close(),
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      if (event.target instanceof HTMLInputElement) card?.focus();
      else props.close();
      return;
    }
    if (event.target instanceof HTMLInputElement) {
      if (event.key === "Enter") card?.focus();
      return;
    }
    const act = acts[event.key.toLowerCase()];
    if (act === undefined) return;
    event.preventDefault();
    act();
  };
  onMount(() => {
    card?.focus({ preventScroll: true });
    card?.scrollIntoView?.({ block: "nearest" });
  });

  return (
    <aside
      class="kw-stead-porch-card kw-stead-quiet"
      ref={card}
      tabIndex={-1}
      aria-label={quietWords.card}
      data-keys-owned
      data-native-activation
      style={props.seat}
      onKeyDown={onKeyDown}
      onClick={(event) => event.stopPropagation()}
    >
      <div class="kw-stead-quiet-row">
        <span>{quietWords.now}</span>
        <Switch
          on={props.settings.doNotDisturb}
          chord={quietKeys.now}
          spoken={quietWords.now}
          onPress={() => acts[quietKeys.now]?.()}
        />
      </div>
      <div class="kw-stead-quiet-row">
        <span>{quietWords.hours}</span>
        <Switch
          on={hours().on}
          chord={quietKeys.hours}
          spoken={quietWords.hours}
          onPress={() => acts[quietKeys.hours]?.()}
        />
      </div>
      <div class="kw-stead-quiet-row kw-stead-quiet-span">
        <TimeField
          name="start"
          label={quietWords.from}
          chord={quietKeys.from}
          value={hours().start}
          settled={settled()}
          onSet={(time) => setSpan("start", time)}
        />
        <TimeField
          name="end"
          label={quietWords.to}
          chord={quietKeys.to}
          value={hours().end}
          settled={settled()}
          onSet={(time) => setSpan("end", time)}
        />
      </div>
      <div class="kw-stead-quiet-row kw-stead-quiet-acts">
        <KeyAct
          class="kw-stead-quiet-done"
          label={quietWords.done}
          chord={quietKeys.done}
          onPress={() => props.close()}
        />
      </div>
      <Show when={said()}>
        {(line) => (
          <p class="kw-stead-quiet-said" role="status">
            {line()}
          </p>
        )}
      </Show>
    </aside>
  );
}

function Switch(props: { on: boolean; chord: string; spoken: string; onPress(): void }) {
  return (
    <KeyAct
      class="kw-stead-quiet-switch"
      label={props.on ? quietWords.on : quietWords.off}
      chord={props.chord}
      pressed={props.on}
      spoken={`${props.spoken}, ${props.on ? quietWords.on : quietWords.off}`}
      onPress={props.onPress}
    />
  );
}

interface TimeFieldProps {
  readonly name: string;
  readonly label: string | undefined;
  readonly spoken?: string | undefined;
  readonly chord: string;
  readonly value: string;
  readonly settled: number;
  onSet(time: string): void;
}

function TimeField(props: TimeFieldProps) {
  let field: HTMLInputElement | undefined;
  const set = (time: string): void => {
    if (time !== props.value) props.onSet(time);
  };
  const typed = (field: HTMLInputElement): void => {
    const time = timeTyped(field.value);
    field.value = time ?? props.value;
    if (time !== undefined) set(time);
  };
  createEffect(
    on(
      () => [props.value, props.settled] as const,
      ([kept]) => {
        if (field !== undefined) field.value = kept;
      },
    ),
  );
  const step = (minutes: number): void => set(timeStepped(props.value, minutes));
  const stepByPointer = (minutes: number): void => {
    field?.focus({ preventScroll: true });
    step(minutes);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    step(event.key === "ArrowUp" ? timeStepMinutes : -timeStepMinutes);
  };
  return (
    <span class="kw-stead-quiet-time">
      <Show when={props.label}>{(label) => <span>{label()}</span>}</Show>
      <input
        ref={field}
        type="text"
        inputMode="numeric"
        maxLength={5}
        data-time={props.name}
        aria-label={props.spoken ?? props.label}
        value={props.value}
        onChange={(event) => typed(event.currentTarget)}
        onKeyDown={onKeyDown}
      />
      <span class="kw-stead-quiet-steps">
        <button
          type="button"
          tabIndex={-1}
          aria-label={quietWords.later}
          onClick={() => stepByPointer(timeStepMinutes)}
        >
          ▴
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label={quietWords.earlier}
          onClick={() => stepByPointer(-timeStepMinutes)}
        >
          ▾
        </button>
      </span>
      <kbd>{props.chord}</kbd>
    </span>
  );
}

export const cardGapPx = 6;

export function risingFrom(
  mark: Rect | undefined,
  stage: { readonly width: number; readonly height: number },
  width: number,
): Record<string, string> {
  if (mark === undefined) return { left: `${cardGapPx}px`, top: `${cardGapPx}px` };
  const middle = mark.x + mark.width / 2;
  const left = Math.max(cardGapPx, Math.min(stage.width - width - cardGapPx, middle - width / 2));
  const origin = `${Math.round(middle - left)}px`;
  const above = mark.y > stage.height / 2;
  return above
    ? {
        left: `${Math.round(left)}px`,
        bottom: `${Math.round(stage.height - mark.y + cardGapPx)}px`,
        "--kw-rise-from": `${origin} 100%`,
      }
    : {
        left: `${Math.round(left)}px`,
        top: `${Math.round(mark.y + mark.height + cardGapPx)}px`,
        "--kw-rise-from": `${origin} 0%`,
      };
}
