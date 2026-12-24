import type { OutsideAgentReport } from "./agents.ts";

export type ModelClass = "strong" | "loop" | "decide" | "vision";

export const modelClasses: readonly ModelClass[] = ["strong", "loop", "decide", "vision"];

export type FallbackTrigger =
  | "context-length"
  | "rate-limited"
  | "saturated"
  | "down"
  | "moderation";

export interface ModelFallback {
  class: ModelClass;
  from: string;
  to: string;
  trigger: FallbackTrigger;
  cloud: boolean;
}

export type ModelsChangedReason = "probe" | "manifest" | "health" | "connections" | "agents";

export interface ModelsChanged {
  node: string;
  reason: ModelsChangedReason;
}

export type ModelHealthState = "up" | "loading" | "saturated" | "down";

export interface ModelHealthReading {
  state: ModelHealthState;
  resident: boolean | null;
  detail: string;
  checkedAt: string;
}

export type LicenseAcknowledgement = "required" | "not-required" | "unknown";

export type ModelCostSource = "provider" | "price_table" | "local_estimate";

export interface ModelRow {
  id: string;
  installed: boolean;
  loaded: boolean;
  contextAllocated: number | null;
  health: ModelHealthReading;
  classes: readonly ModelClass[];
  ineligible: readonly { class: ModelClass; missing: readonly string[] }[];
  license: string | null;
  licenseAcknowledgement: LicenseAcknowledgement;
  cost: { source: ModelCostSource; usdPerMillionInput: number; usdPerMillionOutput: number };
  decodeTokensPerSecond?: number | null | undefined;
}

export type ModelServerSource = "advertised" | "probed" | "connection";

export interface ModelServerRow {
  kind: string;
  root: string;
  port: number;
  source: ModelServerSource;
  connection?: string | null | undefined;
  auth: "none" | "key";
  fingerprint: string | null;
  version: string | null;
  health: ModelHealthReading;
  models: readonly ModelRow[];
}

export interface NodeModels {
  node: string;
  servers: readonly ModelServerRow[];
}

export type MarketHealthState = ModelHealthState | "unverified";

export interface MarketHealthReading extends Omit<ModelHealthReading, "state"> {
  state: MarketHealthState;
}

export interface MarketModelRow extends Omit<ModelRow, "health" | "cost"> {
  health: MarketHealthReading;
  cost: ModelRow["cost"] | null;
  released?: string | null;
  acknowledgedAt?: string | null;
}

export interface MarketServerRow extends Omit<ModelServerRow, "source" | "health" | "models"> {
  protocol: string;
  source: "registry";
  health: MarketHealthReading;
  models: readonly MarketModelRow[];
}

export interface InheritRefusal {
  refused: string;
  detail: string;
}

export interface InheritedDecider {
  provider: string;
  model: string;
  decider: "builtin";
  detail: string;
}

export type InheritedModel =
  | { provider: string; model: string }
  | InheritedDecider
  | InheritRefusal;

export type InheritedClasses = Readonly<Record<ModelClass, InheritedModel>>;

export type ConversationMode = "chat" | "tools";

export type ConversationModel =
  | {
      provider: string;
      model: string;
      mode: ConversationMode;
      detail?: string | undefined;
      projectCheck?: ModelTarget;
    }
  | InheritRefusal;

export interface ModelsReport {
  generatedAt: string;
  nodes: readonly NodeModels[];
  market?: readonly MarketServerRow[];
  inherits?: InheritedClasses;
  conversation?: ConversationModel;
  agents?: readonly OutsideAgentReport[];
}

export interface ModelProbeRequest {
  endpoint: string;
  model?: string | undefined;
  behaviour?: boolean | undefined;
  refresh?: boolean | undefined;
}

export type ModelConnectionTarget =
  | "openrouter"
  | "openai"
  | "anthropic"
  | "ollama"
  | "lmstudio"
  | "llamacpp"
  | "vllm"
  | "custom";

export interface ModelConnectionRequest {
  target: ModelConnectionTarget;
  name?: string;
  endpoint?: string;
  key?: string;
  insecureTransport?: boolean;
}

export interface ModelConnectionReport {
  connection: { name: string; endpoint: string; verifiedAt: string; models: readonly string[] };
  choices: readonly string[];
  cannotTalk: readonly string[];
  starting: { model: string | null; configured: string | null; detail?: string };
  models: ModelsReport;
}

export interface ModelConnectionRefusal {
  refused: "target" | "draft" | "plain-http" | "verification";
  field?: "name" | "endpoint" | "key";
  error: string;
}

export interface StartingModelRequest {
  model: string;
  previous?: string | null;
}

export type StartingModelAnswer =
  | { model: string }
  | { error: string; configured: string | null }
  | { error: string };

export type ModelProbeStatus = "recognized" | "unrecognized" | "unreachable";

export interface ModelProbeReport {
  root: string;
  status: ModelProbeStatus;
  fingerprint: { kind: string; version: string | null } | null;
  health: ModelHealthReading | null;
  records: readonly unknown[];
  listedOnly: readonly string[];
  detail: string | null;
}

export interface ModelTarget {
  endpoint: string;
  model: string;
}

export interface ModelLicenseRequest extends ModelTarget {
  license: string;
}

export type ModelAcknowledgement = Readonly<Record<string, unknown>>;

export type ModelBenchReport = Readonly<Record<string, unknown>>;

export type ModelWaitReason = "busy" | "limited";

export interface ModelWait {
  readonly session: string;
  readonly creature: string | null;
  readonly server: string | null;
  readonly reason: ModelWaitReason;
  readonly since: string;
}

export type ModelWaitChangeKind = "waiting" | "over";

export interface ModelWaitChange {
  readonly change: ModelWaitChangeKind;
  readonly wait: ModelWait;
}

export interface ModelWaits {
  readonly waits: readonly ModelWait[];
}

export const modelConnectionRoutes = [
  { method: "POST", path: "/models/connections", operationId: "connectModel" },
  { method: "PUT", path: "/models/starting", operationId: "chooseStartingModel" },
] as const;

export const modelRoutes = [
  { method: "GET", path: "/models", operationId: "listModels" },
  { method: "GET", path: "/model-waits", operationId: "listModelWaits" },
  { method: "POST", path: "/models/probe", operationId: "probeModels" },
  { method: "POST", path: "/models/refresh", operationId: "refreshModels" },
  { method: "POST", path: "/models/acknowledgements", operationId: "acknowledgeModelLicense" },
  { method: "POST", path: "/models/bench", operationId: "benchModel" },
  { method: "GET", path: "/models/bench", operationId: "readModelBench" },
] as const;
