export interface AnswerChoice {
  label: string;
  detail?: string;
}

/** Something only the keeper can say. He picks a choice, several when `many`, or writes when `free`. */
export interface Question {
  id: string;
  text: string;
  header?: string;
  choices: readonly AnswerChoice[];
  many?: boolean;
  free?: boolean;
}

/** By question id: the labels he picked, or his own words. */
export type QuestionAnswers = Readonly<Record<string, readonly string[]>>;

export interface QuestionRefusal {
  refused: "answers";
  detail: string;
  /** The question the refusal is about, when it is about one. */
  question?: string;
}
