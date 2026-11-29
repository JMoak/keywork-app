import type { Kit } from "../kit.ts";
import { decoRoseKit, decoSilverKit } from "./deco/index.ts";
import { lanternKit } from "./lantern/index.ts";
import { neonKit } from "./neon/index.ts";
import { terraceKit } from "./terrace/index.ts";

export { decoRoseKit, decoSilverKit, lanternKit, neonKit, terraceKit };

// The order the keeper steps through. A stead with no style chosen opens in the first.
export const kits: readonly Kit[] = [decoSilverKit, decoRoseKit, neonKit, lanternKit, terraceKit];

export const firstKit: Kit = decoSilverKit;

// A stead kept before Deco had two colourways names it "deco". It opens in Silver.
const earlierNames: Readonly<Record<string, Kit>> = { deco: decoSilverKit };

export function kitNamed(id: string): Kit | undefined {
  return kits.find((kit) => kit.id === id) ?? earlierNames[id];
}
