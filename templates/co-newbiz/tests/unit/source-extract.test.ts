// @version 1.0.0
/**
 * Pure extraction rules: quote verification, market-size unit/currency
 * normalization, metadata normalization, republished-document dedupe and
 * geography/period wrappers (D-5, D-6, D-7).
 */
import { describe, expect, test } from "bun:test";
import {
  QUOTE_MAX_CHARS,
  authorityFromUrl,
  checkMarketGeography,
  checkPeriodWindow,
  dedupeDocuments,
  evidenceQuoteInText,
  judgeMarketGeography,
  metadataSignature,
  normalizeMarketSize,
  normalizeQuoteForComparison,
  normalizeSourceMetadata,
  normalizeTitleForSignature,
  periodHorizonBreach,
  textFingerprint,
  verifyQuoteInText,
  verifyQuoteInTextDetailed,
} from "../../app/web-next/lib/source-extract.ts";

describe("quote verification", () => {
  const text =
    "The global hydraulic breaker market was valued at USD 1.25 billion in 2025 and is expected to grow.\n" +
    "국내 시장 규모는 약 3,200억 원으로 추정됩니다. “Global EV Outlook” — 2025 edition.";

  test("exact and normalized (whitespace, unicode quotes, dashes, fullwidth) quotes verify", () => {
    expect(verifyQuoteInText("hydraulic breaker market was valued at USD 1.25 billion", text)).toBe(true);
    expect(verifyQuoteInText("hydraulic breaker market was valued at USD   1.25\nbillion", text)).toBe(true);
    expect(verifyQuoteInText('"Global EV Outlook" - 2025 edition', text)).toBe(true);
    expect(verifyQuoteInText("“Global EV Outlook” — 2025 edition.", text)).toBe(true);
    // NFKC normalizes full-width characters.
    expect(
      verifyQuoteInText(
        "\uFF48\uFF59\uFF44\uFF52\uFF41\uFF55\uFF4C\uFF49\uFF43 breaker market was valued at USD 1.25 billion",
        text,
      ),
    ).toBe(true);
  });

  test("normalization canonicalizes quotes, dashes, whitespace and case", () => {
    expect(normalizeQuoteForComparison("  “Hi” — THERE\t\nthere  ")).toBe('"hi" - there there');
  });

  test("short quotes (under 20 non-space chars and under 4 words) are rejected; 4 words pass", () => {
    expect(verifyQuoteInText("USD 1.25 billion", text)).toBe(false);
    expect(verifyQuoteInTextDetailed("USD 1.25 billion", text).reason).toBe("too_short");
    // 4 words even though under 20 non-space characters
    const shortText = "This is a test sentence for quotes.";
    expect(verifyQuoteInText("this is a test", shortText)).toBe(true);
    // >=20 non-space chars even with fewer than 4 words
    expect(verifyQuoteInText("국내 시장 규모는 약 3,200억 원으로 추정됩니다", text)).toBe(true);
  });

  test("trivial phrases like 'market size' are rejected even when present", () => {
    expect(verifyQuoteInText("market size", "The market size is large.")).toBe(false);
    expect(verifyQuoteInText("시장 규모", "국내 시장 규모는 크다.")).toBe(false);
    expect(verifyQuoteInTextDetailed("market size", "The market size is large.").reason).toBe("trivial_phrase");
  });

  test("quotes longer than 500 chars are rejected", () => {
    const long = "word ".repeat((QUOTE_MAX_CHARS + 10) / 5).trim();
    expect(verifyQuoteInTextDetailed(long, `${long} tail`).reason).toBe("too_long");
    expect(verifyQuoteInText(long, `${long} tail`)).toBe(false);
  });

  test("quotes absent from another document are rejected", () => {
    expect(verifyQuoteInTextDetailed("completely different sentence content here", text).reason).toBe("not_found");
    expect(verifyQuoteInText("", text)).toBe(false);
    expect(verifyQuoteInText("hydraulic breaker market was valued", "")).toBe(false);
  });

  test("evidenceQuoteInText is a relaxed normalized substring check for short reference evidence", () => {
    expect(evidenceQuoteInText("IEA (2025)", "As cited in IEA (2025), Global EV Outlook.")).toBe(true);
    expect(evidenceQuoteInText("“IEA (2025)”", 'As cited in "IEA (2025)" and elsewhere')).toBe(true);
    expect(evidenceQuoteInText("ab", text)).toBe(false);
    expect(evidenceQuoteInText("IEA (2024)", "IEA (2025)")).toBe(false);
  });
});

describe("normalizeMarketSize (D-7)", () => {
  test("unitless / USD legacy input maps to usd_b", () => {
    const r = normalizeMarketSize({ value: 12.5, year: 2026 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.sizeB).toBe(12.5);
    expect(r.originalUnit).toBe("usd_b");
    expect(r.currency).toBe("USD");
    expect(r.year).toBe(2026);
    const usd = normalizeMarketSize({ value: "1,500", unit: "billion", currency: "USD" });
    expect(usd.ok).toBe(true);
    if (usd.ok) expect(usd.sizeB).toBe(1500);
  });

  test("usd_m and usd_k convert to USD billions", () => {
    const m = normalizeMarketSize({ value: 1500, unit: "usd_m" });
    expect(m.ok && m.sizeB).toBeCloseTo(1.5, 10);
    const k = normalizeMarketSize({ value: 2_500_000, unit: "usd_k" });
    expect(k.ok && k.sizeB).toBeCloseTo(2.5, 10);
  });

  test("KRW eok/b/m convert using fxRate (KRW per USD) and record fx metadata", () => {
    const eok = normalizeMarketSize({ value: 1350, unit: "krw_eok", fxRate: 1350, fxDate: "2026-12-15", year: 2026 });
    expect(eok.ok).toBe(true);
    if (!eok.ok) return;
    expect(eok.sizeB).toBeCloseTo(0.1, 10);
    expect(eok.originalValue).toBe(1350);
    expect(eok.originalUnit).toBe("krw_eok");
    expect(eok.fxRate).toBe(1350);
    expect(eok.fxDate).toBe("2026-12-15");

    const alias = normalizeMarketSize({ value: 1350, unit: "억원", fxRate: 1350, fxDate: "2026-12-15" });
    expect(alias.ok).toBe(true);
    if (alias.ok) {
      expect(alias.originalUnit).toBe("krw_eok");
      expect(alias.sizeB).toBeCloseTo(0.1, 10);
    }
    const krwB = normalizeMarketSize({ value: 1350, unit: "krw_b", fxRate: 1350, fxDate: "2026-12-15" });
    expect(krwB.ok && krwB.sizeB).toBeCloseTo(1, 10);
    const krwM = normalizeMarketSize({ value: 1350, unit: "krw_m", fxRate: 1350, fxDate: "2026-12-15" });
    expect(krwM.ok && krwM.sizeB).toBeCloseTo(0.001, 10);
  });

  test("other currency families convert with fxRate (USD per foreign unit)", () => {
    const eur = normalizeMarketSize({ value: 2, unit: "eur_b", fxRate: 1.08, fxDate: "2026-12-15" });
    expect(eur.ok).toBe(true);
    if (eur.ok) expect(eur.sizeB).toBeCloseTo(2.16, 10);
    const jpy = normalizeMarketSize({ value: 1000, unit: "jpy_m", fxRate: 0.0068, fxDate: "2026-12-15" });
    expect(jpy.ok && jpy.sizeB).toBeCloseTo(0.0068, 10);
    for (const unit of ["eur_m", "jpy_b", "cny_k", "gbp_m"] as const) {
      const r = normalizeMarketSize({ value: 5, unit, fxRate: 1.1, fxDate: "2026-12-15" });
      expect(r.ok).toBe(true);
    }
    const alias = normalizeMarketSize({ value: 1, unit: "십억 달러" });
    expect(alias.ok).toBe(true);
    if (alias.ok) expect(alias.originalUnit).toBe("usd_b");
  });

  test("missing or invalid fxRate/fxDate rejects non-USD conversions (no implicit rate)", () => {
    expect(normalizeMarketSize({ value: 100, unit: "krw_b" })).toEqual({ ok: false, reason: "fx_rate_missing" });
    expect(normalizeMarketSize({ value: 100, unit: "krw_b", fxDate: "2026-12-15" })).toEqual({
      ok: false,
      reason: "fx_rate_missing",
    });
    expect(normalizeMarketSize({ value: 100, unit: "krw_b", fxRate: 1350 })).toEqual({
      ok: false,
      reason: "fx_date_missing",
    });
    expect(normalizeMarketSize({ value: 100, unit: "eur_b", fxRate: 1.1 })).toEqual({
      ok: false,
      reason: "fx_date_missing",
    });
    expect(normalizeMarketSize({ value: 100, unit: "krw_b", fxRate: 0, fxDate: "2026-12-15" })).toEqual({
      ok: false,
      reason: "fx_rate_invalid",
    });
    expect(normalizeMarketSize({ value: 100, unit: "krw_b", fxRate: "abc", fxDate: "2026-12-15" })).toEqual({
      ok: false,
      reason: "fx_rate_invalid",
    });
    expect(normalizeMarketSize({ value: 100, unit: "krw_b", fxRate: 1350, fxDate: "2026-13-01" })).toEqual({
      ok: false,
      reason: "fx_date_invalid",
    });
    expect(normalizeMarketSize({ value: 100, unit: "krw_b", fxRate: 1350, fxDate: "2026-02-30" })).toEqual({
      ok: false,
      reason: "fx_date_invalid",
    });
  });

  test("unsupported units, currency mismatch, invalid values and years reject", () => {
    expect(normalizeMarketSize({ value: 10, unit: "barrels" })).toEqual({ ok: false, reason: "unit_unsupported" });
    expect(normalizeMarketSize({ value: 10, unit: "usd_eok" })).toEqual({ ok: false, reason: "unit_unsupported" });
    expect(normalizeMarketSize({ value: 10, unit: "krw_eok", currency: "USD" })).toEqual({
      ok: false,
      reason: "currency_mismatch",
    });
    expect(normalizeMarketSize({ value: 10, currency: "KRW" })).toEqual({ ok: false, reason: "unit_unsupported" });
    expect(normalizeMarketSize({ value: -1 })).toEqual({ ok: false, reason: "value_invalid" });
    expect(normalizeMarketSize({ value: "abc" })).toEqual({ ok: false, reason: "value_invalid" });
    expect(normalizeMarketSize({ value: Number.NaN })).toEqual({ ok: false, reason: "value_invalid" });
    expect(normalizeMarketSize({ value: 10, year: 1899 })).toEqual({ ok: false, reason: "year_invalid" });
    expect(normalizeMarketSize({ value: 10, year: "2025.5" })).toEqual({ ok: false, reason: "year_invalid" });
  });
});

describe("metadata normalization", () => {
  test("normalizes fields, dates and authors; strips contact info", () => {
    const res = normalizeSourceMetadata({
      publisher: "  한국개발연구원  ",
      reportTitle: "2026 산업 전망",
      author: "홍길동 analyst@example.com",
      publishedAt: "2025년 3월",
      url: "https://kdi.re.kr/report/1",
      extractionSource: "pdf",
      credibilityTier: 2,
      sourceCategory: "research_institute",
    });
    expect(res.valid).toBe(true);
    expect(res.issues).toEqual([]);
    expect(res.metadata).toEqual({
      publisher: "한국개발연구원",
      reportTitle: "2026 산업 전망",
      author: "홍길동",
      publishedAt: "2025-03",
      reportUrl: "https://kdi.re.kr/report/1",
      extractionSource: "pdf",
      credibilityTier: 2,
      sourceCategory: "research_institute",
    });
    const dot = normalizeSourceMetadata({ publishedAt: "2025.03.09", title: "T" });
    expect(dot.metadata.publishedAt).toBe("2025-03-09");
    const yearOnly = normalizeSourceMetadata({ publishedAt: "2025" });
    expect(yearOnly.valid).toBe(true);
    expect(yearOnly.metadata.publishedAt).toBe("2025");
    const full = normalizeSourceMetadata({ publishedAt: "2025-03-09", authors: ["Kim, J.", "Lee, S."] });
    expect(full.metadata.author).toBe("Kim, J., Lee, S.");
  });

  test("invalid fields are omitted and reported; extractionSource defaults to snippet", () => {
    const res = normalizeSourceMetadata({
      publishedAt: "2025-02-30",
      url: "ftp://example.com/file",
      extractionSource: "ocr",
      credibilityTier: 9,
      sourceCategory: "blog",
      author: "someone https://example.com/profile",
    });
    expect(res.valid).toBe(false);
    expect(res.issues).toContain("published_at_invalid");
    expect(res.issues).toContain("url_invalid");
    expect(res.issues).toContain("extraction_source_invalid");
    expect(res.issues).toContain("credibility_tier_invalid");
    expect(res.issues).toContain("source_category_invalid");
    expect(res.metadata.extractionSource).toBe("snippet");
    expect(res.metadata.publishedAt).toBeUndefined();
    expect(res.metadata.reportUrl).toBeUndefined();
    expect(res.metadata.credibilityTier).toBeUndefined();
    expect(res.metadata.sourceCategory).toBeUndefined();
    expect(res.metadata.author).toBe("someone");
    expect(normalizeSourceMetadata(null).metadata.extractionSource).toBe("snippet");
  });

  test("authorityFromUrl maps registered hosts and falls back to generic web", () => {
    expect(authorityFromUrl("https://www.kdi.re.kr/r")).toMatchObject({
      host: "www.kdi.re.kr",
      publisher: "한국개발연구원",
      sourceCategory: "research_institute",
      credibilityTier: 2,
    });
    expect(authorityFromUrl("https://unknown.example.com/a")).toMatchObject({
      host: "unknown.example.com",
      sourceCategory: "generic_web",
      credibilityTier: 5,
    });
    expect(authorityFromUrl("https://unknown.example.com/a").publisher).toBeUndefined();
  });
});

describe("republished document dedupe (D-5)", () => {
  const textA =
    "The global hydraulic breaker market reached USD 1.25 billion in 2025. " +
    "Demand from construction and mining equipment is expected to grow steadily over the forecast period.";
  const textAReprint =
    `  THE GLOBAL HYDRAULIC BREAKER MARKET reached USD 1.25 billion in 2025.\n` +
    `Demand from construction and mining equipment is expected to grow   steadily over the forecast period.  `;

  test("text fingerprint ignores whitespace/case/number formatting and length bucket", () => {
    expect(normalizeTitleForSignature("Global EV Outlook, 2025!")).toBe("global ev outlook 2025");
    const fp1 = textFingerprint(textA);
    expect(fp1).not.toBeNull();
    expect(textFingerprint(` ${textA.replace(/\s+/g, "  ")} `)).toBe(fp1);
    expect(textFingerprint(textAReprint)).toBe(fp1);
    expect(textFingerprint(textA)).not.toBe(textFingerprint("a completely different body of text ".repeat(5)));
    expect(textFingerprint("")).toBeNull();
  });

  test("same text republished loses to a higher credibility tier and is skipped as duplicate_republished", () => {
    const docs = [
      {
        id: "repost",
        url: "https://blog.example.com/repost",
        title: "Copy",
        text: textA,
        credibilityTier: 5,
        sourceCategory: "generic_web",
      },
      {
        id: "original",
        url: "https://kdi.re.kr/report",
        title: "Original",
        text: ` ${textA.replace("2025. ", "2025.\n")} `,
        credibilityTier: 2,
        sourceCategory: "research_institute",
      },
    ];
    const res = dedupeDocuments(docs);
    expect(res.kept.map((d) => d.id)).toEqual(["original"]);
    expect(res.skipped).toHaveLength(1);
    expect(res.skipped[0].document.id).toBe("repost");
    expect(res.skipped[0].reason).toBe("duplicate_republished");
    expect(res.skipped[0].duplicateOf).toBe("original");
  });

  test("metadata signature (domain, normalized title, publishedAt month, baseYear) catches reworded copies", () => {
    const docs = [
      {
        id: "republisher",
        url: "https://repost.example.com/x",
        publisherDomain: "kdi.re.kr",
        title: "2026 Market Outlook: Hydraulic Breakers",
        publishedAt: "2025-03-10",
        text: "Short different abstract one for republisher.",
        credibilityTier: 2,
      },
      {
        id: "original",
        url: "https://kdi.re.kr/report",
        publisherDomain: "kdi.re.kr",
        title: "2026 market outlook hydraulic breakers",
        publishedAt: "2025-03-01",
        text: "Short different abstract two for original publication.",
        credibilityTier: 2,
      },
    ];
    expect(metadataSignature(docs[0], 2026)).toBe(metadataSignature(docs[1], 2026));
    expect(metadataSignature(docs[0], 2025)).not.toBe(metadataSignature(docs[0], 2026));
    const res = dedupeDocuments(docs, { baseYear: 2026 });
    // Same tier → earlier publishedAt wins.
    expect(res.kept.map((d) => d.id)).toEqual(["original"]);
    expect(res.skipped[0].document.id).toBe("republisher");
    expect(res.skipped[0].reason).toBe("duplicate_republished");
  });

  test("distinct documents are all kept and metadata signature needs title+month+domain", () => {
    const docs = [
      {
        id: "a",
        url: "https://a.example/1",
        title: "Report A",
        publishedAt: "2025-01",
        text: "Unique text A ".repeat(10),
      },
      {
        id: "b",
        url: "https://b.example/1",
        title: "Report B",
        publishedAt: "2025-02",
        text: "Unique text B ".repeat(10),
      },
      {
        id: "c",
        url: "https://c.example/1",
        title: "Report C",
        publishedAt: "2025-01",
        text: "Unique text C ".repeat(10),
      },
    ];
    const res = dedupeDocuments(docs);
    expect(res.kept.map((d) => d.id)).toEqual(["a", "b", "c"]);
    expect(res.skipped).toEqual([]);
    expect(metadataSignature({ url: "https://x.example/1", title: "T", publishedAt: "2025" })).toBeNull();
  });

  test("empty input and same-domain registered winner preference", () => {
    expect(dedupeDocuments([])).toEqual({ kept: [], skipped: [] });
    const docs = [
      {
        id: "unknown",
        url: "https://unknown.example/r",
        title: "Same Title",
        publishedAt: "2025-01",
        text: "x ".repeat(50),
        credibilityTier: 2,
      },
      {
        id: "registered",
        url: "https://kdi.re.kr/r",
        title: "Same Title",
        publishedAt: "2025-01",
        text: "y ".repeat(50),
        credibilityTier: 2,
      },
    ];
    // Different domains → different metadata signatures; not duplicates.
    const res = dedupeDocuments(docs);
    expect(res.kept).toHaveLength(2);
  });
});

describe("geography and period helpers reuse market-pinning rules", () => {
  test("judgeMarketGeography wraps judgeCandidateGeography", () => {
    expect(judgeMarketGeography({ declared: "domestic" }).state).toBe("stated_domestic");
    expect(judgeMarketGeography({ evidence: "The global market size is USD 5 billion." }).state).toBe("stated_global");
    expect(judgeMarketGeography({ evidence: "국내 시장 규모는 1조 원이다." }).state).toBe("stated_domestic");
    expect(judgeMarketGeography({ evidence: "Korea and global markets" }).state).toBe("ambiguous");
  });

  test("checkMarketGeography matches analysis geography", () => {
    expect(checkMarketGeography("domestic", "stated_domestic").ok).toBe(true);
    expect(checkMarketGeography("domestic", "stated_global")).toEqual({ ok: false, reason: "scope_mismatch" });
    expect(checkMarketGeography("global", "ambiguous")).toEqual({ ok: false, reason: "geography_ambiguous" });
  });

  test("period window remains +5/-4 around 2026", () => {
    expect(periodHorizonBreach(2026)).toBeNull();
    expect(periodHorizonBreach(2031)).toBeNull();
    expect(periodHorizonBreach(2032)).toBe("forward");
    expect(periodHorizonBreach(2022)).toBeNull();
    expect(periodHorizonBreach(2021)).toBe("backward");
    expect(checkPeriodWindow(2026)).toEqual({ inWindow: true, breach: null });
    const far = checkPeriodWindow(2033);
    expect(far.inWindow).toBe(false);
    expect(far.breach).toBe("forward");
    expect(far.reason).toBe("period_out_of_window");
    expect(far.detail).toContain("+5y max");
    expect(checkPeriodWindow(2020).reason).toBe("period_out_of_window");
  });
});
