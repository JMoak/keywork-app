// Changing what a job works with. The engine takes another effort or mode at any time, and another
// model only between turns, so a model he chooses meanwhile waits for the end of the turn.
import { effortLevels, isControlRefusal } from "@keywork-app/protocol";
import type { LiveJob } from "./listed.ts";
import type { Picker } from "./picks.ts";
import type { TalkClient } from "./talk.ts";

export function jobSettings(
  clientOf: (job: LiveJob) => Promise<TalkClient | undefined>,
  modelName: (reference: string) => string,
) {
  const waiting = new Map<string, string>();

  /** The engine's own sentence says why when it cannot. */
  async function change(job: LiveJob, picker: Picker, id: string): Promise<string | undefined> {
    const reading = await clientOf(job)
      .then((client) => ask(client, job.id, picker, id))
      .catch(() => undefined);
    if (!reading || reading === "missing")
      return "Stead could not change that. It stays as it was.";
    if (!isControlRefusal(reading)) {
      if (picker === "agent") waiting.delete(job.id);
      return undefined;
    }
    if (picker !== "agent" || reading.refused !== "busy") return reading.detail;
    waiting.set(job.id, id);
    return `It goes on with ${modelName(id)} once it is done with this.`;
  }

  return {
    change,
    /** The model a job goes on with after its turn. */
    waitingFor: (job: string) => waiting.get(job),
    /** Gives each model that waited to its job, once that is no longer at work. */
    async giveWaiting(jobOf: (id: string) => LiveJob | undefined, given: (id: string) => void) {
      for (const [id, model] of [...waiting]) {
        const job = jobOf(id);
        if (job?.working) continue;
        waiting.delete(id);
        if (job) await change(job, "agent", model);
        given(id);
      }
    },
  };
}

async function ask(client: TalkClient | undefined, job: string, picker: Picker, id: string) {
  if (picker === "agent") return client?.setModel?.(job, id);
  if (picker === "asks") return client?.setMode?.(job, id);
  const level = effortLevels.find((one) => one === id);
  return level && client?.setEffort?.(job, level);
}
