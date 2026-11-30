import type {
  FileEntry,
  RaiseStage,
  RefusedConnection,
  SubstrateKind,
  TerminalRun,
  WorkshopDetailRecord,
  WorkshopHealth,
  WorkshopRecord,
  WorkshopRemoval,
  WorkshopState,
  WorkshopTerminalEntry,
} from "./port.ts";
import {
  type RefusalFacts,
  refusalWords,
  type Sealing,
  type ShareCode,
  shareWords,
  unsharedWords,
} from "./sealing.ts";

export const paneName = "workshop";

export const paletteHeading = "in a workshop";

export const substrateWords: Readonly<Record<SubstrateKind, string>> = {
  sbx: "sealed workshop",
  compose: "compose box",
  host: "bare workshop",
};

export const substrateMarks: Readonly<Record<SubstrateKind, string>> = {
  sbx: "sealed",
  compose: "compose",
  host: "bare",
};

export const stateWords: Readonly<Record<WorkshopState, string>> = {
  stopped: "stopped",
  running: "running",
};

export const healthWords: Readonly<Record<WorkshopHealth, string>> = {
  up: "up",
  resting: "resting",
  starting: "starting",
  unresponsive: "not responding",
  down: "down",
};

export const healthUnread = "health unread";

export const roomNames = {
  display: "display",
  terminal: "terminal",
  files: "files",
  egress: "network",
  refusals: "refusals",
  brokers: "brokers",
  ledger: "disk and memory",
} as const;

export const threadStateWords = {
  needsYou: "needs you",
  working: "working",
  live: "live",
  idle: "idle",
} as const;

export function notSealedLine(sealing: Sealing | undefined): string | undefined {
  return sealing === undefined || sealing.sealable ? undefined : `not sealed: ${sealing.reason}`;
}

export const moveWords = "move into a sealed workshop";

// How a sealed workshop reaches the keeper's folder, as the node reads it.
export type Reach = WorkshopDetailRecord["workspace"];

// Where a move is headed, judged from where the bare workshop works before the node says.
export type MoveToward =
  | { readonly kind: "shared"; readonly folder: string }
  | { readonly kind: "empty"; readonly code: ShareCode }
  | { readonly kind: "unknown" };

export function moveToward(reach: Reach): MoveToward {
  if (reach === undefined || reach.access !== "direct" || reach.path === null) {
    return { kind: "unknown" };
  }
  if (/^(?:[A-Za-z]:)?[\\/]*$/.test(reach.path)) return { kind: "empty", code: "share-root" };
  const parts = reach.path.split(/[\\/]/);
  if (parts.some((part) => part === ".keywork" || part === ".stead")) {
    return { kind: "empty", code: "share-state" };
  }
  return { kind: "shared", folder: folderName(reach.path) };
}

export function moveQuestion(creature: string, toward: MoveToward): string {
  const asked = `move ${creature} into a sealed workshop?`;
  switch (toward.kind) {
    case "shared":
      return `${asked} it goes on working on the files in ${toward.folder}, and nothing else on this computer stays in its reach`;
    case "empty":
      return toward.code === "share-state"
        ? `${asked} it starts on a disk of its own, with nothing of this computer shared in until you give it a project; ${creature}'s files here stay where they are`
        : `${asked} it starts empty there: ${shareWords[toward.code]}; ${creature}'s files here stay where they are`;
    case "unknown":
      return `${asked} it keeps its name, memory and threads`;
  }
}

export function folderName(path: string): string {
  return (
    path
      .split(/[\\/]/)
      .filter((part) => part !== "")
      .at(-1) ?? path
  );
}

export function sharedLine(path: string): string {
  return `shared in place: it works on the files in ${folderName(path)}, and nothing else on this computer is in its reach`;
}

// A creature lives on the stead and is given projects, so its own workshop starts empty by design.
export const ownWorkshopLine =
  "nothing of this computer is shared with it yet; a project you give it is shared in";

export const ownDiskLine = "it starts empty, on a disk of its own";

export function ownWorkshop(reach: Reach): boolean {
  const code = reach?.unshared?.code;
  return code === undefined || code === "share-state";
}

export function startsEmptyLine(reach: Reach): string {
  const unshared = reach?.unshared;
  return unshared === undefined || unshared === null || ownWorkshop(reach)
    ? ownDiskLine
    : `it starts empty: ${unsharedWords(unshared)}`;
}

export const moveChoice = { key: "y", words: "move it" } as const;

export const cancelChoice = { key: "esc", words: "not now" } as const;

export const raiseStageWords: Readonly<Record<Exclude<RaiseStage, "refused">, string>> = {
  qualifying: "checking the seal, this once",
  downloading: "downloading its workshop, this once",
  building: "building its workshop",
  sealing: "sealing it",
  sharing: "making its workshop again with another folder shared in, its disk kept",
};

// One plain line for where a raise stands; a folder being shared in is named.
export function raiseLine(raise: {
  readonly stage: Exclude<RaiseStage, "refused">;
  readonly folder?: string | undefined;
}): string {
  return raise.stage === "sharing" && raise.folder !== undefined
    ? sharingLine(raise.folder)
    : raiseStageWords[raise.stage];
}

export const movingHead = "moving into a sealed workshop";

export const movingStageWords = { waking: "waking it" } as const;

export function sharingLine(folder: string): string {
  return `making its workshop again with ${folderName(folder)} shared in, its disk kept`;
}

export function sharingRefusedLine(folder: string, why: string): string {
  return `could not share ${folderName(folder)} into its workshop · ${why}`;
}

export type SharedFolders = NonNullable<NonNullable<Reach>["shares"]>;

// Where it works on this computer, in the keeper's words: these folders in place, nothing else.
export function worksInLine(shares: SharedFolders, ownDisk: boolean): string {
  const names = namesOf(shares.map((share) => folderName(share.path)));
  return ownDisk
    ? `besides its own disk, it works in ${names} in place, and nowhere else on this computer`
    : `it works in ${names} in place, and nowhere else on this computer`;
}

export const cannotCommitLine =
  "its .git is read-only to it: it cannot commit; its changes are yours to commit";

function namesOf(names: readonly string[]): string {
  if (names.length < 2) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export function movedLine(creature: string, reach: Reach): string {
  const now = `${creature} works in a sealed workshop now`;
  if (reach === undefined) return now;
  if (reach.access === "shared" && reach.path !== null) {
    return `${now}, on the same files in ${folderName(reach.path)}; nothing else on this computer is in its reach`;
  }
  return ownWorkshop(reach) ? `${now} · ${ownWorkshopLine}` : `${now} · ${startsEmptyLine(reach)}`;
}

export function onTheBareNodeLine(creature: string): string {
  return `${creature} runs directly on this computer, in no workshop of its own`;
}

export const restingMemoryWord = "none while it rests";

export const notMeasuredYet =
  "not measured yet · it is read inside when it wakes and while it works";

export const measuredJustNow = "just now";

export function measuredMinutesAgo(minutes: number): string {
  return minutes === 1 ? "a minute ago" : `${minutes} minutes ago`;
}

export function measuredAt(time: string): string {
  return `at ${time}`;
}

export const notReported = "not reported by this node";

export const sharedMemory = "shared with this computer";

export const costUnknown = "unknown";

export const readingLine = "reading the workshops on this node";

export const displayOpeningLine = "opening the window";

export const typePrompt = "type a command for the workshop";

export const typePlaceholder = "command";

export const nothingRefused = "nothing refused yet";

export const outputLinesShown = 12;

export const typedLogShown = 3;

export const raisePrompt = "raise a workshop for which creature?";

export const raisePlaceholder = "creature slug";

export const removeChoices = { k: "keeps its disk", w: "wipes everything inside" } as const;

export const frameAlt = "the workshop display, view only";

export function workshopTitle(creature: string | undefined): string {
  return creature === undefined ? paneName : `${paneName} · ${creature}`;
}

export function emptyStateLine(raiseChord: string): string {
  return `No workshop yet · raise one with ${raiseChord}`;
}

export function noWorkshopFor(creature: string, raiseChord: string): string {
  return `No workshop for ${creature} yet · raise one with ${raiseChord}`;
}

export function headLine(facts: {
  substrate: SubstrateKind;
  state: WorkshopState;
  health: WorkshopHealth | undefined;
  raised: string;
}): string {
  const health = facts.health === undefined ? healthUnread : healthWords[facts.health];
  return `${substrateWords[facts.substrate]} · ${stateWords[facts.state]} · ${health} · raised ${facts.raised}`;
}

export const elsewhereHeading = "other workshops on this node";

export function elsewhereLine(facts: {
  creature: string;
  id: string;
  substrate: SubstrateKind;
  state: WorkshopState;
  raised: string;
}): string {
  return `${facts.creature} · ${facts.id} · ${substrateWords[facts.substrate]} · ${stateWords[facts.state]} · raised ${facts.raised}`;
}

export function placeLine(
  index: number,
  total: number,
  keys: { next: string; previous: string },
): string {
  if (total < 2) return "";
  return `${index + 1} of ${total} on this node · ${keys.next} next · ${keys.previous} previous`;
}

export function limitationLines(
  limitations: readonly string[],
  notSealed: string | undefined,
): string[] {
  const givenProjects = limitations.some((limitation) =>
    limitation.startsWith("a project folder "),
  );
  const plain = [...new Set(limitations.map(limitationWords))].filter(
    (line) => !(givenProjects && line === ownWorkshopLine),
  );
  return notSealed === undefined ? plain : [...plain, notSealed];
}

export function limitationWords(limitation: string): string {
  for (const plain of plainLimitations) {
    const found = plain.pattern.exec(limitation);
    if (found !== null) return plain.words(found);
  }
  return limitation;
}

interface PlainLimitation {
  readonly pattern: RegExp;
  words(found: RegExpExecArray): string;
}

const plainLimitations: readonly PlainLimitation[] = [
  {
    pattern: /^bare host: no VM boundary/,
    words: () => "its commands run directly on this computer and can reach any address",
  },
  {
    pattern: /^commands run unconfined/,
    words: () => "nothing holds its commands to its own folder",
  },
  {
    pattern: /^the microVM rests about (\d+) seconds after its last command/,
    words: ([, seconds]) =>
      `it rests when its turn is done, about ${seconds} seconds after its last command, and wakes for the next; nothing left running inside outlasts a rest`,
  },
  {
    pattern:
      /^(?:the workspace|a project folder) (.+?) is shared in place(?: for its project threads)?: .*\.env files included(?:; (.+) stay read-only to it)?$/,
    words: ([, path = "", kept]) => shareAllows(folderName(path), kept),
  },
  {
    pattern: /^the workspace is not shared: .* holds or sits inside the engine's own state/,
    words: () => ownWorkshopLine,
  },
  {
    pattern: /^the workspace is not shared: /,
    words: () => "the folder it was raised in is not shared with it",
  },
  {
    pattern: /^no Secret Service on this host/,
    words: () => "its model keys are kept in a file your account can read: no keyring here",
  },
];

export function noDisplayLine(substrate: SubstrateKind): string {
  return substrate === "host"
    ? "no display · a bare workshop has none"
    : "no display · this workshop runs no Xvfb";
}

export function displayDarkLine(startChord: string): string {
  return `display dark while the workshop is stopped · ${startChord} starts it`;
}

export function displayReadyLine(displayChord: string): string {
  return `${displayChord} opens the window · view only`;
}

export function watchingLine(frameAt: string, displayChord: string): string {
  return `view only · a still picture every second or two, the last at ${frameAt} · it stays awake while you watch · ${displayChord} closes it`;
}

export const blankScreenLine = "nothing is drawn on its screen yet";

export function displayEndedLine(detail: string | undefined): string {
  return detail === undefined ? "the display went away" : `the display went away · ${detail}`;
}

export function displayRefusedLine(error: string): string {
  return `no display · ${error}`;
}

export function threadsLead(creature: string, count: number, terminalChord: string): string {
  if (count === 0) return `no thread of ${creature} runs in the workshop yet`;
  const threads = count === 1 ? "1 thread" : `${count} threads`;
  return `${threads} of ${creature} in the workshop · ${terminalChord} mirrors the newest bash`;
}

export function typedTerminalLead(creature: string, count: number, typeChord: string): string {
  const threads =
    count === 0
      ? `no thread of ${creature} runs in the workshop yet`
      : `${count === 1 ? "1 thread" : `${count} threads`} of ${creature} in the workshop`;
  return `${threads} · ${typeChord} types a command into it`;
}

export function terminalNote(
  substrate: SubstrateKind,
  terminal: WorkshopDetailRecord["terminal"],
): string | undefined {
  if (terminal.allowed) return undefined;
  return substrate === "host" ? bareTypingOff : `typing is off: ${terminal.reason}`;
}

const bareTypingOff = "typing is off: in a bare workshop it would run directly on this computer";

export function typedLogLine(time: string, entry: WorkshopTerminalEntry): string {
  const outcome =
    "code" in entry.outcome
      ? entry.outcome.timedOut
        ? "timed out"
        : `exit ${entry.outcome.code}`
      : `refused · ${entry.outcome.error}`;
  return `${time} · ${entry.input.command} · ${outcome}`;
}

export function typedRunLines(command: string, run: TerminalRun): string[] {
  const out = [...run.stdout.trimEnd().split("\n"), ...run.stderr.trimEnd().split("\n")].filter(
    (line) => line !== "",
  );
  const ending = run.timedOut ? `exit ${run.code} · timed out` : `exit ${run.code}`;
  return [`$ ${command}`, ...out.slice(-outputLinesShown), ending];
}

export function egressLines(detail: WorkshopDetailRecord): string[] {
  const { egress } = detail;
  if (egress.policy === "none") {
    const brokers =
      egress.brokerHosts.length > 0 ? [`brokers reach ${egress.brokerHosts.join(", ")}`] : [];
    return [bareEgress, ...brokers];
  }
  return [
    egress.everyday === undefined ? reachesNothingLine : everydayLine,
    asksOnceLine,
    ...(egress.rules.length > 0
      ? [`its own rules also let it reach ${egress.rules.map(egressRuleWord).join(", ")}`]
      : []),
    ...(egress.brokerHosts.length > 0
      ? [`its model keys reach ${egress.brokerHosts.join(", ")}, and only through the seal`]
      : []),
    ...(egress.enforced ? [] : [notEnforcedLine]),
  ];
}

export const everydayLine =
  "it reads packages and code from the everyday hosts, and sends to none of them unless you say so";

export const reachesNothingLine = "it reaches no host you have not let it reach";

export const asksOnceLine = "anything else it reaches for asks you once, at the porch";

export const notEnforcedLine = "these limits are written down here, not enforced";

export const everydayKey = "e";

export const everydayShowWord = "shows them";

export const everydayFoldWord = "folds them";

export function everydayHostLine(host: { readonly host: string; readonly for: string }): string {
  return `${host.host} · ${host.for}`;
}

export const takeBackWord = "take back";

export const takeBackSendingWord = "take back sending";

export const forgetWord = "forget";

export function takenBackLine(act: {
  readonly host: string;
  readonly only?: "send" | undefined;
  readonly label: string;
}): string {
  if (act.only === "send") return `sending to ${act.host} is refused again; reading from it stays`;
  return act.label === forgetWord
    ? `${act.host} may be asked about again the next time it is refused`
    : `your answer about ${act.host} is taken back`;
}

export function takingBackLine(act: {
  readonly host: string;
  readonly only?: "send" | undefined;
  readonly label: string;
}): string {
  if (act.only === "send") return `taking back sending to ${act.host}`;
  return act.label === forgetWord
    ? `forgetting your answer about ${act.host}`
    : `taking back your answer about ${act.host}`;
}

export function reachHeading(creature: string): string {
  return `what ${creature} may reach, as you answered`;
}

type Egress = WorkshopDetailRecord["egress"];

export function allowedWords(row: NonNullable<Egress["allowed"]>[number], day: string): string {
  return `${row.host} · ${row.sends ? "reads and sends" : "reads"} · you let it, ${day}`;
}

export function refusedWords(row: NonNullable<Egress["refused"]>[number], day: string): string {
  return `${row.host} · ${row.sends ? "sending kept refused" : "kept refused"}, ${day}`;
}

export function askingWords(row: NonNullable<Egress["asking"]>[number]): string {
  return `${row.host} · ${row.sends ? "asked you about sending" : "asked you"} · the question is at the porch`;
}

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function dayWord(iso: string, offsetMinutes: number): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "some day";
  const shifted = new Date(ms + offsetMinutes * 60_000);
  return `${shifted.getUTCDate()} ${months[shifted.getUTCMonth()] ?? ""}`;
}

export function egressRuleWord(rule: WorkshopDetailRecord["egress"]["rules"][number]): string {
  const where = rule.port === undefined ? rule.host : `${rule.host}:${rule.port}`;
  return rule.methods === undefined || rule.methods === "any"
    ? where
    : `${where} (${rule.methods.join(" ")})`;
}

export function refusalEntryLine(
  time: string,
  substrate: SubstrateKind,
  entry: WorkshopDetailRecord["refusals"]["entries"][number],
): string {
  if (substrate === "host" && entry.operation === "exec" && entry.refused === "forbidden") {
    return `${time} · typing refused: it would run directly on this computer`;
  }
  if (entry.operation === "seal") {
    const rule = /^removed a rule [^:]*: (.+?), added (?:through|outside)/.exec(entry.error)?.[1];
    return rule === undefined
      ? `${time} · put right · ${entry.error}`
      : `${time} · put right · a network rule added outside this app was taken away: ${rule}`;
  }
  return `${time} · ${entry.operation} refused (${entry.refused}) · ${entry.error}`;
}

export function connectionLine(time: string, connection: RefusedConnection): string {
  const times = connection.count === 1 ? "once" : `${connection.count} times`;
  return `${connection.host} refused ${times}, last at ${time} · ${connection.reason}`;
}

export function measuredWord(
  used: number | null,
  whole: number | null,
  unmeasured: readonly string[],
): string {
  if (used === null)
    return unmeasured.length === 0 ? notReported : `not measured · ${unmeasured.join("; ")}`;
  return whole === null
    ? `${bytesWord(used)} used`
    : `${bytesWord(used)} used of ${bytesWord(whole)}`;
}

export function fileSizeWord(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  return bytes < 1024 ** 2 ? `${Math.round(bytes / 1024)} KB` : bytesWord(bytes);
}

export function bytesWord(bytes: number): string {
  const gib = bytes / 1024 ** 3;
  if (gib >= 1) return `${gib.toFixed(1)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}

export function noThreadToMirror(creature: string): string {
  return `no thread of ${creature} to mirror yet`;
}

export function filesLines(facts: {
  substrate: SubstrateKind;
  workdir: string;
  filesChord: string;
  reach: Reach;
  browsing: boolean;
}): string[] {
  const opens = `${facts.filesChord} opens it in your file browser`;
  if (facts.substrate === "host") return [facts.workdir, opens];
  const { reach } = facts;
  const shared = reach?.access === "shared" && reach.path !== null;
  const head =
    shared && reach?.path
      ? reach.path
      : `${facts.workdir} inside the ${substrateWords[facts.substrate]}`;
  const act = shared
    ? opens
    : facts.browsing
      ? undefined
      : `${facts.filesChord} lists what is in it`;
  return [head, ...reachLines(reach), ...(act === undefined ? [] : [act])];
}

// The node's own sentence is kept for a reach these words do not cover.
function reachLines(reach: Reach): string[] {
  if (reach === undefined) return [];
  const shares = reach.shares ?? [];
  const shared = reach.access === "shared" && reach.path !== null;
  const own = shared
    ? []
    : reach.access === "working-copy" || reach.unshared
      ? [startsEmptyLine(reach)]
      : undefined;
  if (shares.length > 0) {
    const commits = shares.some((share) => share.readOnly.includes(".git"))
      ? [cannotCommitLine]
      : [];
    return [...(own ?? []), worksInLine(shares, !shared), ...commits];
  }
  if (shared && reach.path !== null) return [sharedLine(reach.path)];
  return own ?? [`its work comes back ${reach.returns}`];
}

function shareAllows(folder: string, kept: string | undefined): string {
  const others = (kept ?? "").split(", ").filter((name) => name !== "" && name !== ".git");
  const commits = kept?.split(", ").includes(".git") === true ? ` · ${cannotCommitLine}` : "";
  const rest =
    others.length === 0
      ? ""
      : ` · ${others.join(", ")} ${others.length === 1 ? "stays" : "stay"} read-only to it`;
  return `it can change or delete anything in ${folder} and read every file there, .env files too${commits}${rest}`;
}

// A shared sealed workshop's files are on this computer, so they open in its file browser.
export function folderOnThisComputer(reach: Reach): string | undefined {
  return reach?.access === "shared" && reach.path !== null ? reach.path : undefined;
}

export function fileEntryWord(entry: FileEntry): string {
  if (entry.kind === "directory") return `${entry.name}/`;
  return entry.kind === "file" ? `${entry.name} · ${fileSizeWord(entry.sizeBytes)}` : entry.name;
}

export const emptyFolderLine = "nothing in it yet";

export const upWord = "up a folder";

export const closeFilesWord = "close";

export const tooLargeToShow = "too large to show here";

const bareEgress = "none · a bare workshop reaches any address";

export function egressLine(substrate: SubstrateKind): string {
  return substrate === "host" ? bareEgress : reachesNothingLine;
}

export function unreportedLine(substrate: SubstrateKind, unreported: string): string | undefined {
  return substrate === "host" || unreported === "" ? undefined : unreported;
}

export function brokersLine(substrate: SubstrateKind, brokers: readonly string[]): string {
  if (brokers.length === 0) return "none";
  const names = brokers.join(", ");
  return substrate === "host"
    ? `${names} · its commands see placeholders, not the keys`
    : `${names} · their keys are added on the way out and never enter it`;
}

export function costWord(nanos: number | undefined): string {
  if (nanos === undefined) return costUnknown;
  const usd = nanos / 1_000_000_000;
  if (usd > 0 && usd < 0.01) return "under 0.01 USD";
  return `${usd.toFixed(2)} USD`;
}

export function threadCountWord(count: number): string {
  return String(count);
}

export function refusalLine(verb: string, refusal: RefusalFacts & { error: string }): string {
  return `could not ${verb} · ${refusalWords(refusal)}`;
}

export function raisedLine(record: WorkshopRecord, notSealedBecause?: string): string {
  const raised = `raised a ${substrateWords[record.substrate]} for ${record.creature} · ${record.id}`;
  return notSealedBecause === undefined ? raised : `${raised} · not sealed: ${notSealedBecause}`;
}

export function removedLine(removal: WorkshopRemoval): string {
  return removal.keptDisk
    ? "removed · its disk is kept under workshops-kept on the node"
    : "removed · everything inside is gone";
}

export function removeQuestion(creature: string): string {
  return `remove the workshop of ${creature}?`;
}

export function raisedWord(iso: string, offsetMinutes: number): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "an unknown time";
  const shifted = new Date(ms + offsetMinutes * 60_000);
  const date = shifted.toISOString().slice(0, 10);
  const hours = String(shifted.getUTCHours()).padStart(2, "0");
  const minutes = String(shifted.getUTCMinutes()).padStart(2, "0");
  return `${date} ${hours}:${minutes}`;
}
