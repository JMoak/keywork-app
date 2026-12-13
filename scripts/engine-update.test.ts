import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contractVersion, protocolVersion } from "@keywork-app/protocol";
import { describe, expect, it, vi } from "vitest";
import { docFixture, pinnedEventShapes } from "./check-contract.ts";
import { adoptEngineTag } from "./deps-engine.ts";
import {
  type EngineRelease,
  ownerIdentity,
  publishedContract,
  publishedEngine,
  shouldAdopt,
  updateEnginePin,
  verifyEngineAssets,
  verifyEngineContract,
  verifyEngineTag,
} from "./engine-update.ts";
import { digestOf, releaseAssetName, sidecarTargets } from "./fetch-sidecar.ts";
import { repoRoot } from "./lib/repo-files.ts";

const sourceSha = "a".repeat(40);
const binary = new TextEncoder().encode("published binary");
const digest = digestOf(binary);
const names = sidecarTargets.map(releaseAssetName);
const release: EngineRelease = {
  version: "0.4.1",
  tag: "v0.4.1",
  sourceSha,
  assets: [
    { name: "SHA256SUMS", digest: null },
    ...names.flatMap((name) => [
      { name, digest: `sha256:${digest}` },
      { name: `${name}.sha256`, digest: null },
    ]),
  ],
};
const source = 'export const protocolVersion = "0.4.0";\nexport const contractVersion = "1.29";\n';

describe("compatible engine adoption", () => {
  it.each([
    ["0.4.1", "0.4.0", true],
    ["0.4.0", "0.4.0", false],
    ["0.3.9", "0.4.0", false],
  ])("adoption of %s over %s is %s", (candidate, current, expected) => {
    expect(shouldAdopt(candidate, current)).toBe(expected);
  });

  it("changes the engine pin alone and never changes the wire contract", () => {
    const updated = updateEnginePin(source, "0.4.1");
    expect(updated).toBe(source.replace('protocolVersion = "0.4.0"', 'protocolVersion = "0.4.1"'));
  });

  it.each(["0.4.1-beta.1", "0.4.1\nrun-command", "$(command)"])(
    "rejects nonstable version %s",
    (version) => {
      expect(() => updateEnginePin(source, version)).toThrow("stable engine version");
    },
  );

  it("refuses a source with more than one engine pin", () => {
    expect(() => updateEnginePin(`${source}${source}`, "0.4.1")).toThrow("exactly one");
  });

  it("reads the contract a release serves from its immutable source", async () => {
    const request = await contractRequest("1.30");
    expect(await publishedContract(release, request)).toBe("1.30");
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      `https://raw.githubusercontent.com/JMoak/keywork/${sourceSha}/packages/server/src/contract.ts`,
    ]);
  });

  it("authors the pin as the repository owner through the account's no-reply address", async () => {
    const request = vi
      .fn()
      .mockResolvedValue(Response.json({ id: 4242, login: "octo-owner", name: " Octo  Owner " }));
    expect(await ownerIdentity("octo-owner", request)).toEqual({
      name: "Octo Owner",
      email: "4242+octo-owner@users.noreply.github.com",
    });
    expect(request.mock.calls[0]?.[0]).toBe("https://api.github.com/users/octo-owner");
  });

  it("rejects an owner the account lookup does not confirm", async () => {
    await expect(ownerIdentity("octo owner; rm", vi.fn())).rejects.toThrow("Invalid repository");
    const other = vi.fn().mockResolvedValue(Response.json({ id: 7, login: "someone-else" }));
    await expect(ownerIdentity("octo", other)).rejects.toThrow("another account");
  });

  it("writes the verified engine pin alone and rechecks an unchanged named release", async () => {
    const folder = await mkdtemp(join(tmpdir(), "keywork-engine-adoption-"));
    const file = join(folder, "routes.ts");
    try {
      const before = `export const protocolVersion = "${protocolVersion}";\nexport const contractVersion = "${contractVersion}";\n`;
      await writeFile(file, before);
      const tag = "v99.0.0";
      const request = await requestForTag(tag);
      const verify = (name: string) =>
        verifyEngineTag(name, request, {
          ...testHost,
          versionLineOf: () => `keywork 99.0.0 · contract ${contractVersion}`,
        });
      expect(await adoptEngineTag(tag, file, verify)).toBe(true);
      expect(await readFile(file, "utf8")).toBe(before.replace(protocolVersion, "99.0.0"));
      expect(await adoptEngineTag(tag, file, verify)).toBe(false);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("checks a named release against the exact app contract and host identity on a repeat adoption", async () => {
    const tag = `v${protocolVersion}`;
    const request = await requestForTag(tag);
    const verified = await verifyEngineTag(tag, request, testHost);
    expect(verified).toMatchObject({ tag, version: protocolVersion, sourceSha });
    expect(request.mock.calls[0]?.[0]).toEqual(
      `https://api.github.com/repos/JMoak/keywork/releases/tags/${tag}`,
    );
    expect(request.mock.calls.at(-1)?.[0]).toEqual(
      `https://api.github.com/repos/JMoak/keywork/git/ref/tags/${tag}`,
    );
  });

  it("refuses an incorrect release tag, rollback or a tag retargeted during validation", async () => {
    const tag = "v99.0.0";
    await expect(verifyEngineTag(tag, await requestForTag("v99.0.1"), testHost)).rejects.toThrow(
      "Expected published engine tag",
    );
    await expect(
      verifyEngineTag("v0.0.1", await requestForTag("v0.0.1"), testHost),
    ).rejects.toThrow("downgrade");
    await expect(
      verifyEngineTag(tag, await requestForTag(tag, "b".repeat(40)), {
        ...testHost,
        versionLineOf: () => `keywork 99.0.0 · contract ${contractVersion}`,
      }),
    ).rejects.toThrow("tag moved");
  });

  it("checks the host binary against the previously verified release digest before asking its identity", async () => {
    const tag = `v${protocolVersion}`;
    const request = await requestForTag(tag);
    const versionLineOf = vi.fn(testHost.versionLineOf);
    await expect(
      verifyEngineTag(
        tag,
        async (url) =>
          url.endsWith("/keywork-linux-x64") ? new Response("replacement") : request(url),
        { ...testHost, versionLineOf },
      ),
    ).rejects.toThrow("bytes changed");
    expect(versionLineOf).not.toHaveBeenCalled();
  });

  it("resolves canonical release and immutable tag metadata without dispatch input", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          tag_name: release.tag,
          draft: false,
          prerelease: false,
          assets: release.assets.map((asset) => ({ ...asset, state: "uploaded" })),
        }),
      )
      .mockResolvedValueOnce(Response.json({ object: { type: "commit", sha: sourceSha } }));
    expect(await publishedEngine(request)).toEqual(release);
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      "https://api.github.com/repos/JMoak/keywork/releases/latest",
      "https://api.github.com/repos/JMoak/keywork/git/ref/tags/v0.4.1",
    ]);
  });

  it.each([{ draft: true }, { prerelease: true }, { tag_name: "v0.4.1-beta.1" }])(
    "rejects an unpublished or unstable candidate %j",
    async (invalid) => {
      const request = vi.fn().mockResolvedValue(
        Response.json({
          tag_name: release.tag,
          draft: false,
          prerelease: false,
          assets: [],
          ...invalid,
        }),
      );
      await expect(publishedEngine(request)).rejects.toThrow();
    },
  );

  it("verifies all native asset checksums without downloading binaries with GitHub digests", async () => {
    const request = assetRequest();
    expect(await verifyEngineAssets(release, request)).toEqual(
      Object.fromEntries(names.map((name) => [name, digest])),
    );
    expect(request).toHaveBeenCalledTimes(names.length + 1);
  });

  it("hashes historical assets when GitHub has no digest", async () => {
    const request = assetRequest();
    await verifyEngineAssets(
      { ...release, assets: release.assets.map((asset) => ({ ...asset, digest: null })) },
      request,
    );
    expect(request).toHaveBeenCalledTimes(names.length * 2 + 1);
  });

  it("rejects missing native assets and conflicting checksums", async () => {
    await expect(
      verifyEngineAssets(
        { ...release, assets: release.assets.filter((asset) => asset.name !== names[0]) },
        assetRequest(),
      ),
    ).rejects.toThrow("Expected one published");
    await expect(
      verifyEngineAssets(
        {
          ...release,
          assets: release.assets.map((asset) =>
            asset.name === names[0] ? { ...asset, digest: `sha256:${"b".repeat(64)}` } : asset,
          ),
        },
        assetRequest(),
      ),
    ).rejects.toThrow("digest disagrees");
    const request = assetRequest("b".repeat(64));
    await expect(verifyEngineAssets(release, request)).rejects.toThrow("checksums disagree");
  });

  it("compares source-pinned contract fixtures with the current App without importing upstream code", async () => {
    const request = await contractRequest(contractVersion);
    await verifyEngineContract(release, await pinnedEventShapes(), request);
    expect(
      request.mock.calls.every(([url]) => url.includes(`/${sourceSha}/packages/server/src/`)),
    ).toBe(true);
  });

  it("blocks contract changes and unversioned event drift", async () => {
    await expect(
      verifyEngineContract(release, await pinnedEventShapes(), await contractRequest("2.0")),
    ).rejects.toThrow("protocol adaptation requires review");
    const shapes = await pinnedEventShapes();
    delete shapes.events[Object.keys(shapes.events)[0] ?? ""];
    await expect(
      verifyEngineContract(release, shapes, await contractRequest(contractVersion)),
    ).rejects.toThrow("contract drift");
  });
});

function assetRequest(detached = digest) {
  return vi.fn(async (url: string) => {
    if (url.endsWith("/SHA256SUMS"))
      return new Response(names.map((name) => `${digest}  ${name}`).join("\n"));
    if (url.endsWith(".sha256"))
      return new Response(`${detached}  ${url.split("/").at(-1)?.slice(0, -7)}\n`);
    return new Response(binary);
  });
}

async function contractRequest(contract: string) {
  const doc = await readFile(docFixture, "utf8");
  const shapes = await readFile(
    join(repoRoot, "packages/protocol/src/fixtures/event-shapes.json"),
    "utf8",
  );
  return vi.fn(
    async (url: string) =>
      new Response(
        url.endsWith("contract.ts")
          ? `export const contractVersion = "${contract}";\n`
          : url.endsWith("openapi-document.fixture.json")
            ? doc
            : shapes,
      ),
  );
}

const testHost = {
  platform: "linux",
  arch: "x64",
  versionLineOf: () => `keywork ${protocolVersion} · contract ${contractVersion}`,
} as const;

async function requestForTag(tag: string, after: string = sourceSha) {
  const fixtures = await contractRequest(contractVersion);
  const assets = assetRequest();
  let reads = 0;
  return vi.fn(async (url: string) => {
    if (url.includes("/releases/tags/"))
      return Response.json({
        tag_name: tag,
        draft: false,
        prerelease: false,
        assets: release.assets.map((asset) => ({ ...asset, state: "uploaded" })),
      });
    if (url.includes("/git/ref/tags/"))
      return Response.json({ object: { type: "commit", sha: reads++ === 0 ? sourceSha : after } });
    if (url.startsWith("https://raw.githubusercontent.com/")) return fixtures(url);
    return assets(url);
  });
}
