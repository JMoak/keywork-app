import { join } from "node:path";
import { parseArgs } from "node:util";
import { inputHelperBinaryName, sidecarDirectory } from "../packages/desktop/src/shared/sidecar.ts";
import {
  type FetchedAsset,
  fetchVignetteAsset,
  type VignetteAsset,
  vignetteAsset,
  vignetteRelease,
} from "./fetch-mover.ts";
import { downloadBytes } from "./fetch-sidecar.ts";
import { repoRoot } from "./lib/repo-files.ts";

// The input helper is Vignette's `kw-input-helper`: the program the app starts while a remote
// keeper controls this machine. It comes from the same release as the pane mover, on one pin.
export interface HelperTarget {
  platform: NodeJS.Platform;
  arch: string;
}

export const usage = `fetch-helper: download the pinned input helper and verify its SHA-256

  bun scripts/fetch-helper.ts                     into packages/desktop/sidecar/
  bun scripts/fetch-helper.ts --version <x.y.z>   defaults to the pinned version (${vignetteRelease.version})

Nothing is written until the download matches the release's published .sha256. Where Vignette
publishes no helper there is nothing to fetch: that system shares its screen for viewing only.`;

export function helperAssetName(target: HelperTarget): string | undefined {
  return publishedHelpers[`${target.platform}-${target.arch}`];
}

export function helperAsset(
  target: HelperTarget,
  version: string = vignetteRelease.version,
): VignetteAsset | undefined {
  const name = helperAssetName(target);
  return name === undefined ? undefined : vignetteAsset(name, version);
}

export function helperDestination(packageDir: string, platform: NodeJS.Platform): string {
  return join(packageDir, sidecarDirectory, inputHelperBinaryName(platform));
}

export async function fetchHelper(
  destination: string,
  target: HelperTarget,
  version: string = vignetteRelease.version,
  download: (url: string) => Promise<Uint8Array> = downloadBytes,
): Promise<FetchedAsset | undefined> {
  const asset = helperAsset(target, version);
  return asset === undefined ? undefined : fetchVignetteAsset(asset, destination, download);
}

export const publishedHelpers: Readonly<Record<string, string>> = {
  "win32-x64": "kw-input-helper-windows-x64.exe",
  "linux-x64": "kw-input-helper-linux-x64",
  "linux-arm64": "kw-input-helper-linux-arm64",
  "darwin-arm64": "kw-input-helper-darwin-arm64",
};

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      help: { type: "boolean", default: false },
      version: { type: "string", default: vignetteRelease.version },
    },
  });
  if (values.help) {
    console.log(usage);
    process.exit(0);
  }
  const target = { platform: process.platform, arch: process.arch };
  const destination = helperDestination(join(repoRoot, "packages", "desktop"), target.platform);
  const fetched = await fetchHelper(destination, target, values.version);
  console.log(
    fetched === undefined
      ? `fetch-helper: nothing to fetch for ${target.platform}-${target.arch}; this system shares its screen for viewing only`
      : `${helperAssetName(target)} sha256 ${fetched.digest} → ${fetched.destination}`,
  );
}
