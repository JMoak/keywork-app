import { displayNameOf, type ProductProfile, productProfiles } from "@keywork-app/product";
import { z } from "zod";
import type { ConsentCard, FailureCard, SidecarRun } from "./node-consent.ts";
import { folderName } from "./product.ts";
import { runtimeFailure } from "./runtime-failure.ts";
import { expectedContract } from "./serve-process.ts";

export interface ForwardSeams {
  readonly profile: ProductProfile;
  readonly installation: string;
  readonly sidecar: string;
  run(binary: string, args: readonly string[]): Promise<SidecarRun>;
}

const versions = z.object({ version: z.string(), contract: z.string() });
const needed = z.object({
  kind: z.literal("needed"),
  from: versions,
  to: versions,
  open: z.array(z.string()),
  working: z.array(z.string()),
  serves: z.number(),
});
const brought = z.object({
  kind: z.literal("brought-forward"),
  left: z.array(z.object({ product: z.string() })),
});

export type NewerEngine = z.infer<typeof needed>;

export type EngineForward =
  | { kind: "brought"; left: readonly string[] }
  | { kind: "failed"; code: number | null; detail: string };

const refusedForAnOlderEngine = new Set([
  "incompatible-runtime",
  "consumer-conflict",
  "runtime-running",
  "active-clients",
  "active-work",
]);

/** What a refused start says about the engine: that an older one is in the way, or something else. */
export function olderEngineInTheWay(output: string): boolean {
  const refusal = z.object({ code: z.string() }).safeParse(parsed(output));
  return refusal.success && refusedForAnOlderEngine.has(refusal.data.code);
}

const waits = z.object({ deferred: z.object({ version: z.string(), reason: z.string() }) });

/**
 * What a start that went well says about the engine: that a newer one on the same contract is
 * stored and waits, while the older one runs on.
 */
export function newerEngineWaits(output: string): boolean {
  return waits.safeParse(parsed(output)).success;
}

/** Changes nothing. Undefined when no older engine is in the way, or none that can say so. */
export async function newerEngineReady(seams: ForwardSeams): Promise<NewerEngine | undefined> {
  const ran = await seams.run(seams.sidecar, forwardArgs(seams, true));
  const outlook = needed.safeParse(ran.code === 0 ? parsed(ran.output) : undefined);
  return outlook.success ? outlook.data : undefined;
}

export async function bringEngineForward(seams: ForwardSeams): Promise<EngineForward> {
  const ran = await seams.run(seams.sidecar, forwardArgs(seams, false));
  if (ran.code !== 0) {
    return { kind: "failed", code: ran.code, detail: runtimeFailure(ran.output).message };
  }
  const answer = brought.safeParse(parsed(ran.output));
  const left = answer.success ? answer.data.left.map(({ product }) => productName(product)) : [];
  return { kind: "brought", left: [...new Set(left)] };
}

export function forwardCard(
  { from, to, working }: NewerEngine,
  machine: string,
  profile: ProductProfile,
): ConsentCard {
  const name = displayNameOf(profile);
  const work =
    working.length === 0
      ? "Nothing is being worked on right now."
      : `Work is under way in ${inWords(working.map(folderName))}. It stops there, and you can ask for it again afterwards.`;
  // On the same contract the engine that runs now serves this app too, so the update can wait.
  const canWait = from.contract === to.contract;
  return {
    title: `${name}: engine update`,
    message: `Update the engine on ${machine}?`,
    detail: [
      canWait
        ? `Engine ${to.version} came with this ${name}. Engine ${from.version} is running now, and ${name} opens on it if you leave it.`
        : `This ${name} needs engine ${to.version}. Engine ${from.version} is on this computer now.`,
      work,
      "Everything saved is copied first. If the new engine does not come up, the old one goes back to work with everything as it was.",
    ].join("\n\n"),
    install: "Update",
    decline: "Not now",
    ...(canWait && { optional: true as const }),
  };
}

/** A window of another app holds the old engine, so there is nothing to agree to yet. */
export function closeFirstCard({ open }: NewerEngine, profile: ProductProfile): FailureCard {
  const name = displayNameOf(profile);
  const products = inWords(open.map(productName));
  return {
    title: `${name}: engine update`,
    message: `Close ${products} first.`,
    detail: `This ${name} needs a newer engine, and ${products} still has a window on the old one. Close it, wait half a minute and open ${name} again. Nothing was changed.`,
  };
}

export function stayedCard(detail: string, machine: string, profile: ProductProfile): FailureCard {
  return {
    title: `${displayNameOf(profile)}: engine update`,
    message: `The engine on ${machine} was not updated.`,
    detail,
  };
}

export function leftBehindCard(left: readonly string[], profile: ProductProfile): FailureCard {
  const products = inWords(left);
  return {
    title: `${displayNameOf(profile)}: engine updated`,
    message: `${products} needs an update too.`,
    detail: `The engine is updated and your work is as it was. ${products} opens again once it is updated.`,
  };
}

/** Stopped half way, an update could leave neither engine running, so nothing cuts it short. */
export function runsToItsEnd(args: readonly string[]): boolean {
  return args[1] === "upgrade" && !args.includes("--check");
}

function forwardArgs({ profile, installation }: ForwardSeams, onlyAsk: boolean): readonly string[] {
  return [
    "node",
    "upgrade",
    ...(onlyAsk ? ["--check"] : []),
    "--product",
    profile.id,
    "--installation",
    installation,
    "--contract",
    expectedContract,
    "--json",
  ];
}

function productName(id: string): string {
  const profile = Object.values(productProfiles).find((known) => known.id === id);
  return profile === undefined ? id : displayNameOf(profile);
}

function inWords(names: readonly string[]): string {
  const last = names.at(-1) ?? "";
  return names.length < 2 ? last : `${names.slice(0, -1).join(", ")} and ${last}`;
}

function parsed(output: string): unknown {
  try {
    return JSON.parse(output);
  } catch {
    return undefined;
  }
}
