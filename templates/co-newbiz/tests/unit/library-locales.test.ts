// Registry-driven `/library` locale filter + counterpart toggles
// (multilingual coverage design 2026-12-19 §9.4): the filter lists `all` plus
// every non-retired registry locale (ko/en/ja) with catalog label keys, and
// the counterpart graph resolves all locale versions through frontmatter
// `counterpart:` edges — no hardcoded ko/en branches. Also guards the Japanese
// counterparts (manuals, runbooks and guidelines) and their registry/projection wiring.
import { describe, expect, test } from "bun:test";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { localeEntries } from "../../app/web-next/i18n/config.ts";
import { getLibraryCounterparts, getLibraryDoc, listLibrary } from "../../app/web-next/lib/library.ts";
import { counterpartViewLabel, libraryLocaleOptions } from "../../app/web-next/lib/library-locales.ts";

const ROOT = join(import.meta.dirname, "../..");
const MANUAL_BASES = [
  "admin-manual",
  "operations-manual",
  "business-manual",
  "mcp-user-guide",
  "mcp-admin-guide",
  "archive-manual",
  "training-instance-manual",
] as const;
const RUNBOOK_BASES = [
  "rag-host-scheduler",
  "scheduler",
  "beta-series-collection",
  "gate-integrity-enforce-flip",
  "legacy-record-reconfirmation",
  "deployment",
  "backup-restore",
  "deal-deletion-playbook",
  "training-environment",
] as const;
const GUIDELINE_BASES = [
  "evidence-file-policy",
  "expert-interview-conduct",
  "proxy-chain-hop-classification",
  "number-format",
] as const;
const JA_RUNBOOK_IDS: Record<(typeof RUNBOOK_BASES)[number], string> = {
  "rag-host-scheduler": "rb-rag-host-scheduler-ja",
  scheduler: "rb-scheduler-ja",
  "beta-series-collection": "rb-beta-series-ja",
  "gate-integrity-enforce-flip": "rb-gate-integrity-enforce-flip-ja",
  "legacy-record-reconfirmation": "rb-legacy-reconfirmation-ja",
  deployment: "rb-deployment-ja",
  "backup-restore": "rb-backup-restore-ja",
  "deal-deletion-playbook": "rb-deal-deletion-ja",
  "training-environment": "rb-training-environment-ja",
};
const JA_GUIDELINE_IDS: Record<(typeof GUIDELINE_BASES)[number], string> = {
  "evidence-file-policy": "gdl-evidence-file-policy-ja",
  "expert-interview-conduct": "gdl-expert-interview-conduct-ja",
  "proxy-chain-hop-classification": "gdl-proxy-chain-hop-classification-ja",
  "number-format": "gdl-number-format-ja",
};
const JA_DOC_FILES = [
  ...MANUAL_BASES.map((base) => `docs/manuals/${base}_ja.md`),
  ...RUNBOOK_BASES.map((base) => `docs/runbooks/${base}_ja.md`),
  ...GUIDELINE_BASES.map((base) => `docs/guidelines/${base}_ja.md`),
];

function catalog(locale: "ko" | "en" | "ja"): Record<string, unknown> {
  return JSON.parse(readFileSync(join(ROOT, "app/web-next/locales", `${locale}.json`), "utf8")) as Record<
    string,
    unknown
  >;
}

function libraryKey(cat: Record<string, unknown>, key: string): unknown {
  return `pages.library.${key}`
    .split(".")
    .reduce<unknown>(
      (acc, seg) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[seg] : undefined),
      cat,
    );
}

describe("library filter is registry-driven (3 locales)", () => {
  test("options are all + every non-retired registry locale in registry order", () => {
    const expected = ["all", ...localeEntries.filter((entry) => entry.status !== "retired").map((entry) => entry.code)];
    expect(libraryLocaleOptions().map((option) => option.value)).toEqual(expected);
    expect(expected).toEqual(["all", "ko", "en", "ja"]);
  });

  test("every filter label key exists in both ko and en catalogs", () => {
    const ko = catalog("ko");
    const en = catalog("en");
    for (const option of libraryLocaleOptions()) {
      expect(typeof libraryKey(ko, option.key), `ko pages.library.${option.key}`).toBe("string");
      expect(typeof libraryKey(en, option.key), `en pages.library.${option.key}`).toBe("string");
    }
  });

  test("the localized empty-state key exists in every registry locale catalog", () => {
    for (const locale of ["ko", "en", "ja"] as const) {
      expect(typeof libraryKey(catalog(locale), "emptyDocs"), `${locale} pages.library.emptyDocs`).toBe("string");
    }
  });

  test("filtering the library projection by ja returns all translated manuals, runbooks and guidelines", () => {
    const jaDocs = listLibrary().filter((doc) => doc.lang === "ja");
    const jaFiles = new Set(jaDocs.map((doc) => doc.file));
    for (const file of JA_DOC_FILES) expect(jaFiles.has(file), file).toBe(true);
  });

  test("every library document family has a Japanese counterpart", () => {
    const docs = listLibrary();
    const missing = docs
      .filter((doc) => doc.lang !== "ja")
      .filter((doc) => ![doc, ...getLibraryCounterparts(doc.id)].some((d) => d.lang === "ja"))
      .map((doc) => doc.id);
    expect(missing).toEqual([]);
  });
});

describe("counterpart toggles resolve all locale versions", () => {
  test("view-in labels use catalog keys present in ko and en for each locale", () => {
    const ko = catalog("ko");
    const en = catalog("en");
    expect(counterpartViewLabel("ko")).toEqual({ key: "viewInKorean", fallback: "한국어" });
    expect(counterpartViewLabel("en")).toEqual({ key: "viewInEnglish", fallback: "English" });
    expect(counterpartViewLabel("ja")).toEqual({ key: "viewInJapanese", fallback: "日本語" });
    for (const lang of ["ko", "en", "ja"]) {
      const { key } = counterpartViewLabel(lang);
      expect(typeof libraryKey(ko, key), `ko pages.library.${key}`).toBe("string");
      expect(typeof libraryKey(en, key), `en pages.library.${key}`).toBe("string");
    }
  });

  test("en/ko/ja manuals form one counterpart family", () => {
    const en = getLibraryCounterparts("man-admin-manual");
    expect(en.map((doc) => doc.id).sort()).toEqual(["man-admin-manual_ja", "man-admin-manual_ko"]);
    expect(en.map((doc) => doc.lang)).toEqual(["ko", "ja"]);

    const ko = getLibraryCounterparts("man-admin-manual_ko");
    expect(ko.map((doc) => doc.id).sort()).toEqual(["man-admin-manual", "man-admin-manual_ja"]);

    const ja = getLibraryCounterparts("man-admin-manual_ja");
    expect(ja.map((doc) => doc.id).sort()).toEqual(["man-admin-manual", "man-admin-manual_ko"]);
  });

  test("archive manual uses the existing hyphenated ko id and still links all three", () => {
    const ja = getLibraryCounterparts("man-archive-manual-ja");
    expect(ja.map((doc) => doc.id).sort()).toEqual(["man-archive-manual", "man-archive-manual-ko"]);
    const ko = getLibraryCounterparts("man-archive-manual-ko");
    expect(ko.map((doc) => doc.id).sort()).toEqual(["man-archive-manual", "man-archive-manual-ja"]);
  });

  test("policy addendum links all three locales and an en-only reference keeps a single ja counterpart", () => {
    const en = getLibraryCounterparts("pol-entities-ent-a-addendum");
    expect(en.map((doc) => doc.id).sort()).toEqual([
      "pol-entities-ent-a-addendum-ja",
      "pol-entities-ent-a-addendum_ko",
    ]);
    const twoLocale = getLibraryCounterparts("ref-agents-workflows");
    expect(twoLocale.map((doc) => doc.id)).toEqual(["ref-agents-workflows-ja"]);
    expect(getLibraryCounterparts("unknown-doc")).toEqual([]);
  });
});

describe("Japanese manual counterparts and metadata", () => {
  test("all seven ja manuals exist with lang: ja and counterpart pointing to the en source", () => {
    const registry = readFileSync(join(ROOT, "docs/runbooks/registry.yaml"), "utf8");
    for (const base of MANUAL_BASES) {
      const file = `docs/manuals/${base}_ja.md`;
      const abs = join(ROOT, file);
      expect(existsSync(abs), file).toBe(true);
      const content = readFileSync(abs, "utf8");
      expect(content).toMatch(/^---\n[\s\S]*^lang: ja$/m);
      expect(content).toMatch(new RegExp(`^counterpart: ${base}\\.md$`, "m"));
      expect(registry).toContain(`ja: ${file}`);
      const doc = getLibraryDoc(base === "archive-manual" ? "man-archive-manual-ja" : `man-${base}_ja`);
      expect(doc, `${base} projection entry`).not.toBeNull();
      expect(doc?.lang).toBe("ja");
      expect(doc?.content).toContain(`counterpart: ${base}.md`);
    }
  });

  test("all ja runbooks and guidelines exist with lang: ja and counterpart pointing to the en source", () => {
    const registry = readFileSync(join(ROOT, "docs/runbooks/registry.yaml"), "utf8");
    const entries = [
      ...RUNBOOK_BASES.map((base) => ({
        dir: "runbooks",
        base,
        id: JA_RUNBOOK_IDS[base],
      })),
      ...GUIDELINE_BASES.map((base) => ({
        dir: "guidelines",
        base,
        id: JA_GUIDELINE_IDS[base],
      })),
    ];
    for (const { dir, base, id } of entries) {
      const file = `docs/${dir}/${base}_ja.md`;
      const abs = join(ROOT, file);
      expect(existsSync(abs), file).toBe(true);
      const content = readFileSync(abs, "utf8");
      expect(content).toMatch(/^---\n[\s\S]*^lang: ja$/m);
      expect(content).toMatch(new RegExp(`^counterpart: ${base}\\.md$`, "m"));
      expect(registry).toContain(`ja: ${file}`);
      const doc = getLibraryDoc(id);
      expect(doc, `${base} projection entry`).not.toBeNull();
      expect(doc?.lang).toBe("ja");
      expect(doc?.content).toContain(`counterpart: ${base}.md`);
    }
  });
});
