import { paletteHeading } from "./copy.ts";
import "../overview/overview.css";
import "./workshop.css";
import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  Match,
  on,
  onCleanup,
  onMount,
  Show,
  Switch,
} from "solid-js";
import { createStore } from "solid-js/store";
import { z } from "zod";
import { KeyAct } from "../../chrome/key-act.tsx";
import type { ArgumentChoice } from "../../palette/commands.ts";
import { useKeyboardScope } from "../../shell/keyboard-claim.ts";
import { EmptyState } from "../empty-state.tsx";
import { keepKeyboardHome } from "../keyboard-home.ts";
import { DraftLine, NoticeLine } from "../overview/rows.tsx";
import { definePane, type KeyHints, type PaneProps } from "../registry.ts";
import { InCreatureHome } from "../stead/creature-home.tsx";
import { clockOffsetMinutes } from "../stead/habitat.ts";
import {
  cancelChoice,
  closeFilesWord,
  displayDarkLine,
  elsewhereHeading,
  emptyFolderLine,
  emptyStateLine,
  everydayKey,
  fileEntryWord,
  folderOnThisComputer,
  frameAlt,
  type MoveToward,
  moveChoice,
  movedLine,
  moveQuestion,
  moveToward,
  moveWords,
  movingHead,
  movingStageWords,
  noDisplayLine,
  noThreadToMirror,
  notSealedLine,
  noWorkshopFor,
  onTheBareNodeLine,
  paneName,
  placeLine,
  type Reach,
  raisedLine,
  raiseLine,
  raisePlaceholder,
  raisePrompt,
  readingLine,
  refusalLine,
  removeChoices,
  removedLine,
  removeQuestion,
  stateWords,
  substrateMarks,
  substrateWords,
  takenBackLine,
  takingBackLine,
  tooLargeToShow,
  typePlaceholder,
  typePrompt,
  upWord,
  workshopTitle,
} from "./copy.ts";
import {
  type CreatureHome,
  type DisplayFrame,
  type FileEntry,
  isWorkshopRefusal,
  type RaiseStage,
  type WorkshopDetailRecord,
  type WorkshopHealth,
  type WorkshopRecord,
  type WorkshopRefusal,
  workshopChangeOf,
  workshopPortOf,
  workshopRaiseOf,
} from "./port.ts";
import {
  type Browsing,
  closedWindow,
  egressRoom,
  elsewhereLines,
  folderUrlOf,
  frameUrl,
  headOf,
  limitsOf,
  type NodeYard,
  neighbourOf,
  newestThread,
  pickWorkshop,
  type ReachAct,
  type Room,
  type RoomPress,
  reachActOf,
  roomsOf,
  shownWorkshop,
  type TypedRun,
  threadsOf,
  type Watching,
  type WorkshopFacts,
  type WorkshopKeys,
  yardOf,
} from "./rooms.ts";
import { refusalWords, type Sealing } from "./sealing.ts";

const workshopSpec = z.object({
  kind: z.literal("workshop"),
  creature: z.string().min(1).optional(),
  // A file inside the workshop to read on opening, relative to its workdir: a delivered file that
  // is not on this computer.
  file: z.string().min(1).optional(),
});

export type WorkshopSpec = z.output<typeof workshopSpec>;

export const healthEveryMs = 10_000;

// Reading the detail measures disk and memory inside an awake microVM, which counts as a command
// to sbx: read more often than the half minute a sealed workshop takes to rest, and watching this
// pane would keep it awake for as long as it is open.
export const detailEveryMs = 60_000;

export const clockEveryMs = 30_000;

export const workshopPane = definePane<WorkshopSpec>({
  kind: "workshop",
  heading: paletteHeading,
  spec: workshopSpec,
  home: "main",
  attire: "work",
  title: (spec) => workshopTitle(spec.creature),
  emptyState: (keys) => emptyStateLine(keys.chord("workshop.raise")),
  component: (props) => (
    <InCreatureHome shell={props.shell} class="kw-workshop">
      {(home) => <WorkshopPane {...props} shell={home} />}
    </InCreatureHome>
  ),
  summon: {
    action: "workshop.summon",
    chords: "leader shift+o",
    help: "a creature's workshop",
    command: {
      name: "workshop",
      description:
        "look into a creature's workshop: substrate and health, display, terminal, files, egress, brokers",
      argument: { hint: "[creature]", choices: () => creatureChoices() },
    },
    spec: (_shell, creature) => specFor(creature),
  },
  localActions: {
    "workshop.start": {
      chords: "s",
      help: "start the workshop",
      command: { name: "workshop-start", description: "start this creature's workshop" },
    },
    "workshop.stop": {
      chords: "shift+s",
      help: "stop it, disk kept",
      command: { name: "workshop-stop", description: "stop this workshop with its disk kept" },
    },
    "workshop.display": {
      chords: "d",
      help: "open or close the window on its display",
      command: {
        name: "workshop-display",
        description: "watch this workshop's display, view only",
      },
    },
    "workshop.files": {
      chords: "f",
      help: "open its files",
      command: { name: "workshop-files", description: "open this workshop's working directory" },
    },
    "workshop.terminal": {
      chords: "t",
      help: "mirror the engine's bash in it",
      command: {
        name: "workshop-terminal",
        description: "open a terminal mirroring the newest thread in this workshop",
      },
    },
    "workshop.move": {
      chords: "m",
      help: "move it into a sealed workshop",
      command: {
        name: "workshop-move",
        description: "move this creature from the bare computer into a sealed workshop",
      },
    },
    "workshop.raise": {
      chords: "r",
      help: "raise a workshop",
      command: {
        name: "workshop-raise",
        description: "raise a workshop for a creature: sealed when the node can, bare otherwise",
      },
    },
    "workshop.remove": {
      chords: "x",
      help: "remove the workshop",
      command: {
        name: "workshop-remove",
        description: "remove this workshop, keeping or wiping its disk",
      },
    },
    "workshop.health": {
      chords: "h",
      help: "read its health again",
      command: {
        name: "workshop-health",
        description: "read this workshop's health from the node",
      },
    },
    "workshop.next": {
      chords: "]",
      help: "the next workshop on this node",
      command: { name: "workshop-next", description: "show the next workshop on this node" },
    },
    "workshop.previous": {
      chords: "[",
      help: "the previous workshop on this node",
      command: {
        name: "workshop-previous",
        description: "show the previous workshop on this node",
      },
    },
  },
  adornments: (spec) => ({ modeWord: modeWordOf(spec.creature) }),
});

const [knownWorkshops, setKnownWorkshops] = createSignal<readonly WorkshopRecord[]>([]);

export { knownWorkshops };

export function rememberWorkshops(records: readonly WorkshopRecord[]): void {
  setKnownWorkshops(records);
}

export function specFor(creature: string | undefined): WorkshopSpec {
  return creature === undefined || creature === ""
    ? { kind: "workshop" }
    : { kind: "workshop", creature };
}

export function keysOf(keys: KeyHints): WorkshopKeys {
  return {
    start: keys.chord("workshop.start"),
    stop: keys.chord("workshop.stop"),
    display: keys.chord("workshop.display"),
    files: keys.chord("workshop.files"),
    terminal: keys.chord("workshop.terminal"),
    move: keys.chord("workshop.move"),
    next: keys.chord("workshop.next"),
    previous: keys.chord("workshop.previous"),
  };
}

type Yard =
  | { readonly kind: "reading" }
  | {
      readonly kind: "read";
      readonly records: readonly WorkshopRecord[];
      readonly homes: readonly CreatureHome[] | undefined;
    }
  | { readonly kind: "refused"; readonly refusal: WorkshopRefusal };

interface Notice {
  readonly text: string;
  readonly tone?: "error" | undefined;
}

type Asking = "raise" | "remove" | "type" | "move";

interface Raising {
  readonly creature: string;
  readonly stage: Exclude<RaiseStage, "refused">;
  readonly folder?: string | undefined;
}

function WorkshopPane(props: PaneProps<WorkshopSpec>) {
  const keyboard = useKeyboardScope();
  let root: HTMLElement | undefined;
  keepKeyboardHome(
    () => root,
    () => props.focused,
  );
  const port = workshopPortOf(props.shell.host, props.shell.workspace);
  const offsetMinutes = clockOffsetMinutes();
  const [yard, setYard] = createSignal<Yard>({ kind: "reading" });
  const [healths, setHealths] = createStore<Record<string, WorkshopHealth>>({});
  const [details, setDetails] = createStore<Record<string, WorkshopDetailRecord>>({});
  const [typed, setTyped] = createSignal<TypedRun>();
  const [watching, setWatching] = createSignal<Watching>(closedWindow);
  const [browsing, setBrowsing] = createSignal<Browsing>();
  const [notice, setNotice] = createSignal<Notice>();
  const [asking, setAsking] = createSignal<Asking>();
  const [served, setServed] = createSignal<ReadonlySet<string>>(new Set());
  const [sealing, setSealing] = createSignal<Sealing>();
  const [raising, setRaising] = createSignal<Raising>();
  const [moving, setMoving] = createSignal<string>();
  const [madeWhileMoving, setMadeWhileMoving] = createSignal(false);
  const [settled, setSettled] = createSignal<{
    readonly creature: string;
    readonly text: string;
  }>();
  const [reopening, setReopening] = createSignal<string>();
  const [everydayShown, setEverydayShown] = createSignal(false);
  const detailServed = () => served().has("readWorkshop");
  const [now, setNow] = createSignal(Date.now());
  let watcher: AbortController | undefined;

  const nodeYard = createMemo((): NodeYard => {
    const held = yard();
    return held.kind === "read" ? yardOf(held.records, held.homes) : { ours: [], elsewhere: [] };
  });
  const ours = (): readonly WorkshopRecord[] => nodeYard().ours;
  const current = createMemo(() =>
    shownWorkshop(nodeYard(), props.spec.creature, props.shell.companion?.floating()),
  );
  const elsewhere = createMemo(() => elsewhereLines(nodeYard(), current(), offsetMinutes));
  const threadsOfCreature = (creature: string) =>
    threadsOf(props.shell.store.state.summaries, creature);
  const threads = createMemo(() => {
    const workshop = current();
    return workshop === undefined ? [] : threadsOfCreature(workshop.creature);
  });
  const keys = createMemo(() => keysOf(props.shell.keys));
  const homeOf = (creature: string): CreatureHome | undefined => {
    const held = yard();
    return held.kind === "read" ? held.homes?.find((home) => home.slug === creature) : undefined;
  };
  const onTheBareNode = (creature: string | undefined): boolean =>
    creature !== undefined && homeOf(creature)?.workshop === "host";
  const busy = (creature: string): boolean =>
    threadsOfCreature(creature).some((row) => row.working === true || (row.waiting?.asks ?? 0) > 0);
  const movable = (creature: string, substrate: WorkshopRecord["substrate"] | undefined) =>
    sealing()?.sealable === true &&
    (substrate === "host" || onTheBareNode(creature)) &&
    moving() === undefined &&
    raising()?.creature !== creature &&
    !busy(creature);
  const facts = (workshop: WorkshopRecord): WorkshopFacts => ({
    workshop,
    health: healths[workshop.id],
    detail: details[workshop.id],
    typed: typed(),
    watching: watching(),
    browsing: browsing(),
    everydayShown: everydayShown(),
    threads: threads(),
    notSealed: notSealedLine(sealing()),
    keys: keys(),
    now: now(),
    offsetMinutes,
  });
  const place = (workshop: WorkshopRecord): string => {
    const index = ours().findIndex((record) => record.id === workshop.id);
    return index === -1 ? "" : placeLine(index, ours().length, keys());
  };
  const emptyLine = (): string => {
    const creature = props.spec.creature;
    if (creature === undefined) return workshopPane.emptyState(props.shell.keys);
    return onTheBareNode(creature)
      ? onTheBareNodeLine(creature)
      : noWorkshopFor(creature, props.shell.keys.chord("workshop.raise"));
  };
  const raisingLine = (creature: string | undefined): RaiseNote | undefined => {
    const held = raising();
    if (held !== undefined && held.creature === creature) {
      return { text: raiseLine(held), tone: "live" };
    }
    if (moving() !== undefined && moving() === creature && madeWhileMoving()) {
      return { text: movingStageWords.waking, tone: "live" };
    }
    const done = settled();
    return done !== undefined && done.creature === creature
      ? { text: done.text, tone: undefined }
      : undefined;
  };

  const say = (text: string, tone?: "error"): void => {
    setSettled(undefined);
    setNotice({ text, tone });
  };
  const stopAsking = (): void => {
    setAsking(undefined);
    keyboard?.returnHome();
  };
  const refuse = (verb: string, refusal: WorkshopRefusal): void =>
    say(refusalLine(verb, refusal), "error");
  const upsert = (record: WorkshopRecord): void => {
    setYard((held) => yardWith(held, record));
  };
  const drop = (id: string): void => {
    setYard((held) => yardWithout(held, id));
  };

  const readYard = async (): Promise<void> => {
    const [listed, homes] = await Promise.all([port.list(), port.homes()]);
    setYard(
      isWorkshopRefusal(listed)
        ? { kind: "refused", refusal: listed }
        : { kind: "read", records: listed, homes: isWorkshopRefusal(homes) ? undefined : homes },
    );
  };
  const readHomes = async (): Promise<void> => {
    const homes = await port.homes();
    if (!isWorkshopRefusal(homes)) setYard((held) => yardHoming(held, homes));
  };
  const readHealth = async (id: string): Promise<void> => {
    const report = await port.health(id);
    if (isWorkshopRefusal(report)) return refuse("read its health", report);
    const turned = healths[id] !== undefined && healths[id] !== report.health;
    setHealths(id, report.health);
    if (turned && detailServed()) void readDetail(id);
  };
  const readDetail = async (id: string): Promise<void> => {
    const read = await port.detail(id);
    if (!isWorkshopRefusal(read)) setDetails(id, read);
  };
  const start = async (workshop: WorkshopRecord): Promise<void> => {
    const started = await port.start(workshop.id);
    if (isWorkshopRefusal(started)) return refuse("start it", started);
    setNotice(undefined);
    upsert(started);
  };
  const stop = async (workshop: WorkshopRecord): Promise<void> => {
    const stopped = await port.stop(workshop.id);
    if (isWorkshopRefusal(stopped)) return refuse("stop it", stopped);
    setNotice(undefined);
    closeWindow();
    upsert(stopped);
  };
  const closeWindow = (): void => {
    watcher?.abort();
    watcher = undefined;
    setWatching(closedWindow);
  };
  const openWindow = (workshop: WorkshopRecord): void => {
    const controller = new AbortController();
    watcher = controller;
    setWatching({ phase: "opening" });
    port.watch(
      workshop.id,
      {
        onFrame: (frame: DisplayFrame) => setWatching({ phase: "watching", frame }),
        onEnd: (end) => {
          watcher = undefined;
          // Made again with a folder shared in: the window comes back by itself with the workshop,
          // and the progress line is all that is said meanwhile.
          if (raising()?.creature === workshop.creature && raising()?.stage === "sharing") {
            setReopening(workshop.id);
            setWatching(closedWindow);
            return;
          }
          setWatching(
            end.kind === "ended"
              ? { phase: "ended", detail: end.detail }
              : { phase: "refused", error: refusalWords(end.refusal) },
          );
        },
      },
      controller.signal,
    );
  };
  const toggleWindow = (workshop: WorkshopRecord): void => {
    if (watcher !== undefined) closeWindow();
    else if (!workshop.display) say(noDisplayLine(workshop.substrate));
    else if (workshop.state !== "running") say(displayDarkLine(keys().start));
    else {
      setNotice(undefined);
      openWindow(workshop);
    }
  };
  const browse = async (workshop: WorkshopRecord, path: string): Promise<void> => {
    setBrowsing({ phase: "reading", path });
    const read = await port.files(workshop.id, path);
    if (browsing()?.path !== path) return;
    if (isWorkshopRefusal(read)) {
      setBrowsing({ phase: "refused", path, error: refusalWords(read) });
    } else if (read.kind === "directory") {
      setBrowsing({ phase: "folder", path: read.path, entries: read.entries });
    } else {
      setBrowsing({
        phase: "file",
        path: read.path,
        sizeBytes: read.sizeBytes,
        content: read.content,
      });
    }
  };
  const openFiles = (workshop: WorkshopRecord): void => {
    const onThisComputer = folderOnThisComputer(details[workshop.id]?.workspace);
    if (workshop.substrate !== "host" && onThisComputer === undefined) {
      if (browsing() === undefined) void browse(workshop, ".");
      else setBrowsing(undefined);
      return;
    }
    props.shell.host
      .openExternal(folderUrlOf(onThisComputer ?? workshop.workdir))
      .catch((cause: unknown) =>
        refuse("open its files", { refused: "failed", error: messageOf(cause) }),
      );
  };
  const openEntry = (workshop: WorkshopRecord, entry: FileEntry): void => {
    const held = browsing();
    if (held === undefined || entry.kind === "other") return;
    void browse(workshop, joinedPath(held.path, entry.name));
  };
  const browseUp = (workshop: WorkshopRecord): void => {
    const held = browsing();
    if (held !== undefined) void browse(workshop, parentPath(held.path));
  };
  const openTerminal = (workshop: WorkshopRecord): void => {
    if (details[workshop.id]?.terminal.allowed === true) setAsking("type");
    else mirrorTerminal(workshop);
  };
  const mirrorTerminal = (workshop: WorkshopRecord): void => {
    const thread = newestThread(threads());
    if (thread === undefined) say(noThreadToMirror(workshop.creature));
    else props.shell.openPane({ kind: "terminal", mode: "mirror", sessionId: thread.id });
  };
  const type = async (workshop: WorkshopRecord, command: string): Promise<void> => {
    const ran = await port.exec(workshop.id, command);
    if (isWorkshopRefusal(ran)) return refuse("run it in the workshop", ran);
    setNotice(undefined);
    setTyped({ command, run: ran });
    void readDetail(workshop.id);
  };
  const raise = async (creature: string): Promise<void> => {
    if (homeOf(creature) !== undefined) return askToMove(creature);
    const raised = await port.raise(creature);
    if (isWorkshopRefusal(raised)) return refuse(`raise a workshop for ${creature}`, raised);
    upsert(raised.record);
    const because = raised.notSealedBecause;
    say(raisedLine(raised.record, because === undefined ? undefined : refusalWords(because)));
    props.shell.rebind(props.id, specFor(raised.record.creature));
  };
  const movingFrom = (creature: string): Reach => {
    const from = ours().find((record) => record.creature === creature);
    return from === undefined ? undefined : details[from.id]?.workspace;
  };
  // Taking an answer about a host back: reaching it is refused again, or it may be asked again.
  const takeBack = async (workshop: WorkshopRecord, act: ReachAct): Promise<void> => {
    say(takingBackLine(act));
    const read = await port.forgetReach(workshop.id, act.host, act.only);
    if (isWorkshopRefusal(read)) return refuse(act.label, read);
    setDetails(workshop.id, read);
    say(takenBackLine(act));
  };
  const onRoomKey = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.altKey || event.metaKey || asking() !== undefined) return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)
      return;
    const workshop = current();
    if (workshop === undefined) return;
    if (event.key === everydayKey && !event.shiftKey) {
      event.preventDefault();
      setEverydayShown((shown) => !shown);
      return;
    }
    const digit = /^Digit([1-9])$/.exec(event.code)?.[1];
    if (digit === undefined) return;
    const act = reachActOf(egressRoom(facts(workshop)), event.shiftKey ? `shift+${digit}` : digit);
    if (act === undefined) return;
    event.preventDefault();
    void takeBack(workshop, act);
  };
  const askToMove = (creature: string): void => {
    if (!movable(creature, current()?.substrate)) return;
    setNotice(undefined);
    setAsking("move");
  };
  const move = async (creature: string): Promise<void> => {
    setSettled(undefined);
    setMadeWhileMoving(false);
    setMoving(creature);
    setNotice(undefined);
    root?.querySelector(".kw-workshop-head")?.scrollIntoView({ block: "nearest" });
    const moved = await port.move(creature);
    if (isWorkshopRefusal(moved)) {
      setMoving(undefined);
      setRaising(undefined);
      if (moved.code === "busy") say(refusalWords(moved));
      else refuse(moveWords, moved);
      return;
    }
    await readYard();
    props.shell.rebind(props.id, specFor(creature));
    const now = ours().find((record) => record.creature === creature);
    const read = now === undefined || !detailServed() ? undefined : await port.detail(now.id);
    if (now !== undefined && read !== undefined && !isWorkshopRefusal(read)) {
      setDetails(now.id, read);
    }
    if (now !== undefined) await readHealth(now.id);
    const reach = read === undefined || isWorkshopRefusal(read) ? undefined : read.workspace;
    batch(() => {
      setMoving(undefined);
      setRaising(undefined);
      setSettled({ creature, text: movedLine(creature, reach) });
    });
  };
  const remove = async (workshop: WorkshopRecord, keepDisk: boolean): Promise<void> => {
    const removed = await port.remove(workshop.id, keepDisk);
    if (isWorkshopRefusal(removed)) return refuse("remove it", removed);
    closeWindow();
    drop(workshop.id);
    say(removedLine(removed));
  };
  const stepTo = (workshop: WorkshopRecord | undefined, step: 1 | -1): void => {
    const next =
      workshop === undefined
        ? step === 1
          ? ours()[0]
          : ours().at(-1)
        : neighbourOf(ours(), workshop, step);
    if (next !== undefined) props.shell.rebind(props.id, specFor(next.creature));
  };
  const followRaise = (envelope: { readonly type: string; readonly payload: unknown }): void => {
    const raised = workshopRaiseOf(envelope);
    if (raised !== undefined) {
      setRaising(
        raised.stage === "refused"
          ? undefined
          : { creature: raised.creature, stage: raised.stage, folder: raised.folder },
      );
      if (raised.stage === "refused") setReopening(undefined);
      return;
    }
    const change = workshopChangeOf(envelope);
    if (change === undefined) return;
    const done = change.change === "created" || change.change === "shared";
    if (done && raising()?.creature === change.workshop.creature) setRaising(undefined);
    if (change.change === "created" && moving() === change.workshop.creature)
      setMadeWhileMoving(true);
    if (change.change === "unanswered") setHealths(change.workshop.id, "unresponsive");
    const back = change.change === "shared" || change.change === "started";
    if (back && reopening() === change.workshop.id && change.workshop.state === "running") {
      setReopening(undefined);
      if (current()?.id === change.workshop.id) openWindow(change.workshop);
    }
  };

  onMount(() => {
    void readYard();
    void port.served().then(setServed);
    void port.sealing().then(setSealing);
    const clock = setInterval(() => setNow(Date.now()), clockEveryMs);
    onCleanup(() => clearInterval(clock));
    onCleanup(
      props.shell.feed.subscribe((batch) => {
        if (batch.some(changesHomes)) void readHomes();
        for (const envelope of batch) {
          followRaise(envelope);
          const change = workshopChangeOf(envelope);
          if (change === undefined) continue;
          if (change.change === "reach" && detailServed()) void readDetail(change.workshop.id);
          if (change.change === "removed") drop(change.workshop.id);
          else upsert(change.workshop);
        }
      }),
    );
  });
  onCleanup(() => watcher?.abort());

  createEffect(() => rememberWorkshops([...nodeYard().ours, ...nodeYard().elsewhere]));

  createEffect(() => {
    const first = current();
    if (props.spec.creature === undefined && first !== undefined) {
      props.shell.rebind(props.id, specFor(first.creature));
    }
  });

  createEffect(
    on(
      () => [current(), detailServed()] as const,
      ([workshop, detailed], previous) => {
        const before = previous?.[0];
        if (before !== undefined && workshop?.id !== before.id) {
          closeWindow();
          setTyped(undefined);
          setBrowsing(undefined);
        }
        if (workshop === undefined) return;
        void readHealth(workshop.id);
        const health = setInterval(() => void readHealth(workshop.id), healthEveryMs);
        onCleanup(() => clearInterval(health));
        if (!detailed) return;
        void readDetail(workshop.id);
        const detail = setInterval(() => void readDetail(workshop.id), detailEveryMs);
        onCleanup(() => clearInterval(detail));
      },
    ),
  );

  createEffect(
    on(
      () => [current()?.id, props.spec.file] as const,
      ([id, file]) => {
        const workshop = current();
        if (id === undefined || workshop === undefined || file === undefined) return;
        if (workshop.substrate !== "host") void browse(workshop, file);
      },
    ),
  );

  const act = (action: string) => {
    const workshop = current();
    const creature = workshop?.creature ?? props.spec.creature;
    switch (action) {
      case "workshop.raise":
        return creature === undefined ? setAsking("raise") : void raise(creature);
      case "workshop.move":
        return creature === undefined ? undefined : askToMove(creature);
      case "workshop.health":
        return workshop === undefined ? undefined : void readHealth(workshop.id);
      case "workshop.next":
        return stepTo(workshop, 1);
      case "workshop.previous":
        return stepTo(workshop, -1);
    }
    if (workshop === undefined) return;
    switch (action) {
      case "workshop.start":
        return void start(workshop);
      case "workshop.stop":
        return void stop(workshop);
      case "workshop.display":
        return toggleWindow(workshop);
      case "workshop.files":
        return openFiles(workshop);
      case "workshop.terminal":
        return openTerminal(workshop);
      case "workshop.remove":
        return setAsking("remove");
    }
  };
  props.onAction(act);

  const moveAct = (creature: string, substrate: WorkshopRecord["substrate"] | undefined) => (
    <Show when={movable(creature, substrate)}>
      <p class="kw-workshop-act">
        <KeyAct label={moveWords} chord={keys().move} onPress={() => askToMove(creature)} />
      </p>
    </Show>
  );
  const raisingNow = (creature: string | undefined) => (
    <Show when={raisingLine(creature)}>
      {(line) => (
        <p class="kw-workshop-note" data-tone={line().tone} role="status">
          {line().text}
        </p>
      )}
    </Show>
  );

  return (
    <section
      class="kw-workshop"
      aria-label={paneName}
      tabIndex={-1}
      ref={root}
      data-substrate={current()?.substrate}
      data-state={current()?.state}
      data-health={healthOf(current(), healths)}
      onKeyDown={onRoomKey}
    >
      <Switch>
        <Match when={yard().kind === "reading"}>
          <p class="kw-workshop-note">{readingLine}</p>
        </Match>
        <Match when={refusedYard(yard())}>
          {(refusal) => (
            <p class="kw-workshop-note" data-tone="error">
              {refusalLine("read the workshops on this node", refusal())}
            </p>
          )}
        </Match>
        <Match when={current()}>
          {(workshop) => (
            <WorkshopRooms
              facts={facts(workshop())}
              place={place(workshop())}
              act={moveAct(workshop().creature, workshop().substrate)}
              raising={raisingNow(workshop().creature)}
              head={moving() === workshop().creature ? movingHead : undefined}
              onEntry={(entry) => openEntry(workshop(), entry)}
              onUp={() => browseUp(workshop())}
              onCloseFiles={() => setBrowsing(undefined)}
              onFold={() => setEverydayShown((shown) => !shown)}
              onReach={(reach) => void takeBack(workshop(), reach)}
              onPress={act}
            />
          )}
        </Match>
        <Match when={yard().kind === "read"}>
          <EmptyState line={emptyLine()} />
          <Show when={props.spec.creature}>
            {(creature) => (
              <>
                {raisingNow(creature())}
                {moveAct(creature(), undefined)}
              </>
            )}
          </Show>
        </Match>
      </Switch>
      <Show when={asking() === "raise"}>
        <DraftLine
          label={raisePrompt}
          placeholder={raisePlaceholder}
          onSubmit={(slug) => {
            stopAsking();
            if (slug !== "") void raise(slug);
          }}
          onCancel={stopAsking}
        />
      </Show>
      <Show when={asking() === "type" ? current() : undefined}>
        {(workshop) => (
          <DraftLine
            label={typePrompt}
            placeholder={typePlaceholder}
            onSubmit={(command) => {
              const chosen = workshop();
              stopAsking();
              if (command !== "") void type(chosen, command);
            }}
            onCancel={stopAsking}
          />
        )}
      </Show>
      <Show when={asking() === "remove" ? current() : undefined}>
        {(workshop) => (
          <RemoveQuestion
            creature={workshop().creature}
            onChoose={(keep) => {
              const chosen = workshop();
              stopAsking();
              void remove(chosen, keep);
            }}
            onCancel={stopAsking}
          />
        )}
      </Show>
      <Show when={asking() === "move" ? (current()?.creature ?? props.spec.creature) : undefined}>
        {(creature) => (
          <MoveQuestion
            creature={creature()}
            toward={moveToward(movingFrom(creature()))}
            onMove={() => {
              const chosen = creature();
              stopAsking();
              void move(chosen);
            }}
            onCancel={stopAsking}
          />
        )}
      </Show>
      <Show when={elsewhere().length > 0}>
        <section class="kw-workshop-elsewhere" data-room="elsewhere">
          <h3 class="kw-workshop-elsewhere-name">{elsewhereHeading}</h3>
          <ul class="kw-workshop-elsewhere-list">
            <For each={elsewhere()}>{(line) => <li class="kw-workshop-line">{line}</li>}</For>
          </ul>
        </section>
      </Show>
      <NoticeLine text={notice()?.text} tone={notice()?.tone} />
    </section>
  );
}

interface MoveQuestionProps {
  readonly creature: string;
  readonly toward: MoveToward;
  onMove(): void;
  onCancel(): void;
}

function RemoveQuestion(props: {
  readonly creature: string;
  onChoose(keepDisk: boolean): void;
  onCancel(): void;
}) {
  return (
    <p
      class="kw-ov-line kw-workshop-question"
      data-tone="ask"
      tabIndex={-1}
      ref={(line) => queueMicrotask(() => line.focus())}
      onKeyDown={(event) => {
        event.preventDefault();
        if (event.key === "k" || event.key === "w") props.onChoose(event.key === "k");
        else props.onCancel();
      }}
    >
      {removeQuestion(props.creature)}{" "}
      <KeyAct label={removeChoices.k} chord="k" onPress={() => props.onChoose(true)} />{" "}
      <KeyAct label={removeChoices.w} chord="w" onPress={() => props.onChoose(false)} />{" "}
      <KeyAct
        label={cancelChoice.words}
        chord={cancelChoice.key}
        onPress={() => props.onCancel()}
      />
    </p>
  );
}

function MoveQuestion(props: MoveQuestionProps) {
  return (
    <p
      class="kw-ov-line kw-workshop-question"
      data-tone="ask"
      tabIndex={-1}
      ref={(line) => queueMicrotask(() => line.focus())}
      onKeyDown={(event) => {
        event.preventDefault();
        if (event.key === moveChoice.key) props.onMove();
        else props.onCancel();
      }}
    >
      {moveQuestion(props.creature, props.toward)}{" "}
      <KeyAct label={moveChoice.words} chord={moveChoice.key} onPress={() => props.onMove()} />{" "}
      <KeyAct
        label={cancelChoice.words}
        chord={cancelChoice.key}
        onPress={() => props.onCancel()}
      />
    </p>
  );
}

interface RaiseNote {
  readonly text: string;
  readonly tone: "live" | undefined;
}

interface WorkshopRoomsProps {
  readonly facts: WorkshopFacts;
  readonly place: string;
  readonly act: JSX.Element;
  readonly raising: JSX.Element;
  readonly head?: string | undefined;
  onEntry(entry: FileEntry): void;
  onUp(): void;
  onCloseFiles(): void;
  onFold(): void;
  onReach(act: ReachAct): void;
  onPress(action: RoomPress["action"]): void;
}

function WorkshopRooms(props: WorkshopRoomsProps) {
  const limits = createMemo(() => limitsOf(props.facts));
  const rooms = createMemo(() => roomsOf(props.facts));
  return (
    <>
      <header class="kw-workshop-head">
        <span class="kw-workshop-lead">{props.head ?? headOf(props.facts)}</span>
        <Show when={props.place !== ""}>
          <span class="kw-workshop-place">{props.place}</span>
        </Show>
      </header>
      {props.raising}
      <Show when={limits().length > 0}>
        <ul class="kw-workshop-limits">
          <For each={limits()}>
            {(limit) => (
              <li
                class="kw-workshop-limit"
                data-step={limit === props.facts.notSealed ? "" : undefined}
              >
                {limit}
              </li>
            )}
          </For>
        </ul>
      </Show>
      {props.act}
      <For each={rooms()}>
        {(room) => (
          <RoomView
            room={room}
            facts={props.facts}
            onEntry={props.onEntry}
            onUp={props.onUp}
            onCloseFiles={props.onCloseFiles}
            onFold={props.onFold}
            onReach={props.onReach}
            onPress={props.onPress}
          />
        )}
      </For>
    </>
  );
}

interface RoomViewProps {
  readonly room: Room;
  readonly facts: WorkshopFacts;
  onEntry(entry: FileEntry): void;
  onUp(): void;
  onCloseFiles(): void;
  onFold(): void;
  onReach(act: ReachAct): void;
  onPress(action: RoomPress["action"]): void;
}

function RoomLine(props: {
  readonly line: string;
  readonly tone?: "live" | "error" | undefined;
  readonly press: RoomPress | undefined;
  onPress(action: RoomPress["action"]): void;
}) {
  const pressed = () => (props.press?.line === props.line ? props.press : undefined);
  return (
    <p class="kw-workshop-line" data-tone={props.tone}>
      <Show when={pressed()} fallback={props.line}>
        {(press) => (
          <button
            type="button"
            class="kw-workshop-press"
            onClick={(event) => {
              event.stopPropagation();
              props.onPress(press().action);
            }}
          >
            {props.line}
          </button>
        )}
      </Show>
    </p>
  );
}

function RoomView(props: RoomViewProps) {
  const frame = (): DisplayFrame | undefined =>
    props.room.name === "display" && props.facts.watching.phase === "watching"
      ? props.facts.watching.frame
      : undefined;
  return (
    <section class="kw-workshop-room" data-room={props.room.name}>
      <h3 class="kw-workshop-room-name">{props.room.name}</h3>
      <div class="kw-workshop-room-body">
        <Switch>
          <Match when={asLines(props.room)}>
            {(room) => (
              <>
                <Show when={frame()}>
                  {(held) => (
                    <img class="kw-workshop-frame" alt={frameAlt} src={frameUrl(held())} />
                  )}
                </Show>
                <For each={room().lines}>
                  {(line) => (
                    <RoomLine
                      line={line}
                      tone={lineTone(room(), props.facts)}
                      press={room().press}
                      onPress={props.onPress}
                    />
                  )}
                </For>
              </>
            )}
          </Match>
          <Match when={asThreads(props.room)}>
            {(room) => (
              <>
                <RoomLine line={room().lead} press={room().press} onPress={props.onPress} />
                <Show when={room().rows.length > 0}>
                  <ul class="kw-workshop-threads">
                    <For each={room().rows}>
                      {(row) => (
                        <li class="kw-workshop-thread" data-state={row.state}>
                          <span class="kw-workshop-thread-state">{row.state}</span>
                          <span class="kw-workshop-thread-title">{row.title}</span>
                          <span class="kw-workshop-thread-time">{row.time}</span>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
                <Show when={room().note}>
                  {(note) => (
                    <p class="kw-workshop-line" data-tone="quiet">
                      {note()}
                    </p>
                  )}
                </Show>
                <For each={room().log}>
                  {(line) => (
                    <p class="kw-workshop-line" data-tone="quiet">
                      {line}
                    </p>
                  )}
                </For>
                <Show when={room().output.length > 0}>
                  <pre class="kw-workshop-output">{room().output.join("\n")}</pre>
                </Show>
              </>
            )}
          </Match>
          <Match when={asTable(props.room)}>
            {(room) => (
              <dl class="kw-workshop-table">
                <For each={room().rows}>
                  {(row) => (
                    <>
                      <dt>{row.label}</dt>
                      <dd data-tone={row.quiet === true ? "quiet" : undefined}>{row.value}</dd>
                    </>
                  )}
                </For>
              </dl>
            )}
          </Match>
          <Match when={asNetwork(props.room)}>
            {(room) => (
              <>
                <For each={room().lines}>{(line) => <p class="kw-workshop-line">{line}</p>}</For>
                <Show when={room().fold}>
                  {(fold) => (
                    <p class="kw-workshop-act">
                      <KeyAct
                        label={fold().label}
                        chord={fold().key}
                        onPress={() => props.onFold()}
                      />
                    </p>
                  )}
                </Show>
                <For each={room().everyday}>
                  {(line) => (
                    <p class="kw-workshop-line" data-tone="quiet">
                      {line}
                    </p>
                  )}
                </For>
                <Show when={room().heading}>
                  {(heading) => (
                    <p class="kw-workshop-line kw-workshop-reach-heading">{heading()}</p>
                  )}
                </Show>
                <For each={room().rows}>
                  {(row) => (
                    <p class="kw-workshop-line kw-workshop-reach" data-reach="">
                      <span>{row.words}</span>
                      <For each={row.acts}>
                        {(act) => (
                          <KeyAct
                            label={act.label}
                            chord={act.key}
                            onPress={() => props.onReach(act)}
                          />
                        )}
                      </For>
                    </p>
                  )}
                </For>
              </>
            )}
          </Match>
          <Match when={asFiles(props.room)}>
            {(room) => (
              <>
                <For each={room().lines}>
                  {(line) => <RoomLine line={line} press={room().press} onPress={props.onPress} />}
                </For>
                <Show when={room().browsing}>
                  {(browsing) => (
                    <FilesView
                      browsing={browsing()}
                      root={props.facts.workshop.workdir}
                      onEntry={props.onEntry}
                      onUp={props.onUp}
                      onClose={props.onCloseFiles}
                    />
                  )}
                </Show>
              </>
            )}
          </Match>
        </Switch>
      </div>
    </section>
  );
}

interface FilesViewProps {
  readonly browsing: Browsing;
  readonly root: string;
  onEntry(entry: FileEntry): void;
  onUp(): void;
  onClose(): void;
}

function FilesView(props: FilesViewProps) {
  return (
    <div class="kw-workshop-files">
      <p class="kw-workshop-files-head">
        <span class="kw-workshop-files-path">{props.browsing.path}</span>
        <Show when={canGoUp(props.browsing.path, props.root)}>
          <button type="button" class="kw-workshop-files-act" onClick={() => props.onUp()}>
            {upWord}
          </button>
        </Show>
        <button type="button" class="kw-workshop-files-act" onClick={() => props.onClose()}>
          {closeFilesWord}
        </button>
      </p>
      <Switch>
        <Match when={folderOf(props.browsing)}>
          {(entries) => (
            <Show
              when={entries().length > 0}
              fallback={
                <p class="kw-workshop-line" data-tone="quiet">
                  {emptyFolderLine}
                </p>
              }
            >
              <ul class="kw-workshop-entries">
                <For each={entries()}>
                  {(entry) => (
                    <li>
                      <button
                        type="button"
                        class="kw-workshop-entry"
                        data-kind={entry.kind}
                        disabled={entry.kind === "other"}
                        onClick={() => props.onEntry(entry)}
                      >
                        {fileEntryWord(entry)}
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          )}
        </Match>
        <Match when={fileOf(props.browsing)}>
          {(file) => (
            <Show
              when={file().content}
              fallback={
                <p class="kw-workshop-line" data-tone="quiet">
                  {tooLargeToShow}
                </p>
              }
            >
              {(content) => <pre class="kw-workshop-output">{content()}</pre>}
            </Show>
          )}
        </Match>
        <Match when={refusedOf(props.browsing)}>
          {(error) => (
            <p class="kw-workshop-line" data-tone="error">
              {error()}
            </p>
          )}
        </Match>
      </Switch>
    </div>
  );
}

function folderOf(browsing: Browsing): readonly FileEntry[] | undefined {
  return browsing.phase === "folder" ? browsing.entries : undefined;
}

function fileOf(browsing: Browsing): Extract<Browsing, { phase: "file" }> | undefined {
  return browsing.phase === "file" ? browsing : undefined;
}

function refusedOf(browsing: Browsing): string | undefined {
  return browsing.phase === "refused" ? browsing.error : undefined;
}

function canGoUp(path: string, root: string): boolean {
  return path !== "." && path !== root && parentPath(path) !== path;
}

export function joinedPath(folder: string, name: string): string {
  if (folder === "." || folder === "") return name;
  return folder.endsWith("/") ? `${folder}${name}` : `${folder}/${name}`;
}

export function parentPath(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  if (trimmed === "" || trimmed === "." || trimmed === "/") return path;
  const cut = trimmed.lastIndexOf("/");
  if (cut === -1) return ".";
  return cut === 0 ? "/" : trimmed.slice(0, cut);
}

function creatureChoices(): readonly ArgumentChoice[] {
  return knownWorkshops().map((record) => ({
    value: record.creature,
    description: `${substrateWords[record.substrate]} · ${stateWords[record.state]}`,
  }));
}

function modeWordOf(creature: string | undefined): string | undefined {
  const record = pickWorkshop(knownWorkshops(), creature);
  return record === undefined ? undefined : substrateMarks[record.substrate];
}

function yardWith(yard: Yard, record: WorkshopRecord): Yard {
  const records = yard.kind === "read" ? yard.records : [];
  const known = records.some((held) => held.id === record.id);
  return {
    kind: "read",
    homes: yard.kind === "read" ? yard.homes : undefined,
    records: known
      ? records.map((held) => (held.id === record.id ? record : held))
      : [...records, record],
  };
}

function yardWithout(yard: Yard, id: string): Yard {
  if (yard.kind !== "read") return yard;
  return { ...yard, records: yard.records.filter((held) => held.id !== id) };
}

function yardHoming(yard: Yard, homes: readonly CreatureHome[]): Yard {
  return yard.kind === "read" ? { ...yard, homes } : yard;
}

function changesHomes(envelope: { readonly type: string; readonly payload: unknown }): boolean {
  if (envelope.type === "creature.changed") return true;
  return workshopChangeOf(envelope)?.change === "created";
}

function refusedYard(yard: Yard): WorkshopRefusal | undefined {
  return yard.kind === "refused" ? yard.refusal : undefined;
}

function healthOf(
  workshop: WorkshopRecord | undefined,
  healths: Record<string, WorkshopHealth>,
): WorkshopHealth | undefined {
  return workshop === undefined ? undefined : healths[workshop.id];
}

function lineTone(room: Room, facts: WorkshopFacts): "live" | "error" | undefined {
  if (room.name !== "display") return undefined;
  switch (facts.watching.phase) {
    case "watching":
      return "live";
    case "refused":
      return "error";
    default:
      return undefined;
  }
}

function asLines(room: Room): Extract<Room, { kind: "lines" }> | undefined {
  return room.kind === "lines" ? room : undefined;
}

function asThreads(room: Room): Extract<Room, { kind: "threads" }> | undefined {
  return room.kind === "threads" ? room : undefined;
}

function asTable(room: Room): Extract<Room, { kind: "table" }> | undefined {
  return room.kind === "table" ? room : undefined;
}

function asNetwork(room: Room): Extract<Room, { kind: "network" }> | undefined {
  return room.kind === "network" ? room : undefined;
}

function asFiles(room: Room): Extract<Room, { kind: "files" }> | undefined {
  return room.kind === "files" ? room : undefined;
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
