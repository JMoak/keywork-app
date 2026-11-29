import { clockWord } from "../../chrome/clock-word.ts";
import { KeyAct } from "../../chrome/key-act.tsx";
import { useProductProfile } from "../../chrome/product.ts";
import "../overview/overview.css";
import "./stead.css";
import type { ToolRun } from "@keywork-app/client";
import {
  CourtyardCapacityError,
  type CreatureReading,
  creatureReading,
  type HabitatState,
  heldAtThePorch,
  type ProjectQuestion,
  reconcileCourtyardOrder,
  skyAt,
  type Thread,
  type UpkeepQuestion,
} from "@keywork-app/habitat";
import {
  type Appearance,
  buildingOfTheCouncil,
  councilAt,
  councilStops,
  firstKit,
  type Hit,
  type Kit,
  kitNamed,
  kits,
  levelEye,
  type PorchMark,
  placeKey,
  raisedEye,
  samePlace,
} from "@keywork-app/habitat/block";
import type { DenyReason, SteadPlace } from "@keywork-app/protocol";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  on,
  onCleanup,
  onMount,
  Show,
  untrack,
} from "solid-js";
import { Dynamic } from "solid-js/web";
import { z } from "zod";
import { NeedsYouBubble as Bubble, NeedsYouAnswers } from "../../companion/bubble.tsx";
import { creatureSnapshot, defaultAnswers, threadOfAsk } from "../../companion/feed.ts";
import type { ChoreAccept, NeedsYouBubble } from "../../companion/port.ts";
import { bubbleShown } from "../../companion/snapshot.ts";
import { CompanionSwitchRow } from "../../companion/switch.tsx";
import { hostFetch } from "../../host/transport.ts";
import type { BindingSpec } from "../../keys/keymap.ts";
import type { Rect } from "../../layout/index.ts";
import { createOnboardingController } from "../../onboarding/controller.ts";
import { OnboardingOnTheStead, onboardingActionId } from "../../onboarding/index.tsx";
import { type AskChords, type AskPick, denialFor } from "../../page/ask-card.tsx";
import { type AnswerBy, admitsAnswer } from "../../page/ask-card-guard.ts";
import { readWhyKeys } from "../../page/ask-card-why.ts";
import { answerHeldAsk, askingRun, type HeldAsk } from "../../shell/answer-ask.ts";
import { useKeyboardScope } from "../../shell/keyboard-claim.ts";
import { modelsReadingOf } from "../../shell/models.ts";
import {
  choreAcceptedLine,
  failedSessionsAmong,
  heldChoresAmong,
  type NeedsYouItem,
  needYouCount,
  pendingAsksAmong,
} from "../../shell/needs-you.ts";
import { needsYouCount } from "../../shell/needs-you-ledger.ts";
import type { AwayNotice } from "../../shell/notifications.ts";
import { decidedAmong, overturnStanding } from "../../shell/overturn.ts";
import { choresOverFetch } from "../chores/port.ts";
import { projectNotOpenLine } from "../creature/copy.ts";
import { projectOf } from "../creature/ledger.ts";
import { ledgerSourceOf } from "../creature/ledger-book.ts";
import { EmptyState } from "../empty-state.tsx";
import { definitionOf, parsePaneSpec } from "../index.ts";
import { keepKeyboardHome } from "../keyboard-home.ts";
import {
  definePane,
  type KeyHints,
  noUseForIt,
  type PaneLocalAction,
  type PaneProps,
  type ShellSeams,
} from "../registry.ts";
import { AwayCard } from "./block/away-card.tsx";
import { BlockWorld, type BlockWorldControls, siteAt } from "./block/block-world.tsx";
import {
  createKeptDeliveries,
  type Delivery,
  deliverySeamsOf,
  followTheStorehouse,
} from "./block/deliveries.ts";
import { createFacing } from "./block/facing.ts";
import { createPartnerships, handoffSeamsOf } from "./block/handoffs.ts";
import { greenName, steadEarnedHeading } from "./block/honour-words.ts";
import { createSteadStanding, honourSeamsOf } from "./block/honours.ts";
import type { MapControls } from "./block/map-world.tsx";
import { followTheMill } from "./block/mills.ts";
import { createProjectSites, placeSeamsOf } from "./block/places.ts";
import { type Face, type Opening, openingAt, type Pressed, pressedOn } from "./block/press.ts";
import { createProjectOpener } from "./block/project-press.ts";
import { QuietCard, quietCardWidthPx, risingFrom } from "./block/quiet-card.tsx";
import { awayWords, noteHeading, quietActLabel, quietActSpoken } from "./block/quiet-words.ts";
import { noteHowItFaced } from "./block/rise-facing.ts";
import { workedLine } from "./block/site-card.tsx";
import { mapSpoken, onTheMap, parcelsOn, SteadMap } from "./block/stead-map.tsx";
import { StoreCard, storeWords } from "./block/store-card.tsx";
import { createTemperaments, temperamentSeamsOf } from "./block/temperaments.ts";
import { UpkeepCard, upkeepCardWidthPx } from "./block/upkeep-card.tsx";
import { createModelWaits, waitSeamsOf } from "./block/waits.ts";
import {
  acceptHint,
  acceptsOnly,
  askLine,
  bubbleLine,
  choreOpensHint,
  emptyStateLine,
  headLine,
  noAskHere,
  noThreadYet,
  nothingDecidedHere,
  nothingToAccept,
  opensWord,
  overturnHint,
  overturnsOnly,
  stateLabels,
  steadName,
  steadTitle,
  whatAreYouDoing,
} from "./copy.ts";
import { HomeOpening } from "./creature-home.tsx";
import { clockOffsetMinutes, createHabitatWorld, houseOffsetMinutes } from "./habitat.ts";
import { coatOf } from "./herd.ts";
import {
  type ProjectStore,
  projectStoreOf,
  type SteadHomeScope,
  shellForStead,
} from "./home-scope.ts";
import { watchSize } from "./painter.ts";
import { CreatureProjectControls } from "./project-controls.tsx";
import { followProjectQuestions } from "./project-questions.ts";
import {
  choreQuestion,
  createUpkeepQuestions,
  followUpkeepQuestions,
  upkeepSeamsOf,
} from "./upkeep-questions.ts";

const steadSpec = z.object({
  kind: z.literal(steadName),
  courtOrder: z
    .array(z.string().min(1).max(128))
    .max(4096)
    .optional()
    .describe("Keep each creature's plot where it was first raised as creatures leave and return."),
  lotOrder: z
    .record(z.string().min(1).max(128), z.array(z.string().min(1).max(1024)).max(4096))
    .optional()
    .describe("Keep each building on the spot of its lot where it was first raised."),
  kit: z
    .string()
    .min(1)
    .max(32)
    .optional()
    .describe("The building style and colours the keeper chose for the town."),
  light: z
    .enum(["night", "day", "clock"])
    .optional()
    .describe(
      "Draw the town by night, by day or by the house clock; unset, it follows the app theme.",
    ),
  eye: z
    .enum(["level", "raised"])
    .optional()
    .describe(
      "Where the keeper wants the eye to rest; unset, it rises once a street forms or a lot holds a building.",
    ),
  corners: z
    .boolean()
    .optional()
    .describe("Rest the turned town on its corners, two sides at once, instead of square on."),
  lands: z
    .object({
      order: z.array(z.string().min(1).max(128)).max(256),
      halls: z.array(z.string().min(1).max(128)).max(256),
    })
    .optional()
    .describe(
      "Keep each machine's land on the map where it first appeared, and where a hall stood.",
    ),
});

export type SteadSpec = z.output<typeof steadSpec>;

export const steadPane = definePane<SteadSpec>({
  kind: "stead",
  heading: "on the stead",
  spec: steadSpec,
  home: "main",
  attire: "house",
  subject: () => steadName,
  title: (_spec, shell) => steadTitle(waitingCount(shell.steadHome?.shell ?? shell)),
  emptyState: (keys) => emptyStateLine(keys.chord(onboardingActionId)),
  component: SteadPane,
  summon: {
    action: "stead.summon",
    chords: ["leader 0", "leader home"],
    help: "the stead: the ranch, every creature at a glance",
    command: {
      name: "stead",
      description: "open the stead, the ranch where the creatures work",
      aliases: ["ranch", "habitat"],
    },
    spec: () => ({ kind: "stead" }),
  },
  localActions: {
    "stead.down": steadAction(["j", "down"], "next place", "stead-down", "move to the next place"),
    "stead.up": steadAction(
      ["k", "up"],
      "previous place",
      "stead-up",
      "move to the previous place",
    ),
    "stead.open": steadAction(
      "enter",
      "open what the place holds",
      "stead-open",
      "open what the place under the cursor holds: a creature's thread, the porch's asks, the parcels or the mills",
    ),
    "stead.turn-left": steadAction(
      "left",
      "turn the stead a quarter to the left",
      "stead-turn-left",
      "turn the stead a quarter turn to the left to see its next side",
    ),
    "stead.turn-right": steadAction(
      "right",
      "turn the stead a quarter to the right",
      "stead-turn-right",
      "turn the stead a quarter turn to the right to see its next side",
    ),
    "stead.map": steadAction(
      "m",
      "step back to the map of your machines, or into the town again",
      "stead-map",
      "step back to the map, where each of your machines is a piece of land, or step into the town again",
    ),
    "stead.style": steadAction(
      "t",
      "the town's next building style",
      "stead-style",
      "build the town in its next style: Deco Silver, Deco Rose, Neon, Lantern or Terrace",
    ),
    "stead.light": steadAction(
      "l",
      "the town by night, by day, by the clock or as the app is themed",
      "stead-light",
      "draw the town by night, by day, by the house clock, or as the app theme has it",
    ),
    "stead.back": steadAction(
      "escape",
      "put away the card that is open on the stead",
      "stead-back",
      "put away the card open on the stead: quiet, the note on the porch or what was delivered",
    ),
    "stead.quiet": steadAction(
      "q",
      "quiet: the bell's setting",
      "stead-quiet",
      "set quiet now, or the hours that are quiet every day",
    ),
    "stead.note": steadAction(
      "a",
      "read the note on the porch: what waited while you were away",
      "stead-note",
      "read the note on the porch, the list of what waited while you were away",
    ),
    "stead.approve": steadAction(
      "y",
      "approve the porch ask once",
      "stead-approve",
      "approve the ask at the porch this one time",
    ),
    "stead.once": steadAction(
      "o",
      "approve the porch ask once",
      "stead-approve-once",
      "approve the ask at the porch this one time",
    ),
    "stead.session": steadAction(
      "s",
      "approve the porch ask for its session",
      "stead-approve-session",
      "approve the ask at the porch and its rules for the session",
    ),
    "stead.workspace": steadAction(
      "w",
      "approve the porch ask for this workspace",
      "stead-approve-workspace",
      "approve the ask at the porch and its rules for this workspace",
    ),
    "stead.deny": steadAction(
      "n",
      "deny the porch ask · then u unsafe, n not now, o other",
      "stead-deny",
      "deny the ask at the porch; the next key says why: unsafe, not now or other",
    ),
    "stead.overturn": steadAction(
      "x",
      "overturn the decision made for you at the porch",
      "stead-overturn",
      "overturn the call a promoted class decided in your name; the class waits for you again",
    ),
  },
  lifecycle: (_view, shell) =>
    waitingCount(shell) > 0 ? "needs-you" : anyWorking(shell) ? "working" : "idle",
});

export const bubbleWidthPx = 240;
export const steadAt = "stead.at";

export const faceWords: Readonly<Record<Face, string>> = {
  door: "Conversation",
  bench: "Running thread",
  shelf: "Delivered",
  board: "Chores",
};

export const lights = [undefined, "night", "day", "clock"] as const;

export function lightAt(
  chosen: SteadSpec["light"],
  now: number,
  offsetMinutes: number,
): Appearance | undefined {
  if (chosen !== "clock") return chosen;
  const phase = skyAt(now, offsetMinutes).phase;
  return phase === "day" || phase === "dawn" ? "day" : "night";
}

export function steadKeys(keys: KeyHints): AskChords {
  return {
    approve: keys.chord("stead.approve"),
    once: keys.chord("stead.once"),
    session: keys.chord("stead.session"),
    workspace: keys.chord("stead.workspace"),
    deny: keys.chord("stead.deny"),
  };
}

export type Porch =
  | ThreadAtThePorch
  | QuestionAtThePorch
  | UpkeepAtThePorch
  | ChoreAtThePorch
  | DecidedAtThePorch;

export interface Waiter {
  readonly slug: string;
  readonly name: string;
}

export interface ThreadAtThePorch {
  readonly kind: "thread";
  readonly waiter: Waiter;
  readonly thread: Thread;
  readonly callId: string | undefined;
}

export interface QuestionAtThePorch {
  readonly kind: "question";
  readonly waiter: Waiter;
  readonly question: ProjectQuestion;
}

export interface UpkeepAtThePorch {
  readonly kind: "upkeep";
  readonly waiter: Waiter;
  readonly asked: UpkeepQuestion;
}

export interface ChoreAtThePorch {
  readonly kind: "chore";
  readonly waiter: Waiter;
  readonly bubble: NeedsYouBubble;
}

export interface DecidedAtThePorch {
  readonly kind: "decided";
  readonly waiter: Waiter;
  readonly bubble: NeedsYouBubble;
  readonly recordId: string;
  readonly threadId: string;
}

export function porchOf(world: HabitatState, now: number): Porch | undefined {
  for (const slug of Object.keys(world.creatures).sort()) {
    const reading = heldAtThePorch(creatureReading(world, slug, now), world, slug);
    if (reading.state !== "porch") continue;
    const waiter = { slug, name: world.creatures[slug]?.name ?? slug };
    const standing = standingAtThePorch(world, waiter, reading, now);
    if (standing !== undefined) return standing;
  }
  return undefined;
}

export function placesInOrder(
  world: HabitatState,
  order: readonly string[],
  projects: Readonly<Record<string, readonly { readonly id: string }[]>>,
): SteadPlace[] {
  const workshops = order.flatMap((slug): SteadPlace[] => {
    const creature = world.creatures[slug];
    if (creature === undefined || creature.workshop.boardedAt !== undefined) return [];
    return [
      { kind: "workshop", creature: slug },
      ...(projects[slug] ?? []).map(
        (site): SteadPlace => ({ kind: "project", creature: slug, directory: site.id }),
      ),
    ];
  });
  const mill: SteadPlace[] = Object.keys(world.mills).length > 0 ? [{ kind: "mill" }] : [];
  return [...workshops, { kind: "porch" }, { kind: "store" }, ...mill];
}

const answerPicks: Readonly<Record<string, AskPick>> = {
  "stead.approve": "approve",
  "stead.once": "once",
  "stead.session": "session",
  "stead.workspace": "workspace",
  "stead.deny": "deny",
};

function SteadPane(props: PaneProps<SteadSpec>) {
  onMount(() => props.shell.prepareSteadHome?.());
  return (
    <Show
      when={props.shell.steadHome}
      keyed
      fallback={
        <Show when={props.shell.prepareSteadHome !== undefined} fallback={<Stead {...props} />}>
          <HomeOpening shell={props.shell} class="kw-ov kw-stead" />
        </Show>
      }
    >
      {(scope) => <ConnectedStead {...props} scope={scope} />}
    </Show>
  );
}

function ConnectedStead(props: PaneProps<SteadSpec> & { readonly scope: SteadHomeScope }) {
  const shell = { ...shellForStead(props.shell, props.scope), rebind: props.shell.rebind };
  const pane = createMemo(() => parsePaneSpec(props.scope.presentedPane?.()));
  return (
    <Show when={pane()} keyed fallback={<Stead {...props} shell={shell} />}>
      {(spec) => (
        <div class="kw-stead-presented" data-keywork-pane-kind={spec.kind} data-native-activation>
          <button type="button" class="kw-stead-back" onClick={() => props.scope.dismissPane?.()}>
            <span aria-hidden="true">‹ </span>Back to creatures
          </button>
          <Dynamic
            component={definitionOf(spec.kind).component}
            id={props.id}
            spec={spec}
            focused={props.focused}
            shell={shell}
            onAction={props.onAction}
          />
        </div>
      )}
    </Show>
  );
}

function Stead(props: PaneProps<SteadSpec>) {
  const keyboard = useKeyboardScope();
  const profile = useProductProfile();
  const onboarding = props.shell.onboarding ?? createOnboardingController();
  let root: HTMLElement | undefined;
  keepKeyboardHome(
    () => onboarding.card() ?? root,
    () => props.focused,
  );
  const houseOffset = houseOffsetMinutes();
  const offsetMinutes = clockOffsetMinutes();
  const habitat = createHabitatWorld({
    rows: () => props.shell.store.state.summaries,
    bots: () => props.shell.store.surfaces.state.bots,
    currentSession: () => props.shell.currentSession(),
    asks: () => pendingAsksAmong(waitingIn(props.shell)),
    chores: () => heldChoresAmong(waitingIn(props.shell)),
    decided: () => decidedAmong(waitingIn(props.shell)),
    failed: () => failedSessionsAmong(waitingIn(props.shell)),
    routines: (creature) => props.shell.client.routines(creature),
    creatures: () => props.shell.client.creatures(),
    feed: props.shell.feed,
    now: Date.now,
    offsetMinutes: houseOffset,
  });
  followProjectQuestions(habitat, ledgerSourceOf(props.shell));
  const world = habitat.state;
  const upkeep = createUpkeepQuestions(upkeepSeamsOf(props.shell), () =>
    Object.keys(world().creatures),
  );
  followUpkeepQuestions(habitat, upkeep);
  const [preference, setPreference] = createSignal(props.spec);
  createEffect(
    on(
      () => props.spec,
      (bound) => {
        const kept = { ...preference(), ...bound };
        setPreference(kept);
        if (!samePreferences(kept, bound)) props.shell.rebind(props.id, kept);
      },
      { defer: true },
    ),
  );
  const remember = (change: Partial<SteadSpec>): void => {
    setPreference((held) => ({ ...held, ...change }));
    props.shell.rebind(props.id, preference());
  };
  const order = createMemo(() => storedOrder(world(), preference().courtOrder ?? []));
  createEffect(
    on(order, (held) => {
      const stored = preference().courtOrder ?? [];
      if (held !== stored && held.length > 0) remember({ courtOrder: [...held] });
    }),
  );
  const sites = createProjectSites(placeSeamsOf(props.shell), {
    stored: () => preference().lotOrder,
    keep: (lotOrder) => remember({ lotOrder }),
  });
  const partnerships = createPartnerships(handoffSeamsOf(props.shell));
  const standing = createSteadStanding(
    { ...honourSeamsOf(props.shell), covered: () => onboarding.active() !== undefined },
    (slug) => world().creatures[slug]?.name ?? slug,
  );
  const temperaments = createTemperaments(temperamentSeamsOf(props.shell));
  const waiting = createModelWaits(waitSeamsOf(props.shell));
  followTheMill(habitat, modelsReadingOf(props.shell), waiting);
  const kit = createMemo((): Kit => kitNamed(preference().kit ?? "") ?? firstKit);
  const [controls, setControls] = createSignal<BlockWorldControls>();
  const [mapShown, setMapShown] = createSignal(false);
  const [mapControls, setMapControls] = createSignal<MapControls>();
  const toggleMap = (): void => (mapShown() ? mapControls()?.stepIn() : void setMapShown(true));
  const [cursor, setCursor] = createSignal<SteadPlace>();
  const [hovered, setHovered] = createSignal(false);
  const [notice, setNotice] = createSignal<string>();
  const [wording, setWording] = createSignal<string>();
  const notifications = props.shell.notifications;
  const quiet = () => notifications?.quiet() ?? null;
  const away = () => notifications?.away();
  const [porchCard, setPorchCard] = createSignal<"quiet" | "away" | "store">();
  const kept = createKeptDeliveries(deliverySeamsOf(props.shell), () =>
    props.shell.currentSession(),
  );
  followTheStorehouse(habitat, kept);
  const showDelivered = (): void => {
    if (porchCard() === "store") closePorchCard();
    else if (kept.storehouse().deliveries.length === 0) setNotice(storeWords.nothingYet);
    else setPorchCard("store");
  };
  const openDelivery = (delivery: Delivery): void => {
    const { session, project, directory } = delivery;
    const scope = props.shell.steadHome;
    setPorchCard(undefined);
    kept.opened(delivery);
    if (session === null) setNotice(noThreadYet(nameOf(delivery.creature)));
    else if (project === null) setOut(conversation(session), { kind: "store" });
    else if (projectStoreOf(scope, project) === undefined)
      setNotice(projectNotOpenLine(projectOf(directory)));
    else scope?.openSession({ workspace: project, session });
  };
  const nameOf = (slug: string | undefined): string =>
    slug === undefined ? "" : (world().creatures[slug]?.name ?? slug);
  const deliveredWhere = (delivery: Delivery): string | undefined =>
    delivery.project === null ? undefined : projectOf(delivery.directory);
  const closePorchCard = (): void => {
    setPorchCard(undefined);
    keyboard?.returnHome();
  };
  const toggleQuietCard = (): void => {
    if (porchCard() === "quiet") closePorchCard();
    else if (notifications?.settings() === undefined) setNotice(quietNotRead);
    else setPorchCard("quiet");
  };
  const noteSpoken = (): string => noteHeading(away() ?? { quietEnded: false });
  const openNote = (): void => {
    if (away() !== undefined) setPorchCard("away");
  };
  createEffect(() => {
    if (porchCard() === "away" && away() === undefined) closePorchCard();
  });
  const opensProject = createProjectOpener(props.shell, setNotice, sites);
  const facing = createFacing({
    board: props.shell.steadPlaces,
    controls,
    world,
    root: () => root,
    say: setNotice,
  });

  const places = createMemo(() => [
    ...placesInOrder(world(), order(), sites()),
    ...standing.places(),
    ...councilStops(sites()),
  ]);
  const pointed = (): SteadPlace | undefined => cursor() ?? places()[0];
  const meetsItsCreature = (): boolean =>
    profile.id === "stead" && props.shell.steadHome !== undefined;
  const residents = () => Object.values(world().creatures);
  const keys = createMemo(() => steadKeys(props.shell.keys));
  const now = minuteClock();
  const porch = createMemo(() => porchOf(world(), now()));
  const answeredIn = (): ProjectStore | undefined => {
    const standing = porch();
    return standing?.kind === "question"
      ? projectStoreOf(props.shell.steadHome, standing.question.project)
      : props.shell.store;
  };
  const heldAsk = (): HeldAsk | undefined => {
    const standing = porch();
    if (standing?.kind === "question") {
      const { session, callId } = standing.question;
      return answeredIn() === undefined ? undefined : { sessionId: session, callId };
    }
    return standing?.kind !== "thread" || standing.callId === undefined
      ? undefined
      : { sessionId: standing.thread.id, callId: standing.callId };
  };
  const wordingHere = (): boolean => wording() !== undefined && wording() === heldAsk()?.callId;
  const overturnKey = (): string => props.shell.keys.chord("stead.overturn");
  const cursorLeavesThePorch = (): boolean => {
    const held = cursor();
    return held !== undefined && held.kind !== "porch";
  };
  const keyToTheChore = (): string | undefined =>
    cursorLeavesThePorch() ? undefined : props.shell.keys.chord("stead.open");
  const footLine = (): string | undefined => {
    if (standing.said() !== undefined) return standing.said();
    if (notice() !== undefined) return notice();
    const waiting = porch();
    if (waiting?.kind === "upkeep") return undefined;
    if (waiting?.kind === "chore") {
      return waiting.bubble.accept === undefined
        ? choreOpensHint(keyToTheChore())
        : acceptHint(keys().approve);
    }
    return waiting?.kind === "decided"
      ? overturnHint(overturnKey(), props.shell.keys.chord("stead.open"))
      : undefined;
  };
  const askedOnTheLine = (): ThreadAtThePorch | QuestionAtThePorch | undefined => {
    const standing = porch();
    const asking = notice() === undefined && heldAsk() !== undefined && !wordingHere();
    return asking && (standing?.kind === "thread" || standing?.kind === "question")
      ? standing
      : undefined;
  };

  const setOut = (opening: Opening, place: SteadPlace): void => {
    if (opening.kind === "delivered") {
      showDelivered();
      return;
    }
    if (opening.kind === "notice") {
      setNotice(opening.line);
      return;
    }
    setNotice(undefined);
    const spec = opening.spec;
    if (props.shell.setOut !== undefined) props.shell.setOut(spec, place);
    else if (spec.kind === "conversation" && spec.sessionId !== undefined)
      props.shell.sessions.openSession(spec.sessionId);
    else props.shell.openPane(spec);
  };
  const press = (pressed: Pressed): void => {
    if (porchCard() !== undefined && pressed.place.kind !== "store") setPorchCard(undefined);
    setCursor(pressed.place);
    noteHowItFaced(pressed.place, world(), controls()?.seen);
    const place = buildingOfTheCouncil(pressed.place, sites());
    if (councilAt(place) !== undefined) return;
    const onItsBuilding = { ...pressed, place };
    const openHere = (): void =>
      setOut(openingAt(onItsBuilding, world(), props.shell.workspace), place);
    if (!opensProject(onItsBuilding, openHere)) openHere();
  };
  createEffect(() => {
    const scope = props.shell.steadHome;
    const waiting = scope?.pressWhenOpen?.();
    if (waiting === undefined || waiting.place.kind !== "project") return;
    const bound = siteAt(sites(), waiting.place)?.bound;
    if (bound === undefined || scope?.activeProject()?.workspace !== bound.project) return;
    waiting.done();
    untrack(() => press({ place: waiting.place, face: undefined }));
  });
  const pick = (hit: Hit): void => {
    const pressed = pressedOn(hit);
    if (hit.meaning === "bell") toggleQuietCard();
    else if (hit.meaning === "note") openNote();
    else if (pressed !== undefined) press(pressed);
  };
  const opensWaited = (waited: AwayNotice): (() => void) | undefined => {
    if (waited.workspace !== props.shell.workspace) return opensInItsProject(waited);
    const porchPlace: SteadPlace = { kind: "porch" };
    const { about } = waited;
    if (about.kind === "question") return () => lookAtThePorch();
    if (about.kind === "inbox") return () => props.shell.openPane({ kind: "memory" });
    if (about.kind === "ask") {
      const session = waited.session;
      return session === null ? undefined : () => setOut(conversation(session), porchPlace);
    }
    const creature = waited.creature ?? undefined;
    return () =>
      setOut({ kind: "pane", spec: { kind: "chores", ...(creature && { creature }) } }, porchPlace);
  };
  const opensInItsProject = (waited: AwayNotice): (() => void) | undefined => {
    const scope = props.shell.steadHome;
    const open = scope?.activeProject();
    const there = open?.shell;
    if (open === undefined || there === undefined || there.workspace !== waited.workspace)
      return undefined;
    const { about, session } = waited;
    if (about.kind === "inbox") return () => there.openPane({ kind: "memory" });
    if (about.kind === "chore" || about.kind === "run")
      return () => there.openPane({ kind: "chores" });
    return session === null
      ? undefined
      : () => scope?.openSession({ workspace: open.workspace, session });
  };
  const lookAtThePorch = (): void => {
    const place: SteadPlace = { kind: "porch" };
    closePorchCard();
    setCursor(place);
    controls()?.face(place);
  };
  const step = (by: number): void => {
    const all = places();
    if (all.length === 0) return;
    const held = cursor();
    const at = held === undefined ? -1 : all.findIndex((place) => samePlace(place, held));
    const next = at < 0 ? (by > 0 ? 0 : all.length - 1) : (at + by + all.length) % all.length;
    setNotice(undefined);
    setCursor(all[next]);
  };

  const openPorch = (standing: Porch): void => {
    const place: SteadPlace = { kind: "porch" };
    if (standing.kind === "upkeep") openWhatWaits(standing);
    else if (standing.kind === "chore") setOut({ kind: "pane", spec: { kind: "chores" } }, place);
    else if (standing.kind === "decided") setOut(conversation(standing.threadId), place);
    else if (standing.kind === "question") openWhereAsked(standing.question);
    else setOut(conversation(standing.thread.id), place);
  };
  const askedInFull = (standing: UpkeepAtThePorch) =>
    upkeep.asked().find((question) => question.id === standing.asked.id);
  const openWhatWaits = (standing: UpkeepAtThePorch): void => {
    const place: SteadPlace = { kind: "porch" };
    const creature = standing.waiter.slug;
    const talks = world().creatures[creature]?.conversation;
    if ((askedInFull(standing)?.about.chores.length ?? 0) > 0 || talks === undefined)
      setOut({ kind: "pane", spec: { kind: "chores", creature } }, place);
    else setOut(conversation(talks), place);
  };
  const openWhereAsked = (question: ProjectQuestion): void => {
    const scope = props.shell.steadHome;
    const { project, session } = question;
    if (session === undefined || projectStoreOf(scope, project) === undefined)
      setNotice(notOpenFor(question));
    else scope?.openSession({ workspace: project, session });
  };
  const overturn = (): void => {
    const standing = porch();
    if (standing?.kind !== "decided") {
      setNotice(nothingDecidedHere);
      return;
    }
    void overturnStanding(props.shell.client, props.shell.needsYou?.queue, standing.recordId).then(
      (line) => setNotice(line),
    );
  };
  const acceptGrants = (accept: ChoreAccept): void => {
    void acceptHeldChore(props.shell, accept).then((line) => setNotice(line));
  };
  const answer = (pick: AskPick, by: AnswerBy, reason?: DenyReason, note?: string): void => {
    const standing = porch();
    if (standing?.kind === "upkeep") {
      setNotice(answersByNumber);
      return;
    }
    if (standing?.kind === "decided") {
      setNotice(overturnsOnly(overturnKey()));
      return;
    }
    if (standing?.kind === "chore") {
      const accept = standing.bubble.accept;
      if (accept === undefined) setNotice(nothingToAccept(keyToTheChore()));
      else if (pick !== "approve" && pick !== "once") setNotice(acceptsOnly(keys().approve));
      else if (admitsAnswer(by)) acceptGrants(accept);
      return;
    }
    const held = heldAsk();
    const store = answeredIn();
    if (held === undefined || store === undefined) {
      setNotice(standing?.kind === "question" ? notOpenFor(standing.question) : noAskHere);
      return;
    }
    const answering = { store, approveKey: keys().approve };
    void answerHeldAsk(answering, held, pick, by, reason, note).then((line) => setNotice(line));
  };
  const giveReason = (reason: DenyReason, by: AnswerBy): void => {
    if (reason !== "other") answer("deny", by, reason);
    else if (admitsAnswer(by)) setWording(heldAsk()?.callId);
  };
  const sendWords = (note: string): void => {
    setWording(undefined);
    const denial = denialFor("other", note);
    answer("deny", "words", denial.reason, denial.note);
    keyboard?.returnHome();
  };
  readWhyKeys(
    () => root,
    () => (props.focused && !wordingHere() ? heldAsk()?.callId : undefined),
    (reason) => giveReason(reason, "key"),
  );
  const nextStyle = (): void => remember({ kit: after(kits, kit()).id });
  const nextLight = (): void => remember({ light: after(lights, preference().light) });

  const at = (slug: string | undefined): void => {
    if (slug === undefined || slug === "") return void setCursor(undefined);
    const creature = world().creatures[slug];
    if (creature === undefined || creature.workshop.boardedAt !== undefined) return;
    const place: SteadPlace = { kind: "workshop", creature: slug };
    setNotice(undefined);
    setCursor(place);
    controls()?.face(place);
  };

  props.onAction((action, argument) => {
    facing.touched();
    if (onboarding.take(action)) return;
    if (action === steadAt) return at(argument);
    if (action === "stead.back") return porchCard() === undefined ? noUseForIt : closePorchCard();
    if (action === "stead.map") return toggleMap();
    if (mapShown() && onTheMap(action, mapControls())) return;
    const asked = answerPicks[action];
    if (asked !== undefined) return answer(asked, "key");
    switch (action) {
      case "stead.quiet":
        return toggleQuietCard();
      case "stead.note":
        return openNote();
      case "stead.overturn":
        return overturn();
      case "stead.turn-left":
        return controls()?.turn(-1);
      case "stead.turn-right":
        return controls()?.turn(1);
      case "stead.style":
        return nextStyle();
      case "stead.light":
        return nextLight();
      case "stead.down":
        return step(1);
      case "stead.up":
        return step(-1);
      case "stead.open": {
        const waiting = porch();
        if ((waiting?.kind === "chore" || waiting?.kind === "upkeep") && !cursorLeavesThePorch())
          return openPorch(waiting);
        const place = pointed();
        if (place !== undefined) press({ place, face: undefined });
        return;
      }
    }
  });
  const porchCall = createMemo(() => heldAsk()?.callId);
  createEffect(
    on(porchCall, (callId) => {
      const session = heldAsk()?.sessionId;
      if (callId !== undefined && session !== undefined) void answeredIn()?.open(session);
    }),
  );

  const askedOfNoChore = (): number => {
    const held = heldChoresAmong(waitingIn(props.shell));
    const counted = held.map((need) =>
      choreQuestion(upkeep.asked(), need.creature, need.routineId),
    );
    return upkeep.asked().filter((question) => !counted.includes(question)).length;
  };
  const needYou = (): number =>
    waitingCount(props.shell) + Object.keys(world().porch.questions).length + askedOfNoChore();
  const working = createMemo(
    () =>
      residents().filter(
        (resident) =>
          creatureSnapshot(
            world(),
            { slug: resident.slug, name: resident.name, hueStop: undefined },
            now(),
          ).state === "working",
      ).length,
  );
  const head = (): string =>
    headLine({
      creatures: residents().length,
      needYou: needYou(),
      working: working(),
      phase: skyAt(now(), houseOffset).phase,
      clock: clockWord(now(), offsetMinutes),
      floating: residents().find((resident) => resident.slug === props.shell.companion?.floating())
        ?.name,
    });
  const bubbleRun = (): ToolRun | undefined => {
    const held = heldAsk();
    const store = answeredIn();
    return held === undefined || store === undefined
      ? undefined
      : askingRun(store.projection(held.sessionId), held.callId);
  };
  const bubbleAt = (standing: Exclude<Porch, UpkeepAtThePorch>): NeedsYouBubble => {
    if (standing.kind !== "question") return porchBubble(standing);
    return questionBubble(standing, { open: answeredIn() !== undefined, run: bubbleRun() });
  };
  const [refusedAt, setRefusedAt] = createSignal<Readonly<Record<string, string | undefined>>>({});
  const upkeepAtThePorch = () => {
    const standing = porch();
    const question = standing?.kind === "upkeep" ? askedInFull(standing) : undefined;
    return standing?.kind !== "upkeep" || question === undefined
      ? undefined
      : { waiter: standing.waiter, question };
  };
  const bubbleAtThePorch = (): Exclude<Porch, UpkeepAtThePorch> | undefined => {
    const standing = porch();
    return standing?.kind === "upkeep" ? undefined : standing;
  };
  const workshopCreature = (): string | undefined => {
    const place = pointed();
    return place?.kind === "workshop" || place?.kind === "project" ? place.creature : undefined;
  };
  const currentCreature = () => world().creatures[workshopCreature() ?? ""] ?? residents()[0];
  const cursorRect = (): Rect | undefined => {
    const place = cursor();
    return place === undefined || !props.focused ? undefined : controls()?.onStage(place);
  };
  const [siteCardYields, setSiteCardYields] = createSignal(false);
  const workedInTheBar = (place: SteadPlace): string | undefined => {
    const site = siteCardYields() ? siteAt(sites(), place) : undefined;
    return site === undefined ? undefined : workedLine(site, now());
  };
  const [porchBox, setPorchBox] = createSignal<Rect | undefined>(undefined, { equals: sameBox });
  const boxAtThePorch = (seat: HTMLElement): void => {
    const measure = (): void => {
      const card = seat.firstElementChild as HTMLElement | null;
      if (card !== null) setPorchBox(boxWithin(seat, card));
    };
    onMount(() => {
      const card = seat.firstElementChild;
      if (card !== null) onCleanup(watchSize(card, measure));
    });
    createEffect(() => {
      controls()?.stageSize();
      measure();
    });
    onCleanup(() => setPorchBox(undefined));
  };
  const keptClear = createMemo((): readonly Rect[] => {
    const figure = controls()?.figureOnStage(porch()?.waiter.slug ?? "");
    return [porchBox(), figure].filter((rect) => rect !== undefined);
  });

  return (
    <section
      class="kw-ov kw-stead"
      aria-label="stead"
      tabIndex={-1}
      ref={root}
      data-hit={hovered() ? "" : undefined}
    >
      <div class="kw-ov-head">
        <span class="kw-ov-head-lead">{head()}</span>
        <span class="kw-stead-looks" data-native-activation>
          <KeyAct
            label={mapShown() ? "the town" : "the map"}
            chord={props.shell.keys.chord("stead.map")}
            spoken={mapSpoken(mapShown())}
            onPress={toggleMap}
          />
          <Show when={notifications?.settings()}>
            <KeyAct
              label={quietActLabel(quiet(), offsetMinutes)}
              chord={props.shell.keys.chord("stead.quiet")}
              spoken={quietActSpoken(quiet(), offsetMinutes)}
              pressed={porchCard() === "quiet"}
              onPress={toggleQuietCard}
            />
          </Show>
          <Show when={away()}>
            <KeyAct
              label={awayWords.note}
              chord={props.shell.keys.chord("stead.note")}
              spoken={noteSpoken()}
              pressed={porchCard() === "away"}
              onPress={openNote}
            />
          </Show>
          <KeyAct
            label={kit().name}
            chord={props.shell.keys.chord("stead.style")}
            spoken={styleSpoken(kit().name)}
            onPress={nextStyle}
          />
          <KeyAct
            label={lightWords[preference().light ?? "theme"]}
            chord={props.shell.keys.chord("stead.light")}
            spoken={lightSpoken(preference().light)}
            onPress={nextLight}
          />
        </span>
      </div>
      <CompanionSwitchRow
        switch={props.shell.companion?.toggle()}
        creatures={residents().length}
        chord={props.shell.keys.chord("companion.toggle")}
      />
      <BlockWorld
        world={world()}
        focused={props.focused}
        hidden={mapShown()}
        kit={kit()}
        holding={onboarding.active() !== undefined}
        light={lightAt(preference().light, now(), houseOffset)}
        eye={eyeOf(preference().eye)}
        corners={preference().corners}
        order={order()}
        projects={sites()}
        partnerships={partnerships()}
        standing={standing}
        temperaments={temperaments()}
        waiting={waiting()}
        quiet={quiet()?.reason}
        note={away() !== undefined}
        board={props.shell.steadPlaces}
        held={cursor()}
        keepClear={keptClear()}
        onSiteCardYield={setSiteCardYields}
        onPick={pick}
        onHover={(hit) => setHovered(hit !== undefined)}
        onControls={setControls}
      >
        <Show when={cursorRect()}>
          {(rect) => (
            <span
              class="kw-stead-cursor"
              data-place={keyOf(cursor())}
              aria-hidden="true"
              style={{
                left: `${rect().x - 3}px`,
                top: `${rect().y - 3}px`,
                width: `${rect().width + 6}px`,
                height: `${rect().height + 6}px`,
                ...inkOf(cursor(), world()),
              }}
            />
          )}
        </Show>
        <Show when={upkeepAtThePorch()}>
          {(standing) => (
            <div
              class="kw-stead-bubble-seat"
              ref={boxAtThePorch}
              {...seatClearOf(
                controls()?.figureOnStage(standing().waiter.slug),
                controls()?.stageSize(),
                controls()?.onStage({ kind: "porch" }),
                upkeepCardSeated,
              )}
            >
              <UpkeepCard
                question={standing().question}
                keysWithin={() => root}
                listening={() => props.focused && porchCard() === undefined}
                refused={refusedAt()[standing().question.id]}
                answer={(chosen) => upkeep.answer(standing().question, chosen)}
                onRefused={(asked, reason) =>
                  setRefusedAt((held) => ({ ...held, [asked]: reason }))
                }
                onDone={(choice, done) => setNotice(seenOnTheStead(choice) ? undefined : done)}
              />
            </div>
          )}
        </Show>
        <Show when={bubbleAtThePorch()}>
          {(standing) => (
            <div
              class="kw-stead-bubble-seat"
              ref={boxAtThePorch}
              {...seatClearOf(
                controls()?.figureOnStage(standing().waiter.slug),
                controls()?.stageSize(),
                controls()?.onStage({ kind: "porch" }),
                askBubbleSeated,
              )}
            >
              <Bubble
                placement="porch"
                bubble={bubbleAt(standing())}
                run={bubbleRun()}
                keys={keys()}
                overturnChord={overturnKey()}
                wording={wordingHere()}
                onOpen={() => openPorch(standing())}
                onAnswer={answer}
                onAccept={(_, by) => answer("approve", by)}
                onOverturn={overturn}
                onReason={giveReason}
                onWords={sendWords}
              />
            </div>
          )}
        </Show>
        <span class="kw-stead-porch-marks" data-native-activation>
          <Show when={notifications?.settings() && controls()?.markOnStage("bell")}>
            {(bell) => (
              <PorchMarkButton
                mark="bell"
                rect={bell()}
                spoken={quietActSpoken(quiet(), offsetMinutes)}
                onPress={toggleQuietCard}
              />
            )}
          </Show>
          <Show when={away() && controls()?.markOnStage("note")}>
            {(note) => (
              <PorchMarkButton mark="note" rect={note()} spoken={noteSpoken()} onPress={openNote} />
            )}
          </Show>
        </span>
        <Show when={porchCard() === "quiet" ? notifications?.settings() : undefined}>
          {(settings) => (
            <QuietCard
              settings={settings()}
              seat={risingFrom(
                controls()?.markOnStage("bell") ?? controls()?.onStage({ kind: "porch" }),
                controls()?.stageSize() ?? noStage,
                quietCardWidthPx,
              )}
              change={(change) => notifications?.change(change) ?? Promise.resolve(undefined)}
              close={closePorchCard}
            />
          )}
        </Show>
        <Show when={porchCard() === "store"}>
          <StoreCard
            deliveries={kept.storehouse().deliveries}
            older={kept.storehouse().older}
            store={controls()?.onStage({ kind: "store" })}
            stage={controls()?.stageSize() ?? noStage}
            now={now()}
            nameOf={nameOf}
            whereOf={deliveredWhere}
            open={openDelivery}
            close={closePorchCard}
          />
        </Show>
        <Show when={porchCard() === "away" ? away() : undefined}>
          {(waited) => (
            <AwayCard
              away={waited()}
              note={controls()?.markOnStage("note") ?? controls()?.onStage({ kind: "porch" })}
              stage={controls()?.stageSize() ?? noStage}
              offsetMinutes={offsetMinutes}
              opens={opensWaited}
              putAway={() => {
                void notifications?.putAway();
                closePorchCard();
              }}
              later={closePorchCard}
            />
          )}
        </Show>
        <Show when={cursor()}>
          {(place) => (
            <PlaceBar
              place={place()}
              world={world()}
              offsetMinutes={offsetMinutes}
              waiting={needYou()}
              worked={workedInTheBar(place())}
              onPress={(face) => press({ place: place(), face })}
            />
          )}
        </Show>
      </BlockWorld>
      <SteadMap
        shell={props.shell}
        shown={mapShown()}
        town={controls()}
        kit={kit()}
        light={lightAt(preference().light, now(), houseOffset)}
        focused={props.focused}
        creatures={residents().length}
        stored={preference().lands}
        keep={(lands) => remember({ lands })}
        onControls={setMapControls}
        onOpen={(land) => setOut(parcelsOn(land), { kind: "store" })}
        onLeft={() => setMapShown(false)}
      />
      <TownControls
        eye={preference().eye}
        corners={preference().corners === true}
        side={controls()?.side() ?? "front"}
        onEye={(chosen) => remember({ eye: chosen })}
        onCorners={(on) => remember({ corners: on })}
        onTurn={(steps) => controls()?.turn(steps)}
      />
      <OnboardingOnTheStead
        shell={props.shell}
        controller={onboarding}
        automatic={profile.startup === "creature"}
      />
      <Show
        when={residents().length === 0 && !meetsItsCreature() && onboarding.active() === undefined}
      >
        <EmptyState line={steadPane.emptyState(props.shell.keys)} />
      </Show>
      <Show when={props.shell.steadHome} keyed>
        {(scope) => (
          <Show when={currentCreature()?.slug} keyed>
            {(slug) => (
              <CreatureProjectControls
                creature={{
                  slug,
                  get name() {
                    return world().creatures[slug]?.name ?? slug;
                  },
                }}
                scope={scope}
                feed={props.shell.feed}
                boundBuildingStands={(sites()[slug] ?? []).some((site) => site.bound !== undefined)}
                conversation={async (slug) => {
                  const creature = await props.shell.client.creature(slug);
                  return "refused" in creature ? undefined : creature.conversation || undefined;
                }}
              />
            )}
          </Show>
        )}
      </Show>
      <Show when={footLine()}>{(line) => <p class="kw-ov-line">{line()}</p>}</Show>
      <Show when={askedOnTheLine()}>
        {(standing) => (
          <p class="kw-ov-line kw-stead-line" data-native-activation>
            <NeedsYouAnswers
              placement="line"
              run={bubbleRun()}
              callId={heldAsk()?.callId}
              answers={defaultAnswers}
              keys={keys()}
              onAnswer={answer}
              onReason={giveReason}
            />
            <KeyAct
              label={opensWord}
              chord={props.shell.keys.chord("stead.open")}
              onPress={() => openPorch(standing())}
            />
          </p>
        )}
      </Show>
    </section>
  );
}

interface PlaceBarProps {
  readonly place: SteadPlace;
  readonly world: HabitatState;
  readonly offsetMinutes: number;
  readonly waiting: number;
  readonly worked: string | undefined;
  onPress(face: Face | undefined): void;
}

function PlaceBar(props: PlaceBarProps) {
  const telling = (): string =>
    props.worked ?? placeTelling(props.place, props.world, props.offsetMinutes, props.waiting);
  return (
    <section
      class="kw-stead-place"
      aria-label={placeName(props.place, props.world)}
      data-native-activation
      data-stage-foot
    >
      <span class="kw-stead-place-words" title={telling() || undefined}>
        <span class="kw-stead-place-name">{placeName(props.place, props.world)}</span>
        <span class="kw-stead-place-telling">{telling()}</span>
      </span>
      <span class="kw-stead-place-faces">
        <For each={facesOf(props.place)}>
          {(face) => (
            <button type="button" data-face={face ?? "whole"} onClick={() => props.onPress(face)}>
              {face === undefined ? wholeWords[props.place.kind] : faceWords[face]}
            </button>
          )}
        </For>
      </span>
    </section>
  );
}

interface PorchMarkButtonProps {
  readonly mark: PorchMark;
  readonly rect: Rect;
  readonly spoken: string;
  onPress(): void;
}

const markReachPx = 6;

function PorchMarkButton(props: PorchMarkButtonProps) {
  return (
    <button
      type="button"
      class="kw-stead-porch-mark"
      data-mark={props.mark}
      aria-label={props.spoken}
      style={{
        left: `${props.rect.x - markReachPx}px`,
        top: `${props.rect.y - markReachPx}px`,
        width: `${props.rect.width + markReachPx * 2}px`,
        height: `${props.rect.height + markReachPx * 2}px`,
      }}
      onClick={(event) => {
        event.stopPropagation();
        props.onPress();
      }}
    />
  );
}

interface TownControlsProps {
  readonly eye: SteadSpec["eye"];
  readonly corners: boolean;
  readonly side: string;
  onEye(eye: SteadSpec["eye"]): void;
  onCorners(on: boolean): void;
  onTurn(steps: number): void;
}

function TownControls(props: TownControlsProps) {
  return (
    <div class="kw-stead-controls" data-native-activation>
      <fieldset aria-label="turn the stead">
        <button type="button" onClick={() => props.onTurn(-1)}>
          ◀ Turn
        </button>
        <button type="button" onClick={() => props.onTurn(1)}>
          Turn ▶
        </button>
      </fieldset>
      <span class="kw-stead-side">from the {props.side}</span>
      <fieldset aria-label="where the eye rests">
        <button
          type="button"
          aria-pressed={props.eye === "level"}
          onClick={() => props.onEye(props.eye === "level" ? undefined : "level")}
        >
          Level eye
        </button>
        <button
          type="button"
          aria-pressed={props.eye === "raised"}
          onClick={() => props.onEye(props.eye === "raised" ? undefined : "raised")}
        >
          Raised eye
        </button>
        <button
          type="button"
          aria-pressed={props.corners}
          onClick={() => props.onCorners(!props.corners)}
        >
          Rest on corners
        </button>
      </fieldset>
    </div>
  );
}

export const quietNotRead = "Quiet hours could not be read from the engine.";

export const answersByNumber = "this question takes one of its numbered answers";

function seenOnTheStead(choice: "retry" | "model" | "off"): boolean {
  return choice === "retry";
}

const noStage = { width: 0, height: 0, foot: 0 } as const;

export const lightWords: Readonly<Record<NonNullable<SteadSpec["light"]> | "theme", string>> = {
  theme: "as the app",
  night: "by night",
  day: "by day",
  clock: "by the clock",
};

export function styleSpoken(style: string): string {
  return `building style ${style}: press for the next`;
}

export function lightSpoken(light: SteadSpec["light"]): string {
  return `the town drawn ${lightWords[light ?? "theme"]}: press for the next`;
}

function samePreferences(one: SteadSpec, other: SteadSpec): boolean {
  const keys = new Set([...Object.keys(one), ...Object.keys(other)]) as Set<keyof SteadSpec>;
  return [...keys].every((key) => JSON.stringify(one[key]) === JSON.stringify(other[key]));
}

function after<T>(all: readonly T[], held: T): T {
  return all[(all.indexOf(held) + 1) % all.length] as T;
}

const wholeWords: Readonly<Record<SteadPlace["kind"], string>> = {
  workshop: "Its thread",
  porch: "What needs you",
  store: "What was delivered",
  mill: "Mills",
  project: "Files",
  green: steadEarnedHeading,
};

function facesOf(place: SteadPlace): readonly (Face | undefined)[] {
  return place.kind === "workshop" ? ["door", "bench", "shelf", "board"] : [undefined];
}

function placeName(place: SteadPlace, world: HabitatState): string {
  switch (place.kind) {
    case "workshop":
      return `${world.creatures[place.creature]?.name ?? place.creature}'s workshop`;
    case "project":
      return `${lastPart(place.directory)} · ${world.creatures[place.creature]?.name ?? place.creature}'s project`;
    case "porch":
      return "the porch";
    case "store":
      return "the storehouse";
    case "mill":
      return "the mill";
    case "green":
      return greenName;
  }
}

function placeTelling(
  place: SteadPlace,
  world: HabitatState,
  offsetMinutes: number,
  waiting: number,
): string {
  if (place.kind === "porch") return waiting === 0 ? "nothing waits on you" : needYouCount(waiting);
  if (place.kind !== "workshop") return "";
  const creature = world.creatures[place.creature];
  const now = Date.now();
  const reading = creatureReading(world, place.creature, now);
  const carried = reading.carrier?.thread;
  return `${stateLabels[reading.state]} · ${whatAreYouDoing({
    reading,
    thread: carried === undefined ? undefined : world.threads[carried],
    chores: creature?.chores ?? [],
    parcelFogged: undefined,
    now,
    offsetMinutes,
    asOf: world.asOf,
    lastEvent: undefined,
  })}`;
}

function inkOf(place: SteadPlace | undefined, world: HabitatState): Record<string, string> {
  if (place?.kind !== "workshop" && place?.kind !== "project") return {};
  const creature = world.creatures[place.creature];
  if (creature === undefined) return {};
  const rank = Object.keys(world.creatures).sort().indexOf(creature.slug);
  return { "--kw-cursor-ink": `var(--kw-ramp-${coatOf(creature, rank)})` };
}

function keyOf(place: SteadPlace | undefined): string | undefined {
  return place === undefined ? undefined : placeKey(place);
}

function eyeOf(eye: SteadSpec["eye"]): number | undefined {
  return eye === "level" ? levelEye : eye === "raised" ? raisedEye : undefined;
}

function storedOrder(world: HabitatState, prior: readonly string[]): readonly string[] {
  try {
    return reconcileCourtyardOrder(world, prior);
  } catch (error) {
    if (error instanceof CourtyardCapacityError) return prior;
    throw error;
  }
}

function standingAtThePorch(
  world: HabitatState,
  waiter: Waiter,
  reading: CreatureReading,
  now: number,
): Porch | undefined {
  if (reading.upkeep !== undefined) return { kind: "upkeep", waiter, asked: reading.upkeep };
  const snapshot = creatureSnapshot(world, { ...waiter, hueStop: undefined }, now);
  const shown = bubbleShown(snapshot);
  if (shown?.overturn !== undefined && snapshot.decided !== undefined) {
    return {
      kind: "decided",
      waiter,
      bubble: shown,
      recordId: snapshot.decided.recordId,
      threadId: snapshot.decided.sessionId,
    };
  }
  if (shown !== undefined && shown.callId === undefined)
    return { kind: "chore", waiter, bubble: shown };
  if (shown?.callId === undefined && reading.question !== undefined)
    return { kind: "question", waiter, question: reading.question };
  const carried = reading.carrier?.thread;
  const id = shown?.callId === undefined ? carried : threadOfAsk(world, shown.callId);
  const thread = id === undefined ? undefined : world.threads[id];
  return thread === undefined
    ? undefined
    : { kind: "thread", waiter, thread, callId: shown?.callId };
}

function porchBubble(porch: Exclude<Porch, QuestionAtThePorch | UpkeepAtThePorch>): NeedsYouBubble {
  if (porch.kind !== "thread") return porch.bubble;
  return {
    title: porch.waiter.name,
    line: bubbleLine(porch.thread),
    callId: porch.callId,
    answers: [],
  };
}

function questionBubble(
  porch: QuestionAtThePorch,
  asked: { readonly open: boolean; readonly run: ToolRun | undefined },
): NeedsYouBubble {
  const { question, waiter } = porch;
  const line = asked.open
    ? askLine(asked.run?.name ?? question.tool, asked.run?.subject ?? "")
    : notOpenFor(question);
  return {
    title: waiter.name,
    line,
    callId: asked.open ? question.callId : undefined,
    answers: [],
  };
}

function notOpenFor(question: ProjectQuestion): string {
  return projectNotOpenLine(projectOf(question.directory));
}

export const clearOfTheFigurePx = 4;

interface Seated {
  readonly widthPx: number;
  readonly roomPx: number;
}

const upkeepCardSeated: Seated = { widthPx: upkeepCardWidthPx, roomPx: 120 };
const askBubbleSeated: Seated = { widthPx: bubbleWidthPx, roomPx: 84 };

interface Seat {
  readonly style: Record<string, string>;
  readonly "data-clear"?: "above" | "below";
}

export function seatClearOf(
  figure: Rect | undefined,
  stage: { readonly width: number; readonly height: number } | undefined,
  porch: Rect | undefined,
  { widthPx, roomPx }: Seated,
): Seat {
  if (figure === undefined || stage === undefined) return { style: seatAbove(porch, widthPx) };
  const middle = figure.x + figure.width / 2 - widthPx / 2;
  const left = Math.round(Math.max(0, Math.min(middle, stage.width - widthPx)));
  const above = Math.max(0, figure.y - clearOfTheFigurePx);
  const under = figure.y + figure.height + clearOfTheFigurePx;
  const below = Math.max(0, stage.height - under);
  const sitsAbove = above >= roomPx || above >= below;
  const [top, height] = sitsAbove ? [0, above] : [under, below];
  return {
    style: { left: `${left}px`, top: `${top}px`, height: `${height}px`, width: `${widthPx}px` },
    "data-clear": sitsAbove ? "above" : "below",
  };
}

function sameBox(one: Rect | undefined, other: Rect | undefined): boolean {
  if (one === undefined || other === undefined) return one === other;
  return (
    one.x === other.x &&
    one.y === other.y &&
    one.width === other.width &&
    one.height === other.height
  );
}

function boxWithin(seat: HTMLElement, card: HTMLElement): Rect {
  return {
    x: seat.offsetLeft + card.offsetLeft,
    y: seat.offsetTop + card.offsetTop,
    width: card.offsetWidth,
    height: card.offsetHeight,
  };
}

function seatAbove(porch: Rect | undefined, widthPx: number): Record<string, string> {
  if (porch === undefined) return { left: "8px", top: "8px", width: `${widthPx}px` };
  const left = Math.max(0, porch.x + porch.width / 2 - widthPx / 2);
  return {
    left: `${Math.round(left)}px`,
    top: "0px",
    height: `${Math.max(0, porch.y - 4)}px`,
    width: `${widthPx}px`,
  };
}

function minuteClock(): () => number {
  const [now, setNow] = createSignal(Date.now());
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = (): void => {
    const at = Date.now();
    setNow(at);
    timer = setTimeout(tick, 60_000 - (at % 60_000));
  };
  timer = setTimeout(tick, 60_000 - (Date.now() % 60_000));
  onCleanup(() => clearTimeout(timer));
  return now;
}

function conversation(sessionId: string): Opening {
  return { kind: "pane", spec: { kind: "conversation", sessionId } };
}

function lastPart(directory: string): string {
  return (
    directory
      .replace(/[\\/]+$/, "")
      .split(/[\\/]/)
      .at(-1) ?? directory
  );
}

async function acceptHeldChore(shell: ShellSeams, accept: ChoreAccept): Promise<string> {
  const chores = choresOverFetch(hostFetch(shell.host, shell.workspace));
  const answer = await chores.accept(accept.creature, accept.routineId, accept.digest);
  return answer.ok ? choreAcceptedLine(accept.routineId) : answer.error;
}

function steadAction(
  chords: BindingSpec,
  help: string,
  name: string,
  description: string,
): PaneLocalAction {
  return { chords, help, command: { name, description } };
}

function waitingIn(shell: ShellSeams): readonly NeedsYouItem[] {
  return shell.needsYou?.queue.items().filter((item) => item.workspace === shell.workspace) ?? [];
}

function waitingCount(shell: ShellSeams): number {
  return needsYouCount(waitingIn(shell));
}

function anyWorking(shell: ShellSeams): boolean {
  return shell.store.state.summaries.some((row) => row.working === true);
}
