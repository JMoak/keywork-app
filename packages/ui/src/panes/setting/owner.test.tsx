import type { ConsoleClient } from "@keywork-app/client";
import type { FileRange } from "@keywork-app/protocol";
import { cleanup, render, waitFor } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { browserHost } from "../../host/browser.ts";
import { inertShellExtras, inertWorkspaceClient } from "../../shell/trust-testing.ts";
import { definitionOf } from "../index.ts";
import type { ShellSeams } from "../registry.ts";

vi.mock("../file/text-view.ts", () => ({
  mountTextView: (host: HTMLElement, text: string) => {
    host.textContent = text;
    return {
      replace: (next: string) => {
        host.textContent = next;
      },
      scrollTo: () => undefined,
      scrollBy: () => undefined,
      scrollPage: () => undefined,
      scrollOffset: () => 0,
      scrollToOffset: () => undefined,
      land: () => undefined,
      lineCount: () => text.split("\n").length,
      lineAtTop: () => 1,
      destroy: () => undefined,
    };
  },
}));

afterEach(cleanup);

describe("a setting pane", () => {
  it("reads what it shows from the server that set it out, not from the open project", async () => {
    const home = shellReading("/managed-home");
    const project = shellReading("/project");
    const shell: ShellSeams = {
      ...project.shell,
      shellOfSetting: (id) => (id === "from-home" ? home.shell : project.shell),
    };

    const SettingPane = definitionOf("setting").component;
    render(() => (
      <SettingPane
        id="p1"
        spec={{
          kind: "setting",
          setting: {
            id: "from-home",
            creature: "wren",
            sessionId: "home-conversation",
            what: { kind: "file", ref: "reel/plan.md" },
          },
        }}
        focused={false}
        shell={shell}
        onAction={() => undefined}
      />
    ));

    await waitFor(() => expect(home.requests).toEqual(["reel/plan.md"]));
    expect(project.requests).toEqual([]);
  });

  it("reads a file of the project open here from that project's server, though a creature's home set it out", async () => {
    const home = shellReading("C:/keeper/.keywork/home");
    const project = shellReading("C:\\work\\orchard");
    const shell: ShellSeams = { ...project.shell, shellOfSetting: () => home.shell };

    const SettingPane = definitionOf("setting").component;
    render(() => (
      <SettingPane
        id="p1"
        spec={{
          kind: "setting",
          setting: {
            id: "from-home",
            creature: "wren",
            sessionId: "home-conversation",
            what: { kind: "file", ref: "C:/work/orchard/harvest.md" },
          },
        }}
        focused={false}
        shell={shell}
        onAction={() => undefined}
      />
    ));

    await waitFor(() => expect(project.requests).toEqual(["C:/work/orchard/harvest.md"]));
    expect(home.requests).toEqual([]);
  });
});

function shellReading(workspace: string): { shell: ShellSeams; requests: string[] } {
  const requests: string[] = [];
  const client = inertWorkspaceClient({
    file: async (path: string, _range?: FileRange) => {
      requests.push(path);
      return {
        path,
        bytes: 10,
        from: 0,
        to: 10,
        text: "# The plan",
        truncated: false,
        encoding: "utf-8",
      };
    },
  }) as unknown as ConsoleClient;
  const shell: ShellSeams = {
    store: {} as ShellSeams["store"],
    keys: { chord: (action) => `ctrl+k ${action}`, leader: () => "ctrl+k" },
    sessions: { openSession: () => {}, newSession: async () => {}, startSession: async () => {} },
    host: browserHost(),
    workspace,
    currentSession: () => undefined,
    focusedPane: () => undefined,
    rebind: () => {},
    unseen: () => false,
    ...inertShellExtras({ client }),
  };
  return { shell, requests };
}
