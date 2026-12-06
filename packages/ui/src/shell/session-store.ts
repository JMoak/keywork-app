import {
  type ChangesState,
  type ChildLineage,
  changesSnapshot,
  changesState,
  childrenFinishedIn,
  childrenOf,
  closesTurn,
  emptyChangesState,
  emptyLineage,
  emptyProjection,
  emptyTreeState,
  joinSnapshot,
  type KeyworkClient,
  type LineageState,
  lineageOf,
  lineageOfProjection,
  lineageState,
  opensTurn,
  projectAll,
  replayBase,
  type ServerFeed,
  type SessionControls,
  type SessionProjection,
  sessionControls,
  type TreeState,
  treeSnapshot,
  treeState,
} from "@keywork-app/client";
import type {
  AnswerOutcome,
  AskScope,
  AskVerdict,
  BusEnvelope,
  ChangedFileReading,
  ChangesReading,
  DenyReason,
  DiscardTrashedOutcome,
  ForkOutcome,
  LabelOutcome,
  LeafOutcome,
  PendingAsk,
  PromptOutcome,
  PurgedTrash,
  QueueCancelReading,
  QueueMoveReading,
  RemoveOutcome,
  RestoreOutcome,
  SendBehavior,
  SessionDetail,
  SessionRow,
  SessionState as SessionStanding,
  SessionSummary,
  SetAsideReading,
} from "@keywork-app/protocol";
import { createStore, produce, reconcile } from "solid-js/store";
import { type ControlsStore, createControlsStore } from "./controls-store.ts";
import { createMemoryStore, type MemoryStore } from "./memory-store.ts";
import { createQuietSessions, type QuietSessions } from "./quiet.ts";
import { createSurfacesStore, onReconnected, type SurfacesStore } from "./surfaces-store.ts";

export interface SessionStore {
  readonly state: SessionState;
  projection(id: string | undefined): SessionProjection;
  summary(id: string | undefined): SessionRow | undefined;
  childOf(id: string | undefined): ChildLineage | undefined;
  children(parentId: string): readonly ChildLineage[];
  controlsOf(id: string | undefined): SessionControls;
  refresh(): Promise<void>;
  open(id: string): Promise<void>;
  gone(id: string): boolean;
  trashed(id: string): boolean;
  openTrash(): Promise<void>;
  remove(id: string): Promise<RemoveOutcome>;
  restore(id: string): Promise<RestoreOutcome>;
  discard(id: string): Promise<DiscardTrashedOutcome>;
  purge(): Promise<PurgedTrash>;
  reload(id: string): Promise<void>;
  create(): Promise<string>;
  prompt(id: string, text: string, behavior: SendBehavior): Promise<PromptOutcome>;
  sendNow(id: string, text: string): Promise<SetAsideReading>;
  moveQueued(id: string, itemId: string, to: number): Promise<QueueMoveReading>;
  cancelQueued(id: string, itemId: string): Promise<QueueCancelReading>;
  abort(id: string): Promise<void>;
  answerAsk(
    callId: string,
    verdict: AskVerdict,
    scope?: AskScope,
    reason?: DenyReason,
    note?: string,
  ): Promise<AnswerOutcome>;
  tree(id: string | undefined): TreeState;
  openTree(id: string, options?: RefetchOptions): Promise<void>;
  fork(id: string, entryId: string): Promise<ForkOutcome>;
  label(id: string, entryId: string, label: string | null): Promise<LabelOutcome>;
  moveLeaf(id: string, entryId: string | null): Promise<LeafOutcome>;
  changes(id: string | undefined): ChangesState;
  openChanges(id: string, options?: RefetchOptions): Promise<void>;
  changedFile(id: string, path: string, delivery?: string): Promise<ChangedFileReading>;
  deliveryChanges(id: string, delivery: string): Promise<ChangesReading>;
  readonly memory: MemoryStore;
  readonly surfaces: SurfacesStore;
  readonly controls: ControlsStore;
  readonly quiet: QuietSessions;
  dispose(): void;
}

export interface RefetchOptions {
  force?: boolean | undefined;
}

export interface SessionState {
  readonly summaries: readonly SessionRow[];
  readonly trash: readonly SessionSummary[];
  readonly projections: Readonly<Record<string, SessionProjection>>;
  readonly loading: Readonly<Record<string, boolean>>;
  readonly trees: Readonly<Record<string, TreeState>>;
  readonly changes: Readonly<Record<string, ChangesState>>;
  readonly lineage: LineageState;
  readonly gap: { from: number; to: number } | undefined;
  readonly lost: string | undefined;
}

interface MutableSessionState {
  summaries: SessionRow[];
  trash: SessionSummary[];
  trashed: Record<string, boolean>;
  projections: Record<string, SessionProjection>;
  loading: Record<string, boolean>;
  missing: Record<string, boolean>;
  trees: Record<string, TreeState>;
  changes: Record<string, ChangesState>;
  lineage: LineageState;
  unlisted: Record<string, SessionRow>;
  gap: { from: number; to: number } | undefined;
  lost: string | undefined;
}

export function createSessionStore(client: KeyworkClient, feed: ServerFeed): SessionStore {
  const [state, setState] = createStore<MutableSessionState>({
    summaries: [],
    trash: [],
    trashed: {},
    projections: {},
    loading: {},
    missing: {},
    trees: {},
    changes: {},
    lineage: emptyLineage,
    unlisted: {},
    gap: undefined,
    lost: undefined,
  });
  const arrivedWhileLoading = new Map<string, BusEnvelope[]>();
  const turnsHeard = new Map<string, BusEnvelope[]>();
  const reloadAfterLoading = new Set<string>();
  const askOwners = new Map<string, string>();
  const treeFetches = new Map<string, Promise<void>>();
  const changeFetches = new Map<string, Promise<void>>();
  const memory = createMemoryStore(client, feed);
  const surfaces = createSurfacesStore(client, feed, { sessionsChanged: () => void refresh() });
  const controls = createControlsStore(client, feed, {
    reload: (id) => reload(id),
    knownModels: () => [
      ...Object.values(state.projections).map((projection) => projection.standing?.model),
      ...state.summaries.map((summary) => summary.model),
    ],
  });
  const quiet = createQuietSessions({
    client,
    feed,
    standing: (id) => state.projections[id]?.standing,
  });

  const apply = (batches: Map<string, BusEnvelope[]>): void => {
    setState(
      produce((draft) => {
        for (const [sessionId, batch] of batches) {
          const current = draft.projections[sessionId];
          if (current !== undefined) draft.projections[sessionId] = projectAll(current, batch);
        }
      }),
    );
  };

  const follow = (envelopes: readonly BusEnvelope[]): void => {
    setState(
      produce((draft) => {
        for (const envelope of envelopes) {
          const tree = draft.trees[envelope.sessionId];
          if (tree !== undefined) draft.trees[envelope.sessionId] = treeState(tree, envelope);
          const changes = draft.changes[envelope.sessionId];
          if (changes !== undefined) {
            draft.changes[envelope.sessionId] = changesState(changes, envelope);
          }
        }
      }),
    );
    for (const sessionId of new Set(envelopes.map((envelope) => envelope.sessionId))) {
      if (state.trees[sessionId]?.stale === true) void openTree(sessionId);
      if (state.changes[sessionId]?.stale === true) void openChanges(sessionId);
    }
  };

  const hearTurns = (envelopes: readonly BusEnvelope[]): void => {
    for (const envelope of envelopes) {
      const id = envelope.sessionId;
      const kept = turnsHeard.get(id);
      const loading = arrivedWhileLoading.has(id);
      if (opensTurn(envelope) && (!loading || kept === undefined)) turnsHeard.set(id, [envelope]);
      else kept?.push(envelope);
      if (closesTurn(envelope) && !loading) turnsHeard.delete(id);
    }
  };

  const keepOnlyTheOpenTurn = (id: string): void => {
    const kept = turnsHeard.get(id) ?? [];
    const start = kept.findLastIndex(opensTurn);
    const latest = start === -1 ? [] : kept.slice(start);
    if (latest.length === 0 || latest.some(closesTurn)) turnsHeard.delete(id);
    else turnsHeard.set(id, latest);
  };

  const absorb = (envelopes: readonly BusEnvelope[]): void => {
    hearTurns(envelopes);
    learnAskOwners(askOwners, envelopes);
    const rewritten = sessionsRewrittenBy(envelopes, (id) => state.projections[id]?.standing);
    const batches = bySession(envelopes);
    for (const [sessionId, batch] of batches) {
      const waiting = arrivedWhileLoading.get(sessionId);
      if (waiting !== undefined) {
        waiting.push(...batch);
        batches.delete(sessionId);
      }
    }
    apply(batches);
    follow(envelopes);
    followLineage(envelopes);
    const moves = trashMovesIn(envelopes);
    markTrashed(moves);
    if (moves.length > 0) void openTrash();
    if (envelopes.some(changesRows)) void refresh();
    for (const id of rewritten) void reload(id);
  };

  const followLineage = (envelopes: readonly BusEnvelope[]): void => {
    const told = envelopes.filter(isChildEvent);
    if (told.length > 0) setState("lineage", (lineage) => told.reduce(lineageState, lineage));
    for (const child of childrenFinishedIn(envelopes)) {
      if (state.projections[child] !== undefined) void reload(child);
    }
  };

  const load = async (id: string): Promise<void> => {
    arrivedWhileLoading.set(id, []);
    setState("loading", id, true);
    const [detail, pending] = await Promise.all([
      client.session(id),
      client.asks(),
      openTree(id, { force: true }).catch(() => undefined),
    ]);
    const arrived = arrivedWhileLoading.get(id) ?? [];
    const joined =
      detail === undefined
        ? arrived
        : joinSnapshot({
            detail,
            journal: state.trees[id]?.snapshot,
            pending: pending.map((ask) => rehomed(ask, askOwners)),
            heard: turnsHeard.get(id) ?? [],
            arrived,
          });
    arrivedWhileLoading.delete(id);
    keepOnlyTheOpenTurn(id);
    setState(
      produce((draft) => {
        const standing = draft.projections[id]?.standing;
        const loaded = projectAll(replayBase(detail), joined);
        draft.projections[id] = loaded.standing === undefined ? { ...loaded, standing } : loaded;
        draft.lineage = lineageOfProjection(draft.lineage, id, loaded);
        draft.loading[id] = false;
        draft.missing[id] = detail === undefined;
        if (detail !== undefined && !listed(draft.summaries, id)) {
          draft.unlisted[id] = summaryOf(detail);
        }
      }),
    );
    if (reloadAfterLoading.delete(id)) await load(id);
  };

  const reload = (id: string): Promise<void> => {
    if (!arrivedWhileLoading.has(id)) return load(id);
    reloadAfterLoading.add(id);
    return Promise.resolve();
  };

  const refresh = coalesced(async (): Promise<void> => {
    const rows = await client.sessions();
    setState("summaries", reconcile([...rows], { key: "id" }));
  });

  const openTrash = async (): Promise<void> => {
    const trash = await client.listTrash();
    setState("trash", reconcile([...trash], { key: "id" }));
  };

  const markTrashed = (moves: readonly TrashMove[]): void => {
    setState(
      produce((draft) => {
        for (const move of moves) draft.trashed[move.sessionId] = move.trashed;
      }),
    );
  };

  const settleTrash = async <Outcome>(
    pending: Promise<Outcome>,
    moved: (outcome: Outcome) => TrashMove | undefined,
  ): Promise<Outcome> => {
    const outcome = await pending;
    const move = moved(outcome);
    markTrashed(move === undefined ? [] : [move]);
    await Promise.all([refresh(), openTrash()]);
    return outcome;
  };

  const openTree = (id: string, options: RefetchOptions = {}): Promise<void> => {
    const current = state.trees[id];
    if (current === undefined) setState("trees", id, { ...emptyTreeState });
    if (current !== undefined && !current.stale && options.force !== true) return Promise.resolve();
    return dedupe(treeFetches, id, async () => {
      const entries = await client.entries(id);
      if (entries === undefined) return;
      setState("trees", id, (tree) => treeSnapshot(tree ?? emptyTreeState, entries));
    });
  };

  const openChanges = (id: string, options: RefetchOptions = {}): Promise<void> => {
    const current = state.changes[id];
    if (current === undefined) setState("changes", id, { ...emptyChangesState });
    if (current !== undefined && !current.stale && options.force !== true) return Promise.resolve();
    return dedupe(changeFetches, id, async () => {
      const reading = await client.changes(id);
      setState("changes", id, (changes) => changesSnapshot(changes ?? emptyChangesState, reading));
    });
  };

  const summary = (id: string | undefined): SessionRow | undefined =>
    state.summaries.find((item) => item.id === id) ??
    (id === undefined ? undefined : state.unlisted[id]);

  const resync = (): void => {
    void refresh();
    for (const id of Object.keys(state.projections)) void reload(id);
    for (const id of Object.keys(state.trees)) void openTree(id, { force: true });
    for (const id of Object.keys(state.changes)) void openChanges(id, { force: true });
  };

  const stops = [
    feed.subscribe(absorb),
    onReconnected(feed, resync),
    feed.onNotice((notice) => {
      if (notice.kind !== "gap") return;
      turnsHeard.clear();
      setState("gap", { from: notice.from, to: notice.to });
    }),
    feed.whenLost((reason) => setState("lost", reason.message)),
  ];

  return {
    state,
    projection: (id) =>
      id === undefined ? emptyProjection : (state.projections[id] ?? emptyProjection),
    summary,
    childOf: (id) => (id === undefined ? undefined : lineageOf(state.lineage, id)),
    children: (parentId) => childrenOf(state.lineage, parentId),
    controlsOf: (id) =>
      sessionControls(summary(id), id === undefined ? undefined : state.projections[id]),
    refresh,
    open: async (id) => {
      if (state.projections[id] !== undefined || arrivedWhileLoading.has(id)) return;
      await load(id);
    },
    gone: (id) =>
      state.missing[id] === true && !state.summaries.some((summary) => summary.id === id),
    trashed: (id) => state.trashed[id] === true,
    openTrash,
    remove: (id) =>
      settleTrash(client.removeSession(id), (outcome) =>
        typeof outcome === "string" ? undefined : { sessionId: id, trashed: true },
      ),
    restore: (id) =>
      settleTrash(client.restoreSession(id), (outcome) =>
        outcome === "missing" ? undefined : { sessionId: id, trashed: false },
      ),
    discard: (id) => settleTrash(client.discardTrashedSession(id), () => undefined),
    purge: () => settleTrash(client.purgeTrash(), () => undefined),
    reload,
    create: async () => {
      const summary = await client.createSession();
      await refresh();
      return summary.id;
    },
    prompt: async (id, text, behavior) => {
      controls.forgetSeed(id);
      const outcome = await client.prompt(id, text, behavior);
      if (outcome === "missing") setState("missing", id, true);
      return outcome;
    },
    sendNow: async (id, text) => {
      controls.forgetSeed(id);
      const setAside = await client.sendNow(id, text);
      if (setAside === "missing") setState("missing", id, true);
      return setAside;
    },
    moveQueued: (id, itemId, to) => client.moveQueued(id, itemId, to),
    cancelQueued: (id, itemId) => client.cancelQueued(id, itemId),
    abort: async (id) => {
      await client.abort(id);
    },
    answerAsk: (callId, verdict, scope, reason, note) =>
      client.answerAsk(callId, verdict, scope, reason, note),
    tree: (id) => (id === undefined ? emptyTreeState : (state.trees[id] ?? emptyTreeState)),
    openTree,
    fork: async (id, entryId) => {
      const forked = await client.fork(id, entryId);
      if (typeof forked !== "string") await refresh();
      return forked;
    },
    label: (id, entryId, label) => client.labelEntry(id, entryId, label),
    moveLeaf: (id, entryId) => client.moveLeaf(id, entryId),
    changes: (id) =>
      id === undefined ? emptyChangesState : (state.changes[id] ?? emptyChangesState),
    openChanges,
    changedFile: (id, path, delivery) => client.changedFile(id, path, delivery),
    deliveryChanges: (id, delivery) => client.changes(id, delivery),
    memory,
    surfaces,
    controls,
    quiet,
    dispose: () => {
      memory.dispose();
      surfaces.dispose();
      controls.dispose();
      quiet.dispose();
      for (const stop of stops) stop();
    },
  };
}

function learnAskOwners(owners: Map<string, string>, envelopes: readonly BusEnvelope[]): void {
  for (const envelope of envelopes) {
    if (envelope.type === "gate.ask") owners.set(envelope.payload.ask.callId, envelope.sessionId);
  }
}

function rehomed(ask: PendingAsk, owners: ReadonlyMap<string, string>): PendingAsk {
  const owner = owners.get(ask.callId);
  return owner === undefined || owner === ask.sessionId ? ask : { ...ask, sessionId: owner };
}

function isChildEvent(envelope: BusEnvelope): boolean {
  return envelope.type === "child.started" || envelope.type === "child.finished";
}

function listed(summaries: readonly SessionRow[], id: string): boolean {
  return summaries.some((summary) => summary.id === id);
}

function summaryOf(detail: SessionDetail): SessionSummary {
  const { messages: _, ...summary } = detail;
  return summary;
}

function bySession(envelopes: readonly BusEnvelope[]): Map<string, BusEnvelope[]> {
  const grouped = new Map<string, BusEnvelope[]>();
  for (const envelope of envelopes) {
    const batch = grouped.get(envelope.sessionId);
    if (batch === undefined) grouped.set(envelope.sessionId, [envelope]);
    else batch.push(envelope);
  }
  return grouped;
}

const rowChangingEvents: ReadonlySet<BusEnvelope["type"]> = new Set([
  "turn.started",
  "turn.completed",
  "turn.interrupted",
  "engine.error",
  "gate.ask",
  "changes.updated",
  "session.state",
  "session.removed",
  "session.restored",
]);

function changesRows(envelope: BusEnvelope): boolean {
  if (envelope.type === "gate.permission") return envelope.payload.decision.asked === true;
  return rowChangingEvents.has(envelope.type);
}

interface TrashMove {
  sessionId: string;
  trashed: boolean;
}

function trashMovesIn(envelopes: readonly BusEnvelope[]): TrashMove[] {
  return envelopes.flatMap((envelope): TrashMove[] => {
    switch (envelope.type) {
      case "session.removed":
        return [{ sessionId: envelope.payload.sessionId, trashed: true }];
      case "session.restored":
        return [{ sessionId: envelope.payload.sessionId, trashed: false }];
      default:
        return [];
    }
  });
}

export function sessionsRewrittenBy(
  envelopes: readonly BusEnvelope[],
  standingOf: (id: string) => SessionStanding | undefined,
): Set<string> {
  const rewritten = new Set<string>();
  const latest = new Map<string, SessionStanding | undefined>();
  for (const envelope of envelopes) {
    if (envelope.type !== "session.state") continue;
    const id = envelope.sessionId;
    const previous = latest.has(id) ? latest.get(id) : standingOf(id);
    if (previous !== undefined && previous.redoable !== envelope.payload.redoable) {
      rewritten.add(id);
    }
    latest.set(id, envelope.payload);
  }
  return rewritten;
}

function coalesced(fetch: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | undefined;
  let following: Promise<void> | undefined;
  const call = (): Promise<void> => {
    if (running === undefined) {
      running = fetch().finally(() => {
        running = undefined;
      });
      return running;
    }
    following ??= running
      .catch(() => undefined)
      .then(() => {
        following = undefined;
        return call();
      });
    return following;
  };
  return call;
}

function dedupe(
  inFlight: Map<string, Promise<void>>,
  id: string,
  fetch: () => Promise<void>,
): Promise<void> {
  const running = inFlight.get(id);
  if (running !== undefined) return running;
  const started = fetch().finally(() => inFlight.delete(id));
  inFlight.set(id, started);
  return started;
}
