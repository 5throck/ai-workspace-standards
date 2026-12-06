import { describe, expect, test } from "bun:test";
import {
  DECISION_SEVERITY_CONTRACT,
  exactProjectRelativePath,
  parseDeliveryManifest,
  projectKeepReviewHash,
  UnsupportedDeliveryManifestVersionError,
  type ProjectKeepReviewTuple,
} from "../../scripts/lib/upgrade-policy.ts";

const tuple: ProjectKeepReviewTuple = {
  path: "docs/project.md",
  projectIdentity: "/fixtures/project-a",
  variant: "co-develop",
  projectSha256: "a".repeat(64),
  effectiveTemplateSha256: "b".repeat(64),
  templateSource: "templates/co-develop/docs/project.md",
  templateVersion: "1.2.3",
  priorBaseline: { hash: "c".repeat(64), templateVersion: "1.0.0" },
};

describe("project-preserving keep policy", () => {
  test("accepts only one normalized exact project-relative path", () => {
    expect(exactProjectRelativePath("docs/project.md")).toBe("docs/project.md");
    for (const path of [
      "",
      "/docs/project.md",
      "C:\\docs\\project.md",
      "docs\\project.md",
      "../project.md",
      "docs/../project.md",
      "docs//project.md",
      "./docs/project.md",
      "docs/*.md",
      "docs/{project,context}.md",
      "docs/[ab].md",
    ]) {
      expect(() => exactProjectRelativePath(path)).toThrow();
    }
  });

  test("review hash pins exact path, project/template bytes, source, identity, version, and baseline", () => {
    const original = projectKeepReviewHash(tuple);
    for (const changed of [
      { ...tuple, path: "docs/other.md" },
      { ...tuple, projectIdentity: "/fixtures/project-b" },
      { ...tuple, variant: "co-design" },
      { ...tuple, projectSha256: "d".repeat(64) },
      { ...tuple, effectiveTemplateSha256: "e".repeat(64) },
      { ...tuple, templateSource: "templates/common/docs/project.md" },
      { ...tuple, templateVersion: "1.2.4" },
      { ...tuple, priorBaseline: null },
    ]) {
      expect(projectKeepReviewHash(changed)).not.toBe(original);
    }
    expect(projectKeepReviewHash(tuple)).toBe(original);
  });

  test("review hash canonicalizes nested prior-baseline key order", () => {
    const ordered = {
      ...tuple,
      priorBaseline: {
        hash: "c".repeat(64),
        templateVersion: "1.0.0",
        provenance: "delivered" as const,
        nested: { z: 1, a: { y: 2, b: 3 } },
      },
    };
    const reordered = {
      ...tuple,
      priorBaseline: {
        nested: { a: { b: 3, y: 2 }, z: 1 },
        provenance: "delivered" as const,
        templateVersion: "1.0.0",
        hash: "c".repeat(64),
      },
    };
    expect(projectKeepReviewHash(ordered)).toBe(projectKeepReviewHash(reordered));
  });

  test("manifest reader accepts v1/v2 and explicit v3, but rejects future schemas", () => {
    expect(parseDeliveryManifest('{"files":[]}')).toMatchObject({ files: [] });
    expect(parseDeliveryManifest('{"schemaVersion":1,"files":[]}')).toMatchObject({ schemaVersion: 1 });
    expect(parseDeliveryManifest('{"schemaVersion":2,"files":[],"baselines":{}}')).toMatchObject({
      schemaVersion: 2,
    });
    expect(parseDeliveryManifest('{"schemaVersion":3,"files":[],"projectKeeps":{}}')).toMatchObject({
      schemaVersion: 3,
      projectKeeps: {},
    });
    expect(() => parseDeliveryManifest('{"schemaVersion":3,"files":[]}')).toThrow(/projectKeeps/);
    expect(() => parseDeliveryManifest('{"schemaVersion":4}')).toThrow(UnsupportedDeliveryManifestVersionError);
  });

  test("accepted divergence, stale keep, and revocation have explicit severities", () => {
    expect(DECISION_SEVERITY_CONTRACT.PROJECT_DIVERGENCE_ACCEPTED).toBe("WARN");
    expect(DECISION_SEVERITY_CONTRACT.PROJECT_KEEP_STALE).toBe("ERROR");
    expect(DECISION_SEVERITY_CONTRACT.PROJECT_KEEP_REVOKED).toBe("INFO");
  });
});
