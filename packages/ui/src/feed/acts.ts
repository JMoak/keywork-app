import {
  type DenyReason,
  type FeedItem,
  isServedRefusal,
  type ModelCandidate,
  type PromiseChoiceId,
  type Seat,
  type Setting,
} from "@keywork-app/protocol";
import { type Accessor, createRoot, createSignal, getOwner, onCleanup } from "solid-js";
import type { PaneId } from "../layout/index.ts";
import type { AskPick } from "../page/ask-card.tsx";
import type { AnswerBy } from "../page/ask-card-guard.ts";
import type { PaneSpecBase } from "../panes/registry.ts";
import { settingSpecOf } from "../panes/setting/index.tsx";
import { type AskStore, answerHeldAsk } from "../shell/answer-ask.ts";
import type {
  Pressed,
  SetBroughtForward,
  SetOutAs,
  SetPressed,
  SetTakenAs,
  SetTakenIn,
} from "../shell/pressed-sets.ts";
import type { SessionStore } from "../shell/session-store.ts";
import { feedCopy } from "./look.ts";
import { needsHim, openable, thingsOut } from "./order.ts";
import { type FeedPicks, feedTimes } from "./picks.ts";
import { browserClock, type FeedClock, type FeedStore } from "./store.ts";

export type FeedActed = { readonly ok: true } | { readonly ok: false; readonly said: string };

export type FeedAnswer =
  | {
      readonly kind: "ask";
      readonly callId: string;
      readonly pick: AskPick;
      readonly reason?: DenyReason | undefined;
      readonly note?: string | undefined;
    }
  | {
      readonly kind: "choice";
      readonly questionId: string;
      readonly choice: PromiseChoiceId;
      readonly model?: ModelCandidate | undefined;
    }
  | { readonly kind: "accept"; readonly routineId: string };

// The surface he pressed on: a window of the console's page (the console itself, or a panel in a
// window of its own), or the companion, which is a page apart.
export type PressedOn = Window | "companion";

export type PressedFrom = Pressed & { readonly on?: PressedOn | undefined };

// Where the system's foreground went: out of the app, to the companion, or to a window of the
// console's page.
export type HeMoved =
  | { readonly to: "elsewhere" }
  | { readonly to: "companion" }
  | { readonly to: "window"; readonly realm: Window };

export interface ShownThing {
  readonly pane: PaneId;
  readonly spec: PaneSpecBase;
  readonly outside: boolean;
}

export interface UndoOffer {
  readonly item: string;
  readonly until: number;
}

export type AnsweringStore = AskStore & Pick<SessionStore, "open">;

// A bound project's server, reached for an item whose work runs there: its sessions, and the
// settings it makes, which the app draws and answers there.
export interface ProjectReach {
  readonly store: AnsweringStore;
  adopt(settings: readonly Setting[]): void;
}

export interface FeedAnswering {
  homeStore(): AnsweringStore;
  approveKey(): string;
  acceptGrants(creature: string, routineId: string): Promise<string | undefined>;
  answerQuestion(
    creature: string,
    questionId: string,
    choice: PromiseChoiceId,
    model?: ModelCandidate,
  ): Promise<string | undefined>;
}

export interface FeedActSeams {
  readonly store: FeedStore;
  readonly picks: Accessor<FeedPicks>;
  readonly answering: FeedAnswering;
  setOutSet(set: SetPressed<PaneSpecBase>): Promise<SetOutAs>;
  takeInSet(set: SetTakenIn<PaneSpecBase>): Promise<SetTakenAs>;
  bringSetForward(set: SetBroughtForward<PaneSpecBase>): boolean;
  paneShowing(settingId: string): ShownThing | undefined;
  paneOfRealm?(realm: Window): PaneId | undefined;
  heMoves?(listener: (moved: HeMoved) => void): () => void;
  holdForAPress(sessionId: string): () => void;
  keepOffTheRail(ids: readonly string[]): () => void;
  reachProject?(project: string): Promise<ProjectReach | undefined>;
  readonly clock?: FeedClock | undefined;
}

// What the keeper can do to the feed from any surface, by key or by pointer. A surface passes
// where on screen the press was; the windows come out of it and go back into it.
export interface FeedActs {
  press(item: FeedItem | string, from: PressedFrom): Promise<FeedActed>;
  setOut(item: FeedItem | string, from: PressedFrom): Promise<FeedActed>;
  takeIn(item: FeedItem | string, into: Pressed): Promise<FeedActed>;
  bringForward(item: FeedItem | string, from?: PressedFrom): FeedActed;
  readonly undoable: Accessor<UndoOffer | undefined>;
  undoTakeIn(): Promise<FeedActed>;
  pressLatest(
    creature: string,
    from: PressedFrom,
    directory?: string,
  ): Promise<FeedActed | undefined>;
  seen(item: FeedItem | string): void;
  putAway(item: FeedItem | string): Promise<FeedActed>;
  quiet(item: FeedItem | string): Promise<FeedActed>;
  unquiet(item: FeedItem | string): Promise<FeedActed>;
  answer(item: FeedItem | string, answer: FeedAnswer, by: AnswerBy): Promise<string | undefined>;
  goToNeedingHim(): FeedItem | undefined;
  readonly wentTo: Accessor<string | undefined>;
}

export const feedWords = {
  gone: "That has left the feed.",
  nothingToOpen: "This has no windows of its own.",
  projectOutOfReach: "Its project could not be reached. Open the project and press again.",
  nothingOut: "None of its windows are out.",
  nothingWaits: "Nothing waits for an answer here.",
  requestChanged: feedCopy.requestChanged,
  answerItFirst: "Answer it first, or open it.",
  answeredInItsWindow: "This is answered in its window. Press it to open.",
  answersWithItsKeys: "This one takes the answer it asks for.",
  tooLateToUndo: "Too late to undo that.",
  notAnswered: "The engine did not answer. Nothing changed.",
} as const;

export function createFeedActs(seams: FeedActSeams): FeedActs {
  const acts = createRoot((dispose) => feedActsIn(seams, dispose));
  if (getOwner() !== null) onCleanup(acts.dispose);
  return acts;
}

interface KeptForUndo {
  readonly item: string;
  readonly into: Pressed;
  readonly seats: ReadonlyMap<string, Seat>;
}

interface SinceItCameOut {
  readonly on: PressedOn | undefined;
  readonly at: number;
  readonly away: boolean;
  readonly heard: boolean;
}

function feedActsIn(seams: FeedActSeams, dispose: () => void): FeedActs & { dispose(): void } {
  const { store } = seams;
  const clock = seams.clock ?? browserClock;
  const [undoable, setUndoable] = createSignal<UndoOffer>();
  const [wentTo, setWentTo] = createSignal<string | undefined>(undefined, { equals: false });
  const seenAsked = new Set<string>();
  const sinceOut = new Map<string, SinceItCameOut>();
  let keptForUndo: KeptForUndo | undefined;
  let undoEnds: unknown;
  let lastWent: { readonly id: string; readonly at: number } | undefined;

  const itemOf = (target: FeedItem | string): FeedItem | undefined =>
    store.item(typeof target === "string" ? target : target.id) ??
    (typeof target === "string" ? undefined : target);

  const refused = (said: string): FeedActed => ({ ok: false, said });

  const thingsOutside = (item: FeedItem) =>
    (item.set?.things ?? []).flatMap((thing) => {
      const shown = thing.setting === null ? undefined : seams.paneShowing(thing.setting);
      return shown?.outside === true && thing.setting !== null
        ? [{ id: thing.setting, pane: shown.pane, spec: shown.spec }]
        : [];
    });

  const cameOut = (item: FeedItem, on: PressedOn | undefined): void => {
    sinceOut.set(item.id, { on, at: clock.now(), away: false, heard: false });
  };

  const keptHimWith = (id: string, since: SinceItCameOut, moved: HeMoved): boolean => {
    if (moved.to === "elsewhere") return false;
    if (moved.to === "companion") return since.on === "companion";
    if (moved.realm === since.on) return true;
    const pane = seams.paneOfRealm?.(moved.realm);
    const item = store.item(id);
    return (
      pane !== undefined &&
      item !== undefined &&
      thingsOutside(item).some((thing) => thing.pane === pane)
    );
  };

  // The system's foreground is looked at every few seconds, so the first move heard after a set
  // he pressed beside the console came out may be the one that took him to his other work before
  // he pressed: where he already was then is not another window used since.
  const toldLate = (since: SinceItCameOut, moved: HeMoved): boolean =>
    !since.heard &&
    moved.to === "elsewhere" &&
    pressedBesideTheConsole(since.on) &&
    clock.now() - since.at < feedTimes.foregroundSeenWithinMs;

  const heMoved = (moved: HeMoved): void => {
    for (const [id, since] of sinceOut) {
      const away = since.away || (!toldLate(since, moved) && !keptHimWith(id, since, moved));
      sinceOut.set(id, { ...since, away, heard: true });
    }
  };

  const hasBeenElsewhere = (item: FeedItem): boolean => sinceOut.get(item.id)?.away ?? true;

  const stopFollowingHim = seams.heMoves?.(heMoved);

  const projectOf = async (item: FeedItem): Promise<ProjectReach | "home" | undefined> =>
    item.project === null ? "home" : seams.reachProject?.(item.project);

  const press = async (target: FeedItem | string, from: PressedFrom): Promise<FeedActed> => {
    const item = itemOf(target);
    if (item === undefined) return refused(feedWords.gone);
    if (thingsOutside(item).length === 0) return setOut(item, from);
    switch (seams.picks().secondPress) {
      case "take-in":
        return takeIn(item, from);
      case "bring-forward":
        return bringForward(item, from);
      case "by-where-he-has-been":
        return hasBeenElsewhere(item) ? bringForward(item, from) : takeIn(item, from);
    }
  };

  const setOut = async (
    target: FeedItem | string,
    from: PressedFrom,
    seats?: ReadonlyMap<string, Seat>,
  ): Promise<FeedActed> => {
    const item = itemOf(target);
    if (item === undefined) return refused(feedWords.gone);
    if (!openable(item)) return refused(feedWords.nothingToOpen);
    const reach = await projectOf(item);
    if (reach === undefined) return refused(feedWords.projectOutOfReach);
    const release = item.session === null ? () => undefined : seams.holdForAPress(item.session);
    try {
      const answer = await store.client.setOutFeedItem(item.id).catch(() => undefined);
      if (answer === undefined) return refused(feedWords.notAnswered);
      if (isServedRefusal(answer)) return refused(answer.detail);
      store.heard(answer.item);
      if (reach !== "home") reach.adopt(answer.settings);
      cameOut(item, from.on);
      await seams.setOutSet(setPressedFor(item, answer.settings, from, seats));
      return { ok: true };
    } finally {
      release();
    }
  };

  const setPressedFor = (
    item: FeedItem,
    settings: readonly Setting[],
    from: Pressed,
    seats: ReadonlyMap<string, Seat> | undefined,
  ): SetPressed<PaneSpecBase> => {
    const arrangement = store.arrangementOf(item);
    const leadAt = settings.findIndex(
      (setting) => setting.weight === "lead" || setting.id === arrangement?.lead,
    );
    const lead = settings[leadAt];
    return {
      things: settings.map((setting) => settingSpecOf(setting)),
      from: onScreen(from),
      mood: arrangement?.mood ?? lead?.mood ?? settings.find((setting) => setting.mood)?.mood,
      shape: arrangement?.shape,
      relation: arrangement?.relation,
      lead: leadAt === -1 ? undefined : leadAt,
      seats: settings.map((setting) => seats?.get(setting.id) ?? setting.seat),
      session: item.session ?? undefined,
      creature: item.creature ?? undefined,
    };
  };

  const takeIn = async (target: FeedItem | string, into: Pressed): Promise<FeedActed> => {
    const item = itemOf(target);
    if (item === undefined) return refused(feedWords.gone);
    const out = thingsOutside(item);
    if (out.length === 0 && !thingsOut(item)) return refused(feedWords.nothingOut);
    const ids = out.map(({ id }) => id);
    const release = seams.keepOffTheRail(ids);
    const taken =
      out.length === 0
        ? { seats: [] }
        : await seams.takeInSet({
            things: out.map(({ spec }) => spec),
            into: onScreen(into),
            mood: store.arrangementOf(item)?.mood,
          });
    const answer = await store.client.takeInFeedItem(item.id).catch(() => undefined);
    if (answer === undefined || isServedRefusal(answer)) {
      release();
      return refused(answer?.detail ?? feedWords.notAnswered);
    }
    store.heard(answer.item);
    sinceOut.delete(item.id);
    if (out.length > 0)
      offerUndo({ item: item.id, into: onScreen(into), seats: seatsById(ids, taken.seats) });
    return { ok: true };
  };

  const offerUndo = (kept: KeptForUndo): void => {
    keptForUndo = kept;
    if (undoEnds !== undefined) clock.clearTimeout(undoEnds);
    setUndoable({ item: kept.item, until: clock.now() + feedTimes.undoTakeInMs });
    undoEnds = clock.setTimeout(endUndo, feedTimes.undoTakeInMs);
  };

  const endUndo = (): void => {
    if (undoEnds !== undefined) clock.clearTimeout(undoEnds);
    undoEnds = undefined;
    keptForUndo = undefined;
    setUndoable(undefined);
  };

  const undoTakeIn = async (): Promise<FeedActed> => {
    const kept = keptForUndo;
    const offer = undoable();
    if (kept === undefined || offer === undefined || clock.now() > offer.until)
      return refused(feedWords.tooLateToUndo);
    endUndo();
    return setOut(kept.item, kept.into, kept.seats);
  };

  const bringForward = (target: FeedItem | string, from?: PressedFrom): FeedActed => {
    const item = itemOf(target);
    if (item === undefined) return refused(feedWords.gone);
    const things = thingsOutside(item).map(({ spec }) => spec);
    if (!seams.bringSetForward({ things })) return refused(feedWords.nothingOut);
    cameOut(item, from?.on);
    return { ok: true };
  };

  const pressLatest = async (
    creature: string,
    from: PressedFrom,
    directory?: string,
  ): Promise<FeedActed | undefined> => {
    const item = store.latestToOpen(creature, directory);
    return item === undefined ? undefined : press(item, from);
  };

  const seen = (target: FeedItem | string): void => {
    const item = itemOf(target);
    if (item === undefined || item.seenAt !== null) return;
    const asked = `${item.id} ${item.stateAt}`;
    if (seenAsked.has(asked)) return;
    seenAsked.add(asked);
    void store.client.seeFeedItem(item.id).then(
      (answer) => {
        if (!isServedRefusal(answer)) store.heard(answer);
      },
      () => seenAsked.delete(asked),
    );
  };

  const itemAct = async (
    target: FeedItem | string,
    ask: (id: string) => ReturnType<FeedStore["client"]["putAwayFeedItem"]>,
  ): Promise<FeedActed> => {
    const item = itemOf(target);
    if (item === undefined) return refused(feedWords.gone);
    const answer = await ask(item.id).catch(() => undefined);
    if (answer === undefined) return refused(feedWords.notAnswered);
    if (isServedRefusal(answer)) return refused(answer.detail);
    store.heard(answer);
    return { ok: true };
  };

  const putAway = async (target: FeedItem | string): Promise<FeedActed> => {
    const item = itemOf(target);
    if (item !== undefined && needsHim(item) && item.needs?.kind === "ask")
      return refused(feedWords.answerItFirst);
    if (item !== undefined) store.noteHisAct(item.id);
    return itemAct(target, (id) => store.client.putAwayFeedItem(id));
  };

  const answer = async (
    target: FeedItem | string,
    given: FeedAnswer,
    by: AnswerBy,
  ): Promise<string | undefined> => {
    const item = store.item(typeof target === "string" ? target : target.id);
    if (!item || !needsHim(item)) return feedWords.requestChanged;
    const needs = item.needs;
    switch (given.kind) {
      case "ask":
        if (needs?.kind !== "ask" || needs.callId !== given.callId) return feedWords.requestChanged;
        return answerTheAsk(item, given, by);
      case "choice":
        if (needs?.kind !== "question" || needs.questionId !== given.questionId)
          return feedWords.requestChanged;
        return item.creature === null
          ? feedWords.answersWithItsKeys
          : seams.answering.answerQuestion(
              item.creature,
              given.questionId,
              given.choice,
              given.model,
            );
      case "accept":
        if (needs?.kind !== "grants" || needs.routineId !== given.routineId)
          return feedWords.requestChanged;
        return item.creature === null
          ? feedWords.answersWithItsKeys
          : seams.answering.acceptGrants(item.creature, given.routineId);
    }
  };

  const answerTheAsk = async (
    item: FeedItem,
    given: Extract<FeedAnswer, { kind: "ask" }>,
    by: AnswerBy,
  ): Promise<string | undefined> => {
    const reach = await projectOf(item);
    const asked = reach === "home" ? seams.answering.homeStore() : reach?.store;
    const sessionId = item.session ?? undefined;
    if (asked === undefined) return feedWords.projectOutOfReach;
    if (sessionId !== undefined) await asked.open(sessionId).catch(() => undefined);
    const answering = { store: asked, approveKey: seams.answering.approveKey() };
    const current = store.item(item.id);
    if (
      !current ||
      !needsHim(current) ||
      current.session !== item.session ||
      current.project !== item.project ||
      current.needs?.kind !== "ask" ||
      current.needs.callId !== given.callId
    )
      return feedWords.requestChanged;
    const held = { sessionId, callId: given.callId };
    return answerHeldAsk(answering, held, given.pick, by, given.reason, given.note);
  };

  const goToNeedingHim = (): FeedItem | undefined => {
    const needing = store
      .items()
      .filter(needsHim)
      .sort((one, other) => other.stateAt.localeCompare(one.stateAt));
    const at = clock.now();
    const repeated =
      lastWent !== undefined && at - lastWent.at <= feedTimes.stepBackWithinMs
        ? needing.findIndex((item) => item.id === lastWent?.id)
        : -1;
    const next = needing[repeated === -1 ? 0 : (repeated + 1) % needing.length];
    lastWent = next === undefined ? undefined : { id: next.id, at };
    setWentTo(next?.id);
    return next;
  };

  return {
    press,
    setOut: (item, from) => setOut(item, from),
    takeIn,
    bringForward,
    undoable,
    undoTakeIn,
    pressLatest,
    seen,
    putAway,
    quiet: (item) => itemAct(item, (id) => store.client.quietFeedItem(id)),
    unquiet: (item) => itemAct(item, (id) => store.client.unquietFeedItem(id)),
    answer,
    goToNeedingHim,
    wentTo,
    dispose: () => {
      if (undoEnds !== undefined) clock.clearTimeout(undoEnds);
      stopFollowingHim?.();
      dispose();
    },
  };
}

function pressedBesideTheConsole(on: PressedOn | undefined): boolean {
  return on === "companion" || (on !== undefined && on !== window);
}

function onScreen({ rect, rises }: Pressed): Pressed {
  return rises === undefined ? { rect } : { rect, rises };
}

function seatsById(
  ids: readonly string[],
  seats: readonly (Seat | undefined)[],
): Map<string, Seat> {
  return new Map(
    ids.flatMap((id, at) => {
      const seat = seats[at];
      return seat === undefined ? [] : [[id, seat] as const];
    }),
  );
}
