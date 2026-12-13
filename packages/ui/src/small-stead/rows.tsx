import type { FeedItem } from "@keywork-app/protocol";
import { createSignal, Show } from "solid-js";
import type { FeedKeys } from "../feed/actions.ts";
import type { FeedView } from "../feed/index.ts";
import type { FeedViewport } from "../feed/list.tsx";
import { FeedRows } from "../feed/rows.tsx";
import type { PagePoint } from "../feed/stage.ts";
import type { Rect } from "../layout/index.ts";
import type { ShellSeams } from "../panes/registry.ts";
import type { ScreenRect } from "../surfaces/port.ts";
import { smallSteadWords } from "./switch.ts";

export interface PanelRowsProps {
  readonly viewport?: FeedViewport | undefined;
  readonly chordsOf?: ((action: string) => readonly string[]) | undefined;
  readonly shell: ShellSeams;
  readonly view?: FeedView | undefined;
  readonly shown: number;
  readonly open: boolean;
  readonly keys: FeedKeys;
  readonly onCount: () => void;
  readonly onMore?: ((count: number) => void) | undefined;
  readonly standsOut?: ((settingId: string) => boolean) | undefined;
  readonly onScreen: (onPage: Rect) => ScreenRect | undefined;
  readonly comesFrom: (item: FeedItem) => PagePoint | undefined;
  say(words: string): void;
}

// The feed's own rows below the town: as many as the panel's size shows. Only when there are more
// does their count stand below, a bare number where the place says what it counts; it opens the
// longer list and closes it again.
export function PanelRows(props: PanelRowsProps) {
  const [more, setMore] = createSignal(0);
  return (
    <div class="kw-small-stead-rows">
      <FeedRows
        shell={props.shell}
        view={props.view}
        most={props.shown}
        onMore={(count) => {
          setMore(count);
          props.onMore?.(count);
        }}
        keys={props.keys}
        viewport={props.viewport}
        chordsOf={props.chordsOf}
        say={(words) => props.say(words)}
        onScreen={(onPage) => props.onScreen(onPage)}
        comesFrom={(item) => props.comesFrom(item)}
        standsOut={props.standsOut}
      />
      <Show when={props.open || more() > 0}>
        <button
          type="button"
          class="kw-small-stead-count"
          tabIndex={-1}
          aria-label={props.open ? smallSteadWords.showFewer : smallSteadWords.showMore(more())}
          onClick={props.onCount}
        >
          {props.open ? smallSteadWords.fewer : smallSteadWords.more(more())}
        </button>
      </Show>
    </div>
  );
}
