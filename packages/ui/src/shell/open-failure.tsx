import { Show } from "solid-js";
import {
  notOpenedLine,
  type OpenFailureView,
  setUpModelWord,
  setUpThenOpensLine,
} from "./opening-words.ts";
import "./open-failure.css";
import "../chrome/key-act.css";

export interface OpenFailureNotice {
  readonly view: OpenFailureView;
  readonly enableRuntime?: (() => void) | undefined;
  retry(): void;
  dismiss(): void;
}

export function OpenFailure(props: {
  view: OpenFailureView;
  onEnableRuntime?: (() => void) | undefined;
  onSetUpModel?: (() => void) | undefined;
}) {
  const setUp = () => (props.view.connectsAModel ? props.onSetUpModel : undefined);
  const enable = () => (props.view.enablesBackgroundWork ? props.onEnableRuntime : undefined);
  return (
    <>
      <p class="kw-open-failure" role="status">
        {props.view.line}
      </p>
      <Show
        when={setUp()}
        fallback={<Show when={props.view.fix}>{(fix) => <p class="kw-open-fix">{fix()}</p>}</Show>}
      >
        {(begin) => (
          <>
            <p class="kw-open-fix">{setUpThenOpensLine(props.view.path)}</p>
            <button class="kw-open-pick" type="button" onClick={() => begin()()}>
              {setUpModelWord}
            </button>
          </>
        )}
      </Show>
      <Show when={enable()}>
        {(start) => (
          <button class="kw-open-pick" type="button" onClick={() => start()()}>
            Enable background work
          </button>
        )}
      </Show>
    </>
  );
}

export function OpenFailureCard(props: {
  notice: OpenFailureNotice | undefined;
  onConnect: () => void;
}) {
  return (
    <Show when={props.notice}>
      {(notice) => (
        <aside
          class="kw-open-failure-card"
          aria-label={notOpenedLine(notice().view.path)}
          data-native-activation
        >
          <p class="kw-open-failure-of">{notOpenedLine(notice().view.path)}</p>
          <OpenFailure view={notice().view} onEnableRuntime={notice().enableRuntime} />
          <p class="kw-open-failure-keys">
            <Show when={notice().view.connectsAModel}>
              <button
                type="button"
                class="kw-quiet-button kw-open-failure-act"
                onClick={() => props.onConnect()}
              >
                connect a model
              </button>
            </Show>
            <button
              type="button"
              class="kw-quiet-button kw-open-failure-act"
              onClick={() => notice().retry()}
            >
              open it again
            </button>
            <button
              type="button"
              class="kw-quiet-button kw-open-failure-act"
              onClick={() => notice().dismiss()}
            >
              dismiss
            </button>
          </p>
        </aside>
      )}
    </Show>
  );
}
