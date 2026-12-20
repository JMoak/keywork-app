import { expect, test } from "bun:test";
import type { EventStreamOptions } from "@keywork-app/client";
import { contractVersion } from "@keywork-app/protocol";
import { session } from "./bridge.ts";
import { verifiedPair } from "./present.ts";
import { sampleSnapshot } from "./sample.ts";
import type { Snapshot } from "./source.ts";
import { activeItems, connect, feedFrame } from "./source.ts";

test("live changes wait for an unrelated reader, clear a withdrawn result and stop on disconnect", async () => {
  const messages: string[] = [];
  const base = sampleSnapshot(1);
  let items = base.items;
  let notify: EventStreamOptions | undefined;
  const done = Promise.withResolvers<void>();
  const source: Snapshot = {
    ...base,
    live: {
      async feedItems() {
        return { items, gone: [], seq: 8, folded: {}, more: false };
      },
      async *events(options) {
        notify = options;
        options?.onOpen?.();
        await done.promise;
        yield* [];
      },
    },
  };
  const channel = session(
    "",
    "folder",
    (line) => messages.push(line),
    async () => source,
  );
  channel.receive("refresh");
  await Bun.sleep(0);
  channel.receive("open 1 0 1");
  await Bun.sleep(0);
  items = base.items.slice(0, 2);
  notify?.onNotice?.({ kind: "gap", from: 2, to: 7 });
  await Bun.sleep(0);
  expect(messages.at(-1)).toContain("Back to see changes");
  expect(messages.filter((line) => line.startsWith("feed"))).toHaveLength(1);
  channel.receive("close 1");
  expect(messages.some((line) => line.startsWith("feed\t2\t2"))).toBe(true);
  channel.receive("open 2 0 2");
  items = [];
  notify?.onNotice?.({ kind: "gap", from: 8, to: 9 });
  await Bun.sleep(0);
  expect(messages).toContain("feed\t3\t0");
  done.resolve();
  await Bun.sleep(0);
  expect(messages.at(-1)).toBe("unavailable\t4");
  expect(notify?.signal?.aborted).toBe(true);
  channel.dispose();
});

test("the sample goes through the delivery reader, ignores stale selections and cancels a closed read", async () => {
  const messages: string[] = [];
  const channel = session("", undefined, (line) => messages.push(line));
  channel.receive("refresh");
  channel.receive("open 1 0 1");
  await Bun.sleep(0);
  expect(messages.find((line) => line.startsWith("reading"))).toContain("reserve a free seat");
  channel.receive("cycle 1");
  await Bun.sleep(0);
  expect(messages.filter((line) => line.startsWith("reading")).at(-1)).toContain("brief.md");
  channel.receive("cycle 1");
  await Bun.sleep(0);
  expect(messages.filter((line) => line.startsWith("reading")).at(-1)).toContain("invitation.md");
  messages.length = 0;
  channel.receive("refresh");
  channel.receive("open 1 0 2");
  channel.receive("open 2 0 3");
  channel.receive("close 3");
  await Bun.sleep(0);
  expect(messages.some((line) => line.startsWith("reading"))).toBe(false);
  channel.receive("open 2 0 4");
  await Bun.sleep(0);
  expect(messages.find((line) => line.startsWith("reading"))).toContain("Meet the garden team");
  channel.dispose();
});

test("late actions from a closed result cannot control its replacement on the same row", async () => {
  const lines: string[] = [];
  const channel = session("", undefined, (line) => lines.push(line));
  channel.receive("refresh");
  channel.receive("open 1 0 1");
  channel.receive("close 1");
  channel.receive("open 1 0 2");
  await Bun.sleep(0);
  channel.receive("cycle 1");
  channel.receive("close 1");
  channel.receive("open 1 2 1");
  channel.receive("next 2");
  await Bun.sleep(0);
  const results = lines.filter((line) => line.startsWith("reading\t"));
  expect(results).toHaveLength(2);
  expect(results[0]).toContain("reading\t1\t0\t2\t2\tinvitation.md");
  expect(results[1]).toContain("reading\t1\t0\t2\t2\tbrief.md");
  channel.dispose();
});

test("a result without files has a complete inline reader on compact displays", async () => {
  const lines: string[] = [];
  const channel = session("", undefined, (line) => lines.push(line));
  channel.receive("refresh");
  channel.receive("open 1 2 1");
  await Bun.sleep(0);
  const summary = lines.find((line) => line.startsWith("reading\t"));
  expect(summary).toContain("reading\t1\t2\t1\t0\tKeyboard checks");
  expect(summary).toContain("Escape closes the preview.");
  channel.dispose();
});

test("an arbitrary title cannot inject another frame or disclose engine identifiers", () => {
  const first = sampleSnapshot(1).items[0];
  if (!first) throw new Error();
  const line = feedFrame(1, [{ ...first, id: "private-id", title: "one\tstatus\nbad\r\x1fthing" }]);
  expect(line.split("\t")).toHaveLength(11);
  expect(line.split("\t")[10]).toMatch(/^[0-9a-f]{64}$/);
  expect(line.split("\t").slice(4, 7)).toEqual([
    first.creature ?? "Activity",
    first.state,
    "one status bad  thing",
  ]);
  expect(line).not.toContain("private-id");
  expect(line).not.toContain("\n");
  expect(() => verifiedPair("missing-pair")).toThrow();
});

test("attach probes only local workspaces and checks identity and contract before authentication", async () => {
  const ticket = { url: "http://127.0.0.1:4311", token: "test-only" };
  const paths: string[] = [];
  let contract = "unknown";
  const request = async (input: RequestInfo | URL, options?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    paths.push(path);
    expect(options?.redirect).toBe("error");
    if (path === "/doc") {
      expect(options?.headers).toBeUndefined();
      return Response.json({
        info: {
          title: "keywork",
          version: "0",
          workspace: { identity: "abc" },
          "x-keywork-contract": contract,
        },
      });
    }
    expect(new Headers(options?.headers).get("authorization")).toBe("Bearer test-only");
    return Response.json({
      items: sampleSnapshot(1).items,
      gone: [],
      folded: {},
      seq: 5,
      more: false,
    });
  };
  const transport = Object.assign(request, { preconnect: fetch.preconnect });
  expect(
    await connect({ ...ticket, url: "http://example.test" }, "abc", transport),
  ).toBeUndefined();
  expect(paths).toHaveLength(0);
  expect(await connect(ticket, "abc", transport)).toBeUndefined();
  contract = contractVersion;
  expect(await connect(ticket, "different", transport)).toBeUndefined();
  const client = await connect(ticket, "abc", transport);
  if (!client) throw new Error("workspace refused");
  expect(await activeItems(client)).toHaveLength(3);
  expect(paths).toEqual(["/doc", "/doc", "/doc", "/feed"]);
});

test("a failed town still publishes the roster and answers the current draw", async () => {
  const messages: string[] = [];
  const channel = session(
    "",
    undefined,
    (line) => messages.push(line),
    undefined,
    () => {
      throw new Error("bad stage");
    },
  );
  try {
    channel.receive("refresh");
    await Bun.sleep(0);
    expect(messages.find((line) => line.startsWith("town\t1\t3\t"))).toContain("Pip");
    channel.receive("blocks 1 7");
    await Bun.sleep(0);
    expect(messages).toContain("blocks\t1\t7\t");
    expect(messages.some((line) => line.startsWith("unavailable"))).toBe(false);
  } finally {
    channel.dispose();
  }
});

test("the contrast packet reaches the painter and an older camera still draws the town", async () => {
  const view = [640, 480, 0, 0, 0, 0, 0, 0, 450, 640, 480, 0, 0, 0, 0, 0, 0];
  const contrast = [...view, 1, 15, 0xffffff, 0x123456, 0x202020];
  for (const legacy of [false, true]) {
    const messages: string[] = [];
    const requests: (readonly number[])[] = [];
    const channel = session(
      "",
      undefined,
      (line) => messages.push(line),
      undefined,
      () => async (request) => {
        requests.push(request);
        if (legacy && request.length > 17) throw new Error("Invalid town camera");
        return "aabb";
      },
    );
    try {
      channel.receive("refresh");
      await Bun.sleep(0);
      channel.receive("blocks 1 7 " + contrast.join(" "));
      await Bun.sleep(0);
      expect(requests).toEqual(legacy ? [contrast, view] : [contrast]);
      expect(messages).toContain("blocks\t1\t7\taabb");
    } finally {
      channel.dispose();
    }
  }
});
