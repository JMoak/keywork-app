import { steadProfile } from "@keywork-app/product";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "../app.tsx";
import { browserHost } from "../host/browser.ts";
import type { HostPort } from "../host/port.ts";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("adds seconds to a long home opening and stops counting on failure", async () => {
  vi.useFakeTimers();
  const host = browserHost();
  host.openHome = async () => ({
    ok: false,
    failure: { kind: "failed", exitCode: 1, detail: "failed" },
  });
  render(() => <App host={host} profile={steadProfile} />);
  const status = screen.getByRole("status");
  expect(status.textContent).toContain("Opening your creature’s home");
  expect(status.querySelector(".kw-open-waited")).toBeNull();
  vi.advanceTimersByTime(3000);
  expect(status.querySelector(".kw-open-waited")?.textContent).toBe("· 3s");
  await Promise.resolve();
  expect(status.isConnected).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it("offers to reopen consent after a decline and waits for an explicit press", async () => {
  const host = browserHost();
  host.enableRuntime = vi.fn(async () => undefined);
  host.openHome = vi.fn<NonNullable<HostPort["openHome"]>>().mockResolvedValue({
    ok: false,
    failure: {
      kind: "unresolved",
      message: "The shared engine is not running.",
      nextAction: "Enable background work before opening your creature home or a project.",
    },
  });
  render(() => <App host={host} profile={steadProfile} />);
  const enable = await screen.findByRole("button", { name: "Enable background work" });
  expect(screen.getByRole("status").textContent).toBe(
    "Your creatures need the engine running to have a home.",
  );
  expect(host.enableRuntime).not.toHaveBeenCalled();
  fireEvent.click(enable);
  await screen.findByRole("button", { name: "Enable background work" });
  expect(host.enableRuntime).toHaveBeenCalledTimes(1);
  expect(host.openHome).toHaveBeenCalledTimes(2);
});

it("keeps a lost connection under details and gives the next step its own line on retry", async () => {
  const host = browserHost();
  host.openHome = vi
    .fn<NonNullable<HostPort["openHome"]>>()
    .mockRejectedValueOnce(new Error("fetch failed"))
    .mockResolvedValueOnce({
      ok: false,
      failure: {
        kind: "unresolved",
        message: "The private creature home is unavailable.",
        nextAction: "Restart the app after preparing its shared engine.",
      },
    });
  render(() => <App host={host} profile={steadProfile} />);
  const retry = await screen.findByRole("button", { name: "Retry home" });
  expect(screen.getByRole("status").textContent).toBe("your creature’s home did not open");
  const fold = document.querySelector("details");
  expect(fold?.open).toBe(false);
  expect(fold?.textContent).toContain("fetch failed");
  fireEvent.click(retry);
  await screen.findByText("Restart the app after preparing its shared engine.");
  expect(screen.getByRole("status").textContent).toBe("The private creature home is unavailable.");
  expect(document.querySelector("details")).toBeNull();
});
