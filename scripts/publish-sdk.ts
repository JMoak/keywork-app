import { execFileSync } from "node:child_process";
import { appendFile, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { contractVersion, protocolVersion } from "@keywork-app/protocol";
import { gt, valid } from "semver";
import { vignetteRelease } from "./fetch-mover.ts";
import { repoRoot } from "./lib/repo-files.ts";
import type { DesktopManifest, SdkBuild } from "./pack-sdk.ts";
import { versionOfTag } from "./release.ts";

export const sdkPackage = "@jmoak/keywork-desktop";
const registry = `https://registry.npmjs.org/${sdkPackage}`;

export interface SdkPublication extends SdkBuild {
  sourceSha: string;
}

// A version npm already lists is accepted only when it was published from this source commit.
export function verifyRegistryIdentity(value: unknown, expected: SdkPublication): void {
  if (!isRecord(value) || value.name !== sdkPackage || value.version !== expected.version)
    throw new Error("npm returned another SDK package or version");
  if (value.gitHead !== expected.sourceSha)
    throw new Error(`${sdkPackage}@${expected.version} belongs to another source commit`);
}

export function verifySdkContents(
  manifest: unknown,
  build: unknown,
  expected: SdkPublication,
): void {
  if (
    !isRecord(manifest) ||
    manifest.name !== sdkPackage ||
    manifest.version !== expected.version ||
    manifest.gitHead !== expected.sourceSha
  ) {
    throw new Error("SDK archive does not match its immutable package identity");
  }
  for (const field of ["version", "engine", "contract", "electron", "mover", "helper"] as const) {
    if (!isRecord(build) || build[field] !== expected[field])
      throw new Error(`SDK archive has a different ${field}`);
  }
}

export function publicationDistTag(version: string, latest?: string): string {
  if (latest !== undefined && valid(latest) === null)
    throw new Error("npm returned an invalid latest SDK version");
  return latest !== undefined && gt(latest, version) ? `release-${version}` : "latest";
}

async function run(): Promise<void> {
  if (process.argv[2] !== "publish") throw new Error("Expected publish");
  const sourceSha = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: repoRoot,
    encoding: "utf8",
  }).trim();
  if (process.env.GITHUB_REPOSITORY !== "JMoak/keywork-app" || sourceSha !== process.env.GITHUB_SHA)
    throw new Error("SDK publication requires the release workflow's source commit");
  const desktop: DesktopManifest = JSON.parse(
    await readFile(join(repoRoot, "packages", "desktop", "package.json"), "utf8"),
  );
  const expected: SdkPublication = {
    version: versionOfTag(process.env.RELEASE_TAG ?? ""),
    sourceSha,
    engine: protocolVersion,
    contract: contractVersion,
    electron: desktop.devDependencies.electron,
    mover: vignetteRelease.version,
    helper: vignetteRelease.version,
  };
  const directory = join(repoRoot, "dist", "sdk");
  const archives = (await readdir(directory)).filter((name) =>
    /^sdk-[a-f0-9]{12}\.tgz$/.test(name),
  );
  if (archives.length !== 1) throw new Error("Expected exactly one built SDK archive");
  const archive = join(directory, archives[0] ?? "");
  const contents = await readFile(archive);
  verifyArchive(contents, expected);
  const existing = await registryVersion(expected.version);
  if (existing !== undefined) {
    verifyRegistryIdentity(existing, expected);
    await report(
      "published",
      `${sdkPackage}@${expected.version} is already published from this commit.`,
    );
    return;
  }
  if (process.env.NPM_TRUSTED_PUBLISHING_READY !== "true") {
    await report(
      "setup-needed",
      "SDK publication needs npm bootstrap and the release.yml trusted publisher; set NPM_TRUSTED_PUBLISHING_READY=true after setup.",
    );
    return;
  }
  const latest = await registryVersion("latest");
  if (latest !== undefined && (!isRecord(latest) || typeof latest.version !== "string"))
    throw new Error("npm returned invalid latest SDK metadata");
  const tag = publicationDistTag(
    expected.version,
    isRecord(latest) && typeof latest.version === "string" ? latest.version : undefined,
  );
  execFileSync(
    "npm",
    ["publish", archive, "--access", "public", "--provenance", "--ignore-scripts", "--tag", tag],
    { cwd: repoRoot, stdio: "inherit" },
  );
  // A publish that npm accepts is the proof of publication. npm can take minutes to list a new
  // version, so nothing here waits for the listing or downloads the package again.
  await report("published", `Published ${sdkPackage}@${expected.version}.`);
}

function verifyArchive(contents: Buffer, expected: SdkPublication): void {
  const read = (name: string): unknown =>
    JSON.parse(
      execFileSync("tar", ["-xzOf", "-", `package/${name}`], { input: contents, encoding: "utf8" }),
    );
  verifySdkContents(read("package.json"), read("build.json"), expected);
}

async function registryVersion(version: string): Promise<unknown | undefined> {
  const response = await fetch(`${registry}/${version}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(30000),
  });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`npm SDK lookup failed: HTTP ${response.status}`);
  return response.json();
}

async function report(status: string, message: string): Promise<void> {
  console.log(`${status === "setup-needed" ? "::warning::" : ""}${message}`);
  if (process.env.GITHUB_OUTPUT !== undefined)
    await appendFile(process.env.GITHUB_OUTPUT, `status=${status}\n`);
  if (process.env.GITHUB_STEP_SUMMARY !== undefined)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `${message}\n`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

if (import.meta.main) {
  run().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
