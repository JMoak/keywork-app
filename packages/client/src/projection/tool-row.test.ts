import { describe, expect, it } from "vitest";
import { lineBreakMark, toolSubject } from "./tool-row.ts";

describe("a tool's subject", () => {
  it("never flattens a multi-line command into what reads as one harmless line", () => {
    expect(toolSubject({ command: "echo ok\nmkdir pwned-dir" })).toBe(
      `echo ok ${lineBreakMark} mkdir pwned-dir`,
    );
    expect(toolSubject({ command: "  git   status  " })).toBe("git status");
  });

  it("names the folder a command goes to first, so that what it does there is still read", () => {
    const at = (place: string) => toolSubject({ command: `cd ${place} && cat teas.txt` });
    expect(at('"C:/Users/keeper/work/tea-shop"')).toBe("cd tea-shop && cat teas.txt");
    expect(at("/home/keeper/work/tea-shop/")).toBe("cd tea-shop && cat teas.txt");
    expect(at("'/home/keeper/tea shop'")).toBe('cd "tea shop" && cat teas.txt');
    expect(at("../other")).toBe("cd ../other && cat teas.txt");
    expect(toolSubject({ command: "cd /home/keeper/work" })).toBe("cd /home/keeper/work");
  });

  it("cuts a long subject visibly", () => {
    const subject = toolSubject({ command: "x".repeat(200) });
    expect(subject).toHaveLength(60);
    expect(subject.endsWith("…")).toBe(true);
  });
});
