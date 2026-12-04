import { type TopBarMode, topBarModes } from "@keywork-app/product";
import { createSignal, For, onMount, Show } from "solid-js";
import { type TopBarPreference, topBarMeanings } from "./top-bar-mode.ts";
import "./top-bar.css";

export interface TopBarSwitchProps {
  preference: TopBarPreference;
}

export function TopBarSwitch(props: TopBarSwitchProps) {
  const [open, setOpen] = createSignal(false);
  let toggle: HTMLButtonElement | undefined;
  const dismiss = (): void => {
    setOpen(false);
    toggle?.focus();
  };
  const choose = (mode: TopBarMode): void => {
    props.preference.choose(mode);
    dismiss();
  };
  const closeWhenFocusLeaves = (event: FocusEvent & { currentTarget: HTMLElement }): void => {
    const into = event.relatedTarget;
    if (!(into instanceof Node && event.currentTarget.contains(into))) setOpen(false);
  };
  return (
    <span class="kw-top-bar-switch" data-native-activation onFocusOut={closeWhenFocusLeaves}>
      <button
        ref={toggle}
        type="button"
        class="kw-top-bar-switch-toggle"
        aria-haspopup="menu"
        aria-expanded={open()}
        onClick={() => setOpen((shown) => !shown)}
      >
        top bar <span class="kw-top-bar-switch-mode">{props.preference.mode()}</span>
      </button>
      <Show when={open()}>
        <TopBarMenu current={props.preference.mode()} onChoose={choose} onDismiss={dismiss} />
      </Show>
    </span>
  );
}

interface TopBarMenuProps {
  current: TopBarMode;
  onChoose(mode: TopBarMode): void;
  onDismiss(): void;
}

function TopBarMenu(props: TopBarMenuProps) {
  let menu: HTMLDivElement | undefined;
  const choices = (): HTMLElement[] => [
    ...(menu?.querySelectorAll<HTMLElement>(".kw-top-bar-choice") ?? []),
  ];
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      props.onDismiss();
      return;
    }
    const move = focusMoves[event.key];
    if (move === undefined || !(event.target instanceof HTMLElement)) return;
    event.preventDefault();
    const all = choices();
    all[move(all.indexOf(event.target), all.length)]?.focus();
  };
  onMount(() => choices()[topBarModes.indexOf(props.current)]?.focus());
  return (
    <div
      ref={menu}
      class="kw-top-bar-menu"
      role="menu"
      aria-label="top bar"
      data-keys-owned
      onKeyDown={onKeyDown}
    >
      <For each={topBarModes}>
        {(mode) => (
          <button
            type="button"
            role="menuitemradio"
            class="kw-top-bar-choice"
            aria-checked={mode === props.current}
            tabIndex={-1}
            onClick={() => props.onChoose(mode)}
          >
            <span class="kw-top-bar-choice-mark" aria-hidden="true">
              {mode === props.current ? "•" : ""}
            </span>
            <span class="kw-top-bar-choice-name">{mode}</span>{" "}
            <span class="kw-top-bar-choice-meaning">{topBarMeanings[mode]}</span>
          </button>
        )}
      </For>
    </div>
  );
}

const focusMoves: Readonly<Record<string, (at: number, count: number) => number>> = {
  ArrowDown: (at, count) => (at + 1) % count,
  ArrowUp: (at, count) => (at - 1 + count) % count,
  Home: () => 0,
  End: (_at, count) => count - 1,
};
