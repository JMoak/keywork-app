import { z } from "zod";

export const modelGroups = ["local", "flagship", "openrouter"] as const;
export type ModelGroup = (typeof modelGroups)[number];
export type ModelSetupScope = "project" | "conversation";

export interface SelectedModel {
  readonly provider: string;
  readonly model: string;
  readonly mode?: "chat" | "tools" | undefined;
}

export interface ProjectCheck extends SelectedModel {
  readonly endpoint: string;
}

export interface ListedModel {
  readonly id: string;
  readonly health?: { state: string } | undefined;
  readonly ineligible?:
    | readonly { class?: string | undefined; missing: readonly string[] }[]
    | undefined;
}

export interface ProviderModel extends ListedModel {
  readonly health: { state: string };
  readonly loaded?: boolean;
  readonly classes?: readonly string[];
}

export interface ModelProvider {
  readonly name: string;
  readonly connection: string | undefined;
  readonly endpoint: string | undefined;
  readonly health: string;
  readonly models: readonly ProviderModel[];
}

export interface ModelInventory {
  readonly providers: readonly ModelProvider[];
  readonly projectCheck?: ProjectCheck | undefined;
  readonly projectModel?: SelectedModel | undefined;
  readonly selected?: SelectedModel | undefined;
  readonly selectionProblem?: string | undefined;
  readonly localCandidate?: string | undefined;
  readonly localLoaded?: string | undefined;
  readonly localService?: string | undefined;
  readonly marketProviders?: readonly string[] | undefined;
  readonly availableMarketModels: readonly SelectedModel[];
}

export function setupInventory(value: unknown, scope: ModelSetupScope = "project"): ModelInventory {
  const report = inventory.parse(value);
  const servers = report.nodes
    .flatMap((node) => node.servers)
    .filter((server) => loopback(server.root));
  const localService = servers.find((server) => server.health.state !== "down");
  const loaded = servers
    .filter((server) => server.health.state === "up")
    .flatMap((server) => server.models)
    .filter((model) => model.loaded && model.health.state === "up");
  const localCandidate = loaded.find((model) => model.classes.includes("strong"));
  const effective =
    scope === "conversation"
      ? (report.conversation ?? report.inherits?.strong)
      : report.inherits?.strong;
  const selected = selection.safeParse(effective);
  const refusal = selectionRefusal.safeParse(effective);
  const project = selection.safeParse(report.inherits?.strong);
  const conversation = conversationSelection.safeParse(report.conversation);
  const target = conversation.success ? conversation.data.projectCheck : undefined;
  const checkable =
    target !== undefined &&
    conversation.success &&
    target.model === conversation.data.model &&
    loopback(target.endpoint);
  return {
    providers: [
      ...report.nodes.flatMap((node) =>
        node.servers.map((server) => ({
          name: server.connection ?? server.kind,
          connection: server.connection ?? undefined,
          endpoint: server.root,
          health: server.health.state,
          models: server.models,
        })),
      ),
      ...(report.market ?? []).map((provider) => ({
        name: provider.connection ?? provider.kind,
        connection: provider.connection ?? provider.kind,
        endpoint: undefined,
        health: provider.health?.state ?? "down",
        models: provider.models ?? [],
      })),
    ],
    projectCheck: checkable ? { ...target, provider: conversation.data.provider } : undefined,
    projectModel: project.success ? project.data : undefined,
    selected: selected.success ? selected.data : undefined,
    selectionProblem:
      refusal.success && refusal.data.refused !== "unconfigured" ? refusal.data.detail : undefined,
    localCandidate: localCandidate?.id,
    localLoaded: loaded[0]?.id,
    localService: localService?.kind,
    marketProviders: report.market?.map((provider) => provider.connection ?? provider.kind),
    availableMarketModels: (report.market ?? []).flatMap((provider) =>
      provider.health === undefined || provider.health.state === "down"
        ? []
        : (provider.models ?? [])
            .filter(offeredForConversation)
            .map((model) => ({ provider: provider.connection ?? provider.kind, model: model.id })),
    ),
  };
}

export function selectedForSetup(
  inventory: ModelInventory | undefined,
  current: SelectedModel | undefined,
): SelectedModel | undefined {
  if (current === undefined) return inventory?.selected;
  const matches = (model: SelectedModel | undefined) => sameModel(model, current);
  if (matches(inventory?.selected)) return inventory?.selected;
  return inventory?.availableMarketModels.some(matches) ? current : undefined;
}

export function sameModel(a: SelectedModel | undefined, b: SelectedModel | undefined): boolean {
  return a !== undefined && b !== undefined && a.provider === b.provider && a.model === b.model;
}

export function missingText(row: ListedModel): boolean {
  return (
    row.ineligible?.some(
      (gap) =>
        (gap.class === "strong" || gap.class === "loop") && gap.missing.includes("modalities"),
    ) === true
  );
}

export function offeredForConversation(row: ListedModel): boolean {
  return row.health?.state !== "down" && !missingText(row);
}

export function localSetupAddress(provider: ModelProvider | undefined): string | undefined {
  if (!provider || provider.connection || provider.health === "down") return;
  const address = safeEndpoint(provider.endpoint);
  if (!address || !loopback(address)) return;
  const { origin, pathname } = new URL(address);
  if (pathname === "/" || pathname === "/v1") return `${origin}/v1`;
}

interface ModelListing {
  readonly kind: string;
  readonly connection?: string | null | undefined;
  readonly health: { state: string };
  readonly models?: readonly ListedModel[] | undefined;
}

export function connectedModels(
  report: {
    nodes: readonly { servers: readonly ModelListing[] }[];
    market?: readonly ModelListing[] | undefined;
  },
  include: (row: ListedModel) => boolean,
): string[] {
  const references = (row: ModelListing, provider: string | null | undefined) =>
    !provider || row.health.state === "down"
      ? []
      : (row.models ?? []).filter(include).map((model) => `${provider}/${model.id}`);
  const local = report.nodes.flatMap((node) =>
    node.servers.flatMap((row) => references(row, row.connection)),
  );
  const market = (report.market ?? []).flatMap((row) =>
    references(row, row.connection ?? row.kind),
  );
  return [...new Set([...local, ...market])];
}

export function modelDestination(
  selected: SelectedModel,
  inventory: ModelInventory | undefined,
): string {
  const market = inventory?.marketProviders;
  if (market?.includes(selected.provider)) {
    return `${selected.provider} may charge for replies.`;
  }
  return `Provider: ${selected.provider}.`;
}

export function safeEndpoint(text: string | undefined): string | undefined {
  if (!text || !/^https?:\/\//i.test(text) || /[?#@\s\\]/.test(text)) return undefined;
  try {
    const url = new URL(text);
    if (url.username || url.password) return undefined;
    return url.href.replace(/\/$/, "");
  } catch {
    return undefined;
  }
}

export function needsHttpConsent(endpoint: string): boolean {
  if (!endpoint.startsWith("http://") || loopback(endpoint)) return false;
  const host = new URL(endpoint).hostname;
  const tailnet = /^100\.(\d+)\.\d+\.\d+$/.exec(host);
  const second = Number(tailnet?.[1]);
  return !(
    host.endsWith(".localhost") ||
    host.endsWith(".ts.net") ||
    (second >= 64 && second <= 127) ||
    host.startsWith("[fd7a:115c:a1e0:")
  );
}

export function loopback(root: string): boolean {
  try {
    const { protocol, hostname, username, password } = new URL(root);
    if ((protocol !== "http:" && protocol !== "https:") || username !== "" || password !== "")
      return false;
    return (
      hostname === "localhost" || hostname === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(hostname)
    );
  } catch {
    return false;
  }
}

const selection = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
  mode: z.enum(["chat", "tools"]).optional(),
});
const conversationSelection = selection.extend({
  projectCheck: z.object({ endpoint: z.string(), model: z.string() }).optional(),
});
const selectionRefusal = z.object({ refused: z.string(), detail: z.string().min(1) });
const health = z.object({ state: z.string() });
export const listedModel = z.object({
  id: z.string(),
  health: health.optional(),
  ineligible: z
    .array(z.object({ class: z.string().optional(), missing: z.array(z.string()) }))
    .optional(),
});
const inventory = z.object({
  nodes: z.array(
    z.object({
      servers: z.array(
        z.object({
          kind: z.string(),
          connection: z.string().nullish(),
          root: z.string(),
          health,
          models: z.array(
            listedModel.extend({ loaded: z.boolean(), classes: z.array(z.string()), health }),
          ),
        }),
      ),
    }),
  ),
  market: z
    .array(
      z.object({
        kind: z.string(),
        connection: z.string().nullish(),
        health: health.optional(),
        models: z.array(listedModel.extend({ health })).optional(),
      }),
    )
    .optional(),
  inherits: z.object({ strong: z.unknown() }).optional(),
  conversation: z.unknown().optional(),
});
