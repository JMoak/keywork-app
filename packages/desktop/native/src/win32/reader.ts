import { createHash } from "node:crypto";
import { dirname } from "node:path";
import { createInterface } from "node:readline";
import {
  emptyProjection,
  feedChangeOf,
  historyEnvelopes,
  project,
  projectAll,
  replayBase,
  type SessionProjection,
  type ToolRun,
  toolRowSpans,
} from "@keywork-app/client";
import { type FeedItem, isServedRefusal } from "@keywork-app/protocol";
import { session } from "../../bridge.ts";
import { sampleSnapshot } from "../../sample.ts";
import { maxKept, type Snapshot, workspaceSnapshot } from "../../source.ts";
import type { TalkClient } from "../../talk.ts";
import { clean } from "../../town.ts";

export const readerEntry = import.meta.path;

if (import.meta.main) {
  const args = process.argv.slice(2);
  const sample = args.length === 1 && args[0] === "--sample";
  if (!sample && !(args.length === 2 && args[0] === "--workspace" && args[1])) process.exit(2);
  const display = presentation(sample);
  const connection = session(
    dirname(process.execPath),
    sample ? undefined : args[1],
    display.emit,
    display.attach,
  );
  const input = createInterface({ input: process.stdin });
  input.on("line", (line) => {
    display.select(line);
    connection.receive(line);
  });
  input.once("close", connection.dispose);
}

function presentation(sample: boolean) {
  let dates = new Map<string, number>();
  let selected: ReturnType<typeof toolSteps> | undefined;
  const send = (line: string) => process.stdout.write(line + "\n");

  function select(line: string) {
    if (line.startsWith("talk-pick ")) {
      const [, epoch, turn] = line.split(" ");
      selected = toolSteps(Number(epoch), Number(turn), send);
    } else if (line === "refresh" || line.startsWith("talk ") || line.startsWith("talk-close ")) {
      selected = undefined;
    }
  }

  function emit(line: string) {
    send(line);
    if (line.startsWith("chat\t")) {
      const [, epoch, turn, ready] = line.split("\t", 4);
      selected?.opened(Number(epoch), Number(turn), ready === "1");
    } else if (line.startsWith("feed\t")) {
      const [, revision, count, ...rows] = line.split("\t");
      if (sample) record(dates, sampleSnapshot(Number(revision)).items);
      const times = rows.filter((_, i) => i % 4 === 0).map((key) => dates.get(key) ?? 0);
      send(["dates", revision, count, ...times].join("\t"));
    }
  }

  async function attach(folder: string): Promise<Snapshot> {
    const local = new Map<string, number>();
    dates = local;
    const snapshot = await workspaceSnapshot(folder);
    record(local, snapshot.items);
    const { live, talk } = snapshot;
    if (live) {
      snapshot.live = {
        async feedItems(options) {
          const page = await live.feedItems(options);
          if (!isServedRefusal(page)) record(local, page.items);
          return page;
        },
        async *events(options) {
          for await (const event of live.events(options)) {
            const change = feedChangeOf(event);
            if (change) record(local, [change.item]);
            yield event;
          }
        },
      };
    }
    if (talk) snapshot.talk = observe(talk, () => selected);
    return snapshot;
  }
  return { emit, attach, select };
}

function record(dates: Map<string, number>, items: readonly FeedItem[]) {
  for (const item of items) {
    const key = createHash("sha256").update(item.id).digest("hex");
    const at = Date.parse(item.stateAt);
    dates.set(key, at > 0 ? Math.floor(at / 1000) : 0);
    if (dates.size > maxKept) dates.delete(dates.keys().next().value ?? "");
  }
}

function observe(
  client: TalkClient,
  current: () => ReturnType<typeof toolSteps> | undefined,
): TalkClient {
  return {
    ...client,
    async session(id) {
      const steps = current();
      const detail = await client.session(id);
      if (
        steps &&
        steps === current() &&
        detail?.id === id &&
        !detail.endedAt &&
        detail.asOf >= steps.cursor()
      ) {
        steps.replay(
          projectAll(replayBase(detail), historyEnvelopes(detail).slice(-240)),
          detail.asOf,
        );
      }
      return detail;
    },
    async *events(options) {
      const steps = current();
      for await (const event of client.events(options)) {
        if (
          steps &&
          steps === current() &&
          !options?.signal?.aborted &&
          event.sessionId === options?.session &&
          event.id > steps.cursor()
        ) {
          steps.update(event);
        }
        yield event;
      }
    },
  };
}

function toolSteps(epoch: number, turn: number, send: (line: string) => void) {
  let state = emptyProjection;
  let cursor = 0;
  let ready = false;
  let previous = "";
  const durations = new Map<string, number>();
  function publish() {
    if (!ready) return;
    const start = state.entries.findLastIndex((item) => item.kind === "user");
    const runs = state.entries
      .slice(start + 1)
      .flatMap((item) => (item.kind === "tool" ? [item.run] : []))
      .slice(-12);
    if (!runs.length && !previous) return;
    const fields = runs.flatMap((run) => {
      if (!run.replay && run.durationMs !== undefined) durations.set(run.callId, run.durationMs);
      return step(run, durations.get(run.callId));
    });
    const line = ["steps", epoch, turn, runs.length, ...fields].join("\t");
    if (line !== previous) send(line);
    previous = line;
  }
  return {
    cursor: () => cursor,
    replay(next: SessionProjection, id: number) {
      state = next;
      cursor = id;
    },
    opened(e: number, t: number, connected: boolean) {
      if (epoch !== e || turn !== t) return;
      ready = connected;
      publish();
    },
    update(event: Parameters<typeof project>[1]) {
      cursor = event.id;
      if (event.type === "turn.started") {
        state = emptyProjection;
        durations.clear();
      }
      if (
        event.type === "turn.started" ||
        event.type === "tool.started" ||
        event.type === "tool.finished" ||
        event.type === "gate.permission"
      ) {
        state = project(state, event);
        publish();
      }
    },
  };
}

function step(run: ToolRun, duration: number | undefined) {
  const spans = toolRowSpans(run);
  const head = spans.find((part) => part.part === "head")?.text ?? run.name;
  const outcome = spans.find((part) => part.part === "outcome" || part.part === "live");
  const time = duration === undefined ? "" : " · " + (duration / 1000).toFixed(1) + " s";
  const tail = outcome?.tone === "ok" ? "ok" : (outcome?.text.replace(/^\s*·\s*/, "") ?? run.phase);
  return [
    outcome?.tone === "bad" ? 1 : 0,
    clean(head.slice(0, 160) + time + " · " + tail.slice(0, 48)),
  ];
}
