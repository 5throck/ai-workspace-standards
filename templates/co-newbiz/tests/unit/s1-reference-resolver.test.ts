// @version 1.0.1
/**
 * Citation snowballing / original-source resolver tests with injected
 * search/fetch/verify dependencies — no network, no DB (D-8, D-14).
 */
import { describe, expect, test } from "bun:test";
import {
  DEFAULT_MAX_REFERENCE_FETCHES,
  MAX_REFERENCE_HOPS,
  canonicalReferenceUrlKey,
  createReferenceResolverState,
  defaultVerifyReference,
  isMetadataMatch,
  normalizeDoi,
  resolveReference,
  resolveReferencesForDocument,
  titleTokenOverlap,
  verifyNumberInText,
  type ReferenceResolverDeps,
  type ReferenceSearchCandidate,
} from "../../app/web-next/lib/s1-reference-resolver.ts";
import type { ExtractedReference } from "../../app/web-next/lib/s1-citation-extract.ts";
import type { SourceFetchResult } from "../../app/web-next/lib/source-fetch.ts";
import { textFingerprint } from "../../app/web-next/lib/source-extract.ts";
import { hostMatchesDomain } from "../../app/web-next/lib/s1-source-domains.ts";

const QUOTE = "global EV sales reached 17 million units in 2025";
const ORIGINAL_TEXT =
  "The global EV market report states that global EV sales reached 17 million units in 2025, " +
  "and the worldwide outlook remains positive for the coming decade.";

function originalResult(overrides: Partial<SourceFetchResult> = {}): SourceFetchResult {
  const text = overrides.text ?? ORIGINAL_TEXT;
  const url = overrides.url ?? "https://www.iea.org/reports/global-ev-outlook-2025";
  return {
    url,
    finalUrl: overrides.finalUrl ?? url,
    status: "ok",
    httpStatus: 200,
    kind: "html",
    title: "Global EV Outlook 2025",
    text,
    tablesText: "",
    links: [],
    fetchedAt: "2026-12-15T00:00:00.000Z",
    charCount: text.length,
    untrusted: true,
    ...overrides,
  };
}

function failedResult(
  reason: SourceFetchResult["reason"],
  url = "https://www.iea.org/reports/global-ev-outlook-2025",
): SourceFetchResult {
  return {
    url,
    finalUrl: url,
    status: "failed",
    kind: "html",
    text: "",
    tablesText: "",
    links: [],
    fetchedAt: "2026-12-15T00:00:00.000Z",
    charCount: 0,
    reason,
    untrusted: true,
  };
}

const IEA_REF: ExtractedReference = {
  raw: "IEA (2025), Global EV Outlook 2025, https://www.iea.org/reports/global-ev-outlook-2025",
  title: "Global EV Outlook 2025",
  authors: ["IEA"],
  publisher: "IEA",
  year: 2025,
  url: "https://www.iea.org/reports/global-ev-outlook-2025",
  evidenceQuote: "According to the IEA Global EV Outlook 2025 report",
};

const CITING = {
  url: "https://kdi.re.kr/citing-report",
  label: "KDI 산업 리포트",
  title: "산업 동향 보고서",
  text: "Citing report text.",
};

describe("normalization helpers", () => {
  test("canonicalReferenceUrlKey normalizes host/www/tracking/fragment and query order", () => {
    expect(canonicalReferenceUrlKey("https://www.IEA.org/reports/x/?utm_source=a&b=2&a=1#frag")).toBe(
      "https://iea.org/reports/x?a=1&b=2",
    );
    expect(canonicalReferenceUrlKey("https://iea.org/")).toBe("https://iea.org/");
    expect(canonicalReferenceUrlKey("not a url")).toBe("not a url");
  });

  test("normalizeDoi accepts DOI strings/URLs and rejects malformed values", () => {
    expect(normalizeDoi("https://doi.org/10.1234/EV-2025")).toBe("10.1234/ev-2025");
    expect(normalizeDoi("doi:10.1234/abc")).toBe("10.1234/abc");
    expect(normalizeDoi("10.1234/abc")).toBe("10.1234/abc");
    expect(normalizeDoi("11.1234/abc")).toBeNull();
    expect(normalizeDoi("")).toBeNull();
    expect(normalizeDoi(null)).toBeNull();
  });

  test("titleTokenOverlap and isMetadataMatch enforce overlap >= 0.8, exact year and publisher/domain match", () => {
    expect(titleTokenOverlap("Global EV Outlook 2025", "global ev outlook 2025")).toBe(1);
    expect(titleTokenOverlap("Global EV Outlook 2025", "Global EV Outlook 2025 Report")).toBeCloseTo(0.8, 5);
    expect(titleTokenOverlap("Global EV Outlook 2025", "Different Report")).toBe(0);
    const ref = { ...IEA_REF, publisher: "IEA" };
    expect(
      isMetadataMatch(ref, { title: "Global EV Outlook 2025", url: "https://iea.org/x", year: 2025, publisher: "IEA" }),
    ).toEqual({ ok: true });
    expect(
      isMetadataMatch(ref, {
        title: "Global EV Outlook 2025",
        url: "https://other.org/x",
        year: 2025,
        publisher: "OECD",
      }),
    ).toEqual({ ok: false, detail: "publisher_mismatch" });
    const yearMismatch = isMetadataMatch(ref, {
      title: "Global EV Outlook 2025",
      url: "https://iea.org/x",
      year: 2024,
      publisher: "IEA",
    });
    expect(yearMismatch.ok).toBe(false);
    expect(yearMismatch.detail).toContain("year_mismatch");
    expect(
      isMetadataMatch(ref, { title: "Global EV Outlook 2024", url: "https://iea.org/x", year: 2025, publisher: "IEA" }),
    ).toMatchObject({ ok: false });
    // Domain match works even without publisher name.
    expect(
      isMetadataMatch(ref, { title: "Global EV Outlook 2025", url: "https://www.iea.org/reports/x", year: 2025 }),
    ).toEqual({ ok: true });
    // Without publisher, overlap must be >= 0.9.
    const noPub = { ...IEA_REF, publisher: undefined };
    expect(
      isMetadataMatch(noPub, { title: "Global EV Outlook 2025 Report", url: "https://x.org", year: 2025 }),
    ).toMatchObject({
      ok: false,
    });
    expect(isMetadataMatch(noPub, { title: "Global EV Outlook 2025", url: "https://x.org", year: 2025 })).toEqual({
      ok: true,
    });
  });

  test("verifyNumberInText tolerates formatting and rejects absent numbers", () => {
    expect(verifyNumberInText(17, "sales reached 17 million")).toBe(true);
    expect(verifyNumberInText("1,234.5", "value was 1,234.5 units")).toBe(true);
    expect(verifyNumberInText(1234.5, "value was 1,234.5 units")).toBe(true);
    expect(verifyNumberInText(17, "sales reached 170 million")).toBe(false);
    expect(verifyNumberInText(17.5, "sales reached 17 million")).toBe(false);
    expect(verifyNumberInText("USD", "priced in USD")).toBe(true);
    expect(verifyNumberInText(999, "nothing here")).toBe(false);
  });
});

describe("resolveReference — resolution paths", () => {
  test("explicit URL: fetches pinned document, verifies quote/number/geography, returns lineage", async () => {
    const calls: Array<{ url: string; opts?: { respectRobots?: boolean } }> = [];
    const deps: ReferenceResolverDeps = {
      fetch: async (url, opts) => {
        calls.push({ url, opts });
        return originalResult();
      },
    };
    const result = await resolveReference(
      {
        reference: IEA_REF,
        citingDocument: CITING,
        depth: 0,
        claim: { quote: QUOTE, number: 17, year: 2025 },
        marketGeography: "global",
        baseYear: 2026,
      },
      deps,
    );
    expect(result.status).toBe("resolved");
    expect(result.resolution).toBe("explicit_url");
    expect(result.url).toBe("https://www.iea.org/reports/global-ev-outlook-2025");
    expect(calls).toEqual([
      { url: "https://www.iea.org/reports/global-ev-outlook-2025", opts: { respectRobots: true } },
    ]);
    expect(result.lineage).toMatchObject({
      kind: "cited_reference",
      depth: 1,
      citedFromUrl: CITING.url,
      citedFromLabel: CITING.label,
      citedFromQuote: QUOTE,
      referenceRaw: IEA_REF.raw,
      resolution: "explicit_url",
      verification: "quote_verified",
    });
    expect(result.original).toMatchObject({
      url: "https://www.iea.org/reports/global-ev-outlook-2025",
      finalUrl: "https://www.iea.org/reports/global-ev-outlook-2025",
      title: "Global EV Outlook 2025",
      publisher: "국제에너지기구",
      sourceCategory: "government_official",
      credibilityTier: 1,
      charCount: ORIGINAL_TEXT.length,
    });
    expect(result.verifiedItem).toEqual({
      quote: QUOTE,
      number: 17,
      year: 2025,
      marketGeography: "global",
      verification: "quote_verified",
    });
  });

  test("DOI resolution converts to https://doi.org/{doi} and tracks the redirect URL", async () => {
    const fetched: string[] = [];
    const deps: ReferenceResolverDeps = {
      fetch: async (url) => {
        fetched.push(url);
        return originalResult({
          url: "https://doi.org/10.1234/ev2025",
          finalUrl: "https://www.iea.org/reports/global-ev-outlook-2025",
        });
      },
    };
    const ref: ExtractedReference = {
      raw: "IEA (2025). Global EV Outlook 2025. https://doi.org/10.1234/ev2025",
      title: "Global EV Outlook 2025",
      year: 2025,
      doi: "10.1234/EV2025",
      evidenceQuote: "IEA (2025), Global EV Outlook 2025",
    };
    const state = createReferenceResolverState();
    const result = await resolveReference(
      { reference: ref, citingDocument: CITING, depth: 0, claim: { quote: QUOTE }, marketGeography: "global" },
      deps,
      state,
    );
    expect(fetched).toEqual(["https://doi.org/10.1234/ev2025"]);
    expect(result.status).toBe("resolved");
    expect(result.resolution).toBe("doi");
    expect(result.lineage.resolution).toBe("doi");
    expect(result.finalUrl).toBe("https://www.iea.org/reports/global-ev-outlook-2025");
    expect(state.visited.has("doi:10.1234/ev2025")).toBe(true);
    expect(state.visited.has("https://iea.org/reports/global-ev-outlook-2025")).toBe(true);

    // A second reference to the same DOI is blocked as already_visited.
    const dup = await resolveReference(
      { reference: ref, citingDocument: CITING, depth: 0, claim: { quote: QUOTE }, marketGeography: "global" },
      deps,
      state,
    );
    expect(dup.status).toBe("skipped");
    expect(dup.skipReason).toBe("already_visited");
    expect(fetched).toHaveLength(1);
  });

  test("metadata search matches title overlap >= 0.8 + exact year + publisher/domain and fetches the original", async () => {
    const searches: Array<{ query: string; locale: string; limit: number }> = [];
    const fetched: string[] = [];
    const candidates: ReferenceSearchCandidate[] = [
      { title: "Different Report", url: "https://other.org/x", year: 2025, publisher: "IEA" },
      { title: "Global EV Outlook 2024", url: "https://iea.org/2024", year: 2024, publisher: "IEA" },
      {
        title: "Global EV Outlook 2025",
        url: "https://www.iea.org/reports/global-ev-outlook-2025",
        year: 2025,
        publisher: "IEA",
      },
    ];
    const deps: ReferenceResolverDeps = {
      search: async (query, opts) => {
        searches.push({ query, locale: opts.locale, limit: opts.limit });
        return candidates;
      },
      fetch: async (url) => {
        fetched.push(url);
        return originalResult({ url });
      },
    };
    const ref: ExtractedReference = {
      raw: "IEA (2025), Global EV Outlook 2025",
      title: "Global EV Outlook 2025",
      publisher: "IEA",
      year: 2025,
      evidenceQuote: "IEA (2025), Global EV Outlook 2025",
    };
    const result = await resolveReference(
      {
        reference: ref,
        citingDocument: CITING,
        depth: 0,
        claim: { quote: QUOTE },
        marketGeography: "global",
      },
      deps,
    );
    expect(searches).toHaveLength(1);
    expect(searches[0].query).toContain("Global EV Outlook 2025");
    expect(searches[0].query).toContain("IEA");
    expect(searches[0].locale).toBe("en");
    expect(fetched).toEqual(["https://www.iea.org/reports/global-ev-outlook-2025"]);
    expect(result.status).toBe("resolved");
    expect(result.resolution).toBe("metadata_search");
    expect(result.lineage.resolution).toBe("metadata_search");
  });

  test("metadata search uses ko locale for Korean citing domains and skips unresolved when no match/search", async () => {
    const seenLocales: string[] = [];
    const deps: ReferenceResolverDeps = {
      search: async (_q, opts) => {
        seenLocales.push(opts.locale);
        return [];
      },
      fetch: async () => originalResult(),
    };
    const ref: ExtractedReference = {
      raw: "한국은행 (2025), 국내 건설기계 시장 전망",
      title: "국내 건설기계 시장 전망",
      publisher: "한국은행",
      year: 2025,
      evidenceQuote: "한국은행 (2025), 국내 건설기계 시장 전망",
    };
    const result = await resolveReference(
      {
        reference: ref,
        citingDocument: { ...CITING, url: "https://kdi.re.kr/report", publisherDomain: "kdi.re.kr" },
        depth: 0,
      },
      deps,
    );
    expect(seenLocales).toEqual(["ko"]);
    expect(result.status).toBe("skipped");
    expect(result.skipReason).toBe("unresolved");
    expect(result.detail).toBe("metadata_no_match");

    const noSearch = await resolveReference({ reference: ref, citingDocument: CITING, depth: 0 }, {});
    expect(noSearch.skipReason).toBe("unresolved");
    expect(noSearch.detail).toBe("no_url_or_doi");

    const invalidDoi = await resolveReference(
      { reference: { ...ref, doi: "not-a-doi" }, citingDocument: CITING, depth: 0 },
      {},
    );
    expect(invalidDoi.skipReason).toBe("unresolved");
    expect(invalidDoi.detail).toBe("invalid_doi");
  });
});

describe("resolveReference — skip reasons and gates", () => {
  async function resolveWithOriginal(
    original: SourceFetchResult,
    overrides: Partial<Parameters<typeof resolveReference>[0]> = {},
    deps: ReferenceResolverDeps = {},
    state?: ReturnType<typeof createReferenceResolverState>,
  ) {
    return resolveReference(
      {
        reference: IEA_REF,
        citingDocument: CITING,
        depth: 0,
        claim: { quote: QUOTE },
        marketGeography: "global",
        ...overrides,
      },
      { fetch: async () => original, ...deps },
      state,
    );
  }

  test("fetch failures map to inaccessible or robots_disallowed", async () => {
    const robots = await resolveWithOriginal(failedResult("robots_disallowed"));
    expect(robots.status).toBe("skipped");
    expect(robots.skipReason).toBe("robots_disallowed");
    for (const reason of ["timeout", "http_error", "inaccessible", "pdf_text_empty", "connection_failed"] as const) {
      const r = await resolveWithOriginal(failedResult(reason));
      expect(r.status).toBe("skipped");
      expect(r.skipReason).toBe("inaccessible");
      expect(r.detail).toBe(reason);
    }
    const thrown = await resolveReference(
      { reference: IEA_REF, citingDocument: CITING, depth: 0 },
      {
        fetch: async () => {
          throw new Error("boom");
        },
      },
    );
    expect(thrown.skipReason).toBe("inaccessible");
    expect(thrown.detail).toBe("fetch_failed");
  });

  test("claim quote/number mismatches are rejected as quote_mismatch", async () => {
    const missingQuote = await resolveWithOriginal(originalResult(), {
      claim: { quote: "this sentence is completely absent from the original text" },
    });
    expect(missingQuote.status).toBe("skipped");
    expect(missingQuote.skipReason).toBe("quote_mismatch");
    expect(missingQuote.detail).toContain("quote:");

    const missingNumber = await resolveWithOriginal(originalResult(), {
      claim: { quote: QUOTE, number: 999 },
    });
    expect(missingNumber.skipReason).toBe("quote_mismatch");
    expect(missingNumber.detail).toBe("number_not_found");

    const geographyEvidenceMissing = await resolveWithOriginal(originalResult(), {
      claim: { quote: QUOTE, geographyEvidence: "evidence not present in original" },
    });
    expect(geographyEvidenceMissing.skipReason).toBe("quote_mismatch");
    expect(geographyEvidenceMissing.detail).toBe("geography_evidence_not_found");
  });

  test("geography, period window and unit/fx failures are rejected as scope_mismatch", async () => {
    const scope = await resolveWithOriginal(originalResult(), { marketGeography: "domestic" });
    expect(scope.status).toBe("skipped");
    expect(scope.skipReason).toBe("scope_mismatch");
    expect(scope.detail).toContain("geography:");

    const domesticText = originalResult({
      text: "국내 시장 규모는 3,200억 원으로 추정되며 국내 제조사가 주도합니다.",
      title: "국내 시장 보고서",
    });
    const domesticRef: ExtractedReference = {
      ...IEA_REF,
      title: "국내 시장 보고서",
      url: "https://www.bok.or.kr/domestic-report",
    };
    const domesticClaim = { quote: "국내 시장 규모는 3,200억 원으로 추정되며", geographyEvidence: "국내 시장" };
    const okDomestic = await resolveReference(
      {
        reference: domesticRef,
        citingDocument: CITING,
        depth: 0,
        claim: domesticClaim,
        marketGeography: "domestic",
      },
      { fetch: async () => domesticText },
    );
    expect(okDomestic.status).toBe("resolved");
    expect(okDomestic.verifiedItem?.marketGeography).toBe("domestic");
    const wrongGeo = await resolveReference(
      {
        reference: domesticRef,
        citingDocument: CITING,
        depth: 0,
        claim: domesticClaim,
        marketGeography: "global",
      },
      { fetch: async () => domesticText },
    );
    expect(wrongGeo.skipReason).toBe("scope_mismatch");

    const period = await resolveWithOriginal(originalResult(), {
      claim: { quote: QUOTE, year: 2040 },
    });
    expect(period.skipReason).toBe("scope_mismatch");
    expect(period.detail).toContain("period_out_of_window");

    const unitMissing = await resolveWithOriginal(originalResult(), {
      claim: { quote: QUOTE, value: 100, unit: "krw_b" },
    });
    expect(unitMissing.skipReason).toBe("scope_mismatch");
    expect(unitMissing.detail).toBe("unit:fx_rate_missing");

    const unitOk = await resolveWithOriginal(originalResult(), {
      claim: { quote: QUOTE, value: 1350, unit: "krw_eok", fxRate: 1350, fxDate: "2026-12-15", year: 2025 },
    });
    expect(unitOk.status).toBe("resolved");
    expect(unitOk.verifiedItem?.sizeB).toBeCloseTo(0.1, 10);
    expect(unitOk.verifiedItem?.originalUnit).toBe("krw_eok");
  });

  test("identity mismatch and empty original text are unresolved", async () => {
    const identity = await resolveWithOriginal(originalResult({ title: "Completely Different Topic" }), {
      reference: { ...IEA_REF, title: "Global EV Outlook 2025" },
    });
    expect(identity.skipReason).toBe("unresolved");
    expect(identity.detail).toContain("identity_mismatch");

    const empty = await resolveWithOriginal(originalResult({ text: "   " }));
    expect(empty.skipReason).toBe("unresolved");
    expect(empty.detail).toBe("empty_original_text");
  });

  test("already_visited blocks normalized URL cycles incl. citing document itself and DOIs", async () => {
    let fetches = 0;
    const state = createReferenceResolverState({
      visitedUrls: ["https://www.iea.org/reports/global-ev-outlook-2025/?utm_source=newsletter"],
      visitedDois: ["10.1234/ev2025"],
    });
    const deps: ReferenceResolverDeps = {
      fetch: async () => {
        fetches++;
        return originalResult();
      },
    };
    const byUrl = await resolveReference({ reference: IEA_REF, citingDocument: CITING, depth: 0 }, deps, state);
    expect(byUrl.skipReason).toBe("already_visited");
    const byDoi = await resolveReference(
      {
        reference: { ...IEA_REF, url: undefined, doi: "10.1234/ev2025" },
        citingDocument: CITING,
        depth: 0,
      },
      deps,
      state,
    );
    expect(byDoi.skipReason).toBe("already_visited");
    expect(fetches).toBe(0);

    const cycle = await resolveReference(
      {
        reference: { ...IEA_REF, url: CITING.url },
        citingDocument: CITING,
        depth: 0,
      },
      deps,
    );
    expect(cycle.skipReason).toBe("already_visited");
  });

  test("duplicate_republished skips documents with the same text fingerprint", async () => {
    const text = ORIGINAL_TEXT;
    const state = createReferenceResolverState({ seenFingerprints: [textFingerprint(text) as string] });
    const dup = await resolveWithOriginal(originalResult({ text }), {}, {}, state);
    expect(dup.skipReason).toBe("duplicate_republished");

    // Same text as the citing document itself is also a republished duplicate.
    const selfState = createReferenceResolverState();
    const self = await resolveWithOriginal(
      originalResult({ text: `${ORIGINAL_TEXT} ${ORIGINAL_TEXT}` }),
      { citingDocument: { ...CITING, text: `${ORIGINAL_TEXT} ${ORIGINAL_TEXT}` } },
      {},
      selfState,
    );
    expect(self.skipReason).toBe("duplicate_republished");
  });

  test("depth limit stops at 2 hops", async () => {
    let fetches = 0;
    const depth2 = await resolveReference(
      { reference: IEA_REF, citingDocument: CITING, depth: MAX_REFERENCE_HOPS },
      {
        fetch: async () => {
          fetches++;
          return originalResult();
        },
      },
    );
    expect(depth2.skipReason).toBe("depth_limit");
    expect(fetches).toBe(0);

    const depth1 = await resolveReference(
      { reference: IEA_REF, citingDocument: CITING, depth: 1 },
      { fetch: async () => originalResult() },
    );
    expect(depth1.status).toBe("resolved");
    expect(depth1.lineage.depth).toBe(2);
  });

  test("budget accounting returns budget_exhausted for fetch and search", async () => {
    let fetches = 0;
    const state = createReferenceResolverState({ maxFetches: 1 });
    const deps: ReferenceResolverDeps = {
      fetch: async (url) => {
        fetches++;
        return originalResult({ url });
      },
    };
    const first = await resolveReference(
      { reference: IEA_REF, citingDocument: CITING, depth: 0, claim: { quote: QUOTE }, marketGeography: "global" },
      deps,
      state,
    );
    expect(first.status).toBe("resolved");
    const second = await resolveReference(
      {
        reference: { ...IEA_REF, url: "https://www.iea.org/reports/other", doi: undefined },
        citingDocument: CITING,
        depth: 0,
        claim: { quote: QUOTE },
        marketGeography: "global",
      },
      deps,
      state,
    );
    expect(second.skipReason).toBe("budget_exhausted");
    expect(second.detail).toBe("fetch_budget");
    expect(fetches).toBe(1);
    expect(state.fetchesUsed).toBe(1);

    let searchCalls = 0;
    const searchState = createReferenceResolverState({ maxSearches: 0 });
    const noUrlRef: ExtractedReference = { ...IEA_REF, url: undefined, doi: undefined };
    const noBudget = await resolveReference(
      { reference: noUrlRef, citingDocument: CITING, depth: 0 },
      {
        search: async () => {
          searchCalls++;
          return [];
        },
      },
      searchState,
    );
    expect(noBudget.skipReason).toBe("budget_exhausted");
    expect(noBudget.detail).toBe("search_budget");
    expect(searchCalls).toBe(0);
  });

  test("injected verify dependency controls verification outcome", async () => {
    const calls: Array<{ url?: string; marketGeography?: string }> = [];
    const ok = await resolveReference(
      { reference: IEA_REF, citingDocument: CITING, depth: 0, marketGeography: "global" },
      {
        fetch: async () => originalResult(),
        verify: (ctx) => {
          calls.push({ url: ctx.original.finalUrl, marketGeography: ctx.marketGeography });
          return {
            ok: true,
            verification: "text_only",
            verifiedItem: { year: 2025, verification: "text_only" },
          };
        },
      },
    );
    expect(ok.status).toBe("resolved");
    expect(ok.lineage.verification).toBe("text_only");
    expect(ok.verifiedItem).toEqual({ year: 2025, verification: "text_only" });
    expect(calls).toEqual([{ url: originalResult().finalUrl, marketGeography: "global" }]);

    const refused = await resolveReference(
      { reference: IEA_REF, citingDocument: CITING, depth: 0 },
      {
        fetch: async () => originalResult(),
        verify: () => ({ ok: false, skipReason: "quote_mismatch", detail: "custom refusal" }),
      },
    );
    expect(refused.status).toBe("skipped");
    expect(refused.skipReason).toBe("quote_mismatch");
    expect(refused.detail).toBe("custom refusal");
    expect(refused.lineage.verification).toBe("unverified");
    expect(refused.verifiedItem).toBeUndefined();
  });

  test("defaultVerifyReference text_only when no claim is supplied", () => {
    const decision = defaultVerifyReference({ reference: IEA_REF, original: originalResult() });
    expect(decision.ok).toBe(true);
    expect(decision.verification).toBe("text_only");
    expect(decision.verifiedItem?.verification).toBe("text_only");
  });
});

describe("resolveReferencesForDocument", () => {
  const citingText = `Industry report.

References

[1] IEA (2025), Global EV Outlook 2025, https://www.iea.org/reports/global-ev-outlook-2025
[2] OECD (2024), Industry Outlook 2024, https://oecd.org/industry-outlook-2024
`;

  test("resolves originals, keeps unresolved out of the verified pool, and sets lineage depth", async () => {
    const fetched: string[] = [];
    const deps: ReferenceResolverDeps = {
      fetch: async (url) => {
        fetched.push(url);
        if (hostMatchesDomain(new URL(url).hostname, "iea.org")) {
          return originalResult({ url, finalUrl: url });
        }
        return originalResult({
          url,
          finalUrl: url,
          title: "Industry Outlook 2024",
          text: "This OECD document discusses different industry trends without the cited claim.",
        });
      },
    };
    const state = createReferenceResolverState();
    const result = await resolveReferencesForDocument(
      {
        citingDocument: {
          url: "https://kdi.re.kr/citing-report",
          label: "KDI 산업 리포트",
          depth: 0,
          text: citingText,
          links: [],
        },
        claim: { quote: QUOTE },
        marketGeography: "global",
      },
      deps,
      state,
    );
    expect(result.references).toHaveLength(2);
    expect(result.resolved).toHaveLength(1);
    expect(result.skipped).toHaveLength(1);
    expect(fetched).toHaveLength(2);
    expect(result.skipped[0].skipReason).toBe("quote_mismatch");
    expect(result.skipped[0].verifiedItem).toBeUndefined();
    expect(result.verifiedItems).toHaveLength(1);
    expect(result.verifiedItems[0].lineage).toMatchObject({
      kind: "cited_reference",
      depth: 1,
      citedFromUrl: "https://kdi.re.kr/citing-report",
      citedFromLabel: "KDI 산업 리포트",
      citedFromQuote: QUOTE,
      resolution: "explicit_url",
      verification: "quote_verified",
    });
    expect(result.verifiedItems[0].verifiedItem.quote).toBe(QUOTE);
    expect(result.verifiedItems[0].original.url).toBe("https://www.iea.org/reports/global-ev-outlook-2025");
    expect(state.fetchesUsed).toBe(2);
    // The citing document URL is in the visited set (cycle prevention).
    expect(state.visited.has(canonicalReferenceUrlKey("https://kdi.re.kr/citing-report"))).toBe(true);
  });

  test("depth 1 documents resolve references at lineage depth 2; depth 2 documents stop", async () => {
    const deps: ReferenceResolverDeps = { fetch: async (url) => originalResult({ url, finalUrl: url }) };
    const atDepth1 = await resolveReferencesForDocument(
      {
        citingDocument: {
          url: "https://kdi.re.kr/depth1",
          depth: 1,
          text: `References\n\n[1] IEA (2025), Global EV Outlook 2025, https://www.iea.org/reports/global-ev-outlook-2025`,
          links: [],
        },
        claim: { quote: QUOTE },
        marketGeography: "global",
      },
      deps,
    );
    expect(atDepth1.resolved).toHaveLength(1);
    expect(atDepth1.resolved[0].lineage.depth).toBe(2);

    let fetches = 0;
    const atDepth2 = await resolveReferencesForDocument(
      {
        citingDocument: { url: "https://kdi.re.kr/depth2", depth: 2, text: citingText, links: [] },
        claim: { quote: QUOTE },
      },
      {
        fetch: async () => {
          fetches++;
          return originalResult();
        },
      },
    );
    expect(atDepth2).toEqual({ references: [], resolved: [], skipped: [], verifiedItems: [] });
    expect(fetches).toBe(0);
  });

  test("max references per document, cycle back to citing URL, and shared budget across documents", async () => {
    const lines = Array.from(
      { length: 7 },
      (_, i) => `[${i + 1}] Org${i} (2025), Global EV Outlook 2025 ${i}, https://www.iea.org/reports/r${i}`,
    );
    const manyRefsText = `References\n\n${lines.join("\n")}`;
    let fetches = 0;
    const deps: ReferenceResolverDeps = {
      fetch: async (url) => {
        fetches++;
        // Distinct body per URL so the text-fingerprint duplicate check does not fire.
        return originalResult({ url, finalUrl: url, text: `${ORIGINAL_TEXT} Source: ${url}` });
      },
    };
    const state = createReferenceResolverState({ maxFetches: 3 });
    const result = await resolveReferencesForDocument(
      {
        citingDocument: { url: "https://kdi.re.kr/many", depth: 0, text: manyRefsText, links: [] },
        claim: { quote: QUOTE },
        marketGeography: "global",
        maxRefs: 5,
      },
      deps,
      state,
    );
    expect(result.references).toHaveLength(5);
    expect(fetches).toBe(3);
    expect(result.resolved).toHaveLength(3);
    expect(result.skipped).toHaveLength(2);
    expect(result.skipped.every((s) => s.skipReason === "budget_exhausted")).toBe(true);

    const cycleText = `References\n\n[1] Self (2025), Same report, https://kdi.re.kr/self-cite`;
    const cycle = await resolveReferencesForDocument(
      {
        citingDocument: { url: "https://kdi.re.kr/self-cite", depth: 0, text: cycleText, links: [] },
      },
      {
        fetch: async () => {
          fetches++;
          return originalResult();
        },
      },
    );
    expect(cycle.references).toHaveLength(1);
    expect(cycle.skipped[0].skipReason).toBe("already_visited");
    expect(fetches).toBe(3);
    expect(DEFAULT_MAX_REFERENCE_FETCHES).toBeGreaterThanOrEqual(1);
  });
});
