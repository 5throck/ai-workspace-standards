// @version 1.0.0
/**
 * S1 market geography scope (design §7, D-P14–D-P20, D-17–D-26, F-3/F-4/F-5/F-8/F-9/F-10)
 * + section scope (SECTION_SCOPE) + country reconciliation pure checks.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkCountryReconciliation,
  judgeCandidateGeography,
  judgeGeographyFromEvidence,
  LEGACY_REFERENCE_FAILURE_CODE,
  selectPrimarySource,
  type PrimarySourceCandidate,
} from "../../app/web-next/lib/market-pinning.ts";
import {
  carveInComplete,
  checkSectionScope,
  dedupeRegulatoryComparison,
  normalizeJurisdictions,
  parseRegulatoryJurisdictions,
} from "../../app/web-next/lib/section-scope.ts";
import {
  buildCountryCaptureSummary,
  buildDomesticKrRow,
  normalizeCaptureUnit,
  prepareCountryRows,
} from "../../app/web-next/lib/country-capture.ts";
import { checkMatrixConsistency, type SizingMatrix } from "../../app/web-next/lib/market-sizing.ts";
import { resolveCountryRegion } from "../../app/web-next/lib/geo-bridge.ts";
import { COUNTRY_TAXONOMY_VERSION, normalizeCountryLabel } from "../../app/web-next/lib/country-taxonomy.ts";
import { deriveReferenceView, type ExternalReferenceRow } from "../../app/web-next/lib/market-calibration.ts";

const cand = (over: Partial<PrimarySourceCandidate> = {}): PrimarySourceCandidate => ({
  label: "src",
  url: "https://example.com/src",
  origin: "pool",
  capturedFrom: "web_research",
  evidenceClass: "verified",
  sizeB: 100,
  year: 2026,
  marketGeographyDeclared: "global",
  web: true,
  ...over,
});

describe("market geography judgement (D-21/F-3)", () => {
  test("deterministic token rule: domestic/global/ambiguous; evidence exact match only", () => {
    expect(judgeGeographyFromEvidence("South Korea market size 2026")).toMatchObject({ state: "stated_domestic" });
    expect(judgeGeographyFromEvidence("global market size")).toMatchObject({ state: "stated_global" });
    expect(judgeGeographyFromEvidence("worldwide revenue")).toMatchObject({ state: "stated_global" });
    expect(judgeGeographyFromEvidence("Asia-Pacific report")).toMatchObject({ state: "ambiguous" });
    expect(judgeGeographyFromEvidence("South Korea and global market")).toMatchObject({ state: "ambiguous" });
    expect(judgeGeographyFromEvidence("")).toMatchObject({ state: "ambiguous" });
  });

  test("domestic rejects world-total source; global rejects KR-only source (H-P7)", () => {
    const world = cand({ label: "Global report", marketGeographyDeclared: "global", poolIndex: 0 });
    const krOnly = cand({ label: "Korea report", marketGeographyDeclared: "domestic", poolIndex: 1 });
    const dom = selectPrimarySource({ marketGeography: "domestic", candidates: [world, krOnly] });
    expect(dom.selected?.label).toBe("Korea report");
    expect(dom.skipped.find((s) => s.label === "Global report")?.reason).toBe("scope_mismatch");
    const glob = selectPrimarySource({ marketGeography: "global", candidates: [world, krOnly] });
    expect(glob.selected?.label).toBe("Global report");
    expect(glob.skipped.find((s) => s.label === "Korea report")?.reason).toBe("scope_mismatch");
    // domestic with only world sources → no fallback, selected null
    const noneDom = selectPrimarySource({ marketGeography: "domestic", candidates: [world] });
    expect(noneDom.selected).toBeNull();
    expect(noneDom.skipped[0].reason).toBe("scope_mismatch");
  });

  test("ambiguous is ineligible; derived total×share is not a domestic size candidate (H-P8)", () => {
    const ambiguous = cand({ marketGeographyDeclared: undefined, marketGeographyEvidence: "industry report" });
    const res = selectPrimarySource({ marketGeography: "domestic", candidates: [ambiguous] });
    expect(res.selected).toBeNull();
    expect(res.skipped[0].reason).toBe("geography_ambiguous");
    const derived = cand({
      label: "World × KR share",
      marketGeographyDeclared: "domestic",
      derivedFromTotalShare: true,
    });
    expect(judgeCandidateGeography({ derivedFromTotalShare: true }).derivedFromTotalShare).toBe(true);
    const d = selectPrimarySource({ marketGeography: "domestic", candidates: [derived] });
    expect(d.selected).toBeNull();
    expect(d.skipped[0].reason).toBe("not_stated_domestic");
  });

  test("domestic KR-only matrix shape: 1 region KR weight 100, n=1 consistency passes, regionTotal/global2026 work", () => {
    const m = {
      anchor: { sources: [], total: 10 },
      regions: [{ code: "KR", label: "한국", weight: 100, mix: { segA: 40, segB: 60 } }],
      baseline2026: { KR: { segA: 4, segB: 6 } },
      cagrBase: { KR: { segA: 0.07, segB: 0.09 } },
      segments: [
        { code: "segA", label: "A" },
        { code: "segB", label: "B" },
      ],
    } as unknown as SizingMatrix;
    expect(checkMatrixConsistency(m)).toEqual([]);
    const krCountries = resolveCountryRegion("KR", ["KR"]);
    expect(krCountries.ok).toBe(true);
  });
});

describe("section scope (D-18/D-20/D-23/D-24/D-25, R-12)", () => {
  test("domestic hard blocks: non-KR demand, non-Korean regulatory; warns competitive missing Korea presence", () => {
    const res = checkSectionScope({
      marketGeography: "domestic",
      sectionScopes: { competitive: "domestic", demandPipeline: "domestic", regulatoryComparison: "domestic" },
      competitive: {
        scope: "domestic",
        structure: "x",
        players: [
          { name: "한국 법인", koreaPresence: true, koreaEvidenceType: "legal_entity" },
          { name: "외국 기업", koreaPresence: false, koreaEvidenceType: "none" },
          { name: "미평가", koreaEvidenceType: "unknown" },
        ],
      },
      demandPipeline: [
        { project: "한국 프로젝트", scope: "domestic", jurisdiction: "KR" },
        { project: "해외 프로젝트", scope: "domestic", jurisdiction: "US" },
      ],
      regulatoryComparison: [
        { jurisdiction: "KR", jurisdictions: ["KR"], item: "한국 규제", scope: "domestic" },
        { jurisdiction: "US", jurisdictions: ["US"], item: "미국 규제", scope: "domestic" },
      ],
    });
    const hard = res.filter((v) => v.code === "SECTION_SCOPE");
    expect(hard.some((v) => /해외 프로젝트/.test(v.detail))).toBe(true);
    expect(hard.some((v) => /미국 규제/.test(v.detail))).toBe(true);
    expect(res.warnings.some((w) => w.code === "korea_presence_unverified" && w.row === "외국 기업")).toBe(true);
    expect(res.warnings.some((w) => w.code === "korea_presence_unverified" && w.row === "미평가")).toBe(true);
    expect(res.sections).toContain("demandPipeline");
    expect(res.sections).toContain("regulatoryComparison");
  });

  test("global hard blocks Korean-only demand/regulatory; allows Korean project with koreaRole and multi-jurisdiction", () => {
    const res = checkSectionScope({
      marketGeography: "global",
      sectionScopes: { demandPipeline: "global", regulatoryComparison: "global" },
      demandPipeline: [
        { project: "한국 단독", scope: "global", jurisdiction: "KR" },
        { project: "글로벌 참여", scope: "global", jurisdiction: "KR", koreaRole: "한국 사업장 공급" },
        { project: "세계 프로젝트", scope: "global", jurisdiction: "US" },
      ],
      regulatoryComparison: [
        { jurisdiction: "KR", jurisdictions: ["KR"], item: "한국 전용", scope: "global" },
        { jurisdiction: "multi", jurisdictions: ["KR", "US"], item: "다관할", scope: "global" },
      ],
    });
    const hard = res.filter((v) => v.code === "SECTION_SCOPE");
    expect(hard.some((v) => /한국 단독/.test(v.detail))).toBe(true);
    expect(hard.some((v) => /한국 전용/.test(v.detail))).toBe(true);
    expect(hard.some((v) => /글로벌 참여|다관할/.test(v.detail))).toBe(false);
  });

  test("competitive global warns Korean-only; regulatoryGlobalNotes is exempt but warns out-of-scope on domestic", () => {
    const globalRes = checkSectionScope({
      marketGeography: "global",
      sectionScopes: { competitive: "global", regulatoryComparison: "global" },
      competitive: {
        scope: "global",
        structure: "x",
        players: [{ name: "KR only", koreaPresence: true, koreaEvidenceType: "legal_entity" }],
      },
      regulatoryComparison: [],
      regulatoryGlobalNotes: [
        { regulator: "FTC", jurisdiction: "US", instrument: "x", affectsKorea: true, scope: "global", basis: "y" },
      ],
    });
    expect(globalRes.filter((v) => v.code === "SECTION_SCOPE").length).toBe(0);
    expect(globalRes.warnings.some((w) => w.code === "global_competitor_unverified" && w.row === "KR only")).toBe(true);
    const domRes = checkSectionScope({
      marketGeography: "domestic",
      sectionScopes: { regulatoryComparison: "domestic" },
      regulatoryComparison: [],
      regulatoryGlobalNotes: [
        { regulator: "FTC", jurisdiction: "US", instrument: "x", affectsKorea: true, scope: "global", basis: "y" },
      ],
    });
    expect(domRes.filter((v) => v.code === "SECTION_SCOPE").length).toBe(0);
    expect(domRes.warnings.some((w) => w.code === "regulatory_global_note_out_of_scope")).toBe(true);
  });

  test("missing scope on new matrix: demand/regulatory hard, competitive warning", () => {
    const res = checkSectionScope({
      marketGeography: "domestic",
      competitive: { scope: undefined, structure: "x", players: [] },
      demandPipeline: [{ project: "p", jurisdiction: "KR" }],
      regulatoryComparison: [{ jurisdiction: "KR", item: "i" }],
    });
    const hard = res.filter((v) => v.code === "SECTION_SCOPE");
    expect(hard.some((v) => /demand row scope unrecorded/.test(v.detail))).toBe(true);
    expect(hard.some((v) => /regulatory row scope unrecorded/.test(v.detail))).toBe(true);
    expect(res.warnings.some((w) => w.code === "scope_unrecorded_competitive")).toBe(true);
  });

  test("regulatory carve-in: four human-authored fields + confirmed; proposed bindsKorea fails closed", () => {
    const complete = {
      bindsKorea: true,
      bindingInstrument: "EU-X",
      koreaImplementingLaw: "국내법",
      effectiveForKorea: "2027-01-01",
      classifiedBy: "counsel",
      classifiedAt: "2026-12-15",
      classificationStatus: "confirmed" as const,
    };
    expect(carveInComplete({ classification: complete })).toBe(true);
    expect(carveInComplete({ classification: { ...complete, classificationStatus: "proposed" } })).toBe(false);
    expect(carveInComplete({ classification: { ...complete, koreaImplementingLaw: "" } })).toBe(false);
    const ok = checkSectionScope({
      marketGeography: "domestic",
      sectionScopes: { regulatoryComparison: "domestic" },
      regulatoryComparison: [
        { jurisdiction: "EU", jurisdictions: ["EU"], item: "carve-in", scope: "domestic", classification: complete },
      ],
    });
    expect(ok.filter((v) => v.code === "SECTION_SCOPE").length).toBe(0);
    const proposed = checkSectionScope({
      marketGeography: "domestic",
      sectionScopes: { regulatoryComparison: "domestic" },
      regulatoryComparison: [
        {
          jurisdiction: "EU",
          jurisdictions: ["EU"],
          item: "proposed",
          scope: "domestic",
          classification: { ...complete, classificationStatus: "proposed" },
        },
      ],
    });
    expect(proposed.filter((v) => v.code === "SECTION_SCOPE").length).toBe(1);
  });

  test("legacy matrices without marketGeography are not retro-filtered (no violations/warnings)", () => {
    const res = checkSectionScope({
      demandPipeline: [{ project: "legacy", jurisdiction: "US" }],
      regulatoryComparison: [{ jurisdiction: "US", item: "legacy" }],
    });
    expect(res.length).toBe(0);
    expect(res.warnings.length).toBe(0);
  });

  test("normalizeJurisdictions: jurisdiction → jurisdictions both directions", () => {
    expect(normalizeJurisdictions({ jurisdiction: "South Korea" })).toEqual(["KR"]);
    expect(normalizeJurisdictions({ jurisdiction: "미국" })).toEqual(["US"]);
    expect(normalizeJurisdictions({ jurisdiction: "legacy", jurisdictions: ["KR", "US"] })).toEqual(["KR", "US"]);
    expect(normalizeJurisdictions({ jurisdiction: "EU", jurisdictions: [] })).toEqual(["EU"]);
  });
});

describe("SECTION_SCOPE regulatory jurisdiction parser + duplicate rows (D-20/D-21)", () => {
  test("parseRegulatoryJurisdictions: empty array falls back to single jurisdiction; absent array too", () => {
    expect(parseRegulatoryJurisdictions({ jurisdictions: [], jurisdiction: "EU" })).toEqual(["EU"]);
    expect(parseRegulatoryJurisdictions({ jurisdiction: "미국" })).toEqual(["US"]);
    expect(parseRegulatoryJurisdictions({ jurisdictions: ["KR", "US"] })).toEqual(["KR", "US"]);
    expect(parseRegulatoryJurisdictions({})).toEqual([]);
    expect(parseRegulatoryJurisdictions({ jurisdictions: [], jurisdiction: "" })).toEqual([]);
  });

  test("parseRegulatoryJurisdictions: country aliases, delimiters, non-country token, dedupe", () => {
    expect(parseRegulatoryJurisdictions({ jurisdiction: "한국" })).toEqual(["KR"]);
    expect(parseRegulatoryJurisdictions({ jurisdiction: "EU/UK" })).toEqual(["EU", "GB"]);
    expect(parseRegulatoryJurisdictions({ jurisdiction: "KR and US" })).toEqual(["KR", "US"]);
    expect(parseRegulatoryJurisdictions({ jurisdiction: "multi" })).toEqual(["MULTI"]);
    expect(parseRegulatoryJurisdictions({ jurisdiction: "EMEA" })).toEqual(["EMEA"]);
    expect(parseRegulatoryJurisdictions({ jurisdiction: "KR/KR/US" })).toEqual(["KR", "US"]);
    expect(parseRegulatoryJurisdictions({ jurisdictions: ["KR", "KR", "US"] })).toEqual(["KR", "US"]);
  });

  test("no jurisdiction on either field stays [] and keeps the fail-closed SECTION_SCOPE block", () => {
    expect(parseRegulatoryJurisdictions({ jurisdictions: [], jurisdiction: undefined })).toEqual([]);
    const res = checkSectionScope({
      marketGeography: "global",
      sectionScopes: { regulatoryComparison: "global" },
      regulatoryComparison: [{ jurisdiction: "—", jurisdictions: [], item: "no-jurisdiction", scope: "global" }],
    });
    const hard = res.filter((v) => v.code === "SECTION_SCOPE");
    expect(hard.some((v) => v.detail.includes("global regulatory row has no jurisdiction"))).toBe(true);
  });

  test("checkSectionScope accepts a single jurisdiction fallback for global EU and domestic KR rows", () => {
    const globalRes = checkSectionScope({
      marketGeography: "global",
      sectionScopes: { regulatoryComparison: "global" },
      regulatoryComparison: [{ jurisdiction: "EU", jurisdictions: [], item: "eu-row", scope: "global" }],
    });
    expect(globalRes.filter((v) => v.code === "SECTION_SCOPE").length).toBe(0);
    const domesticRes = checkSectionScope({
      marketGeography: "domestic",
      sectionScopes: { regulatoryComparison: "domestic" },
      regulatoryComparison: [{ jurisdiction: "KR", jurisdictions: [], item: "kr-row", scope: "domestic" }],
    });
    expect(domesticRes.filter((v) => v.code === "SECTION_SCOPE").length).toBe(0);
  });

  test("dedupeRegulatoryComparison collapses identical scope/jurisdiction-set/item rows", () => {
    const rows = dedupeRegulatoryComparison([
      {
        scope: "global",
        jurisdictions: ["KR", "US"],
        item: "OT·SCADA 감사 및 시험 요건",
        confirmedDirectly: false,
        status: "first",
      },
      {
        scope: "global",
        jurisdictions: ["US", "KR"],
        item: "  ot·scada 감사 및 시험 요건 ",
        confirmedDirectly: true,
        sourceUrl: "https://example.test/a",
        status: "second",
      },
      {
        scope: "global",
        jurisdictions: ["KR", "US"],
        item: "different item",
        confirmedDirectly: false,
        sourceUrl: "https://example.test/b",
        status: "third",
      },
      {
        scope: "domestic",
        jurisdictions: ["KR", "US"],
        item: "OT·SCADA 감사 및 시험 요건",
        confirmedDirectly: false,
        status: "fourth",
      },
      {
        scope: "global",
        jurisdictions: ["KR"],
        item: "OT·SCADA 감사 및 시험 요건",
        confirmedDirectly: false,
        status: "fifth",
      },
    ]);
    expect(rows.length).toBe(4);
    expect(rows[0]).toMatchObject({
      scope: "global",
      item: "OT·SCADA 감사 및 시험 요건",
      confirmedDirectly: true,
      sourceUrl: "https://example.test/a",
      status: "first",
    });
    expect(rows[0].jurisdictions).toEqual(["KR", "US"]);
    expect(rows[1].item).toBe("different item");
    expect(rows.map((r) => r.status)).toEqual(["first", "third", "fourth", "fifth"]);
    // first row's sourceUrl is kept over a later one
    const kept = dedupeRegulatoryComparison([
      { scope: "global", jurisdictions: ["EU"], item: "x", confirmedDirectly: false, sourceUrl: "https://first.test" },
      { scope: "global", jurisdictions: ["EU"], item: "X", confirmedDirectly: true, sourceUrl: "https://second.test" },
    ]);
    expect(kept.length).toBe(1);
    expect(kept[0].sourceUrl).toBe("https://first.test");
    expect(kept[0].confirmedDirectly).toBe(true);
  });

  test("pipeline source wiring uses the shared parser and dedupe (no local parser)", () => {
    const src = readFileSync(join(import.meta.dirname, "../../app/web-next/lib/market-sizing-pipeline.ts"), "utf8");
    expect(src.includes("parseJurisdictionsFromRow")).toBe(false);
    expect(src.includes("parseRegulatoryJurisdictions")).toBe(true);
    expect(src.includes("dedupeRegulatoryComparison")).toBe(true);
  });
});

describe("country capture helpers + COUNTRY_RECONCILIATION (D-11, D-12, F-12)", () => {
  test("label normalization: unique alias only; ambiguous/group/non-country recorded", () => {
    const kr = normalizeCountryLabel("South Korea");
    expect("iso2" in kr && kr.iso2).toBe("KR");
    expect("iso2" in normalizeCountryLabel("대한민국")).toBe(true);
    expect(normalizeCountryLabel("EMEA")).toMatchObject({ reason: "not_country" });
    expect(normalizeCountryLabel("Neverland")).toMatchObject({ reason: "no_alias" });
    expect(COUNTRY_TAXONOMY_VERSION.length).toBeGreaterThan(0);
  });

  test("prepareCountryRows: derived needs derivation; unknown unit unresolved; duplicate batch rows collapse preferring stated; domestic keeps KR only", () => {
    const prep = prepareCountryRows({
      marketGeography: "global",
      rows: [
        { countryLabel: "United States", metric: "size", value: 30, unit: "usd_b", year: 2026, valueStatus: "stated" },
        {
          countryLabel: "USA",
          metric: "size",
          value: 31,
          unit: "usd_b",
          year: 2026,
          valueStatus: "derived",
          derivation: "x",
        },
        { countryLabel: "South Korea", metric: "size", value: 4, unit: "usd_b", year: 2026, valueStatus: "derived" },
        { countryLabel: "Germany", metric: "size", value: 3, unit: "bogus", year: 2026, valueStatus: "stated" },
        { countryLabel: "EMEA", metric: "share", value: 20, unit: "pct", year: 2026, valueStatus: "stated" },
      ],
    });
    expect(prep.rows.length).toBe(1); // duplicate USA collapsed to stated
    expect(prep.rows[0]).toMatchObject({ isoCode: "US", value: 30, valueStatus: "stated" });
    expect(prep.unresolved.map((u) => u.reason).sort()).toEqual(["missing_derivation", "no_unit", "not_country"]);
    const dom = prepareCountryRows({
      marketGeography: "domestic",
      rows: [
        { countryLabel: "South Korea", metric: "size", value: 10, unit: "usd_b", year: 2026, valueStatus: "stated" },
        { countryLabel: "United States", metric: "size", value: 50, unit: "usd_b", year: 2026, valueStatus: "stated" },
      ],
    });
    expect(dom.rows.map((r) => r.isoCode)).toEqual(["KR"]);
    expect(dom.droppedOutOfScope).toBe(1);
    expect(normalizeCaptureUnit("share", "pct")).toBe("pct");
    expect(normalizeCaptureUnit("size", "nonsense")).toBeNull();
  });

  test("share sum tolerance min(n×0.5pp, 3.0pp); size tolerance max(0.005×S_total, $0.06B); derived 1e-6", () => {
    const shareOk = checkCountryReconciliation({
      rows: [
        { isoCode: "US", metric: "share", value: 50.5, year: 2026, basis: "revenue" },
        { isoCode: "KR", metric: "share", value: 50, year: 2026, basis: "revenue" },
      ],
    });
    expect(shareOk.status).toBe("pass");
    expect(shareOk.tolerances.sharePp).toBe(1.0); // n=2 × 0.5
    const shareBad = checkCountryReconciliation({
      rows: [
        { isoCode: "US", metric: "share", value: 60, year: 2026 },
        { isoCode: "KR", metric: "share", value: 30, year: 2026 },
      ],
    });
    expect(shareBad.status).toBe("fail");
    expect(shareBad.violations[0].code).toBe("COUNTRY_RECONCILIATION");
    // cap at 3.0pp for n large
    const many = Array.from({ length: 8 }, (_, i) => ({
      isoCode: `C${i}`,
      metric: "share" as const,
      value: i === 0 ? 90 : 0,
      year: 2026,
    }));
    expect(checkCountryReconciliation({ rows: many }).tolerances.sharePp).toBe(3.0);
    // size tolerance
    const sizeBad = checkCountryReconciliation({
      rows: [{ isoCode: "US", metric: "size", value: 5, year: 2026 }],
      sourceTotal: 10,
    });
    expect(sizeBad.status).toBe("fail"); // tolerance 0.06 < 5 off
    const sizeOk = checkCountryReconciliation({
      rows: [{ isoCode: "US", metric: "size", value: 9.98, year: 2026 }],
      sourceTotal: 10,
    });
    expect(sizeOk.status).toBe("pass");
    // derived row mismatch > 1e-6
    const derivedBad = checkCountryReconciliation({
      rows: [
        {
          isoCode: "KR",
          metric: "size",
          value: 1,
          year: 2026,
          valueStatus: "derived",
          derivation: "total×share",
          recomputedValue: 1.001,
        },
      ],
    });
    expect(derivedBad.status).toBe("fail");
    // missing derivation
    const noDeriv = checkCountryReconciliation({
      rows: [{ isoCode: "KR", metric: "size", value: 1, year: 2026, valueStatus: "derived", derivation: "" }],
    });
    expect(noDeriv.status).toBe("fail");
    // no rows → not_applicable (not a fake pass)
    expect(checkCountryReconciliation({ rows: [] }).status).toBe("not_applicable");
    // region cross-check not_applicable when source did not publish membership
    expect(shareOk.regionCheck).toBe("not_applicable");
  });

  test("domestic KR row: stated for 2026, derived + formula for projected year; KR total = anchor", () => {
    const stated = buildDomesticKrRow({
      label: "South Korea",
      anchorTotal: 12,
      primaryYear: 2026,
      primaryCagr: 0.08,
      primarySizeB: 12,
    });
    expect(stated[0].valueStatus).toBe("stated");
    expect(stated[0].value).toBe(12);
    const derived = buildDomesticKrRow({
      label: "South Korea",
      anchorTotal: 12,
      primaryYear: 2025,
      primaryCagr: 0.08,
      primarySizeB: 11.1,
    });
    expect(derived[0].valueStatus).toBe("derived");
    expect(derived[0].derivation).toContain("2026");
    const summary = buildCountryCaptureSummary({ capturedRows: 1, unresolvedLabels: 0, reconciliation: "pass" });
    expect(summary).toMatchObject({ status: "captured", capturedRows: 1, reconciliation: "pass" });
    expect(
      buildCountryCaptureSummary({ capturedRows: 0, unresolvedLabels: 0, reconciliation: "not_applicable" }).status,
    ).toBe("not_applicable");
  });
});

describe("deriveReferenceView — legacy incomplete flags (D-3/D-4/D-8)", () => {
  const baseRow = (over: Partial<ExternalReferenceRow> = {}): ExternalReferenceRow => ({
    id: "mer-view-1",
    industry_id: "ind-1",
    version_no: 1,
    source_label: "참조",
    source_url: null,
    target_year: 2030,
    external_cagr_pct: 8,
    external_size_b: 10 * 1.08 ** 4,
    captured_from: "user",
    created_by: "test",
    created_at: "2026-12-15T00:00:00.000Z",
    superseded_at: null,
    superseded_by: null,
    market_geography: "global",
    base_year: 2026,
    base_size_b: 10,
    ...over,
  });

  test("complete reference → legacy_incomplete false, missing_fields [], still eligible", () => {
    const view = deriveReferenceView(baseRow());
    expect(view.legacy_incomplete).toBe(false);
    expect(view.missing_fields).toEqual([]);
    expect(view.primaryEligible).toBe(true);
    expect(view.market_geography).toBe("global");
  });

  test("DataM shape → all three missing fields, ineligible with legacy code, unspecified geography preserved", () => {
    const view = deriveReferenceView(
      baseRow({
        target_year: 2035,
        external_cagr_pct: 11,
        external_size_b: 14.73,
        market_geography: null,
        base_year: null,
        base_size_b: null,
      }),
    );
    expect(view.legacy_incomplete).toBe(true);
    expect(view.missing_fields).toEqual(["base_year", "base_size_b", "market_geography"]);
    expect(view.market_geography).toBe("unspecified");
    expect(view.primaryEligible).toBe(false);
    expect(view.reason).toBe(LEGACY_REFERENCE_FAILURE_CODE);
  });

  test("zero base_size and bad geography count as missing; basis-year horizon uses +5/-4 helper", () => {
    const zeroSize = deriveReferenceView(baseRow({ base_size_b: 0 }));
    expect(zeroSize.legacy_incomplete).toBe(true);
    expect(zeroSize.missing_fields).toEqual(["base_size_b"]);
    const badGeo = deriveReferenceView(baseRow({ market_geography: "both" as never }));
    expect(badGeo.legacy_incomplete).toBe(true);
    expect(badGeo.missing_fields).toEqual(["market_geography"]);
    expect(badGeo.market_geography).toBe("unspecified");
    // complete but out of forward horizon (+5 max) → period_too_far
    const far = deriveReferenceView(
      baseRow({ base_year: 2032, target_year: 2035, base_size_b: 10, external_cagr_pct: 8, external_size_b: null }),
    );
    expect(far.legacy_incomplete).toBe(false);
    expect(far.primaryEligible).toBe(false);
    expect(far.reason).toBe("period_too_far");
    const at2031 = deriveReferenceView(
      baseRow({ base_year: 2031, target_year: 2035, base_size_b: 10, external_cagr_pct: 8, external_size_b: null }),
    );
    expect(at2031.legacy_incomplete).toBe(false);
    expect(at2031.primaryEligible).toBe(true);
  });

  test("recorded reference without geography is blocked for a scoped analysis (scope unspecified)", () => {
    const legacyRef = cand({
      label: "Legacy ref",
      origin: "recorded_reference",
      capturedFrom: "user",
      referenceId: "mer-legacy",
      marketGeographyDeclared: undefined,
      marketGeographyEvidence: null,
    });
    const res = selectPrimarySource({ marketGeography: "global", candidates: [legacyRef] });
    expect(res.selected).toBeNull();
    expect(res.userReferenceConflict?.code).toBe("reference_scope_unspecified");
  });
});
