import type { FeedItem, QuietReason, SteadPlace } from "@keywork-app/protocol";
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  Show,
  untrack,
} from "solid-js";
import { render } from "solid-js/web";
import { DrawBoundary } from "../chrome/draw-boundary.tsx";
import { KeyHint } from "../chrome/key-act.tsx";
import type { CompanionHost } from "../companion/port.ts";
import type { SteadBeside } from "../companion/stead-beside.ts";
import { createFeedKeys } from "../feed/actions.ts";
import { createFeedCast } from "../feed/cast.ts";
import type { FeedItems } from "../feed/index.ts";
import { openable } from "../feed/order.ts";
import type { PagePoint } from "../feed/stage.ts";
import type { SteadStands } from "../host/port.ts";
import type { Rect } from "../layout/index.ts";
import type { PaletteMode } from "../palette/palette.tsx";
import type { ShellSeams } from "../panes/registry.ts";
import type { BlockWorldControls } from "../panes/stead/block/block-world.tsx";
import type { SteadSpec } from "../panes/stead/index.tsx";
import { paletteSourceOf } from "../panes/stead/painter.ts";
import { dimmedAt, smallSteadStands } from "./attention.ts";
import { passingLineMs } from "./companion-item.ts";
import { enteredWork } from "./entered.ts";
import { createFeedPreview } from "./feed-preview.ts";
import { type FigureMoves, figureMovesOf, heardAt, listeningAt } from "./figure-moves.ts";
import { followWhatMatters } from "./follow.ts";
import { panelFeedChords, panelKeys } from "./keys.ts";
import { markedWorkOf, TownMarks } from "./marks.tsx";
import { type PanelStop, SmallSteadPanel } from "./panel.tsx";
import { smallSteadPicks, smallSteadRows, smallSteadSizes, smallSteadTimes } from "./picks.ts";
import type { PanelRect, SmallSteadPlaced, SmallSteadPort } from "./port.ts";
import { pressInThePanel } from "./press.ts";
import { PanelRows } from "./rows.tsx";
import { smallSteadWords } from "./switch.ts";
import {
  awaitedAtMostMs,
  createTalkLine,
  type SpokenTo,
  sayTo,
  standingOf,
  stillAwaited,
  type TalkLine,
} from "./talk.ts";
import { TalkLineView } from "./talk-line.tsx";
import { type LineSeat, seatOfTheLine } from "./talk-seat.ts";
import { pressedTheWayItIsToday } from "./today.ts";
import { createPanelTown, type PanelTown } from "./town.ts";
import { type CompanionTurn, createCompanionTurn } from "./turn.ts";
import { openPanelWindow, type PanelWindow } from "./window.ts";

export interface SmallSteadSeams {
  readonly port: SmallSteadPort | undefined;
  readonly worksBehind: boolean;
  readonly palette?: {
    shortcut(event: KeyboardEvent): PaletteMode | undefined;
    open(mode: PaletteMode): void;
  };
  readonly stands: Accessor<SteadStands>;
  readonly resident: Accessor<ShellSeams | undefined>;
  readonly feed: Accessor<FeedItems | undefined>;
  readonly standsOut?: ((settingId: string) => boolean) | undefined;
  readonly steadSpec: Accessor<SteadSpec | undefined>;
  readonly quiet: Accessor<QuietReason | undefined>;
  readonly companion: CompanionHost | undefined;
  readonly backdrop: Accessor<string>;
  readonly storage?: Pick<Storage, "getItem" | "setItem"> | undefined;
  say(line: string): void;
}

export interface SmallStead {
  readonly switchedOn: Accessor<boolean>;
  switchOnOrOff(): void;
  readonly shown: Accessor<boolean>;
  bounds(): PanelRect | undefined;
  // Where the panel can turn into the companion and back: the companion's way to the stead.
  readonly asTheStead: SteadBeside | undefined;
}

export const smallSteadStorageKey = "stead.small-stead";

const nowhere: SmallSteadPlaced = { shown: false, bounds: undefined, holdsKeyboard: false };

// The small stead, followed for as long as the workspace lives: it stands where the stead went
// when the stead goes behind his other work, and steps away when the stead comes in front.
export function followSmallStead(seams: SmallSteadSeams): SmallStead {
  const port = seams.port;
  const kept = keptChoices(seams.storage);
  const [switchedOn, setSwitchedOn] = createSignal(kept.read().on);
  const [large, setLarge] = createSignal(kept.read().large);
  const [longer, setLonger] = createSignal(false);
  const [beyond, setBeyond] = createSignal(0);
  const [longerBy, setLongerBy] = createSignal(0);
  const [placed, setPlaced] = createSignal<SmallSteadPlaced>(nowhere);
  const [panel, setPanel] = createSignal<PanelWindow>();
  const turn = createCompanionTurn({
    companion: seams.companion,
    stands: seams.stands,
    panelShown: () => placed().shown,
    kit: () => seams.steadSpec()?.kit,
    switchOn: () => setSwitchedOn(true),
    say: seams.say,
  });
  const stands = createMemo(() =>
    smallSteadStands({
      showing: smallSteadPicks.showing,
      switchedOn: switchedOn(),
      worksBehind: seams.worksBehind && port !== undefined,
      stands: seams.stands(),
      companionInItsPlace: turn.companionThere(),
      turnedInto: turn.turnedInto(),
    }),
  );
  createEffect(() => kept.write({ on: switchedOn(), large: large() }));

  const base = smallSteadSizes[smallSteadPicks.size];
  const rowsShown = (): number =>
    smallSteadRows.atRest +
    (large() ? smallSteadRows.moreWhenLarger : 0) +
    (longer() ? longerBy() : 0);
  const size = createMemo(() => {
    const by = large() ? smallSteadPicks.largerBy : 1;
    const row = smallSteadRows.height + smallSteadRows.gap;
    const grown = longer() ? longerBy() * row : 0;
    return { width: Math.round(base.width * by), height: Math.round(base.height * by) + grown };
  });

  if (port !== undefined) {
    onCleanup(port.onPlaced(setPlaced));
    let opening = false;
    createEffect(() => {
      if (!stands() || panel() !== undefined || opening || seams.resident() === undefined) return;
      opening = true;
      void openPanelWindow().then((opened) => {
        opening = false;
        if (opened === undefined) return;
        opened.realm.addEventListener("pagehide", () => setPanel(undefined), { once: true });
        setPanel(opened);
      });
    });
    createEffect(
      on([panel, stands, size, seams.backdrop], ([held, standing, wanted, backdrop]) => {
        if (held === undefined) return;
        if (!standing) setLonger(false);
        const turned = turn.takeTurnAsked();
        const fading = turned === undefined ? {} : { fadeMs: smallSteadTimes.turnsIntoMs };
        const place =
          turned?.inThePlaceOf === undefined ? {} : { inThePlaceOf: turned.inThePlaceOf };
        void port
          .stand({ shown: standing, ...wanted, backdrop, ...place, ...fading })
          .then(setPlaced);
      }),
    );
    createEffect(
      on(panel, (held) => {
        if (held === undefined) return;
        const dispose = render(
          () => (
            <Show when={seams.resident()} keyed>
              {(resident) => (
                <PanelInItsWindow
                  seams={seams}
                  port={port}
                  realm={held.realm}
                  resident={resident}
                  shown={stands}
                  placed={placed}
                  rowsShown={rowsShown}
                  longer={longer}
                  onLonger={() => {
                    if (!longer()) setLongerBy(Math.min(smallSteadRows.longerBy, beyond()));
                    setLonger((open) => !open);
                  }}
                  onBeyond={(count) => {
                    if (!longer()) setBeyond(count);
                  }}
                  onTwoSizes={() => {
                    setLonger(false);
                    setLarge((was) => !was);
                  }}
                  turn={turn}
                  large={large}
                  onOff={() => {
                    setSwitchedOn(false);
                    seams.say(smallSteadWords.off);
                  }}
                />
              )}
            </Show>
          ),
          held.body,
        );
        onCleanup(() => {
          dispose();
          held.close();
        });
      }),
    );
    const closeWithThePage = (): void => untrack(panel)?.close();
    window.addEventListener("pagehide", closeWithThePage);
    onCleanup(() => window.removeEventListener("pagehide", closeWithThePage));
  }

  return {
    switchedOn,
    switchOnOrOff: () => setSwitchedOn((on) => !on),
    shown: () => placed().shown,
    bounds: () => (placed().shown ? placed().bounds : undefined),
    asTheStead: port === undefined || !seams.worksBehind ? undefined : turn.asTheStead,
  };
}

interface PanelInItsWindowProps {
  readonly seams: SmallSteadSeams;
  readonly port: SmallSteadPort;
  readonly realm: Window;
  readonly resident: ShellSeams;
  readonly shown: Accessor<boolean>;
  readonly placed: Accessor<SmallSteadPlaced>;
  readonly rowsShown: Accessor<number>;
  readonly longer: Accessor<boolean>;
  readonly turn: CompanionTurn;
  readonly large: Accessor<boolean>;
  onLonger(): void;
  onBeyond(count: number): void;
  onTwoSizes(): void;
  onOff(): void;
}

function PanelInItsWindow(props: PanelInItsWindowProps) {
  return (
    <DrawBoundary part="The small panel">
      <PanelTownView {...props} />
    </DrawBoundary>
  );
}

function PanelTownView(props: PanelInItsWindowProps) {
  const town = createPanelTown({
    shell: props.resident,
    spec: props.seams.steadSpec,
    quiet: props.seams.quiet,
  });
  return <PanelOfATown {...props} town={town} />;
}

export function PanelOfATown(props: PanelInItsWindowProps & { readonly town: PanelTown }) {
  const { seams, port, realm, town } = props;
  const [controls, setControls] = createSignal<BlockWorldControls>();
  const [pointerOver, setPointerOver] = createSignal(false);
  const [chosen, setChosen] = createSignal<string>();
  const feed = seams.feed;
  // One view of the feed for the rows and the town, so a mark and its move come as the row enters.
  const shownHere = createMemo(() => feed()?.view());
  const work = enteredWork(shownHere);
  const markedOf = (creature: string): FeedItem | undefined =>
    markedWorkOf(work.items()).ofCreature.get(creature);
  const figureMoves = figureMovesOf(work);
  const view = followWhatMatters({
    feed: seams.feed,
    town,
    controls,
    chosen,
    pointerOver,
  });
  const [litUntil, setLitUntil] = createSignal(Date.now() + smallSteadTimes.litForMs);
  const [now, setNow] = createSignal(Date.now());
  const [selected, setSelected] = createSignal<PanelStop>();
  const holdsKeyboard = (): boolean => props.placed().holdsKeyboard;
  const needsHim = (): boolean => (feed()?.store.needingHim() ?? 0) > 0;

  const [spokenTo, setSpokenTo] = createSignal<ReadonlyMap<string, SpokenTo>>(new Map());
  const [heard, setHeard] = createSignal<{ readonly creature: string; readonly at: number }>();
  const [notSent, setNotSent] = createSignal<{
    readonly creature: string;
    readonly said: string;
  }>();
  const noLongerAwaited = (creature: string, spoken: SpokenTo): void => {
    if (spokenTo().get(creature) !== spoken) return;
    setSpokenTo(new Map([...spokenTo()].filter(([spoken]) => spoken !== creature)));
  };
  const conversationOf = async (creature: string): Promise<string | undefined> => {
    const known = town.world().creatures[creature]?.conversation;
    if (known !== undefined) return known;
    const detail = await props.resident.client.creature(creature);
    return detail === undefined || "refused" in detail ? undefined : detail.conversation;
  };
  const say = async (creature: string, text: string): Promise<void> => {
    const spoken = { was: standingOf(markedOf(creature)), at: Date.now() };
    setSpokenTo(new Map([...spokenTo(), [creature, spoken]]));
    setHeard({ creature, at: spoken.at });
    setNotSent(undefined);
    setTimeout(() => noLongerAwaited(creature, spoken), awaitedAtMostMs);
    const store = props.resident.store;
    const said = await sayTo(
      { conversationOf, prompt: (session, words, how) => store.prompt(session, words, how) },
      creature,
      text,
    );
    if (said.ok) return;
    noLongerAwaited(creature, spoken);
    talk.keep(creature, text);
    setNotSent({ creature, said: said.said });
    setTimeout(() => notSent()?.said === said.said && setNotSent(undefined), passingLineMs);
    seams.say(said.said);
  };
  const cast = createFeedCast({
    creatures: () => (props.resident.steadHome?.shell ?? props.resident).client.creatures(),
    nameOf: (creature) => props.resident.creatureNames?.nameOf(creature),
  });
  const colourOf = (creature: string): string | undefined => {
    const hue = cast.who(creature)?.hue;
    return hue === undefined ? undefined : `var(--kw-ramp-${hue})`;
  };
  const talk = createTalkLine({
    holdsKeyboard,
    keyboard: (hold) => void port.keyboard(hold),
    send: (creature, text) => void say(creature, text),
  });
  let line: HTMLInputElement | undefined;
  createEffect(() => {
    for (const [creature, spoken] of spokenTo())
      if (!stillAwaited(spoken, markedOf(creature))) noLongerAwaited(creature, spoken);
  });
  createEffect(
    on([holdsKeyboard, talk.at], ([holds, at]) => {
      if (holds && at !== undefined) line?.focus({ preventScroll: true });
    }),
  );
  const leftTheLine = (creature: string): void => {
    if (talk.at() !== creature) return;
    if (realm.document.hasFocus()) talk.close();
    else talk.lostTheKeyboard();
  };
  const figuresNow = createMemo((): FigureMoves => {
    const fromTheFeed = figureMoves();
    const listening = talk.at();
    const nodding = heard();
    const began = Date.now();
    return (now) => {
      const moving = new Map(fromTheFeed(now));
      const nod = nodding === undefined ? undefined : heardAt(now - nodding.at);
      if (nodding !== undefined && nod !== undefined) moving.set(nodding.creature, nod);
      if (listening !== undefined) moving.set(listening, listeningAt(now - began));
      return moving;
    };
  });
  const onThePanel = (creature: string): Rect | undefined => {
    const held = controls();
    const stage = realm.document
      .querySelector(".kw-small-stead-town .kw-stead-block")
      ?.getBoundingClientRect();
    const at = held?.figureOnStage(creature) ?? held?.onStage({ kind: "workshop", creature });
    if (at === undefined || stage === undefined) return undefined;
    return { ...at, x: at.x + stage.left, y: at.y + stage.top };
  };
  const seatAt = (creature: string): LineSeat | undefined => {
    const figure = onThePanel(creature);
    const band = realm.document.querySelector(".kw-small-stead-town")?.getBoundingClientRect();
    if (figure === undefined || band === undefined) return undefined;
    return seatOfTheLine(figure, { width: band.width, height: band.height });
  };

  const lightUp = (): void => {
    const until = Date.now() + smallSteadTimes.litForMs;
    setLitUntil(until);
    setNow(Date.now());
    setTimeout(() => setNow(Date.now()), smallSteadTimes.litForMs + 20);
  };
  createEffect(
    on(shownHere, (shown) => {
      if (shown === undefined) return;
      onCleanup(shown.onEnter((entered) => entered.some(({ why }) => why !== "line") && lightUp()));
    }),
  );
  createEffect(on(props.shown, (shown) => shown && lightUp(), { defer: true }));
  const dimmed = createMemo(() =>
    dimmedAt(now(), {
      pointerOver: pointerOver(),
      holdsKeyboard: holdsKeyboard(),
      needsHim: needsHim(),
      litUntil: litUntil(),
    }),
  );

  const onScreen = (rect: Rect | undefined): PanelRect | undefined => {
    const bounds = props.placed().bounds;
    if (rect === undefined || bounds === undefined) return undefined;
    return { x: bounds.x + rect.x, y: bounds.y + rect.y, width: rect.width, height: rect.height };
  };
  const wholePanel = (): PanelRect | undefined => props.placed().bounds;

  const pressInTheStead = pressedTheWayItIsToday({
    shell: props.resident,
    town,
    say: seams.say,
  });
  const press = (place: SteadPlace, rect: Rect | undefined): void => {
    const creature = creatureOf(place);
    if (creature !== undefined) setChosen(creature);
    const acts = feed()?.acts;
    const from = onScreen(rect) ?? wholePanel();
    if (acts === undefined || from === undefined) {
      void port.forward().then(() => pressInTheStead(place));
      return;
    }
    void pressInThePanel(
      place,
      { rect: from, rises: true, on: realm },
      { acts, forward: () => port.forward(), pressInTheStead, say: seams.say, talk: talkTo },
    );
  };
  const talkTo = (creature: string): void => {
    setChosen(creature);
    setNotSent(undefined);
    view.walkedTo(controls()?.figureOnStage(creature));
    talk.open(creature);
  };
  const whoIsSelected = (): string | undefined => {
    const stop = selected();
    const at = stop === undefined || stop === "forward" ? undefined : creatureOf(stop);
    return (
      at ??
      chosen() ??
      town
        .places()
        .map(creatureOf)
        .find((creature) => creature !== undefined)
    );
  };
  const rowKeys = createFeedKeys(() => {
    const holder = realm.document.activeElement;
    if (holder !== null && holder !== realm.document.body) (holder as HTMLElement).blur();
  });
  const comesFrom = (item: FeedItem): PagePoint | undefined => {
    const creature = item.creature;
    const held = controls();
    const stage = realm.document
      .querySelector(".kw-small-stead-town .kw-stead-block")
      ?.getBoundingClientRect();
    if (creature === null || held === undefined || stage === undefined) return undefined;
    const at = held.figureOnStage(creature) ?? held.onStage({ kind: "workshop", creature });
    if (at === undefined) return undefined;
    const { width, height } = held.stageSize();
    const within = (value: number, most: number): number => Math.min(Math.max(0, value), most);
    return {
      x: stage.left + within(at.x + at.width / 2, width),
      y: stage.top + within(at.y + at.height / 2, height),
    };
  };

  const stops = createMemo((): readonly PanelStop[] => [...town.places(), "forward"]);
  const walk = (by: number): void => {
    const all = stops();
    const at = all.findIndex((stop) => sameStop(stop, selected()));
    const next = all[at < 0 ? (by > 0 ? 0 : all.length - 1) : (at + by + all.length) % all.length];
    setSelected(next);
    if (next === undefined || next === "forward") return;
    const creature = creatureOf(next);
    if (creature !== undefined) setChosen(creature);
    view.walkedTo(controls()?.onStage(next));
  };
  const pressSelected = (): void => {
    const stop = selected();
    if (stop === "forward") void port.forward();
    else if (stop !== undefined) press(stop, controls()?.onStage(stop));
  };
  let opening = false;
  const openPalette = async (mode: PaletteMode): Promise<void> => {
    if (!seams.palette || opening || !props.shown() || talk.at() !== undefined) return;
    opening = true;
    try {
      await port.forward();
      seams.palette.open(mode);
    } catch {
      seams.say("Could not open the console. Try again from the tray.");
    } finally {
      opening = false;
    }
  };
  const keys = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.isComposing || talk.at() !== undefined) return;
    const mode = seams.palette?.shortcut(event);
    if (mode !== undefined) {
      event.preventDefault();
      if (!event.repeat) void openPalette(mode);
      return;
    }
    if (rowKeys.active()) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "F6" && feed()) {
      event.preventDefault();
      if (event.shiftKey) {
        const waiting = feed()?.acts.goToNeedingHim();
        if (waiting) rowKeys.enter(waiting.id);
      } else preview.enter();
      return;
    }
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const who = event.key === panelKeys.talk ? whoIsSelected() : undefined;
    if (who !== undefined) {
      event.preventDefault();
      talkTo(who);
    } else if (event.key === panelKeys.rows && feed() !== undefined) {
      event.preventDefault();
      preview.enter();
    } else if (step !== undefined || event.key === "Tab") {
      event.preventDefault();
      walk(event.key === "Tab" ? (event.shiftKey ? -1 : 1) : (step ?? 1));
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      pressSelected();
    } else if (event.key === "+" || event.key === "-") {
      event.preventDefault();
      props.onTwoSizes();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setSelected(undefined);
      void port.keyboard(false);
    } else if (event.key === panelKeys.companion) {
      event.preventDefault();
      void props.turn.intoTheCompanion();
    }
  };
  const openMenu = (at: { x: number; y: number }): void =>
    port.openMenu({
      ...at,
      companion: props.turn.companionCanFloat(),
      large: props.large(),
    });
  const preview = createFeedPreview({
    port,
    reader: props.resident,
    town: town.props,
    feed,
    view: shownHere,
    shown: props.shown,
    typing: () => talk.at() !== undefined,
    openCommands: seams.palette ? () => void openPalette("commands") : undefined,
    keys: rowKeys,
    size: props.rowsShown,
    from: () => {
      const rect = wholePanel();
      return rect ? { rect, on: realm } : undefined;
    },
    colors: () => {
      seams.backdrop();
      return paletteSourceOf(realm.document.documentElement);
    },
    portrait: (slug) => {
      const resident = town.world().creatures[slug];
      return {
        name: town.nameOf(slug),
        skin: resident?.skin,
        seed: resident?.seed,
        hue: cast.who(slug)?.hue ?? 1,
      };
    },
    say: seams.say,
  });
  onCleanup(
    port.onMenu((action) => {
      if (action === "forward") void port.forward();
      else if (action === "companion") void props.turn.intoTheCompanion();
      else if (action === "size") props.onTwoSizes();
      else if (
        action === "preview" ||
        action === "previewExplorer" ||
        action === "previewWorkspace"
      )
        preview.show(true, action !== "preview", action === "previewWorkspace");
      else if (action === "resultClosed" || action === "resultFailed")
        preview.resultEnded(action === "resultFailed");
      else if (action === "previewClosed" || action === "previewFailed") {
        preview.show(false);
        if (action === "previewFailed")
          seams.say("The feed window could not open. You can still use the small panel.");
      } else if (action === "off") props.onOff();
    }),
  );
  const navigate = (event: KeyboardEvent): void => {
    if (preview.handle(event)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  realm.document.addEventListener("keydown", navigate, true);
  onCleanup(() => realm.document.removeEventListener("keydown", navigate, true));
  realm.document.addEventListener("keydown", keys);
  onCleanup(() => realm.document.removeEventListener("keydown", keys));
  const menuUnderThePointer = (event: MouseEvent): void => {
    event.preventDefault();
    openMenu({ x: event.clientX, y: event.clientY });
  };
  realm.document.addEventListener("contextmenu", menuUnderThePointer);
  onCleanup(() => realm.document.removeEventListener("contextmenu", menuUnderThePointer));
  createEffect(
    on(holdsKeyboard, (holds) => {
      if (talk.at() !== undefined) return;
      const first = holds ? stops()[0] : undefined;
      setSelected(first);
      if (first !== undefined && first !== "forward") view.walkedTo(controls()?.onStage(first));
    }),
  );

  // The companion's global key: to the newest thing that needs him, stepping back through older
  // ones on a repeat; with nothing waiting, the keyboard to the panel, and again, the stead forward.
  const heardTheKey = (): void => {
    const acts = feed()?.acts;
    const waiting = acts?.goToNeedingHim();
    const from = wholePanel();
    if (acts !== undefined && waiting !== undefined && openable(waiting) && from !== undefined)
      void acts.press(waiting, { rect: from, on: realm });
    else if (!holdsKeyboard()) void port.keyboard(true);
    else void port.forward();
  };
  onCleanup(port.onKey(heardTheKey));

  return (
    <SmallSteadPanel
      town={town.props()}
      framing={view.framing()}
      figureMoves={figuresNow()}
      hidden={!props.shown() && !props.placed().shown}
      rowsShown={props.rowsShown()}
      dimmed={dimmed()}
      holdsKeyboard={holdsKeyboard() && talk.at() === undefined}
      selected={selected()}
      controls={controls()}
      rows={
        <PanelRows
          shell={props.resident}
          view={shownHere()}
          shown={props.rowsShown()}
          open={props.longer()}
          keys={rowKeys}
          viewport={preview.viewport()}
          chordsOf={panelFeedChords}
          onCount={props.onLonger}
          onMore={(count) => props.onBeyond(count)}
          standsOut={seams.standsOut}
          onScreen={onScreen}
          comesFrom={comesFrom}
          say={seams.say}
        />
      }
      overTown={
        <TownMarks
          work={work}
          controls={controls()}
          onReveal={view.reveal}
          calm={{
            asked: talk.at() === undefined && (pointerOver() || holdsKeyboard()),
            spokenTo: spokenTo(),
          }}
        />
      }
      line={
        <>
          <Show when={preview.editing() && talk.at() === undefined}>
            <label class="kw-feed-find">
              <svg
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                width="16"
                height="16"
                aria-hidden="true"
              >
                <circle cx="8" cy="8" r="5.5" />
                <path d="m12 12 5 5" />
              </svg>
              <input
                ref={(node) =>
                  queueMicrotask(() => {
                    if (node.isConnected && preview.editing()) {
                      node.focus({ preventScroll: true });
                      node.select();
                    }
                  })
                }
                type="text"
                aria-label="search feed"
                placeholder="search feed"
                autocomplete="off"
                spellcheck={false}
                maxLength={120}
                value={preview.query()}
                on:input={(event) => preview.type(event.currentTarget.value)}
                on:keydown={(event) => event.stopPropagation()}
                on:keyup={(event) => event.stopPropagation()}
                on:blur={preview.blur}
              />
              <KeyHint>esc</KeyHint>
            </label>
          </Show>
          <Show when={talk.at()} keyed>
            {(creature) => (
              <LineAtACreature
                creature={creature}
                name={town.nameOf(creature)}
                who={colourOf(creature)}
                talk={talk}
                seat={seatAt(creature)}
                held={(input) => {
                  line = input;
                }}
                onLeft={() => leftTheLine(creature)}
              />
            )}
          </Show>
          <Show when={talk.at() === undefined && notSent()}>
            {(note) => (
              <Show when={seatAt(note().creature)}>
                {(seat) => (
                  <p
                    class="kw-small-stead-not-sent"
                    role="status"
                    style={{
                      left: `${seat().left}px`,
                      top: `${seat().top}px`,
                      width: `${seat().width}px`,
                    }}
                  >
                    {note().said}
                  </p>
                )}
              </Show>
            )}
          </Show>
        </>
      }
      onControls={setControls}
      onPress={press}
      onDrag={(dx, dy) => port.drag({ dx, dy })}
      onDragEnd={() => port.dragEnd()}
      onTwoSizes={props.onTwoSizes}
      onForward={() => void port.forward()}
      onMenu={openMenu}
      onPointer={(over) => {
        setPointerOver(over);
        setNow(Date.now());
      }}
    />
  );
}

interface LineAtACreatureProps {
  readonly creature: string;
  readonly name: string;
  readonly who: string | undefined;
  readonly talk: TalkLine;
  readonly seat: LineSeat | undefined;
  held(input: HTMLInputElement): void;
  onLeft(): void;
}

function LineAtACreature(props: LineAtACreatureProps) {
  const seat = createMemo<LineSeat | undefined>((last) => props.seat ?? last);
  return (
    <Show when={seat() !== undefined}>
      <TalkLineView
        name={props.name}
        draft={props.talk.draftFor(props.creature)}
        who={props.who}
        tail={seat()?.tail}
        tailAt={seat()?.tailAt}
        style={{
          position: "absolute",
          "z-index": 5,
          left: `${seat()?.left ?? 0}px`,
          top: `${seat()?.top ?? 0}px`,
          width: `${seat()?.width ?? 0}px`,
        }}
        held={props.held}
        onTyped={props.talk.typed}
        onSend={props.talk.send}
        onClose={props.talk.close}
        onLeft={props.onLeft}
      />
    </Show>
  );
}

function creatureOf(place: SteadPlace): string | undefined {
  return place.kind === "workshop" || place.kind === "project" ? place.creature : undefined;
}

function sameStop(one: PanelStop | undefined, other: PanelStop | undefined): boolean {
  if (one === undefined || other === undefined) return false;
  if (one === "forward" || other === "forward") return one === other;
  return JSON.stringify(one) === JSON.stringify(other);
}

interface KeptChoices {
  readonly on: boolean;
  readonly large: boolean;
}

function keptChoices(storage: Pick<Storage, "getItem" | "setItem"> | undefined) {
  const fresh: KeptChoices = { on: true, large: false };
  return {
    read: (): KeptChoices => {
      try {
        const held = JSON.parse(storage?.getItem(smallSteadStorageKey) ?? "null") as unknown;
        if (typeof held !== "object" || held === null) return fresh;
        const { on, large } = held as Partial<KeptChoices>;
        return { on: on !== false, large: large === true };
      } catch {
        return fresh;
      }
    },
    write: (choices: KeptChoices): void => {
      try {
        storage?.setItem(smallSteadStorageKey, JSON.stringify(choices));
      } catch {
        return;
      }
    },
  };
}
