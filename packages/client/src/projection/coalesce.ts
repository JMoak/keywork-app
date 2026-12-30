import type { BusEnvelope } from "@keywork-app/protocol";

export function coalesceEnvelopes(batch: readonly BusEnvelope[]): BusEnvelope[] {
  const merged: BusEnvelope[] = [];
  for (const envelope of batch) {
    const last = merged.at(-1);
    const combined = last === undefined ? undefined : mergedEnvelope(last, envelope);
    if (combined === undefined) merged.push(envelope);
    else merged[merged.length - 1] = combined;
  }
  return merged;
}

export interface FrameBatcher {
  push(envelope: BusEnvelope): void;
  flush(): void;
}

export type TickScheduler = (flush: () => void) => void;

export function batchPerFrame(
  sink: (envelopes: readonly BusEnvelope[]) => void,
  tick: TickScheduler,
): FrameBatcher {
  const pending: BusEnvelope[] = [];
  let armed = false;
  const flush = (): void => {
    armed = false;
    if (pending.length === 0) return;
    sink(coalesceEnvelopes(pending.splice(0)));
  };
  return {
    push: (envelope) => {
      pending.push(envelope);
      if (armed) return;
      armed = true;
      tick(flush);
    },
    flush,
  };
}

function mergedEnvelope(earlier: BusEnvelope, later: BusEnvelope): BusEnvelope | undefined {
  if (earlier.sessionId !== later.sessionId) return undefined;
  if ((earlier.payload.replay === true) !== (later.payload.replay === true)) return undefined;
  if (earlier.type === "tool.output" && later.type === "tool.output") {
    if (earlier.payload.callId !== later.payload.callId) return undefined;
    return {
      ...later,
      payload: { ...later.payload, chunk: earlier.payload.chunk + later.payload.chunk },
    };
  }
  if (earlier.type === "turn.delta" && later.type === "turn.delta") {
    const first = earlier.payload.delta;
    const second = later.payload.delta;
    if (
      (first.type === "text" && second.type === "text") ||
      (first.type === "visible-thinking" && second.type === "visible-thinking")
    ) {
      return {
        ...later,
        payload: { ...later.payload, delta: { ...second, text: first.text + second.text } },
      };
    }
  }
  return undefined;
}
