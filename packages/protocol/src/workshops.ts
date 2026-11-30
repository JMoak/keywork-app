export type WorkshopSubstrate = "sbx" | "compose" | "host";

export type WorkshopState = "stopped" | "running";

// Since contract 1.42, `resting`: a running sealed workshop asleep between commands.
export type WorkshopHealth = "up" | "resting" | "starting" | "unresponsive" | "down";

export const workshopRefusalCodes = [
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

export type WorkshopRefusalCode = (typeof workshopRefusalCodes)[number];

export interface WorkshopEgressConflict {
  readonly host: string;
  readonly rule: string;
}

export interface WorkshopRefusalFacts {
  readonly code?: WorkshopRefusalCode | undefined;
  readonly installed?: string | undefined;
  readonly qualified?: string | undefined;
  readonly highest?: string | undefined;
  readonly conflicts?: readonly WorkshopEgressConflict[] | undefined;
  readonly kind?: WorkshopSubstrate | undefined;
  readonly broker?: string | undefined;
  readonly command?: string | undefined;
  readonly check?: string | undefined;
  readonly health?: WorkshopHealth | undefined;
  readonly workshop?: string | undefined;
}

// `qualifying`: a newer sbx is checking its own seal on this machine, once per version.
// `sharing`: the workshop is made again from its own disk with `folder` shared in (since 1.42).
export type WorkshopRaiseStage =
  | "qualifying"
  | "downloading"
  | "building"
  | "sealing"
  | "sharing"
  | "refused";

export interface WorkshopRaise extends Omit<WorkshopRefusalFacts, "kind" | "health"> {
  readonly creature: string;
  readonly substrate: WorkshopSubstrate;
  readonly at: string;
  readonly stage: WorkshopRaiseStage;
  readonly folder?: string | undefined;
  readonly refused?: WorkshopRefusalKind | undefined;
  readonly error?: string | undefined;
}

export interface WorkshopRefusedConnection {
  readonly host: string;
  readonly reason: string;
  readonly count: number;
  readonly firstAt: string;
  readonly lastAt: string;
}

export interface WorkshopFileEntry {
  readonly name: string;
  readonly kind: "file" | "directory" | "other";
  readonly sizeBytes: number;
}

export type WorkshopFiles =
  | {
      readonly workshop: string;
      readonly kind: "directory";
      readonly path: string;
      readonly entries: readonly WorkshopFileEntry[];
    }
  | {
      readonly workshop: string;
      readonly kind: "file";
      readonly path: string;
      readonly sizeBytes: number;
      readonly content: string | null;
    };

export interface WorkshopView {
  readonly id: string;
  readonly creature: string;
  readonly substrate: WorkshopSubstrate;
  readonly state: WorkshopState;
  readonly workdir: string;
  readonly brokers: readonly string[];
  readonly limitations: readonly string[];
  readonly display: boolean;
  readonly createdAt: string;
}

// `shared`: made again with another folder shared in; `unanswered`: it does not answer after
// its one stop and wake, and waits for the keeper.
export type WorkshopChangeKind =
  | "created"
  | "started"
  | "stopped"
  | "removed"
  | "shared"
  | "unanswered"
  | "reach";

export interface WorkshopChange {
  readonly change: WorkshopChangeKind;
  readonly workshop: WorkshopView;
}

export interface WorkshopEgressRule {
  readonly host: string;
  readonly port?: number | undefined;
  readonly methods?: "any" | readonly string[] | undefined;
}

export interface WorkshopSpec {
  readonly creature: string;
  readonly substrate: WorkshopSubstrate;
  readonly template?: string | undefined;
  readonly disks?: { rootGb?: number | undefined; dockerGb?: number | undefined } | undefined;
  readonly cpus?: number | undefined;
  readonly memory?: string | undefined;
  readonly gpu?: boolean | undefined;
  readonly egress?: readonly WorkshopEgressRule[] | undefined;
  readonly brokers?: readonly string[] | undefined;
  readonly setup?: string | undefined;
}

export interface WorkshopHealthReport {
  readonly id: string;
  readonly substrate: WorkshopSubstrate;
  readonly health: WorkshopHealth;
  readonly limitations: readonly string[];
}

export interface WorkshopRemoval {
  readonly id: string;
  readonly keptDisk: boolean;
}

export type WorkshopRefusalKind =
  | "invalid"
  | "forbidden"
  | "missing"
  | "conflict"
  | "deferred"
  | "failed"
  | "unavailable";

export interface WorkshopRefusal extends WorkshopRefusalFacts {
  readonly refused: WorkshopRefusalKind;
  readonly error: string;
}

export interface WorkshopSubstrateSupport extends Omit<WorkshopRefusalFacts, "code" | "kind"> {
  readonly kind: WorkshopSubstrate;
  readonly supported: boolean;
  readonly version: string | null;
  readonly reason: string | null;
  readonly code?: WorkshopRefusalCode | null | undefined;
  readonly limitations: readonly string[];
}

export interface WorkshopSubstrateReport {
  readonly substrates: readonly WorkshopSubstrateSupport[];
  readonly preferred: WorkshopSubstrate | null;
}

export type WorkshopOperation =
  | "start"
  | "stop"
  | "health"
  | "remove"
  | "display"
  | "tools"
  | "detail"
  | "exec"
  | "files"
  | "move"
  | "seal";

export interface WorkshopMeasured {
  readonly disk: { readonly usedBytes: number | null; readonly sizeBytes: number | null };
  readonly memory: { readonly usedBytes: number | null; readonly totalBytes: number | null };
  readonly unmeasured: readonly string[];
  readonly at?: string | null | undefined;
}

export interface WorkshopRefusalEntry {
  readonly at: string;
  readonly operation: WorkshopOperation;
  readonly refused: WorkshopRefusalKind;
  readonly error: string;
}

export interface WorkshopTerminalInput {
  readonly command: string;
  readonly cwd?: string | undefined;
  readonly timeoutMs?: number | undefined;
}

export type WorkshopTerminalOutcome =
  | { readonly code: number; readonly timedOut: boolean }
  | { readonly refused: WorkshopRefusalKind; readonly error: string };

export interface WorkshopTerminalEntry {
  readonly at: string;
  readonly tool: "bash";
  readonly origin: "keeper";
  readonly input: WorkshopTerminalInput;
  readonly outcome: WorkshopTerminalOutcome;
}

export interface WorkshopTerminalRun {
  readonly workshop: string;
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

export interface WorkshopEverydayHost {
  readonly host: string;
  readonly for: string;
}

export interface WorkshopAllowedHost {
  readonly host: string;
  readonly sends: boolean;
  readonly at: string;
  readonly rules: readonly string[];
}

export interface WorkshopRefusedHost {
  readonly host: string;
  readonly sends: boolean;
  readonly at: string;
}

export interface WorkshopAskedHost {
  readonly host: string;
  readonly sends: boolean;
  readonly since: string;
}

export interface WorkshopSharedFolder {
  readonly path: string;
  readonly inside: string;
  readonly readOnly: readonly string[];
}

export interface WorkshopUnshared {
  readonly code: WorkshopRefusalCode;
  readonly words: string;
}

// `shared`: a sealed workshop raised in a workspace shares that folder in place, read and write.
// `unshared`: why the folder could not be shared, so the workshop starts empty instead.
export interface WorkshopReach {
  readonly access: "direct" | "shared" | "working-copy" | "none";
  readonly path: string | null;
  readonly returns: string;
  readonly unshared?: WorkshopUnshared | null | undefined;
  readonly shares?: readonly WorkshopSharedFolder[] | undefined;
}

export interface WorkshopDetail extends WorkshopView {
  readonly health?: WorkshopHealth | undefined;
  readonly workspace?: WorkshopReach | undefined;
  readonly egress: {
    readonly policy: "deny-all" | "none";
    readonly enforced: boolean;
    readonly rules: readonly WorkshopEgressRule[];
    readonly brokerHosts: readonly string[];
    // Since contract 1.42: the hosts every sealed workshop may read from, and what the keeper
    // decided about the others.
    readonly everyday?: readonly WorkshopEverydayHost[] | undefined;
    readonly allowed?: readonly WorkshopAllowedHost[] | undefined;
    readonly refused?: readonly WorkshopRefusedHost[] | undefined;
    readonly asking?: readonly WorkshopAskedHost[] | undefined;
  };
  readonly resources: {
    readonly cpus: number;
    readonly memory: string;
    readonly disks: { readonly rootGb: number; readonly dockerGb: number } | null;
    readonly measured: WorkshopMeasured;
  };
  readonly refusals: {
    readonly entries: readonly WorkshopRefusalEntry[];
    readonly connections?: readonly WorkshopRefusedConnection[] | undefined;
    readonly unreported: string;
  };
  readonly terminal: {
    readonly allowed: boolean;
    readonly reason: string;
    readonly log: readonly WorkshopTerminalEntry[];
  };
}

export const workshopTerminalGrantAction = "workshop.exec";

export const workshopTerminalBody = ["command", "cwd", "timeoutMs"] as const;

export function isWorkshopRefusal(value: unknown): value is WorkshopRefusal {
  return typeof value === "object" && value !== null && "refused" in value;
}

export const workshopRoutes = [
  { method: "GET", path: "/workshops", operationId: "listWorkshops" },
  { method: "GET", path: "/workshops/substrates", operationId: "listWorkshopSubstrates" },
  { method: "POST", path: "/workshops", operationId: "createWorkshop" },
  { method: "GET", path: "/workshops/{id}", operationId: "readWorkshop" },
  { method: "POST", path: "/workshops/{id}/start", operationId: "startWorkshop" },
  { method: "POST", path: "/workshops/{id}/stop", operationId: "stopWorkshop" },
  { method: "GET", path: "/workshops/{id}/health", operationId: "workshopHealth" },
  { method: "POST", path: "/workshops/{id}/exec", operationId: "execInWorkshop" },
  { method: "GET", path: "/workshops/{id}/files", operationId: "readWorkshopFiles" },
  { method: "DELETE", path: "/workshops/{id}", operationId: "removeWorkshop" },
  { method: "DELETE", path: "/workshops/{id}/reach/{host}", operationId: "forgetWorkshopReach" },
  { method: "GET", path: "/workshops/{id}/display", operationId: "streamWorkshopDisplay" },
] as const;
