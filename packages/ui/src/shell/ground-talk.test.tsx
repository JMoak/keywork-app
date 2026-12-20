import { readFileSync } from "node:fs";
import { join } from "node:path";
import { steadProfile } from "@keywork-app/product";
import type {
  CreatureDetail,
  CreatureSummary,
  SessionRow,
  WorkspaceView,
} from "@keywork-app/protocol";
import { cleanup, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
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
function aFreshStead(creatures: readonly CreatureSummary[]) {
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
  });
  const host = browserHost({
    server: { url: "http://127.0.0.1:4770", token: "ticket" },
    fetch: noServerAnswers,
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

  it("holds nothing on a stead with no creature yet, which shows the hatch", async () => {
    const { asked } = aFreshStead([]);
    await screen.findByRole("region", { name: "stead" });
    await new Promise((settled) => setTimeout(settled, 50));
    expect(document.querySelector('.kw-slot[data-seat="conversation"]')).toBeNull();
    expect(asked).toEqual([]);
  });
});
