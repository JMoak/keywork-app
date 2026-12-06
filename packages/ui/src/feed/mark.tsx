import type { FeedState } from "@keywork-app/protocol";
import { For, Match, Show, Switch } from "solid-js";

// A state has a shape as well as a colour, so it reads without colour. The shapes are the drawn
// study's, on a circle of radius 6.5 in a box of 16.
export function StateMark(props: {
  state: FeedState;
  stale?: boolean | undefined;
  word?: string | undefined;
}) {
  return (
    <svg
      class="kw-feed-mark"
      viewBox="-8 -8 16 16"
      aria-hidden="true"
      data-state={props.state}
      data-stale={props.stale === true ? "" : undefined}
    >
      <Show when={props.word}>{(word) => <title>{word()}</title>}</Show>
      <Switch>
        <Match when={props.state === "working"}>
          <For each={workingDots}>
            {(across, at) => (
              <circle class="kw-feed-mark-dot" data-dot={at()} cx={across} r={1.76} />
            )}
          </For>
        </Match>
        <Match when={props.state === "needs-you"}>
          <circle r={6.5} />
          <path class="kw-feed-mark-cut" d="M0 -3.38V0.52" stroke-width={2.08} />
          <circle class="kw-feed-mark-hole" cy={3.25} r={1.1} />
        </Match>
        <Match when={props.state === "delivered"}>
          <circle r={6.5} />
          <path
            class="kw-feed-mark-cut"
            d="M-2.93 0.13L-0.78 2.47L3.12 -2.21"
            stroke-width={1.95}
          />
        </Match>
        <Match when={props.state === "replied"}>
          <rect
            class="kw-feed-mark-line"
            x={-5.85}
            y={-5.07}
            width={11.7}
            height={8.45}
            rx={2.6}
            stroke-width={1.69}
          />
          <path
            class="kw-feed-mark-line"
            d="M-2.47 3.38L-3.25 6.37L0.13 3.38"
            stroke-width={1.69}
          />
        </Match>
        <Match when={props.state === "stopped"}>
          <rect x={-5.72} y={-5.72} width={11.44} height={11.44} rx={1.95} />
          <path class="kw-feed-mark-cut" d="M-2.73 0H2.73" stroke-width={2.08} />
        </Match>
        <Match when={props.state === "earned"}>
          <path d={star} />
        </Match>
      </Switch>
    </svg>
  );
}

export function QuietMark() {
  return (
    <svg class="kw-feed-glyph" viewBox="-8 -8 16 16" aria-hidden="true">
      <path d="M2.6 -5.6A6 6 0 1 0 5.6 3.4A4.9 4.9 0 0 1 2.6 -5.6Z" />
    </svg>
  );
}

export function PutAwayMark() {
  return (
    <svg class="kw-feed-glyph" viewBox="-8 -8 16 16" aria-hidden="true">
      <path
        class="kw-feed-mark-line"
        d="M0 -5.6V1.6M-3 -1.2L0 1.8L3 -1.2M-5 5H5"
        stroke-width={1.6}
      />
    </svg>
  );
}

const workingDots = [-4.68, 0, 4.68];

const star = starPath(7.02, 2.99);

function starPath(outer: number, inner: number): string {
  const points = Array.from({ length: 10 }, (_, at) => {
    const reach = at % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (at * Math.PI) / 5;
    return `${(Math.cos(angle) * reach).toFixed(2)} ${(Math.sin(angle) * reach).toFixed(2)}`;
  });
  return `M${points.join("L")}Z`;
}
