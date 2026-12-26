// The offline sample's projects as the engine would list them, one folder at a time: made-up files
// in a few folders, a folder the project ignores, names that begin with a dot, and the two folders
// that are never listed (the project's history and the engine's own). Nothing here is on any disk.
import type { TreeEntry, TreeReading } from "@keywork-app/protocol";

type Folder = readonly (string | readonly [name: string, mark: "ignored" | "hidden"])[];

/** Each folder's entries; a name that ends in a slash is a folder. */
const garden: Readonly<Record<string, Folder>> = {
  "": [
    [".git/", "hidden"],
    [".github/", "hidden"],
    [".keywork/", "hidden"],
    [".editorconfig", "hidden"],
    [".gitignore", "hidden"],
    "docs/",
    ["node_modules/", "ignored"],
    "src/",
    "test/",
    "README.md",
    "package.json",
    "tsconfig.json",
  ],
  ".git": ["hooks/", "HEAD", "config"],
  ".git/hooks": ["pre-commit.sample", "update.sample"],
  ".github": ["workflows/"],
  ".keywork": ["sessions/", "workspace.json"],
  ".keywork/sessions": ["sample-times.json"],
  ".github/workflows": ["check.yml"],
  docs: ["invitation.md", "opening-times.md"],
  node_modules: ["date-fns/"],
  src: [
    "booking/",
    "parts/",
    "event.ts",
    "index.ts",
    "invitation.tsx",
    "layout.tsx",
    "menu.tsx",
    "times.ts",
  ],
  "src/booking": ["form.tsx", "slots.ts"],
  "src/parts": ["address.tsx", "card.tsx", "times-line.tsx"],
  test: ["invitation.test.ts", "times.test.ts"],
};

/** A project the sample says little of: enough to name something. */
const small: Readonly<Record<string, Folder>> = {
  "": [[".gitignore", "hidden"], "src/", "README.md", "package.json"],
  src: ["index.ts"],
};

/** The sample's listing of a project, as the engine's own answers: a folder's entries, or that there is none. */
export function sampleTree(project: string): (folder: string) => Promise<TreeReading> {
  const folders = project === "garden-site" ? garden : small;
  return async (folder) => {
    const listed = folders[folder];
    if (!listed) return "missing";
    const entries: TreeEntry[] = listed.map((one) => {
      const [name, mark] = typeof one === "string" ? [one, undefined] : one;
      return {
        name: name.replace(/\/$/, ""),
        kind: name.endsWith("/") ? "dir" : "file",
        ignored: mark === "ignored",
        hidden: mark === "hidden",
      };
    });
    return { path: folder, entries };
  };
}
