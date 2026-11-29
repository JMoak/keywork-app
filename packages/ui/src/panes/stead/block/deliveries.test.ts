import type { BatchListener, StreamNotice } from "@keywork-app/client";
import type { HabitatState } from "@keywork-app/habitat";
import { blockScene, type Kit, neonKit } from "@keywork-app/habitat/block";
import { noon, sketchTown, slugOf } from "@keywork-app/habitat/block/testing";
import type {
  BusEnvelope,
  CreatureDeliveries,
  CreatureDelivery,
  CreatureDeliveryChange,
} from "@keywork-app/protocol";
import { createRoot, createSignal } from "solid-js";
import { describe, expect, it } from "vitest";
import { createKeptDeliveries, type DeliverySeams, followTheStorehouse } from "./deliveries.ts";

const worker = slugOf(0);

describe("a workshop's storeys", () => {
  it("follow the work its creature delivered, the folded counted with the listed, and never drop", async () => {
    const engine = fakeEngine({ deliveries: [delivery(2), delivery(1)], folded: {} });
    await inRoot(async () => {
      const [state, setState] = createSignal<HabitatState>(townWithNothingDelivered());
      followTheStorehouse(
        { state, update: (change) => void setState(change) },
        createKeptDeliveries(engine.seams, () => undefined),
      );
      expect(storeysOf(state())).toBe(1);
      await settled();
      expect(storeysOf(state())).toBe(1);

      engine.emit({ change: "delivered", delivery: delivery(3), folded: 0 });
      expect(storeysOf(state())).toBe(2);

      engine.emit({ change: "folded", delivery: delivery(1), folded: 4 });
      expect(storeysOf(state())).toBe(3);

      engine.answersAgain({ deliveries: [delivery(3)], folded: {} });
      await settled();
      expect(storeysOf(state())).toBe(3);
    });
  });
});

function townWithNothingDelivered(): HabitatState {
  const town = sketchTown(1);
  return { ...town, storehouse: { ...town.storehouse, delivered: {} } };
}

function storeysOf(state: HabitatState): number | undefined {
  let storeys: number | undefined;
  const kit: Kit = {
    ...neonKit,
    workshop: (spec) => {
      storeys = spec.storeys;
      return neonKit.workshop(spec);
    },
  };
  blockScene(state, { kit, appearance: "night", now: noon });
  return storeys;
}

function delivery(minute: number): CreatureDelivery {
  return {
    id: `delivery-${minute}`,
    creature: worker,
    line: "Changed notes.md.",
    title: null,
    files: [{ path: "notes.md", added: 1, deleted: 0 }],
    at: new Date(Date.UTC(2026, 10, 26, 9, minute)).toISOString(),
    directory: "/home/keeper",
    session: "session-of-the-worker",
    project: null,
    about: { kind: "conversation" },
    openedAt: null,
  };
}

function fakeEngine(reading: CreatureDeliveries) {
  const listeners = new Set<BatchListener>();
  const noticed = new Set<(notice: StreamNotice) => void>();
  let kept = reading;
  let id = 0;
  const seams: DeliverySeams = {
    client: {
      creatureDeliveries: async () => kept,
      openCreatureDelivery: async (opened) => {
        throw new Error(`nothing here opens ${opened}`);
      },
    },
    feed: {
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      onNotice: (listener) => {
        noticed.add(listener);
        listener({ kind: "connected" });
        return () => noticed.delete(listener);
      },
    },
  };
  return {
    seams,
    answersAgain: (after: CreatureDeliveries) => {
      kept = after;
      for (const listener of [...noticed]) listener({ kind: "connected" });
    },
    emit: (payload: CreatureDeliveryChange) => {
      id += 1;
      const envelope = {
        id,
        ts: payload.delivery.at,
        sessionId: "",
        type: "creature.deliveries",
        payload,
      } as unknown as BusEnvelope;
      for (const listener of [...listeners]) listener([envelope]);
    },
  };
}

async function inRoot(body: () => Promise<void>): Promise<void> {
  let dispose: (() => void) | undefined;
  const run = createRoot((done) => {
    dispose = done;
    return body();
  });
  try {
    await run;
  } finally {
    dispose?.();
  }
}

async function settled(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}
