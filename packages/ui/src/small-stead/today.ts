import type { SteadPlace } from "@keywork-app/protocol";
import type { ShellSeams } from "../panes/registry.ts";
import { openingAt } from "../panes/stead/block/press.ts";
import { createProjectOpener } from "../panes/stead/block/project-press.ts";
import type { PanelTown } from "./town.ts";

export interface TodaySeams {
  readonly shell: ShellSeams;
  readonly town: PanelTown;
  say(line: string): void;
}

// A press on a place done the way the town in the stead does it today, for a press in the small
// stead that found nothing of the feed's to open: a building of a project is opened as the stead
// opens it, and every other place sets out what it opens there.
export function pressedTheWayItIsToday(seams: TodaySeams): (place: SteadPlace) => void {
  const { shell, town } = seams;
  const say = (line: string | undefined): void => {
    if (line !== undefined) seams.say(line);
  };
  const opensProject = createProjectOpener(shell, say, town.sites);
  const openHere = (place: SteadPlace): void => {
    const opening = openingAt({ place, face: undefined }, town.world(), shell.workspace);
    if (opening.kind === "notice") say(opening.line);
    if (opening.kind !== "pane") return;
    const spec = opening.spec;
    if (shell.setOut !== undefined) shell.setOut(spec, place);
    else if (spec.kind === "conversation" && spec.sessionId !== undefined)
      shell.sessions.openSession(spec.sessionId);
    else shell.openPane(spec);
  };
  return (place) => {
    const pressed = { place, face: undefined };
    if (!opensProject(pressed, () => openHere(place))) openHere(place);
  };
}
