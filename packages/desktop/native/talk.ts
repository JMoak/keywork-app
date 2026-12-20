import {
  type ConsoleClient,
  closesTurn,
  emptyProjection,
  historyEnvelopes,
  PromptRefusal,
  project,
  projectAll,
  replayBase,
  type SessionProjection,
} from "@keywork-app/client";
import { isServedRefusal } from "@keywork-app/protocol";
import { makeAsks } from "./asks.ts";
import { type Contact, clean, contactBook } from "./town.ts";

export type TalkClient = Pick<
  ConsoleClient,
  "creatures" | "creature" | "events" | "session" | "prompt" | "asks" | "answerAsk"
>;
type Emit = (line: string) => void;
const streamPaintMs = 100;
const uncertain = "Delivery unconfirmed. Check the conversation before sending again.";

export type ChatLine = {
  role: "user" | "assistant" | "status" | "failure" | "notice";
  text: string;
};

type Example = NonNullable<Contact["example"]> & { history?: ChatLine[] };

export interface Practice {
  conversation: string;
  sheet: string;
  settle(): void;
}

export function makeTalk(
  client: TalkClient | undefined,
  emit: Emit,
  book = contactBook(client),
  practice?: Practice,
) {
  let epoch = 0;
  let opened = false;
  let turn = 0;
  let contacts: Contact[] = [];
  let selected: ReturnType<typeof conversation> | undefined;
  let disposed = false;

  async function roster(request: number) {
    close();
    epoch = request;
    opened = true;
    let error = "";
    let rows: Contact[] = [];
    try {
      rows = await book.read(true);
    } catch {
      error = "Could not list conversations. Try again (F5).";
    }
    if (!opened || request !== epoch) return;
    contacts = rows;
    const pairs = rows.flatMap(({ key, slug, name }) => [
      key,
      client ? clean(`${name} · ${slug}`.slice(0, 150)) : name,
    ]);
    emit(["roster", epoch, rows.length, ...pairs].join("\t"));
    if (!rows.length)
      emit(
        ["notice", epoch, 0, error || "No existing conversations. Start one in Stead first."].join(
          "\t",
        ),
      );
  }

  function receive(line: string) {
    if (disposed || line.length > 48200) return;
    const [verb, request, requestedTurn, ...args] = line.split(" ");
    if (
      verb === "talk" &&
      requestedTurn === undefined &&
      positive(request) &&
      Number(request) > epoch
    ) {
      void roster(Number(request));
      return;
    }
    if (!opened || request !== String(epoch)) return;
    if (verb === "talk-close" && requestedTurn === undefined) {
      close();
      return;
    }
    const [id, value] = args;
    if (
      verb === "talk-pick" &&
      args.length === 1 &&
      positive(requestedTurn) &&
      Number(requestedTurn) > turn
    ) {
      const contact = id && /^(0|[1-9]\d?)$/.test(id) && contacts[Number(id)];
      if (!contact) return;
      selected?.dispose();
      turn = Number(requestedTurn);
      selected = conversation(client, contact, epoch, turn, emit, practice);
      return;
    }
    if (!selected || requestedTurn !== String(turn) || !positive(id) || args.length !== 2) return;
    if (verb === "talk-send") selected.send(Number(id), draft(value));
    if (verb === "talk-answer" && (value === "allow" || value === "deny"))
      selected.answer(Number(id), value);
  }

  function close() {
    selected?.dispose();
    selected = undefined;
    contacts = [];
    turn = 0;
    opened = false;
  }

  return {
    receive,
    dispose() {
      disposed = true;
      close();
    },
  };
}

function conversation(
  client: TalkClient | undefined,
  contact: Contact,
  epoch: number,
  turn: number,
  emit: Emit,
  practice?: Practice,
) {
  const controller = new AbortController();
  const { signal } = controller;
  const { conversation: id, name, slug } = contact;
  const example: Example | undefined = contact.example;
  if (example) example.history ??= [{ role: "assistant", text: example.body }];
  const asks = client && makeAsks(client, id, epoch, turn, emit);
  let last = 0;
  let pending: number | undefined;
  let ready = false;
  let redraw: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let state = emptyProjection;
  let cursor = 0;
  function chat(lines: ChatLine[]) {
    const fields = lines.flatMap(({ role, text }) => [role, text.replaceAll("\n", "\x1f")]);
    emit(["chat", epoch, turn, ready ? 1 : 0, clean(name), lines.length, ...fields].join("\t"));
  }
  const sent = (serial: number, ok: boolean, text: string) =>
    emit(["sent", epoch, turn, serial, ok ? 1 : 0, text].join("\t"));

  function paint() {
    clearTimeout(redraw);
    redraw = undefined;
    if (!signal.aborted)
      chat(example?.history ? recent(example.history, name) : transcript(state, name));
  }

  function dispose() {
    ready = false;
    controller.abort();
    clearTimeout(redraw);
    clearTimeout(deadline);
    asks?.dispose();
  }

  function unavailable() {
    if (signal.aborted) return;
    dispose();
    chat([{ role: "notice", text: "Conversation unavailable. Try again (F5)." }]);
    if (pending !== undefined) sent(pending, false, uncertain);
  }

  async function matches(current: TalkClient) {
    const detail = await current.creature(slug);
    return !isServedRefusal(detail) && detail.slug === slug && detail.conversation === id;
  }

  async function answer(seq: number, choice: "allow" | "deny") {
    if (
      !client &&
      ready &&
      example &&
      practice?.conversation === id &&
      practice.sheet &&
      seq === 1
    ) {
      practice.sheet = "";
      emit(["ask", epoch, turn, 2, ""].join("\t"));
      practice.settle();
      return;
    }
    if (!client || !ready) return;
    try {
      if (!(await matches(client))) return unavailable();
      if (ready) await asks?.answer(seq, choice);
    } catch {
      unavailable();
    }
  }

  async function listen(current: TalkClient) {
    async function reconcile() {
      const detail = await current.session(id);
      if (signal.aborted) return;
      if (
        !detail ||
        detail.id !== id ||
        detail.endedAt ||
        !Number.isSafeInteger(detail.asOf) ||
        detail.asOf < cursor
      )
        throw new Error("Missing or outdated conversation");
      state = projectAll(replayBase(detail), historyEnvelopes(detail).slice(-240));
      cursor = detail.asOf;
      paint();
    }

    await reconcile();
    if (signal.aborted) return;
    let recovery: Promise<void> | undefined;
    deadline = setTimeout(unavailable, 8000);
    const stream = current.events({
      session: id,
      since: cursor,
      signal,
      onOpen() {
        if (signal.aborted) return;
        clearTimeout(deadline);
        ready = true;
        paint();
        void asks?.refresh();
      },
      onNotice(event) {
        if (event.kind !== "gap" || signal.aborted) return;
        void asks?.refresh();
        recovery = (recovery ?? Promise.resolve()).then(reconcile).catch(unavailable);
      },
      pause: async () => unavailable(),
    });
    for await (const event of stream) {
      if (recovery) {
        await recovery;
        recovery = undefined;
      }
      if (signal.aborted) return;
      if (event.type === "session.removed" && event.payload.sessionId === id) break;
      if (
        event.type === "creature.changed" &&
        event.payload.slug === slug &&
        (event.payload.change === "removed" || event.payload.change === "conversation")
      )
        break;
      if (event.sessionId !== id || event.id <= cursor) continue;
      cursor = event.id;
      if (event.type === "gate.ask" || event.type === "gate.permission") void asks?.refresh();
      if (closesTurn(event) || event.type === "session.tree" || event.type === "engine.error") {
        await reconcile();
        if (
          !signal.aborted &&
          event.type === "turn.completed" &&
          event.payload.message.role === "assistant"
        )
          emit(["replied", epoch, turn].join("\t"));
        void asks?.refresh();
        continue;
      }
      if (event.type !== "turn.started" && event.type !== "turn.delta") continue;
      if (event.type === "turn.delta" && event.payload.delta.type !== "text") continue;
      state = project(state, event);
      redraw ??= setTimeout(() => {
        try {
          paint();
        } catch {
          unavailable();
        }
      }, streamPaintMs);
    }
    unavailable();
  }

  async function submit(serial: number, text: string, current: TalkClient) {
    pending = serial;
    let submitted = false;
    try {
      const same = await matches(current);
      if (signal.aborted) return;
      if (!same) {
        sent(serial, false, "Conversation changed. Nothing sent.");
        pending = undefined;
        unavailable();
        return;
      }
      submitted = true;
      const result = await current.prompt(id, text, "queue");
      if (signal.aborted) return;
      if (result === "missing") {
        sent(serial, false, "Conversation no longer exists. Nothing sent.");
        pending = undefined;
        unavailable();
      } else sent(serial, true, result === "queued" ? "Queued after the current turn." : "Sent.");
    } catch (error) {
      if (signal.aborted) return;
      if (!submitted) sent(serial, false, "Could not verify this conversation. Nothing sent.");
      else
        sent(
          serial,
          false,
          error instanceof PromptRefusal ? "Stead declined this message. Draft kept." : uncertain,
        );
    } finally {
      pending = undefined;
    }
  }

  function send(serial: number, text: string | undefined) {
    if (serial <= last) return;
    last = serial;
    if (!ready || pending !== undefined || !text) {
      sent(serial, false, "Not sent. Check the conversation and draft.");
      return;
    }
    if (client) {
      void submit(serial, text, client);
    } else if (example?.history) {
      example.history.push({ role: "user", text }, { role: "assistant", text: example.answer });
      example.history = recent(example.history, name);
      sent(serial, true, "Offline sample · No message left this window.");
      paint();
      emit(["replied", epoch, turn].join("\t"));
    }
  }

  if (client) void listen(client).catch(unavailable);
  else {
    ready = true;
    paint();
    if (example && practice?.conversation === id && practice.sheet)
      emit(["ask", epoch, turn, 1, practice.sheet].join("\t"));
  }

  return { send, answer, dispose };
}

export function transcript(state: SessionProjection, speaker: string): ChatLine[] {
  const lines: ChatLine[] = [];
  for (let i = state.entries.length - 1; i >= 0 && lines.length < 512; i--) {
    const entry = state.entries[i];
    if (!entry) continue;
    if (entry.kind === "user" || entry.kind === "assistant") {
      lines.push({ role: entry.kind, text: entry.text });
    } else if (entry.kind === "ending") {
      lines.push({
        role: entry.outcome === "failed" ? "failure" : "status",
        text: clean(entry.text.slice(-30000)),
      });
    }
  }
  lines.reverse();
  if (state.turn && state.streaming === undefined)
    lines.push({ role: "notice", text: `${speaker} is working…` });
  if (!lines.length) lines.push({ role: "notice", text: `Start a conversation with ${speaker}.` });
  return recent(lines, speaker);
}

function recent(lines: ChatLine[], name: string) {
  const result: ChatLine[] = [];
  let remaining = 30000;
  for (let i = lines.length - 1; i >= 0 && result.length < 512; i--) {
    const line = lines[i];
    if (!line) break;
    const { role, text } = line;
    remaining -= 2 + (role === "assistant" ? name.length + 1 : role === "user" ? 4 : 0);
    if (remaining <= 0) break;
    let start = Math.max(0, text.length - remaining);
    if (start && /[\uDC00-\uDFFF]/.test(text.charAt(start))) start++;
    result.push({ role, text: display(text.slice(start)) });
    remaining -= text.length;
  }
  return result.reverse();
}

function display(value: string) {
  return value.slice(-30000).replace(/\r\n?/g, "\n").split("\n").map(clean).join("\n");
}

function positive(value: string | undefined) {
  return value !== undefined && /^[1-9][0-9]*$/.test(value) && Number.isSafeInteger(Number(value));
}

function draft(hex: string | undefined) {
  if (!hex || hex.length > 48000 || hex.length % 2 || /[^0-9a-f]/.test(hex)) return;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(hex, "hex"));
    if (text.trim() && text.length <= 8000 && !text.includes("\0")) return text;
  } catch {
    return;
  }
}
