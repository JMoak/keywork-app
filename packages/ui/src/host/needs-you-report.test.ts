import type { BatchListener } from "@keywork-app/client";
import type {
  BusEnvelope,
  Digest,
  Notice,
  NotificationState,
  ServedRefusal,
} from "@keywork-app/protocol";
import { createRoot, createSignal } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import {
  createKeeperNotifications,
  createNotificationSource,
  type KeeperNotifications,
} from "../shell/notifications.ts";
import { awayToastTitle, reportNeedsYou } from "./needs-you-report.ts";
import type { HostNotice } from "./port.ts";

const disposers: Array<() => void> = [];

afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
});

describe("the tray badge", () => {
  it("reports the queue length as the badge, only when it changes", () => {
    const harness = reporting(1);
    expect(harness.badges).toEqual([1]);
    harness.count(2);
    harness.count(2);
    harness.count(0);
    expect(harness.badges).toEqual([1, 2, 0]);
  });

  it("clears the badge when the window lets go of its queue", () => {
    const harness = reporting(1);
    harness.stop();
    expect(harness.badges).toEqual([1, 0]);
  });
});

describe("the bell", () => {
  it("rings only for an interrupt notice that is not held, and once for all that quiet held back", async () => {
    const harness = reporting(0);
    const work = harness.serve("C:/work");
    const home = harness.serve("C:/home");
    await settle();

    work.deliver(noticed(question("c1")));
    work.deliver(noticed(question("c2", { held: true })));
    work.deliver(noticed(question("c3", { tier: "digest", held: true })));
    work.deliver(noticed(question("c4", { tier: "log" })));
    work.deliver(noticed(question("c5"), { replay: true }));
    await settle();
    expect(harness.toasts).toEqual([
      {
        title: "Allow writing notes.md?",
        body: "",
        trigger: { kind: "ask", workspace: "C:/work", sessionId: "s1", callId: "c1" },
      },
    ]);

    work.deliver(digested("d1", "arrived", [question("c3", { tier: "digest" })]));
    await settle();
    expect(harness.toasts).toHaveLength(1);

    work.deliver(digested("d2", "quiet-ended", [question("c2"), question("c6")]));
    home.deliver(digested("d3", "quiet-ended", [question("c7")]));
    await settle();
    expect(harness.toasts.slice(1)).toEqual([
      {
        title: awayToastTitle,
        body: "Allow writing notes.md? · and 1 more",
        trigger: { kind: "porch", workspace: "C:/work" },
      },
    ]);
  });
});

function reporting(initial: number) {
  return createRoot((dispose) => {
    disposers.push(dispose);
    const [count, setCount] = createSignal(initial);
    const badges: number[] = [];
    const toasts: HostNotice[] = [];
    const notifications = createKeeperNotifications();
    const stop = reportNeedsYou({ count }, notifications, {
      setNeedsYou: async (held) => void badges.push(held),
      notify: async (toast) => void toasts.push(toast),
    });
    return { badges, toasts, stop, count: setCount, serve: served(notifications) };
  });
}

function served(notifications: KeeperNotifications) {
  return (workspace: string) => {
    const listeners = new Set<BatchListener>();
    notifications.attach(
      createNotificationSource({
        workspace,
        client: {
          notifications: async () => nothingHeld,
          changeNotifications: async () => nothingHeld,
          putDigestAway: async (): Promise<ServedRefusal> => ({ refused: "missing", detail: "" }),
        },
        feed: {
          subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
          onNotice: () => () => undefined,
        },
      }),
    );
    return {
      deliver: (envelope: BusEnvelope) => {
        for (const listener of [...listeners]) listener([envelope]);
      },
    };
  };
}

const nothingHeld: NotificationState = {
  settings: {
    quietHours: { on: false, start: "22:00", end: "07:00" },
    doNotDisturb: false,
    tz: null,
  },
  quiet: null,
  held: [],
  digest: null,
};

function question(callId: string, overrides: Partial<Notice> = {}): Notice {
  return {
    id: `ask:${callId}`,
    tier: "interrupt",
    held: false,
    creature: "osk",
    session: "s1",
    title: "Allow writing notes.md?",
    at: "2026-11-26T07:00:00.000Z",
    about: { kind: "ask", callId, tool: "write" },
    ...overrides,
  };
}

let nextId = 1;

function noticed(notice: Notice, more: { replay?: boolean } = {}): BusEnvelope {
  return wired("notifications.notice", { notice, ...more });
}

function digested(id: string, reason: Digest["reason"], notices: Notice[]): BusEnvelope {
  const digest: Digest = {
    id,
    at: "2026-11-26T07:00:00.000Z",
    reason,
    notices,
    folded: 0,
    seenAt: null,
  };
  return wired("notifications.digest", { change: "ready", digest });
}

function wired(type: string, payload: object): BusEnvelope {
  return {
    id: nextId++,
    ts: "2026-11-26T07:00:00.000Z",
    sessionId: "",
    type,
    payload,
  } as BusEnvelope;
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
