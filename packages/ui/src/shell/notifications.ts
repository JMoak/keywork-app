import {
  type NotificationsClient,
  notificationChangeOf,
  rings,
  type ServerFeed,
} from "@keywork-app/client";
import {
  type Digest,
  isServedRefusal,
  type Notice,
  type NotificationSettings,
  type NotificationSettingsChange,
  type NotificationState,
  type Quiet,
} from "@keywork-app/protocol";
import { createMemo, createSignal } from "solid-js";
import { onReconnected } from "./surfaces-store.ts";

export interface KeeperNotifications {
  settings(): NotificationSettings | undefined;
  quiet(): Quiet | null;
  away(): AwayCard | undefined;
  change(change: NotificationSettingsChange): Promise<string | undefined>;
  putAway(): Promise<void>;
  attach(source: NotificationSource): () => void;
  onRing(listener: RingListener): () => void;
}

export interface AwayCard {
  readonly at: string;
  readonly quietEnded: boolean;
  readonly notices: readonly AwayNotice[];
  readonly folded: number;
}

export interface AwayNotice extends Notice {
  readonly workspace: string;
}

export type Ring =
  | { readonly kind: "notice"; readonly workspace: string; readonly notice: Notice }
  | { readonly kind: "away"; readonly workspace: string; readonly notices: readonly Notice[] };

export type RingListener = (ring: Ring) => void;

export interface Heard {
  readonly settings: NotificationSettings;
  readonly quiet: Quiet | null;
  readonly digest: Digest | null;
}

export interface NotificationSource {
  readonly workspace: string;
  heard(): Heard | undefined;
  change(change: NotificationSettingsChange): Promise<string | undefined>;
  putAway(): Promise<void>;
  onRing(listener: RingListener): () => void;
  onQuietBegan(listener: () => void): () => void;
  dispose(): void;
}

export interface NotificationSeams {
  readonly workspace: string;
  readonly client: Pick<
    NotificationsClient,
    "notifications" | "changeNotifications" | "putDigestAway"
  >;
  readonly feed: Pick<ServerFeed, "subscribe" | "onNotice">;
}

export function createKeeperNotifications(): KeeperNotifications {
  const [sources, setSources] = createSignal<readonly NotificationSource[]>([]);
  const listeners = new Set<RingListener>();
  const lead = createMemo(() => sources().find((source) => source.heard() !== undefined));
  const quiet = createMemo(() => lead()?.heard()?.quiet ?? null, null, { equals: sameQuiet });
  const away = createMemo(() => awayAcross(sources()));
  let rangForThisReturn = false;

  const pass = (ring: Ring): void => {
    if (ring.kind === "away") {
      if (rangForThisReturn) return;
      rangForThisReturn = true;
    }
    for (const listener of [...listeners]) listener(ring);
  };

  return {
    settings: () => lead()?.heard()?.settings,
    quiet,
    away,
    change: async (change) => (await lead()?.change(change)) ?? undefined,
    putAway: async () => {
      await Promise.all(sources().map((source) => source.putAway()));
    },
    attach: (source) => {
      for (const replaced of sources().filter((held) => held.workspace === source.workspace)) {
        replaced.dispose();
      }
      setSources((held) => [...held.filter((kept) => kept.workspace !== source.workspace), source]);
      const stopRings = source.onRing(pass);
      const stopQuiet = source.onQuietBegan(() => {
        rangForThisReturn = false;
      });
      return () => {
        stopRings();
        stopQuiet();
        setSources((held) => held.filter((kept) => kept !== source));
        source.dispose();
      };
    },
    onRing: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function createNotificationSource(seams: NotificationSeams): NotificationSource {
  const { workspace, client } = seams;
  const [heard, setHeard] = createSignal<Heard>();
  const listeners = new Set<RingListener>();
  const quietListeners = new Set<() => void>();
  const ring = (rung: Ring): void => {
    for (const listener of [...listeners]) listener(rung);
  };
  const hearQuiet = (quiet: Quiet | null): void => {
    if (quiet !== null) for (const began of [...quietListeners]) began();
  };
  const take = (state: NotificationState): void => {
    hearQuiet(state.quiet);
    setHeard({ settings: state.settings, quiet: state.quiet, digest: state.digest });
  };
  const read = (): void => {
    answered(() => client.notifications()).then(
      (state) => {
        if (servesNotifications(state)) take(state);
      },
      () => undefined,
    );
  };

  const stops = [
    seams.feed.subscribe((envelopes) => {
      for (const envelope of envelopes) {
        const change = notificationChangeOf(envelope);
        if (change === undefined) continue;
        const replay = envelope.payload.replay === true;
        switch (change.kind) {
          case "notice":
            if (!replay && rings(change.notice)) {
              ring({ kind: "notice", workspace, notice: change.notice });
            }
            break;
          case "quiet":
            hearQuiet(change.quiet);
            setHeard((held) => (held === undefined ? held : { ...held, quiet: change.quiet }));
            break;
          case "settings":
            setHeard((held) =>
              held === undefined ? held : { ...held, settings: change.settings },
            );
            break;
          case "digest": {
            const { digest } = change;
            setHeard((held) =>
              held === undefined ? held : { ...held, digest: after(held, change) },
            );
            if (!replay && !change.seen && returnedWithInterrupts(digest)) {
              ring({ kind: "away", workspace, notices: digest.notices.filter(rings) });
            }
            break;
          }
        }
      }
    }),
    onReconnected(seams.feed, read),
  ];
  read();

  return {
    workspace,
    heard,
    change: async (change) => {
      const state = await answered(() => client.changeNotifications(change)).catch(refusedBy);
      if (isServedRefusal(state)) return state.detail;
      if (servesNotifications(state)) take(state);
      return undefined;
    },
    putAway: async () => {
      const digest = heard()?.digest;
      if (digest === null || digest === undefined) return;
      setHeard((held) => (held === undefined ? held : { ...held, digest: null }));
      await answered(() => client.putDigestAway(digest.id)).catch(() => undefined);
    },
    onRing: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onQuietBegan: (listener) => {
      quietListeners.add(listener);
      return () => quietListeners.delete(listener);
    },
    dispose: () => {
      for (const stop of stops) stop();
      listeners.clear();
      quietListeners.clear();
    },
  };
}

export function awayAcross(sources: readonly NotificationSource[]): AwayCard | undefined {
  const standing = sources.flatMap((source) => {
    const digest = source.heard()?.digest;
    return digest === null || digest === undefined ? [] : [{ workspace: source.workspace, digest }];
  });
  if (standing.length === 0) return undefined;
  return {
    quietEnded: standing.some(({ digest }) => digest.reason === "quiet-ended"),
    at:
      standing
        .map(({ digest }) => digest.at)
        .sort()
        .at(-1) ?? "",
    notices: standing
      .flatMap(({ workspace, digest }) =>
        digest.notices.map((notice) => ({ ...notice, workspace })),
      )
      .sort(byWeight),
    folded: standing.reduce((sum, { digest }) => sum + digest.folded, 0),
  };
}

function after(held: Heard, change: { digest: Digest; seen: boolean }): Digest | null {
  if (!change.seen) return change.digest;
  return held.digest?.id === change.digest.id ? null : held.digest;
}

function returnedWithInterrupts(digest: Digest): boolean {
  return digest.reason === "quiet-ended" && digest.notices.some(rings);
}

function byWeight(one: Notice, other: Notice): number {
  const weight = (notice: Notice): number => (notice.tier === "interrupt" ? 0 : 1);
  return weight(one) - weight(other) || one.at.localeCompare(other.at);
}

function sameQuiet(one: Quiet | null, other: Quiet | null): boolean {
  if (one === null || other === null) return one === other;
  return one.reason === other.reason && one.since === other.since && one.until === other.until;
}

function servesNotifications(answer: unknown): answer is NotificationState {
  return typeof answer === "object" && answer !== null && "settings" in answer && "quiet" in answer;
}

function answered<Answer>(ask: () => Promise<Answer>): Promise<Answer> {
  return Promise.resolve().then(ask);
}

function refusedBy(cause: unknown): { refused: "failed"; detail: string } {
  return { refused: "failed", detail: cause instanceof Error ? cause.message : String(cause) };
}
