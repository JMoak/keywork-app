import type { AnswerOrigin, DenyReason, PromptOrigin, ReachOrigin } from "@keywork-app/protocol";

export function originLabel(origin: PromptOrigin): string | undefined {
  switch (origin.kind) {
    case "creature":
      return `from ${origin.creature}'s thread`;
    case "external":
      return `via ${origin.client}`;
    case "keeper":
    case "answer":
    case "reach":
    case "program":
      return undefined;
  }
}

export const allowedOnceLine = "you allowed it once";

// A turn the engine began itself once the keeper let a refused host through: said as what he did.
export function reachLine(reach: Pick<ReachOrigin, "host" | "sends">): string {
  return reach.sends
    ? `you let it send to ${reach.host} too`
    : `you let it read from ${reach.host}`;
}

export const declinedLine = "you declined it";

export function answerLine(
  answer: Pick<AnswerOrigin, "verdict" | "reason" | "note">,
  call?: string,
): string {
  const said = answer.verdict === "granted" ? allowedOnceLine : declinedWords(answer);
  return call === undefined ? said : `${call} · ${said}`;
}

function declinedWords({ reason, note }: Pick<AnswerOrigin, "reason" | "note">): string {
  const why = `${declinedLine}${reason === undefined ? "" : declinedBecause[reason]}`;
  const said = note?.trim() ?? "";
  return said === "" ? why : `${why}: ${said}`;
}

const declinedBecause: Readonly<Record<DenyReason, string>> = {
  unsafe: " as unsafe",
  "not-now": " for now",
  other: "",
};
