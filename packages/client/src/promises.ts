import type {
  AnsweredQuestion,
  BusEnvelope,
  CreaturePromises,
  PromiseAnswer,
  ServedRefusal,
} from "@keywork-app/protocol";
import { type RanchRequest, servedRefusalOf } from "./ranch.ts";

export interface PromisesClient {
  creaturePromises(slug: string): Promise<CreaturePromises | ServedRefusal>;
  answerCreatureQuestion(
    slug: string,
    questionId: string,
    answer: PromiseAnswer,
  ): Promise<AnsweredQuestion | ServedRefusal>;
}

export const promiseOperations = {
  creaturePromises: "readCreaturePromises",
  answerCreatureQuestion: "answerCreatureQuestion",
} as const satisfies Record<keyof PromisesClient, string>;

export function promiseRoutes(request: RanchRequest): PromisesClient {
  const creature = (slug: string, tail: string): string =>
    `/creatures/${encodeURIComponent(slug)}${tail}`;
  const answered = async <Answer>(response: Response): Promise<Answer | ServedRefusal> =>
    (await servedRefusalOf(response)) ?? ((await response.json()) as Answer);
  return {
    creaturePromises: async (slug) => answered(await request("GET", creature(slug, "/promises"))),
    answerCreatureQuestion: async (slug, questionId, answer) =>
      answered(
        await request(
          "POST",
          creature(slug, `/questions/${encodeURIComponent(questionId)}`),
          answer,
        ),
      ),
  };
}

export function promisesChangeOf(envelope: BusEnvelope): CreaturePromises | undefined {
  return envelope.type === "creature.promises" ? envelope.payload : undefined;
}
