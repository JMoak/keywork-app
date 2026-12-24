import { expect, test } from "bun:test";
import type { OutsideAgentReport } from "@keywork-app/protocol";
import { firstKit, identityCount } from "../../habitat/src/block/index.ts";
import { hatchCard, hatchlings, noProgramCard } from "./first.ts";

test("four creatures offer themselves in four coats, with a name ready", () => {
  const card = hatchCard(["Wren", "Tam"]);
  expect(card.figures).toHaveLength(4);
  expect(card.field?.value).toBe("Wren");
  const coats = new Set(hatchlings.map(({ seed }) => seed % identityCount(firstKit)));
  expect(coats.size).toBe(4);
  expect(hatchCard(["Tam"], "Wren is taken.").lines).toEqual(["Wren is taken."]);
});

test("each program says for itself why it is not ready", () => {
  const agents: OutsideAgentReport[] = [
    { id: "codex", label: "Codex", program: "codex", standing: "missing", models: [] },
    {
      id: "claude",
      label: "Claude",
      program: "claude",
      standing: "signed-out",
      detail: "Sign in with the program itself: run `claude auth login` in a terminal",
      models: [],
    },
  ];
  expect(noProgramCard(agents).lines).toEqual([
    "Codex · Not installed on this computer",
    "Claude · Sign in with the program itself: run `claude auth login` in a terminal",
  ]);
});
