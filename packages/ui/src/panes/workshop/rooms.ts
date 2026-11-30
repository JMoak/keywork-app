import type { SessionRow } from "@keywork-app/protocol";
import { timeWord } from "../stead/copy.ts";
import {
  allowedWords,
  askingWords,
  blankScreenLine,
  brokersLine,
  connectionLine,
  costWord,
  dayWord,
  displayDarkLine,
  displayEndedLine,
  displayOpeningLine,
  displayReadyLine,
  displayRefusedLine,
  egressLine,
  egressLines,
  elsewhereLine,
  emptyFolderLine,
  everydayFoldWord,
  everydayHostLine,
  everydayKey,
  everydayShowWord,
  fileEntryWord,
  filesLines,
  forgetWord,
  headLine,
  limitationLines,
  measuredAt,
  measuredJustNow,
  measuredMinutesAgo,
  measuredWord,
  noDisplayLine,
  nothingRefused,
  notMeasuredYet,
  notReported,
  raisedWord,
  reachHeading,
  refusalEntryLine,
  refusedWords,
  restingMemoryWord,
  roomNames,
  sharedMemory,
  takeBackSendingWord,
  takeBackWord,
  terminalNote,
  threadCountWord,
  threadStateWords,
  threadsLead,
  tooLargeToShow,
  typedLogLine,
  typedLogShown,
  typedRunLines,
  typedTerminalLead,
  unreportedLine,
  watchingLine,
  workshopTitle,
} from "./copy.ts";
import type {
  CreatureHome,
  DisplayFrame,
  FileEntry,
  TerminalRun,
  WorkshopDetailRecord,
  WorkshopHealth,
  WorkshopRecord,
} from "./port.ts";

export interface WorkshopKeys {
  readonly start: string;
  readonly stop: string;
  readonly display: string;
  readonly files: string;
  readonly terminal: string;
  readonly move: string;
  readonly next: string;
  readonly previous: string;
}

export type Watching =
  | { readonly phase: "closed" }
  | { readonly phase: "opening" }
  | { readonly phase: "watching"; readonly frame: DisplayFrame | undefined }
  | { readonly phase: "ended"; readonly detail: string | undefined }
  | { readonly phase: "refused"; readonly error: string };

export const closedWindow: Watching = { phase: "closed" };

export type Browsing =
  | { readonly phase: "reading"; readonly path: string }
  | { readonly phase: "folder"; readonly path: string; readonly entries: readonly FileEntry[] }
  | {
      readonly phase: "file";
      readonly path: string;
      readonly sizeBytes: number;
      readonly content: string | null;
    }
  | { readonly phase: "refused"; readonly path: string; readonly error: string };

export interface TypedRun {
  readonly command: string;
  readonly run: TerminalRun;
}

export interface WorkshopFacts {
  readonly workshop: WorkshopRecord;
  readonly health: WorkshopHealth | undefined;
  readonly detail?: WorkshopDetailRecord | undefined;
  readonly typed?: TypedRun | undefined;
  readonly watching: Watching;
  readonly threads: readonly SessionRow[];
  readonly notSealed?: string | undefined;
  readonly browsing?: Browsing | undefined;
  readonly everydayShown?: boolean | undefined;
  readonly keys: WorkshopKeys;
  readonly now: number;
  readonly offsetMinutes: number;
}

export type ThreadState = (typeof threadStateWords)[keyof typeof threadStateWords];

export interface ThreadRow {
  readonly id: string;
  readonly state: ThreadState;
  readonly title: string;
  readonly time: string;
}

// A room line that is also a way to act, pressed as well as keyed.
export interface RoomPress {
  readonly line: string;
  readonly action: "workshop.display" | "workshop.files" | "workshop.terminal";
}

export type Room =
  | {
      readonly kind: "lines";
      readonly name: string;
      readonly lines: readonly string[];
      readonly press?: RoomPress | undefined;
    }
  | {
      readonly kind: "threads";
      readonly name: string;
      readonly lead: string;
      readonly press?: RoomPress | undefined;
      readonly rows: readonly ThreadRow[];
      readonly note: string | undefined;
      readonly log: readonly string[];
      readonly output: readonly string[];
    }
  | {
      readonly kind: "table";
      readonly name: string;
      readonly rows: readonly TableRow[];
    }
  | {
      readonly kind: "files";
      readonly name: string;
      readonly lines: readonly string[];
      readonly browsing: Browsing | undefined;
      readonly press?: RoomPress | undefined;
    }
  | {
      readonly kind: "network";
      readonly name: string;
      readonly lines: readonly string[];
      readonly fold: { readonly key: string; readonly label: string } | undefined;
      readonly everyday: readonly string[];
      readonly heading: string | undefined;
      readonly rows: readonly ReachRow[];
    };

// One host the keeper answered about, or is being asked about, with what he may do to it.
export interface ReachRow {
  readonly words: string;
  readonly acts: readonly ReachAct[];
}

export interface ReachAct {
  readonly label: string;
  readonly key: string;
  readonly host: string;
  readonly only?: "send" | undefined;
}

export interface TableRow {
  readonly label: string;
  readonly value: string;
  readonly quiet?: true;
}

export const threadRowsShown = 6;

export function headOf(facts: WorkshopFacts): string {
  return headLine({
    substrate: facts.workshop.substrate,
    state: facts.workshop.state,
    health: facts.health,
    raised: raisedWord(facts.workshop.createdAt, facts.offsetMinutes),
  });
}

export function limitsOf(facts: WorkshopFacts): string[] {
  const bare = facts.workshop.substrate === "host";
  return limitationLines(facts.workshop.limitations, bare ? facts.notSealed : undefined);
}

export function roomsOf(facts: WorkshopFacts): Room[] {
  return [
    displayRoom(facts),
    terminalRoom(facts),
    filesRoom(facts),
    egressRoom(facts),
    ...(facts.detail === undefined ? [] : [refusalsRoom(facts, facts.detail)]),
    brokersRoom(facts),
    ledgerRoom(facts),
  ];
}

export function displayRoom(facts: WorkshopFacts): Room {
  const { watching } = facts;
  const blank = watching.phase === "watching" && isBlankFrame(watching.frame);
  const line = displayLine(facts);
  const opens =
    watching.phase === "watching" ||
    (watching.phase === "closed" && facts.workshop.display && facts.workshop.state === "running");
  return {
    kind: "lines",
    name: roomNames.display,
    lines: [line, ...(blank ? [blankScreenLine] : [])],
    press: opens ? { line, action: "workshop.display" } : undefined,
  };
}

export const blankFrameBytes = 512;

export function isBlankFrame(frame: DisplayFrame | undefined): boolean {
  return frame !== undefined && (frame.png.length * 3) / 4 < blankFrameBytes;
}

export function displayLine(facts: WorkshopFacts): string {
  const { workshop, watching, keys } = facts;
  switch (watching.phase) {
    case "opening":
      return displayOpeningLine;
    case "watching":
      return watchingLine(frameTime(watching.frame, facts), keys.display);
    case "ended":
      return displayEndedLine(watching.detail);
    case "refused":
      return displayRefusedLine(watching.error);
    case "closed":
      if (!workshop.display) return noDisplayLine(workshop.substrate);
      return workshop.state === "running"
        ? displayReadyLine(keys.display)
        : displayDarkLine(keys.start);
  }
}

export function terminalRoom(facts: WorkshopFacts): Room {
  const rows = threadRows(facts.threads, facts.now, facts.offsetMinutes);
  const { creature } = facts.workshop;
  const terminal = facts.detail?.terminal;
  const lead =
    terminal?.allowed === true
      ? typedTerminalLead(creature, facts.threads.length, facts.keys.terminal)
      : threadsLead(creature, facts.threads.length, facts.keys.terminal);
  return {
    kind: "threads",
    name: roomNames.terminal,
    lead,
    press: lead.includes(` ${facts.keys.terminal} `)
      ? { line: lead, action: "workshop.terminal" }
      : undefined,
    rows,
    note: terminal === undefined ? undefined : terminalNote(facts.workshop.substrate, terminal),
    log: (terminal?.log ?? [])
      .slice(-typedLogShown)
      .reverse()
      .map((entry) => typedLogLine(timeWord(entry.at, facts.now, facts.offsetMinutes), entry)),
    output: facts.typed === undefined ? [] : typedRunLines(facts.typed.command, facts.typed.run),
  };
}

export function refusalsRoom(facts: WorkshopFacts, detail: WorkshopDetailRecord): Room {
  const newest = [...detail.refusals.entries].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5);
  const time = (at: string): string => timeWord(at, facts.now, facts.offsetMinutes);
  const { substrate } = facts.workshop;
  const lines = [
    ...newest.map((entry) => refusalEntryLine(time(entry.at), substrate, entry)),
    ...[...(detail.refusals.connections ?? [])]
      .sort((a, b) => Date.parse(b.lastAt) - Date.parse(a.lastAt))
      .slice(0, connectionsShown)
      .map((connection) => connectionLine(time(connection.lastAt), connection)),
  ];
  const unreported = unreportedLine(substrate, detail.refusals.unreported);
  return {
    kind: "lines",
    name: roomNames.refusals,
    lines: [
      ...(lines.length === 0 ? [nothingRefused] : lines),
      ...(unreported === undefined ? [] : [unreported]),
    ],
  };
}

export function filesRoom(facts: WorkshopFacts): Room {
  const { workshop, keys } = facts;
  const lines = filesLines({
    substrate: workshop.substrate,
    workdir: workshop.workdir,
    filesChord: keys.files,
    reach: facts.detail?.workspace,
    browsing: facts.browsing !== undefined,
  });
  const opens = lines.find((line) => line.startsWith(`${keys.files} `));
  return {
    kind: "files",
    name: roomNames.files,
    lines,
    browsing: facts.browsing,
    press: opens === undefined ? undefined : { line: opens, action: "workshop.files" },
  };
}

export function egressRoom(facts: WorkshopFacts): Room {
  const { detail } = facts;
  if (detail === undefined) {
    return { kind: "lines", name: roomNames.egress, lines: [egressLine(facts.workshop.substrate)] };
  }
  const egress = detail.egress;
  const everyday = egress.everyday ?? [];
  const shown = facts.everydayShown === true;
  const day = (at: string): string => dayWord(at, facts.offsetMinutes);
  let numbered = 0;
  const next = (): string => {
    numbered += 1;
    return String(numbered);
  };
  const rows: ReachRow[] = [
    ...(egress.allowed ?? []).map((row) => {
      const key = next();
      return {
        words: allowedWords(row, day(row.at)),
        acts: [
          { label: takeBackWord, key, host: row.host },
          ...(row.sends
            ? [
                {
                  label: takeBackSendingWord,
                  key: `shift+${key}`,
                  host: row.host,
                  only: "send" as const,
                },
              ]
            : []),
        ],
      };
    }),
    ...(egress.refused ?? []).map((row) => ({
      words: refusedWords(row, day(row.at)),
      acts: [{ label: forgetWord, key: next(), host: row.host }],
    })),
    ...(egress.asking ?? []).map((row) => ({ words: askingWords(row), acts: [] })),
  ];
  return {
    kind: "network",
    name: roomNames.egress,
    lines: egressLines(detail),
    fold:
      everyday.length === 0
        ? undefined
        : { key: everydayKey, label: shown ? everydayFoldWord : everydayShowWord },
    everyday: shown ? everyday.map(everydayHostLine) : [],
    heading: rows.length === 0 ? undefined : reachHeading(facts.workshop.creature),
    rows,
  };
}

// The rows that answer a key: the digit for each decided host, shift and the digit for sending.
export function reachActOf(room: Room, key: string): ReachAct | undefined {
  if (room.kind !== "network") return undefined;
  return room.rows.flatMap((row) => row.acts).find((act) => act.key === key);
}

export function brokersRoom(facts: WorkshopFacts): Room {
  const { substrate, brokers } = facts.workshop;
  return { kind: "lines", name: roomNames.brokers, lines: [brokersLine(substrate, brokers)] };
}

export function ledgerRoom(facts: WorkshopFacts): Room {
  const resting = (facts.detail?.health ?? facts.health) === "resting";
  const at = facts.workshop.substrate === "host" ? undefined : facts.detail?.resources.measured.at;
  const never = at === null;
  const quietly = (label: string, value: string): TableRow => ({ label, value, quiet: true });
  return {
    kind: "table",
    name: roomNames.ledger,
    rows: [
      never ? quietly("disk", notMeasuredYet) : { label: "disk", value: diskWord(facts.detail) },
      never
        ? quietly("memory", notMeasuredYet)
        : resting
          ? quietly("memory", restingMemoryWord)
          : { label: "memory", value: memoryWord(facts.detail) },
      ...(typeof at === "string" ? [quietly("measured", measuredAgo(at, facts))] : []),
      { label: "threads", value: threadCountWord(facts.threads.length) },
      { label: "cost", value: costWord(costOf(facts.threads)) },
    ],
  };
}

function measuredAgo(at: string, facts: Pick<WorkshopFacts, "now" | "offsetMinutes">): string {
  const ms = facts.now - Date.parse(at);
  if (!(ms >= 0) || ms < 60_000) return measuredJustNow;
  if (ms < 60 * 60_000) return measuredMinutesAgo(Math.floor(ms / 60_000));
  return measuredAt(timeWord(at, facts.now, facts.offsetMinutes));
}

export const connectionsShown = 5;

function diskWord(detail: WorkshopDetailRecord | undefined): string {
  if (detail === undefined) return notReported;
  const { disk, unmeasured } = detail.resources.measured;
  return measuredWord(disk.usedBytes, disk.sizeBytes, unmeasured);
}

function memoryWord(detail: WorkshopDetailRecord | undefined): string {
  if (detail === undefined) return notReported;
  const { memory, unmeasured } = detail.resources.measured;
  if (detail.substrate === "host" && memory.usedBytes === null) return sharedMemory;
  return measuredWord(memory.usedBytes, memory.totalBytes, unmeasured);
}

export function threadsOf(rows: readonly SessionRow[], creature: string): SessionRow[] {
  return rows.filter((row) => row.bot === creature);
}

export function newestThread(rows: readonly SessionRow[]): SessionRow | undefined {
  return [...rows].sort(byLiveliness)[0];
}

export function threadRows(
  rows: readonly SessionRow[],
  now: number,
  offsetMinutes: number,
): ThreadRow[] {
  return [...rows]
    .sort(byLiveliness)
    .slice(0, threadRowsShown)
    .map((row) => ({
      id: row.id,
      state: threadStateOf(row),
      title: row.title,
      time: timeWord(row.lastActivityAt, now, offsetMinutes),
    }));
}

export function threadStateOf(row: SessionRow): ThreadState {
  if ((row.waiting?.asks ?? 0) > 0) return threadStateWords.needsYou;
  if (row.working === true) return threadStateWords.working;
  if (row.live === true) return threadStateWords.live;
  return threadStateWords.idle;
}

export function costOf(rows: readonly SessionRow[]): number | undefined {
  const priced = rows.flatMap((row) => (row.costNanos === undefined ? [] : [row.costNanos]));
  if (priced.length === 0) return undefined;
  return priced.reduce((sum, nanos) => sum + nanos, 0);
}

export interface NodeYard {
  readonly ours: readonly WorkshopRecord[];
  readonly elsewhere: readonly WorkshopRecord[];
}

export function yardOf(
  records: readonly WorkshopRecord[],
  homes: readonly CreatureHome[] | undefined,
): NodeYard {
  if (homes === undefined) return { ours: records, elsewhere: [] };
  const ourIds = new Set(homes.map((home) => home.workshop));
  return {
    ours: records.filter((record) => ourIds.has(record.id)),
    elsewhere: records.filter((record) => !ourIds.has(record.id)),
  };
}

export function shownWorkshop(
  yard: NodeYard,
  creature: string | undefined,
  floating: string | undefined,
): WorkshopRecord | undefined {
  if (creature !== undefined) {
    return pickWorkshop(yard.ours, creature) ?? pickWorkshop(yard.elsewhere, creature);
  }
  const floats = floating === undefined ? undefined : pickWorkshop(yard.ours, floating);
  return floats ?? yard.ours[0];
}

export function elsewhereLines(
  yard: NodeYard,
  shown: WorkshopRecord | undefined,
  offsetMinutes: number,
): string[] {
  return yard.elsewhere
    .filter((record) => record.id !== shown?.id)
    .map((record) =>
      elsewhereLine({ ...record, raised: raisedWord(record.createdAt, offsetMinutes) }),
    );
}

export function pickWorkshop(
  records: readonly WorkshopRecord[],
  creature: string | undefined,
): WorkshopRecord | undefined {
  if (creature === undefined) return records[0];
  return records.find((record) => record.creature === creature);
}

export function neighbourOf(
  records: readonly WorkshopRecord[],
  current: WorkshopRecord,
  step: 1 | -1,
): WorkshopRecord | undefined {
  if (records.length < 2) return undefined;
  const index = records.findIndex((record) => record.id === current.id);
  if (index === -1) return records[0];
  return records[(index + step + records.length) % records.length];
}

export function frameUrl(frame: DisplayFrame): string {
  return `data:image/png;base64,${frame.png}`;
}

export function folderUrlOf(path: string): string {
  const forward = path.replace(/\\/g, "/");
  const rooted = forward.startsWith("/") ? forward : `/${forward}`;
  return `file://${encodeURI(rooted)}`;
}

export function paneText(facts: WorkshopFacts): string {
  const lines = [
    workshopTitle(facts.workshop.creature),
    headOf(facts),
    ...limitsOf(facts).map((limit) => `  ▸ ${limit}`),
    ...roomsOf(facts).flatMap(roomText),
  ];
  return `${lines.join("\n")}\n`;
}

const stateColumn = Math.max(...Object.values(threadStateWords).map((word) => word.length)) + 2;

function roomText(room: Room): string[] {
  switch (room.kind) {
    case "lines":
      return [room.name, ...room.lines.map(indented)];
    case "threads":
      return [
        room.name,
        indented(room.lead),
        ...room.rows.map((row) =>
          indented(`${row.state.padEnd(stateColumn)}${row.title.padEnd(28)}  ${row.time}`),
        ),
        ...(room.note === undefined ? [] : [indented(room.note)]),
        ...room.log.map(indented),
        ...room.output.map(indented),
      ];
    case "table":
      return [
        room.name,
        ...room.rows.map(({ label, value }) => indented(`${label.padEnd(9)}${value}`)),
      ];
    case "files":
      return [room.name, ...room.lines.map(indented), ...browsingText(room.browsing).map(indented)];
    case "network":
      return [
        room.name,
        ...room.lines.map(indented),
        ...(room.fold === undefined ? [] : [indented(`${room.fold.key} ${room.fold.label}`)]),
        ...room.everyday.map(indented),
        ...(room.heading === undefined ? [] : [indented(room.heading)]),
        ...room.rows.map((row) =>
          indented([row.words, ...row.acts.map((act) => `${act.label} ${act.key}`)].join(" · ")),
        ),
      ];
  }
}

function browsingText(browsing: Browsing | undefined): string[] {
  if (browsing === undefined) return [];
  switch (browsing.phase) {
    case "reading":
      return [browsing.path];
    case "folder":
      return [
        browsing.path,
        ...(browsing.entries.length === 0
          ? [emptyFolderLine]
          : browsing.entries.map(fileEntryWord)),
      ];
    case "file":
      return [browsing.path, ...(browsing.content?.split("\n") ?? [tooLargeToShow])];
    case "refused":
      return [browsing.path, browsing.error];
  }
}

function indented(line: string): string {
  return `  ${line}`;
}

function frameTime(frame: DisplayFrame | undefined, facts: WorkshopFacts): string {
  return timeWord(frame?.at, facts.now, facts.offsetMinutes);
}

function byLiveliness(left: SessionRow, right: SessionRow): number {
  const rank = (row: SessionRow): number =>
    (row.waiting?.asks ?? 0) > 0 ? 0 : row.working === true ? 1 : row.live === true ? 2 : 3;
  const byRank = rank(left) - rank(right);
  return byRank !== 0 ? byRank : right.lastActivityAt.localeCompare(left.lastActivityAt);
}
