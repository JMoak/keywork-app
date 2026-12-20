import { expect, test } from "bun:test";
import { session } from "./bridge.ts";
import { sampleCommand, sampleSnapshot } from "./sample.ts";

test("a busy day fills every feed state and its long request only settles in the sample", async () => {
  const { items } = sampleSnapshot(1, true);
  expect(items.length).toBe(145);
  expect(new Set(items.map((item) => item.creature)).size).toBe(16);
  expect(new Set(items.map((item) => item.state))).toEqual(
    new Set(["working", "needs-you", "delivered", "replied", "stopped", "earned"]),
  );
  expect(items.filter((item) => item.stale)).toHaveLength(3);
  expect(sampleCommand.length).toBeGreaterThan(200);
  for (const choice of ["deny", "allow"]) {
    const frames: string[] = [];
    const channel = session("", undefined, (line) => frames.push(line), undefined, undefined, true);
    try {
      channel.receive("refresh");
      channel.receive("talk 1");
      await Bun.sleep(0);
      expect(frames.some((line) => line.startsWith("town\t1\t16\t"))).toBe(true);
      expect(frames.some((line) => line.startsWith("roster\t1\t16\t"))).toBe(true);
      channel.receive("talk-pick 1 1 0");
      const history = frames.find((line) => line.startsWith("chat\t1\t1\t1\t"));
      expect(history?.split("\t")[5]).toBe("128");
      expect(history?.length).toBeGreaterThan(6000);
      const ask = frames.find((line) => line.startsWith("ask\t1\t1\t1\t"));
      expect(ask).toContain(sampleCommand);
      expect(ask).toContain("No command will run.");
      channel.receive(`talk-answer 1 1 1 ${choice}`);
      channel.receive(`talk-answer 1 1 1 ${choice}`);
      expect(frames.filter((line) => line.startsWith("feed\t2\t144\t"))).toHaveLength(1);
      channel.receive("talk-pick 1 2 0");
      expect(frames.filter((line) => line.startsWith("ask\t1\t2\t"))).toHaveLength(0);
    } finally {
      channel.dispose();
    }
  }
});
