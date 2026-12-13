import { randomUUID } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { lt, valid } from "semver";
import { publishedHelpers } from "./fetch-helper.ts";
import { hostAssetName } from "./fetch-host.ts";
import {
  moverAssetName,
  verifiedVignetteAsset,
  vignetteAsset,
  vignettePrograms,
  vignetteRelease,
} from "./fetch-mover.ts";
import { downloadBytes, expectedDigest } from "./fetch-sidecar.ts";
import { repoRoot } from "./lib/repo-files.ts";

export async function updateVignette(
  version: string,
  pinFile: string,
  download: (url: string) => Promise<Uint8Array> = downloadBytes,
): Promise<void> {
  if (!/^\d+\.\d+\.\d+$/.test(version) || valid(version) !== version) {
    throw new Error("expected a stable Vignette version, e.g. bun run deps:vignette 0.6.0");
  }
  if (lt(version, vignetteRelease.version))
    throw new Error("refusing to downgrade the Vignette pin");
  const names = [moverAssetName, ...Object.values(publishedHelpers)];
  if (vignettePrograms(version).host) names.push(hostAssetName);
  const { owner, repo } = vignetteRelease;
  const sums = await download(
    `https://github.com/${owner}/${repo}/releases/download/v${version}/SHA256SUMS`,
  );
  const manifest = new TextDecoder().decode(sums);
  const entries = await Promise.all(
    names.map(async (name) => {
      const expected = expectedDigest(manifest, name);
      const { digest } = await verifiedVignetteAsset(vignetteAsset(name, version), download);
      if (digest !== expected) throw new Error(`SHA256SUMS disagrees for ${name}`);
      return [name, digest] as const;
    }),
  );
  const pin = { version, sha256: Object.fromEntries(entries) };
  const temporary = `${pinFile}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(pin, null, 2)}\n`, { flag: "wx" });
    await rename(temporary, pinFile);
  } finally {
    await rm(temporary, { force: true });
  }
}

if (import.meta.main) {
  if (process.argv.length !== 3) throw new Error("usage: bun run deps:vignette <x.y.z>");
  const version = process.argv[2] ?? "";
  await updateVignette(version, join(repoRoot, "scripts", "vignette.json"));
  console.log(`Vignette ${version} verified and pinned. Review scripts/vignette.json.`);
}
