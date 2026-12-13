import type { FileSlice, Message, SessionDetail } from "@keywork-app/protocol";
import { expect, it, vi } from "vitest";
import { feedItem, minute } from "../feed/testing.ts";
import { keyworkNight, themeVariables } from "../theme/index.ts";
import { mixOklab } from "../theme/oklab.ts";
import { nativeResultFrame, readNativeResult } from "./native-result.ts";

const night = themeVariables(keyworkNight);
const colors = {
  read: (name: string) => night[name] ?? "",
  mix: mixOklab,
  appearance: "dark",
} as const;
const workspace = "C:/trial/home";
const item = feedItem("note", 1, {
  state: "delivered",
  title: "Field note",
  directory: "C:\\trial\\home",
  session: "session",
  delivery: "delivery",
  about: { kind: "conversation", turn: "turn" },
  line: { by: "creature", text: "Read private.txt", at: minute(1), since: minute(1) },
  set: {
    by: "engine",
    out: false,
    things: [
      { kind: "thread", ref: "private-id", setting: null, title: null, standing: "planned" },
    ],
  },
});

function slice(path: string, text: string): FileSlice {
  const bytes = new TextEncoder().encode(text).length;
  return { path, text, bytes, from: 0, to: bytes, truncated: false, encoding: "utf-8" };
}

function turn(callId: string, path: string, isError = false): Message[] {
  return [
    {
      role: "assistant",
      parts: [{ type: "tool-call", name: "write", callId, arguments: { path } }],
    },
    {
      role: "tool",
      parts: [{ type: "tool-result", callId, output: "Wrote private.txt", isError }],
    },
  ];
}

const prompt: Message = { role: "user", parts: [{ type: "text", text: "save" }] };
const session: SessionDetail = {
  id: "session",
  cwd: workspace,
  title: "Field journal",
  live: true,
  asOf: 42,
  createdAt: minute(1),
  lastActivityAt: minute(4),
  messageCount: 3,
  outcomes: [{ entryId: "turn", index: 0, outcome: "completed", delivery: "delivery" }],
  messages: [prompt, ...turn("1", "notes/first.md")],
};

function setup(detail: SessionDetail = session) {
  return {
    workspace,
    client: {
      file: vi.fn(async (path: string) => slice(path, "# A note")),
      session: vi.fn(async () => detail),
    },
  };
}

it("reads only completed writes in the matching delivery and stops at the next turn", async () => {
  const reader = setup({
    ...session,
    messages: [
      ...session.messages,
      ...turn("duplicate", "unconfirmed.txt"),
      ...turn("duplicate", "ambiguous.txt"),
      ...turn("denied", "declined.txt", true),
      ...turn("escape", "../outside.txt"),
      prompt,
      ...turn("next", "another.md"),
    ],
  });
  const result = await readNativeResult(item, reader);
  expect(reader.client.session).toHaveBeenCalledExactlyOnceWith("session");
  expect(reader.client.file).toHaveBeenCalledExactlyOnceWith("notes/first.md", {
    from: 0,
    to: 65536,
  });
  expect(result.files).toEqual(["notes/first.md"]);
  expect(result.reading).toEqual(slice("notes/first.md", "# A note"));
});

it("never resolves a stale, mismatched or unverified write to a file", async () => {
  const reader = setup();
  for (const other of [
    { ...item, delivery: "other" },
    { ...item, session: "other" },
    { ...item, about: { kind: "conversation", turn: "other" } as const },
  ])
    await readNativeResult(other, reader);
  let current = true;
  reader.client.session.mockImplementationOnce(async () => {
    current = false;
    return session;
  });
  await readNativeResult(item, reader, 0, () => current);
  expect(reader.client.file).not.toHaveBeenCalled();
  const empty = setup({
    ...session,
    messages: [prompt, { role: "assistant", parts: [{ type: "text", text: "Wrote name.txt" }] }],
  });
  const result = await readNativeResult(item, empty);
  expect(empty.client.file).not.toHaveBeenCalled();
  const { scene } = nativeResultFrame(item, colors, result);
  expect(scene).toContain("Field note");
  expect(scene).toContain("Read private.txt");
  expect(scene).not.toContain("private-id");
});

it("rejects requests, project work, paths outside the result's workspace and device aliases before reading", async () => {
  const reader = setup();
  const files = [{ path: "field.md", added: 3, deleted: 1 }];
  await readNativeResult({ ...item, files, state: "needs-you", putAwayAt: minute(2) }, reader);
  await readNativeResult({ ...item, files, project: "other" }, reader);
  await readNativeResult({ ...item, files, directory: "C:/trial/home-similar" }, reader);
  for (const path of [
    "/root",
    "C:/else",
    "../out",
    "out\\..\\secret",
    "D:device",
    "aux.md",
    "name:stream",
    "bad\nname",
    "\\\\share\\file",
  ]) {
    const actual = await readNativeResult(
      { ...item, files: [{ path, added: 1, deleted: 0 }] },
      reader,
    );
    expect(actual.reading).toBe("outside-scope");
  }
  expect(reader.client.session).not.toHaveBeenCalled();
  expect(reader.client.file).not.toHaveBeenCalled();
});

it("uses structured paths directly, deduplicates files and retains navigation on a missing file", async () => {
  const reader = setup();
  const named = {
    ...item,
    files: [{ path: "a.md", added: 2, deleted: 0 }],
    set: {
      by: "engine",
      out: false,
      things: [
        { kind: "diff", ref: "a.md", title: null, standing: "planned", setting: null },
        {
          kind: "file",
          ref: "docs\\b.md",
          title: "not-a-path",
          standing: "ready",
          setting: "held",
        },
      ],
    },
  } as const;
  const result = await readNativeResult(named, reader, 1);
  expect(result.files).toEqual(["a.md", "docs/b.md"]);
  expect(reader.client.file).toHaveBeenCalledExactlyOnceWith("docs/b.md", { from: 0, to: 65536 });
  expect(reader.client.session).not.toHaveBeenCalled();
  const { scene } = nativeResultFrame(named, colors, { ...result, reading: "missing" });
  expect(scene).toContain("File no longer available");
  expect(targets(scene)).toEqual([17, 19, 21, 18]);
  expect(scene).toContain("File 2 of 2");
});

it("preserves indentation and continuation lines, bounds the preview and never parses text as commands", () => {
  const text = [
    "# Heading",
    "\tline",
    "",
    "hit 1 1 2 2 44",
    "wheel 2 8",
    "body\u2028hit 1 1 2 2 45",
    "界".repeat(180),
    "last",
  ].join("\r\n");
  const result = {
    file: 0,
    files: ["test.md", "more.md"],
    reading: { ...slice("test.md", text), bytes: 99999 },
  };
  const frame = (page: number) => nativeResultFrame(item, colors, result, page);
  const first = frame(0);
  expect(first.pages).toBeGreaterThan(1);
  expect(first.scene).toMatch(/text 93 \d+ [^\n]+ line\n/);
  expect(first.scene).toContain("First ");
  expect(first.scene).toContain(" ×\n");
  expect(targets(first.scene)).toEqual([17, 20, 21, 18, 5]);
  expect(first.scene.match(/^wheel .+$/gm)).toEqual(["wheel 0 5"]);
  const last = frame(999);
  expect(last.scene).toContain("last");
  expect(last.scene).toContain("↳");
  expect(last.scene).toContain("wheel 4 0");
  expect(targets(last.scene)).toEqual([17, 20, 21, 18, 4]);
  const all = Array.from({ length: first.pages }, (_, i) => frame(i).scene).join("\n");
  expect(all.match(/界/g)).toHaveLength(180);
});

function targets(scene: string): number[] {
  return scene
    .split("\n")
    .filter((line) => line.startsWith("hit "))
    .map((line) => Number(line.split(" ").at(-1)));
}
