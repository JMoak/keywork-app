import { z } from "zod";

export const refusalCodes = [
  "sbx-missing",
  "sbx-unqualified",
  "sbx-downgrade",
  "sbx-selfcheck-failed",
  "share-home",
  "share-root",
  "share-state",
  "agent-open",
  "sbx-policy-unset",
  "egress-conflict",
  "no-substrate",
  "broker-missing",
  "workshop-held",
  "sbx-failed",
  "unhealthy",
  "busy",
] as const;

export type RefusalCode = (typeof refusalCodes)[number];

export const refusalFactsSchema = z.object({
  code: z.enum(refusalCodes).nullable().optional().catch(undefined),
  installed: z.string().optional(),
  qualified: z.string().optional(),
  highest: z.string().optional(),
  conflicts: z.array(z.object({ host: z.string(), rule: z.string() })).optional(),
  kind: z.string().optional(),
  broker: z.string().optional(),
  command: z.string().optional(),
  check: z.string().optional(),
  health: z.string().optional(),
  workshop: z.string().optional(),
});

export type RefusalFacts = z.output<typeof refusalFactsSchema>;

export type Sealing =
  | { readonly sealable: true }
  | { readonly sealable: false; readonly reason: string };

export const substrateReportSchema = z.object({
  substrates: z.array(
    refusalFactsSchema.extend({
      kind: z.string(),
      supported: z.boolean(),
      reason: z.string().nullable(),
    }),
  ),
});

export function sealingOf(report: z.output<typeof substrateReportSchema>): Sealing | undefined {
  const sealed = report.substrates.find((row) => row.kind === "sbx");
  if (sealed === undefined) return undefined;
  if (sealed.supported) return { sealable: true };
  return {
    sealable: false,
    reason: refusalWords({ ...sealed, kind: "sbx", error: sealed.reason ?? "" }),
  };
}

export const cannotSealHere: ReadonlySet<RefusalCode> = new Set([
  "sbx-missing",
  "sbx-unqualified",
  "sbx-downgrade",
  "sbx-selfcheck-failed",
  "sbx-policy-unset",
  "no-substrate",
]);

export function cannotSeal(facts: RefusalFacts): boolean {
  return facts.code !== null && facts.code !== undefined && cannotSealHere.has(facts.code);
}

export function refusalWords(refusal: RefusalFacts & { readonly error: string }): string {
  const code = refusal.code;
  return code === null || code === undefined ? refusal.error : wordsFor[code](refusal);
}

type Words = (refusal: RefusalFacts & { readonly error: string }) => string;

const wordsFor: Readonly<Record<RefusalCode, Words>> = {
  "sbx-missing": () =>
    "Docker Sandboxes is not installed on this computer; on Windows, turn on Windows Hypervisor Platform before installing it",
  "sbx-unqualified": ({ installed, qualified, error }) =>
    installed === undefined || qualified === undefined
      ? error
      : `this engine seals with Docker Sandboxes ${qualified}, and ${installed} is installed`,
  "sbx-downgrade": ({ installed, highest, error }) =>
    installed === undefined || highest === undefined
      ? error
      : `Docker Sandboxes ${installed} is older than ${highest}, which this computer already used · install ${highest} or newer`,
  "sbx-selfcheck-failed": ({ installed, qualified, check, error }) =>
    installed === undefined || check === undefined
      ? error
      : `Docker Sandboxes ${installed} failed this computer's check of its seal (${check})${qualified === undefined ? "" : ` · ${qualified} is known to pass it`}`,
  "share-home": () => shareWords["share-home"],
  "share-root": () => shareWords["share-root"],
  "share-state": () => shareWords["share-state"],
  "agent-open": () =>
    "the SSH keys on this computer could still be reached from inside its workshop, so it is not called sealed and did not start",
  // Since the engine chooses deny-all itself where no policy was ever chosen, this is left only
  // for an sbx that would not take it.
  "sbx-policy-unset": () =>
    "Docker Sandboxes would not take the deny-all network rule this engine chose for it · run sbx policy init deny-all in a terminal to see why",
  "egress-conflict": ({ conflicts, error }) => {
    const first = conflicts?.[0];
    return first === undefined
      ? error
      : `Docker Sandboxes already lets every sandbox reach ${first.host}, which a sealed workshop must not · remove that rule first: sbx policy rm network --resource ${first.rule}`;
  },
  "no-substrate": ({ kind }) =>
    kind === "sbx" || kind === undefined
      ? "this engine cannot raise sealed workshops"
      : `this engine cannot raise ${kind} workshops`,
  "broker-missing": ({ broker, error }) =>
    broker === undefined ? error : `this computer holds no ${broker} key to hand it`,
  "workshop-held": ({ workshop, error }) =>
    workshop === undefined ? error : `it already works in workshop ${workshop}`,
  "sbx-failed": ({ command, error }) =>
    command === undefined ? error : `Docker Sandboxes failed at ${command}: ${error}`,
  unhealthy: ({ health, error }) => {
    if (health === undefined) return error;
    return health === "unresponsive"
      ? "its workshop does not answer, even after it was stopped and woken again"
      : `its workshop came up ${health}`;
  },
  busy: () => "it is in the middle of something · the move is here when it is done",
};

export type ShareCode = "share-home" | "share-root" | "share-state";

// Why a sealed workshop was not given its folder, so it starts empty instead.
export const shareWords: Readonly<Record<ShareCode, string>> = {
  "share-home": "your home folder is never shared with a workshop",
  "share-root": "a whole drive is never shared with a workshop",
  "share-state": "this folder holds the creatures' own state, which no workshop may reach",
};

export function unsharedWords(unshared: { readonly code: string; readonly words: string }): string {
  return unshared.code in shareWords ? shareWords[unshared.code as ShareCode] : unshared.words;
}
