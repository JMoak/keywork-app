import type { SettingSignal } from "@keywork-app/protocol";
import { For, onCleanup, onMount, Show } from "solid-js";
import type { ContextLevel, GaugeStyle } from "../instruments/context.ts";
import { ContextGauge, contextUnit } from "../instruments/gauge.tsx";
import { gaugeStyleFor, type InstrumentTier } from "../instruments/tier.ts";
import type { WidthTier } from "../page/tiers.ts";
import type { TitleBot } from "./identity.ts";
import type { ChromeWeight } from "./root-attributes.ts";
import { clearSignalTitle, signalReason, signalWords } from "./signals.ts";
import { arcTagParts } from "./slug.ts";
import { type LifecycleState, stampGlyph } from "./stamp.ts";
import { compactTelemetry } from "./telemetry.ts";
import { keepNameReadable } from "./title-fit.ts";

export type TitleZone =
  | "stamp"
  | "name"
  | "arc"
  | "bot"
  | "inference"
  | "mode"
  | "theme"
  | "turn"
  | "telemetry";

export interface ThemeMark {
  readonly name: string;
  readonly source: "pane" | "arc";
}

export interface TitleRowProps {
  name: string;
  state: LifecycleState;
  step: number;
  focused: boolean;
  tier: WidthTier;
  weight: ChromeWeight;
  arc?: string | undefined;
  bot?: TitleBot | undefined;
  inference?: string | undefined;
  modeWord?: string | undefined;
  telemetry?: string | undefined;
  context?: ContextLevel | undefined;
  marked?: boolean | undefined;
  pinned?: boolean | undefined;
  quiet?: boolean | undefined;
  ribbon?: string | undefined;
  agent?: string | undefined;
  agentColor?: string | undefined;
  tag?: string | undefined;
  signal?: SettingSignal | undefined;
  signalWhy?: string | undefined;
  onClearSignal?: (() => void) | undefined;
  onTurnOver?: (() => void) | undefined;
  turnOverTitle?: string | undefined;
  themeMark?: ThemeMark | undefined;
  instruments?: InstrumentTier | undefined;
  onGauge?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
  closeChord?: string | undefined;
  chain?: string | undefined;
}

export const focusMark = "▎";
export const paneMark = "▣";
export const quietMark = "»";
export const pinMark = "◆";

export const agentMark = "■";
export const closeMark = "×";
export const turnOverWords = "turn over";

export function tagTitle(tag: string): string {
  return `marked ${tag}`;
}

export function titleZones(tier: WidthTier, focused: boolean): ReadonlySet<TitleZone> {
  switch (tier) {
    case "broadsheet":
      return new Set([
        "stamp",
        "name",
        "arc",
        "bot",
        "inference",
        "mode",
        "theme",
        "turn",
        "telemetry",
      ]);
    case "column":
      return new Set(["stamp", "name", "bot", "mode", "theme", "telemetry"]);
    case "clipping":
      return new Set(focused ? ["stamp", "name", "mode", "telemetry"] : ["stamp", "name", "mode"]);
    case "masthead":
      return new Set(["stamp", "name"]);
  }
}

export function TitleRow(props: TitleRowProps) {
  const zones = () => titleZones(props.tier, props.focused);
  const shown = <Value,>(zone: TitleZone, value: Value | undefined): Value | undefined =>
    zones().has(zone) && value !== "" ? value : undefined;
  const gaugeStyle = () =>
    props.instruments === undefined ? undefined : gaugeStyleFor(props.instruments);
  const telemetryShown = () =>
    zones().has("telemetry") && (props.context !== undefined || present(props.telemetry));
  let header: HTMLElement | undefined;
  onMount(() => {
    if (header !== undefined) onCleanup(keepNameReadable(header));
  });
  return (
    <header class="kw-frame-title" data-tier={props.tier} data-native-activation ref={header}>
      <Show when={props.weight === "borderless"}>
        <span class="kw-frame-lead" aria-hidden="true">
          {props.focused ? focusMark : " "}
        </span>
      </Show>
      <span class="kw-frame-stamp" aria-hidden="true" data-state={props.state}>
        {stampGlyph(props.state, props.step)}
      </span>
      <Show when={props.quiet}>
        <span class="kw-frame-quiet" role="img" aria-label="quiet">
          {quietMark}
        </span>
      </Show>
      <Show when={props.marked}>
        <span class="kw-frame-mark" role="img" aria-label="marked">
          {paneMark}
        </span>
      </Show>
      <Show when={props.pinned}>
        <span class="kw-frame-pin" role="img" aria-label="pinned">
          {pinMark}
        </span>
      </Show>
      <Show when={props.agent}>
        {(label) => (
          <span
            class="kw-frame-agent kw-agent-mark"
            data-color={props.agentColor}
            role="img"
            aria-label={label()}
            title={label()}
          >
            {agentMark}
          </span>
        )}
      </Show>
      <h2 class="kw-frame-name" title={props.name} data-state={props.state}>
        {props.name}
      </h2>
      <Show when={props.tag}>
        {(tag) => (
          <span class="kw-frame-tag" title={tagTitle(tag())}>
            {tag()}
          </span>
        )}
      </Show>
      <Show when={props.signal}>
        {(signal) => (
          <SignalTag signal={signal()} why={props.signalWhy} onClear={props.onClearSignal} />
        )}
      </Show>
      <Show when={shown("arc", props.arc)}>{(slug) => <ArcTag slug={slug()} />}</Show>
      <span class="kw-frame-detail">
        <Show when={shown("bot", props.bot)}>{(bot) => <BotIdentity bot={bot()} />}</Show>
        <Show when={shown("inference", props.inference)}>
          {(words) => <span class="kw-frame-inference">{words()}</span>}
        </Show>
        <Show when={shown("mode", props.modeWord)}>
          {(word) => <span class="kw-frame-mode">{word()}</span>}
        </Show>
        <Show when={shown("theme", props.themeMark)}>
          {(mark) => (
            <span class="kw-frame-theme" data-source={mark().source}>
              {mark().name}
            </span>
          )}
        </Show>
        <Show when={shown("turn", props.ribbon)}>
          {(ribbon) => <span class="kw-frame-turn">{ribbon()}</span>}
        </Show>
      </span>
      <Show when={telemetryShown()}>
        <span class="kw-frame-telemetry">
          <Show when={props.context}>
            {(level) => <TitleGauge level={level()} style={gaugeStyle()} onOpen={props.onGauge} />}
          </Show>
          <Show when={props.telemetry}>
            {(text) => (
              <>
                <span class="kw-frame-usage" title={text()}>
                  {text()}
                </span>
                <span class="kw-frame-usage-compact" title={text()}>
                  {compactTelemetry(text())}
                </span>
              </>
            )}
          </Show>
        </span>
      </Show>
      <Show when={props.chain}>
        {(hint) => (
          <span class="kw-frame-chain" role="status">
            {hint()}
          </span>
        )}
      </Show>
      <Show when={props.onTurnOver}>
        {(turn) => (
          <button
            type="button"
            class="kw-frame-turnover"
            aria-label={props.turnOverTitle ?? turnOverWords}
            title={props.turnOverTitle ?? turnOverWords}
            // A press leaves the keyboard where the keeper has it.
            on:mousedown={(event) => event.preventDefault()}
            // Solid delegates onClick to the document its bundle loaded in; a pane outside lives in another.
            on:click={(event) => {
              event.stopPropagation();
              turn()();
            }}
          >
            <span class="kw-frame-turnover-mark" aria-hidden="true" />
          </button>
        )}
      </Show>
      <Show when={props.onClose}>
        {(close) => (
          <button
            type="button"
            class="kw-frame-close"
            aria-label={closeLabel(props.name)}
            title={closeTitle(props.name, props.closeChord)}
            // Solid delegates onClick to the document its bundle loaded in; a pane outside lives in another.
            on:click={(event) => {
              event.stopPropagation();
              close()();
            }}
          >
            {closeMark}
          </button>
        )}
      </Show>
    </header>
  );
}

interface SignalTagProps {
  signal: SettingSignal;
  why: string | undefined;
  onClear: (() => void) | undefined;
}

function SignalTag(props: SignalTagProps) {
  return (
    <Show
      when={props.onClear}
      fallback={
        <span
          class="kw-frame-signal"
          data-signal={props.signal}
          title={signalReason(props.signal, props.why)}
        >
          {signalWords[props.signal]}
        </span>
      }
    >
      {(clear) => (
        <button
          type="button"
          class="kw-frame-signal"
          data-signal={props.signal}
          title={clearSignalTitle(props.signal, props.why)}
          // Solid delegates onClick to the document its bundle loaded in; a pane outside lives in another.
          on:click={() => clear()()}
        >
          {signalWords[props.signal]}
        </button>
      )}
    </Show>
  );
}

interface TitleGaugeProps {
  level: ContextLevel;
  style: GaugeStyle | undefined;
  onOpen: (() => void) | undefined;
}

function TitleGauge(props: TitleGaugeProps) {
  const gauge = () => <ContextGauge level={props.level} style={props.style} unit={contextUnit} />;
  return (
    <Show when={props.onOpen} fallback={gauge()}>
      <button type="button" class="kw-frame-gauge" onClick={() => props.onOpen?.()}>
        {gauge()}
      </button>
    </Show>
  );
}

function ArcTag(props: { slug: string }) {
  return (
    <span class="kw-frame-arc">
      <For each={arcTagParts(props.slug)}>
        {(part) => <span data-role={part.role}>{part.text}</span>}
      </For>
    </span>
  );
}

function BotIdentity(props: { bot: TitleBot }) {
  return (
    <span class="kw-frame-bot">
      <Show when={props.bot.sigil}>
        {(sigil) => (
          <>
            <span class="kw-frame-sigil">{sigil()}</span>{" "}
          </>
        )}
      </Show>
      {props.bot.name}
    </span>
  );
}

function closeLabel(name: string): string {
  return `close ${name} pane`;
}

function closeTitle(name: string, chord: string | undefined): string {
  return chord === undefined ? closeLabel(name) : `${closeLabel(name)} · ${chord}`;
}

function present(text: string | undefined): text is string {
  return text !== undefined && text !== "";
}
