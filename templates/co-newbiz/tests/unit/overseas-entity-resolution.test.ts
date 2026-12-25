// @version 1.0.0
/**
 * Overseas entity resolution (design §3, OV-F-12): canonicalization, CIK/ticker,
 * exactly-one auto-resolution, ambiguous/missing/not-found, FPI, former name,
 * subsidiary/parent-only, private, SPAC, human choose, resolved partial unique
 * constraint and append-only attempt history.
 */
import { describe, expect, test } from "bun:test";
import {
  CandidateNotListedError,
  canonicalizeCompanyName,
  chooseIdentifierCandidate,
  findResolvedIdentifierConflict,
  normalizeCik,
  normalizeCompanyNumber,
  resolveCompanyIdentifier,
} from "../../app/web-next/lib/overseas-entity-resolution.ts";
import {
  applyResolutionDecision,
  getCompanySourceLink,
  listResolutionAttempts,
  lookupSourceByCode,
  upsertCompanyFinancialSourceLink,
} from "../../db/repositories/overseas-financial.repository.ts";
import { createOverseasTestDb, seedCompany } from "./helpers/overseas-fixture-db.ts";

const APPLE_CIK = "0000320193";

describe("overseas-entity-resolution — canonicalization", () => {
  test("NFC, case fold, whitespace collapse, punctuation and legal suffix removal", () => {
    expect(canonicalizeCompanyName("  EXAMPLE, Inc.  ")).toBe("example");
    expect(canonicalizeCompanyName("Example Corp.")).toBe(canonicalizeCompanyName("Example Corporation"));
    expect(canonicalizeCompanyName("Acme Co., Ltd.")).toBe("acme");
    expect(canonicalizeCompanyName("Cafe\u0301 S.A.")).toBe(canonicalizeCompanyName("CAFÉ"));
    expect(canonicalizeCompanyName("Foo N.V.")).toBe("foo");
    expect(canonicalizeCompanyName("Foo GmbH")).toBe("foo");
    expect(canonicalizeCompanyName("Foo & Bar PLC")).toBe("foo and bar");
    expect(canonicalizeCompanyName("Inc")).toBe("inc"); // never empty
  });

  test("CIK zero-padded to 10 digits; company number uppercase without spaces", () => {
    expect(normalizeCik("320193")).toBe(APPLE_CIK);
    expect(normalizeCik(320193)).toBe(APPLE_CIK);
    expect(normalizeCik("12345678901")).toBeNull();
    expect(normalizeCik("12a")).toBeNull();
    expect(normalizeCik("")).toBeNull();
    expect(normalizeCompanyNumber(" 1234 5678 ")).toBe("12345678");
  });
});

describe("overseas-entity-resolution — resolution decisions", () => {
  test("exactly one exact match auto-resolves (name / ticker / CIK hint)", () => {
    const byName = resolveCompanyIdentifier({
      hints: { country_iso: "US" },
      companyName: "Example, Inc.",
      candidates: [
        { name: "Example Inc.", identifierKind: "cik", identifierValue: APPLE_CIK, ticker: "EXPL", exchange: "NASDAQ" },
        { name: "Other Corp", identifierKind: "cik", identifierValue: "0000000001" },
      ],
    });
    expect(byName.resolutionState).toBe("resolved");
    expect(byName.resolutionPath).toBe("deterministic");
    expect(byName.sourceCode).toBe("sec_edgar");
    expect(byName.identifier).toEqual({ kind: "cik", value: APPLE_CIK });

    const byTicker = resolveCompanyIdentifier({
      hints: { country_iso: "US", ticker: "expl", exchange: "nasdaq" },
      candidates: [
        { name: "Example Inc.", identifierKind: "cik", identifierValue: "320193", ticker: "EXPL", exchange: "NASDAQ" },
      ],
    });
    expect(byTicker.resolutionState).toBe("resolved");
    expect(byTicker.identifier?.value).toBe(APPLE_CIK);

    const byCikHint = resolveCompanyIdentifier({
      hints: { country_iso: "US", cik: "320193" },
      candidates: [{ name: "Anything", identifierKind: "cik", identifierValue: APPLE_CIK }],
    });
    expect(byCikHint.resolutionState).toBe("resolved");
  });

  test("ticker is exchange-scoped: NYSE:XYZ ≠ LSE:XYZ", () => {
    const candidates = [
      { name: "XYZ Corp", identifierKind: "cik", identifierValue: "0000000011", ticker: "XYZ", exchange: "LSE" },
      { name: "XYZ Inc", identifierKind: "cik", identifierValue: "0000000022", ticker: "XYZ", exchange: "NYSE" },
    ];
    const nyse = resolveCompanyIdentifier({
      hints: { country_iso: "US", ticker: "XYZ", exchange: "NYSE" },
      candidates,
    });
    expect(nyse.resolutionState).toBe("resolved");
    expect(nyse.identifier?.value).toBe("0000000022");

    const lseOnly = resolveCompanyIdentifier({
      hints: { country_iso: "US", ticker: "XYZ", exchange: "LSE" },
      candidates,
    });
    expect(lseOnly.resolutionState).toBe("resolved");
    expect(lseOnly.identifier?.value).toBe("0000000011");
  });

  test("two candidates with the same canonical name → IDENTIFIER_AMBIGUOUS with candidates", () => {
    const r = resolveCompanyIdentifier({
      hints: { country_iso: "US" },
      companyName: "Example, Inc.",
      candidates: [
        { name: "Example Inc.", identifierKind: "cik", identifierValue: "0000000011" },
        { name: "EXAMPLE, Corp.", identifierKind: "cik", identifierValue: "0000000022" },
      ],
    });
    expect(r.resolutionState).toBe("ambiguous");
    expect(r.reasonCode).toBe("IDENTIFIER_AMBIGUOUS");
    expect(r.requiresHumanConfirmation).toBe(true);
    expect(r.candidates.length).toBe(2);
    expect(r.candidates.map((c) => c.identifierValue).sort()).toEqual(["0000000011", "0000000022"]);
  });

  test("missing jurisdiction / no official source / identifier not found", () => {
    const missing = resolveCompanyIdentifier({ hints: {} });
    expect(missing.resolutionState).toBe("unresolved");
    expect(missing.reasonCode).toBe("JURISDICTION_MISSING");

    const gb = resolveCompanyIdentifier({ hints: { country_iso: "GB" } });
    expect(gb.resolutionState).toBe("no_official_source");
    expect(gb.reasonCode).toBe("NO_OFFICIAL_SOURCE");

    const notFound = resolveCompanyIdentifier({
      hints: { country_iso: "US" },
      companyName: "No Such Company",
      candidates: [{ name: "Other Corp", identifierKind: "cik", identifierValue: "0000000001" }],
    });
    expect(notFound.resolutionState).toBe("unresolved");
    expect(notFound.reasonCode).toBe("IDENTIFIER_NOT_FOUND");
  });

  test("FPI with US listing and a confirmed CIK resolves to SEC EDGAR without overwriting domicile", () => {
    const fpi = resolveCompanyIdentifier({
      hints: { country_iso: "IE", listing_jurisdictions: ["US"], ticker: "EXMP", cik: "1234567" },
      candidates: [
        {
          name: "Example IFRS plc",
          identifierKind: "cik",
          identifierValue: "0001234567",
          ticker: "EXMP",
          exchange: "NYSE",
        },
      ],
    });
    expect(fpi.resolutionState).toBe("resolved");
    expect(fpi.sourceCode).toBe("sec_edgar");
    expect(fpi.identifier?.value).toBe("0001234567");
    expect(fpi.identifier?.kind).toBe("cik");

    // Conflicting hints without a confirmed CIK wait for a human pick.
    const conflict = resolveCompanyIdentifier({
      hints: { country_iso: "GB", exchange: "NYSE" },
      candidates: [{ name: "Any", identifierKind: "cik", identifierValue: "0000000001" }],
    });
    expect(conflict.resolutionState).toBe("ambiguous");
    expect(conflict.reasonCode).toBe("IDENTIFIER_AMBIGUOUS");
    expect(conflict.requiresHumanConfirmation).toBe(true);
  });

  test("special cases: former name, parent-only subsidiary, private company, SPAC predecessor/successor", () => {
    const former = resolveCompanyIdentifier({
      hints: { country_iso: "US" },
      companyName: "Old Example Inc.",
      candidates: [
        { name: "Old Example Inc.", identifierKind: "cik", identifierValue: "0000000033", formerName: true },
      ],
    });
    expect(former.resolutionState).toBe("ambiguous");
    expect(former.reasonCode).toBe("IDENTIFIER_AMBIGUOUS");
    expect(former.outcomeDetail).toBe("FORMER_NAME_REQUIRES_HUMAN");
    expect(former.candidates.length).toBe(1);

    const parentOnly = resolveCompanyIdentifier({
      hints: { country_iso: "US" },
      companyName: "Subsidiary LLC",
      candidates: [],
      lookupMeta: { parentOnly: true },
    });
    expect(parentOnly.resolutionState).toBe("unresolved");
    expect(parentOnly.reasonCode).toBe("IDENTIFIER_NOT_FOUND");
    expect(parentOnly.outcomeDetail).toBe("parent only");

    const priv = resolveCompanyIdentifier({
      hints: { country_iso: "US" },
      companyName: "Private Co",
      candidates: [],
      lookupMeta: { privateCompany: true },
    });
    expect(priv.resolutionState).toBe("unresolved");
    expect(priv.reasonCode).toBe("IDENTIFIER_NOT_FOUND");
    expect(priv.outcomeDetail).toContain("private company");

    const spac = resolveCompanyIdentifier({
      hints: { country_iso: "US" },
      companyName: "Merger Target",
      candidates: [
        { name: "SPAC Shell Inc.", identifierKind: "cik", identifierValue: "0000000044", predecessor: true },
        { name: "Operating Co Inc.", identifierKind: "cik", identifierValue: "0000000045", successor: true },
      ],
    });
    expect(spac.resolutionState).toBe("ambiguous");
    expect(spac.reasonCode).toBe("IDENTIFIER_AMBIGUOUS");
    expect(spac.outcomeDetail).toBe("SPAC_PREDECESSOR_SUCCESSOR_REQUIRES_HUMAN");
  });

  test("human choose accepts only a listed candidate (CANDIDATE_NOT_LISTED otherwise)", () => {
    const candidates = [
      { name: "Example Inc.", identifierKind: "cik", identifierValue: "0000000011" },
      { name: "Example Holdings", identifierKind: "cik", identifierValue: "0000000022" },
    ];
    const chosen = chooseIdentifierCandidate({
      sourceCode: "sec_edgar",
      candidates,
      identifierKind: "cik",
      identifierValue: "22",
      actor: "analyst-1",
    });
    expect(chosen.resolutionState).toBe("resolved");
    expect(chosen.resolutionPath).toBe("human");
    expect(chosen.identifier).toEqual({ kind: "cik", value: "0000000022" });
    expect(() =>
      chooseIdentifierCandidate({
        sourceCode: "sec_edgar",
        candidates,
        identifierKind: "cik",
        identifierValue: "0000000099",
        actor: "analyst-1",
      }),
    ).toThrow(CandidateNotListedError);
  });
});

describe("overseas-entity-resolution — DB uniqueness and append-only attempts", () => {
  test("resolved identifier is unique per source across companies; ambiguous state frees it", () => {
    const db = createOverseasTestDb();
    seedCompany(db, "comp1");
    seedCompany(db, "comp2");
    const src = lookupSourceByCode(db, "sec_edgar")!;
    const link1 = upsertCompanyFinancialSourceLink(db, {
      companyId: "comp1",
      sourceId: src.id,
      identifierKind: "cik",
      identifierValue: APPLE_CIK,
      resolutionState: "resolved",
      resolutionPath: "deterministic",
      resolvedBy: "system",
      resolvedAt: "2026-12-15T00:00:00.000Z",
    });
    expect(link1).toBeTruthy();
    expect(() =>
      upsertCompanyFinancialSourceLink(db, {
        companyId: "comp2",
        sourceId: src.id,
        identifierKind: "cik",
        identifierValue: APPLE_CIK,
        resolutionState: "resolved",
        resolutionPath: "deterministic",
        resolvedBy: "system",
        resolvedAt: "2026-12-15T00:00:00.000Z",
      }),
    ).toThrow();

    // Pure conflict helper agrees.
    expect(
      findResolvedIdentifierConflict(
        [
          {
            id: link1,
            company_id: "comp1",
            source_id: src.id,
            identifier_kind: "cik",
            identifier_value: APPLE_CIK,
            resolution_state: "resolved",
          },
        ],
        { companyId: "comp2", sourceId: src.id, identifierKind: "cik", identifierValue: APPLE_CIK },
      ).conflict,
    ).toBe(true);

    // After comp1 becomes ambiguous, the same identifier can resolve for comp2.
    upsertCompanyFinancialSourceLink(db, {
      companyId: "comp1",
      sourceId: src.id,
      identifierKind: null,
      identifierValue: null,
      resolutionState: "ambiguous",
    });
    upsertCompanyFinancialSourceLink(db, {
      companyId: "comp2",
      sourceId: src.id,
      identifierKind: "cik",
      identifierValue: APPLE_CIK,
      resolutionState: "resolved",
      resolutionPath: "deterministic",
      resolvedBy: "system",
      resolvedAt: "2026-12-15T00:00:00.000Z",
    });
    expect(getCompanySourceLink(db, "comp2", src.id)?.identifier_value).toBe(APPLE_CIK);
    db.close();
  });

  test("resolution attempts are append-only while the link keeps only the latest projection", () => {
    const db = createOverseasTestDb();
    seedCompany(db, "comp1");
    const src = lookupSourceByCode(db, "sec_edgar")!;
    const ambiguousDecision = resolveCompanyIdentifier({
      hints: { country_iso: "US" },
      companyName: "Example Inc.",
      candidates: [
        { name: "Example Inc.", identifierKind: "cik", identifierValue: "0000000011" },
        { name: "EXAMPLE, Corp.", identifierKind: "cik", identifierValue: "0000000022" },
      ],
    });
    applyResolutionDecision(db, {
      companyId: "comp1",
      sourceId: src.id,
      resolutionInput: { country_iso: "US", ticker: "EXPL" },
      decision: ambiguousDecision,
      actor: "agent-1",
      attemptedAt: "2026-12-15T00:00:01.000Z",
    });
    const resolvedDecision = chooseIdentifierCandidate({
      sourceCode: "sec_edgar",
      candidates: ambiguousDecision.candidates,
      identifierKind: "cik",
      identifierValue: "0000000022",
      actor: "analyst-1",
    });
    applyResolutionDecision(db, {
      companyId: "comp1",
      sourceId: src.id,
      resolutionInput: { country_iso: "US", ticker: "EXPL", chosen: "0000000022" },
      decision: resolvedDecision,
      actor: "analyst-1",
      attemptedAt: "2026-12-15T00:00:02.000Z",
    });
    const attempts = listResolutionAttempts(db, "comp1", src.id);
    expect(attempts.length).toBe(2);
    expect(attempts[0].outcome_code).toBe("IDENTIFIER_AMBIGUOUS");
    expect(attempts[1].outcome_code).toBe("RESOLVED");
    expect(attempts[1].actor).toBe("analyst-1");
    const link = getCompanySourceLink(db, "comp1", src.id)!;
    expect(link.resolution_state).toBe("resolved");
    expect(link.resolution_path).toBe("human");
    expect(link.identifier_value).toBe("0000000022");
    db.close();
  });
});
