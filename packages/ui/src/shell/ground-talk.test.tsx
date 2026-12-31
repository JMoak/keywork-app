import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type ConsoleClient, PromptRefusal } from "@keywork-app/client";
import { steadProfile } from "@keywork-app/product";
import type {
  ConversationModel,
  CreatureDetail,
  CreatureSummary,
  SessionRow,
  WorkspaceView,
} from "@keywork-app/protocol";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../app.tsx";
import { browserHost } from "../host/browser.ts";
import type { OpenedWorkspace } from "../host/port.ts";
import { fakeClient, noServerAnswers } from "./client-testing.ts";
import { chosenCreatureKey } from "./front.ts";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const homePath = "/managed-home";
const date = "2026-12-06T09:00:00Z";

function creature(slug: string, name: string): CreatureSummary {
  return {
    slug,
    name,
    sigil: name[0] ?? "C",
    created: date,
    skin: "kid",
    seed: 1,
    workshop: "host",
    models: { strong: "inherit", loop: "inherit", decide: "inherit", vision: "inherit" },
    conversation: null,
    threads: 0,
  };
}

function talkOf(slug: string, name: string): SessionRow {
  return {
    id: `${slug}-talk`,
    title: `${name} at home`,
    createdAt: date,
    lastActivityAt: date,
    messageCount: 0,
    bot: slug,
  };
}

const opened: OpenedWorkspace = {
  workspace: homePath,
  serverLabel: "localhost",
  attached: true,
  version: "test",
  binary: undefined,
};

const reading: WorkspaceView = {
  identity: "qualified-home",
  name: "Home",
  anchor: { root: homePath, source: "launch" },
  declared: false,
  contextDirs: [],
  missingContextDirs: [],
  focusDirs: [],
  trust: "trusted",
  readiness: "undeclared",
};

// A stead whose creatures have never been talked to: none has a conversation until one is asked
// for, and asking for a creature opens its conversation.
function aFreshStead(
  creatures: readonly CreatureSummary[],
  options: {
    client?: Partial<ConsoleClient>;
    talking?: ConversationModel;
    fetch?: typeof fetch;
  } = {},
) {
  const asked: string[] = [];
  const talks = creatures.map((each) => talkOf(each.slug, each.name));
  const client = fakeClient({
    workspace: async () => reading,
    sessions: async () => talks,
    session: async (id) => {
      const row = talks.find((talk) => talk.id === id);
      return row === undefined
        ? undefined
        : { ...row, cwd: homePath, asOf: 0, live: true, messages: [] };
    },
    creatures: async () => [...creatures],
    creature: async (slug) => {
      asked.push(slug);
      const summary = creatures.find((each) => each.slug === slug);
      if (summary === undefined) return { refused: "missing", detail: "no such creature" };
      const detail: CreatureDetail = {
        ...summary,
        conversation: `${slug}-talk`,
        ...(options.talking && { talking: options.talking }),
        introduction: "",
        threads: [],
        nextRun: null,
        usage: { date, sessions: 0, costNanos: null },
        routines: "",
      };
      return detail;
    },
    routines: async () => [],
    listCreatureProjects: async () => ({ projects: [] }),
    ...options.client,
  });
  const host = browserHost({
    server: { url: "http://127.0.0.1:4770", token: "ticket" },
    fetch: options.fetch ?? noServerAnswers,
  });
  host.openHome = async () => ({ ok: true, opened });
  render(() => <App profile={steadProfile} host={host} connect={() => client} />);
  return { asked };
}

function seatedTalk(): string | undefined {
  const seat = document.querySelector('.kw-slot[data-seat="conversation"]');
  return seat?.querySelector(".kw-frame-name")?.textContent ?? undefined;
}

describe("the middle of the ground on a stead", () => {
  it("holds the first creature's conversation where none has been chosen, opening it if it has none", async () => {
    const { asked } = aFreshStead([creature("wren", "Wren"), creature("fern", "Fern")]);
    await waitFor(() => expect(seatedTalk()).toBe("Wren at home"));
    expect(new Set(asked)).toEqual(new Set(["wren"]));
  });

  it("fades only the scrolling transcript within the space above its first line", async () => {
    render(() => (
      <style>
        {readFileSync(join(import.meta.dirname, "../page/page.css"), "utf8")}
        {readFileSync(join(import.meta.dirname, "front.css"), "utf8")}
      </style>
    ));
    aFreshStead([creature("wren", "Wren")]);
    const pane = await screen.findByRole("region", { name: "conversation" });
    const transcript = await screen.findByRole("log");
    pane.style.setProperty("--kw-half", "12px");
    const inset = getComputedStyle(transcript).paddingTop;
    const scroller = getComputedStyle(pane);
    expect(inset).toBe("12px");
    expect(scroller.scrollPaddingTop).toBe(inset);
    const mask = scroller.maskImage.replaceAll("var(--kw-half)", inset);
    expect(mask).toMatch(/linear-gradient\(\s*to bottom,\s*transparent 0/);
    expect(mask).toMatch(/0 12px,\s*currentColor 0/);
    expect(getComputedStyle(transcript).maskImage).not.toContain("gradient");
  });

  it("holds the conversation of the creature last chosen", async () => {
    localStorage.setItem(chosenCreatureKey(steadProfile, homePath), "fern");
    aFreshStead([creature("wren", "Wren"), creature("fern", "Fern")]);
    await waitFor(() => expect(seatedTalk()).toBe("Fern at home"));
  });

  it("keeps a refused prompt for review while changing only the named conversation", async () => {
    const current = { provider: "mill", model: "local/talk", mode: "chat" } as const;
    const next = { provider: "mill", model: "local/tools" };
    const prompt = vi
      .fn<ConsoleClient["prompt"]>()
      .mockRejectedValueOnce(new PromptRefusal("the server isn’t answering", "unreachable"))
      .mockResolvedValue("started");
    const setModel = vi
      .fn<ConsoleClient["setModel"]>()
      .mockResolvedValueOnce({ refused: "unresolved", detail: "server busy" })
      .mockResolvedValue({ model: next, notice: "model → mill/local/tools" });
    const updateCreature = vi.fn<ConsoleClient["updateCreature"]>();
    const endpoint = "http://127.0.0.1:8000/v1";
    const health = { state: "up" };
    const models = [current.model, next.model].map((id) => ({
      id,
      health,
      loaded: true,
      classes: [],
    }));
    const server = { kind: "vllm", connection: "mill", root: endpoint, health, models };
    const writes: unknown[] = [];
    aFreshStead([creature("wren", "Wren")], {
      client: { prompt, setModel, updateCreature },
      talking: current,
      fetch: async (url, init) => {
        const path = new URL(String(url)).pathname;
        if (path.startsWith("/models/") && init?.method !== "GET") {
          writes.push({ path, body: JSON.parse(String(init?.body)) });
          return Response.json({
            status: "unrecognized",
            records: [
              {
                model: next.model,
                tools: { known: true, value: true, evidence: { source: "behaviour-probe" } },
              },
            ],
            listedOnly: [],
          });
        }
        if (path === "/doc") return Response.json({ info: { version: "test" }, paths: {} });
        return Response.json({
          nodes: [{ servers: [server] }],
          conversation: { provider: "other", model: "default", mode: "tools" },
        });
      },
    });
    await screen.findByText("conversation only");
    const input = screen.getByLabelText<HTMLTextAreaElement>("prompt");
    const text = "Which files changed?";
    fireEvent.input(input, { target: { value: text } });
    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByText("the server isn’t answering");
    expect(input.value).toBe(text);
    fireEvent.click(screen.getByRole("button", { name: "model settings" }));
    await screen.findByRole("dialog", { name: "model for Wren at home" });
    expect(screen.getByText(/your draft stays here/i).textContent).toContain(
      "earlier messages and tool results",
    );
    const picker = await screen.findByLabelText<HTMLSelectElement>("model");
    expect(picker.value).toBe(current.model);
    expect(screen.queryByText("default")).toBeNull();
    expect(writes).toEqual([]);
    fireEvent.change(picker, { target: { value: next.model } });
    fireEvent.click(screen.getByRole("button", { name: "check tools" }));
    await screen.findByText(/answered and called the test tool/);
    expect(writes).toEqual([
      {
        path: "/models/probe",
        body: { endpoint, model: next.model, behaviour: true, refresh: true },
      },
    ]);
    expect(setModel).not.toHaveBeenCalled();
    const use = screen.getByRole("button", { name: "use for this conversation" });
    fireEvent.click(use);
    await screen.findByText(/server busy/);
    expect(document.activeElement).toBe(picker);
    expect(picker.value).toBe(next.model);
    fireEvent.click(use);
    await screen.findByText("model → mill/local/tools");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(setModel.mock.calls).toEqual([
      ["wren-talk", "mill/local/tools"],
      ["wren-talk", "mill/local/tools"],
    ]);
    expect(writes).toHaveLength(1);
    expect(updateCreature).not.toHaveBeenCalled();
    expect(prompt).toHaveBeenCalledOnce();
    expect(input.value).toBe(text);
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(prompt).toHaveBeenCalledTimes(2));
    expect(prompt).toHaveBeenLastCalledWith("wren-talk", text, "queue");
  });

  it("holds nothing on a stead with no creature yet, which shows the hatch", async () => {
    const { asked } = aFreshStead([]);
    await screen.findByRole("region", { name: "stead" });
    await new Promise((settled) => setTimeout(settled, 50));
    expect(document.querySelector('.kw-slot[data-seat="conversation"]')).toBeNull();
    expect(asked).toEqual([]);
  });
});

describe("drafts in a shared conversation seat", () => {
  async function atHome(client: Partial<ConsoleClient>) {
    aFreshStead([creature("wren", "Wren"), creature("fern", "Fern")], { client });
    await waitFor(() => expect(seatedTalk()).toBe("Wren at home"));
    const input = screen.getByLabelText<HTMLTextAreaElement>("prompt");
    const type = (value: string) => fireEvent.input(input, { target: { value } });
    const enter = (options: Partial<KeyboardEventInit> = {}) =>
      fireEvent.keyDown(input, { key: "Enter", ...options });
    const open = async (name: string) => {
      if (!document.querySelector(".kw-tree-row")) {
        fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
        fireEvent.keyDown(document.body, { key: "t" });
      }
      fireEvent.click(await screen.findByText(name, { selector: ".kw-tree-name" }));
      await waitFor(() => expect(seatedTalk()).toBe(name));
    };
    return { input, type, enter, open };
  }

  it("requires a fresh Enter after refusal and keeps each creature's draft separate", async () => {
    const prompt = vi
      .fn<ConsoleClient["prompt"]>()
      .mockRejectedValueOnce(new PromptRefusal("offline", "unreachable"))
      .mockResolvedValue("started");
    const { input, type, enter, open } = await atHome({ prompt });
    type("ask Wren");
    enter();
    await screen.findByText("offline");
    enter({ repeat: true });
    expect(input.value).toBe("ask Wren");
    type("ask Wren about the report");
    await open("Fern at home");
    expect(input.value).toBe("");
    type("ask Fern");
    await open("Wren at home");
    expect(input.value).toBe("ask Wren about the report");
    expect(prompt).toHaveBeenCalledOnce();
    enter();
    expect(prompt).toHaveBeenLastCalledWith("wren-talk", "ask Wren about the report", "queue");
    await open("Fern at home");
    expect(input.value).toBe("ask Fern");
  });

  it.each(["", "next thought"])(
    "opens a replacement after the old session leaves the list, keeping the next draft %j",
    async (next) => {
      let row = talkOf("wren", "Wren");
      const prompt = vi
        .fn<ConsoleClient["prompt"]>()
        .mockResolvedValueOnce("missing")
        .mockResolvedValue("started");
      const { input, type, enter } = await atHome({
        sessions: async () => [row],
        session: async (id) =>
          id === row.id ? { ...row, cwd: homePath, asOf: 0, live: true, messages: [] } : undefined,
        prompt,
        createSession: async () => {
          row = talkOf("new", "New");
          return row;
        },
      });
      type("first message");
      enter();
      if (next) type(next);
      await waitFor(() => expect(prompt).toHaveBeenCalledTimes(2));
      expect(prompt).toHaveBeenLastCalledWith("new-talk", "first message", "queue");
      expect(seatedTalk()).toBe("New at home");
      expect(input.value).toBe(next);
    },
  );

  it.each(["refused", "missing", "creating"] as const)(
    "leaves a later conversation alone when the previous send is %s",
    async (stage) => {
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      const prompt = vi.fn<ConsoleClient["prompt"]>(async () => {
        if (stage !== "creating") await pending;
        if (stage === "refused") throw new PromptRefusal("offline", "unreachable");
        return "missing";
      });
      const createSession = vi.fn<ConsoleClient["createSession"]>(async () => {
        await pending;
        return talkOf("new", "New");
      });
      const { input, type, enter, open } = await atHome({ prompt, createSession });
      type("ask Wren");
      enter();
      if (stage === "creating") await waitFor(() => expect(createSession).toHaveBeenCalledOnce());
      await open("Fern at home");
      type("ask Fern");
      release();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(seatedTalk()).toBe("Fern at home");
      expect(input.value).toBe("ask Fern");
      expect(createSession).toHaveBeenCalledTimes(stage === "creating" ? 1 : 0);
      expect(prompt).toHaveBeenCalledOnce();
      await open("Wren at home");
      expect(input.value).toBe("ask Wren");
    },
  );
});
