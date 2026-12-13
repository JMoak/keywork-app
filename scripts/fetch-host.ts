import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { bundledMover, bundledPaneHost } from "../packages/desktop/src/shared/sidecar.ts";
import {
  fetchVignetteAsset,
  moverAssetName,
  shipsTheMover,
  vignetteAsset,
  vignettePrograms,
} from "./fetch-mover.ts";
import { digestOf } from "./fetch-sidecar.ts";
import { repoRoot } from "./lib/repo-files.ts";

import currentPin from "./vignette.json" with { type: "json" };

export const hostAssetName = "kw-pane-host-windows-x64.exe";

export async function checkPanePair(
  folder: string,
  platform: NodeJS.Platform,
  arch: string,
  pin: { version: string; sha256: Readonly<Record<string, string>> } = currentPin,
): Promise<void> {
  const host = bundledPaneHost(folder);
  const hostVersion = vignettePrograms(pin.version).host;
  if (!hostVersion || !shipsTheMover(platform, arch)) {
    if (existsSync(host)) throw new Error(`unexpected pane host for this build: ${host}`);
    return;
  }
  for (const [name, path] of [
    [moverAssetName, bundledMover(folder)],
    [hostAssetName, host],
  ] as const) {
    const pinnedDigest = pin.sha256[name];
    if (!pinnedDigest || digestOf(await readFile(path)) !== pinnedDigest) {
      throw new Error(`expected the pinned Vignette ${hostVersion} build of ${name}`);
    }
  }
}

if (import.meta.main) {
  const folder = join(repoRoot, "packages", "desktop");
  const version = vignettePrograms().host;
  const check = process.argv[2] === "--check";
  if (!check && version && shipsTheMover(process.platform, process.arch)) {
    const { digest, destination } = await fetchVignetteAsset(
      vignetteAsset(hostAssetName, version),
      bundledPaneHost(folder),
    );
    console.log(`${hostAssetName} sha256 ${digest} → ${destination}`);
  }
  await checkPanePair(folder, process.platform, process.arch);
}
