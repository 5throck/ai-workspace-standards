// @version 1.0.1
/**
 * Deterministic reference extraction from reference sections, numbered lists,
 * author-year citations and links, plus the LLM verification helper (D-8).
 */
import { describe, expect, test } from "bun:test";
import {
  DEFAULT_MAX_REFS,
  extractReferences,
  rankReferences,
  verifyLlmReferenceCandidate,
  verifyLlmReferences,
  type ExtractedReference,
} from "../../app/web-next/lib/s1-citation-extract.ts";
import { evidenceQuoteInText } from "../../app/web-next/lib/source-extract.ts";
import { hostMatchesDomain } from "../../app/web-next/lib/s1-source-domains.ts";

const REFERENCE_TEXT = `Intro paragraph about the market.

References

[1] IEA (2025), Global EV Outlook 2025, IEA, https://www.iea.org/reports/global-ev-outlook-2025
[2] Kim, J. & Lee, S. (2024). "Korean battery market outlook". Korea Battery Association. https://example.org/battery.pdf
[3] IEA (2024). Global EV Outlook 2024. https://doi.org/10.1234/ev2024
[4] Smith, J. (2023). "Market size of hydraulic breakers". Trade Press. https://example.org/hb
[5] Park, H. (2022). "Demand forecast for construction equipment". KOTI. https://example.org/koti
[6] Choi, D. (2021). "Semiconductor supply chain". KSIA. https://example.org/ksia
[7] Other, A. (2020). "Unrelated topic". https://example.org/unrelated
`;

describe("extractReferences — deterministic parsing", () => {
  test("parses reference section entries, caps at 5 by default and caps raw/evidence length", () => {
    const refs = extractReferences({ text: REFERENCE_TEXT, links: [] });
    expect(refs).toHaveLength(DEFAULT_MAX_REFS);
    for (const r of refs) {
      expect(r.raw.length).toBeGreaterThan(0);
      expect(r.raw.length).toBeLessThanOrEqual(500);
      expect(r.evidenceQuote.length).toBeGreaterThan(0);
      expect(evidenceQuoteInText(r.evidenceQuote, REFERENCE_TEXT)).toBe(true);
    }
    const iea2025 = refs.find((r) => r.year === 2025 && r.raw.includes("Global EV Outlook 2025"));
    expect(iea2025).toBeDefined();
    expect(iea2025?.url).toBe("https://www.iea.org/reports/global-ev-outlook-2025");
    expect(iea2025?.authors).toContain("IEA");
    expect(iea2025?.title).toContain("Global EV Outlook 2025");
    const iea2024 = refs.find((r) => r.doi === "10.1234/ev2024" || r.url?.includes("doi.org/10.1234/ev2024"));
    expect(iea2024).toBeDefined();
    expect(iea2024?.year).toBe(2024);
  });

  test("relevance ranking favors industry keywords, base year and units; maxRefs can be lowered", () => {
    const battery = extractReferences({
      text: REFERENCE_TEXT,
      links: [],
      keywords: ["battery"],
      baseYear: 2026,
    });
    expect(battery).toHaveLength(5);
    expect(battery[0].raw.toLowerCase()).toContain("battery");

    const two = extractReferences({ text: REFERENCE_TEXT, links: [], maxRefs: 2, keywords: ["battery"] });
    expect(two).toHaveLength(2);
    expect(two[0].raw.toLowerCase()).toContain("battery");

    const none = extractReferences({ text: REFERENCE_TEXT, links: [], maxRefs: 0 });
    expect(none).toEqual([]);
  });

  test("parses Korean headings (참고문헌/주석) and Korean reference formats", () => {
    const koText = `
보고서 본문.

참고문헌

1. 한국은행(2025), 국내 건설기계 시장 전망, 한국은행. https://www.bok.or.kr/report
2. 산업연구원 (2024). 배터리 산업 보고서. https://kiet.re.kr/report

주석

1. 에너지경제연구원 (2023), 에너지 수요 전망, https://www.keei.re.kr/report
`;
    const refs = extractReferences({ text: koText, links: [], maxRefs: 10 });
    expect(refs.length).toBeGreaterThanOrEqual(2);
    const bank = refs.find((r) => r.url === "https://www.bok.or.kr/report");
    expect(bank?.year).toBe(2025);
    expect(bank?.publisher).toContain("한국은행");
    const kiet = refs.find((r) => r.url === "https://kiet.re.kr/report");
    expect(kiet?.year).toBe(2024);
    expect(kiet?.title).toContain("배터리 산업 보고서");
  });

  test("extracts numbered list items outside a reference heading", () => {
    const text = `Summary paragraph.

[1] IEA (2025), Global EV Outlook 2025, https://www.iea.org/reports/global-ev-outlook-2025
[2] OECD (2024), Industry Outlook 2024, https://oecd.org/industry-outlook-2024`;
    const refs = extractReferences({ text, links: [] });
    expect(refs.some((r) => r.url === "https://www.iea.org/reports/global-ev-outlook-2025" && r.year === 2025)).toBe(
      true,
    );
    expect(refs.some((r) => r.url === "https://oecd.org/industry-outlook-2024" && r.year === 2024)).toBe(true);
    for (const r of refs) expect(evidenceQuoteInText(r.evidenceQuote, text)).toBe(true);
  });

  test("extracts inline author-year citations with surrounding evidence quote", () => {
    const text =
      "Market commentary explains demand. Another study (OECD, 2024) estimates global equipment spending rising strongly through 2028.";
    const refs = extractReferences({ text, links: [], maxRefs: 5 });
    const inline = refs.find((r) => r.year === 2024 && r.authors?.includes("OECD"));
    expect(inline).toBeDefined();
    expect(inline?.raw).toContain("OECD, 2024");
    expect(inline?.evidenceQuote).toContain("Another study");
    expect(evidenceQuoteInText(inline?.evidenceQuote ?? "", text)).toBe(true);
  });

  test("extracts links whose anchor text occurs in the document; skips social/noise and unevidenced links", () => {
    const text =
      "The full analysis is available in the IEA Global EV Outlook report (2025). " +
      "Archived dataset at https://doi.org/10.1234/ev2025 in the repository. See here for details.";
    const links = [
      { href: "https://www.iea.org/reports/global-ev-outlook-2025", text: "IEA Global EV Outlook report" },
      { href: "https://facebook.com/share/123", text: "Share" },
      { href: "https://unknown.example/not-in-text", text: "Some Other Report" },
      { href: "https://doi.org/10.1234/ev2025", text: "Archived dataset" },
    ];
    const refs = extractReferences({ text, links });
    const iea = refs.find((r) => r.url === "https://www.iea.org/reports/global-ev-outlook-2025");
    expect(iea).toBeDefined();
    expect(iea?.title).toBe("IEA Global EV Outlook report");
    expect(iea?.year).toBe(2025);
    expect(iea?.publisher).toBe("국제에너지기구");
    const doiRef = refs.find((r) => r.doi === "10.1234/ev2025");
    expect(doiRef).toBeDefined();
    const urls = refs.flatMap((r) => (r.url ? [new URL(r.url)] : []));
    expect(urls.some((u) => hostMatchesDomain(u.hostname, "facebook.com"))).toBe(false);
    expect(urls.some((u) => hostMatchesDomain(u.hostname, "unknown.example"))).toBe(false);
    for (const r of refs) expect(evidenceQuoteInText(r.evidenceQuote, text)).toBe(true);
  });

  test("returns empty for empty/irrelevant documents and never invents references", () => {
    expect(extractReferences({ text: "", links: [] })).toEqual([]);
    expect(
      extractReferences({
        text: "A plain paragraph with no citations, references or links at all.",
        links: [{ href: "https://example.org/x", text: "not present text" }],
      }),
    ).toEqual([]);
  });

  test("rankReferences is stable on ties and respects keyword/year/unit boosts", () => {
    const base = (raw: string, extra: Partial<ExtractedReference> = {}): ExtractedReference => ({
      raw,
      evidenceQuote: raw,
      ...extra,
    });
    const refs = [
      base("A study about safety standards in mining equipment from 2019", { year: 2019 }),
      base("Battery market outlook and CAGR forecast from 2026", { year: 2026 }),
      base("Unrelated sociology paper from 2026", { year: 2026 }),
    ];
    const ranked = rankReferences(refs, { keywords: ["battery"], baseYear: 2026, maxRefs: 2 });
    expect(ranked).toHaveLength(2);
    expect(ranked[0].raw).toContain("Battery");
    const tie = rankReferences([refs[2], refs[0]], { baseYear: 2026, maxRefs: 2 });
    expect(tie[0].raw).toContain("Unrelated"); // year 2026 boost wins
  });
});

describe("verifyLlmReferences — evidence-gated LLM helper", () => {
  const text =
    "According to the IEA Global EV Outlook 2025 report, global EV sales reached 17 million in 2025. " +
    "Retrieved from https://www.iea.org/reports/global-ev-outlook-2025";

  test("accepts references whose evidenceQuote exists in text and drops fabricated quotes", () => {
    const raw = {
      references: [
        {
          raw: "IEA (2025), Global EV Outlook 2025, https://www.iea.org/reports/global-ev-outlook-2025",
          title: "Global EV Outlook 2025",
          authors: ["IEA"],
          publisher: "IEA",
          year: 2025,
          url: "https://www.iea.org/reports/global-ev-outlook-2025",
          evidenceQuote: "According to the IEA Global EV Outlook 2025 report",
        },
        {
          raw: "Fabricated (2024), Not in source",
          title: "Fabricated report",
          year: 2024,
          evidenceQuote: "This exact sentence does not exist in the source document",
        },
      ],
    };
    const refs = verifyLlmReferences(raw, { text });
    expect(refs).toHaveLength(1);
    expect(refs[0].title).toBe("Global EV Outlook 2025");
    expect(refs[0].year).toBe(2025);
    expect(refs[0].url).toBe("https://www.iea.org/reports/global-ev-outlook-2025");
    expect(refs[0].authors).toEqual(["IEA"]);
    expect(refs[0].publisher).toBe("IEA");
    expect(evidenceQuoteInText(refs[0].evidenceQuote, text)).toBe(true);
  });

  test("drops LLM-proposed title/url/doi that do not occur in the text", () => {
    const raw = [
      {
        raw: "IEA (2025), Global EV Outlook 2025",
        title: "Made Up Title 2025",
        publisher: "Fabricated Publisher",
        year: 2025,
        url: "https://fabricated.example/report",
        doi: "10.9999/fabricated",
        evidenceQuote: "global EV sales reached 17 million in 2025",
      },
    ];
    const refs = verifyLlmReferences(raw, { text });
    expect(refs).toHaveLength(1);
    expect(refs[0].title).toBeUndefined();
    expect(refs[0].url).toBeUndefined();
    expect(refs[0].doi).toBeUndefined();
    expect(refs[0].publisher).toBeUndefined();
    expect(refs[0].year).toBe(2025);
    expect(refs[0].raw).toContain("IEA");
  });

  test("rejects candidates with missing evidenceQuote or no supported fields; verifies single candidate", () => {
    expect(verifyLlmReferences([{ raw: "IEA (2025)", title: "Global EV Outlook 2025", year: 2025 }], { text })).toEqual(
      [],
    );
    expect(
      verifyLlmReferences(
        [{ raw: "X (2025)", evidenceQuote: "global EV sales reached 17 million in 2025", year: 2040 }],
        { text },
      ),
    ).toEqual([]);
    expect(
      verifyLlmReferenceCandidate(
        {
          raw: "IEA (2025), Global EV Outlook 2025",
          title: "Global EV Outlook 2025",
          evidenceQuote: "global EV sales reached 17 million in 2025",
        },
        text,
      )?.title,
    ).toBe("Global EV Outlook 2025");
    expect(verifyLlmReferenceCandidate({ title: "X", evidenceQuote: "not in document" }, text)).toBeNull();
    expect(verifyLlmReferenceCandidate(null, text)).toBeNull();
  });

  test("dedupes repeated LLM candidates by URL/DOI and caps at maxRefs with ranking", () => {
    const raw = {
      items: [
        {
          raw: "IEA (2025), Global EV Outlook 2025",
          title: "Global EV Outlook 2025",
          year: 2025,
          url: "https://www.iea.org/reports/global-ev-outlook-2025",
          evidenceQuote: "According to the IEA Global EV Outlook 2025 report",
        },
        {
          raw: "Duplicate IEA (2025)",
          year: 2025,
          url: "https://www.iea.org/reports/global-ev-outlook-2025",
          evidenceQuote: "global EV sales reached 17 million in 2025",
        },
      ],
    };
    const refs = verifyLlmReferences(raw, { text, maxRefs: 5 });
    expect(refs).toHaveLength(1);
    expect(refs[0].title).toBe("Global EV Outlook 2025");
    expect(verifyLlmReferences(raw, { text, maxRefs: 0 })).toEqual([]);
  });
});
