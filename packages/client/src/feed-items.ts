import type {
  BusEnvelope,
  FeedChange,
  FeedItem,
  FeedItemAnswer,
  FeedPage,
  FeedSetOut,
  ServedRefusal,
} from "@keywork-app/protocol";
import { type RanchRequest, servedRefusalOf } from "./ranch.ts";

export interface FeedPageAsked {
  readonly after?: number | undefined;
  readonly limit?: number | undefined;
}

export interface FeedItemsClient {
  feedItems(asked?: FeedPageAsked): Promise<FeedPage | ServedRefusal>;
  seeFeedItem(id: string): Promise<FeedItem | ServedRefusal>;
  putAwayFeedItem(id: string): Promise<FeedItem | ServedRefusal>;
  quietFeedItem(id: string): Promise<FeedItem | ServedRefusal>;
  unquietFeedItem(id: string): Promise<FeedItem | ServedRefusal>;
  setOutFeedItem(id: string): Promise<FeedSetOut | ServedRefusal>;
  takeInFeedItem(id: string): Promise<FeedSetOut | ServedRefusal>;
}

export const feedItemOperations = {
  feedItems: "listFeed",
  seeFeedItem: "seeFeedItem",
  putAwayFeedItem: "putAwayFeedItem",
  quietFeedItem: "quietFeedItem",
  unquietFeedItem: "unquietFeedItem",
  setOutFeedItem: "setOutFeedItem",
  takeInFeedItem: "takeInFeedItem",
} as const satisfies Record<keyof FeedItemsClient, string>;

export function feedItemRoutes(request: RanchRequest): FeedItemsClient {
  const itemOf = async (method: string, id: string, act: string) => {
    const response = await request(method, `/feed/${encodeURIComponent(id)}/${act}`);
    return (await servedRefusalOf(response)) ?? ((await response.json()) as FeedItemAnswer).item;
  };
  const setOf = async (id: string, act: string) => {
    const response = await request("POST", `/feed/${encodeURIComponent(id)}/${act}`);
    return (await servedRefusalOf(response)) ?? ((await response.json()) as FeedSetOut);
  };
  return {
    feedItems: async (asked = {}) => {
      const response = await request("GET", feedPath(asked));
      return (await servedRefusalOf(response)) ?? ((await response.json()) as FeedPage);
    },
    seeFeedItem: (id) => itemOf("POST", id, "seen"),
    putAwayFeedItem: (id) => itemOf("POST", id, "put-away"),
    quietFeedItem: (id) => itemOf("POST", id, "quiet"),
    unquietFeedItem: (id) => itemOf("DELETE", id, "quiet"),
    setOutFeedItem: (id) => setOf(id, "set-out"),
    takeInFeedItem: (id) => setOf(id, "take-in"),
  };
}

export function feedChangeOf(envelope: BusEnvelope): FeedChange | undefined {
  return envelope.type === "feed.item" ? envelope.payload : undefined;
}

function feedPath({ after, limit }: FeedPageAsked): string {
  const query = new URLSearchParams();
  if (after !== undefined && after > 0) query.set("after", String(after));
  if (limit !== undefined) query.set("limit", String(limit));
  const said = query.toString();
  return said === "" ? "/feed" : `/feed?${said}`;
}
