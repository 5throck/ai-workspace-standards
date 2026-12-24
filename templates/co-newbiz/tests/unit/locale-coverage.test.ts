// Locale coverage acceptance (ADR-0230 / design 2026-12-16-llm-output-locale
// §11.4): build a fixture artifact through the real source-write path with a
// fake LLM, run the localize_artifact job with a fake translator, then assert
// every active locale has exactly one current row per manifest field. The
// negative case deletes one row and expects checkLocaleCoverage() to fail.
import { describe, expect, test } from "bun:test";
import { localizationMemoryDb, LOCALIZATION_TEST_NOW } from "./helpers/localization-db.ts";
import { insertLocalizedSourceRows } from "../../app/web-next/lib/localization/source-writes.ts";
import { localizedFields } from "../../app/web-next/lib/localization/manifest.ts";
import { enqueueEagerLocalizationJobs } from "../../app/web-next/lib/localization/enqueue.ts";
import { runLocalizeArtifact } from "../../app/web-next/lib/localization/job.ts";
import { checkLocaleCoverage, checkEntityTypeCoverage } from "../../app/web-next/lib/localization/coverage.ts";
import { buildAllLocaleCoverageReport, buildLocaleCoverageReport } from "../../scripts/co-newbiz/locale-coverage.ts";
import { LOCALIZATION_MANIFEST } from "../../app/web-next/lib/localization/manifest.ts";
import { prose } from "../../app/web-next/lib/localization/prose.ts";

const ENTITY = "market_sizing_version";
const ENTITY_ID = "ver-coverage-1";

function fixtureArtifact() {
  return {
    meta: { outputLocale: "en" },
    stepSummaries: [
      {
        step: 1,
        summary: "Market size grew 12.5% in 2026 [U1] [[needs_verification]] https://example.com/a — KSIC 2611.",
        source: "llm",
        pendingInputs: [prose("payload.s1.pending.hops")],
      },
    ],
    matrix: {
      limitations: ["The region allocation was not checked against an external benchmark."],
      chainDirection: {
        position: "midstream",
        note: "Midstream assembly step for hydraulic breakers.",
        relatedIndustries: [{ relation: "\uC804\uBC29", name: "Construction", note: "Demand-side relation." }],
      },
      competitive: {
        structure: { code: "payload.s1.competitive.structure_fallback", params: {} },
        players: [
          {
            name: "Player A",
            tier: "leader",
            note: { code: "payload.s1.competitive.player_note", params: { note: "Market leader 25% share." } },
            attributes: [{ label: "Share", value: "25%" }],
          },
        ],
      },
      qualitative: {
        opportunityFactors: ["Replacement demand in 2027."],
        riskFactors: ["Steel price volatility."],
      },
      externalForecast: {
        gapAnalysis: "Gap mainly comes from the external 2030 forecast.",
        newDrivers: ["Electrification"],
      },
      crossValidation: [{ claim: "Revenue grew 5% in 2026.", evidence: "Annual report p. 12." }],
      verificationLedger: [{ claim: "Revenue grew 5% in 2026.", note: "Checked against filing." }],
      killCriteriaProposals: [{ name: "Entry barrier", thresholdText: "10%", rationale: "Analyst review required." }],
      demandPipeline: [{ status: "Status unconfirmed — before verification" }],
      regulatoryComparison: [{ status: "Status unconfirmed — before verification" }],
      regions: [
        {
          code: "north_america",
          label: "North America",
          weight: 100,
          mix: { core: 100 },
          adjustment: {
            code: "payload.s1.region_note.domestic.single_region",
            params: { mode: "none" },
          },
        },
      ],
    },
  };
}

/** Deterministic fake translator: keeps numbers, URLs, markers and codes, adds a
 *  Korean tag to prove the target-locale row is a new string (validator-safe). */
function fakeTranslation(source: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [path, text] of Object.entries(source)) {
    out[path] = `번역: ${text}`;
  }
  return out;
}

describe("locale coverage — every active locale has one current row per manifest field", () => {
  test("fixture artifact through source-writes + localize job, then checkLocaleCoverage passes; deleting one row fails", async () => {
    const db = localizationMemoryDb();
    const payload = fixtureArtifact();
    insertLocalizedSourceRows(db, {
      entityType: ENTITY,
      entityId: ENTITY_ID,
      payload,
      locale: "en",
      createdBy: "test-writer",
      createdAt: LOCALIZATION_TEST_NOW,
    });
    const manifestPaths = localizedFields(ENTITY, payload)
      .map((f) => f.path)
      .sort();
    expect(manifestPaths.length).toBeGreaterThan(8);

    // Request-only policy: a source write enqueues no automatic localization job.
    const jobs = enqueueEagerLocalizationJobs(db, {
      entityType: ENTITY,
      entityId: ENTITY_ID,
      sourceLocale: "en",
      createdBy: "test-writer",
    });
    expect(jobs).toEqual([]);

    // Fake translator: returns the same key set with target-locale text.
    const callLlm = async (messages: Array<{ role: string; content: string }>) => {
      const user = messages.find((m) => m.role === "user")?.content ?? "";
      const map = JSON.parse(user.slice(user.indexOf("{"), user.lastIndexOf("}") + 1)) as Record<string, string>;
      return { text: JSON.stringify(fakeTranslation(map)), callId: "call-coverage-1" };
    };
    const result = await runLocalizeArtifact(
      { entityType: ENTITY, entityId: ENTITY_ID, targetLocale: "ko" },
      { db },
      { callLlm, now: () => LOCALIZATION_TEST_NOW },
    );
    expect(result.translated.sort()).toEqual(manifestPaths);
    expect(result.deferred).toEqual([]);

    // ja is request-only like every other locale; exercise its explicit job
    // path before checking full active coverage.
    const jaResult = await runLocalizeArtifact(
      { entityType: ENTITY, entityId: ENTITY_ID, targetLocale: "ja" },
      { db },
      { callLlm, now: () => LOCALIZATION_TEST_NOW },
    );
    expect(jaResult.translated.sort()).toEqual(manifestPaths);
    expect(jaResult.deferred).toEqual([]);

    // Every active locale (ko, en, ja) has exactly one current row for every
    // manifest field, and the check function passes.
    const coverage = checkLocaleCoverage(db, { entityType: ENTITY, entityId: ENTITY_ID, payload });
    expect(coverage.ok).toBe(true);
    expect(coverage.activeLocales).toEqual(["ko", "en", "ja"]);
    expect(coverage.fieldPaths).toEqual(manifestPaths);
    expect(coverage.issues).toEqual([]);
    for (const locale of coverage.activeLocales) {
      for (const path of manifestPaths) {
        const count = db
          .query(
            `SELECT COUNT(*) AS n FROM localized_content
             WHERE entity_type = ? AND entity_id = ? AND field_path = ? AND locale = ? AND superseded_at IS NULL`,
          )
          .get(ENTITY, ENTITY_ID, path, locale) as { n: number };
        expect(count.n, `${locale} ${path}`).toBe(1);
      }
    }
    expect(checkEntityTypeCoverage(db, ENTITY).every((r) => r.ok)).toBe(true);
    const report = buildLocaleCoverageReport(db, { entityType: ENTITY, entityId: ENTITY_ID });
    expect(report.ok).toBe(true);
    expect(report.checked).toBe(1);

    // Negative: delete one current row -> checkLocaleCoverage fails with that locale/path.
    const victimPath = manifestPaths[0]!;
    db.run(
      "DELETE FROM localized_content WHERE entity_type = ? AND entity_id = ? AND field_path = ? AND locale = 'ko' AND superseded_at IS NULL",
      [ENTITY, ENTITY_ID, victimPath],
    );
    const failed = checkLocaleCoverage(db, { entityType: ENTITY, entityId: ENTITY_ID, payload });
    expect(failed.ok).toBe(false);
    expect(failed.issues).toContainEqual({
      locale: "ko",
      fieldPath: victimPath,
      code: "missing_row",
      count: 0,
    });
    const failedReport = buildLocaleCoverageReport(db, { entityType: ENTITY, entityId: ENTITY_ID });
    expect(failedReport.ok).toBe(false);
  });
});

describe("all-manifest locale-coverage report (--all)", () => {
  test("enumerates every manifest entity type and flags missing target-locale rows", () => {
    const db = localizationMemoryDb();
    const payload = fixtureArtifact();
    insertLocalizedSourceRows(db, {
      entityType: ENTITY,
      entityId: ENTITY_ID,
      payload,
      locale: "en",
      createdBy: "test-writer",
      createdAt: LOCALIZATION_TEST_NOW,
    });
    const report = buildAllLocaleCoverageReport(db);
    expect(report.activeLocales).toEqual(["ko", "en", "ja"]);
    expect(report.entityTypes.map((t) => t.entityType)).toEqual(Object.keys(LOCALIZATION_MANIFEST).sort());
    const market = report.entityTypes.find((t) => t.entityType === ENTITY)!;
    expect(market.checked).toBe(1);
    expect(market.ok).toBe(false);
    expect(market.entities[0]!.issues.some((i) => i.locale === "ko" && i.code === "missing_row")).toBe(true);
    expect(market.entities[0]!.issues.some((i) => i.locale === "ja" && i.code === "missing_row")).toBe(true);
    expect(report.ok).toBe(false);
    expect(report.checked).toBe(1);
  });

  test("an empty database reports zero checked entities across all types", () => {
    const db = localizationMemoryDb();
    const report = buildAllLocaleCoverageReport(db);
    expect(report.entityTypes.every((t) => t.checked === 0 && t.ok)).toBe(true);
    expect(report.ok).toBe(true);
  });
});
