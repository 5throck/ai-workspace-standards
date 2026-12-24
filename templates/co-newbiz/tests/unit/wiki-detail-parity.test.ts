// @version 1.0.0
/**
 * Wiki detail floor / no-regression gate (training demo scenarios design
 * 2026-12-19 §12.6): docs/wiki/_baseline/ko-baseline.json is the structural
 * floor for the wiki. Existing ko pages must preserve headings/anchors,
 * tables, callouts, code blocks, checklists, FAQ/troubleshooting entries,
 * links and capture coverage; reductions require a recorded owner-approved
 * entry in docs/wiki/_baseline/deprecations.json. Line counts are warning-only
 * for ko-vs-ko. Any en/ja locale page that exists is checked structurally
 * against the baseline counterpart.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseFrontmatter } from "../../scripts/co-newbiz/sync-wiki-projection.ts";
import {
  analyzeWikiTree,
  applyDeprecations,
  comparePageMetrics,
  loadCaptureManifest,
  loadDeprecations,
  validateDeprecationLedger,
  type WikiBaseline,
  type WikiPageMetrics,
} from "../../scripts/co-newbiz/wiki-baseline.ts";

const ROOT = join(import.meta.dirname, "../..");
const WIKI_ROOT = join(ROOT, "docs", "wiki");
const KO_DIR = join(WIKI_ROOT, "ko");
const BASELINE_PATH = join(WIKI_ROOT, "_baseline", "ko-baseline.json");
const LOCALE_DIRS = readdirSync(WIKI_ROOT).filter(
  (name) => !name.startsWith("_") && statSync(join(WIKI_ROOT, name)).isDirectory(),
);

const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf-8")) as WikiBaseline;

function baselinePageId(slug: string): string {
  const fm = baseline.pages[slug]?.frontmatter ?? {};
  return typeof fm.id === "string" && fm.id.trim() !== "" ? fm.id : slug;
}

describe("wiki structural baseline artifact", () => {
  test("captures the current ko inventory (37 pages, 89 images, 91 capture entries)", () => {
    expect(baseline.version).toBe(1);
    expect(baseline.pageCount).toBe(37);
    expect(Object.keys(baseline.pages).length).toBe(37);
    expect(baseline.imageCount).toBe(89);
    expect(baseline.captureEntryCount).toBe(91);
    expect(baseline.captures.images.length).toBe(89);
    expect(baseline.captures.entries.length).toBe(91);
    for (const entry of baseline.captures.entries) {
      expect(entry.id.length).toBeGreaterThan(0);
      expect(entry.file.endsWith(".png")).toBe(true);
      expect(typeof entry.page).toBe("string");
      expect(typeof entry.caption).toBe("string");
    }
  });

  test("every baseline page records the required structural metrics", () => {
    const required = [
      "headings",
      "anchors",
      "tables",
      "callouts",
      "codeBlocks",
      "checklistItems",
      "faqItems",
      "troubleshootingItems",
      "changeHistoryEntries",
      "manualLinks",
      "captureIds",
    ] as const;
    for (const [slug, page] of Object.entries(baseline.pages)) {
      for (const key of required) {
        expect(page[key], `${slug}.${key}`).toBeDefined();
      }
      expect(page.headings.length).toBeGreaterThan(0);
      expect(page.anchors.length).toBe(page.headings.length);
    }
    // Spot checks of the distinctive baseline pages.
    expect(baseline.pages["80-자주-묻는-질문"].faqItems).toBe(37);
    expect(baseline.pages["81-문제-해결"].troubleshootingItems).toBe(22);
    expect(baseline.pages["82-변경-이력"].changeHistoryEntries).toBeGreaterThan(0);
    expect(baseline.pages["Home"].manualLinks.length).toBeGreaterThan(0);
  });

  test("deprecations ledger is present and structurally valid", () => {
    expect(existsSync(join(WIKI_ROOT, "_baseline", "deprecations.json"))).toBe(true);
    expect(validateDeprecationLedger(loadDeprecations())).toEqual([]);
  });
});

describe("wiki detail parity gate (ko master)", () => {
  test("current ko tree has zero open structural regressions against the baseline", () => {
    const current = analyzeWikiTree(KO_DIR);
    const ledger = loadDeprecations();
    const findings = [];
    const warnings = [];
    for (const [slug, basePage] of Object.entries(baseline.pages)) {
      const curPage = current[slug];
      if (!curPage) {
        findings.push({ page: slug, metric: "page", baseline: slug, current: null, message: "page missing" });
        continue;
      }
      const result = comparePageMetrics(slug, basePage, curPage, { sameLocale: true });
      findings.push(...result.findings);
      warnings.push(...result.warnings);
    }
    const { open, deprecated } = applyDeprecations(findings, ledger);
    expect(open, open.map((f) => `${f.page}: ${f.metric} — ${f.message}`).join("\n")).toEqual([]);
    expect(deprecated).toEqual([]);
    // Line counts are warning-only; never fail here.
    expect(Array.isArray(warnings)).toBe(true);
  });

  test("every baseline capture id remains reachable in the capture manifest", () => {
    const manifest = loadCaptureManifest(KO_DIR);
    const currentById = new Map((manifest.captures ?? []).map((entry) => [entry.id, entry]));
    const ledger = loadDeprecations();
    for (const entry of baseline.captures.entries) {
      const current = currentById.get(entry.id);
      const deprecated = ledger.entries.some(
        (d) => (d.page === "*" || d.page === "captures") && d.metric === `capture:${entry.id}`,
      );
      if (!current) {
        expect(deprecated, `capture ${entry.id} missing from capture-manifest.json without deprecation`).toBe(true);
        continue;
      }
      if (current.skip) continue; // documented skip — capture intentionally not produced
      expect(existsSync(join(KO_DIR, "images", current.file)), `image for capture ${entry.id} missing`).toBe(true);
    }
  });

  test("baseline pages without an explicit deprecation fail when removed", () => {
    const ledger = loadDeprecations();
    const missingFinding = {
      page: "Home",
      metric: "page",
      baseline: "Home",
      current: null,
      message: "page missing",
    };
    const result = applyDeprecations([missingFinding], ledger);
    expect(result.open).toHaveLength(1);
    const approved = {
      version: 1,
      entries: [
        {
          page: "Home",
          metric: "page",
          reason: "owner-approved merge into Home v2",
          approved_by: "owner",
          date: "2026-12-20",
          successor: "Home",
        },
      ],
    };
    expect(applyDeprecations([missingFinding], approved).open).toEqual([]);
    expect(
      validateDeprecationLedger({
        version: 1,
        entries: [{ page: "Home", metric: "page", reason: "", approved_by: "", date: "x" }],
      }).length,
    ).toBeGreaterThan(0);
  });
});

describe("wiki detail parity gate (new locale pages)", () => {
  for (const locale of LOCALE_DIRS) {
    if (locale === "ko") continue;
    test(`${locale} tree pages do not fall below the ko structural baseline`, () => {
      const current = analyzeWikiTree(join(WIKI_ROOT, locale), KO_DIR);
      const ledger = loadDeprecations();
      const findings = [];
      for (const page of Object.values(current)) {
        const counterpart = typeof page.frontmatter.counterpart === "string" ? page.frontmatter.counterpart.trim() : "";
        const id = typeof page.frontmatter.id === "string" ? page.frontmatter.id.trim() : page.slug;
        const matchedSlug = Object.keys(baseline.pages).find(
          (slug) => slug === page.slug || baselinePageId(slug) === counterpart || baselinePageId(slug) === id,
        );
        if (!matchedSlug) continue; // additive training/wiki pages are not baseline regressions
        const result = comparePageMetrics(page.slug, baseline.pages[matchedSlug], page, { sameLocale: false });
        findings.push(...result.findings);
      }
      const { open } = applyDeprecations(findings, ledger);
      expect(open, open.map((f) => `${f.page}: ${f.metric} — ${f.message}`).join("\n")).toEqual([]);
    });
  }
});

function markdownBulletCount(raw: string): number {
  let count = 0;
  let fence: string | null = null;
  for (const line of parseFrontmatter(raw).body.split("\n")) {
    const mark = line.match(/^ {0,3}(```+|~~~+)/);
    if (mark) {
      if (fence === null) fence = mark[1][0];
      else if (mark[1][0] === fence) fence = null;
      continue;
    }
    if (fence !== null) continue;
    if (/^\s*[-*]\s+/.test(line)) count += 1;
  }
  return count;
}

describe("new locale pages keep every Markdown bullet of the ko counterpart", () => {
  for (const locale of LOCALE_DIRS) {
    if (locale === "ko") continue;
    test(`${locale} pages do not drop list items relative to ko`, () => {
      const drops: string[] = [];
      for (const [slug, metrics] of Object.entries(baseline.pages)) {
        const fm = metrics.frontmatter ?? {};
        const id = typeof fm.id === "string" && fm.id.trim() !== "" ? fm.id.trim() : slug;
        const localePath = join(WIKI_ROOT, locale, `${id}.md`);
        const koPath = join(WIKI_ROOT, "ko", `${slug}.md`);
        if (!existsSync(localePath) || !existsSync(koPath)) continue;
        const koBullets = markdownBulletCount(readFileSync(koPath, "utf-8"));
        const localeBullets = markdownBulletCount(readFileSync(localePath, "utf-8"));
        if (localeBullets < koBullets) drops.push(`${id}: ko=${koBullets} ${locale}=${localeBullets}`);
      }
      expect(drops).toEqual([]);
    });
  }
});

describe("structural comparator unit behaviour", () => {
  const base = baseline.pages["53-브라운필드-S9-실사"] as WikiPageMetrics;
  const clone = (): WikiPageMetrics => JSON.parse(JSON.stringify(base)) as WikiPageMetrics;

  test("line count drop is a warning only (ko-vs-ko)", () => {
    const cur = clone();
    cur.lineCount = Math.max(1, base.lineCount - 50);
    const result = comparePageMetrics("53", base, cur, { sameLocale: true });
    expect(result.findings).toEqual([]);
    expect(result.warnings.some((w) => w.metric === "lineCount")).toBe(true);
  });

  test("removing a heading, table, callout or checklist entry is a finding", () => {
    const cur = clone();
    cur.headings = cur.headings.filter((_h, i) => i !== cur.headings.length - 1);
    cur.anchors = cur.anchors.slice(0, -1);
    cur.tables = cur.tables.slice(0, -1);
    const kinds = Object.keys(cur.callouts);
    if (kinds.length > 0) cur.callouts[kinds[0]] = 0;
    const result = comparePageMetrics("53", base, cur, { sameLocale: true });
    expect(result.findings.some((f) => f.metric === "heading")).toBe(true);
    expect(result.findings.some((f) => f.metric === "table")).toBe(true);
    expect(result.findings.some((f) => f.metric.startsWith("callout:"))).toBe(true);
    const withChecklist = baseline.pages["01-시작하기"] as WikiPageMetrics;
    const reducedChecklist = JSON.parse(JSON.stringify(withChecklist)) as WikiPageMetrics;
    reducedChecklist.checklistItems = Math.max(0, withChecklist.checklistItems - 1);
    const checklistResult = comparePageMetrics("01", withChecklist, reducedChecklist, { sameLocale: true });
    expect(checklistResult.findings.some((f) => f.metric === "checklistItems")).toBe(true);
  });

  test("cross-locale comparison ignores translated heading text but enforces counts and coverage", () => {
    const cur = clone();
    cur.headings = cur.headings.map((h) => ({ ...h, text: "Translated heading", anchor: `translated-${h.level}` }));
    cur.anchors = cur.headings.map((h) => h.anchor);
    cur.title = "Translated title";
    const result = comparePageMetrics("53-en", base, cur, { sameLocale: false });
    expect(result.findings.filter((f) => f.metric.startsWith("heading") || f.metric === "anchors")).toEqual([]);
    cur.callouts = {};
    if (Object.keys(base.callouts).length > 0) {
      expect(
        comparePageMetrics("53-en", base, cur, { sameLocale: false }).findings.some((f) =>
          f.metric.startsWith("callout:"),
        ),
      ).toBe(true);
    }
  });
});
