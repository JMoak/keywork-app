import { ErrorBoundary, type JSX, onMount } from "solid-js";
import "./app-fault.css";
import "./key-act.css";

interface DrawBoundaryProps {
  part: "This pane" | "The feed" | "The companion" | "The small panel";
  children: JSX.Element;
  onFailure?(card: HTMLElement): void;
  fallbackClass?: string;
  seat?: JSX.CSSProperties | undefined;
}

export function DrawBoundary(props: DrawBoundaryProps) {
  return (
    <ErrorBoundary
      fallback={(cause, reset) => <DrawFailure {...props} cause={cause} retry={reset} />}
    >
      {props.children}
    </ErrorBoundary>
  );
}

function DrawFailure(props: DrawBoundaryProps & { cause: unknown; retry(): void }) {
  let card!: HTMLElement;
  onMount(() => props.onFailure?.(card));
  return (
    <section
      ref={card}
      class={props.fallbackClass}
      data-seated={props.seat ? "" : undefined}
      style={props.seat}
      data-native-activation
    >
      <div class="kw-app-fault">
        <p role="alert">{props.part} could not be drawn.</p>
        <button
          type="button"
          class="kw-quiet-button kw-app-fault-act"
          on:click={() => props.retry()}
        >
          Draw again
        </button>
        <details class="kw-app-fault-detail">
          <summary>Details</summary>
          {props.cause instanceof Error ? props.cause.message : String(props.cause)}
        </details>
      </div>
    </section>
  );
}
