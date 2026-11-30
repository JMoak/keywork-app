import type {
  ChangedPath,
  CustomEntry,
  MessageEntry,
  SessionEntries,
  SessionEntry,
  Usage,
} from "@keywork-app/protocol";
import type { ChangesState } from "./changes.ts";
import {
  type SessionProjection,
  summaryKindOf,
  type TranscriptEntry,
  type UserEntry,
} from "./types.ts";

export interface TranscriptLedger {
  readonly opening: readonly PathMark[];
  readonly turns: readonly TurnLedger[];
}

export interface TurnLedger {
  readonly head: number;
  readonly end: number;
  readonly place: PathTurn | undefined;
  readonly files: readonly ChangedPath[] | undefined;
  readonly uncounted?: readonly string[] | undefined;
  readonly toolMs: number | undefined;
  readonly costUsd: number | undefined;
}

export interface PathReading {
  readonly opening: readonly PathMark[];
  readonly turns: readonly PathTurn[];
}

export interface PathTurn {
  readonly turn: number;
  readonly promptId: string;
  readonly leafId: string;
  readonly text: string;
  readonly costUsd: number | undefined;
  readonly marks: readonly PathMark[];
  readonly files?: readonly ChangedPath[] | undefined;
}

export interface PathMark {
  readonly kind: PathMarkKind;
  readonly entryId: string;
  readonly turn: number | undefined;
  readonly leaf: boolean;
}

export type PathMarkKind = "restore" | "restore-undone";

export interface RestoreReach {
  readonly turns: number;
  readonly files: number | undefined;
}

export function transcriptLedger(
  projection: SessionProjection,
  path: PathReading | undefined,
  changes: ChangesState,
): TranscriptLedger {
  const spans = settledTurns(projection);
  const places = placeTurns(
    spans.map((span) => span.prompt),
    path?.turns ?? [],
  );
  return {
    opening: path?.opening ?? [],
    turns: spans.map((span, at) =>
      turnLedger(projection.entries, span, places[at], changes, path?.turns ?? []),
    ),
  };
}

export function latestLedger(
  projection: SessionProjection,
  path: PathReading | undefined,
  changes: ChangesState,
): TurnLedger | undefined {
  const span = settledTurns(projection).at(-1);
  if (span === undefined) return undefined;
  const [place] = placeTurns([span.prompt], path?.turns ?? []);
  return turnLedger(projection.entries, span, place, changes, path?.turns ?? []);
}

export function pathReading(snapshot: SessionEntries): PathReading {
  const known = readings.get(snapshot);
  if (known !== undefined) return known;
  const reading = readPath(snapshot);
  readings.set(snapshot, reading);
  return reading;
}

export function restoreReach(path: PathReading, changes: ChangesState, turn: number): RestoreReach {
  return {
    turns: path.turns.filter((onPath) => onPath.turn >= turn).length,
    files:
      changes.availability === "ready"
        ? changes.files.filter((file) => file.turn !== undefined && file.turn >= turn).length
        : undefined,
  };
}

interface TurnSpan {
  readonly head: number;
  readonly end: number;
  readonly prompt: UserEntry;
}

function settledTurns(projection: SessionProjection): TurnSpan[] {
  const voices = projection.entries.flatMap((entry, at) =>
    entry.kind === "user" ? [{ at, prompt: entry }] : [],
  );
  const spans = voices.flatMap(({ at, prompt }, index) =>
    summaryKindOf(projection, prompt) === undefined
      ? [{ head: at, end: (voices[index + 1]?.at ?? projection.entries.length) - 1, prompt }]
      : [],
  );
  return projection.turn === undefined ? spans : spans.slice(0, -1);
}

function placeTurns(
  prompts: readonly UserEntry[],
  path: readonly PathTurn[],
): (PathTurn | undefined)[] {
  let unclaimed = path.length;
  const newestFirst = [...prompts].reverse().map((prompt) => {
    const match = path.slice(0, unclaimed).findLastIndex((turn) => samePrompt(prompt, turn));
    if (match === -1) return undefined;
    unclaimed = match;
    return path[match];
  });
  return newestFirst.reverse();
}

function samePrompt(prompt: UserEntry, turn: PathTurn): boolean {
  return prompt.entryId === undefined
    ? prompt.text === turn.text
    : prompt.entryId === turn.promptId;
}

function turnLedger(
  entries: readonly TranscriptEntry[],
  span: TurnSpan,
  place: PathTurn | undefined,
  changes: ChangesState,
  path: readonly PathTurn[],
): TurnLedger {
  const files = place === undefined ? undefined : (place.files ?? filesOfTurn(changes, place.turn));
  return {
    head: span.head,
    end: span.end,
    place,
    files,
    uncounted:
      place === undefined || place.files !== undefined
        ? []
        : sessionCountedPaths(files ?? [], path, place.turn),
    toolMs: toolTime(entries.slice(span.head, span.end + 1)),
    costUsd: place?.costUsd,
  };
}

function filesOfTurn(changes: ChangesState, turn: number): ChangedPath[] | undefined {
  if (changes.availability !== "ready") return undefined;
  return changes.files.filter((file) => file.turn === turn);
}

// A session's changes count each file from the session's start and credit it to the last turn
// that touched it. For a turn with no frozen facts of its own, those counts are its own only
// when no earlier turn changed the file too.
function sessionCountedPaths(
  files: readonly ChangedPath[],
  path: readonly PathTurn[],
  turn: number,
): string[] {
  const earlier = new Set(
    path
      .filter((each) => each.turn < turn)
      .flatMap((each) => each.files ?? [])
      .map((file) => file.path),
  );
  return files.filter((file) => earlier.has(file.path)).map((file) => file.path);
}

function toolTime(entries: readonly TranscriptEntry[]): number | undefined {
  const timed = entries.flatMap((entry) =>
    entry.kind === "tool" && entry.run.durationMs !== undefined ? [entry.run.durationMs] : [],
  );
  return timed.length === 0 ? undefined : timed.reduce((sum, ms) => sum + ms, 0);
}

const readings = new WeakMap<SessionEntries, PathReading>();

interface OpenTurn {
  readonly turn: number;
  readonly prompt: MessageEntry;
  readonly marks: PathMark[];
  readonly usages: (Usage | undefined)[];
  leafId: string;
  files: ChangedPath[] | undefined;
}

function readPath(snapshot: SessionEntries): PathReading {
  const byId = new Map(snapshot.entries.map((entry) => [entry.id, entry]));
  const opening: PathMark[] = [];
  const turns: OpenTurn[] = [];
  for (const entry of snapshot.activePath.flatMap((id) => byId.get(id) ?? [])) {
    const open = turns.at(-1);
    if (entry.type === "message") {
      if (entry.message.role === "user") turns.push(openedBy(entry, turns.length + 1));
      else if (open !== undefined) followMessage(open, entry);
      continue;
    }
    const facts = frozenFilesOf(entry);
    if (facts !== undefined && open !== undefined) open.files = facts;
    const mark = markOf(entry, byId, snapshot.leafId);
    if (mark !== undefined) (open?.marks ?? opening).push(mark);
  }
  return { opening, turns: turns.map(closedTurn) };
}

function openedBy(prompt: MessageEntry, turn: number): OpenTurn {
  return { turn, prompt, marks: [], usages: [], leafId: prompt.id, files: undefined };
}

function followMessage(open: OpenTurn, entry: MessageEntry): void {
  open.leafId = entry.id;
  if (entry.message.role === "assistant") open.usages.push(entry.usage);
}

function closedTurn(open: OpenTurn): PathTurn {
  return {
    turn: open.turn,
    promptId: open.prompt.id,
    leafId: open.leafId,
    text: promptText(open.prompt),
    costUsd: pricedTotal(open.usages),
    marks: open.marks,
    ...(open.files !== undefined && {
      files: open.files.map((file) => ({ ...file, turn: open.turn })),
    }),
  };
}

function promptText(prompt: MessageEntry): string {
  return prompt.message.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
}

function pricedTotal(usages: readonly (Usage | undefined)[]): number | undefined {
  if (usages.length === 0) return undefined;
  let total = 0;
  for (const usage of usages) {
    if (usage?.costUsd === undefined) return undefined;
    total += usage.costUsd;
  }
  return total;
}

function frozenFilesOf(entry: SessionEntry): ChangedPath[] | undefined {
  if (entry.type !== "custom" || entry.customType !== "turn_facts") return undefined;
  const files = fieldOf(entry.data, "files");
  return Array.isArray(files) ? files.filter(isChangedPath) : undefined;
}

function isChangedPath(value: unknown): value is ChangedPath {
  const file = value as Partial<ChangedPath> | null;
  return (
    typeof file?.path === "string" &&
    typeof file.added === "number" &&
    typeof file.deleted === "number"
  );
}

function markOf(
  entry: SessionEntry,
  byId: ReadonlyMap<string, SessionEntry>,
  leafId: string | null,
): PathMark | undefined {
  if (entry.type !== "custom") return undefined;
  const leaf = entry.id === leafId;
  switch (entry.customType) {
    case "restore":
      return { kind: "restore", entryId: entry.id, turn: restoredTurnOf(entry), leaf };
    case "restore-undone":
      return { kind: "restore-undone", entryId: entry.id, turn: undoneTurnOf(entry, byId), leaf };
    default:
      return undefined;
  }
}

function undoneTurnOf(
  entry: CustomEntry,
  byId: ReadonlyMap<string, SessionEntry>,
): number | undefined {
  const restoreId = fieldOf(entry.data, "restore");
  return typeof restoreId === "string" ? restoredTurnOf(byId.get(restoreId)) : undefined;
}

function restoredTurnOf(entry: SessionEntry | undefined): number | undefined {
  const turn = entry?.type === "custom" ? fieldOf(entry.data, "turn") : undefined;
  return typeof turn === "number" ? turn : undefined;
}

function fieldOf(data: unknown, key: string): unknown {
  return typeof data === "object" && data !== null
    ? (data as Record<string, unknown>)[key]
    : undefined;
}
