import type {
  CreatureSummary,
  FeedItem,
  FeedState,
  Message,
  PendingAsk,
  SessionRow,
} from "@keywork-app/protocol";
import { feedItem, servedFeed } from "../feed/testing.ts";
import { aSetting } from "../yard/testing.ts";
import { fakeClient } from "./client-testing.ts";
import { undecidedWorkspace } from "./trust-testing.ts";

export function busyDay(now = Date.now()) {
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const cast = names.map(
    ([slug, name], seed) =>
      ({
        slug,
        name,
        sigil: name.charAt(0),
        created: ago(9000),
        seed,
        skin: "auto",
        workshop: "host",
        models: { strong: "inherit", loop: "inherit", decide: "inherit", vision: "inherit" },
        conversation: `${slug}-talk`,
        threads: 0,
      }) satisfies CreatureSummary,
  );
  const asks: PendingAsk[] = [
    {
      sessionId: "moss-talk",
      callId: "tests",
      tool: "bash",
      arguments: { command },
      askedAt: ago(12),
    },
    {
      sessionId: "pip-talk",
      callId: "notes",
      tool: "edit",
      arguments: { path: "notes/release.md" },
      askedAt: ago(8),
    },
    {
      sessionId: "tam-talk",
      callId: "map",
      tool: "write",
      arguments: { path: "garden/eastern-paths.md" },
      askedAt: ago(3),
    },
  ];
  const rows = cast.map(({ slug, name, conversation }, i): SessionRow => {
    const ask = asks.find((each) => each.sessionId === conversation);
    return {
      id: conversation,
      title: i === 0 ? longTitle : name,
      bot: slug,
      createdAt: ago(9000),
      lastActivityAt: ago(i),
      messageCount: i === 0 ? 240 : 2,
      ...(ask && { working: true, waiting: { asks: 1, tools: [ask.tool] } }),
    };
  });
  const items = Array.from({ length: 317 }, (_, i) => work(i, ago(317 - i)));
  for (const ask of asks) {
    const at = ask.askedAt;
    const title =
      ask.tool === "bash" ? longTitle : ask.tool === "edit" ? "Release notes" : "East garden map";
    const text =
      ask.tool === "bash"
        ? `wants to run ${command.slice(0, 60)}…`
        : `wants to ${ask.tool} ${title.toLowerCase()}`;
    items.push(
      feedItem(ask.callId, items.length + 1, {
        creature: rows.find((row) => row.id === ask.sessionId)?.bot ?? null,
        about: { kind: "conversation", turn: null },
        session: ask.sessionId,
        directory: home,
        title,
        line: { text, by: "engine", at, since: at },
        state: "needs-you",
        tier: "interrupt",
        needs: { kind: "ask", callId: ask.callId, tool: ask.tool },
        set: {
          by: "engine",
          out: false,
          things: [
            { kind: "thread", ref: ask.sessionId, title, standing: "planned", setting: null },
          ],
        },
        at,
        stateAt: at,
        changedAt: at,
      }),
    );
  }
  const served = servedFeed(items);
  const client = fakeClient({
    ...served.client,
    workspace: async () => ({
      ...undecidedWorkspace,
      name: "Home",
      identity: "stead-home",
      anchor: { root: home, source: "launch" },
      trust: "trusted",
      readiness: "undeclared",
    }),
    permissions: async () => ({ trusted: true, bundle: [], workspace: [], session: {} }),
    creatures: async () => cast,
    creature: async (slug) => {
      const member = cast.find((each) => each.slug === slug);
      if (!member) return { refused: "missing", detail: "No such creature." };
      return {
        ...member,
        introduction: "",
        threads: [],
        nextRun: null,
        routines: "",
        usage: { date: ago(0).slice(0, 10), sessions: 1, costNanos: null },
      };
    },
    bots: async () =>
      cast.map(({ slug, sigil }) => ({ name: slug, sigil, source: "project", sessions: 1 })),
    routines: async () => [],
    listCreatureProjects: async () => ({ projects: [] }),
    settings: async () => [],
    reportPlacements: async () => undefined,
    asks: async () => asks,
    sessions: async () => rows,
    session: async (id) => {
      const row = rows.find((each) => each.id === id);
      if (!row) return undefined;
      const messages = Array.from({ length: row.messageCount }, (_, i) => message(i));
      return { ...row, cwd: home, live: true, asOf: 0, messages };
    },
    feedItems: async (query) => ({
      ...(await served.client.feedItems(query)),
      folded: { wren: 64, tam: 32 },
    }),
    setOutFeedItem: async (id) => {
      const item = items.find((each) => each.id === id);
      if (!item?.set || !item.session) return served.client.setOutFeedItem(id);
      const setting = aSetting({
        id: `show-${id}`,
        creature: item.creature,
        sessionId: item.session,
        what: { kind: "thread", ref: item.session, title: item.title },
        at: item.at,
      });
      return { item, settings: [setting] };
    },
  });
  return { home, client, cast, items, asks, command, served };
}

const home = "/home/stead";
const names = [
  ["wren", "Wren"],
  ["moss", "Moss of the Long Western Meadow"],
  ["pip", "Pip"],
  ["tam", "Tam"],
  ["elm", "Elm"],
  ["cress", "Watercress"],
  ["kit", "Kit"],
  ["clove", "Clove"],
  ["alder", "Alder"],
  ["hazel", "Hazel"],
  ["rook", "Rook"],
  ["finch", "Finch"],
  ["ivy", "Ivy"],
  ["fern", "Fern"],
  ["ash", "Ash"],
  ["bramble", "BramblebytheOldOrchardGate"],
] as const;
const longTitle =
  "Check the eastern path and every window seat beside the old orchard before the garden reopens to visitors";
const command = `bun test ${Array.from({ length: 9 }, (_, i) => `garden/paths/eastern-walk-${i + 1}.test.ts`).join(" ")} &&\n  bun run check:paths`;

const activity = {
  working: "Checking the paths between the beds.",
  delivered: "The new signs are ready to read.",
  replied: "The east gate opens at nine.",
  stopped: "The map was missing. I left the old route in place.",
  earned: "The orchard has its first tower.",
} satisfies Record<Exclude<FeedState, "needs-you">, string>;

function work(i: number, at: string): FeedItem {
  const [slug] = names[i % names.length] ?? names[0];
  const garden = ["Orchard", "Nursery", "Greenhouse", "Meadow"][i % 4];
  const state =
    i >= 300
      ? "working"
      : i % 19 === 0
        ? "earned"
        : i % 13 === 0
          ? "stopped"
          : i % 4 === 0
            ? "replied"
            : "delivered";
  const history = i < 200;
  const directory = `/work/${garden}`;
  return feedItem(`work-${i + 1}`, i + 1, {
    creature: slug,
    directory,
    project: directory,
    title: i % 7 === 0 ? `${longTitle} · ${i + 1}` : `${garden} · bed ${i + 1}`,
    line: { text: activity[state], by: "creature", at, since: at },
    state,
    stale: i >= 300 && i < 303,
    at,
    stateAt: at,
    changedAt: at,
    settledAt: state === "working" ? null : at,
    seenAt: history ? at : null,
    putAwayAt: history ? at : null,
    aged: history,
  });
}

function message(i: number): Message {
  const bed = Math.floor(i / 2) + 1;
  const text =
    i % 2 === 0
      ? `Is the path to bed ${bed} clear?`
      : `Yes. I checked bed ${bed} and marked the turn on the map.`;
  return { role: i % 2 === 0 ? "user" : "assistant", parts: [{ type: "text", text }] };
}
