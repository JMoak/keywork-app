// What the window works on: the jobs, the creatures and the pickers, from the live engine or from
// the offline sample. The reader's session asks a desk and never knows which it has.
import type { FeedItem } from "@keywork-app/protocol";
import type { FilesSource } from "./at.ts";
import type { Gates } from "./gates.ts";
import type { Job } from "./jobs.ts";
import type { MarketMemory } from "./market.ts";
import type { Outside } from "./out.ts";
import type { Choice, Pick, Picker, Plan } from "./picks.ts";
import type { Snapshot } from "./source.ts";
import type { Emit, Hearing, Talk, TalkFacts } from "./talk.ts";
import type { Contact } from "./town.ts";

export interface Desk {
  /** What the town draws from. Its items are the feed as it stands now. */
  snapshot(): Snapshot;
  people(refresh?: boolean): Promise<readonly Contact[]>;
  jobs(): readonly Job[];
  open(
    job: Job,
    turn: number,
    emit: Emit,
    hearing: Hearing,
    facts: (facts: TalkFacts) => void,
  ): Talk;
  /** What the head of the conversation says of the job beyond its row. */
  words(job: Job, facts: TalkFacts | undefined): JobWords;
  /** The pickers it can fill, in their order. With no job they are home's. */
  picks(job: Job | undefined, facts: TalkFacts | undefined): readonly Pick[];
  choices(
    job: Job | undefined,
    picker: Picker,
    facts: TalkFacts | undefined,
  ): Promise<readonly Choice[]>;
  /** Takes a choice; says in words why it could not. */
  take(job: Job | undefined, picker: Picker, id: string): Promise<string | undefined>;
  /**
   * Gives the words from home to the chosen creature: the job they became, or why not. `pictures`
   * are the files that ride with them, as the window named them, and with any the words may be
   * empty.
   */
  start(text: string, pictures?: readonly (string | undefined)[]): Promise<Job | string>;
  /**
   * What of a job may leave the window: its own folder, and the editors there are to open it in.
   * A desk without it opens nothing outside the window.
   */
  outside?(job: Job): Outside;
  /**
   * Where the files of the place he writes for are listed from: the open job's own folder, or
   * with no job the project chosen for the next one. None where there is no project: there `@`
   * is a plain character.
   */
  files?(job: Job | undefined): FilesSource | undefined;
  /** Makes a folder he chose the project of the next job; says in words why it could not. */
  folder?(path: string): Promise<string | undefined>;
  plans(): readonly Plan[];
  /** What the town's market starts from, where nothing but the desk can say. */
  market?(): MarketMemory | undefined;
  /** Asked once the desk is on show: what it still needs from him, one card at a time. */
  begin?(gates: Gates): Promise<void>;
  /**
   * Tells of every change until it is stopped. `roster` says the creatures themselves changed.
   * `hearing` hears what the creatures do in the jobs that are not open.
   */
  watch(changed: (roster?: boolean) => void, lost: () => void, hearing: Hearing): () => void;
}

export interface JobWords {
  readonly branch: string;
  readonly agent: string;
  readonly model: string;
  /**
   * Whether an agent program works the job, and takes words into its work itself. A job the
   * engine works itself would have its step in flight cut, so words sent to it only ever wait.
   */
  readonly program: boolean;
}

/** The choice that asks the window to open its folder chooser. */
export const folderChoice = "folder";

export function itemsDiffer(a: readonly FeedItem[], b: readonly FeedItem[]) {
  return a.length !== b.length || a.some((item, i) => item !== b[i]);
}
