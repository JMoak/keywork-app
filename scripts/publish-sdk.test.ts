import { describe, expect, it } from "vitest";
import {
  publicationDistTag,
  sdkPackage,
  verifyRegistryIdentity,
  verifySdkContents,
} from "./publish-sdk.ts";

const publication = {
  version: "0.3.1",
  sourceSha: "a".repeat(40),
  engine: "0.2.3",
  contract: "1.27",
  electron: "45.2.3",
  mover: "0.1.0",
  helper: "0.1.0",
};
const manifest = { name: sdkPackage, version: publication.version, gitHead: publication.sourceSha };
const build = {
  version: "0.3.1",
  engine: "0.2.3",
  contract: "1.27",
  electron: "45.2.3",
  mover: "0.1.0",
  helper: "0.1.0",
};

describe("verified npm SDK identity", () => {
  it("accepts a version published from the same source commit", () => {
    expect(() => verifyRegistryIdentity(manifest, publication)).not.toThrow();
    expect(() => verifySdkContents(manifest, build, publication)).not.toThrow();
  });

  it.each([{ name: "another-package" }, { version: "0.3.0" }, { gitHead: "b".repeat(40) }])(
    "rejects registry identity changes: %j",
    (change) => {
      expect(() => verifyRegistryIdentity({ ...manifest, ...change }, publication)).toThrow();
    },
  );

  it.each(["version", "engine", "contract", "electron", "mover", "helper"] as const)(
    "rejects a tarball with a different %s",
    (field) => {
      expect(() =>
        verifySdkContents(manifest, { ...build, [field]: "different" }, publication),
      ).toThrow(`different ${field}`);
    },
  );

  it("requires host metadata exactly when the SDK was built with it", () => {
    const paired = { mover: "0.6.0", helper: "0.6.0", host: "0.6.0" };
    const expected = { ...publication, ...paired };
    const complete = { ...build, ...paired };
    expect(() => verifySdkContents(manifest, complete, expected)).not.toThrow();
    expect(() => verifySdkContents(manifest, { ...complete, host: undefined }, expected)).toThrow(
      "different host",
    );
    expect(() => verifySdkContents(manifest, { ...complete, host: "0.5.1" }, expected)).toThrow(
      "different host",
    );
    expect(() => verifySdkContents(manifest, { ...build, host: "0.6.0" }, publication)).toThrow(
      "different host",
    );
  });

  it("rejects package metadata that disagrees with the registry source", () => {
    expect(() =>
      verifySdkContents({ ...manifest, gitHead: "b".repeat(40) }, build, publication),
    ).toThrow("immutable package identity");
  });

  it("keeps an older recovery publication from replacing npm's latest", () => {
    expect(publicationDistTag("0.3.1")).toBe("latest");
    expect(publicationDistTag("0.3.1", "0.3.0")).toBe("latest");
    expect(publicationDistTag("0.3.1", "0.4.0")).toBe("release-0.3.1");
    expect(() => publicationDistTag("0.3.1", "broken")).toThrow("invalid latest");
  });
});
