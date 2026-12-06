import { steadProfile } from "@keywork-app/product";
import type {
  CreatureDetail,
  CreatureSummary,
  SessionRow,
  WorkspaceView,
} from "@keywork-app/protocol";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../app.tsx";
import { browserHost } from "../host/browser.ts";
import type { OpenedWorkspace } from "../host/port.ts";
import { fakeClient, noServerAnswers } from "./client-testing.ts";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const homePath = "/managed-home";
const projectPath = "/orchard";
const date = "2026-12-06T09:00:00Z";
const wren: CreatureSummary = {
  slug: "wren",
  name: "Wren",
  sigil: "W",
  created: date,
  skin: "kid",
  seed: 1,
  workshop: "host",
  models: { strong: "inherit", loop: "inherit", decide: "inherit", vision: "inherit" },
  conversation: "home-talk",
  threads: 0,
};
const resident: CreatureDetail = {
  ...wren,
  conversation: "home-talk",
  introduction: "",
  threads: [],
  nextRun: null,
  usage: { date, sessions: 1, costNanos: null },
  routines: "",
};
const homeTalk: SessionRow = {
  id: "home-talk",
  title: "Wren at home",
  createdAt: date,
  lastActivityAt: date,
  messageCount: 0,
  bot: "wren",
};
const projectThread: SessionRow = {
  id: "orchard-thread",
  title: "Count the harvest",
  createdAt: date,
  lastActivityAt: date,
  messageCount: 0,
};

function opened(workspace: string): OpenedWorkspace {
  return {
    workspace,
    serverLabel: "localhost",
    attached: true,
    version: "test",
    binary: undefined,
  };
}

function reading(root: string, identity: string, name: string): WorkspaceView {
  return {
    identity,
    name,
    anchor: { root, source: "launch" },
    declared: false,
    contextDirs: [],
    missingContextDirs: [],
    focusDirs: [],
    trust: "trusted",
    readiness: "undeclared",
  };
}

function aHomeWithAProject() {
  const host = browserHost({
    server: { url: "http://127.0.0.1:4770", token: "ticket" },
    fetch: noServerAnswers,
  });
  host.openHome = async () => ({ ok: true, opened: opened(homePath) });
  const leaveWorkspace = vi.fn(async (_path: string) => undefined);
  host.leaveWorkspace = leaveWorkspace;
  const home = fakeClient({
    workspace: async () => reading(homePath, "qualified-home", "Home"),
    sessions: async () => [homeTalk],
    session: async (id) =>
      id === homeTalk.id
        ? { ...homeTalk, cwd: homePath, asOf: 0, live: true, messages: [] }
        : undefined,
    creatures: async () => [wren],
    creature: async () => resident,
    routines: async () => [],
    listCreatureProjects: async () => ({ projects: [] }),
  });
  const project = fakeClient({
    workspace: async () => reading(projectPath, "qualified-orchard", "orchard"),
    sessions: async () => [projectThread],
    session: async (id) =>
      id === projectThread.id
        ? { ...projectThread, cwd: projectPath, asOf: 0, live: true, messages: [] }
        : undefined,
  });
  const connect = vi.fn((_host, path: string) => (path === homePath ? home : project));
  render(() => <App profile={steadProfile} host={host} connect={connect} />);
  const atHome = async (): Promise<void> => {
    await screen.findByText("Wren at home", { selector: ".kw-frame-name" });
    expect(screen.queryByText("Count the harvest", { selector: ".kw-tree-name" })).toBeNull();
  };
  const inTheProject = async (): Promise<void> => {
    void host.switchWorkspace(projectPath);
    await screen.findByText("Count the harvest", { selector: ".kw-tree-name" });
  };
  const projectsConnected = (): number =>
    connect.mock.calls.filter(([, path]) => path === projectPath).length;
  return { leaveWorkspace, atHome, inTheProject, projectsConnected };
}

describe("the way home from a project opened in the home's console", () => {
  it("is the stead mark: home comes back as it was, and the project is left serving, not closed", async () => {
    const stead = aHomeWithAProject();
    await stead.atHome();
    await stead.inTheProject();
    const bar = await screen.findByRole("navigation", { name: "top bar" });
    fireEvent.click(within(bar).getByRole("button", { name: steadProfile.name }));
    await stead.atHome();
    expect(stead.leaveWorkspace).toHaveBeenCalledExactlyOnceWith(projectPath);
    await stead.inTheProject();
    expect(stead.projectsConnected()).toBe(1);
  });

  it("is a key after the leader, as the town's own key is", async () => {
    const stead = aHomeWithAProject();
    await stead.atHome();
    await stead.inTheProject();
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: ")", code: "Digit0", shiftKey: true });
    await waitFor(() => expect(stead.leaveWorkspace).toHaveBeenCalledOnce());
    await stead.atHome();
  });
});
