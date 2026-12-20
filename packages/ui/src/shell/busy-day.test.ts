import { feedStates, isServedRefusal } from "@keywork-app/protocol";
import { expect, it } from "vitest";
import { needsHim, onTheFeed } from "../feed/order.ts";
import { busyDay } from "./busy-day-testing.ts";

it("serves the busy day with the same requests on the feed and in the conversations", async () => {
  const { client, command } = busyDay();
  const page = await client.feedItems();
  if (isServedRefusal(page)) throw new Error(page.detail);
  const live = page.items.filter(onTheFeed);
  expect(new Set(live.map((item) => item.state))).toEqual(new Set(feedStates));
  expect(page.items.length - live.length).toBe(200);
  const rows = await client.sessions();
  expect(rows).toHaveLength(16);
  expect((await client.session("wren-talk"))?.messages).toHaveLength(240);
  const waiting = live.filter(needsHim);
  const asks = await client.asks();
  expect(waiting).toHaveLength(3);
  expect(asks).toHaveLength(waiting.length);
  expect(command.length).toBeGreaterThan(200);
  for (const item of waiting) {
    const ask = asks.find((each) => each.sessionId === item.session);
    expect(item.needs).toEqual({ kind: "ask", callId: ask?.callId, tool: ask?.tool });
    expect(rows.find((row) => row.id === item.session)?.waiting?.tools).toEqual([ask?.tool]);
    if (ask?.tool === "bash") expect(ask?.arguments).toEqual({ command });
  }
});
