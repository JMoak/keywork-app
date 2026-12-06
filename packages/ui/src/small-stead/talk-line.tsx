import { type JSX, onMount } from "solid-js";
import { talkWords } from "./talk.ts";
import "./talk-line.css";

export interface TalkLineProps {
  readonly name: string;
  readonly draft: string;
  readonly who?: string | undefined;
  readonly tail?: "below" | "above" | undefined;
  readonly tailAt?: number | undefined;
  readonly style?: JSX.CSSProperties | undefined;
  readonly held?: ((input: HTMLInputElement) => void) | undefined;
  onTyped(text: string): void;
  onSend(): void;
  onClose(): void;
  onLeft(): void;
}

// One line that opens at a creature: what he types, Enter sends, Escape closes. Its keys are its
// own, so nothing else on the surface hears a letter typed here.
export function TalkLineView(props: TalkLineProps) {
  let input: HTMLInputElement | undefined;
  const keyed = (event: KeyboardEvent): void => {
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      props.onSend();
    } else if (event.key === "Escape") {
      event.preventDefault();
      props.onClose();
    }
  };
  onMount(() => {
    if (input === undefined) return;
    input.value = props.draft;
    props.held?.(input);
    input.focus({ preventScroll: true });
  });
  return (
    <div
      class="kw-talk-line"
      data-hit
      data-tail={props.tail}
      style={{
        ...props.style,
        ...(props.who !== undefined && { "--kw-talk-who": props.who }),
        ...(props.tailAt !== undefined && { "--kw-talk-tail-at": `${props.tailAt}px` }),
      }}
      on:pointerdown={(event) => event.stopPropagation()}
      on:click={(event) => event.stopPropagation()}
      on:dblclick={(event) => event.stopPropagation()}
    >
      <span class="kw-talk-line-who" aria-hidden="true" />
      <input
        ref={input}
        class="kw-talk-line-words"
        type="text"
        aria-label={talkWords.sayTo(props.name)}
        autocomplete="off"
        spellcheck={false}
        enterkeyhint="send"
        on:keydown={keyed}
        on:keyup={(event) => event.stopPropagation()}
        on:input={() => props.onTyped(input?.value ?? "")}
        on:blur={() => props.onLeft()}
      />
    </div>
  );
}
