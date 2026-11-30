import {
  type DeliveriesClient,
  deliveriesAfter,
  deliveryChangeOf,
  type KeyworkClient,
  type ServerFeed,
} from "@keywork-app/client";
import { project } from "@keywork-app/habitat";
import {
  type CreatureDeliveries,
  type CreatureDelivery,
  type DeliveryAbout,
  isServedRefusal,
  type SessionDetail,
} from "@keywork-app/protocol";
import { type Accessor, createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import { onReconnected } from "../../../shell/surfaces-store.ts";
import type { ShellSeams } from "../../registry.ts";
import type { HabitatWorld } from "../habitat.ts";

export interface Delivery {
  readonly id: string;
  readonly creature: string;
  readonly title: string;
  readonly request: string | null;
  readonly work: DeliveryAbout["kind"];
  readonly session: string | null;
  readonly project: string | null;
  readonly directory: string;
  readonly at: string;
  readonly opened: boolean;
  readonly files: readonly string[];
}

export interface Storehouse {
  readonly deliveries: readonly Delivery[];
  readonly older: number;
}

export interface KeptDeliveries {
  kept: Accessor<CreatureDeliveries>;
  storehouse: Accessor<Storehouse>;
  opened(delivery: Pick<Delivery, "id" | "opened">): void;
}

export interface DeliverySeams {
  readonly client: DeliveriesClient & Partial<Pick<KeyworkClient, "session">>;
  readonly feed: Pick<ServerFeed, "subscribe" | "onNotice">;
}

export const deliveriesShown = 12;

export function deliverySeamsOf(shell: Pick<ShellSeams, "client" | "feed">): DeliverySeams {
  return { client: shell.client, feed: shell.feed };
}

export function storehouseOf(
  kept: CreatureDeliveries,
  requests: Readonly<Record<string, string>> = {},
): Storehouse {
  const shelved = kept.deliveries.map((each) => deliveryOf(each, requests[each.id]));
  const folded = Object.values(kept.folded).reduce((sum, count) => sum + count, 0);
  return {
    deliveries: shelved.slice(0, deliveriesShown),
    older: folded + Math.max(0, shelved.length - deliveriesShown),
  };
}

export function unopenedBy(kept: CreatureDeliveries): Record<string, number> {
  const waiting: Record<string, number> = {};
  for (const { creature, openedAt } of kept.deliveries) {
    if (openedAt === null) waiting[creature] = (waiting[creature] ?? 0) + 1;
  }
  return waiting;
}

export function everDeliveredBy(kept: CreatureDeliveries): Record<string, number> {
  const delivered: Record<string, number> = { ...kept.folded };
  for (const { creature } of kept.deliveries) delivered[creature] = (delivered[creature] ?? 0) + 1;
  return delivered;
}

export function followTheStorehouse(habitat: HabitatWorld, deliveries: KeptDeliveries): void {
  createEffect(() => {
    const kept = deliveries.kept();
    const ts = new Date().toISOString();
    const shelved = kept.deliveries.filter((delivery) => delivery.openedAt !== null).length;
    habitat.update((world) =>
      project(world, {
        type: "keeper.deliveries",
        ts,
        shelved,
        unopened: unopenedBy(kept),
        delivered: everDeliveredBy(kept),
      }),
    );
  });
}

export function createKeptDeliveries(
  seams: DeliverySeams,
  viewing: () => string | undefined,
): KeptDeliveries {
  const [kept, setKept] = createSignal<CreatureDeliveries>(nothingKept);
  const [requests, setRequests] = createSignal<Readonly<Record<string, string>>>({});
  const asked = new Set<string>();
  const sought = new Set<string>();
  let disposed = false;

  const read = async (): Promise<void> => {
    const listed = await answered(() => seams.client.creatureDeliveries());
    if (!disposed && listed !== undefined && !isServedRefusal(listed)) setKept(listed);
  };
  const open = (id: string): void => {
    if (asked.has(id)) return;
    asked.add(id);
    void answered(() => seams.client.openCreatureDelivery(id));
  };

  onCleanup(
    seams.feed.subscribe((batch) => {
      for (const envelope of batch) {
        const change = deliveryChangeOf(envelope);
        if (change !== undefined) setKept((held) => deliveriesAfter(held, change));
      }
    }),
  );
  onCleanup(onReconnected(seams.feed, () => void read()));
  onCleanup(() => {
    disposed = true;
  });
  void read();

  const seekRequest = async (delivery: CreatureDelivery, session: string): Promise<void> => {
    sought.add(delivery.id);
    const detail = await answered(async () => seams.client.session?.(session));
    const request = detail === undefined ? undefined : requestAnswered(detail, delivery.id);
    if (!disposed && request !== undefined) {
      setRequests((held) => ({ ...held, [delivery.id]: request }));
    }
  };
  createEffect(() => {
    for (const delivery of kept().deliveries) {
      const session = delivery.session;
      if (session === null || delivery.title !== null || delivery.project !== null) continue;
      if (saysNothing(delivery.line) && !sought.has(delivery.id))
        void seekRequest(delivery, session);
    }
  });

  createEffect(() => {
    const session = viewing();
    if (session === undefined) return;
    for (const delivery of kept().deliveries) {
      if (delivery.openedAt === null && delivery.project === null && delivery.session === session)
        open(delivery.id);
    }
  });

  return {
    kept,
    storehouse: createMemo(() => storehouseOf(kept(), requests())),
    opened: (delivery) => {
      if (!delivery.opened) open(delivery.id);
    },
  };
}

const nothingKept: CreatureDeliveries = { deliveries: [], folded: {} };

export function shownLine(delivery: Pick<Delivery, "title" | "request">): string {
  return delivery.request !== null && saysNothing(delivery.title)
    ? delivery.request
    : delivery.title;
}

export function saysNothing(line: string): boolean {
  const words = line.toLowerCase().match(/[a-z']+/g) ?? [];
  return words.every((word) => emptyWords.has(word));
}

const emptyWords = new Set([
  "done",
  "ok",
  "okay",
  "all",
  "set",
  "finished",
  "complete",
  "completed",
  "here",
  "there",
  "you",
  "go",
  "it",
  "is",
  "that's",
  "sure",
  "ready",
]);

function requestAnswered(detail: SessionDetail, delivery: string): string | undefined {
  const outcome = detail.outcomes?.find((each) => each.delivery === delivery);
  if (outcome === undefined) return undefined;
  const frames = new Set(
    (detail.reports ?? []).filter((each) => each.kind === "frame").map((each) => each.index),
  );
  for (let index = outcome.index; index >= 0; index -= 1) {
    const message = detail.messages[index];
    if (message?.role !== "user" || frames.has(index)) continue;
    const text = message.parts.flatMap((part) => (part.type === "text" ? [part.text] : []));
    const said = text.join(" ").trim().split("\n")[0]?.trim() ?? "";
    if (said !== "") return said;
  }
  return undefined;
}

function deliveryOf(kept: CreatureDelivery, request: string | undefined): Delivery {
  return {
    id: kept.id,
    creature: kept.creature,
    title: kept.line,
    request: kept.title ?? request ?? null,
    work: kept.about.kind,
    session: kept.session,
    project: kept.project,
    directory: kept.directory,
    at: kept.at,
    opened: kept.openedAt !== null,
    files: kept.files.map((file) => file.path),
  };
}

async function answered<Answer>(ask: () => Promise<Answer>): Promise<Answer | undefined> {
  try {
    return await ask();
  } catch {
    return undefined;
  }
}
