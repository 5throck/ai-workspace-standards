/**
 * external-deps image type (2026-12-06 — design
 * docs/designs/2026-12-06-external-deps-image-type-design.md):
 *
 *   - an image entry parses and keeps type/image/digest
 *   - image-only and git-only field rules are enforced (no clone fields on an
 *     image entry, no image fields on a git entry)
 *   - pin must be a release tag (not `latest`), digest must be sha256:<64 hex>,
 *     image must not carry a tag or a scheme
 *   - AGPL/GPL image entries are review-standalone (separate service) and need
 *     a license_decision; without one they fail the license gate
 *   - an SSPL-1.0 image entry needs a license_decision (DEC-20261224-03); SSPL
 *     source code and BUSL images stay denied
 *   - git entries keep their previous behavior (regression)
 *
 * Pure parsing + pure gate helpers — no network, no docker, no git.
 *
 * @version 1.1.0
 */
import { describe, expect, test } from "bun:test";

import {
  isGitDep,
  isImageDep,
  parseExternalDepsManifest,
  preInstallGate,
  evaluateLicensePolicy,
} from "../../scripts/lib/external-deps.ts";

const DIGEST = `sha256:${"a".repeat(64)}`;

function manifest(dep: Record<string, unknown>): string {
  return JSON.stringify({ schema_version: 2, dependencies: [dep] });
}

function imageEntry(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "artex",
    type: "image",
    image: "ghcr.io/jiwoochris/artex-global",
    pin: "v0.3.15-global.1",
    digest: DIGEST,
    propagation: "never",
    license: "AGPL-3.0",
    usage: "as-is",
    adapter: "services/assessment-service/src/services/artex-client.ts",
    license_decision: "DEC-20261119-02",
    ...extra,
  };
}

function gitEntry(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "ppt-master",
    repo: "https://github.com/hugohe3/ppt-master",
    pin: "v1.2.3",
    install: "git clone --depth 1 --branch {pin} {repo} {dir}",
    install_dir: "external/ppt-master",
    propagation: "never",
    license: "MIT",
    usage: "as-is",
    adapter: "scripts/ppt-master-adapter.ts",
    ...extra,
  };
}

describe("image entry parsing", () => {
  test("accepts a valid image entry and keeps type/image/digest", () => {
    const m = parseExternalDepsManifest(manifest(imageEntry()));
    const dep = m.dependencies[0]!;
    expect(isImageDep(dep)).toBe(true);
    expect(isGitDep(dep)).toBe(false);
    if (!isImageDep(dep)) throw new Error("unreachable");
    expect(dep.image).toBe("ghcr.io/jiwoochris/artex-global");
    expect(dep.pin).toBe("v0.3.15-global.1");
    expect(dep.digest).toBe(DIGEST);
  });

  test("git entries keep their previous behavior", () => {
    const m = parseExternalDepsManifest(manifest(gitEntry()));
    const dep = m.dependencies[0]!;
    expect(isGitDep(dep)).toBe(true);
    expect(isImageDep(dep)).toBe(false);
  });

  test("rejects a tag embedded in the image reference", () => {
    expect(() => parseExternalDepsManifest(manifest(imageEntry({ image: "ghcr.io/org/name:v1" })))).toThrow(
      /must NOT carry a tag or digest/,
    );
  });

  test("rejects a scheme in the image reference", () => {
    expect(() => parseExternalDepsManifest(manifest(imageEntry({ image: "https://ghcr.io/org/name" })))).toThrow(
      /lower-case registry\/namespace\/name/,
    );
  });

  test("rejects the latest pin", () => {
    expect(() => parseExternalDepsManifest(manifest(imageEntry({ pin: "latest" })))).toThrow(/latest/);
  });

  test("rejects a malformed digest", () => {
    expect(() => parseExternalDepsManifest(manifest(imageEntry({ digest: "sha256:xyz" })))).toThrow(/sha256/);
  });

  test("rejects git-only fields on an image entry", () => {
    expect(() =>
      parseExternalDepsManifest(manifest(imageEntry({ install_dir: "external/artex" }))),
    ).toThrow(/unknown field/);
  });

  test("rejects image-only fields on a git entry", () => {
    expect(() => parseExternalDepsManifest(manifest(gitEntry({ image: "ghcr.io/org/name" })))).toThrow(
      /unknown field/,
    );
  });

  test("requires the v2 contract fields (license/usage/adapter)", () => {
    const noAdapter = imageEntry();
    delete noAdapter.adapter;
    expect(() => parseExternalDepsManifest(manifest(noAdapter))).toThrow(/adapter/);
  });

  test("image type is rejected on schema v1", () => {
    const raw = JSON.stringify({ schema_version: 1, dependencies: [imageEntry()] });
    expect(() => parseExternalDepsManifest(raw)).toThrow(/requires schema v2/);
  });
});

describe("image license policy", () => {
  test("AGPL image with a decision is review-standalone (pass)", () => {
    const dep = parseExternalDepsManifest(manifest(imageEntry())).dependencies[0]!;
    const v = evaluateLicensePolicy(dep);
    expect(v.class).toBe("review-standalone");
    expect(v.severity).toBe("pass");
  });

  test("AGPL image without a decision fails (no silent admission)", () => {
    const e = imageEntry();
    delete e.license_decision;
    const dep = parseExternalDepsManifest(manifest(e)).dependencies[0]!;
    const v = evaluateLicensePolicy(dep);
    expect(v.severity).toBe("fail");
    expect(v.message).toMatch(/separate-service/);
  });

  test("an image entry passes the pre-install gate with a decision", () => {
    const dep = parseExternalDepsManifest(manifest(imageEntry())).dependencies[0]!;
    expect(preInstallGate(dep).ok).toBe(true);
  });
});

describe("SSPL image license policy (DEC-20261224-03)", () => {
  const parsed = (entry: Record<string, unknown>) => parseExternalDepsManifest(manifest(entry)).dependencies[0]!;
  const sspl = { license: "SSPL-1.0", license_decision: "DEC-20261224-03" };

  test("an SSPL image without a decision fails and names SSPL", () => {
    const e = imageEntry(sspl);
    delete e.license_decision;
    const v = evaluateLicensePolicy(parsed(e));
    expect(v.severity).toBe("fail");
    expect(v.message).toContain("AGPL/GPL/SSPL image");
  });

  test("an SSPL image with a decision passes as a separate service", () => {
    const v = evaluateLicensePolicy(parsed(imageEntry(sspl)));
    expect(v.class).toBe("review-standalone");
    expect(v.severity).toBe("pass");
  });

  test("an SSPL git entry still fails with a decision", () => {
    const v = evaluateLicensePolicy(parsed(gitEntry(sspl)));
    expect(v.severity).toBe("fail");
    expect(v.message).toContain("SSPL source");
  });

  test("a BUSL image still fails with a decision", () => {
    const v = evaluateLicensePolicy(parsed(imageEntry({ ...sspl, license: "BUSL-1.1" })));
    expect(v.class).toBe("deny");
    expect(v.severity).toBe("fail");
  });
});
