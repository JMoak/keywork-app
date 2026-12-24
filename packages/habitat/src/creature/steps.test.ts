import { describe, expect, it } from "vitest";
import { toolClip } from "./semantic.ts";
import { stepWords } from "./steps.ts";

describe("the words for a step", () => {
  it.each([
    ["web_search", "cheap flights", "searching the web for cheap flights", "read"],
    ["web_fetch", "https://example.com", "opening https://example.com", "read"],
    ["tool_search", "select:Read", "looking for a tool", "read"],
    ["todo_write", "", "writing its list", "carve"],
    ["plan", "# Plan", "making a plan", "carve"],
    ["skill", "release", "following the skill release", "read"],
    ["delegate", "Find the tests", "handing on Find the tests", "work"],
    ["multi-edit", "a.ts", "editing a.ts", "carve"],
    ["file_change", "C:/work/prices", "changing files in C:/work/prices", "carve"],
    ["patch", "a.ts", "editing a.ts", "carve"],
  ])("%s", (tool, subject, words, clip) => {
    expect(stepWords(tool, subject)).toBe(words);
    expect(toolClip(tool)).toBe(clip);
  });

  it("reads a name nobody gave words to as words", () => {
    expect(stepWords("linear__create_issue", "Menu")).toBe("using create issue from linear Menu");
    expect(stepWords("task_output", "", true)).toBe("used task output");
  });
});
