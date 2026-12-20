import { createSignal, onCleanup, Show } from "solid-js";
import { createTileFillStep, stampGlyph } from "../chrome/stamp.ts";

export function OpeningNote(props: { line: string }) {
  const step = createTileFillStep(() => true);
  return (
    <p class="kw-open-note" role="status">
      <span class="kw-open-stamp" aria-hidden="true">
        {stampGlyph("working", step())}
      </span>
      {props.line}
      <WaitedSeconds />
    </p>
  );
}

export function WaitedSeconds() {
  const started = Date.now();
  const [seconds, setSeconds] = createSignal(0);
  const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
  onCleanup(() => clearInterval(timer));
  return (
    <Show when={seconds() >= patientAfterSeconds}>
      <span class="kw-open-waited" aria-hidden="true">
        · {seconds()}s
      </span>
    </Show>
  );
}

const patientAfterSeconds = 3;
