// A creature's questions, one card at a time: the window shows the one it is sent and sends back
// what he took; the reader keeps the place and the answers.
import { clean } from "./source.ts";

export interface Question {
  readonly header: string;
  readonly text: string;
  readonly several: boolean;
  /** Whether he may answer in his own words. */
  readonly own: boolean;
  readonly choices: readonly { readonly name: string; readonly note?: string }[];
}

export interface Answered {
  readonly question: Question;
  /** The choices he took by name, and his own words after them. */
  readonly taken: readonly string[];
  readonly words: string;
}

export function questionFrame(
  turn: number,
  serial: number,
  question?: Question,
  place: readonly [at: number, of: number] = [1, 1],
) {
  if (!question) return ["question", turn, serial].join("\t");
  const [at, of] = place;
  return [
    "question",
    turn,
    serial,
    of > 1 ? `Question ${at} of ${of}` : "",
    clean(question.header, 120),
    clean(question.text, 600),
    question.several ? 1 : 0,
    question.own ? 1 : 0,
    question.choices.length,
    ...question.choices.flatMap(({ name, note }) => [clean(name, 200), clean(note ?? "", 300)]),
  ].join("\t");
}

/** Walks through a creature's questions and says when the last one is answered. */
export function askQuestions(
  questions: readonly Question[],
  turn: number,
  emit: (line: string) => void,
  done: (answers: readonly Answered[]) => void,
  next = counter(),
) {
  const answers: Answered[] = [];
  let serial = 0;
  let closed = false;
  const show = () => {
    const question = questions[answers.length];
    serial = next();
    emit(questionFrame(turn, serial, question, [answers.length + 1, questions.length]));
  };
  show();
  return {
    reply(asked: number, picks: readonly number[], own: string | undefined) {
      const question = questions[answers.length];
      if (closed || !question || asked !== serial) return;
      const taken = [...new Set(picks)].flatMap((pick) => question.choices[pick]?.name ?? []);
      if (taken.length !== picks.length || (taken.length > 1 && !question.several)) return;
      const said = question.own ? (own?.trim() ?? "") : "";
      const given = [...taken, said].filter(Boolean);
      if (!given.length) return;
      answers.push({ question, taken: given, words: given.join(", ") });
      show();
      if (answers.length === questions.length) {
        closed = true;
        done(answers);
      }
    },
    close() {
      closed = true;
    },
  };
}

function counter() {
  let count = 0;
  return () => ++count;
}
