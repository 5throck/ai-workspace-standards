// @version 1.0.0
/**
 * Design 2026-12-15-overseas-financial-sourcing §2 (OV-F-02/10/19):
 * jurisdiction/listing hint → deterministic source precedence (US/FPI → SEC,
 * conflict waits for a human), reserved jurisdictions, NO_OFFICIAL_SOURCE,
 * manifest completeness and tier rules (A enabled, B/C schema_only, no D row).
 */
import { describe, expect, test } from "bun:test";
import {
  checkSourceFetchable,
  getRegistryRecord,
  isSourceEnabled,
  publicRegistryRecord,
  resolveEligibleSources,
  tierAllowsRatioInput,
  tierAllowsVerifiedFact,
  validateRegistryManifest,
} from "../../app/web-next/lib/financial-source-registry.ts";
import {
  REQUIRED_SOURCE_RECORD_FIELDS,
  SOURCE_MANIFEST,
  SEC_EDGAR_ALLOWED_HOSTS,
  validateSourceRegistryRecord,
} from "../../app/web-next/lib/financial-source-manifest.ts";

describe("financial-source-registry — jurisdiction mapping", () => {
  test("US domicile resolves deterministically to SEC EDGAR", () => {
    const r = resolveEligibleSources({ country_iso: "US" });
    expect(r.status).toBe("ok");
    expect(r.reasonCode).toBeUndefined();
    expect(r.primary?.sourceCode).toBe("sec_edgar");
    expect(r.primary?.tier).toBe("A");
    expect(r.primary?.tierState).toBe("enabled");
    expect(r.primary?.adapterType).toBe("structured_api");
    expect(r.primary?.rateLimitPerSecond).toBe(10);
    expect(r.primary?.uaConfigKey).toBe("CO_NEWBIZ_SEC_USER_AGENT");
    expect(r.primary?.allowedHosts).toEqual([...SEC_EDGAR_ALLOWED_HOSTS]);
    expect(r.primary?.attributionText).toContain("SEC EDGAR");
    expect(r.requiresHumanConfirmation).toBe(false);
  });

  test("US listing hint for a foreign domicile (FPI) makes SEC eligible first; confirmed CIK disambiguates", () => {
    const conflict = resolveEligibleSources({
      country_iso: "IE",
      exchange: "NYSE",
      ticker: "exmp",
      listing_jurisdictions: ["US"],
    });
    // Cross-jurisdiction hint without a confirmed CIK → human confirmation.
    expect(conflict.status).toBe("ambiguous");
    expect(conflict.reasonCode).toBe("IDENTIFIER_AMBIGUOUS");
    expect(conflict.ambiguity?.detail).toBe("JURISDICTION_HINT_CONFLICT");
    expect(conflict.requiresHumanConfirmation).toBe(true);
    expect(conflict.primary).toBeNull();
    expect(conflict.eligible[0].sourceCode).toBe("sec_edgar");
    expect(conflict.eligible[0].reason).toBe("us_listing_hint_fpi");
    expect(conflict.eligible.map((e) => e.sourceCode)).toContain("esef_bris");

    const fpi = resolveEligibleSources({
      country_iso: "IE",
      exchange: "NYSE",
      ticker: "EXMP",
      listing_jurisdictions: ["US"],
      cik: "320193",
    });
    expect(fpi.status).toBe("ok");
    expect(fpi.requiresHumanConfirmation).toBe(false);
    expect(fpi.primary?.sourceCode).toBe("sec_edgar");
    expect(fpi.primary?.reason).toBe("sec_cik_confirmed");
    expect(fpi.hints.cik).toBe("0000320193");
  });

  test("conflicting hints (GB domicile + NYSE without CIK) wait for a human pick", () => {
    const r = resolveEligibleSources({ country_iso: "GB", exchange: "NYSE" });
    expect(r.status).toBe("ambiguous");
    expect(r.requiresHumanConfirmation).toBe(true);
    expect(r.reasonCode).toBe("IDENTIFIER_AMBIGUOUS");
    expect(r.eligible.map((e) => e.sourceCode)).toEqual(["sec_edgar", "companies_house"]);
  });

  test("other domiciles map to their reserved official source; v1 has none enabled → NO_OFFICIAL_SOURCE", () => {
    const cases: Array<[string, string]> = [
      ["GB", "companies_house"],
      ["JP", "edinet"],
      ["DE", "esef_bris"],
      ["FR", "esef_bris"],
      ["CA", "sedar_plus"],
      ["AU", "asic"],
    ];
    for (const [country, source] of cases) {
      const r = resolveEligibleSources({ country_iso: country });
      expect(r.eligible[0]?.sourceCode).toBe(source);
      expect(r.eligible[0]?.tierState).toBe("reserved");
      expect(r.status).toBe("no_source");
      expect(r.reasonCode).toBe("NO_OFFICIAL_SOURCE");
      expect(r.primary).toBeNull();
    }
  });

  test("unlisted jurisdiction and empty hints", () => {
    const br = resolveEligibleSources({ country_iso: "BR" });
    expect(br.status).toBe("no_source");
    expect(br.reasonCode).toBe("NO_OFFICIAL_SOURCE");
    expect(br.eligible).toEqual([]);

    const none = resolveEligibleSources({});
    expect(none.status).toBe("needs_input");
    expect(none.reasonCode).toBe("JURISDICTION_MISSING");
    expect(none.primary).toBeNull();
  });

  test("fetch gate: only enabled sources are fetchable (SOURCE_DISABLED otherwise)", () => {
    expect(checkSourceFetchable("sec_edgar").allowed).toBe(true);
    for (const code of ["companies_house", "edinet", "esef_bris", "sedar_plus", "asic", "company_ir", "aggregator"]) {
      const r = checkSourceFetchable(code);
      expect(r.allowed).toBe(false);
      if (!r.allowed) expect(r.reasonCode).toBe("SOURCE_DISABLED");
    }
    const unknown = checkSourceFetchable("nope");
    expect(unknown.allowed).toBe(false);
    if (!unknown.allowed) expect(unknown.reasonCode).toBe("NO_OFFICIAL_SOURCE");
  });
});

describe("financial-source-registry — manifest, tiers, approval", () => {
  test("manifest is complete and validates", () => {
    expect(validateRegistryManifest()).toEqual([]);
    const codes = SOURCE_MANIFEST.map((r) => r.code);
    expect(codes).toEqual([
      "sec_edgar",
      "companies_house",
      "edinet",
      "esef_bris",
      "sedar_plus",
      "asic",
      "company_ir",
      "aggregator",
    ]);
    for (const rec of SOURCE_MANIFEST) {
      for (const field of REQUIRED_SOURCE_RECORD_FIELDS) {
        expect(rec[field]).not.toBeUndefined();
      }
      expect(["A", "B", "C"]).toContain(rec.tier);
      expect(rec.cacheTtlIndexSeconds).toBe(24 * 60 * 60);
      expect(rec.cacheTtlFilingSeconds).toBe(30 * 24 * 60 * 60);
      expect(Array.isArray(rec.jurisdictions)).toBe(true);
    }
  });

  test("v1: only sec_edgar is enabled A; B/C are schema-only; D has no row", () => {
    const enabled = SOURCE_MANIFEST.filter((r) => r.tierState === "enabled");
    expect(enabled.map((r) => r.code)).toEqual(["sec_edgar"]);
    expect(enabled[0].tier).toBe("A");
    expect(enabled[0].acceptsAnyDomicile).toBe(true);
    expect(enabled[0].contactRequired).toBe(true);
    expect(enabled[0].approvalOwner).toBe("PM + owner");
    expect(enabled[0].approvalEvidenceRef).toBe("DEC-20261215-01");

    const b = SOURCE_MANIFEST.filter((r) => r.tier === "B");
    expect(b.length).toBeGreaterThan(0);
    for (const rec of b) {
      expect(rec.tierState).toBe("schema_only");
      expect(rec.adapterType).toBe("none");
      // B verified requires approval_evidence_ref; v1 has no B writer/approval.
      expect(rec.approvalEvidenceRef).toBeNull();
    }
    const c = SOURCE_MANIFEST.filter((r) => r.tier === "C");
    expect(c.length).toBeGreaterThan(0);
    for (const rec of c) {
      expect(rec.tierState).toBe("schema_only");
      expect(rec.adapterType).toBe("none");
    }
    // D (web/LLM) is not a source and has no manifest row.
    expect(SOURCE_MANIFEST.some((r) => r.code === "web" || r.code === "llm")).toBe(false);
    expect(isSourceEnabled("sec_edgar")).toBe(true);
    expect(isSourceEnabled("companies_house")).toBe(false);
    expect(tierAllowsVerifiedFact("A")).toBe(true);
    expect(tierAllowsVerifiedFact("B")).toBe(true);
    expect(tierAllowsVerifiedFact("C")).toBe(false);
    expect(tierAllowsRatioInput("C")).toBe(false);
    expect(getRegistryRecord("SEC_EDGAR")?.code).toBe("sec_edgar");
  });

  test("public registry record masks the internal approval evidence ref", () => {
    const pub = publicRegistryRecord(getRegistryRecord("sec_edgar")!) as Record<string, unknown>;
    expect(pub.sourceCode).toBe("sec_edgar");
    expect(pub.approved).toBe(true);
    expect("approvalEvidenceRef" in pub).toBe(false);
    expect(pub.approvalEvidenceRef).toBeUndefined();
    expect(pub.attributionText).toContain("SEC EDGAR");
  });

  test("C tier cannot be enabled and B activation requires approval evidence", () => {
    const c = getRegistryRecord("aggregator")!;
    expect(validateSourceRegistryRecord({ ...c, tierState: "enabled" })).toContain(
      "tier C must be schema_only (no v1 writer)",
    );
    expect(validateSourceRegistryRecord({ ...c, adapterType: "structured_api" })).toContain(
      "tier C adapter must be none",
    );
    const b = getRegistryRecord("company_ir")!;
    expect(validateSourceRegistryRecord({ ...b, tierState: "enabled" })).toContain(
      "tier B activation requires approval_evidence_ref",
    );
    expect(validateSourceRegistryRecord({ ...b, tierState: "enabled", approvalEvidenceRef: "PR-1" })).toEqual([]);
  });
});
