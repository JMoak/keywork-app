import { Show } from "solid-js";
import { describeFailure, type WorkspaceFailure } from "../host/port.ts";
import {
  backgroundWorkLine,
  detailsLabel,
  enableBackgroundWork,
  homeFailedLine,
} from "../onboarding/copy.ts";
import type { Failure } from "../onboarding/failure.ts";
import { retryHomeWord } from "../panes/stead/creature-home.tsx";
import { openFailureView } from "../shell/open-failure.tsx";

export interface HomeFailure extends Failure {
  readonly nextAction?: string;
  readonly action?: string;
}

export function homeFailureOf(failure: WorkspaceFailure, canEnable: boolean): HomeFailure {
  switch (failure.kind) {
    case "unresolved":
      if (canEnable && openFailureView("", failure).enablesBackgroundWork) {
        return { line: backgroundWorkLine, action: enableBackgroundWork };
      }
      return { line: failure.message, nextAction: failure.nextAction };
    case "unreachable":
    case "no-ticket":
    case "failed":
    case "silent":
      return { line: homeFailedLine, detail: describeFailure(failure) };
    default:
      return { line: describeFailure(failure) };
  }
}

export function HomeNotOpened(props: { failure: HomeFailure; retry(): void }) {
  return (
    <section class="kw-open-workspaces">
      <p class="kw-open-failure" role="status">
        {props.failure.line}
      </p>
      <Show when={props.failure.nextAction}>
        {(action) => <p class="kw-open-fix">{action()}</p>}
      </Show>
      <button type="button" class="kw-open-pick" onClick={props.retry}>
        {props.failure.action ?? retryHomeWord}
      </button>
      <Show when={props.failure.detail}>
        {(detail) => (
          <details class="kw-hatch-details">
            <summary>{detailsLabel}</summary>
            {detail()}
          </details>
        )}
      </Show>
    </section>
  );
}
