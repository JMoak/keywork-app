import { For, onMount, Show } from "solid-js";
import { KeyAct } from "../../../chrome/key-act.tsx";
import type { Rect } from "../../../layout/index.ts";
import type { AwayCard as Away, AwayNotice } from "../../../shell/notifications.ts";
import "./porch-cards.css";
import { risingFrom } from "./quiet-card.tsx";
import { awayKeys, awayWords, foldedLine, noteHeading, noticeWhen } from "./quiet-words.ts";

export interface AwayCardProps {
  readonly away: Away;
  readonly note: Rect | undefined;
  readonly stage: { readonly width: number; readonly height: number };
  readonly offsetMinutes: number;
  opens(notice: AwayNotice): (() => void) | undefined;
  putAway(): void;
  later(): void;
}

export const awayCardWidthPx = 360;

export function AwayCard(props: AwayCardProps) {
  let card: HTMLElement | undefined;
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      props.later();
    } else if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      props.putAway();
    }
  };
  onMount(() => card?.focus({ preventScroll: true }));

  return (
    <aside
      class="kw-stead-porch-card kw-stead-away"
      ref={card}
      tabIndex={-1}
      aria-label={noteHeading(props.away)}
      data-keys-owned
      data-native-activation
      style={risingFrom(props.note, props.stage, awayCardWidthPx)}
      onKeyDown={onKeyDown}
      onClick={(event) => event.stopPropagation()}
    >
      <strong class="kw-stead-away-heading">{noteHeading(props.away)}</strong>
      <ul class="kw-stead-away-waited">
        <For each={props.away.notices}>
          {(notice) => (
            <li>
              <Show
                when={props.opens(notice)}
                fallback={<span class="kw-stead-away-what">{notice.title}</span>}
              >
                {(open) => (
                  <button type="button" class="kw-stead-away-what" onClick={() => open()()}>
                    {notice.title}
                  </button>
                )}
              </Show>
              <time dateTime={notice.at}>{noticeWhen(notice, props.offsetMinutes)}</time>
            </li>
          )}
        </For>
      </ul>
      <Show when={props.away.folded > 0}>
        <p class="kw-stead-away-folded">{foldedLine(props.away.folded)}</p>
      </Show>
      <p class="kw-stead-away-acts">
        <KeyAct label={awayWords.putAway} chord={awayKeys.putAway} onPress={props.putAway} />
        <KeyAct label={awayWords.later} chord={awayKeys.later} onPress={props.later} />
      </p>
    </aside>
  );
}
