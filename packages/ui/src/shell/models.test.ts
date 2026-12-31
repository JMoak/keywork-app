import type { BatchListener, StreamNotice } from "@keywork-app/client";
import { waitFor } from "@solidjs/testing-library";
import { expect, it, vi } from "vitest";
import { wrenDetail } from "../panes/creature/testing.ts";
import { followModels, followTalking } from "./models.ts";

it("keeps the last inventory for display without reporting a failed read as fresh", async () => {
  const report = { generatedAt: "2026-11-12T12:00:00Z", nodes: [] };
  const models = vi
    .fn(async () => report)
    .mockResolvedValueOnce(report)
    .mockRejectedValueOnce(new Error("offline"));
  const reading = followModels({
    client: { models },
    feed: { subscribe: () => () => {}, onNotice: () => () => {} },
  });
  await waitFor(() => expect(reading.report()).toBe(report));
  expect(await reading.read()).toBeUndefined();
  expect(reading.report()).toBe(report);
});

it("recovers a late subscriber on reconnect without overwriting a newer talking event", async () => {
  let deliver!: BatchListener;
  let notice!: (notice: StreamNotice) => void;
  const profile = wrenDetail();
  const talking = { provider: "mill", model: "local/tools", mode: "tools" } as const;
  const creature = vi
    .fn(async () => {
      deliver([
        {
          id: 1,
          sessionId: "",
          ts: profile.created,
          type: "creature.talking",
          payload: { slug: profile.slug, talking },
        },
      ]);
      return { ...profile, talking: { refused: "unreachable", detail: "server down" } };
    })
    .mockRejectedValueOnce(new Error("disconnected"));
  const reading = followTalking({
    client: { creature },
    feed: {
      subscribe: (listener) => {
        deliver = listener;
        return () => {};
      },
      onNotice: (listener) => {
        notice = listener;
        return () => {};
      },
    },
  });
  reading.of(profile.slug);
  await waitFor(() => expect(creature).toHaveBeenCalledOnce());
  notice({ kind: "connected" });
  await waitFor(() =>
    expect(reading.of(profile.slug)).toEqual({ conversation: profile.conversation, talking }),
  );
});
