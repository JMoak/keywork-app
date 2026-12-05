import type { MotionPrefs } from "@keywork-app/habitat";
import { createEffect, createMemo, createSignal, type JSX, on, Show } from "solid-js";
import { hueStop } from "../../chrome/pane-frame.tsx";
import { type PaneEdge, type PaneSignal, signalWords } from "../../chrome/signals.ts";
import type { LifecycleState } from "../../chrome/stamp.ts";
import { OrdinalBadge } from "../../layout/pane-badges.tsx";
import { motionStyle } from "./choreography.ts";
import "./surface-chrome.css";

export interface SurfaceChromeProps {
  title: string;
  hueRank: number;
  focused: boolean;
  shown: boolean;
  motion: MotionPrefs;
  landing?: number | undefined;
  hostArrives?: boolean | undefined;
  pulses?: number | undefined;
  state?: LifecycleState | undefined;
  edge?: PaneEdge | undefined;
  signal?: PaneSignal | undefined;
  ordinal?: string | undefined;
  hint?: string | undefined;
  insideHint?: string | undefined;
  onBringInside: () => void;
  children: JSX.Element;
}

export const bringInsideWords = "back inside";

export function SurfaceChrome(props: SurfaceChromeProps) {
  const [arrived, setArrived] = createSignal(false);
  const outlined = createMemo<PaneSignal | undefined>((last) => props.signal ?? last);
  let body: HTMLDivElement | undefined;
  let outline: HTMLSpanElement | undefined;
  createEffect(() => {
    if (props.shown && body !== undefined) settleStyles(body);
    setArrived(props.shown);
  });
  createEffect(() => {
    const waitsOnTheKeeper = props.shown && props.signal === "needs-you";
    if (waitsOnTheKeeper && props.hostArrives && motionStyle(props.motion) === "glide")
      breathe(outline);
  });
  createEffect(
    on(
      () => props.pulses ?? 0,
      (pulses) => {
        if (pulses > 0) pulse(outline);
      },
      { defer: true },
    ),
  );
  return (
    <section
      class="kw-surface"
      aria-label={surfaceLabel(props.title, props.signal)}
      data-focused={props.focused ? "" : undefined}
      data-state={props.state ?? "idle"}
      data-edge={props.edge}
      data-signal={props.signal}
      data-outline={outlined()}
      data-motion={motionStyle(props.motion)}
      data-arrival={arrived() ? "arrived" : "waiting"}
      data-arrives={props.hostArrives ? "host" : undefined}
      data-landing={landingOf(props) === undefined ? undefined : ""}
      style={{
        "--kw-pane-hue": `var(--kw-ramp-${hueStop(props.hueRank)})`,
        "--kw-surface-landing": landingOf(props),
      }}
    >
      <Show when={props.hint}>
        {(letters) => (
          <span class="kw-surface-hint" aria-hidden="true">
            {letters()}
          </span>
        )}
      </Show>
      <OrdinalBadge chord={props.ordinal} />
      <button
        type="button"
        class="kw-surface-inside"
        data-native-activation
        title={insideTitle(props.insideHint)}
        // Solid delegates onClick to the document its bundle loaded in; this frame lives in another.
        on:click={() => props.onBringInside()}
      >
        {bringInsideWords}
      </button>
      <div class="kw-surface-body" ref={body}>
        {props.children}
      </div>
      <span class="kw-surface-outline" aria-hidden="true" ref={outline} />
    </section>
  );
}

function surfaceLabel(title: string, signal: PaneSignal | undefined): string {
  const pane = `${title} pane, outside the window`;
  return signal === undefined || signal === "arrived" ? pane : `${pane}, ${signalWords[signal]}`;
}

function landingOf(props: Pick<SurfaceChromeProps, "motion" | "landing">): number | undefined {
  const landing = motionStyle(props.motion) === "glide" ? (props.landing ?? 1) : 1;
  return landing === 1 ? undefined : landing;
}

export const outlineMetrics = { breathMs: 1200, breaths: 3, dimmest: 0.35, pulseMs: 240 } as const;

// The outline breathes a counted number of times and then stays, so nothing here runs on.
function breathe(outline: HTMLElement | undefined): void {
  const { breathMs, breaths, dimmest } = outlineMetrics;
  outline?.animate?.([{ opacity: 1 }, { opacity: dimmest }, { opacity: 1 }], {
    duration: breathMs,
    iterations: breaths,
    easing: "ease-in-out",
  });
}

function pulse(outline: HTMLElement | undefined): void {
  outline?.animate?.([{ opacity: 1, offset: 0.5 }], { duration: outlineMetrics.pulseMs });
}

function insideTitle(hint: string | undefined): string {
  return hint === undefined || hint === "" ? bringInsideWords : `${bringInsideWords} · ${hint}`;
}

function settleStyles(element: HTMLElement): void {
  // A transition starts from the last computed style; reading one computes the waiting state now.
  element.ownerDocument.defaultView?.getComputedStyle(element).getPropertyValue("opacity");
}
