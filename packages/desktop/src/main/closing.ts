import type { ConsoleClosing } from "@keywork-app/product";

export interface ConsoleCloseFacts {
  readonly closing: ConsoleClosing;
  readonly leaving: boolean;
  readonly lastConsole: boolean;
  readonly quitsWithTheLast: boolean;
}

// What a console window asked to close does. Once the app is leaving every window closes, so a
// real quit still quits. Until then only the last console hides or quits; any other closes.
export type ConsoleCloses = "closes" | "hides" | "quits";

export function whenAConsoleCloses(facts: ConsoleCloseFacts): ConsoleCloses {
  if (facts.leaving || !facts.lastConsole) return "closes";
  if (facts.closing === "hides") return "hides";
  return facts.quitsWithTheLast ? "quits" : "closes";
}
