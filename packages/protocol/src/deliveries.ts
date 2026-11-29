export interface DeliveredFile {
  path: string;
  added: number;
  deleted: number;
}

export type DeliveryAbout =
  | { kind: "conversation" }
  | { kind: "thread" }
  | { kind: "chore"; routineId: string; runId: string };

export interface CreatureDelivery {
  id: string;
  creature: string;
  line: string;
  title: string | null;
  files: readonly DeliveredFile[];
  at: string;
  directory: string;
  session: string | null;
  project: string | null;
  about: DeliveryAbout;
  openedAt: string | null;
}

export interface CreatureDeliveries {
  deliveries: readonly CreatureDelivery[];
  folded: Readonly<Record<string, number>>;
}

export type DeliveryChangeKind = "delivered" | "opened" | "folded";

export interface CreatureDeliveryChange {
  change: DeliveryChangeKind;
  delivery: CreatureDelivery;
  folded: number;
}

export interface DeliveryOpened {
  delivery: CreatureDelivery;
}

export const deliveryRoutes = [
  { method: "GET", path: "/creature-deliveries", operationId: "listCreatureDeliveries" },
  {
    method: "POST",
    path: "/creature-deliveries/{id}/opened",
    operationId: "openCreatureDelivery",
  },
] as const;
