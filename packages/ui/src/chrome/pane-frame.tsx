import type { SettingSignal } from "@keywork-app/protocol";
import { createEffect, createSignal, type JSX, onCleanup, onMount, Show } from "solid-js";
import type { ContextLevel } from "../instruments/context.ts";
import { tierOf, type WidthTier } from "../page/tiers.ts";
import { observeSize } from "../surfaces/runtime/realm.ts";
import type { Outfit } from "../theme/attire.ts";
import { identityCount } from "../theme/identities.ts";
import type { Theme } from "../theme/schema.ts";
import type { TitleBot } from "./identity.ts";
import { chromeWeight } from "./root-attributes.ts";
import { createTileFillStep, type LifecycleState } from "./stamp.ts";
import { keepTabWithin } from "./tab-trap.ts";
import { type ThemeMark, TitleRow } from "./title-row.tsx";
import { ownTheme, wearOutfit } from "./wearing.ts";
import "./pane-frame.css";

export { type LifecycleState, stampGlyph, tileFill, tileFillStepMs } from "./stamp.ts";

export interface PaneFrameProps {
  name: string;
  state: LifecycleState;
  focused: boolean;
  spawnRank: number;
  telemetry?: string | undefined;
  context?: ContextLevel | undefined;
  modeWord?: string | undefined;
  arc?: string | undefined;
  bot?: TitleBot | undefined;
  inference?: string | undefined;
  hueRank?: number | undefined;
  outfit?: Outfit | undefined;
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
  onFocus?: (() => void) | undefined;
  onGauge?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
  closeChord?: string | undefined;
  chain?: string | undefined;
  ref?: ((frame: HTMLElement) => void) | undefined;
  children: JSX.Element;
}

export const rampStops = identityCount;

export function hueStop(spawnRank: number): number {
  return (Math.max(0, spawnRank) % rampStops) + 1;
}

export function PaneFrame(props: PaneFrameProps) {
  const step = createTileFillStep(() => props.state === "working");
  const shownState = drainedOnReturn(
    () => props.state,
    () => props.focused,
  );
  const [tier, setTier] = createSignal<WidthTier>("broadsheet");
  let frame: HTMLElement | undefined;
  const shown = wearOutfit(
    () => props.outfit,
    () => frame,
  );
  const worn = (): Theme | undefined => ownTheme(shown());
  const weight = () => worn()?.chromeWeight ?? chromeWeight();
  onMount(() => {
    if (frame === undefined) return;
    const focus = (): void => props.onFocus?.();
    frame.addEventListener("mousedown", focus);
    onCleanup(() => frame?.removeEventListener("mousedown", focus));
    onCleanup(followWidthTier(frame, setTier));
  });
  return (
    <section
      ref={(section) => {
        frame = section;
        props.ref?.(section);
      }}
      class="kw-frame"
      aria-label={`${props.name} pane`}
      data-attire={worn() === undefined ? undefined : shown()?.source}
      data-house={chromeWeight()}
      data-tier={tier()}
      data-state={shownState()}
      data-signal={props.signal}
      data-focused={props.focused ? "" : undefined}
      style={{ "--kw-pane-hue": `var(--kw-ramp-${hueStop(props.hueRank ?? props.spawnRank)})` }}
    >
      <TitleRow
        name={props.name}
        state={shownState()}
        step={step()}
        focused={props.focused}
        tier={tier()}
        weight={weight()}
        arc={props.arc}
        bot={props.bot}
        inference={props.inference}
        modeWord={props.modeWord}
        telemetry={props.telemetry}
        context={props.context}
        marked={props.marked}
        pinned={props.pinned}
        quiet={props.quiet}
        ribbon={props.ribbon}
        agent={props.agent}
        agentColor={props.agentColor}
        tag={props.tag}
        signal={props.signal}
        signalWhy={props.signalWhy}
        onClearSignal={props.onClearSignal}
        onTurnOver={props.onTurnOver}
        turnOverTitle={props.turnOverTitle}
        themeMark={themeMarkOf(shown())}
        instruments={worn()?.instruments}
        onGauge={props.onGauge}
        onClose={props.onClose}
        closeChord={props.closeChord}
        chain={props.chain}
      />
      <div class="kw-frame-body" ref={(body) => onCleanup(keepTabWithin(body))}>
        {props.children}
      </div>
      <Show when={props.signal}>
        <span class="kw-frame-outline" aria-hidden="true" />
      </Show>
    </section>
  );
}

// The keeper's own choices are named in the title row; a creature's dress adds nothing at rest.
function themeMarkOf(outfit: Outfit | undefined): ThemeMark | undefined {
  if (outfit === undefined || (outfit.source !== "pane" && outfit.source !== "arc"))
    return undefined;
  return { name: outfit.theme.name, source: outfit.source };
}

const drainMs = 240;

function drainedOnReturn(
  state: () => LifecycleState,
  focused: () => boolean,
): () => LifecycleState {
  const [drained, setDrained] = createSignal(false);
  createEffect(() => {
    if (state() !== "finished-unseen") {
      setDrained(false);
      return;
    }
    if (!focused()) return;
    const timer = setTimeout(() => setDrained(true), drainMs);
    onCleanup(() => clearTimeout(timer));
  });
  return () => (drained() ? "idle" : state());
}

function followWidthTier(element: HTMLElement, onTier: (tier: WidthTier) => void): () => void {
  return observeSize(element, ([entry]) => {
    const width = entry?.contentRect.width ?? 0;
    if (width > 0) onTier(tierOf(width));
  });
}
