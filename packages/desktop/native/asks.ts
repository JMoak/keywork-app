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
      else notice("Stead declined the answer. Review it in the full Stead app.");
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

export function review(ask: PendingAsk) {
  const { arguments: args, preview, tool } = ask;
  if (!ask.callId || !ask.askedAt || !args || typeof args !== "object" || Array.isArray(args))
    return;
  let subject: string;
  if (tool === "bash") {
    if (!("command" in args) || typeof args.command !== "string") return;
    subject = args.command;
  } else if (tool === "write" || tool === "edit" || tool === "read") {
    if (!("path" in args) || typeof args.path !== "string") return;
    if (tool !== "read" && !preview) return;
    subject = args.path;
  } else return;
  if (!subject.trim()) return;
  const asked = new Date(ask.askedAt);
  if (!Number.isFinite(asked.getTime()) || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(ask.askedAt)) return;
  const time =
    asked.getTime() > Date.now()
      ? "just now"
      : [asked.getHours(), asked.getMinutes()].map((n) => String(n).padStart(2, "0")).join(":");
  const verb = tool === "bash" ? "run" : tool;
  const words = [...subject.replace(/\s+/g, " ").trim()];
  const short =
    words.length <= 180
      ? words.join("")
      : tool === "bash"
        ? `${words.slice(0, 179).join("")}…`
        : `…${words.slice(-179).join("")}`;
  const lines = [
    `asks to ${verb} ${short}`,
    `Asked ${time}`,
    ask.carried
      ? "Pending from before a restart. Allow once runs this call and resumes the conversation."
      : "Allow once applies only to this call.",
    "",
    tool === "bash" ? "Command" : "File",
    ...quoted(subject),
  ];
  for (const [key, value] of Object.entries(args)) {
    if (key === (tool === "bash" ? "command" : "path")) continue;
    lines.push("", ...argumentLines(key, value).map((line) => `│ ${line}`));
  }
  if (preview) {
    const { path, before, after } = preview;
    if (!path || !(before === null || typeof before === "string") || typeof after !== "string")
      return;
    lines.push(
      "",
      "File",
      ...quoted(path),
      "",
      "Before",
      ...(before === null ? ["New file"] : quoted(before)),
      "",
      "After",
      ...quoted(after),
    );
  }
  if (
    lines.join("\r\n").length > 12000 ||
    lines.some((line) => /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(line))
  )
    return;
  return lines.join("\x1f");
}

function quoted(value: string) {
  return value.split("\n").map((line) => `│ ${line.replace(/\r/g, "␍").replace(/\t/g, "␉")}`);
}

function argumentLines(key: string, value: unknown): string[] {
  if (typeof value === "string") return [key, ...quoted(value)];
  if (value === null || typeof value !== "object") return [key, `│ ${String(value)}`];
  return [
    key + (Array.isArray(value) ? " []" : " {}"),
    ...Object.entries(value).flatMap(([child, item]) =>
      argumentLines(child, item).map((line) => `│ ${line}`),
    ),
  ];
}
