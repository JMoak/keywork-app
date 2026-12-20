import assert from "node:assert/strict";
import { type ChildProcessWithoutNullStreams, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { createInterface } from "node:readline";
import { keyworkClient } from "@keywork-app/client";
import { isServedRefusal, protocolVersion } from "@keywork-app/protocol";
import {
  hostTarget,
  releaseAsset,
  sidecarIdentityLine,
  verifyDigest,
} from "../../../scripts/fetch-sidecar.ts";
import { readTicket } from "../src/main/workspace.ts";
import { bundledSidecar } from "../src/shared/sidecar.ts";

const loopback = "127.0.0.1";
const model = "garden-fixture";
const prompt = "When does the test garden open?";
const reply = "The test garden opens at six.";
const preview = join(import.meta.dir, "target", "preview");
const reader = join(preview, "stead-reader.exe");
const shell = join(preview, "Stead Native.exe");

if (import.meta.main) await check(verifiedEngine(process.argv.slice(2)));

async function check(binary: string) {
  const root = mkdtempSync(join(tmpdir(), "keywork-live-"));
  const children = new Set<ChildProcessWithoutNullStreams>();
  const fixture = garden();
  try {
    assert.ok(fixture.port, "Loopback listener needs a TCP port");
    const options = workspace(root, fixture.port);
    const version = spawnSync(binary, ["--version"], {
      ...options,
      encoding: "utf8",
      timeout: 10000,
    });
    assert.equal(version.status, 0, "Cannot identify engine");
    assert.equal(version.stdout.trim(), sidecarIdentityLine(protocolVersion));
    const launch = (exe: string, args: string[]) => {
      const child = spawn(exe, args, options);
      children.add(child);
      child.stderr.resume();
      child.on("error", (error) => child.stdout.destroy(error));
      return child;
    };
    const start = async () => {
      const port = await freePort();
      const child = launch(binary, ["serve", "--port", String(port)]);
      const client = await connect(child, root, port);
      return { client, child };
    };
    const { client, child } = await start();
    assert.ok(!("refused" in (await client.trustWorkspace())));
    const creature = await client.createCreature({ name: "Pip", workshop: "host" });
    assert.ok(!isServedRefusal(creature));
    const pip = await client.creature("pip");
    assert.ok(!isServedRefusal(pip) && pip.conversation);

    const bridge = launch(reader, ["--workspace", options.cwd]);
    const feed = frames(bridge);
    bridge.stdin.write("refresh\n");
    const initial = await feed.next("initial snapshot");
    assert.ok(!initial.item);
    assert.equal(await client.prompt(pip.conversation, prompt, "queue"), "started");
    const working = await feed.next("working", (frame) => frame.item?.state === "working");
    assert.ok(working.item && working.revision > initial.revision);
    await bounded(fixture.requested, "loopback prompt");
    fixture.release();
    const ready = await feed.next("replied", (frame) => frame.item?.state === "replied");
    assert.ok(ready.item && ready.revision > working.revision);
    assert.equal(ready.item.id, working.item.id);
    assert.ok(ready.item.line.includes(reply));
    console.log("Live update passed");

    await stop(child);
    await feed.disconnected();
    const resumed = await start();
    bridge.stdin.write("refresh\n");
    const restored = await feed.next("reattachment");
    assert.ok(restored.revision > ready.revision);
    assert.deepEqual(restored.item, ready.item);
    console.log("Restart and reattachment passed");
    const town = await feed.wait(
      "restored town",
      ([kind, revision]) => kind === "town" && revision === String(restored.revision),
    );
    assert.equal(town[2], "1");
    assert.equal(town[4], "Pip");
    const projections = new Set<string>();
    for (const [id, turn, eye, mode] of [
      [1, 0, 0, 0],
      [2, 500, 1000, 0],
      [3, 500, 1000, 1],
    ] as const) {
      bridge.stdin.write(
        `blocks ${restored.revision} ${id} 800 410 ${turn} ${eye} ${mode} 0 0 0\n`,
      );
      const frame = await feed.wait(
        "restored geometry",
        ([kind, rev, serial]) =>
          kind === "blocks" && rev === String(restored.revision) && serial === String(id),
      );
      const drawing = frame[3] ?? "";
      const header = Buffer.from(drawing.slice(0, 8), "hex");
      assert.equal(header.length, 4, "The restored town did not produce a frame");
      assert.equal(header.readUInt16LE(0), 800);
      assert.equal(header.readUInt16LE(2), 410);
      projections.add(drawing);
    }
    assert.equal(projections.size, 3);
    console.log("Live town, isometric view and map passed");

    const window = launch(shell, ["--check", "--workspace", options.cwd]);
    const [code] = await bounded(once(window, "exit"), "native window");
    assert.equal(code, 0, "The native window could not attach after restart");
    console.log("Native window attached to the restored workspace");

    const page = await resumed.client.feedItems();
    assert.ok(!isServedRefusal(page));
    const item = page.items.find((entry) => entry.title === prompt);
    assert.ok(item);
    const result = await resumed.client.putAwayFeedItem(item.id);
    assert.ok(!isServedRefusal(result));
    const removed = await feed.next("removal", (frame) => !frame.item);
    assert.ok(removed.revision > restored.revision);
    console.log("Live removal passed");
    await checkConversation(bridge, feed, options.cwd, fixture.finishReply);
  } finally {
    fixture.release();
    fixture.finishReply();
    await fixture.close();
    await Promise.all([...children].map(stop));
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
}

function verifiedEngine([sha, path, extra]: string[]) {
  assert.ok(process.platform === "win32" && process.arch === "x64", "Windows x64 required");
  assert.equal(Bun.version, "1.3.14");
  const asset = releaseAsset(protocolVersion, hostTarget());
  if (!sha || !/^[0-9a-f]{64}$/i.test(sha) || extra !== undefined)
    throw new Error(`Usage: bun live-check.ts <sha256> [binary]\nChecksum: ${asset.checksumUrl}`);
  const binary = path
    ? resolve(path)
    : bundledSidecar(join(import.meta.dir, ".."), process.platform);
  assert.ok(verifyDigest(readFileSync(binary), sha.toLowerCase()).ok, "Engine SHA-256 mismatch");
  return binary;
}

function workspace(root: string, port: number) {
  const cwd = join(root, "workspace");
  mkdirSync(join(root, ".keywork"));
  mkdirSync(join(cwd, ".keywork", "memory"), { recursive: true });
  writeFileSync(join(cwd, ".keywork", "workspace.json"), JSON.stringify({ name: "test-feed" }));
  writeFileSync(
    join(root, ".keywork", "keywork.json"),
    JSON.stringify({
      model: `fixture/${model}`,
      models: { [model]: { toolCalls: true, contextWindow: 131072, input: ["text"] } },
      connections: {
        fixture: { endpoint: `http://${loopback}:${port}/v1`, credential: "none", models: [model] },
      },
    }),
  );
  const SystemRoot = process.env.SystemRoot;
  assert.ok(SystemRoot);
  const env = {
    HOME: root,
    USERPROFILE: root,
    TMP: root,
    TEMP: root,
    APPDATA: join(root, "AppData", "Roaming"),
    LOCALAPPDATA: join(root, "AppData", "Local"),
    SystemRoot,
    Path: join(SystemRoot, "System32"),
  };
  return { cwd, env, windowsHide: true };
}

async function freePort() {
  const server = createServer().listen(0, loopback);
  await once(server, "listening");
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  assert.ok(address && typeof address !== "string");
  return address.port;
}

async function connect(child: ChildProcessWithoutNullStreams, root: string, port: number) {
  const lines = createInterface({ input: child.stdout });
  const ticketFile = new Promise<string>((resolve, reject) => {
    lines.on("line", (line) => {
      if (line.startsWith("ticket ")) resolve(line.slice(7).trim());
    });
    lines.once("error", reject);
    lines.once("close", () => reject(new Error("Engine stopped before announcing ticket")));
  });
  const file = realpathSync(await bounded(ticketFile, "server ticket"));
  const path = relative(realpathSync(root), file);
  assert.ok(path && !isAbsolute(path) && !path.startsWith(".."), "Ticket escaped temporary home");
  const ticket = await readTicket(file, async (path) => readFileSync(path, "utf8"));
  const base = `http://${loopback}:${port}`;
  assert.ok(ticket?.token && ticket.url.replace(/\/$/, "") === base, "Unexpected server ticket");
  return keyworkClient(ticket, {
    fetch(url, options) {
      assert.ok(url.startsWith(`${base}/`));
      return fetch(url, { ...options, redirect: "error", signal: AbortSignal.timeout(10000) });
    },
  });
}

function frames(child: ChildProcessWithoutNullStreams) {
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  async function read() {
    for (;;) {
      const line = await lines.next();
      assert.ok(!line.done, "Reader closed");
      const [kind, revision, count, ...fields] = line.value.split("\t");
      if (kind === "unavailable") return;
      if (kind !== "feed") continue;
      assert.equal(fields.length, 8 * Number(count));
      let item: { id: string; state: string; line: string; fields: string[] } | undefined;
      for (let index = 0; index < fields.length; index += 8) {
        const row = fields.slice(index, index + 8);
        const [id, name, state, title, line, stale, detail, author] = row;
        assert.ok(id && name && state && title !== undefined && line !== undefined);
        assert.ok((stale === "0" || stale === "1") && detail !== undefined && author !== undefined);
        if (title !== prompt) continue;
        assert.ok(!item, "Duplicate prompt");
        item = { id, state, line, fields: row };
      }
      return { revision: Number(revision), item };
    }
  }
  type Frame = NonNullable<Awaited<ReturnType<typeof read>>>;
  async function matching(accept: (frame: Frame) => boolean | undefined) {
    for (;;) {
      const frame = await read();
      assert.ok(frame, "Reader unexpectedly disconnected");
      if (accept(frame)) return frame;
    }
  }
  return {
    next(label: string, accept: (frame: Frame) => boolean | undefined = () => true) {
      return bounded(matching(accept), label);
    },
    wait(label: string, accept: (fields: string[]) => boolean) {
      return bounded(
        (async () => {
          for (;;) {
            const line = await lines.next();
            assert.ok(!line.done, "Reader closed");
            const fields = line.value.split("\t");
            if (fields[0] === "unavailable") throw new Error("Reader disconnected");
            if (fields[0] === "notice") console.log("Test notice", fields[3]);
            if (fields[0] === "sent" && fields[4] !== "1") throw new Error(fields[5] ?? "Not sent");
            if (accept(fields)) return fields;
          }
        })(),
        label,
      );
    },
    async disconnected() {
      await bounded(
        (async () => {
          while (await read()) {}
        })(),
        "disconnection",
      );
    },
  };
}

function assistantSays(fields: string[], text: string) {
  return (
    fields[0] === "chat" &&
    fields
      .slice(6)
      .some((role, i) => i % 2 === 0 && role === "assistant" && fields[i + 7]?.includes(text))
  );
}

async function checkConversation(
  bridge: ChildProcessWithoutNullStreams,
  feed: ReturnType<typeof frames>,
  cwd: string,
  finishReply: () => void,
) {
  const send = (line: string) => bridge.stdin.write(`${line}\n`);
  send("talk 1");
  const roster = await feed.wait("restored roster", ([kind]) => kind === "roster");
  assert.equal(roster[2], "1");
  assert.ok(roster[4]?.includes("Pip"));
  send("talk-pick 1 1 0");
  const chat = await feed.wait(
    "conversation stream",
    ([kind, , , ready]) => kind === "chat" && ready === "1",
  );
  assert.ok(assistantSays(chat, reply), "Restored transcript missing reply");
  console.log("Restored native conversation passed");
  let serial = 0;
  for (const choice of ["deny", "allow"] as const) {
    const name = `garden-${choice}.txt`;
    const message = `Please write ${name} for this test.`;
    send(`talk-send 1 1 ${++serial} ${Buffer.from(message).toString("hex")}`);
    const ask = await feed.wait(`review ${name}`, ([kind, , , , text]) => kind === "ask" && !!text);
    const action = ask[4]?.split("\x1f", 1)[0];
    assert.ok(
      action?.startsWith("asks to write ") && action.endsWith(name),
      "Unexpected operation",
    );
    assert.ok(!existsSync(join(cwd, name)));
    send(`talk-answer 1 1 ${ask[3]} ${choice}`);
    if (choice === "allow") {
      const partial = await feed.wait("streamed text before completion", (fields) =>
        assistantSays(fields, "Finished checking garden-allow"),
      );
      assert.ok(!assistantSays(partial, "Finished checking garden-allow.txt."));
      finishReply();
      console.log("Live partial reply passed");
    }
    await feed.wait(`${choice} complete`, (fields) =>
      assistantSays(fields, `Finished checking ${name}.`),
    );
    if (choice === "deny") assert.ok(!existsSync(join(cwd, name)));
    else assert.equal(readFileSync(join(cwd, name), "utf8"), "Garden test");
    console.log(`Native conversation ${choice} write passed`);
  }
  send("talk-close 1");
}

function garden() {
  let release!: () => void;
  let received!: () => void;
  let finishReply!: () => void;
  const partialRead = new Promise<void>((resolve) => {
    finishReply = resolve;
  });
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  const requested = new Promise<void>((resolve) => {
    received = resolve;
  });
  const server = Bun.serve({
    hostname: loopback,
    port: 0,
    idleTimeout: 30,
    maxRequestBodySize: 2_000_000,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (request.method === "GET" && path === "/v1/models")
        return Response.json({
          object: "list",
          data: [{ id: model, object: "model", owned_by: "test" }],
        });
      if (request.method !== "POST" || path !== "/v1/chat/completions")
        return new Response(null, { status: 404 });
      const body = (await request.json()) as {
        model: string;
        stream?: boolean;
        messages: { role: string; content: unknown }[];
      };
      const index = body.messages.findLastIndex((message) => message.role === "user");
      const user = JSON.stringify(body.messages[index]?.content ?? "");
      const file = ["garden-deny.txt", "garden-allow.txt"].find((name) => user.includes(name));
      if (body.model !== model || (!file && !user.includes(prompt)))
        return new Response(null, { status: 400 });
      const needsWrite =
        file && !body.messages.slice(index + 1).some((message) => message.role === "tool");
      const content = file ? `Finished checking ${file}.` : reply;
      const part = needsWrite
        ? {
            tool_calls: [
              {
                index: 0,
                id: `garden-${file}`,
                type: "function",
                function: {
                  name: "write",
                  arguments: JSON.stringify({ path: file, content: "Garden test" }),
                },
              },
            ],
          }
        : { content };
      received();
      await waiting;
      const envelope = { id: "local", model, created: Math.floor(Date.now() / 1000) };
      if (!body.stream)
        return Response.json({
          ...envelope,
          object: "chat.completion",
          choices: [
            { index: 0, message: { role: "assistant", content: reply }, finish_reason: "stop" },
          ],
        });
      const chunk = (delta: object, finish_reason: string | null = null) =>
        `data: ${JSON.stringify({
          ...envelope,
          object: "chat.completion.chunk",
          choices: [{ index: 0, delta, finish_reason }],
        })}\n\n`;
      const encoder = new TextEncoder();
      const response = new ReadableStream<Uint8Array>({
        async start(controller) {
          const emit = (value: string) => controller.enqueue(encoder.encode(value));
          emit(chunk({ role: "assistant" }));
          if (file === "garden-allow.txt" && !needsWrite) {
            emit(chunk({ content: "Finished checking garden-allow" }));
            await partialRead;
            emit(chunk({ content: ".txt." }));
          } else emit(chunk(part));
          emit(chunk({}, needsWrite ? "tool_calls" : "stop"));
          emit("data: [DONE]\n\n");
          controller.close();
        },
      });
      return new Response(response, {
        headers: { "content-type": "text/event-stream" },
      });
    },
  });
  return { port: server.port, requested, release, finishReply, close: () => server.stop(true) };
}

async function bounded<T>(promise: Promise<T>, label: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out waiting for ${label}`)), 16000);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function stop(child: ChildProcessWithoutNullStreams) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const stopped = once(child, "exit");
  child.kill();
  await bounded(stopped, "child exit");
}
