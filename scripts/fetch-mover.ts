import { chmod, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { moverBinaryName, sidecarDirectory } from "../packages/desktop/src/shared/sidecar.ts";
import { downloadBytes, expectedDigest, verifyDigest } from "./fetch-sidecar.ts";
import { repoRoot } from "./lib/repo-files.ts";

// One Vignette release carries both native helpers the app bundles: `kw-panes-mover`, the small
// Windows program that moves its panes outside the window together, and `kw-input-helper`
// (scripts/fetch-helper.ts). Moving this pin is a dependency update like any other.
export const vignetteRelease = { owner: "JMoak", repo: "vignette-mcp", version: "0.5.0" } as const;

export const moverAssetName = "kw-panes-mover-windows-x64.exe";

export interface VignetteAsset {
  name: string;
  url: string;
  checksumUrl: string;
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
  return { name, url: `${base}/${name}`, checksumUrl: `${base}/${name}.sha256` };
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
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, bytes);
  if (!destination.endsWith(".exe")) await chmod(destination, 0o755);
  return { digest: verified.digest, destination };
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
