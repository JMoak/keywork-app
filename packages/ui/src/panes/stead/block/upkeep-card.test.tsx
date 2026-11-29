import type { PromiseAnswer, PromiseQuestion } from "@keywork-app/protocol";
import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { settle } from "../../overview/testing.tsx";
import type { UpkeepAnswered } from "../upkeep-questions.ts";
import { UpkeepCard } from "./upkeep-card.tsx";

afterEach(cleanup);

const stillSilent = "Still no answer.";

const question: PromiseQuestion = {
  id: "model-0123456789ab",
  creature: "pip",
  promise: "models-reachable",
  sentence: `"Morning look" did not run: Pip's model is not answering.`,
  address: "http://127.0.0.1:11434",
  lastFailure: null,
  since: "2026-11-26T09:07:30.000Z",
  choices: [
    { id: "retry", label: "Try again" },
    {
      id: "model",
      label: "Choose another model",
      models: [{ provider: "spare", model: "puppet:7b" }],
    },
    { id: "off", label: "Turn the chore off" },
  ],
  about: {
    chores: ["morning-look"],
    conversation: false,
    model: { provider: "mill", model: "puppet:7b" },
  },
};

describe("a question a failed repair asks at the porch", () => {
  it("sends the choice pressed, and keeps the question with the engine's words in place when it is refused", async () => {
    const sent: PromiseAnswer[] = [];
    const done: string[] = [];
    const answer = async (chosen: PromiseAnswer): Promise<UpkeepAnswered> => {
      sent.push(chosen);
      return chosen.choice === "retry"
        ? { ok: false, reason: stillSilent }
        : { ok: true, done: "Pip's chores run on spare/puppet:7b now." };
    };
    const [refused, setRefused] = createSignal<string>();
    const { container } = render(() => (
      <UpkeepCard
        question={question}
        keysWithin={() => document.body}
        listening={() => true}
        refused={refused()}
        answer={answer}
        onRefused={(_, reason) => setRefused(reason)}
        onDone={(_, said) => void done.push(said)}
      />
    ));
    expect(container.querySelector(".kw-stead-upkeep-sentence")?.textContent).toBe(
      question.sentence,
    );
    expect(answers(container)).toEqual([
      "1 Try again",
      "2 Choose another model",
      "3 Turn the chore off",
      "? more",
    ]);
    expect(container.querySelector(".kw-stead-upkeep-detail")).toBeNull();
    fireEvent.keyDown(document.body, { key: "?" });
    expect(container.querySelector(".kw-stead-upkeep-detail")?.textContent).toBe(
      "mill/puppet:7b · http://127.0.0.1:11434",
    );

    fireEvent.keyDown(document.body, { key: "1" });
    await settle();
    expect(sent).toEqual([{ choice: "retry" }]);
    expect(container.querySelector(".kw-stead-upkeep-refused")?.textContent).toBe(stillSilent);
    expect(answers(container)).toHaveLength(4);

    fireEvent.click(answerNamed(container, "Choose another model"));
    expect(answers(container)).toEqual(["1 spare/puppet:7b", "esc back"]);
    fireEvent.click(answerNamed(container, "spare/puppet:7b"));
    await settle();
    expect(sent[1]).toEqual({ choice: "model", model: { provider: "spare", model: "puppet:7b" } });
    expect(done).toEqual(["Pip's chores run on spare/puppet:7b now."]);
    expect(container.querySelector(".kw-stead-upkeep-refused")).toBeNull();
  });
});

function answers(container: HTMLElement): string[] {
  return [...container.querySelectorAll(".kw-stead-answer")].map((answer) =>
    (answer.textContent ?? "").replace(/\s+/g, " ").trim(),
  );
}

function answerNamed(container: HTMLElement, label: string): HTMLElement {
  const found = [...container.querySelectorAll<HTMLElement>(".kw-stead-answer")].find((answer) =>
    (answer.textContent ?? "").includes(label),
  );
  if (found === undefined) throw new Error(`no answer named ${label}`);
  return found;
}
