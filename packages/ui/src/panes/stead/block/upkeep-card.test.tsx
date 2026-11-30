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

  it("asks whether a creature may reach a host with its sentence alone, the host and sbx's words on asking, by key or pointer", async () => {
    const reach: PromiseQuestion = {
      id: "reach-quoll-5ea1ed-read-raw.githubusercontent.com",
      creature: "quoll",
      promise: "gates-valid",
      sentence:
        "Quoll tried to reach raw.githubusercontent.com, which its workshop does not reach. Let it read from raw.githubusercontent.com from now on?",
      address: "raw.githubusercontent.com",
      lastFailure: "Denied by local rule",
      since: "2026-11-29T22:10:00.000Z",
      choices: [
        { id: "allow", label: "Let it read from there" },
        { id: "refuse", label: "Keep it refused" },
      ],
      about: {
        chores: [],
        conversation: false,
        model: null,
        workshop: "quoll-5ea1ed",
        host: "raw.githubusercontent.com",
        sends: false,
      },
    };
    const sent: PromiseAnswer[] = [];
    let written = (): void => undefined;
    const { container } = render(() => (
      <UpkeepCard
        question={reach}
        keysWithin={() => document.body}
        listening={() => true}
        refused={undefined}
        answer={async (chosen) => {
          sent.push(chosen);
          if (chosen.choice === "allow") await new Promise<void>((resolve) => (written = resolve));
          return { ok: true, done: "Quoll may read from raw.githubusercontent.com from now on." };
        }}
        onRefused={() => undefined}
        onDone={() => undefined}
      />
    ));
    expect(container.querySelector(".kw-stead-upkeep-sentence")?.textContent).toBe(reach.sentence);
    expect(answers(container)).toEqual(["1 Let it read from there", "2 Keep it refused", "? more"]);
    fireEvent.keyDown(document.body, { key: "?" });
    expect(
      [...container.querySelectorAll(".kw-stead-upkeep-detail")].map((line) => line.textContent),
    ).toEqual(["raw.githubusercontent.com", "Denied by local rule"]);
    fireEvent.keyDown(document.body, { key: "2" });
    await settle();
    fireEvent.click(answerNamed(container, "Let it read from there"));
    expect(container.querySelector(".kw-stead-upkeep-sending")?.textContent).toBe(
      "letting it read from raw.githubusercontent.com",
    );
    written();
    await settle();
    expect(container.querySelector(".kw-stead-upkeep-sending")).toBeNull();
    expect(sent).toEqual([{ choice: "refuse" }, { choice: "allow" }]);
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
