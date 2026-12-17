import { isDeepStrictEqual } from "node:util";
import type { ConsoleClient } from "@keywork-app/client";
import type { PendingAsk } from "@keywork-app/protocol";

export type AskClient = Pick<ConsoleClient, "asks" | "answerAsk">;

export function makeAsks(
  client: AskClient,
  sessionId: string,
  epoch: number,
  turn: number,
  emit: (line: string) => void,
) {
  let shown: PendingAsk | undefined;
  let sequence = 0;
  let revision = 0;
  let answering = false;
  let closed = false;

  function notice(text: string) {
    if (!closed) emit(["notice", epoch, turn, text].join("\t"));
  }

  function display(ask: PendingAsk | undefined, text = "") {
    if (closed || isDeepStrictEqual(shown, ask)) return;
    shown = structuredClone(ask);
    emit(["ask", epoch, turn, ++sequence, text].join("\t"));
  }

  async function refresh() {
    const version = ++revision;
    if (closed || answering) return;
    try {
      const pending = await client.asks();
      if (version !== revision) return;
      const ask = pending.find((entry) => entry.sessionId === sessionId);
      if (!ask) return display(undefined);
      const text = uniqueCall(pending, ask) && review(ask);
      if (text) return display(ask, text);
      display(undefined);
      notice("A request needs the full Stead app for review.");
    } catch {
      if (version !== revision) return;
      display(undefined);
      notice("Could not check pending requests. Refresh to try again.");
    }
  }

  async function answer(id: number, choice: "allow" | "deny") {
    if (closed || answering || !shown || id !== sequence) return;
    if (choice !== "allow" && choice !== "deny") return;
    const expected = shown;
    const version = ++revision;
    answering = true;
    display(undefined);
    let submitted = false;
    try {
      const pending = await client.asks();
      if (closed) return;
      const current = uniqueCall(pending, expected);
      if (version !== revision || !isDeepStrictEqual(current, expected)) {
        notice("The request changed. No answer was sent.");
        return;
      }
      submitted = true;
      const outcome =
        choice === "allow"
          ? await client.answerAsk(expected.callId, "granted", "once")
          : await client.answerAsk(expected.callId, "denied");
      if (outcome === "settled") notice(choice === "allow" ? "Allowed once." : "Denied.");
      else if (typeof outcome === "string") notice("This request is no longer pending.");
      else notice("Keywork declined the answer. Review it in the full Stead app.");
    } catch {
      notice(
        submitted
          ? "The answer could not be confirmed. Check the conversation before trying again."
          : "Could not verify this request. No answer was sent.",
      );
    } finally {
      answering = false;
      await refresh();
    }
  }

  return {
    refresh,
    answer,
    dispose() {
      closed = true;
      revision++;
      shown = undefined;
    },
  };
}

function uniqueCall(pending: readonly PendingAsk[], expected: PendingAsk) {
  const same = pending.filter((ask) => ask.callId === expected.callId);
  return same.length === 1 ? same[0] : undefined;
}

function review(ask: PendingAsk) {
  const { arguments: args, preview, tool } = ask;
  if (!ask.callId || !ask.askedAt || !args || typeof args !== "object" || Array.isArray(args))
    return;
  if (tool === "bash") {
    if (!("command" in args) || typeof args.command !== "string") return;
  } else if (tool === "write" || tool === "edit" || tool === "read") {
    if (!("path" in args) || typeof args.path !== "string") return;
    if (tool !== "read" && !preview) return;
  } else return;
  const lines = [
    `Tool   ${tool}`,
    `Requested   ${ask.askedAt}`,
    ask.carried
      ? "Pending from before a restart. Allow once runs this call and resumes the conversation."
      : "Allow once applies only to this call.",
    "",
    "Arguments",
    ...JSON.stringify(args, null, 2).split("\n"),
  ];
  if (preview) {
    const { path, before, after } = preview;
    if (!path || !(before === null || typeof before === "string") || typeof after !== "string")
      return;
    lines.push(
      "",
      `File   ${JSON.stringify(path)}`,
      "",
      "Before",
      before === null ? "New file" : JSON.stringify(before),
      "",
      "After",
      JSON.stringify(after),
    );
  }
  if (
    lines.join("\r\n").length > 12000 ||
    lines.some((line) => /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(line))
  )
    return;
  return lines.join("\x1f");
}
