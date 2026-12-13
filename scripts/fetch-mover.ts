import { chmod, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { gte } from "semver";
import { moverBinaryName, sidecarDirectory } from "../packages/desktop/src/shared/sidecar.ts";
import { downloadBytes, expectedDigest, verifyDigest } from "./fetch-sidecar.ts";
import { repoRoot } from "./lib/repo-files.ts";
import pin from "./vignette.json" with { type: "json" };

export const vignetteRelease = {
  owner: "JMoak",
  repo: "vignette-mcp",
  version: pin.version,
} as const;
const pinnedDigests: Readonly<Record<string, string>> = pin.sha256;

export function vignettePrograms(version = vignetteRelease.version) {
  return { mover: version, helper: version, ...(gte(version, "0.6.0") && { host: version }) };
}

export const moverAssetName = "kw-panes-mover-windows-x64.exe";

export interface VignetteAsset {
  name: string;
  url: string;
  checksumUrl: string;
  pinnedDigest?: string;
}

export interface FetchedAsset {
  digest: string;
  destination: string;
}

export const usage = `fetch-mover: download the pinned pane mover and verify its SHA-256

  bun scripts/fetch-mover.ts                     into packages/desktop/sidecar/ (Windows only)
  bun scripts/fetch-mover.ts --version <x.y.z>   defaults to the pinned version (${vignetteRelease.version})

Nothing is written until the download matches the release's published .sha256. On any other
system there is nothing to fetch: panes are moved from JavaScript there.`;

export function vignetteAsset(
  name: string,
  version: string = vignetteRelease.version,
): VignetteAsset {
  const { owner, repo } = vignetteRelease;
  const base = `https://github.com/${owner}/${repo}/releases/download/v${version}`;
  const pinnedDigest = version === pin.version ? pinnedDigests[name] : undefined;
  if (version === pin.version && vignettePrograms(version).host && !pinnedDigest) {
    throw new Error(`missing pinned digest for ${name}`);
  }
  return {
    name,
    url: `${base}/${name}`,
    checksumUrl: `${base}/${name}.sha256`,
    ...(pinnedDigest && { pinnedDigest }),
  };
}

export function moverAsset(version: string = vignetteRelease.version): VignetteAsset {
  return vignetteAsset(moverAssetName, version);
}

export function moverDestination(packageDir: string): string {
  return join(packageDir, sidecarDirectory, moverBinaryName);
}

export function shipsTheMover(platform: NodeJS.Platform, arch: string): boolean {
  return platform === "win32" && arch === "x64";
}

export function fetchMover(
  destination: string,
  version: string = vignetteRelease.version,
  download: (url: string) => Promise<Uint8Array> = downloadBytes,
): Promise<FetchedAsset> {
  return fetchVignetteAsset(moverAsset(version), destination, download);
}

export async function fetchVignetteAsset(
  asset: VignetteAsset,
  destination: string,
  download: (url: string) => Promise<Uint8Array> = downloadBytes,
): Promise<FetchedAsset> {
  const { bytes, digest } = await verifiedVignetteAsset(asset, download);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, bytes);
  if (!destination.endsWith(".exe")) await chmod(destination, 0o755);
  return { digest, destination };
}

export async function verifiedVignetteAsset(
  asset: VignetteAsset,
  download: (url: string) => Promise<Uint8Array> = downloadBytes,
): Promise<{ bytes: Uint8Array; digest: string }> {
  const [bytes, checksum] = await Promise.all([
    download(asset.url),
    download(asset.checksumUrl).then((text) => new TextDecoder().decode(text)),
  ]);
  const verified = verifyDigest(bytes, expectedDigest(checksum, asset.name));
  if (!verified.ok) {
    throw new Error(
      `digest mismatch for ${asset.name}: expected ${verified.expected}, got ${verified.actual}`,
    );
  }
  if (asset.pinnedDigest && verified.digest !== asset.pinnedDigest) {
    throw new Error(`published digest differs from the pin for ${asset.name}`);
  }
  return { bytes, digest: verified.digest };
}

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
  if (!shipsTheMover(process.platform, process.arch)) {
    console.log(
      `fetch-mover: nothing to fetch for ${process.platform}-${process.arch}; panes are moved from JavaScript here`,
    );
    process.exit(0);
  }
  const destination = moverDestination(join(repoRoot, "packages", "desktop"));
  const fetched = await fetchMover(destination, values.version);
  console.log(`${moverAssetName} sha256 ${fetched.digest} → ${fetched.destination}`);
}
