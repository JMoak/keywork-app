import { For, Show } from "solid-js";
import { KeyHint } from "./key-act.tsx";
import { acceptLabel, type UpdateOffer, updateLine } from "./update-offer.ts";
import "./quiet-line.css";

export interface QuietLineProps {
  readonly warn?: string | undefined;
  readonly leader?: string | undefined;
  readonly legend?: readonly LegendKey[] | undefined;
  readonly chain?: string | undefined;
  readonly notice?: string | undefined;
  readonly lost?: string | undefined;
  readonly gap?: { from: number; to: number } | undefined;
  readonly update?: UpdateOffer | undefined;
}

export interface LegendKey {
  readonly key: string;
  readonly word: string;
}

// The one line a console keeps when the town is its ground: empty at rest, it holds only what
// would change what the keeper does next, and the leader's keys while the leader is held.
export function QuietLine(props: QuietLineProps) {
  return (
    <footer class="kw-quiet-line" data-leader={props.leader === undefined ? undefined : ""}>
      <Show when={props.warn}>{(text) => <span class="kw-quiet-warn">{text()}</span>}</Show>
      <Show when={props.lost}>{(text) => <span class="kw-quiet-lost">{text()}</span>}</Show>
      <Show when={props.gap}>
        {(gap) => (
          <span class="kw-quiet-warn">
            events {gap().from} to {gap().to} were missed while disconnected
          </span>
        )}
      </Show>
      <span class="kw-quiet-moment" role="status">
        <Show when={props.chain}>{(hint) => <KeyHint class="kw-quiet-key">{hint()}</KeyHint>}</Show>
        <Show when={props.chain === undefined ? props.leader : undefined}>
          {(leader) => (
            <>
              <KeyHint class="kw-quiet-key">{leader()} …</KeyHint>
              <span class="kw-quiet-legend">
                <For each={props.legend ?? []}>
                  {(entry) => (
                    <span>
                      <KeyHint>{entry.key}</KeyHint> {entry.word}
                    </span>
                  )}
                </For>
              </span>
            </>
          )}
        </Show>
        <Show when={props.notice}>
          {(text) => (
            <span class="kw-quiet-notice kw-status-notice" title={text()}>
              {text()}
            </span>
          )}
        </Show>
      </span>
      <Show when={props.update?.waiting()}>
        {(update) => (
          <span class="kw-quiet-update">
            {updateLine(update(), props.update?.accepted() === true)}
            <Show when={update().reviewRequired !== true && props.update?.accepted() !== true}>
              <button type="button" class="kw-quiet-button" onClick={() => props.update?.accept()}>
                {acceptLabel}
              </button>
            </Show>
          </span>
        )}
      </Show>
    </footer>
  );
}

// A chord as the legend shows it: what follows the leader, since the leader is already held.
export function afterTheLeader(chord: string | undefined, leader: string): string | undefined {
  if (chord === undefined) return undefined;
  return chord.startsWith(`${leader} `) ? chord.slice(leader.length + 1) : undefined;
}
