import { createEffect, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { KeyAct } from "../../../chrome/key-act.tsx";
import type { Rect } from "../../../layout/index.ts";
import type { AwayCard as Away, AwayNotice } from "../../../shell/notifications.ts";
import "./porch-cards.css";
import type { StageSize } from "./block-world.tsx";
import { followSeenSpan, type SeenSpan, wholeOnStage } from "./card-seat.ts";
import { awayKeys, awayWords, foldedLine, noteHeading, noticeWhen } from "./quiet-words.ts";

export interface AwayCardProps {
  readonly away: Away;
  readonly note: Rect | undefined;
  readonly stage: StageSize;
  readonly offsetMinutes: number;
  opens(notice: AwayNotice): (() => void) | undefined;
  putAway(): void;
  later(): void;
}

export const awayCardWidthPx = 360;

export function AwayCard(props: AwayCardProps) {
  let card: HTMLElement | undefined;
  let waited: HTMLUListElement | undefined;
  const [wanted, setWanted] = createSignal(0);
  const [seen, setSeen] = createSignal<SeenSpan>();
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
  onMount(() => {
    card?.focus({ preventScroll: true });
    if (card !== undefined) onCleanup(followSeenSpan(card, setSeen));
  });
  createEffect(
    on([() => props.away.notices, () => props.away.folded, () => props.stage.width], () => {
      if (card === undefined || waited === undefined) return;
      setWanted(card.offsetHeight - waited.clientHeight + waited.scrollHeight);
    }),
  );

  return (
    <aside
      class="kw-stead-porch-card kw-stead-away"
      ref={card}
      tabIndex={-1}
      aria-label={noteHeading(props.away)}
      data-keys-owned
      data-native-activation
      style={wholeOnStage(props.note, props.stage, awayCardWidthPx, wanted(), seen())}
      onKeyDown={onKeyDown}
      onClick={(event) => event.stopPropagation()}
    >
      <strong class="kw-stead-away-heading">{noteHeading(props.away)}</strong>
      <ul class="kw-stead-away-waited kw-stead-away-list" ref={waited}>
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
