import type {
  AbortOutcome,
  AirlockDelivery,
  AirlockFinish,
  AirlockReading,
  AirlockTriage,
  AnswerOutcome,
  ApproveOutcome,
  ArcCloseOutcome,
  ArcSummary,
  ArcsView,
  AskRefusal,
  AskScope,
  AskVerdict,
  BotDraft,
  BotEntry,
  BotSummary,
  BusEnvelope,
  CandidateChoice,
  ChangedFileReading,
  ChangesReading,
  CompactReading,
  ContextReading,
  ControlRefusal,
  ControlRefusalKind,
  CostReading,
  DenyReason,
  DiscardOutcome,
  DiscardTrashedOutcome,
  EffortLevel,
  EffortReading,
  EntryLabel,
  EntryRefusal,
  ExportReading,
  ExportRequest,
  FileRange,
  FileReading,
  FlushReading,
  FocusedDir,
  ForgetReading,
  ForkedSession,
  ForkOutcome,
  GrantOutcome,
  GrantRecorded,
  GrantRefusal,
  GrantRevoked,
  InjectOutcome,
  LabelOutcome,
  LeafOutcome,
  McpServerStatus,
  MemoryAnswer,
  MemoryDaily,
  MemoryDailyDates,
  MemoryGarden,
  MemoryInbox,
  MemoryLedger,
  MemoryNoteDetail,
  MemoryNotes,
  MemoryQuestion,
  ModelReading,
  ModeReading,
  OfferedAnswer,
  PendingAsk,
  PermissionRule,
  PermissionsView,
  PictureReading,
  PresetName,
  PresetReading,
  PromptInjection,
  PromptOutcome,
  PurgedTrash,
  QuestionAnswers,
  QuestionChoice,
  QuestionRefusal,
  QueueCancelReading,
  QueuedPrompt,
  QueueMoveReading,
  QueueReport,
  QuietReading,
  RedoReading,
  RemoveOutcome,
  RenameReading,
  ResolutionFailure,
  RestoreOutcome,
  RestorePreviewReading,
  RestoreScope,
  RevertReply,
  ReviewVerdict,
  RevokeOutcome,
  RoutineNeed,
  SendBehavior,
  SessionBinding,
  SessionDetail,
  SessionEntries,
  SessionRow,
  SessionSummary,
  SetAsideReading,
  SpillReading,
  SpillSlice,
  SurfaceRefusal,
  ThemesView,
  ThinkingReading,
  TreeReading,
  TrustOutcome,
  TurnRestoreReading,
  UndoReading,
  VerdictRecording,
  VerdictsReading,
  WorkInFlight,
  WorkspaceChoice,
  WorkspaceUse,
  WorkspaceView,
  WoundDown,
  WriteResult,
} from "@keywork-app/protocol";
import { type CreatureProjectsClient, creatureProjectClient } from "./creature-projects.ts";
import { type DeliveriesClient, deliveryRoutes } from "./deliveries.ts";
import { type FeedItemsClient, feedItemRoutes } from "./feed-items.ts";
import { type HonoursClient, honourRoutes } from "./honours.ts";
import { type JobsClient, jobsRoutes } from "./jobs.ts";
import { type ModelWaitsClient, modelWaitRoutes } from "./model-waits.ts";
import { type NotificationsClient, notificationRoutes } from "./notifications.ts";
import { type PromisesClient, promiseRoutes } from "./promises.ts";
import { type RanchClient, ranchRoutes } from "./ranch.ts";
import { type ScenesClient, sceneRoutes } from "./scenes.ts";
import { type ShowClient, showRoutes } from "./show.ts";
import {
  envelopeOf,
  type FrameReader,
  frameId,
  noticesOf,
  type StreamNotice,
  sseFrames,
} from "./sse.ts";

export interface KeyworkClient {
  readonly url: string;
  document(): Promise<ServerDocument>;
  sessions(): Promise<readonly SessionRow[]>;
  session(id: string): Promise<SessionDetail | undefined>;
  createSession(): Promise<SessionSummary>;
  prompt(id: string, text: string, behavior: SendBehavior): Promise<PromptOutcome>;
  sendNow(id: string, text: string): Promise<SetAsideReading>;
  moveQueued(id: string, itemId: string, to: number): Promise<QueueMoveReading>;
  cancelQueued(id: string, itemId: string): Promise<QueueCancelReading>;
  inject(id: string, injection: PromptInjection): Promise<InjectOutcome>;
  abort(id: string): Promise<AbortOutcome>;
  entries(id: string): Promise<SessionEntries | undefined>;
  fork(id: string, entryId: string): Promise<ForkOutcome>;
  labelEntry(id: string, entryId: string, label: string | null): Promise<LabelOutcome>;
  moveLeaf(id: string, entryId: string | null): Promise<LeafOutcome>;
  // Since contract 1.44 `delivery` narrows either reading to what one delivery changed.
  changes(id: string, delivery?: string): Promise<ChangesReading>;
  changedFile(id: string, path: string, delivery?: string): Promise<ChangedFileReading>;
  hunkVerdicts(id: string): Promise<VerdictsReading>;
  recordHunkVerdict(id: string, verdict: ReviewVerdict): Promise<VerdictRecording>;
  removeSession(id: string): Promise<RemoveOutcome>;
  listTrash(): Promise<readonly SessionSummary[]>;
  restoreSession(id: string): Promise<RestoreOutcome>;
  discardTrashedSession(id: string): Promise<DiscardTrashedOutcome>;
  purgeTrash(): Promise<PurgedTrash>;
  work(): Promise<WorkInFlight | "unreported">;
  shutDown(): Promise<WoundDown | "unavailable">;
  setModel(id: string, reference: string): Promise<ModelReading>;
  setThinking(id: string, on: boolean): Promise<ThinkingReading>;
  setEffort(id: string, level: EffortLevel | null): Promise<EffortReading>;
  /** Puts a session in one of its agent program's own modes, from the next message on. */
  setMode(id: string, mode: string): Promise<ModeReading>;
  compact(id: string, focus?: string): Promise<CompactReading>;
  undo(id: string): Promise<UndoReading>;
  redo(id: string): Promise<RedoReading>;
  restoreTurn(id: string, turn: number, scope?: RestoreScope): Promise<TurnRestoreReading>;
  previewRestore(id: string, turn: number, scope?: RestoreScope): Promise<RestorePreviewReading>;
  context(id: string): Promise<ContextReading>;
  cost(id: string): Promise<CostReading>;
  exportSession(id: string, request?: ExportRequest): Promise<ExportReading>;
  rename(id: string, title: string): Promise<RenameReading>;
  setQuiet(id: string, on: boolean): Promise<QuietReading>;
  flush(id: string): Promise<FlushReading>;
  forget(id: string, entryId: string, replacement?: string): Promise<ForgetReading>;
  spill(id: string, spillId: string, range?: FileRange): Promise<SpillReading>;
  /** One picture a message of the session holds, by the id the message tells it under. */
  picture(id: string, imageId: string): Promise<PictureReading>;
  applyPreset(name: PresetName, confirmed?: boolean): Promise<PresetReading>;
  asks(): Promise<readonly PendingAsk[]>;
  routineNeeds(): Promise<readonly RoutineNeed[]>;
  answerAsk(
    callId: string,
    verdict: AskVerdict,
    scope?: AskScope,
    reason?: DenyReason,
    note?: string,
  ): Promise<AnswerOutcome>;
  /** Sends an agent program the one of its own answers that was picked. */
  answerWith(callId: string, picked: OfferedAnswer, note?: string): Promise<AnswerOutcome>;
  /** Answers an ask that carries `questions`. A refused answer leaves it open. */
  answerQuestions(
    callId: string,
    answers: QuestionAnswers,
  ): Promise<Exclude<AnswerOutcome, AskRefusal> | QuestionRefusal>;
  permissions(): Promise<PermissionsView>;
  grantWorkspaceRule(rule: PermissionRule): Promise<GrantOutcome>;
  grantSessionRule(sessionId: string, rule: PermissionRule): Promise<GrantOutcome>;
  revokeWorkspaceGrant(rule: PermissionRule): Promise<RevokeOutcome>;
  revokeSessionGrant(sessionId: string, rule: PermissionRule): Promise<RevokeOutcome>;
  events(options?: EventStreamOptions): AsyncIterable<BusEnvelope>;
  memory(): Promise<MemoryGarden>;
  memoryInbox(): Promise<MemoryInbox>;
  approveStagedItem(id: string): Promise<ApproveOutcome>;
  discardStagedItem(id: string): Promise<DiscardOutcome>;
  memoryNotes(layer?: string): Promise<MemoryNotes | undefined>;
  memoryNote(name: string): Promise<MemoryNoteDetail | undefined>;
  memoryDailyDates(): Promise<MemoryDailyDates>;
  memoryDaily(date: string): Promise<MemoryDaily>;
  memoryLedger(): Promise<MemoryLedger>;
  revertLedgerEntry(id: string): Promise<RevertReply>;
  askMemory(question: MemoryQuestion): Promise<MemoryAnswer>;
  airlock(slug: string): Promise<AirlockReading | undefined>;
  triageAirlockCandidate(
    slug: string,
    note: string,
    choice: CandidateChoice,
  ): Promise<AirlockTriage>;
  triageAirlockQuestion(
    slug: string,
    title: string,
    choice: QuestionChoice,
  ): Promise<AirlockTriage>;
  deliverAirlock(slug: string): Promise<AirlockDelivery>;
  finishAirlock(slug: string, force?: boolean): Promise<AirlockFinish>;
  workspace(): Promise<WorkspaceView>;
  tree(path: string): Promise<TreeReading>;
  file(path: string, range?: FileRange): Promise<FileReading>;
  trustWorkspace(): Promise<TrustOutcome>;
  mcpServers(): Promise<readonly McpServerStatus[]>;
  restartMcpServer(name: string): Promise<McpServerStatus | SurfaceRefusal>;
  setMcpServerEnabled(name: string, on: boolean): Promise<McpServerStatus | SurfaceRefusal>;
  mcpServerTools(name: string): Promise<readonly string[] | SurfaceRefusal>;
  arcs(): Promise<ArcsView | SurfaceRefusal>;
  createArc(slug: string): Promise<ArcSummary | SurfaceRefusal>;
  closeArc(slug: string, direction?: string): Promise<ArcCloseOutcome | SurfaceRefusal>;
  abandonArc(slug: string): Promise<"abandoned" | SurfaceRefusal>;
  setArcTheme(slug: string, theme: string | null): Promise<ArcSummary | SurfaceRefusal>;
  bindSessionArc(id: string, slug: string | null): Promise<SessionBinding | SurfaceRefusal>;
  bots(): Promise<readonly BotSummary[]>;
  createBot(draft: BotDraft): Promise<BotEntry | SurfaceRefusal>;
  bindSessionBot(id: string, name: string | null): Promise<SessionBinding | SurfaceRefusal>;
  workspaces(): Promise<readonly WorkspaceChoice[]>;
  createWorkspace(slug: string): Promise<{ slug: string } | SurfaceRefusal>;
  useWorkspace(slug: string | null): Promise<WorkspaceUse | SurfaceRefusal>;
  focusWorkspaceDir(slug: string | null, dir: string): Promise<FocusedDir | SurfaceRefusal>;
  unfocusWorkspaceDir(slug: string | null, dir: string): Promise<FocusedDir | SurfaceRefusal>;
  themes(): Promise<ThemesView>;
}

export type ConsoleClient = KeyworkClient &
  RanchClient &
  CreatureProjectsClient &
  ShowClient &
  ScenesClient &
  HonoursClient &
  ModelWaitsClient &
  NotificationsClient &
  PromisesClient &
  DeliveriesClient &
  FeedItemsClient &
  JobsClient;

export interface ServerDocument {
  version: string;
  contract?: string | undefined;
  operationIds: string[];
}

export interface ServerTicket {
  url: string;
  token: string;
}

export interface EventStreamOptions {
  since?: number | undefined;
  session?: string | undefined;
  signal?: AbortSignal | undefined;
  onOpen?: (() => void) | undefined;
  onNotice?: ((notice: StreamNotice) => void) | undefined;
  pause?: Delay | undefined;
}

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export type Delay = (ms: number, signal: AbortSignal | undefined) => Promise<void>;

export interface ClientSeams {
  fetch?: Fetch;
  readFrames?: FrameReader;
  delay?: Delay;
}

export class ServerRefusal extends Error {
  readonly status: number;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ServerRefusal";
    this.status = status;
  }
}

export class PromptRefusal extends ServerRefusal {
  readonly refused: string;

  constructor(detail: string, refused: string) {
    super(409, detail);
    this.name = "PromptRefusal";
    this.refused = refused;
  }
}

export const maxDenialNote = 1000;

export const reconnectDelaysMs = { first: 250, ceiling: 5000 } as const;

export function reconnectDelayMs(attempt: number): number {
  return Math.min(reconnectDelaysMs.first * 2 ** attempt, reconnectDelaysMs.ceiling);
}

export function keyworkClient(ticket: ServerTicket, seams: ClientSeams = {}): ConsoleClient {
  return clientOver(
    ticket.url.replace(/\/+$/, ""),
    authorizedFetch(ticket, seams.fetch ?? fetch),
    seams,
  );
}

export function keyworkClientOver(transport: Fetch, seams: ClientSeams = {}): ConsoleClient {
  return clientOver("", transport, seams);
}

export function authorizedFetch(ticket: ServerTicket, transport: Fetch): Fetch {
  return (input, init = {}) =>
    transport(input, {
      ...init,
      headers: { authorization: `Bearer ${ticket.token}`, ...(init.headers ?? {}) },
    });
}

function clientOver(url: string, transport: Fetch, seams: ClientSeams): ConsoleClient {
  const readFrames = seams.readFrames ?? sseFrames;
  const delay = seams.delay ?? sleep;
  const request = (method: string, path: string, body?: unknown, init: RequestInit = {}) =>
    transport(`${url}${path}`, {
      ...init,
      method,
      headers: {
        ...(body !== undefined && { "content-type": "application/json" }),
        ...(init.headers ?? {}),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  const answer = async (callId: string, said: Record<string, unknown>): Promise<AnswerOutcome> => {
    const response = await request("POST", `/asks/${encodeURIComponent(callId)}`, said);
    if (response.status === 404) return "missing";
    if (response.status === 409) return "already-settled";
    if (response.status === 400) return askRefusalOf(response);
    await json(response);
    return "settled";
  };
  return {
    url,
    document: async () => documentOf(await json<OpenApiShape>(await request("GET", "/doc"))),
    sessions: async () => {
      const listed = await json<{ sessions: SessionRow[] }>(await request("GET", "/sessions"));
      return listed.sessions;
    },
    session: async (id) => {
      const response = await request("GET", `/sessions/${encodeURIComponent(id)}`);
      return response.status === 404 ? undefined : json<SessionDetail>(response);
    },
    createSession: () => request("POST", "/sessions").then(json<SessionSummary>),
    prompt: async (id, text, behavior) => {
      const response = await request("POST", `/sessions/${encodeURIComponent(id)}/prompt`, {
        text,
        behavior,
      });
      if (response.status === 404) return "missing";
      if (response.status === 409) throw await promptRefusalOf(response);
      const outcome = await json<{ queued: boolean }>(response);
      return outcome.queued ? "queued" : "started";
    },
    ...queueRoutes(request),
    inject: async (id, injection) => {
      const response = await request(
        "POST",
        `/sessions/${encodeURIComponent(id)}/inject`,
        injection,
      );
      if (response.status === 404) return "missing";
      const outcome = await json<{ queued: boolean }>(response);
      return outcome.queued ? "queued" : "started";
    },
    abort: async (id) => {
      const response = await request("POST", `/sessions/${encodeURIComponent(id)}/abort`);
      if (response.status === 404) return "missing";
      const outcome = await json<{ interrupted: boolean }>(response);
      return outcome.interrupted ? "aborted" : "idle";
    },
    entries: async (id) => {
      const response = await request("GET", `/sessions/${encodeURIComponent(id)}/entries`);
      return response.status === 404 ? undefined : json<SessionEntries>(response);
    },
    fork: async (id, entryId) => {
      const response = await request("POST", `/sessions/${encodeURIComponent(id)}/fork`, {
        entryId,
      });
      if (response.status === 404) return entryRefusalOf(response);
      return json<ForkedSession>(response);
    },
    labelEntry: async (id, entryId, label) => {
      const response = await request("POST", `/sessions/${encodeURIComponent(id)}/label`, {
        entryId,
        label,
      });
      if (response.status === 404) return entryRefusalOf(response);
      return json<EntryLabel>(response);
    },
    moveLeaf: async (id, entryId) => {
      const response = await request("POST", `/sessions/${encodeURIComponent(id)}/leaf`, {
        entryId,
      });
      if (response.status === 404) return entryRefusalOf(response);
      if (response.status === 409) return "busy";
      return json<{ leafId: string | null }>(response);
    },
    changes: async (id, delivery) => {
      const query = delivery === undefined ? "" : `?${new URLSearchParams({ delivery })}`;
      const response = await request("GET", `/sessions/${encodeURIComponent(id)}/changes${query}`);
      if (response.status === 404) return "missing";
      if (response.status === 409) return "no-baseline";
      return json<ChangesReading>(response);
    },
    changedFile: async (id, path, delivery) => {
      const query = new URLSearchParams(delivery === undefined ? { path } : { path, delivery });
      const response = await request(
        "GET",
        `/sessions/${encodeURIComponent(id)}/changes/file?${query}`,
      );
      if (response.status === 403) return "outside-scope";
      if (response.status === 404) return "missing";
      if (response.status === 409) return "no-baseline";
      return json<ChangedFileReading>(response);
    },
    hunkVerdicts: async (id) => {
      const response = await request("GET", `/sessions/${encodeURIComponent(id)}/changes/verdicts`);
      if (response.status === 404) return "missing";
      return json<VerdictsReading>(response);
    },
    recordHunkVerdict: async (id, verdict) => {
      const response = await request(
        "POST",
        `/sessions/${encodeURIComponent(id)}/changes/verdicts`,
        verdict,
      );
      if (response.status === 404) return "missing";
      if (response.status === 501) return "unwired";
      return json<VerdictRecording>(response);
    },
    ...lifecycleRoutes(request),
    ...workRoutes(request),
    asks: async () => {
      const listed = await json<{ asks: PendingAsk[] }>(await request("GET", "/asks"));
      return listed.asks;
    },
    routineNeeds: async () => {
      const listed = await json<{ items: RoutineNeed[] }>(
        await request("GET", "/routines/needs-you"),
      );
      return Array.isArray(listed.items) ? listed.items : [];
    },
    answerAsk: async (callId, verdict, scope, reason, note) =>
      answer(callId, {
        verdict,
        ...(scope !== undefined && { scope }),
        ...(verdict === "denied" && reason !== undefined && { reason }),
        ...denialNote(verdict, note),
      }),
    answerWith: async (callId, { id, verdict }, note) =>
      answer(callId, { verdict, choice: id, ...denialNote(verdict, note) }),
    answerQuestions: async (callId, answers) => {
      const response = await request("POST", `/asks/${encodeURIComponent(callId)}`, {
        verdict: "granted",
        answers,
      });
      if (response.status === 404) return "missing";
      if (response.status === 409) return "already-settled";
      if (response.status === 400) return questionRefusalOf(response);
      await json(response);
      return "settled";
    },
    ...grantRoutes(request),
    ...sessionVerbRoutes(request),
    ...memoryRoutes(request),
    ...workspaceRoutes(request),
    ...surfaceRoutes(request),
    ...ranchRoutes(request),
    ...creatureProjectClient(request),
    ...showRoutes(request),
    ...sceneRoutes(request),
    ...honourRoutes(request),
    ...modelWaitRoutes(request),
    ...notificationRoutes(request),
    ...promiseRoutes(request),
    ...deliveryRoutes(request),
    ...feedItemRoutes(request),
    ...jobsRoutes(request),
    events: (options = {}) =>
      resumingEvents(
        options,
        (lastId) =>
          request("GET", eventsPath(options), undefined, {
            ...(options.signal !== undefined && { signal: options.signal }),
            headers: lastId === undefined ? {} : { "last-event-id": String(lastId) },
          }),
        readFrames,
        delay,
      ),
  };
}

type Request = (method: string, path: string, body?: unknown) => Promise<Response>;

type SessionVerbRoutes = Pick<
  KeyworkClient,
  | "setModel"
  | "setThinking"
  | "setEffort"
  | "setMode"
  | "compact"
  | "undo"
  | "redo"
  | "restoreTurn"
  | "previewRestore"
  | "context"
  | "cost"
  | "exportSession"
  | "rename"
  | "setQuiet"
  | "flush"
  | "forget"
  | "spill"
  | "picture"
  | "applyPreset"
>;

function sessionVerbRoutes(request: Request): SessionVerbRoutes {
  const verb = (id: string, name: string, body?: unknown): Promise<Response> =>
    request("POST", `/sessions/${encodeURIComponent(id)}/${name}`, body);
  const reading = (id: string, name: string): Promise<Response> =>
    request("GET", `/sessions/${encodeURIComponent(id)}/${name}`);
  return {
    setModel: async (id, reference) => {
      const response = await verb(id, "model", { reference });
      return response.status === 400 ? unresolvedModel(response) : answered(response);
    },
    setThinking: async (id, on) => answered(await verb(id, "thinking", { on })),
    setEffort: async (id, level) => answered(await verb(id, "effort", { level })),
    setMode: async (id, mode) => {
      const response = await verb(id, "mode", { mode });
      return response.status === 422
        ? { refused: "invalid", detail: await refusalDetail(response) }
        : answered(response);
    },
    compact: async (id, focus) =>
      answered(await verb(id, "compact", focus === undefined ? {} : { focus })),
    undo: async (id) => answered(await verb(id, "undo")),
    redo: async (id) => answered(await verb(id, "redo")),
    restoreTurn: async (id, turn, scope) =>
      answered(await verb(id, "restore", { turn, ...(scope !== undefined && { scope }) })),
    previewRestore: async (id, turn, scope) => {
      const response = await reading(id, `restore?${restoreQuery(turn, scope)}`);
      if (response.status !== 404) return json(response);
      return (await refusalDetail(response)) === missingSessionDetail ? "missing" : "unknown-turn";
    },
    context: async (id) => {
      const response = await reading(id, "context");
      return response.status === 404 ? "missing" : json(response);
    },
    cost: async (id) => {
      const response = await reading(id, "cost");
      return response.status === 404 ? "missing" : json(response);
    },
    exportSession: async (id, exportRequest = {}) => {
      const response = await verb(id, "export", exportRequest);
      return response.status === 200 ? { html: await response.text() } : answered(response);
    },
    rename: async (id, title) => answered(await verb(id, "rename", { title })),
    setQuiet: async (id, on) => {
      const response = await verb(id, "quiet", { on });
      return response.status === 404 ? "missing" : json(response);
    },
    flush: async (id) => answered(await verb(id, "flush")),
    forget: async (id, entryId, replacement) =>
      answered(
        await verb(id, "forget", { entryId, ...(replacement !== undefined && { replacement }) }),
      ),
    spill: async (id, spillId, range = {}) => {
      const response = await request(
        "GET",
        `/sessions/${encodeURIComponent(id)}/spills/${encodeURIComponent(spillId)}${rangeQuery(range)}`,
      );
      if (response.status === 404) return spillGoneOrMissing(response);
      if (response.status === 415) return "binary";
      return json<SpillSlice>(response);
    },
    picture: async (id, imageId) => {
      const response = await request(
        "GET",
        `/sessions/${encodeURIComponent(id)}/images/${encodeURIComponent(imageId)}`,
      );
      if (response.status === 404) return "missing";
      if (!response.ok) throw new ServerRefusal(response.status, await refusalDetail(response));
      return {
        mediaType: response.headers.get("content-type") ?? "application/octet-stream",
        bytes: new Uint8Array(await response.arrayBuffer()),
      };
    },
    applyPreset: async (name, confirmed = false) => {
      const response = await request("POST", "/preset", {
        name,
        ...(confirmed && { confirmed: true }),
      });
      return (await controlRefusalOf(response, "needs-confirmation")) ?? json(response);
    },
  };
}

type QueueRoutes = Pick<KeyworkClient, "sendNow" | "moveQueued" | "cancelQueued">;

function queueRoutes(request: Request): QueueRoutes {
  const queued = (id: string, itemId: string, tail = ""): string =>
    `/sessions/${encodeURIComponent(id)}/queue/${encodeURIComponent(itemId)}${tail}`;
  return {
    sendNow: async (id, text) => {
      const response = await request("POST", `/sessions/${encodeURIComponent(id)}/prompt`, {
        text,
        behavior: "now",
      });
      if (response.status === 404) return "missing";
      if (response.status === 409) throw await promptRefusalOf(response);
      return (await json<{ setAside?: QueuedPrompt[] }>(response)).setAside ?? [];
    },
    moveQueued: async (id, itemId, to) => {
      const response = await request("POST", queued(id, itemId, "/move"), { to });
      if (response.status === 404) return queueMissOf(response);
      if (response.status === 409) return queueConflictOf(response);
      return json<QueueReport>(response);
    },
    cancelQueued: async (id, itemId) => {
      const response = await request("DELETE", queued(id, itemId));
      if (response.status === 404) return queueMissOf(response);
      return json<QueueReport>(response);
    },
  };
}

async function promptRefusalOf(response: Response): Promise<ServerRefusal> {
  const body = (await response.json().catch(() => ({}))) as { error?: unknown; refused?: unknown };
  const detail = typeof body.error === "string" ? body.error : "the server answered 409";
  return typeof body.refused === "string"
    ? new PromptRefusal(detail, body.refused)
    : new ServerRefusal(409, detail);
}

async function queueMissOf(response: Response): Promise<"missing" | "unknown-item"> {
  return (await refusalDetail(response)) === missingSessionDetail ? "missing" : "unknown-item";
}

const pastTheEndDetail = "to is past the end of the queue";

async function queueConflictOf(response: Response): Promise<"out-of-range" | "crosses-steer"> {
  return (await refusalDetail(response)) === pastTheEndDetail ? "out-of-range" : "crosses-steer";
}

async function spillGoneOrMissing(response: Response): Promise<"missing" | "gone"> {
  return (await refusalDetail(response)) === missingSessionDetail ? "missing" : "gone";
}

function rangeQuery(range: FileRange): string {
  const query = new URLSearchParams();
  if (range.from !== undefined) query.set("from", String(range.from));
  if (range.to !== undefined) query.set("to", String(range.to));
  const text = query.toString();
  return text === "" ? "" : `?${text}`;
}

function restoreQuery(turn: number, scope: RestoreScope | undefined): string {
  const query = new URLSearchParams({ turn: String(turn) });
  if (scope !== undefined) query.set("scope", scope);
  return query.toString();
}

type LifecycleRoutes = Pick<
  KeyworkClient,
  "removeSession" | "listTrash" | "restoreSession" | "discardTrashedSession" | "purgeTrash"
>;

function lifecycleRoutes(request: Request): LifecycleRoutes {
  const trashed = (id: string, tail = ""): string => `/trash/${encodeURIComponent(id)}${tail}`;
  return {
    removeSession: async (id) => {
      const response = await request("DELETE", `/sessions/${encodeURIComponent(id)}`);
      if (response.status === 404) return "missing";
      if (response.status === 409) return "busy";
      return json<SessionSummary>(response);
    },
    listTrash: async () =>
      (await json<{ sessions: SessionSummary[] }>(await request("GET", "/trash"))).sessions,
    restoreSession: async (id) => {
      const response = await request("POST", trashed(id, "/restore"));
      return response.status === 404 ? "missing" : json<SessionSummary>(response);
    },
    discardTrashedSession: async (id) => {
      const response = await request("DELETE", trashed(id));
      if (response.status === 404) return "missing";
      await json(response);
      return "discarded";
    },
    purgeTrash: () => request("DELETE", "/trash").then(json<PurgedTrash>),
  };
}

type WorkRoutes = Pick<KeyworkClient, "work" | "shutDown">;

function workRoutes(request: Request): WorkRoutes {
  return {
    work: async () => {
      const response = await request("GET", "/work");
      return response.status === 503 ? "unreported" : json<WorkInFlight>(response);
    },
    shutDown: async () => {
      const response = await request("POST", "/shutdown");
      return response.status === 503 ? "unavailable" : json<WoundDown>(response);
    },
  };
}

const missingSessionDetail = "no session has that id";

async function answered<T>(response: Response): Promise<T | ControlRefusal | "missing"> {
  if (response.status === 404) {
    const detail = await refusalDetail(response);
    return detail === missingSessionDetail ? "missing" : { refused: "nothing", detail };
  }
  return (await controlRefusalOf(response, "busy")) ?? json<T>(response);
}

async function controlRefusalOf(
  response: Response,
  conflict: ControlRefusalKind,
): Promise<ControlRefusal | undefined> {
  const refused = controlRefusalKindOf(response.status, conflict);
  return refused === undefined ? undefined : { refused, detail: await refusalDetail(response) };
}

function controlRefusalKindOf(
  status: number,
  conflict: ControlRefusalKind,
): ControlRefusalKind | undefined {
  switch (status) {
    case 400:
      return "invalid";
    case 403:
      return "outside-scope";
    case 409:
      return conflict;
    case 501:
      return "unavailable";
    default:
      return undefined;
  }
}

async function unresolvedModel(response: Response): Promise<ControlRefusal> {
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    failure?: ResolutionFailure;
  };
  const detail = body.error ?? `the server answered ${response.status}`;
  return body.failure === undefined
    ? { refused: "invalid", detail }
    : { refused: "unresolved", detail, failure: body.failure };
}

const askRefusalKinds: ReadonlyMap<string, AskRefusal["refused"]> = new Map([
  ["write and edit are approved once at a time", "write-once"],
  ["this call has nothing a grant could remember; approve it once", "nothing-to-remember"],
]);

function denialNote(verdict: AskVerdict, note: string | undefined): { note?: string } {
  const said = verdict === "denied" ? (note?.trim() ?? "") : "";
  return said === "" ? {} : { note: said.slice(0, maxDenialNote) };
}

async function askRefusalOf(response: Response): Promise<AskRefusal> {
  const detail = await refusalDetail(response);
  const refused = askRefusalKinds.get(detail);
  if (refused === undefined) throw new ServerRefusal(400, detail);
  return { refused, detail };
}

async function questionRefusalOf(response: Response): Promise<QuestionRefusal> {
  const said = (await response.json().catch(() => undefined)) as
    | { error?: unknown; question?: unknown }
    | undefined;
  return {
    refused: "answers",
    detail: typeof said?.error === "string" ? said.error : "the server refused these answers",
    ...(typeof said?.question === "string" && { question: said.question }),
  };
}

type GrantRoutes = Pick<
  KeyworkClient,
  | "permissions"
  | "grantWorkspaceRule"
  | "grantSessionRule"
  | "revokeWorkspaceGrant"
  | "revokeSessionGrant"
>;

type GrantVerb = "grant" | "revoke";

function grantRoutes(request: Request): GrantRoutes {
  const workspaceGrants = (verb: GrantVerb): string => `/permissions/workspace/${verb}`;
  const sessionGrants = (sessionId: string, verb: GrantVerb): string =>
    `/permissions/session/${encodeURIComponent(sessionId)}/${verb}`;
  return {
    permissions: () => request("GET", "/permissions").then(json<PermissionsView>),
    grantWorkspaceRule: async (rule) =>
      grantRecorded(await request("POST", workspaceGrants("grant"), { rule })),
    grantSessionRule: async (sessionId, rule) =>
      grantRecorded(await request("POST", sessionGrants(sessionId, "grant"), { rule })),
    revokeWorkspaceGrant: async (rule) =>
      grantRevoked(await request("POST", workspaceGrants("revoke"), { rule })),
    revokeSessionGrant: async (sessionId, rule) =>
      grantRevoked(await request("POST", sessionGrants(sessionId, "revoke"), { rule })),
  };
}

async function grantRecorded(response: Response): Promise<GrantOutcome> {
  if (response.status === 409) {
    return { refused: "declined", detail: await refusalDetail(response) };
  }
  return (await ruleRefusalOf(response)) ?? json<GrantRecorded>(response);
}

async function grantRevoked(response: Response): Promise<RevokeOutcome> {
  return (await ruleRefusalOf(response)) ?? json<GrantRevoked>(response);
}

const ruleRefusalKinds: ReadonlyMap<number, GrantRefusal["refused"]> = new Map([
  [400, "invalid"],
  [404, "missing"],
]);

async function ruleRefusalOf(response: Response): Promise<GrantRefusal | undefined> {
  const refused = ruleRefusalKinds.get(response.status);
  return refused === undefined ? undefined : { refused, detail: await refusalDetail(response) };
}

function eventsPath(options: EventStreamOptions): string {
  if (options.session === undefined) return "/events";
  const query = new URLSearchParams({ session: options.session });
  return `/events?${query}`;
}

type MemoryRoutes = Pick<
  KeyworkClient,
  | "memory"
  | "memoryInbox"
  | "approveStagedItem"
  | "discardStagedItem"
  | "memoryNotes"
  | "memoryNote"
  | "memoryDailyDates"
  | "memoryDaily"
  | "memoryLedger"
  | "revertLedgerEntry"
  | "askMemory"
  | "airlock"
  | "triageAirlockCandidate"
  | "triageAirlockQuestion"
  | "deliverAirlock"
  | "finishAirlock"
>;

type TrustedNote = (MemoryNoteDetail & { trusted: true }) | { trusted: false };

function memoryRoutes(request: Request): MemoryRoutes {
  const airlock = (slug: string, tail = ""): string =>
    `/arcs/${encodeURIComponent(slug)}/airlock${tail}`;
  const layered = (path: string, layer: string | undefined): string =>
    layer === undefined ? path : `${path}?layer=${encodeURIComponent(layer)}`;
  return {
    memory: () => request("GET", "/memory").then(json<MemoryGarden>),
    memoryInbox: () => request("GET", "/memory/inbox").then(json<MemoryInbox>),
    approveStagedItem: async (id) => {
      const response = await request("POST", `/memory/inbox/${encodeURIComponent(id)}/approve`);
      const refusal = writeRefusalOf(response);
      if (refusal !== undefined) return refusal;
      const approved = await json<WriteResult | Record<string, never>>(response);
      return { kind: "approved", result: isWriteResult(approved) ? approved : null };
    },
    discardStagedItem: async (id) => {
      const response = await request("POST", `/memory/inbox/${encodeURIComponent(id)}/discard`);
      const refusal = writeRefusalOf(response);
      if (refusal !== undefined) return refusal;
      await json(response);
      return "discarded";
    },
    memoryNotes: async (layer) => {
      const response = await request("GET", layered("/memory/notes", layer));
      return response.status === 404 ? undefined : json<MemoryNotes>(response);
    },
    memoryNote: async (name) => {
      const response = await request("GET", `/memory/notes/${encodeURIComponent(name)}`);
      if (response.status === 404) return undefined;
      const reading = await json<TrustedNote>(response);
      return reading.trusted ? reading : undefined;
    },
    memoryDailyDates: () => request("GET", "/memory/daily").then(json<MemoryDailyDates>),
    memoryDaily: (date) =>
      request("GET", `/memory/daily/${encodeURIComponent(date)}`).then(json<MemoryDaily>),
    memoryLedger: () => request("GET", "/memory/ledger").then(json<MemoryLedger>),
    revertLedgerEntry: async (id) => {
      const response = await request("POST", `/memory/ledger/${encodeURIComponent(id)}/revert`);
      const refusal = writeRefusalOf(response);
      if (refusal !== undefined) return refusal;
      const reverted = await json<{ outcome: "reverted" | "needs-rebase" }>(response);
      return { kind: reverted.outcome };
    },
    askMemory: (question) => request("POST", "/memory/ask", question).then(json<MemoryAnswer>),
    airlock: async (slug) => {
      const response = await request("GET", airlock(slug));
      return response.status === 404 ? undefined : json<AirlockReading>(response);
    },
    triageAirlockCandidate: (slug, note, choice) =>
      triage(
        request("POST", airlock(slug, `/candidates/${encodeURIComponent(note)}`), { choice }),
        "ineligible",
      ),
    triageAirlockQuestion: (slug, title, choice) =>
      triage(request("POST", airlock(slug, "/questions"), { title, choice }), "no-successor"),
    deliverAirlock: async (slug) => {
      const response = await request("POST", airlock(slug, "/deliver"));
      const refusal = writeRefusalOf(response);
      if (refusal !== undefined) return refusal;
      const delivery = await json<{ delivered: number }>(response);
      return { kind: "delivered", delivered: delivery.delivered };
    },
    finishAirlock: async (slug, force = false) => {
      const response = await request("POST", airlock(slug, "/finish"), { force });
      const refusal = writeRefusalOf(response);
      if (refusal !== undefined) return refusal;
      return { kind: "finished", outcome: await json(response) };
    },
  };
}

function isWriteResult(answer: WriteResult | Record<string, never>): answer is WriteResult {
  return "ledgerId" in answer;
}

async function triage(
  pending: Promise<Response>,
  conflict: "ineligible" | "no-successor",
): Promise<AirlockTriage> {
  const response = await pending;
  const refusal = writeRefusalOf(response);
  if (refusal !== undefined) return refusal;
  if (response.status === 409) return { kind: conflict, detail: await refusalDetail(response) };
  return { kind: "digest", digest: await json(response) };
}

function writeRefusalOf(response: Response): "inert" | "missing" | undefined {
  if (response.status === 403) return "inert";
  if (response.status === 404) return "missing";
  return undefined;
}

interface OpenApiShape {
  info: { version: string; "x-keywork-contract"?: string };
  paths: Record<string, Record<string, { operationId: string }>>;
}

function documentOf(doc: OpenApiShape): ServerDocument {
  const operationIds = Object.values(doc.paths)
    .flatMap((item) => Object.values(item))
    .map((operation) => operation.operationId)
    .sort();
  return { version: doc.info.version, contract: doc.info["x-keywork-contract"], operationIds };
}

async function* resumingEvents(
  options: EventStreamOptions,
  connect: (lastId: number | undefined) => Promise<Response>,
  readFrames: FrameReader,
  delay: Delay,
): AsyncIterable<BusEnvelope> {
  const { signal } = options;
  const aborted = (): boolean => signal?.aborted === true;
  let lastId = options.since;
  let attempt = 0;
  while (!aborted()) {
    const body = await openStream(connect, lastId, aborted);
    if (body !== undefined) {
      options.onOpen?.();
      try {
        for await (const frame of readFrames(body)) {
          for (const notice of noticesOf(frame)) options.onNotice?.(notice);
          const id = frameId(frame);
          if (id !== undefined) lastId = id;
          const envelope = envelopeOf(frame);
          if (envelope === undefined) continue;
          attempt = 0;
          yield envelope;
        }
      } catch {
        if (aborted()) return;
      }
    }
    if (aborted()) return;
    await (options.pause ?? delay)(reconnectDelayMs(attempt), signal);
    attempt += 1;
  }
}

async function openStream(
  connect: (lastId: number | undefined) => Promise<Response>,
  lastId: number | undefined,
  aborted: () => boolean,
): Promise<ReadableStream<Uint8Array> | undefined> {
  let response: Response;
  try {
    response = await connect(lastId);
  } catch {
    return undefined;
  }
  if (response.status === 401) throw new ServerRefusal(401, "the server refused the token");
  if (!response.ok || response.body === null || aborted()) return undefined;
  return response.body;
}

async function json<T = unknown>(response: Response): Promise<T> {
  if (response.ok) return (await response.json()) as T;
  throw new ServerRefusal(response.status, await refusalDetail(response));
}

async function entryRefusalOf(response: Response): Promise<EntryRefusal> {
  const detail = await refusalDetail(response);
  return detail === missingSessionDetail ? "missing" : "unknown-entry";
}

async function refusalDetail(response: Response): Promise<string> {
  if (response.status === 401) return "the server refused the token";
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string") return body.error;
  } catch {}
  return `the server answered ${response.status}`;
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(finish, ms);
    timer.unref?.();
    signal?.addEventListener("abort", finish, { once: true });
    function finish(): void {
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    }
  });
}

type WorkspaceRoutes = Pick<KeyworkClient, "workspace" | "tree" | "file" | "trustWorkspace">;

function workspaceRoutes(request: Request): WorkspaceRoutes {
  return {
    workspace: () => request("GET", "/workspace").then(json<WorkspaceView>),
    tree: async (path) => {
      const response = await request(
        "GET",
        `/tree?${new URLSearchParams({ path, hidden: "true" })}`,
      );
      if (response.status === 403) return "outside-scope";
      if (response.status === 404) return "missing";
      return json(response);
    },
    file: async (path, range = {}) => {
      const query = new URLSearchParams({ path });
      if (range.from !== undefined) query.set("from", String(range.from));
      if (range.to !== undefined) query.set("to", String(range.to));
      const response = await request("GET", `/files?${query}`);
      if (response.status === 403) return "outside-scope";
      if (response.status === 404) return "missing";
      if (response.status === 413) return "too-large";
      if (response.status === 415) return "binary";
      return json(response);
    },
    trustWorkspace: async () => {
      const response = await request("POST", "/workspace/trust", {});
      if (response.status === 409)
        return { refused: "untrusted", message: await refusalDetail(response) };
      if (response.status === 400)
        return { refused: "home", message: await refusalDetail(response) };
      return json(response);
    },
  };
}

type SurfaceRoutes = Pick<
  KeyworkClient,
  | "mcpServers"
  | "restartMcpServer"
  | "setMcpServerEnabled"
  | "mcpServerTools"
  | "arcs"
  | "createArc"
  | "closeArc"
  | "abandonArc"
  | "setArcTheme"
  | "bindSessionArc"
  | "bots"
  | "createBot"
  | "bindSessionBot"
  | "workspaces"
  | "createWorkspace"
  | "useWorkspace"
  | "focusWorkspaceDir"
  | "unfocusWorkspaceDir"
  | "themes"
>;

type ConflictMeaning = SurfaceRefusal["refused"];

function surfaceRoutes(request: Request): SurfaceRoutes {
  const mcp = (name: string, tail: string): string => `/mcp/${encodeURIComponent(name)}${tail}`;
  const arc = (slug: string, tail: string): string => `/arcs/${encodeURIComponent(slug)}${tail}`;
  const session = (id: string, tail: string): string =>
    `/sessions/${encodeURIComponent(id)}${tail}`;
  const workspace = (slug: string | null, tail: string): string =>
    `/workspaces/${encodeURIComponent(slug ?? "default")}${tail}`;
  const answered = async <T>(
    response: Response,
    conflict: ConflictMeaning,
  ): Promise<T | SurfaceRefusal> =>
    (await surfaceRefusalOf(response, conflict)) ?? json<T>(response);
  return {
    mcpServers: async () =>
      (await json<{ servers: McpServerStatus[] }>(await request("GET", "/mcp"))).servers,
    restartMcpServer: async (name) =>
      answered<McpServerStatus>(await request("POST", mcp(name, "/restart")), "busy"),
    setMcpServerEnabled: async (name, on) =>
      answered<McpServerStatus>(await request("POST", mcp(name, "/enabled"), { on }), "busy"),
    mcpServerTools: async (name) => {
      const response = await request("GET", mcp(name, "/tools"));
      const refusal = await surfaceRefusalOf(response, "busy");
      return refusal ?? (await json<{ tools: string[] }>(response)).tools;
    },
    arcs: async () => answered<ArcsView>(await request("GET", "/arcs"), "archived"),
    createArc: async (slug) =>
      answered<ArcSummary>(await request("POST", "/arcs", { slug }), "exists"),
    closeArc: async (slug, direction) =>
      answered<ArcCloseOutcome>(
        await request("POST", arc(slug, "/close"), direction === undefined ? {} : { direction }),
        "archived",
      ),
    abandonArc: async (slug) => {
      const response = await request("POST", arc(slug, "/abandon"));
      const refusal = await surfaceRefusalOf(response, "archived");
      if (refusal !== undefined) return refusal;
      await json(response);
      return "abandoned";
    },
    setArcTheme: async (slug, theme) =>
      answered<ArcSummary>(await request("POST", arc(slug, "/theme"), { theme }), "invalid"),
    bindSessionArc: async (id, slug) =>
      answered<SessionBinding>(await request("POST", session(id, "/arc"), { slug }), "archived"),
    bots: async () => (await json<{ bots: BotSummary[] }>(await request("GET", "/bots"))).bots,
    createBot: async (draft) => answered<BotEntry>(await request("POST", "/bots", draft), "exists"),
    bindSessionBot: async (id, name) =>
      answered<SessionBinding>(await request("POST", session(id, "/bot"), { name }), "busy"),
    workspaces: async () =>
      (await json<{ workspaces: WorkspaceChoice[] }>(await request("GET", "/workspaces")))
        .workspaces,
    createWorkspace: async (slug) =>
      answered<{ slug: string }>(await request("POST", "/workspaces", { slug }), "exists"),
    useWorkspace: async (slug) =>
      answered<WorkspaceUse>(await request("POST", "/workspaces/use", { slug }), "missing"),
    focusWorkspaceDir: async (slug, dir) =>
      answered<FocusedDir>(await request("POST", workspace(slug, "/focus"), { dir }), "invalid"),
    unfocusWorkspaceDir: async (slug, dir) =>
      answered<FocusedDir>(await request("POST", workspace(slug, "/unfocus"), { dir }), "invalid"),
    themes: () => request("GET", "/themes").then(json<ThemesView>),
  };
}

async function surfaceRefusalOf(
  response: Response,
  conflict: ConflictMeaning,
): Promise<SurfaceRefusal | undefined> {
  const kind = refusalKindOf(response.status, conflict);
  return kind === undefined ? undefined : { refused: kind, detail: await refusalDetail(response) };
}

function refusalKindOf(
  status: number,
  conflict: ConflictMeaning,
): SurfaceRefusal["refused"] | undefined {
  switch (status) {
    case 400:
      return "invalid";
    case 403:
      return "not-ready";
    case 404:
      return "missing";
    case 409:
      return conflict;
    default:
      return undefined;
  }
}
