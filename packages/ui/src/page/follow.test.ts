import { afterEach, expect, it, vi } from "vitest";
import * as realm from "../surfaces/runtime/realm.ts";
import { followTail } from "./follow.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

it("follows a shrinking viewport only while reading the latest entry", () => {
  const resized = new Map<Element, () => void>();
  vi.spyOn(realm, "observeSize").mockImplementation((element, callback) => {
    resized.set(element, () => callback([], {} as ResizeObserver));
    return () => resized.delete(element);
  });
  const pane = document.createElement("section");
  const transcript = document.createElement("ol");
  pane.append(transcript);
  let height = 700;
  let top = 300;
  Object.defineProperties(pane, {
    scrollHeight: { value: 1000 },
    clientHeight: { get: () => height },
    scrollTop: {
      get: () => top,
      set: (value: number) => {
        top = Math.min(value, 1000 - height);
      },
    },
  });
  const tail = followTail(pane, transcript);
  try {
    height = 400;
    resized.get(pane)?.();
    expect(top).toBe(600);
    pane.scrollTop = 123;
    pane.dispatchEvent(new Event("scroll"));
    height = 300;
    resized.get(pane)?.();
    resized.get(transcript)?.();
    expect(top).toBe(123);
    tail.resume();
    expect(top).toBe(700);
  } finally {
    tail.dispose();
  }
  expect(resized.size).toBe(0);
});
