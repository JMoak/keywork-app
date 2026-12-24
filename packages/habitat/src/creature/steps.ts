import type { PoseName } from "../pose/skin.ts";

export interface Step {
  readonly doing: string;
  readonly done: string;
  readonly clip: PoseName;
  /** Its words say it all: what the call carries is the program's own, such as a search for a tool. */
  readonly alone?: true;
}

const steps: Readonly<Record<string, Step>> = {
  read: { doing: "reading", done: "read", clip: "read" },
  glob: { doing: "looking for", done: "looked for", clip: "read" },
  grep: { doing: "searching for", done: "searched for", clip: "read" },
  ls: { doing: "looking in", done: "looked in", clip: "read" },
  find: { doing: "looking for", done: "looked for", clip: "read" },
  search: { doing: "searching for", done: "searched for", clip: "read" },
  web_search: { doing: "searching the web for", done: "searched the web for", clip: "read" },
  web_fetch: { doing: "opening", done: "opened", clip: "read" },
  tool_search: {
    doing: "looking for a tool",
    done: "looked for a tool",
    clip: "read",
    alone: true,
  },
  skill: { doing: "following the skill", done: "followed the skill", clip: "read" },
  edit: { doing: "editing", done: "edited", clip: "carve" },
  write: { doing: "writing", done: "wrote", clip: "carve" },
  patch: { doing: "editing", done: "edited", clip: "carve" },
  "multi-edit": { doing: "editing", done: "edited", clip: "carve" },
  // Codex asks this way for a change it has not described: its subject is the folder.
  file_change: { doing: "changing files in", done: "changed files in", clip: "carve" },
  todo_write: { doing: "writing its list", done: "wrote its list", clip: "carve", alone: true },
  plan: { doing: "making a plan", done: "made a plan", clip: "carve", alone: true },
  bash: { doing: "running", done: "ran", clip: "hammer" },
  delegate: { doing: "handing on", done: "handed on", clip: "work" },
};

export function stepOf(tool: string): Step {
  return steps[tool] ?? { ...namedStep(tool), clip: "work" };
}

/** "reading invitation.md" while it is at it, "read invitation.md" once it is over. */
export function stepWords(tool: string, subject: string, over = false): string {
  const step = stepOf(tool);
  const verb = over ? step.done : step.doing;
  const what = step.alone ? "" : subject.replace(/\s+/g, " ").trim();
  return what ? `${verb} ${what}` : verb;
}

/** A tool's own name, read as words: `linear__create_issue` is "create issue from linear". */
export function toolName(tool: string): string {
  const [server = "", ...called] = tool.split("__");
  const spaced = (name: string) => name.replaceAll(/[_-]+/g, " ").trim();
  return called.length ? `${spaced(called.join(" "))} from ${spaced(server)}` : spaced(tool);
}

function namedStep(tool: string): Pick<Step, "doing" | "done"> {
  return { doing: `using ${toolName(tool)}`, done: `used ${toolName(tool)}` };
}
