import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { catchMainFaults, type MainFault } from "./faults.ts";

const logPath = "/keeper/stead/errors.log";
const nine = "2026-11-26T09:00:00.000Z";

// Electron's own listener shows its blocking error box unless another listener stands beside it.
function processWithElectronsBox(): { process: EventEmitter; boxes: string[] } {
  const process = new EventEmitter();
  const boxes: string[] = [];
  process.on("uncaughtException", (error: Error) => {
    if (process.listenerCount("uncaughtException") === 1) boxes.push(error.message);
  });
  return { process, boxes };
}

describe("a fault in the main process", () => {
  it("shows no system box, is written to the log, and reaches the keeper as one line", () => {
    const { process, boxes } = processWithElectronsBox();
    const written: { path: string; text: string }[] = [];
    const told: MainFault[] = [];
    const faults = catchMainFaults({
      on: (event, listener) => process.on(event, listener),
      logPath: () => logPath,
      append: (path, text) => written.push({ path, text }),
      tell: (fault) => told.push(fault),
      now: () => Date.parse(nine),
    });

    process.emit("uncaughtException", new TypeError("a pane ended\nwhile it was being resized"));
    process.emit("unhandledRejection", "the engine hung up");

    expect(boxes).toEqual([]);
    expect(written.map((entry) => entry.path)).toEqual([logPath, logPath]);
    expect(written[0]?.text).toContain("TypeError: a pane ended\nwhile it was being resized");
    expect(written[0]?.text).toContain("faults.test.ts");
    expect(told).toEqual([
      { at: nine, message: "TypeError: a pane ended", logPath, count: 1 },
      { at: nine, message: "the engine hung up", logPath, count: 2 },
    ]);
    expect(faults.standing()).toEqual(told[1]);
    faults.log("foreground probe", "access denied");
    expect(written[2]?.text).toContain("access denied");
    expect(told).toHaveLength(2);
    expect(faults.standing()).toEqual(told[1]);
  });
});
