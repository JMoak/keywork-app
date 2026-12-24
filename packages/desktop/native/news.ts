// What he should hear of while he looks at something else: a job that asks him something, and one
// that is over. The reader says it once, in the words that stand on the notice; whether he is
// looking at the window already is for the window to know.
import { type Job, jobKey } from "./jobs.ts";
import { clean } from "./source.ts";

/** A job as the news follows it: how many requests stand in it, where the list says so. */
type Followed = Job & { readonly asks?: number | undefined };

interface Known {
  /** Whether it was seen at work and nothing was said yet of how that came out. */
  readonly begun: boolean;
  readonly waits: boolean;
  readonly asks: number;
}

const needsYou = "needs you";
const overs: Partial<Record<Job["state"], string>> = {
  delivered: "is done",
  replied: "replied",
  stopped: "stopped",
};

/** Compares each list of jobs with those before it. The first only says how things stand. */
export function makeNews() {
  // A list may come short while the engine is found again, so nothing known is forgotten.
  const known = new Map<string, Known>();
  let first = true;
  return (jobs: readonly Followed[]): string[] => {
    const lines = jobs.flatMap((job) => {
      const was = known.get(job.id);
      const waits = job.state === "needs-you";
      const asks = job.asks ?? 0;
      const over = was?.begun ? overs[job.state] : undefined;
      const begun = waits || job.state === "working" || (was?.begun === true && !over);
      known.set(job.id, { begun, waits, asks });
      const told = waits && (!was?.waits || asks > was.asks) ? needsYou : over;
      return told && !first && !job.unspoken ? [newsFrame(job, told)] : [];
    });
    first = false;
    return lines;
  };
}

function newsFrame(job: Job, told: string) {
  return [
    "news",
    jobKey(job.id),
    job.creature,
    told === needsYou ? 1 : 0,
    clean(`${job.short} ${told}`, 60),
    clean(job.title, 160),
    clean(job.project, 60),
  ].join("\t");
}
