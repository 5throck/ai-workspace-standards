// @version 2.0.0
/**
 * check-wiki-nav.ts unit tests (locale-parameterized checker: multilingual
 * coverage design 2026-12-19 §9.2). Two axes:
 *  1. Pure helpers and fixture wiki — chain derivation (R1–R5), nav row
 *     parsing/symmetry, label=slug, last-line rule, prose gates, per-type H2
 *     checks. The fixture uses English tokens to prove nothing is hardcoded to
 *     Korean.
 *  2. Real wiki regression lock — every locale tree under docs/wiki/<locale>
 *     passed through runChecks with its own _nav-spec.json must have zero
 *     findings.
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checkH2Vocabulary,
  deriveChainFromSidebar,
  findDateViolations,
  findEmDashViolations,
  h2Sections,
  loadNavSpec,
  pageType,
  parseNavRow,
  runChecks,
  type NavSpec,
} from "../../scripts/co-newbiz/check-wiki-nav.ts";

const ROOT = join(import.meta.dirname, "../..");

const FIXTURE_SPEC: NavSpec = {
  version: 1,
  locale: "en",
  home: "Home",
  navTokens: { prev: "Previous", next: "Next", first: "First" },
  laneGroupTitles: ["Greenfield track", "Brownfield track"],
  forbidProseEmDashes: true,
  forbidCalendarDatesInBody: true,
  dateExemptPrefixes: ["82-"],
  pageTypes: {
    "how-to": {
      required: ["Why this stage", "Steps", "Check the result", "Common mistakes", "Check yourself", "Key takeaways"],
      slotted: "Known discrepancies",
      slotBetween: ["Common mistakes", "Check yourself"],
    },
    narrative: { required: ["Key takeaways"] },
    practice: { required: ["Wrap-up"] },
    reference: { required: [] },
  },
};

const FIXTURE_SIDEBAR = `**[Home](Home.md)**

**0. Start**
- [01 Start](01-start.md)

**1. Greenfield track**
- [10 Green](10-green.md)
- [90 Checklist](90-checklist.md)

**2. Brownfield track**
- [11 Brown](11-brown.md)
- [91 Checklist](91-checklist.md)

**3. Help**
- [81 Help](81-help.md)
`;

const fm = (docType: string) => `---
doc_type: ${docType}
verified_on: 2026-01-01
lang: en
---
`;

const FIXTURE_PAGES: Record<string, string> = {
  "Home.md": `${fm("overview")}# Home\n\n## Key takeaways\n\n- Starting point of the journey.\n\nNext: [01-start](01-start.md)\n`,
  "01-start.md": `${fm("practice")}# Start\n\n## Wrap-up\n\n- Read the journey map.\n\nPrevious: [Home](Home.md) | Next: [10-green](10-green.md) · [11-brown](11-brown.md)\n`,
  "10-green.md": `${fm("narrative")}# Greenfield track\n\n## Key takeaways\n\n- The map of the track.\n\nPrevious: [01-start](01-start.md) | Next: [90-checklist](90-checklist.md)\n`,
  "90-checklist.md": `${fm("practice")}# Checklist\n\n## Wrap-up\n\n- Walked through it.\n\nPrevious: [10-green](10-green.md) | Next: [81-help](81-help.md)\n`,
  "11-brown.md": `${fm("narrative")}# Brownfield track\n\n## Key takeaways\n\n- The map of the track.\n\nPrevious: [01-start](01-start.md) | Next: [91-checklist](91-checklist.md)\n`,
  "91-checklist.md": `${fm("practice")}# Checklist\n\n## Wrap-up\n\n- Walked through it.\n\nPrevious: [11-brown](11-brown.md) | Next: [81-help](81-help.md)\n`,
  "81-help.md": `${fm("reference")}# Troubleshooting\n\n| Symptom | Action |\n|---|---|\n| Error | Record it |\n\nPrevious: [90-checklist](90-checklist.md) · [91-checklist](91-checklist.md) | First: [Home](Home.md)\n`,
};

function buildFixtureWiki(pages: Record<string, string> = {}): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "wiki-nav-fixture-"));
  writeFileSync(join(dir, "_Sidebar.md"), FIXTURE_SIDEBAR);
  writeFileSync(join(dir, "_nav-spec.json"), JSON.stringify(FIXTURE_SPEC, null, 2));
  for (const [name, content] of Object.entries({ ...FIXTURE_PAGES, ...pages })) {
    writeFileSync(join(dir, name), content);
  }
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

describe("pageType — numeric prefix classification (locale-independent)", () => {
  test("classifies how-to, narrative, practice, reference and unknown", () => {
    expect(pageType("Home")).toBe("narrative");
    expect(pageType("20-common-s1-market-analysis")).toBe("how-to");
    expect(pageType("31-common-s9-dd")).toBe("how-to");
    expect(pageType("53-brownfield-s9-dd")).toBe("how-to");
    expect(pageType("10-greenfield-journey")).toBe("narrative");
    expect(pageType("01-getting-started")).toBe("practice");
    expect(pageType("90-walkthrough-checklist-greenfield")).toBe("practice");
    expect(pageType("82-change-history")).toBe("reference");
    expect(pageType("misc")).toBeNull();
  });
});

describe("parseNavRow — locale tokens", () => {
  test("parses English and Japanese token rows", () => {
    const en = parseNavRow("Previous: [Home](Home.md) | Next: [01-start](01-start.md) · [02-two](02-two.md)", {
      prev: "Previous",
      next: "Next",
      first: "First",
    });
    expect(en?.segments.map((s) => s.kind)).toEqual(["prev", "next"]);
    expect(en?.segments[1].links.map((l) => l.label)).toEqual(["01-start", "02-two"]);
    const ja = parseNavRow("前へ: [Home](Home.md) | 次へ: [01-start](01-start.md)", {
      prev: "前へ",
      next: "次へ",
      first: "最初",
    });
    expect(ja?.segments.map((s) => s.kind)).toEqual(["prev", "next"]);
    expect(parseNavRow("이전: [Home](Home.md)", { prev: "Previous", next: "Next", first: "First" })).toBeNull();
  });
});

describe("deriveChainFromSidebar — derives the chain from the sidebar and spec", () => {
  test("fixture sidebar: fork, join and end are all derived", () => {
    const slugs = new Set(Object.keys(FIXTURE_PAGES).map((f) => f.replace(/\.md$/, "")));
    const chain = deriveChainFromSidebar(FIXTURE_SIDEBAR, slugs, FIXTURE_SPEC);
    expect(chain.errors).toEqual([]);
    expect(chain.order).toEqual([
      "Home",
      "01-start",
      "10-green",
      "90-checklist",
      "11-brown",
      "91-checklist",
      "81-help",
    ]);
    expect(chain.expect.get("01-start")).toMatchObject({ prev: ["Home"], next: ["10-green", "11-brown"] });
    expect(chain.expect.get("10-green")).toMatchObject({ prev: ["01-start"], next: ["90-checklist"], first: null });
    expect(chain.expect.get("90-checklist")).toMatchObject({ prev: ["10-green"], next: ["81-help"] });
    expect(chain.expect.get("11-brown")).toMatchObject({ prev: ["01-start"], next: ["91-checklist"] });
    expect(chain.expect.get("91-checklist")).toMatchObject({ prev: ["11-brown"], next: ["81-help"] });
    expect(chain.expect.get("81-help")).toMatchObject({
      prev: ["90-checklist", "91-checklist"],
      next: [],
      first: "Home",
    });
    expect(chain.expect.get("Home")).toMatchObject({ prev: [], next: ["01-start"], first: null });
  });

  test("real ko sidebar with its spec reproduces the fork/join/end anchors", () => {
    const wikiDir = join(ROOT, "docs", "wiki", "ko");
    const slugs = new Set(
      readdirSync(wikiDir)
        .filter((f) => f.endsWith(".md"))
        .map((f) => f.replace(/\.md$/, "")),
    );
    const spec = loadNavSpec(wikiDir);
    const chain = deriveChainFromSidebar(readFileSync(join(wikiDir, "_Sidebar.md"), "utf-8"), slugs, spec);
    expect(chain.errors).toEqual([]);
    expect(chain.order).toHaveLength(42);
    expect(chain.order[0]).toBe("Home");
    expect(chain.order.at(-1)).toBe("99-훈련-설정-안내");
    expect(chain.expect.get("23-공통-S4-진출방식-결정")?.next).toEqual(["10-그린필드-여정", "11-브라운필드-여정"]);
    expect(chain.expect.get("30-공통-S8-사업성-분석")?.prev).toEqual([
      "45-그린필드-S12-사후-관리",
      "56-브라운필드-S12-통합-PMI",
    ]);
    const last = chain.expect.get("99-훈련-설정-안내");
    expect(last?.next).toEqual([]);
    expect(last?.first).toBe("Home");
    expect(chain.expect.get("91-따라하기-점검표-브라운필드")?.next).toEqual(["95-훈련-시작하기"]);
  });

  test("removing a lane anchor group is reported as an error, not a silent pass", () => {
    const broken = FIXTURE_SIDEBAR.replace("2. Brownfield track", "2. Other track");
    const slugs = new Set(Object.keys(FIXTURE_PAGES).map((f) => f.replace(/\.md$/, "")));
    const chain = deriveChainFromSidebar(broken, slugs, FIXTURE_SPEC);
    expect(chain.errors.some((e) => e.includes("lane anchor group not found"))).toBe(true);
  });
});

describe("runChecks — fixture wiki", () => {
  test("a compliant fixture has zero findings", () => {
    const { dir, cleanup } = buildFixtureWiki();
    try {
      expect(runChecks(dir, "wiki-fixture")).toEqual([]);
    } finally {
      cleanup();
    }
  });

  test("R5 symmetry catches a one-sided edge in both directions", () => {
    const { dir, cleanup } = buildFixtureWiki({
      "90-checklist.md": `${fm("practice")}# Checklist\n\n## Wrap-up\n\n- done\n\nPrevious: [11-brown](11-brown.md) | Next: [81-help](81-help.md)\n`,
    });
    try {
      const findings = runChecks(dir, "wiki-fixture");
      expect(findings.some((f) => f.includes("R5 symmetry violation") && f.includes("10-green"))).toBe(true);
      expect(findings.some((f) => f.includes("R5 symmetry violation") && f.includes("90-checklist"))).toBe(true);
    } finally {
      cleanup();
    }
  });

  test("nav label must equal its target slug", () => {
    const { dir, cleanup } = buildFixtureWiki({
      "01-start.md": `${fm("practice")}# Start\n\n## Wrap-up\n\n- done\n\nPrevious: [Go home](Home.md) | Next: [10-green](10-green.md) · [11-brown](11-brown.md)\n`,
    });
    try {
      const findings = runChecks(dir, "wiki-fixture");
      expect(findings.some((f) => f.includes("label must equal its target slug") && f.includes('"Go home"'))).toBe(
        true,
      );
    } finally {
      cleanup();
    }
  });

  test("nav row must be the last non-empty line", () => {
    const { dir, cleanup } = buildFixtureWiki({
      "81-help.md": `${fm("reference")}# Help\n\nPrevious: [90-checklist](90-checklist.md) · [91-checklist](91-checklist.md) | First: [Home](Home.md)\n\nTrailing paragraph.\n`,
    });
    try {
      const findings = runChecks(dir, "wiki-fixture");
      expect(findings.some((f) => f.includes("last non-empty line"))).toBe(true);
    } finally {
      cleanup();
    }
  });

  test("missing nav row is reported", () => {
    const { dir, cleanup } = buildFixtureWiki({
      "81-help.md": `${fm("reference")}# Help\n\nNo nav row here.\n`,
    });
    try {
      const findings = runChecks(dir, "wiki-fixture");
      expect(findings.some((f) => f.includes("missing nav row"))).toBe(true);
    } finally {
      cleanup();
    }
  });
});

describe("prose gates — em dash and dates", () => {
  test("em dash outside backticks is a violation; backticked values and fences are exempt", () => {
    const body = [
      "A clean sentence.",
      "A — dashed sentence.", // violation
      "`Greenfield — own entry`", // exempt
      "```text",
      "setup — five steps",
      "```",
      "Another — dash.", // second violation
    ].join("\n");
    const vs = findEmDashViolations(body);
    expect(vs).toHaveLength(2);
    expect(vs[0]).toMatchObject({ lineNo: 2, rule: "E1" });
    expect(vs[1]).toMatchObject({ lineNo: 7 });
  });

  test("dates in body prose are violations; backticked values are exempt", () => {
    const body = [
      "Date 2026-10-23 in prose.",
      "Mention 2026-10.",
      "Korean 2026년 mention.",
      "Input `2026-Q4` and screen `2026`.",
    ].join("\n");
    const vs = findDateViolations(body);
    expect(vs).toHaveLength(3);
    expect(vs[0]).toMatchObject({ lineNo: 1, rule: "D1" });
    expect(vs.map((v) => v.lineNo)).toEqual([1, 2, 3]);
  });
});

describe("checkH2Vocabulary — per-type required sections from the spec", () => {
  const at = (bodyLine: number) => `body:${bodyLine}`;
  const fullBody = (slot: "ok" | "late" | "none") => {
    const slotted = slot === "none" ? "" : "\n## Known discrepancies\n\n- D-01\n";
    return [
      "# Title",
      "**Purpose:** one line.",
      "",
      "## Why this stage",
      "The question in the journey.",
      "",
      "## Steps",
      "1. Read the card.",
      "",
      "## Check the result",
      "- Stays in the list.",
      "",
      "## Common mistakes",
      "- Treating a recommendation as a decision.",
      slot === "late" ? "" : slotted,
      "## Check yourself",
      "Confirm read-only.",
      slot === "late" ? "\n## Known discrepancies\n\n- D-01\n" : "",
      "## Key takeaways",
      "- Three-line summary.",
    ].join("\n");
  };

  test("ordered how-to page with slotted section has no findings", () => {
    expect(checkH2Vocabulary("20-test", "how-to", h2Sections(fullBody("ok")), at, FIXTURE_SPEC)).toEqual([]);
  });

  test("slotted section after Check yourself is a slot violation", () => {
    const findings = checkH2Vocabulary("20-test", "how-to", h2Sections(fullBody("late")), at, FIXTURE_SPEC);
    expect(findings.some((f) => f.includes("Known discrepancies") && f.includes("must appear between"))).toBe(true);
  });

  test("missing required section names the section", () => {
    const body = [
      "## Why this stage",
      "## Steps",
      "## Check the result",
      "## Common mistakes",
      "## Key takeaways",
    ].join("\n");
    const findings = checkH2Vocabulary("20-test", "how-to", h2Sections(body), at, FIXTURE_SPEC);
    expect(findings.some((f) => f.includes('required H2 section "Check yourself"'))).toBe(true);
  });

  test("out-of-order required sections are reported", () => {
    const body = [
      "## Steps",
      "## Why this stage",
      "## Check the result",
      "## Common mistakes",
      "## Check yourself",
      "## Key takeaways",
    ].join("\n");
    const findings = checkH2Vocabulary("20-test", "how-to", h2Sections(body), at, FIXTURE_SPEC);
    expect(findings.some((f) => f.includes("out of order"))).toBe(true);
  });

  test("reference pages have no required H2 vocabulary", () => {
    expect(checkH2Vocabulary("81-test", "reference", h2Sections("## Symptom guide\n"), at, FIXTURE_SPEC)).toEqual([]);
  });
});

describe("real wiki trees regression lock", () => {
  const locales = readdirSync(join(ROOT, "docs", "wiki")).filter(
    (name) =>
      !name.startsWith("_") && readFileSync(join(ROOT, "docs", "wiki", name, "_nav-spec.json"), "utf-8").length > 0,
  );
  for (const locale of locales) {
    test(`${locale}: zero findings (chain, symmetry, label=slug, H2, prose gates)`, () => {
      const wikiDir = join(ROOT, "docs", "wiki", locale);
      const findings = runChecks(wikiDir, `docs/wiki/${locale}`);
      expect(findings, `findings in docs/wiki/${locale}:\n${findings.join("\n")}`).toEqual([]);
    });
  }
});
