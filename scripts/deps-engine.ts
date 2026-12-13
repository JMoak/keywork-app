import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { enginePinPath, updateEnginePin, verifyEngineTag } from "./engine-update.ts";
import { repoRoot } from "./lib/repo-files.ts";

export async function adoptEngineTag(
  tag: string,
  path: string,
  verify: (tag: string) => ReturnType<typeof verifyEngineTag> = verifyEngineTag,
): Promise<boolean> {
  const original = await readFile(path, "utf8");
  const release = await verify(tag);
  const next = updateEnginePin(original, release.version);
  if ((await readFile(path, "utf8")) !== original)
    throw new Error("Engine pin source changed during verification");
  if (next === original) return false;
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, next, { flag: "wx" });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
  return true;
}

if (import.meta.main) {
  const [flag, tag, ...extra] = process.argv.slice(2);
  if (flag !== "--tag" || !tag || extra.length)
    throw new Error("usage: bun run deps:engine --tag vX.Y.Z");
  const changed = await adoptEngineTag(tag, join(repoRoot, enginePinPath));

  console.log(
    `Engine ${tag} verified. ${enginePinPath} ${changed ? "updated" : "already matches"}.`,
  );
}
