// @version 1.0.0
/**
 * Training-docs projection (design 2026-12-19-training-demo-scenarios-design
 * §12.5 / PR-7a): generator drift, pure link-rewrite fixtures, generated
 * module shape/client-safety and runtime lookup helpers.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildTrainingSlugMap,
  deriveTrainingSlug,
  rewriteTrainingLinks,
  splitTrainingDocument,
  type TrainingLinkContext,
} from "../../scripts/co-newbiz/sync-training-docs-projection.ts";
import { TRAINING_DOCS, TRAINING_DOC_LOCALES } from "../../app/web-next/lib/training-docs.generated.ts";
import {
  getTrainingDoc,
  listTrainingDocLocales,
  listTrainingDocSummaries,
  normalizeTrainingSlug,
  resolveTrainingDocLocale,
  trainingDocHref,
  trainingDocLocaleLinks,
} from "../../app/web-next/lib/training-docs.ts";

const ROOT = join(import.meta.dirname, "../..");
const GENERATED = readFileSync(join(ROOT, "app/web-next/lib/training-docs.generated.ts"), "utf-8");

function fixtureContext(): TrainingLinkContext {
  const docsByPath = new Map<string, { locale: string; slug: string }>([
    ["docs/training/README.md", { locale: "en", slug: "overview" }],
    ["docs/training/en/README.md", { locale: "en", slug: "readme" }],
    ["docs/training/en/setup.md", { locale: "en", slug: "setup" }],
    ["docs/training/en/guidelines.md", { locale: "en", slug: "guidelines" }],
    ["docs/training/en/scenarios/brownfield.md", { locale: "en", slug: "scenarios/brownfield" }],
    ["docs/training/en/scenarios/greenfield.md", { locale: "en", slug: "scenarios/greenfield" }],
  ]);
  const files = new Set<string>([
    ...docsByPath.keys(),
    "docs/wiki/ko/Home.md",
    "docs/wiki/ko/20-공통-S1-시장분석.md",
    "docs/runbooks/training-environment.md",
    "docs/manuals/admin-manual.md",
    "docs/designs/2026-12-19-training-demo-scenarios-design.md",
    "docs/adr/0238-training-demo-scenarios-and-training-profile.md",
  ]);
  return {
    sourcePath: "docs/training/en/scenarios/brownfield.md",
    docsByPath,
    wikiSlugs: new Set(["Home", "20-공통-S1-시장분석"]),
    libraryDocsByFile: new Map([
      ["docs/runbooks/training-environment.md", "rb-training-environment"],
      ["docs/manuals/admin-manual.md", "man-admin-manual"],
    ]),
    exists: (repoPath) => files.has(repoPath),
  };
}

describe("training-docs generator --check drift guard", () => {
  test("generator --check passes (byte-identical regeneration)", () => {
    const proc = Bun.spawnSync(
      ["bun", join(ROOT, "scripts", "co-newbiz", "sync-training-docs-projection.ts"), "--check"],
      { cwd: ROOT, stdout: "pipe", stderr: "pipe" },
    );
    expect(
      proc.exitCode,
      `stale projection — run: bun scripts/co-newbiz/sync-training-docs-projection.ts\n${proc.stderr.toString()}`,
    ).toBe(0);
  });

  test("generated module is client-safe (no Node fs/path import)", () => {
    expect(GENERATED).not.toMatch(/from\s+["']node:/);
    expect(GENERATED).not.toMatch(/from\s+["'](?:fs|path)["']/);
    expect(GENERATED).toContain('import type { TrainingDocPage } from "./training-docs.ts";');
    expect(GENERATED).toContain("export const TRAINING_DOC_LOCALES");
    expect(GENERATED).toContain("export const TRAINING_DOCS");
  });
});

describe("training-docs slug derivation and collision handling", () => {
  test("README maps to readme and nested docs keep slash slugs", () => {
    expect(deriveTrainingSlug("README.md")).toBe("readme");
    expect(deriveTrainingSlug("setup.md")).toBe("setup");
    expect(deriveTrainingSlug("guidelines.md")).toBe("guidelines");
    expect(deriveTrainingSlug("scenarios/brownfield.md")).toBe("scenarios/brownfield");
    expect(deriveTrainingSlug("scenarios/greenfield.md")).toBe("scenarios/greenfield");
  });

  test("duplicate slugs fail clearly, naming both source paths", () => {
    expect(() => buildTrainingSlugMap(["README.md", "readme.md"], "ko/")).toThrow(
      /duplicate training document slug "ko\/readme".*"README\.md" and "readme\.md"/,
    );
  });

  test("frontmatter + H1 are stripped into title/body", () => {
    const doc = splitTrainingDocument(
      '---\ntitle: "T"\nlang: en\ndoc_type: training-setup\nupdated: "2026-12-19"\nreview_status: draft\n---\n\n# Real title\n\nBody.\n',
      "fixture.md",
    );
    expect(doc.title).toBe("Real title");
    expect(doc.body).toBe("Body.\n");
    expect(doc.attrs.lang).toBe("en");
  });
});

describe("training-docs relative link rewriting", () => {
  test("sibling, parent locale, root README, wiki, library links and demotion", () => {
    const ctx = fixtureContext();
    const source = [
      "[setup](../setup.md)",
      "[guidelines](../guidelines.md)",
      "[greenfield](greenfield.md)",
      "[locale index](../README.md)",
      "[root index](../../README.md)",
      "[wiki page](../../../wiki/ko/20-공통-S1-시장분석.md)",
      "[wiki home](../../../wiki/ko/Home.md#top)",
      "[runbook](../../../runbooks/training-environment.md)",
      "[manual](../../../manuals/admin-manual.md)",
      "[design](../../../designs/2026-12-19-training-demo-scenarios-design.md)",
      "[adr](../../../adr/0238-training-demo-scenarios-and-training-profile.md)",
    ].join("\n");
    const result = rewriteTrainingLinks(source, ctx);
    expect(result.errors).toEqual([]);
    expect(result.markdown).toContain("[setup](/wiki/training/en/setup)");
    expect(result.markdown).toContain("[guidelines](/wiki/training/en/guidelines)");
    expect(result.markdown).toContain("[greenfield](/wiki/training/en/scenarios/greenfield)");
    expect(result.markdown).toContain("[locale index](/wiki/training/en/readme)");
    expect(result.markdown).toContain("[root index](/wiki/training/en/overview)");
    expect(result.markdown).toContain("[wiki page](/wiki/20-공통-S1-시장분석)");
    expect(result.markdown).toContain("[wiki home](/wiki#top)");
    expect(result.markdown).toContain("[runbook](/library?doc=rb-training-environment)");
    expect(result.markdown).toContain("[manual](/library?doc=man-admin-manual)");
    // Repo-only sources have no in-app surface: demoted to plain text, no dead relative link.
    expect(result.markdown).toContain("\ndesign\n");
    expect(result.markdown.endsWith("\nadr")).toBe(true);
    expect(result.demoted).toHaveLength(2);
    expect(result.markdown).not.toContain("](../");
    expect(result.markdown).not.toContain("](../../");
  });

  test("missing relative targets and unknown wiki slugs are validation errors with file:line", () => {
    const ctx = fixtureContext();
    const missing = rewriteTrainingLinks("intro\n\n[gone](missing.md)\n", ctx);
    expect(missing.errors).toHaveLength(1);
    expect(missing.errors[0]).toContain("docs/training/en/scenarios/brownfield.md:3");
    expect(missing.errors[0]).toContain("does not exist");

    const base = fixtureContext();
    const badWiki = rewriteTrainingLinks("[gone](../../../wiki/ko/99-없는-문서.md)", {
      ...base,
      exists: (repoPath) => repoPath.endsWith("99-없는-문서.md") || base.exists(repoPath),
    });
    expect(badWiki.errors).toHaveLength(1);
    expect(badWiki.errors[0]).toContain("not a projected wiki page");

    const escaped = rewriteTrainingLinks("[escape](../../../../../outside.md)", ctx);
    expect(escaped.errors).toHaveLength(1);
    expect(escaped.errors[0]).toContain("escapes the repository");
  });
});

describe("training-docs generated projection shape", () => {
  test("per-locale maps contain the locale docs and root README as en/overview", () => {
    expect(TRAINING_DOC_LOCALES).toEqual(["ko", "en", "ja"]);
    expect(listTrainingDocLocales()).toEqual(["ko", "en", "ja"]);
    const expected = ["readme", "setup", "guidelines", "scenarios/brownfield", "scenarios/greenfield"];
    for (const locale of TRAINING_DOC_LOCALES) {
      for (const slug of expected) {
        expect(Object.hasOwn(TRAINING_DOCS[locale], slug), `${locale}/${slug}`).toBe(true);
      }
    }
    expect(Object.keys(TRAINING_DOCS.en).sort()).toEqual([...expected, "overview"].sort());
    expect(TRAINING_DOCS.en.overview.title).toContain("Training demo scenarios");
  });

  test("pages carry title/metadata, stripped body and only in-app or external links", () => {
    for (const page of listTrainingDocSummaries()) {
      const content = getTrainingDoc(page.locale, page.slug);
      expect(content).not.toBeNull();
      if (!content) continue;
      expect(content.title.length).toBeGreaterThan(0);
      expect(content.doc_type.startsWith("training-")).toBe(true);
      expect(content.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(content.body.length).toBeGreaterThan(0);
      expect(content.body).not.toMatch(/^---\n/);
      expect(content.body).not.toMatch(/^#\s+/);
      // No dead relative markdown links remain after projection.
      for (const match of content.body.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
        const target = match[1];
        expect(
          target.startsWith("/") || target.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(target),
          `${page.locale}/${page.slug} left relative link ${target}`,
        ).toBe(true);
      }
    }
  });

  test("runtime lookups are own-property key-set only and locale links follow slug availability", () => {
    expect(getTrainingDoc("ko", "setup")?.slug).toBe("setup");
    expect(getTrainingDoc("ko", "scenarios/brownfield")?.slug).toBe("scenarios/brownfield");
    expect(getTrainingDoc("fr", "setup")).toBeNull();
    expect(getTrainingDoc("ko", "__proto__")).toBeNull();
    expect(getTrainingDoc("__proto__", "setup")).toBeNull();
    expect(getTrainingDoc("ko", "constructor")).toBeNull();
    expect(trainingDocHref("ko", "scenarios/brownfield")).toBe("/wiki/training/ko/scenarios/brownfield");
    expect(trainingDocLocaleLinks("setup").map((l) => l.locale)).toEqual(["ko", "en", "ja"]);
    expect(trainingDocLocaleLinks("overview").map((l) => l.locale)).toEqual(["en"]);
    expect(normalizeTrainingSlug(["scenarios", "brownfield"])).toBe("scenarios/brownfield");
    expect(normalizeTrainingSlug(["%73etup"])).toBe("setup");
    expect(normalizeTrainingSlug(["%zz"])).toBe("%zz");
    expect(resolveTrainingDocLocale("ja")).toBe("ja");
    expect(resolveTrainingDocLocale("fr")).toBe("ko");
    expect(resolveTrainingDocLocale("en", "overview")).toBe("en");
    expect(resolveTrainingDocLocale("ko", "overview")).toBe("en");
  });
});
