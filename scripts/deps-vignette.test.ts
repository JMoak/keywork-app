import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { bundledMover, bundledPaneHost } from "../packages/desktop/src/shared/sidecar.ts";
import { updateVignette } from "./deps-vignette.ts";
import { checkPanePair, hostAssetName } from "./fetch-host.ts";
import {
  moverAssetName,
  verifiedVignetteAsset,
  vignetteAsset,
  vignettePrograms,
} from "./fetch-mover.ts";
import { digestOf } from "./fetch-sidecar.ts";

const names = [
  "kw-panes-mover-windows-x64.exe",
  "kw-pane-host-windows-x64.exe",
  "kw-input-helper-windows-x64.exe",
  "kw-input-helper-linux-x64",
  "kw-input-helper-linux-arm64",
  "kw-input-helper-darwin-arm64",
];
const next = "99.0.0";
const bytes = (text: string) => new TextEncoder().encode(text);
const sha256 = Object.fromEntries(names.map((name) => [name, digestOf(bytes(name))]));
const published = { version: next, sha256 };
const temporary: string[] = [];

async function scratch() {
  const path = await mkdtemp(join(tmpdir(), "vignette-pin-"));
  temporary.push(path);
  return path;
}

afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function release(broken?: string) {
  const base = `https://github.com/JMoak/vignette-mcp/releases/download/v${next}/`;
  const lines = names.map((name) => `${sha256[name]}  ${name}\n`);
  const files = new Map<string, string>([["SHA256SUMS", lines.join("")]]);
  for (const [index, name] of names.entries()) {
    files.set(name, name);
    files.set(`${name}.sha256`, lines[index] ?? "");
  }
  if (broken) files.set(broken, "wrong bytes");
  return async (url: string) => {
    const data = files.get(url.slice(base.length));
    if (!url.startsWith(base) || data === undefined) throw new Error(`unexpected URL ${url}`);
    return bytes(data);
  };
}

describe("Vignette release adoption", () => {
  it("adds the Windows host to the SDK tuple starting with 0.6.0", () => {
    expect(vignettePrograms("0.5.1")).toEqual({ mover: "0.5.1", helper: "0.5.1" });
    expect(vignettePrograms("0.6.0")).toEqual({ mover: "0.6.0", helper: "0.6.0", host: "0.6.0" });
  });
  it("records every binary digest once all six published assets agree with both checksum sources", async () => {
    const file = join(await scratch(), "vignette.json");
    await updateVignette(next, file, release());
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual(published);
    await updateVignette(next, file, release());
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual(published);
  });
  it.each([
    hostAssetName,
    moverAssetName,
    "kw-input-helper-linux-arm64",
    "SHA256SUMS",
    `${hostAssetName}.sha256`,
  ])("leaves the prior pin intact on a damaged %s", async (broken) => {
    const file = join(await scratch(), "vignette.json");
    await writeFile(file, "original");
    await expect(updateVignette(next, file, release(broken))).rejects.toThrow(
      /digest mismatch|no SHA-256/,
    );
    expect(await readFile(file, "utf8")).toBe("original");
  });
  it("refuses replaced bytes even if a release now gives matching checksums", async () => {
    const replaced = { ...vignetteAsset(hostAssetName, next), pinnedDigest: "0".repeat(64) };
    await expect(verifiedVignetteAsset(replaced, release())).rejects.toThrow(
      "differs from the pin",
    );
  });
  it("refuses a stale mover or an unadvertised host in the installer", async () => {
    const folder = await scratch();
    await mkdir(join(folder, "sidecar"));
    await writeFile(bundledPaneHost(folder), hostAssetName);
    await writeFile(bundledMover(folder), moverAssetName);
    await checkPanePair(folder, "win32", "x64", published);
    await writeFile(bundledMover(folder), "old mover");
    await expect(checkPanePair(folder, "win32", "x64", published)).rejects.toThrow(moverAssetName);
    await expect(checkPanePair(folder, "linux", "x64", published)).rejects.toThrow(
      "unexpected pane host",
    );
    await expect(
      checkPanePair(folder, "win32", "x64", { version: "0.5.1", sha256: {} }),
    ).rejects.toThrow("unexpected pane host");
  });
});
