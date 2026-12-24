// Where the next job goes and what it works with, from what he last chose and what there is now.
import type { ModelsReport } from "@keywork-app/protocol";
import { candidateOf } from "../../ui/src/shell/models.ts";
import { folderName } from "../src/main/product.ts";
import { effortsOf, isOffered, startingModel } from "./agents.ts";
import { type KeptPicks, noProject, pickFor, type Taken, withPick, withProject } from "./kept.ts";
import type { LiveJob } from "./listed.ts";
import type { Picker } from "./picks.ts";
import { isSameFolder, type Place } from "./projects.ts";

/** What a job works with, or the next one would; each is absent until it is known. */
export type WorksWith = { readonly [Part in keyof Taken]?: string | undefined };

export interface Known {
  models(): ModelsReport | undefined;
  /** Every project the home lists, by its last word. */
  projects(): readonly Place[];
  /** The conversation the chosen creature has at home. */
  own(): LiveJob | undefined;
}

/** `last` is the folder he had open last in Stead, for the first time he opens this window. */
export function nextJob(kept: KeptPicks, last: string | undefined, known: Known) {
  /** Folders he chose that the home does not list yet. */
  let added: readonly Place[] = [];

  function places(): readonly Place[] {
    const listed = known.projects();
    return [
      ...listed,
      ...added.filter(({ project }) => !listed.some((one) => one.project === project)),
    ];
  }

  /** One without a `project` is a folder that is not one yet. */
  function place(): (Omit<Place, "project"> & Partial<Place>) | undefined {
    const { project } = kept.now;
    const at = (folder: string) => places().find(({ root }) => isSameFolder(root, folder));
    const { named } = kept;
    if (named) return at(named) ?? { root: named, name: folderName(named) };
    if (project === undefined && last) return at(last);
    return places().find((one) => one.project === project);
  }

  function placeKey() {
    const at = place();
    return at ? (at.project ?? at.root) : noProject;
  }

  /** Nothing until the engine says what there is. */
  function worksWith(): WorksWith {
    const here = placeKey();
    const own = place() ? undefined : known.own();
    // At home it goes on as it was, unless he chose something for home itself.
    if (own?.model && !kept.now.projects[here])
      return { model: own.model, effort: own.effort, mode: own.mode };
    const before = pickFor(kept.now, here);
    if (before && isOffered(known.models(), before.model)) return before;
    const model = startingModel(known.models());
    return model ? { model } : {};
  }

  /** What stands once he took one more thing: another program brings what he last used it with. */
  function pickAfter(picker: Picker, id: string): [program: string, pick: Taken] {
    const now = worksWith();
    const model = picker === "agent" ? id : (now.model ?? "");
    const provider = candidateOf(model)?.provider ?? model;
    if (picker === "effort") return [provider, { ...now, model, effort: id }];
    if (picker === "asks") return [provider, { ...now, model, mode: id }];
    const before = pickFor(kept.now, placeKey(), provider);
    const { levels } = effortsOf(known.models(), model);
    const effort = levels.some((level) => level === before?.effort) ? before?.effort : undefined;
    return [provider, { model, effort, mode: before?.mode }];
  }

  function goTo(project: string | null) {
    kept.named = undefined;
    kept.keep({ ...kept.now, project });
  }

  return {
    places,
    place,
    worksWith,
    goTo,
    take(picker: Picker, id: string) {
      kept.keep(withPick(kept.now, placeKey(), ...pickAfter(picker, id)));
    },
    /** The folder he chose is this project from now on. */
    became(folder: string, at: Place) {
      added = [...added.filter(({ project }) => project !== at.project), at];
      kept.keep(withProject(kept.now, folder, at.project));
      goTo(at.project);
    },
  };
}
