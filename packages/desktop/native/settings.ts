// Changing what a job works with. The engine takes another effort or mode at any time, and another
// model only between turns, so a model he chooses meanwhile waits for the end of the turn.
import { effortLevels, isControlRefusal } from "@keywork-app/protocol";
import type { LiveJob } from "./listed.ts";
import type { Picker } from "./picks.ts";
import type { TalkClient } from "./talk.ts";

export const busyAtHome = "This conversation is busy. Send again when it finishes. Draft kept.";

export function jobSettings(
  jobOf: (id: string) => LiveJob | undefined,
  clientOf: (job: LiveJob) => Promise<TalkClient | undefined>,
  modelName: (reference: string) => string,
) {
  const changes = new Map<string, { model: string; applying: boolean }>();

  function waitingFor(id: string) {
    return changes.get(id)?.model;
  }

  function beforeSend(id: string) {
    if (waitingFor(id) !== undefined)
      return "Wait for the model to change, then send again. Draft kept.";
    return undefined;
  }

  async function change(
    job: LiveJob,
    picker: Picker,
    id: string,
    whenBusy: "wait" | "refuse" = "wait",
  ): Promise<string | undefined> {
    const choice = picker === "agent" ? { model: id, applying: true } : undefined;
    if (choice) {
      if (changes.get(job.id)?.applying) return "A model change is already in progress.";
      changes.set(job.id, choice);
    }
    try {
      const request = () =>
        clientOf(job)
          .then((client) => ask(client, job.id, picker, id))
          .catch(() => undefined);
      let reading = await request();
      if (
        choice &&
        whenBusy === "wait" &&
        isControlRefusal(reading) &&
        reading.refused === "busy" &&
        job.working &&
        jobOf(job.id)?.working === false
      )
        reading = await request();
      if (!reading || reading === "missing")
        return "Stead could not change that. It stays as it was.";
      if (!isControlRefusal(reading)) return undefined;
      if (!choice || reading.refused !== "busy") return reading.detail;
      if (whenBusy === "refuse") return busyAtHome;
      choice.applying = false;
      return `It goes on with ${modelName(id)} once it is done with this.`;
    } finally {
      if (choice?.applying) changes.delete(job.id);
    }
  }

  return {
    change,
    beforeSend,
    /** The model a job goes on with after its turn. */
    waitingFor,
    /** Gives each model that waited to its job, once that is no longer at work. */
    async giveWaiting(given: (id: string, refused?: string) => void) {
      for (const [id, choice] of [...changes]) {
        if (choice.applying || changes.get(id) !== choice) continue;
        const job = jobOf(id);
        if (job?.working) continue;
        if (!job) {
          changes.delete(id);
          continue;
        }
        const refused = await change(job, "agent", choice.model);
        given(id, changes.has(id) ? undefined : refused);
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
