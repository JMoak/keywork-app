import type { ConsoleClient } from "@keywork-app/client";
import type { KeeperShowOutcome } from "@keywork-app/protocol";
import { answeredLines, signalClearedLine, unansweredLine } from "./copy.ts";

export type SettingAnswers = Pick<ConsoleClient, "answerSetting">;

export type SignalClearing = Pick<ConsoleClient, "clearSignal">;

export type ThemeClearing = Pick<ConsoleClient, "clearTheme">;

export async function answerSetting(
  answers: SettingAnswers,
  id: string,
  outcome: KeeperShowOutcome,
): Promise<string | undefined> {
  try {
    const refusal = await answers.answerSetting(id, outcome);
    if (refusal === undefined) return answeredLines[outcome];
    return refusal.refused === "conflict" ? undefined : unansweredLine(refusal.detail);
  } catch (cause) {
    return unansweredLine(cause instanceof Error ? cause.message : String(cause));
  }
}

export async function clearSignal(
  clearing: SignalClearing,
  id: string,
): Promise<string | undefined> {
  try {
    const refusal = await clearing.clearSignal(id);
    if (refusal === undefined) return signalClearedLine;
    return refusal.refused === "conflict" ? undefined : unansweredLine(refusal.detail);
  } catch (cause) {
    return unansweredLine(cause instanceof Error ? cause.message : String(cause));
  }
}

// Whether the server now knows the keeper chose this one's theme. A refusal changes nothing here:
// his choice holds in this console either way.
export async function clearTheme(clearing: ThemeClearing, id: string): Promise<boolean> {
  try {
    return (await clearing.clearTheme(id)) === undefined;
  } catch {
    return false;
  }
}

export function pinAnswer(pinned: boolean): KeeperShowOutcome {
  return pinned ? "unpinned" : "pinned";
}
