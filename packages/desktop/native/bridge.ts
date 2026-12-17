import { dirname } from "node:path";
import { createInterface } from "node:readline";
import { isDeepStrictEqual } from "node:util";
import type { FeedItem } from "@keywork-app/protocol";
import { townStage } from "./blocks.ts";
import { presenter } from "./present.ts";
import { sampleSnapshot } from "./sample.ts";
import { feedFrame, type Snapshot, textFrame, workspaceSnapshot } from "./source.ts";
import { makeTalk } from "./talk.ts";
import { contactBook, townFrame } from "./town.ts";
import { watch } from "./watch.ts";

export function session(
  directory: string,
  folder: string | undefined,
  emit: (line: string) => void,
  attach = workspaceSnapshot,
) {
  let snapshot: Snapshot | undefined;
  let revision = 0;
  let disposed = false;
  let stop = () => {};
  let active: number | undefined;
  let waiting: Snapshot | undefined;
  const preview = presenter(directory);
  let lastOpen = 0;
  let talk: ReturnType<typeof makeTalk> | undefined;
  let book: ReturnType<typeof contactBook> | undefined;
  let stage: ReturnType<typeof townStage> | undefined;
  async function draw(rev: string | undefined, id: string | undefined, dimensions: string[]) {
    if (!stage || rev !== String(revision) || !id || !/^\d{1,16}$/.test(id)) return;
    const paint = stage;
    let data = "";
    try {
      data = await paint(dimensions.map(Number));
    } catch {
      // A rejected drawing must not disconnect the feed or the conversation.
    }
    if (!disposed && stage === paint && rev === String(revision))
      emit(["blocks", rev, id, data].join("\t"));
  }
  async function publishTown(current: number, items: readonly FeedItem[]) {
    stage = undefined;
    const people = book ? await book.read().catch(() => []) : [];
    if (!disposed && snapshot && current === revision) {
      stage = townStage(people, snapshot);
      emit(townFrame(current, people, items));
    }
  }
  function detach() {
    stop();
    talk?.dispose();
    talk = undefined;
    book = undefined;
    stage = undefined;
    release();
    snapshot = undefined;
  }
  function release() {
    preview.close();
    active = undefined;
    waiting = undefined;
  }
  function finishReading() {
    const next = waiting;
    release();
    if (next) changed(next);
  }
  function changed(next: Snapshot) {
    if (disposed || !snapshot) return;
    const old = snapshot.items;
    if (
      Math.min(old.length, 500) === Math.min(next.items.length, 500) &&
      next.items.slice(0, 500).every((entry, i) => sameResult(entry, old[i]))
    ) {
      snapshot = next;
      waiting = undefined;
      return;
    }
    const selected = active === undefined ? undefined : old[active];
    if (selected && next.items.some((item) => sameResult(item, selected))) {
      if (!waiting) emit("status\tFeed updated   ·   Back to see changes");
      waiting = next;
      return;
    }
    release();
    snapshot = next;
    emit(feedFrame(++revision, next.items));
    void publishTown(revision, next.items);
    emit("status\tFeed updated   ·   Ctrl+T opens Chat");
  }
  function lost() {
    if (disposed) return;
    detach();
    emit(`unavailable\t${++revision}`);
  }

  async function refresh() {
    const request = ++revision;
    detach();
    try {
      const next = folder ? await attach(folder) : sampleSnapshot(request);
      if (disposed || request !== revision) return;
      const frame = feedFrame(request, next.items);
      snapshot = next;
      if (!folder || next.talk) {
        book = contactBook(next.talk);
        talk = makeTalk(next.talk, emit, book);
      }
      emit(frame);
      void publishTown(request, next.items);
      emit(
        "status\t" +
          (folder
            ? "Feed is read-only   ·   Ctrl+T opens Chat"
            : "Offline sample   ·   F5 changes the invitation") +
          (next.items.length > 500 ? "   ·   First 500 items" : ""),
      );
      stop = watch(next, changed, lost);
    } catch {
      if (disposed || request !== revision) return;
      lost();
    }
  }
  function receive(input: string) {
    if (disposed) return;
    if (input === "refresh") {
      void refresh();
      return;
    }
    if (input.startsWith("talk ") || input.startsWith("talk-")) {
      talk?.receive(input);
      return;
    }
    const [verb, ...args] = input.split(" ");
    if (verb === "blocks") {
      void draw(args[0], args[1], args.slice(2));
      return;
    }
    if (verb !== "open") {
      if (active === undefined || args.length !== 1 || args[0] !== String(lastOpen)) return;
      if (verb === "close") finishReading();
      else if (verb === "cycle") preview.cycle();
      else if (verb === "previous" || verb === "next") preview.press(verb === "previous" ? 19 : 20);
      return;
    }
    if (!snapshot || (args.length !== 3 && args.length !== 12)) return;
    const [rev, id, serial, ...bounds] = args;
    const index = Number(id);
    const request = Number(serial);
    if (
      rev !== String(revision) ||
      !Number.isSafeInteger(request) ||
      request <= lastOpen ||
      !id ||
      !/^\d+$/.test(id) ||
      index >= 500 ||
      !snapshot.items[index]
    )
      return;
    active = index;
    lastOpen = request;
    const started = revision;
    const current = () =>
      request === lastOpen && active === index && revision === started && !disposed;
    preview.open(snapshot, index, bounds.map(Number), {
      read(count, body) {
        if (current()) emit(textFrame(started, index, request, count, body));
      },
      hint(text) {
        if (current()) emit(["hint", request, text].join("\t"));
      },
      back() {
        if (!current()) return;
        emit(["back", started, index, request].join("\t"));
        finishReading();
      },
    });
  }
  return {
    receive,
    dispose() {
      disposed = true;
      detach();
    },
  };
}

function sameResult(item: FeedItem, previous: FeedItem | undefined) {
  if (!previous || previous.id !== item.id) return false;
  return item === previous || isDeepStrictEqual(resultFields(item), resultFields(previous));
}

function resultFields(item: FeedItem) {
  const {
    seq: _seq,
    changedAt: _changed,
    seenAt: _seen,
    openedAt: _opened,
    quietedAt: _quiet,
    tier: _tier,
    held: _held,
    ...result
  } = item;
  return result;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const sample = args.length === 1 && args[0] === "--sample";
  if (!sample && !(args.length === 2 && args[0] === "--workspace" && args[1])) process.exit(2);
  const connection = session(dirname(process.execPath), sample ? undefined : args[1], (line) =>
    process.stdout.write(`${line}\n`),
  );
  const lines = createInterface({ input: process.stdin });
  lines.on("line", connection.receive);
  lines.once("close", () => connection.dispose());
}
