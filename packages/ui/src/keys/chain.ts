import type { LiveKeys } from "./live.ts";

export type ChainKeys = Pick<LiveKeys, "leaderKeys">;

export const chainMark = "↻";
export const chainEnd = "esc done";
export const narrowChainHint = hintOf("moving", chainEnd);

export function chainHint(keys: ChainKeys): string {
  return hintOf("moving panes", stepKeysOf(keys), chainEnd);
}

const directions = ["focus.left", "focus.down", "focus.up", "focus.right"] as const;

const arrows: Readonly<Record<string, string>> = {
  left: "←",
  down: "↓",
  up: "↑",
  right: "→",
};

function hintOf(...parts: readonly string[]): string {
  return parts.filter((part) => part !== "").join(" · ");
}

function stepKeysOf(keys: ChainKeys): string {
  const keysPerDirection = directions.map((action) => keys.leaderKeys(action).map(glyphOf));
  return transpose(keysPerDirection).flat().join(" ");
}

function transpose(columns: readonly (readonly string[])[]): string[][] {
  const height = Math.max(0, ...columns.map((column) => column.length));
  return Array.from({ length: height }, (_, row) => columns.flatMap((column) => column[row] ?? []));
}

function glyphOf(key: string): string {
  return arrows[key] ?? key;
}
