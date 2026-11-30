import { createRoot, createSignal } from "solid-js";

// Why a session's first turn has not begun yet, said where the keeper is looking: whoever started
// the session holds the line, and the session's own pane shows it in place of an empty turn.
const [waits, setWaits] = createRoot(() => createSignal<ReadonlyMap<string, string>>(new Map()));

export function sessionWait(session: string): string | undefined {
  return waits().get(session);
}

export function holdSessionWait(session: string, line: string | undefined): void {
  if (waits().get(session) === line) return;
  const next = new Map(waits());
  if (line === undefined) next.delete(session);
  else next.set(session, line);
  setWaits(next);
}
