import type { ConsoleClient, ServerFeed } from "@keywork-app/client";
import { firstKit, kitNamed } from "@keywork-app/habitat/block";
import type { FeedItem, RoutineNeed, SendBehavior } from "@keywork-app/protocol";
import {
  type Accessor,
  batch,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  untrack,
} from "solid-js";
import { commandsFor } from "../feed/commands.ts";
import type { Entered, FeedItems } from "../feed/index.ts";
import { feedCopy } from "../feed/look.ts";
import { needsHim, openable } from "../feed/order.ts";
import { askOffers } from "../page/ask-card.tsx";
import {
  createHabitatState,
  type HabitatSeams,
  houseOffsetMinutes,
} from "../panes/stead/habitat.ts";
import { answerHeldAsk, askingRun } from "../shell/answer-ask.ts";
import {
  type DecidedForYou,
  failedSessionsAmong,
  type NeedsYouItem,
  pendingAsksAmong,
} from "../shell/needs-you.ts";
import { needsYouCount } from "../shell/needs-you-ledger.ts";
import type { SessionStore } from "../shell/session-store.ts";
import {
  companionItemAmong,
  companionItemOf,
  type HeldItem,
  moreNeedingHim,
  needingHim,
  passingLineMs,
} from "../small-stead/companion-item.ts";
import { sayTo } from "../small-stead/talk.ts";
import { announcer } from "./announce.ts";
import {
  type AnswersFor,
  creatureSnapshot,
  defaultAnswers,
  residents,
  threadOfAsk,
} from "./feed.ts";
import { type Chose, type CompanionController, createCompanionController } from "./floating.ts";
import type {
  ChoreAccept,
  CompanionHold,
  CompanionHost,
  CompanionItem,
  CompanionPreferences,
  CompanionSnapshot,
  PreferencePatch,
} from "./port.ts";
import { createSpot, needTaking, whoStands } from "./spot.ts";
import type { SteadBeside } from "./stead-beside.ts";
import { companionSwitch } from "./switch.tsx";
import { teamOf } from "./team.ts";

export interface CompanionConsoleSeams {
  readonly controller?: CompanionController;
  readonly onboarding?: () => boolean;
  readonly host: CompanionHost;
  readonly store: SessionStore;
  readonly feed: Pick<ServerFeed, "subscribe">;
  currentSession(): string | undefined;
  approveKey(): string;
  openSession(sessionId: string): void;
  say(text: string): void;
  chores?: (() => readonly RoutineNeed[]) | undefined;
  decided?: (() => readonly DecidedForYou[]) | undefined;
  needsYou?: (() => readonly NeedsYouItem[]) | undefined;
  quiet?: (() => boolean) | undefined;
  creatures?: HabitatSeams["creatures"];
  openChores?: (() => void) | undefined;
  acceptChore?: ((chore: ChoreAccept) => Promise<string | undefined>) | undefined;
  overturn?: ((recordId: string) => Promise<string | undefined>) | undefined;
  readonly stead?: SteadBeside | undefined;
  hatch?: (() => void) | undefined;
  creature?: ConsoleClient["creature"] | undefined;
  // The feed, which drives the bubble where there is one: its newest item about any creature.
  items?: Accessor<FeedItems | undefined> | undefined;
  now?: () => number;
}

export function withoutItsBubble(snapshot: CompanionSnapshot): CompanionSnapshot {
  const { decided: _held, ...waiting } = snapshot;
  const fed = snapshot.item === undefined ? {} : { item: null };
  return { ...waiting, needsYou: undefined, heldChore: undefined, ...fed };
}

function itemPart(item: CompanionItem | null | undefined): Pick<CompanionSnapshot, "item"> {
  return item === undefined ? {} : { item };
}

// Words of his that did not reach the creature, passing through the bubble like any line.
function wordsNotSent(name: string, said: string, at: number): CompanionItem {
  return {
    id: "not-sent",
    arrival: `not-sent ${at}`,
    title: name,
    line: said,
    needsYou: false,
    callId: undefined,
    answers: [],
  };
}

function newestAbout(entered: readonly Entered[]): FeedItem | undefined {
  return entered
    .map(({ item }) => item)
    .filter((item) => item.creature !== null)
    .reduce<FeedItem | undefined>(
      (newest, item) => (newest === undefined || item.stateAt > newest.stateAt ? item : newest),
      undefined,
    );
}

export function followCompanion(seams: CompanionConsoleSeams): void {
  const controller = seams.controller ?? createCompanionController();
  const now = seams.now ?? Date.now;
  const needsYou = seams.needsYou;
  const world = createHabitatState({
    rows: () => seams.store.state.summaries,
    bots: () => seams.store.surfaces.state.bots,
    currentSession: seams.currentSession,
    asks: needsYou === undefined ? undefined : () => pendingAsksAmong(needsYou()),
    chores: seams.chores,
    decided: seams.decided,
    failed: needsYou === undefined ? undefined : () => failedSessionsAmong(needsYou()),
    creatures: seams.creatures,
    feed: seams.feed,
    now,
    offsetMinutes: houseOffsetMinutes(),
  });
  const [enabled, setEnabled] = createSignal(false);
  const [kept, setKept] = createSignal<HisChoice>();
  const [chosenHere, setChosenHere] = createSignal<string>();
  const [staysAsHere, setStaysAsHere] = createSignal<string | null>();
  const [passedOver, setPassedOver] = createSignal<string>();
  const [lastTook, setLastTook] = createSignal<string>();
  const [hold, setHold] = createSignal<CompanionHold>({ held: false });
  const [broughtForward, setBroughtForward] = createSignal<string>();
  const seated = createMemo(() => residents(world()));
  const seats = createMemo(() => seated().map((creature) => creature.slug));
  const seatedAs = (slug: string | undefined) =>
    seated().find((candidate) => candidate.slug === slug);
  const chosen = (): string | undefined => chosenHere() ?? kept()?.creature ?? undefined;
  const saidToStayAs = (): string | null => {
    const here = staysAsHere();
    return here === undefined ? (kept()?.staysAs ?? null) : here;
  };
  const staysAs = createMemo(() => {
    const slug = saidToStayAs();
    const creature = slug === null ? undefined : world().creatures[slug];
    const there = creature !== undefined && creature.workshop.boardedAt === undefined;
    return there ? creature.slug : undefined;
  });
  const needing = createMemo(() => needingHim(seams.items?.()?.store.items() ?? []));
  const named = createMemo(() =>
    kept() === undefined
      ? undefined
      : whoStands(
          { staysAs: staysAs(), chosen: chosen(), passedOver: passedOver(), last: lastTook() },
          needing(),
          seats(),
        ),
  );
  const spot = createSpot({ named, held: () => hold().held });
  const heldItem = (): HeldItem | undefined => {
    const { held, item, needsYou } = hold();
    return held && item !== undefined ? { id: item, needsYou: needsYou === true } : undefined;
  };
  const resident = createMemo(() => seatedAs(spot.standing()) ?? seatedAs(named()));
  const his = createMemo(() => seatedAs(chosen()) ?? seated()[0]);
  const kit = createMemo(() => kitNamed(seams.stead?.kit() ?? "") ?? firstKit);
  const team = createMemo(() => teamOf(world(), kit(), now()));
  const answersFor: AnswersFor = (threadId, callId) => {
    const run = askingRun(seams.store.projection(threadId), callId);
    return run === undefined ? defaultAnswers : askOffers(run).map((offer) => offer.pick);
  };
  const announce = announcer();
  const [arrived, setArrived] = createSignal<{ readonly item: FeedItem; readonly at: number }>();
  const [notSent, setNotSent] = createSignal<CompanionItem>();
  createEffect(
    on(
      () => seams.items?.(),
      (items) => {
        const view = items?.view();
        if (view === undefined) return;
        onCleanup(
          view.onEnter((entered) => {
            const newest = newestAbout(entered);
            if (newest !== undefined) setArrived({ item: newest, at: Date.now() });
          }),
        );
      },
    ),
  );
  const shownItem = createMemo(() =>
    companionItemAmong(seams.items?.()?.store.items() ?? [], arrived()?.item, heldItem()),
  );
  const commandOf = commandsFor(
    () => {
      const shown = shownItem();
      return shown ? [shown] : [];
    },
    async (project) => seams.items?.()?.readAsks(project) ?? [],
  );
  const itemNow = (): CompanionItem | null | undefined => {
    const items = seams.items?.();
    if (items === undefined) return undefined;
    const last = arrived();
    const shown = shownItem();
    const unsaid = notSent();
    if (unsaid !== undefined && (shown === undefined || !needsHim(shown))) return unsaid;
    if (shown === undefined) return null;
    const more = moreNeedingHim(needing(), shown);
    const item = {
      ...companionItemOf(shown, {
        command: commandOf(shown),
        nameOf: (slug) => world().creatures[slug]?.name ?? slug,
        answersFor,
      }),
      ...(more > 0 && { more }),
    };
    return last?.item.id === shown.id ? { ...item, arrivedAt: last.at } : item;
  };
  let published: string | undefined;
  let latest: CompanionSnapshot | undefined;
  const toggle = companionSwitch(seams.host, seams.say, seams.onboarding);
  onCleanup(controller.bindToggle(toggle));

  createEffect(() => setEnabled(toggle.enabled() === true));
  createEffect(() => controller.noteResidents(seated()));
  createEffect(() => controller.noteFloating(enabled() ? his()?.slug : undefined));
  createEffect(() => controller.noteStanding(enabled() ? resident()?.slug : undefined));
  onCleanup(() => {
    controller.noteFloating(undefined);
    controller.noteStanding(undefined);
    controller.noteResidents([]);
  });

  void seams.host.preferences().then(
    (stored) => setKept(hisChoiceIn(stored)),
    () => setKept(nothingChosen),
  );
  const slugAmongSeated = (said: string): string =>
    seatedAs(said)?.slug ??
    seated().find((candidate) => candidate.name.toLowerCase() === said.toLowerCase())?.slug ??
    said;
  const heChose = (chose: Chose): void => {
    const creature = chose.creature === undefined ? undefined : slugAmongSeated(chose.creature);
    if (chose.stays === true && seated().length > 0 && seatedAs(creature) === undefined) {
      seams.say(noSuchCreature(chose.creature ?? ""));
      return;
    }
    const before: HisChoice = { creature: chosen() ?? null, staysAs: saidToStayAs() };
    const staysAsIt = chose.stays === true || (chose.now === true && staysAs() !== undefined);
    batch(() => {
      if (creature !== undefined) {
        setChosenHere(creature);
        setLastTook(creature);
      }
      if (staysAsIt && creature !== undefined) setStaysAsHere(creature);
      if (chose.stays === false) {
        setStaysAsHere(null);
        setPassedOver(undefined);
      } else if (chose.now === true) setPassedOver(needing()[0]?.stateAt);
    });
    spot.takeNow();
    const patch = whatChanged(before, { creature: chosen() ?? null, staysAs: saidToStayAs() });
    if (patch !== undefined) void seams.host.setPreferences(patch);
  };
  onCleanup(controller.onChose((chose) => untrack(() => heChose(chose))));
  const taking = createMemo(() => needTaking(needing(), passedOver(), seats()), undefined, {
    equals: (one, other) => one?.id === other?.id && one?.stateAt === other?.stateAt,
  });
  createEffect(
    on([spot.standing, taking], ([stood, need]) => {
      if (stood !== undefined && stood === need?.creature) setLastTook(stood);
    }),
  );
  onCleanup(seams.host.onHeld?.(setHold) ?? (() => undefined));
  createEffect(on(seams.currentSession, (session) => setBroughtForward(session), { defer: true }));
  createEffect(() => {
    const session = broughtForward();
    const speaker = session === undefined ? undefined : world().threads[session]?.creature;
    if (speaker === undefined) return;
    setBroughtForward(undefined);
    controller.choose(speaker);
  });

  createEffect(() => {
    const creature = resident();
    if (creature === undefined || kept() === undefined) return;
    const stayedAs = staysAs();
    const snapshot: CompanionSnapshot = {
      ...creatureSnapshot(world(), creature, now(), answersFor),
      residents: seated(),
      waiting: needsYouCount(seams.needsYou?.() ?? []),
      team: team(),
      steadOut: seams.stead?.shown() ?? false,
      ...itemPart(itemNow()),
      ...(stayedAs !== undefined && { staysAs: stayedAs }),
    };
    const quiet = seams.quiet?.() === true;
    const shown = quiet ? withoutItsBubble(snapshot) : snapshot;
    const key = JSON.stringify(shown);
    if (key === published) return;
    published = key;
    latest = snapshot;
    seams.host.publish(shown);
    if (snapshot.needsYou?.callId !== undefined && snapshot.threadId !== undefined) {
      void seams.store.open(snapshot.threadId);
    }
    const said = quiet ? undefined : announce.next(shown);
    if (said !== undefined) seams.say(said.text);
  });

  onCleanup(
    seams.host.onAnswerRequested(({ callId, pick, reason, note, accept, overturn, item }) => {
      const said = (line: string | undefined): void => {
        if (line !== undefined) seams.say(line);
      };
      const acts = seams.items?.()?.acts;
      if (item !== undefined) {
        if (acts === undefined) return said(feedCopy.requestChanged);
        const given =
          accept !== undefined
            ? { kind: "accept" as const, routineId: accept.routineId }
            : { kind: "ask" as const, callId, pick, reason, note };
        void acts.answer(item, given, "relayed").then(said);
        return;
      }
      if (overturn !== undefined) {
        void seams.overturn?.(overturn.recordId).then(said);
        return;
      }
      if (accept !== undefined) {
        void seams.acceptChore?.(accept).then(said);
        return;
      }
      const held = { sessionId: threadOfAsk(world(), callId), callId };
      const answering = { store: seams.store, approveKey: seams.approveKey() };
      void answerHeldAsk(answering, held, pick, "relayed", reason, note).then(said);
    }),
  );
  onCleanup(
    seams.host.onOpenRequested((threadId) => {
      if (threadId !== undefined) seams.openSession(threadId);
      else if (latest?.heldChore !== undefined) seams.openChores?.();
    }),
  );
  onCleanup(seams.host.onSwitchRequested(controller.switchTo));
  onCleanup(
    seams.host.onItemPressed?.(({ id, from }) => {
      const acts = seams.items?.()?.acts;
      if (acts === undefined) return;
      void acts.press(id, { rect: from, on: "companion" }).then((done) => {
        if (!done.ok) seams.say(done.said);
      });
    }) ?? (() => undefined),
  );
  onCleanup(
    seams.host.onSummoned?.(({ from, focused }) => {
      const acts = seams.items?.()?.acts;
      const waiting = acts?.goToNeedingHim();
      if (acts === undefined || waiting === undefined || !openable(waiting)) {
        seams.host.summonAsBefore?.(focused);
        return;
      }
      void acts.press(waiting, { rect: from, on: "companion" }).then((done) => {
        if (!done.ok) seams.say(done.said);
      });
    }) ?? (() => undefined),
  );
  const firstConversationWith = async (slug: string): Promise<string | undefined> => {
    const detail = await seams.creature?.(slug);
    return detail === undefined || "refused" in detail ? undefined : detail.conversation;
  };
  const openConversationWith = async (slug: string): Promise<void> => {
    const standing = team().members.find((member) => member.slug === slug)?.threadId;
    const conversation = standing ?? (await firstConversationWith(slug));
    if (conversation !== undefined && conversation !== "") seams.openSession(conversation);
  };
  onCleanup(
    seams.host.onCreaturePressed?.(({ from }) => {
      const creature = resident()?.slug;
      const acts = seams.items?.()?.acts;
      if (creature === undefined || acts === undefined) return;
      void acts.pressLatest(creature, { rect: from, on: "companion" }).then((done) => {
        if (done === undefined) seams.host.talkLine?.();
        else if (!done.ok) seams.say(done.said);
      });
    }) ?? (() => undefined),
  );
  onCleanup(
    seams.host.onSayRequested?.((text) => {
      const creature = resident();
      if (creature === undefined) return;
      const saying = {
        conversationOf: (slug: string) =>
          world().creatures[slug]?.conversation ?? firstConversationWith(slug),
        prompt: (session: string, words: string, how: SendBehavior) =>
          seams.store.prompt(session, words, how),
      };
      setNotSent(undefined);
      void sayTo(saying, creature.slug, text).then((said) => {
        if (said.ok) return;
        seams.say(said.said);
        const unsaid = wordsNotSent(creature.name, said.said, now());
        setNotSent(unsaid);
        setTimeout(() => notSent() === unsaid && setNotSent(undefined), passingLineMs * 2);
      });
    }) ?? (() => undefined),
  );
  createEffect(on(arrived, () => setNotSent(undefined), { defer: true }));
  onCleanup(
    seams.host.onChooseRequested((pressed) => {
      controller.chooseNow(pressed);
      void openConversationWith(pressed);
    }),
  );
  onCleanup(seams.host.onHatchRequested(() => seams.hatch?.()));

  const putSteadAway = async (): Promise<void> => {
    const tookTheKeyboard = await seams.stead?.putAway(() => seams.host.takeKeyboardBack());
    seams.host.steadPutAway(tookTheKeyboard === true);
  };
  onCleanup(
    seams.host.onSteadRequested(({ creature, beside }) => {
      if (seams.stead === undefined) return;
      if (seams.stead.shown()) void putSteadAway();
      else void seams.stead.reveal(creature, beside);
    }),
  );
  onCleanup(seams.stead?.onAway(() => void putSteadAway()) ?? (() => undefined));
  onCleanup(controller.bindStead(() => seams.host.askForStead({ creature: resident()?.slug })));
}

export function noSuchCreature(said: string): string {
  return `No creature here is called ${said}. The companion stays as it was.`;
}

// What he chose, as the companion's preferences keep it: the creature he last chose anywhere,
// and the one the companion stays as. Need never writes either.
type HisChoice = Pick<CompanionPreferences, "creature" | "staysAs">;

const nothingChosen: HisChoice = { creature: null, staysAs: null };

function hisChoiceIn(stored: CompanionPreferences): HisChoice {
  return { creature: stored.creature ?? null, staysAs: stored.staysAs ?? null };
}

function whatChanged(before: HisChoice, now: HisChoice): PreferencePatch | undefined {
  const creature = now.creature !== before.creature;
  const staysAs = now.staysAs !== before.staysAs;
  if (!creature && !staysAs) return undefined;
  return {
    ...(creature && { creature: now.creature }),
    ...(staysAs && { staysAs: now.staysAs }),
  };
}
