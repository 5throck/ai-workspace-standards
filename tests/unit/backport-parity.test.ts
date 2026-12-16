/**
 * Pure-function tests for backport-parity.ts v1.0.0 (cross-asset backport
 * delivery parity validator: docs/agents/skills markdown + scripts).
 *
 * @version 1.0.0
 */
import { describe, test, expect } from "bun:test";
import {
  compareMarkdownAsset,
  compareScriptAsset,
  isDeclaredVariantAllowlist,
  localPatchIds,
  parityAssetFor,
  scriptVersion,
  templateCounterpartCandidates,
} from "../../scripts/backport-parity.ts";

const doc = (version: string, body: string[]): string =>
  `---\nname: x\nversion: ${version}\n---\n\n${body.join("\n")}\n`;

describe("parityAssetFor — cross-asset classification", () => {
  test("docs covers non-context docs markdown only", () => {
    expect(parityAssetFor("docs/guides/user-guide.md")).toBe("docs");
    expect(parityAssetFor("docs/designs/foo-design.md")).toBe("docs");
    expect(parityAssetFor("docs/context.md")).toBeNull();
    expect(parityAssetFor("docs/co-consult.context.md")).toBeNull();
    expect(parityAssetFor("docs/lifecycle/skills/sync.md")).toBeNull();
    expect(parityAssetFor("docs/market-data-schema.json")).toBeNull();
  });

  test("agents and skills markdown, excluding skill registry", () => {
    expect(parityAssetFor("agents/pm.md")).toBe("agents");
    expect(parityAssetFor("agents/team/role.md")).toBe("agents");
    expect(parityAssetFor("skills/financial-statement-analysis/SKILL.md")).toBe("skills");
    expect(parityAssetFor("skills/financial-statement-analysis/references/x.md")).toBe("skills");
    expect(parityAssetFor("skills/SKILLS.md")).toBeNull();
    expect(parityAssetFor("skills/README.md")).toBeNull();
  });

  test("scripts covers code/data extensions but not registries", () => {
    expect(parityAssetFor("scripts/audit.ts")).toBe("scripts");
    expect(parityAssetFor("scripts/co-consult/financial-pipeline.ts")).toBe("scripts");
    expect(parityAssetFor("scripts/helpers/x.mjs")).toBe("scripts");
    expect(parityAssetFor("scripts/co-consult/x.json")).toBe("scripts");
    expect(parityAssetFor("scripts/README.md")).toBeNull();
    expect(parityAssetFor("scripts/SCRIPTS.md")).toBeNull();
    expect(parityAssetFor("python/kpi.py")).toBeNull();
  });

  test("engagement and platform paths are out of scope", () => {
    expect(parityAssetFor("deliverables/report.md")).toBeNull();
    expect(parityAssetFor(".claude/skills/x/SKILL.md")).toBeNull();
    expect(parityAssetFor("README.md")).toBeNull();
  });
});

describe("compareMarkdownAsset — delivery parity metric", () => {
  const body = ["# Heading", "line one", "line two", "line three"];

  test("identical content is in-sync", () => {
    const text = doc("1.0.0", body);
    expect(compareMarkdownAsset(text, text).status).toBe("in-sync");
  });

  test("project version ahead with covered content is project-ahead", () => {
    const result = compareMarkdownAsset(doc("2.0.0", body), doc("1.0.0", body));
    expect(result.status).toBe("project-ahead");
    expect(result.detail).toContain("version-behind");
  });

  test("project content not covered by the template is diverged", () => {
    const project = doc("1.0.0", ["# Project", "project-only alpha", "project-only beta", "project-only gamma"]);
    const template = doc("1.0.0", ["# Template", "template body line", "another template line", "third line"]);
    const result = compareMarkdownAsset(project, template);
    expect(result.status).toBe("diverged");
    expect(result.detail).toContain("content-diverged");
  });

  test("template newer frontmatter version is template-ahead", () => {
    const result = compareMarkdownAsset(doc("1.0.0", body), doc("1.1.0", body));
    expect(result.status).toBe("template-ahead");
    expect(result.detail).toContain("template frontmatter version 1.1.0");
  });

  test("template with substantial extra content is template-ahead via reverse containment", () => {
    const project = doc("1.0.0", ["# Heading", "one"]);
    const template = doc(
      "1.0.0",
      ["# Heading", "one", "template alpha", "template beta", "template gamma", "template delta"],
    );
    const result = compareMarkdownAsset(project, template);
    expect(result.status).toBe("template-ahead");
    expect(result.detail).toContain("template line coverage in project");
  });

  test("small canonical template addition (Related Skills) stays in-sync", () => {
    const longer = Array.from({ length: 20 }, (_, i) => `body line ${i}`);
    const project = doc("1.0.0", longer);
    const template = doc("1.0.0", [...longer, "## Related Skills", "see also"]);
    expect(compareMarkdownAsset(project, template).status).toBe("in-sync");
  });
});

describe("compareScriptAsset — hash-primary, @version-classified", () => {
  const a = "#!/usr/bin/env bun\n// @version 1.2.0\nexport const x = 1;\n";
  const b = "#!/usr/bin/env bun\n// @version 1.2.0\nexport const x = 2;\n";

  test("identical bytes are in-sync", () => {
    expect(compareScriptAsset(a, a).status).toBe("in-sync");
  });

  test("project @version newer is project-ahead", () => {
    const project = b.replace("1.2.0", "1.3.0");
    expect(compareScriptAsset(project, a).status).toBe("project-ahead");
  });

  test("template @version newer is template-ahead", () => {
    const template = b.replace("1.2.0", "1.3.0");
    expect(compareScriptAsset(a, template).status).toBe("template-ahead");
  });

  test("equal @version with divergent bytes is diverged", () => {
    expect(compareScriptAsset(a, b).status).toBe("diverged");
  });

  test("missing @version falls back to diverged", () => {
    expect(compareScriptAsset("export const x = 1;\n", "export const x = 2;\n").status).toBe("diverged");
  });

  test("JSON version key is recognized", () => {
    expect(scriptVersion('{"version": "2.1.0"}')).toBe("2.1.0");
  });
});

describe("labels and counterpart resolution", () => {
  test("localPatchIds extracts distinct marker ids", () => {
    const text = [
      "<!-- LOCAL-PATCH(upstream-request: U-1) -->",
      "code",
      "// LOCAL-PATCH(upstream-request: U-1)",
      "// LOCAL-PATCH(upstream-request: pending)",
    ].join("\n");
    expect(localPatchIds(text)).toEqual(["U-1", "pending"]);
  });

  test("declared variant allowlist matches wildcard vs specific variant", () => {
    const entries = [
      { path: "agents/pm.md", variants: "*" as const },
      { path: "skills/i18n-audit/SKILL.md", variants: ["co-price"] },
    ];
    expect(isDeclaredVariantAllowlist("agents/pm.md", "co-consult", entries)).toBe(true);
    expect(isDeclaredVariantAllowlist("skills/i18n-audit/SKILL.md", "co-price", entries)).toBe(true);
    expect(isDeclaredVariantAllowlist("skills/i18n-audit/SKILL.md", "co-consult", entries)).toBe(false);
    expect(isDeclaredVariantAllowlist("agents/pm.md", null, entries)).toBe(false);
  });

  test("counterpart candidates are variant L2 then common L1", () => {
    expect(templateCounterpartCandidates("skills/x/SKILL.md", "co-consult")).toEqual([
      "templates/co-consult/skills/x/SKILL.md",
      "templates/common/skills/x/SKILL.md",
    ]);
    expect(templateCounterpartCandidates("scripts/audit.ts", null)).toEqual([
      "templates/common/scripts/audit.ts",
    ]);
  });
});
