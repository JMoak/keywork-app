import type {
  BusEnvelope,
  CreatureDeliveries,
  CreatureDelivery,
  CreatureDeliveryChange,
  DeliveryOpened,
  ServedRefusal,
} from "@keywork-app/protocol";
import { type RanchRequest, servedRefusalOf } from "./ranch.ts";

export interface DeliveriesClient {
  creatureDeliveries(): Promise<CreatureDeliveries | ServedRefusal>;
  openCreatureDelivery(id: string): Promise<CreatureDelivery | ServedRefusal>;
}

export const deliveryOperations = {
  creatureDeliveries: "listCreatureDeliveries",
  openCreatureDelivery: "openCreatureDelivery",
} as const satisfies Record<keyof DeliveriesClient, string>;

export function deliveryRoutes(request: RanchRequest): DeliveriesClient {
  return {
    creatureDeliveries: async () => {
      const response = await request("GET", "/creature-deliveries");
      return (await servedRefusalOf(response)) ?? ((await response.json()) as CreatureDeliveries);
    },
    openCreatureDelivery: async (id) => {
      const response = await request(
        "POST",
        `/creature-deliveries/${encodeURIComponent(id)}/opened`,
      );
      return (
        (await servedRefusalOf(response)) ?? ((await response.json()) as DeliveryOpened).delivery
      );
    },
  };
}

export function deliveryChangeOf(envelope: BusEnvelope): CreatureDeliveryChange | undefined {
  return envelope.type === "creature.deliveries" ? envelope.payload : undefined;
}

export function deliveriesAfter(
  kept: CreatureDeliveries,
  { change, delivery, folded }: CreatureDeliveryChange,
): CreatureDeliveries {
  const others = kept.deliveries.filter((each) => each.id !== delivery.id);
  return {
    deliveries: change === "folded" ? others : newestFirst([...others, delivery]),
    folded: folded === 0 ? kept.folded : { ...kept.folded, [delivery.creature]: folded },
  };
}

function newestFirst(deliveries: readonly CreatureDelivery[]): CreatureDelivery[] {
  return [...deliveries].sort((one, other) => other.at.localeCompare(one.at));
}
