// Goes the way of one job without a window: opens the home, picks a folder, a program, a model and
// a mode, sends the words, and prints every line the window would be sent until the work is over.
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { session } from "./bridge.ts";
import { fakeHome } from "./fake-home.ts";
import { openStead } from "./front-door.ts";
import type { Picker } from "./picks.ts";
import { choicesOf, hex, lastOf } from "./testing.ts";

const usage = `bun live-check.ts (--fake-home | --home <made-up home>) [--answer y|n] [--minutes <n>]
  [--stay] <folder> <program> <model> <mode> <words>

A - leaves the program, the model or the mode as the window offers it. The engine is the one
KEYWORK_BIN names, or the one beside the window's reader. --home names the home folder of the
environment it runs in, so that it never opens a keeper's real one by accident. --answer presses
that key at each request; without it, type the window's acts, such as "talk-answer 1 1 0". --stay
goes on printing after the work is over, until its input ends. A folder of - is no project.`;

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      "fake-home": { type: "boolean" },
      home: { type: "string" },
      answer: { type: "string" },
      minutes: { type: "string", default: "5" },
      stay: { type: "boolean" },
    },
  });
  const [folder, program, model, mode, words] = positionals;
  if (!folder || !program || !model || !mode || !words) {
    console.error(usage);
    process.exit(2);
  }
  const place = values["fake-home"] ? fakePlace(words) : realPlace(values.home);
  const minutes = Number(values.minutes);
  const check = goOneWay(place.attach, { answer: values.answer, minutes });
  const typed = createInterface({ input: process.stdin }).on("line", check.say);
  const ended = new Promise((leave) => typed.on("close", leave));
  const done = await check.run({ folder, program, model, mode, words }).then(
    () => 0,
    (error: Error) => {
      console.error(error.message);
      return 1;
    },
  );
  if (values.stay && done === 0) await ended;
  check.leave();
  await place.close();
  process.exit(done);
}

type Attach = NonNullable<Parameters<typeof session>[2]>;
interface Way {
  readonly folder: string;
  readonly program: string;
  readonly model: string;
  readonly mode: string;
  readonly words: string;
}

function goOneWay(
  attach: Attach,
  { answer = "", minutes }: { answer?: string | undefined; minutes: number },
) {
  const lines: string[] = [];
  const began = Date.now();
  const print = (sign: string, line: string) => {
    const at = ((Date.now() - began) / 1000).toFixed(1).padStart(6);
    const said = line.replaceAll("\t", " | ").replaceAll("\x1f", " / ").replaceAll("\x1e", " // ");
    console.log(`${at} ${sign} ${said.length > 900 ? `${said.slice(0, 899)}…` : said}`);
  };
  const channel = session(
    undefined,
    (line) => {
      lines.push(line);
      if (!line.startsWith("wake\t")) print("<", line);
      if (line.startsWith("gate\t")) hatch(line);
      if (line.startsWith("ask\t")) press(line);
    },
    attach,
  );

  function say(act: string) {
    print(">", act);
    // The window answers a line once it has read it, never in the middle of it.
    queueMicrotask(() => channel.receive(act));
  }

  /** Nobody lives in a home just made: the first who offers itself is taken, by its own name. */
  function hatch(line: string) {
    const [, serial, , , field, , name = ""] = line.split("\t");
    if (field === "1") say(`gate ${serial} 0 0 ${hex(name)}`);
  }

  function press(line: string) {
    // After the sheet, what is asked, what it is about and how much more the sheet holds come
    // the count of the choices and then each one's key, words and note.
    const [, turn, serial, , , , , ...offers] = line.split("\t");
    const key = offers.slice(1).findIndex((field, at) => at % 3 === 0 && field === answer) / 3;
    if (answer && key >= 0) say(`talk-answer ${turn} ${serial} ${key}`);
  }

  /** Waits for a line sent after the first `from`. */
  async function next(what: string, from: number, holds: (line: string) => boolean) {
    const until = began + minutes * 60_000;
    while (Date.now() < until) {
      const line = lines.slice(from).find(holds);
      if (line !== undefined) return line;
      await Bun.sleep(20);
    }
    throw new Error(`Waited ${minutes} minutes for ${what}.`);
  }

  /** The folder is a project once the picker has it chosen; one inside a repository is that one. */
  async function settle(folder: string) {
    if (folder === "-") return take("project", ({ name }) => name === "No project");
    const from = lines.length;
    say(`folder ${hex(folder)}`);
    const plain = (path: string) => path.replaceAll("\\", "/").toLowerCase();
    while (true) {
      const rows = choicesOf(await opened("project"));
      if (rows.some(({ on, note }) => on === "1" && plain(folder).startsWith(plain(note)))) return;
      if (lines.slice(from).some((line) => line.startsWith("notice\t")))
        throw new Error("The folder did not open.");
      await Bun.sleep(500);
    }
  }

  function opened(picker: Picker) {
    const from = lines.length;
    say(`choose 0 ${picker} open -`);
    return next(`the ${picker} picker`, from, (line) => line.startsWith("choices\t"));
  }

  async function take(
    picker: Picker,
    holds: (row: ReturnType<typeof choicesOf>[number]) => boolean,
  ) {
    let row = choicesOf(await opened(picker)).find(holds);
    // Right after the engine starts, a program may still be answering how it stands.
    for (let looks = 0; !row && looks < 24; looks++) {
      await Bun.sleep(500);
      row = choicesOf(await opened(picker)).find(holds);
    }
    if (!row) throw new Error(`The ${picker} picker does not offer that.`);
    say(`choose 0 ${picker} take ${row.place}`);
    await Bun.sleep(50);
  }

  return {
    say,
    leave: channel.dispose,
    async run({ folder, program, model, mode, words }: Way) {
      say("refresh");
      await next("the home to open", 0, (line) => {
        if (line.startsWith("unavailable\t")) throw new Error("The home did not open.");
        return line.startsWith("controls\t") && line.includes("\tcreature\t");
      });
      await next(
        "the programs",
        0,
        (line) => line.startsWith("controls\t") && /\tagent\t/.test(line),
      );
      await settle(folder);
      if (program !== "-" || model !== "-")
        await take(
          "agent",
          ({ group, name }) =>
            (program === "-" || group === program) && (model === "-" || name === model),
        );
      if (mode !== "-") await take("asks", ({ name }) => name === mode);
      const sent = lines.length;
      say(`job-new 1 ${hex(words)}`);
      const begun = await next("the job", sent, (line) => /^(job|notice)\t1\t/.test(line));
      if (begun.startsWith("notice\t")) throw new Error("The job did not start.");
      await next("the reply", sent, (line) => line === "replied\t1");
      // Helpers it sent off may still be at work.
      await next("the end of the work", sent, () => lastOf(lines, "job").split("\t")[6] === "0");
    },
  };
}

function realPlace(home: string | undefined) {
  if (!home || resolve(home) !== resolve(homedir())) {
    console.error(
      `--home must name the home folder of this environment, ${homedir()}.\n\n${usage}`,
    );
    process.exit(2);
  }
  const { env: environment, execPath, platform } = process;
  return openStead({ directory: dirname(execPath), environment, platform, home }, console.log);
}

/** A home in memory whose program reads a file, asks to write one, and answers. */
function fakePlace(words: string) {
  const { home, garden, kitchen, folder, snapshot } = fakeHome();
  const servers = [home, garden, kitchen, folder("/work/shed", "shed-id")];
  const working = setInterval(() => {
    for (const server of servers)
      for (const { id, working } of server.sessions.values()) if (working) void work(server, id);
  }, 20);
  const started = new Set<string>();
  async function work(server: (typeof servers)[number], id: string) {
    if (started.has(id)) return;
    started.add(id);
    server.steps(id, "read", { path: "hours.md" })("Ten to four");
    await Bun.sleep(100);
    const callId = `${id}-write`;
    server.requests({
      ...{ sessionId: id, callId, tool: "write", arguments: { path: "hours.md" } },
      preview: { path: "hours.md", before: "Ten to four\n", after: "Ten to five\n" },
      choices: [
        { id: "allow", label: "Yes", verdict: "granted" },
        { id: "deny", label: "No", verdict: "denied" },
      ],
    });
    while (server.asks.some((ask) => ask.callId === callId)) await Bun.sleep(20);
    server.replies(id, `Done: ${words}`);
  }
  return {
    attach: () => snapshot(),
    async close() {
      clearInterval(working);
    },
  };
}
