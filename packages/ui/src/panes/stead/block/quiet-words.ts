import type { Notice, Quiet } from "@keywork-app/protocol";
import { clockWord } from "../../../chrome/clock-word.ts";

export const quietWords = {
  card: "quiet",
  now: "Quiet now",
  hours: "Quiet hours",
  from: "from",
  to: "to",
  done: "done",
  on: "on",
  off: "off",
  later: "later",
  earlier: "earlier",
} as const;

export const quietKeys = {
  now: "n",
  hours: "h",
  from: "f",
  to: "t",
  done: "esc",
} as const;

export const sameStartAndEnd = "Quiet hours need a start and an end that differ.";

export const awayWords = {
  heading: "While you were away",
  canWait: "Can wait",
  note: "note",
  putAway: "put away",
  later: "later",
} as const;

export const awayKeys = { putAway: "enter", later: "esc" } as const;

export function noteHeading(away: { readonly quietEnded: boolean }): string {
  return away.quietEnded ? awayWords.heading : awayWords.canWait;
}

export function quietActLabel(quiet: Quiet | null, offsetMinutes: number): string {
  if (quiet === null) return "quiet";
  if (quiet.until === null) return "quiet now";
  return `quiet until ${clockWord(Date.parse(quiet.until), offsetMinutes)}`;
}

export function quietActSpoken(quiet: Quiet | null, offsetMinutes: number): string {
  return `${quietActLabel(quiet, offsetMinutes)}: press to set quiet hours`;
}

export function foldedLine(folded: number): string {
  return `and ${folded} more`;
}

export function noticeWhen(notice: Pick<Notice, "at">, offsetMinutes: number): string {
  return clockWord(Date.parse(notice.at), offsetMinutes);
}

export const timeStepMinutes = 30;

export function timeTyped(text: string): string | undefined {
  const digits = /^\s*(\d{1,2})(?::?(\d{2}))?\s*$/.exec(text);
  if (digits === null) return undefined;
  const hours = Number(digits[1]);
  const minutes = Number(digits[2] ?? "0");
  return hours > 23 || minutes > 59 ? undefined : clock(hours, minutes);
}

export function timeStepped(time: string, minutes: number): string {
  const [hours = 0, past = 0] = time.split(":").map(Number);
  const day = 24 * 60;
  const at = (((hours * 60 + past + minutes) % day) + day) % day;
  return clock(Math.floor(at / 60), at % 60);
}

function clock(hours: number, minutes: number): string {
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}
