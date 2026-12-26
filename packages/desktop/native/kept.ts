// What he last chose under the message box, kept in the window's own small file, so that he never
// picks the same thing twice: the project and the creature, and for each project the program with
// its model, effort and mode.
import { z } from "zod";
import type { FileSeams } from "../src/main/recents.ts";

const taken = z.object({
  model: z.string(),
  effort: z.string().optional(),
  mode: z.string().optional(),
});
const projectPicks = z.object({ program: z.string(), programs: z.record(z.string(), taken) });
const picks = z.object({
  /** The project a new job goes to; null is none, and absent is that he never chose. */
  project: z.string().nullable().optional(),
  creature: z.string().optional(),
  projects: z.record(z.string(), projectPicks),
  /** The editor he last opened something in from the window: a file press uses it. */
  editor: z.string().max(40).optional(),
});

export type Taken = z.infer<typeof taken>;
export type Picks = z.infer<typeof picks>;

export interface KeptPicks {
  readonly now: Picks;
  /** The folder he opened the window with, until he chooses another place. It is never written. */
  named?: string | undefined;
  keep(next: Picks): void;
}

/** Where picks for a job without a project are kept. */
export const noProject = "";

export const noPicks: Picks = { projects: {} };

/** Picks that last as long as the window. */
export function heldPicks(): KeptPicks {
  let now = noPicks;
  return {
    get now() {
      return now;
    },
    keep(next) {
      now = next;
    },
  };
}

export async function keptPicks(file: string, files: FileSeams): Promise<KeptPicks> {
  let now = picksIn(await files.readText(file));
  let writing = Promise.resolve();
  return {
    get now() {
      return now;
    },
    keep(next) {
      now = next;
      const text = `${JSON.stringify(next, null, 2)}\n`;
      writing = writing
        .then(() => files.writeText(`${file}.tmp`, text))
        .then(() => files.rename(`${file}.tmp`, file))
        // Without its file the window still works; he picks again next time.
        .catch(() => {});
    },
  };
}

/**
 * What a new job in a project starts with: what he last took there, else the model and effort he
 * last took anywhere. A mode never comes along from another project.
 */
export function pickFor(kept: Picks, project: string, program?: string): Taken | undefined {
  const here = kept.projects[project];
  const known = here?.programs[program ?? here.program];
  if (known) return known;
  for (const { program: last, programs } of Object.values(kept.projects).reverse()) {
    const elsewhere = programs[program ?? last];
    if (elsewhere) return { model: elsewhere.model, effort: elsewhere.effort };
  }
  return undefined;
}

export function withPick(kept: Picks, project: string, program: string, pick: Taken): Picks {
  const { [project]: here, ...others } = kept.projects;
  const programs = { ...here?.programs, [program]: pick };
  // The one chosen last stands last, which is where `pickFor` looks first.
  return { ...kept, projects: { ...others, [project]: { program, programs } } };
}

/** What he picked for a folder before it was a project goes along with it. */
export function withProject(kept: Picks, folder: string, project: string): Picks {
  const { [folder]: before, ...projects } = kept.projects;
  return before ? { ...kept, projects: { ...projects, [project]: before } } : kept;
}

function picksIn(text: string | undefined): Picks {
  try {
    return picks.parse(JSON.parse(text ?? ""));
  } catch {
    return noPicks;
  }
}
