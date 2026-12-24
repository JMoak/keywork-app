import { expect, test } from "bun:test";
import type { EventStreamOptions } from "@keywork-app/client";
import { contractVersion } from "@keywork-app/protocol";
import { session } from "./bridge.ts";
import { jobKey } from "./jobs.ts";
import { verifiedPair } from "./present.ts";
import { sampleSnapshot } from "./sample.ts";
import type { Snapshot } from "./source.ts";
import { activeItems, connect, NotOpened } from "./source.ts";
import { garden, lastOf, rowsOf, withTalk } from "./testing.ts";

test("live changes reach the rail while a job is open, a withdrawn one leaves it, and all stops on disconnect", async () => {
  const lines: string[] = [];
  const { talk, item, pip } = garden();
  const own = item({ id: "own", title: "Plan the beds", state: "working" });
  let items = [own];
  let notify: EventStreamOptions | undefined;
  const done = Promise.withResolvers<void>();
  const source: Snapshot = {
    ...withTalk(talk, () => items),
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
    "C:/work/garden",
    (line) => lines.push(line),
    async () => source,
  );
  const row = () =>
    rowsOf(lastOf(lines, "jobs")).rows.find(({ key }) => key === jobKey(pip.conversation));
  try {
    channel.receive("refresh");
    await Bun.sleep(2);
    expect(row()).toMatchObject({
      title: "Plan the beds",
      state: "working",
      age: expect.any(String),
    });
    channel.receive(`job-open 1 ${jobKey(pip.conversation)}`);
    await Bun.sleep(2);
    items = [{ ...own, seq: 9, title: "Plan the beds", state: "delivered" }];
    notify?.onNotice?.({ kind: "gap", from: 2, to: 7 });
    await Bun.sleep(2);
    // He goes on reading: the row and the head change, and nothing closes over him.
    expect(row()?.state).toBe("delivered");
    expect(lines.some((line) => line.startsWith("home\t"))).toBe(false);
    channel.receive("home 2");
    items = [];
    notify?.onNotice?.({ kind: "gap", from: 8, to: 9 });
    await Bun.sleep(2);
    // The work is withdrawn. The conversation is still Pip's, and says nothing of it.
    expect(row()).toMatchObject({ title: "Conversation with Pip", state: "idle" });
    done.resolve();
    await Bun.sleep(2);
    expect(lines.at(-1)).toMatch(/^unavailable\t\d+$/);
    expect(notify?.signal?.aborted).toBe(true);
    const mark = lines.length;
    channel.receive(`job-open 3 ${jobKey(pip.conversation)}`);
    channel.receive("job-find -");
    await Bun.sleep(2);
    expect(lines).toHaveLength(mark);
  } finally {
    channel.dispose();
  }
});

test("a workspace that did not open tells the window why in words that cannot forge a frame", async () => {
  const messages: string[] = [];
  const channel = session(
    "folder",
    (line) => messages.push(line),
    async () => {
      throw new NotOpened(["garden did not open", "port 4242 is taken\tstatus\tforged"]);
    },
  );
  channel.receive("refresh");
  await Bun.sleep(0);
  expect(messages).toEqual([
    "unavailable\t2\tgarden did not open\x1fport 4242 is taken status forged",
    "status\tgarden did not open   ·   port 4242 is taken status forged",
  ]);
  channel.dispose();
});

test("the sample's changed files open in the side panel, and an act under another turn reaches nothing", async () => {
  const lines: string[] = [];
  const channel = session("", (line) => lines.push(line), undefined, undefined, {});
  channel.receive("refresh");
  channel.receive(`job-open 1 ${jobKey("sample-times")}`);
  await Bun.sleep(0);
  expect(lastOf(lines, "changes")).toBe(
    "changes\t1\t1\t26\t7\t2\tsrc/invitation.tsx\t18\t4\t\tsrc/times.ts\t8\t3\t",
  );
  channel.receive("change-open 1 1");
  const file = lastOf(lines, "change").split("\t");
  expect(file.slice(0, 4)).toEqual(["change", "1", "1", "1"]);
  expect(file).toHaveLength(5 + 4 * Number(file[4]));
  expect(file.join(" ")).toContain("timeZone");
  channel.receive("run-open 1 7");
  expect(lastOf(lines, "run-output")).toStartWith("run-output\t1\t7\tbun test v1.3.14\x1f");
  const mark = lines.length;
  for (const act of [
    "change-open 2 0",
    "change-open 1 2",
    "run-open 1 99",
    "run-open 0 0",
    "home 1",
  ])
    channel.receive(act);
  expect(lines).toHaveLength(mark);
  channel.dispose();
});

test("late acts from a job he left cannot reach the one he opened since", async () => {
  const lines: string[] = [];
  const channel = session("", (line) => lines.push(line), undefined, undefined, {});
  channel.receive("refresh");
  await Bun.sleep(0);
  channel.receive(`job-open 1 ${jobKey("sample-times")}`);
  channel.receive("home 2");
  channel.receive(`job-open 3 ${jobKey("sample-menu")}`);
  const mark = lines.length;
  for (const act of [
    "change-open 1 0",
    "stop 1",
    "talk-send 1 1 6869",
    `job-open 2 ${jobKey("sample-times")}`,
  ])
    channel.receive(act);
  expect(lines).toHaveLength(mark);
  channel.receive("change-open 3 0");
  const files = lines.filter((line) => line.startsWith("change\t"));
  expect(files).toHaveLength(1);
  expect(files[0]).toStartWith("change\t3\t1\t0\t");
  expect(files[0]).toContain("useOutsidePress");
  channel.dispose();
});

test("a job that is gone sends him home with the reason, and one without changes says there are none", async () => {
  const lines: string[] = [];
  const channel = session("", (line) => lines.push(line), undefined, undefined, {});
  channel.receive("refresh");
  await Bun.sleep(0);
  channel.receive(`job-open 1 ${jobKey("long gone")}`);
  expect(lines.slice(-2)).toEqual(["home\t1", "notice\t1\tThis job is no longer here."]);
  channel.receive(`job-open 2 ${jobKey("sample-photos")}`);
  expect(lastOf(lines, "changes")).toBe("changes\t2\t1\t0\t0\t0");
  expect(lastOf(lines, "chat")).toContain("4.2 MB to 610 KB");
  channel.dispose();
});

test("a list he opened gives back the row he was shown, and only once", async () => {
  const lines: string[] = [];
  const channel = session("", (line) => lines.push(line), undefined, undefined, {});
  const say = async (act: string) => {
    channel.receive(act);
    await Bun.sleep(0);
  };
  try {
    await say("refresh");
    await say("choose 0 agent open -");
    expect(lastOf(lines, "choices").split("\t").slice(0, 5)).toEqual([
      "choices",
      "0",
      "agent",
      "",
      "6",
    ]);
    // He types; the row he takes keeps the number it was first offered under.
    await say(`choose 0 agent open ${Buffer.from("gpt mini").toString("hex")}`);
    expect(lastOf(lines, "choices").split("\t").slice(4, 8)).toEqual([
      "1",
      "ChatGPT",
      "4",
      "GPT-5.5 mini",
    ]);
    await say("choose 0 agent take 4");
    const controls = lastOf(lines, "controls").split("\t");
    // Another program works in its own default mode.
    expect(controls.slice(-12)).toEqual([
      ...["agent", "ChatGPT", "GPT-5.5 mini", "1"],
      ...["effort", "High", "", "1"],
      ...["asks", "Auto", "", "1"],
    ]);
    const mark = lines.length;
    for (const act of [
      "choose 0 agent take 0",
      "choose 1 agent open -",
      "choose 0 nothing open -",
      "choose 0 agent open zz",
      "choose 0 agent open - more",
    ])
      await say(act);
    expect(lines).toHaveLength(mark);
    // The model with no program behind it: the engine's one level in plain words, no list.
    await say("choose 0 agent open -");
    await say("choose 0 agent take 5");
    expect(lastOf(lines, "controls").split("\t").slice(-4)).toEqual([
      "asks",
      "Asks before it acts",
      "",
      "0",
    ]);
    await say("choose 0 asks open -");
    expect(lastOf(lines, "choices").split("\t").slice(2, 5)).toEqual([
      "asks",
      "Nothing matches.",
      "0",
    ]);
    await say("choose 0 project open -");
    await say("choose 0 project take 3");
    expect(lines.at(-1)).toBe("folder\tChoose a folder for Pip to work in");
  } finally {
    channel.dispose();
  }
});

test("a pair of files that was never verified does not start", () => {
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

test("a failed town still publishes the roster and the jobs and answers the current draw", async () => {
  const messages: string[] = [];
  const channel = session(
    "",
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
    expect(rowsOf(lastOf(messages, "jobs")).rows).toHaveLength(6);
    channel.receive("blocks 1 7 0 1 -");
    await Bun.sleep(0);
    expect(messages).toContain("blocks\t1\t7\t");
    expect(messages.some((line) => line.startsWith("unavailable"))).toBe(false);
  } finally {
    channel.dispose();
  }
});

test("pictures drawn ahead follow the first, each with its time and the turn it shows", async () => {
  const view = [640, 480, 0, 0, 0, 0, 0, 100, 450, 640, 480, 1000, 0, 1, 0, 0, 0];
  const messages: string[] = [];
  const asked: unknown[] = [];
  const channel = session(
    "",
    (line) => messages.push(line),
    undefined,
    () => async (request, serial, base, ahead, glide, later) => {
      asked.push([request.length, serial, base, ahead, glide]);
      later?.({ hex: "ccdd", at: 160, turn: 330, eye: 0 });
      later?.({ hex: "eeff", at: 220, turn: 570, eye: 0 });
      return "aabb";
    },
  );
  try {
    channel.receive("refresh");
    await Bun.sleep(0);
    channel.receive(`blocks 1 7 448 16 40 ${view.join(" ")}`);
    await Bun.sleep(0);
    expect(asked).toEqual([[17, 7, 448, 16, 40]]);
    // The first picture says where the turn stands 40 ms in; the rest follow in order.
    const drawn = messages.filter((line) => /^(blocks|ahead)\t/.test(line));
    expect(drawn).toEqual([
      "blocks\t1\t7\taabb\t370\t0",
      "ahead\t1\t7\t1\t160\t330\t0\tccdd",
      "ahead\t1\t7\t2\t220\t570\t0\teeff",
    ]);
    // A request whose ahead count or glide is not a number draws nothing.
    channel.receive(`blocks 1 8 0 x - ${view.join(" ")}`);
    channel.receive(`blocks 1 9 0 1 -5 ${view.join(" ")}`);
    await Bun.sleep(0);
    expect(asked).toHaveLength(1);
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
      channel.receive("blocks 1 7 0 1 - " + contrast.join(" "));
      await Bun.sleep(0);
      expect(requests).toEqual(legacy ? [contrast, view] : [contrast]);
      expect(messages).toContain("blocks\t1\t7\taabb");
    } finally {
      channel.dispose();
    }
  }
});

test("an engine that goes away is looked for again, and the job he had open is still open", async () => {
  const lines: string[] = [];
  const { talk, item, pip } = garden();
  const items = [item({ id: "own", title: "Plan the beds", state: "working" })];
  let gone = Promise.withResolvers<void>();
  let answers = true;
  let opened = 0;
  const channel = session(
    "C:/work/garden",
    (line) => lines.push(line),
    async () => {
      opened++;
      if (!answers) throw new NotOpened(["Stead did not open"]);
      const { promise } = gone;
      return {
        ...withTalk(talk, () => items),
        live: {
          feedItems: async () => ({ items, gone: [], seq: 8, folded: {}, more: false }),
          async *events(options) {
            options?.onOpen?.();
            await promise;
            yield* [];
          },
        },
      };
    },
  );
  try {
    channel.receive("refresh");
    await Bun.sleep(2);
    channel.receive(`job-open 1 ${jobKey(pip.conversation)}`);
    await Bun.sleep(2);
    const before = lastOf(lines, "job");
    answers = false;
    gone.resolve();
    gone = Promise.withResolvers();
    await Bun.sleep(320);
    // The first look finds nothing, and he is not asked to do anything about it.
    expect(opened).toBe(2);
    expect(lines.filter((line) => line.startsWith("unavailable"))).toEqual([
      expect.stringMatching(/^unavailable\t\d+$/),
    ]);
    answers = true;
    const mark = lines.length;
    await Bun.sleep(1_050);
    expect(opened).toBe(3);
    expect(lastOf(lines.slice(mark), "job")).toBe(before);
    expect(rowsOf(lastOf(lines.slice(mark), "jobs")).rows).toHaveLength(2);
  } finally {
    channel.dispose();
  }
});
