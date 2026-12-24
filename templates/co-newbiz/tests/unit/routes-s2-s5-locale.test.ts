// PR 13 — Wave (d) S2–S5 route-level builders locale tests (ADR-0230 /
// design 2026-12-16-llm-output-locale §5, §7.3-§7.6, §8, §12 rows 13-15).
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-routes-s2-s5-locale.sqlite");
const PREV_DB = process.env.CO_NEWBIZ_DB_PATH;
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { renderPrompt } = await import("../../app/web-next/lib/prompts.ts");
const { PM_CATALOG } = await import("../../app/web-next/lib/pm-catalog.generated.ts");
const manifest = await import("../../app/web-next/lib/localization/manifest.ts");
const sourceWrites = await import("../../app/web-next/lib/localization/source-writes.ts");
const read = await import("../../app/web-next/lib/localization/read.ts");
const legacy = await import("../../app/web-next/lib/localization/legacy-prose.ts");
const enqueue = await import("../../app/web-next/lib/localization/enqueue.ts");

const NOW = "2026-12-17T00:00:00.000Z";

afterAll(() => {
  resetDb();
  if (PREV_DB === undefined) delete process.env.CO_NEWBIZ_DB_PATH;
  else process.env.CO_NEWBIZ_DB_PATH = PREV_DB;
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("S2–S5 prompt templates render in the requested output locale", () => {
  test("s2.discover + s2.entry_market_draft.draft render English instructions and data", () => {
    const en = renderPrompt("s2.discover", {
      outputLocale: "en",
      params: { existing: "(none — first discovery)", context: "Industry: robot" },
    });
    expect(en.messages[0]?.content).toContain("Write every narrative value in English");
    expect(en.messages[1]?.content).toContain("Derive 2 to 3 business opportunity candidates");
    expect(en.messages[1]?.content).not.toMatch(/[\uAC00-\uD7A3]/);
    expect(en.agent.detail?.outputLocale).toBe("en");
    const ko = renderPrompt("s2.discover", {
      outputLocale: "ko",
      params: { existing: "(없음 — 최초 발굴)", context: "Industry: robot" },
    });
    expect(ko.messages[0]?.content).toContain("Write every narrative value in Korean");
    const repair = renderPrompt("s2.entry_market_draft.repair", {
      outputLocale: "en",
      params: { rejectedText: "bad", failure: "factor must be a number" },
    });
    expect(repair.messages[1]?.content).toContain("factor must be a number");
    expect(repair.messages[1]?.content).toContain("factor is a JSON number literal");
    expect(repair.agent.detail?.template).toBe("s2.entry_market_draft.repair");
  });

  test("S3 capability, S4 route and S5 templates carry the directive and declared params", () => {
    const holding = renderPrompt("s3.capability_holding_check", {
      outputLocale: "en",
      agentKey: "greenfield-agent",
      params: {
        oppName: "Opp",
        marketScope: "m",
        rowsText: "1. [r1] capability",
        profileLines: "(no profile)",
        disclosureLines: "(no disclosure)",
        hasContext: false,
        hasSources: false,
        noSources: true,
        failureNote: "",
        extraCompanyNames: "",
      },
    });
    expect(holding.messages[0]?.content).toContain("Write every narrative value in English");
    expect(holding.messages[1]?.content).toContain("basis.reason");
    expect(holding.messages[1]?.content).toContain("profile|dart|web|both");
    const route = renderPrompt("s4.route_recommendation", {
      outputLocale: "en",
      params: { context: "Opportunity: Opp" },
    });
    expect(route.messages[1]?.content).toContain("Score all five criteria from 1 to 3");
    const judgement = renderPrompt("s5.capability_judgement_draft.template", {
      outputLocale: "en",
      params: {
        context: "Opportunity: Opp",
        profileBlock: "(none)",
        hasDisclosure: false,
        rowsBlock: "- id: r1",
        retry: false,
      },
    });
    expect(judgement.messages[1]?.content).toContain("Expected-level writing guide");
    const strategy = renderPrompt("s5.entry_strategy_draft.template", {
      outputLocale: "en",
      params: {
        context: "Opportunity: Opp",
        capabilityLines: "- cap",
        hasRoute: false,
        noRoute: true,
        routeLines: "",
        profileBlock: "(none)",
        hasDisclosure: false,
        disclosureBlock: "",
        retry: false,
      },
    });
    expect(strategy.messages[1]?.content).toContain("Exactly one mode must have main=true");
  });

  test("migrated templates are visible in the Flow Console catalog (activity or platform group)", () => {
    expect(PM_CATALOG["s3.capability_holding_check"].activityId).toBe("capability-register-greenfield");
    expect(PM_CATALOG["s2.entry_market_draft.draft"].agentKey).toBe("market-intelligence-agent");
    expect(PM_CATALOG["s3.synergy_fa_summary"].agentKey).toBe("financial-analyst");
    expect(PM_CATALOG["s5.capability_judgement_draft.template"].purpose).toBe(
      PM_CATALOG["s5.capability_judgement_draft"].purpose,
    );
  });
});

describe("manifest extraction and legacy detection for S2–S5 entities", () => {
  test("synergy_version manifest extracts narrative only and skips deterministic ProseRef objects", () => {
    const payload = {
      meta: { outputLocale: "en" },
      financialStrengths: ["Strong tooling", { code: "payload.s3.synergy.fallback.strength_no_financial", params: {} }],
      financialWeaknesses: ["Thin overseas sales"],
      businessAssessment: "Assessment sentence",
      marketLinkage: {
        synergyAreas: [{ area: "Precision", rationale: "Reason", opportunity: "Opp", risk: "Risk", sources: ["[1]"] }],
      },
      shortList: [{ rank: 1, area: "Precision", verdict: "Short List", reason: "Reason" }],
      stepSummaries: [
        {
          step: 1,
          title: { code: "payload.s3.synergy.step.dart_intake.title", params: {} },
          summary: "LLM step summary",
        },
      ],
      synergyRationale: { code: "payload.s3.synergy.rationale.rule_based", params: {} },
      capabilityCoverageNote: { code: "payload.s3.synergy.coverage.summary", params: {} },
      scoreAdjustment: { delta: 0, reason: "Adjustment note" },
    };
    const paths = manifest.localizedFields("synergy_version", payload).map((f) => f.path);
    expect(paths).toContain("/financialStrengths/0");
    expect(paths).not.toContain("/financialStrengths/1");
    expect(paths).toContain("/businessAssessment");
    expect(paths).toContain("/marketLinkage/synergyAreas/0/rationale");
    expect(paths).toContain("/shortList/0/reason");
    expect(paths).toContain("/stepSummaries/0/summary");
    expect(paths).not.toContain("/stepSummaries/0/title");
    expect(paths).not.toContain("/synergyRationale");
    expect(paths).not.toContain("/capabilityCoverageNote");
    expect(paths).toContain("/scoreAdjustment/reason");
    expect(manifest.promptKeyForField("synergy_version", "/businessAssessment")).toBe("s3.synergy_fa");
    const legacyPaths = manifest.legacyProseFields("synergy_version", payload).map((f) => f.path);
    expect(legacyPaths).not.toContain("/stepSummaries/0/title"); // ProseRef object skipped
    expect(legacyPaths).toContain("/businessAssessment");
  });

  test("company_profile_version and opportunity_sketch_version manifests extract narrative fields only", () => {
    const profile = {
      meta: { outputLocale: "en" },
      strengths: ["S1"],
      weaknesses: ["W1"],
      businessAssessment: "Assess",
      swot: { opportunities: ["O1"], threats: ["T1"] },
      competitive: { competitors: [{ name: "Comp", note: "Note" }], positioning: "Position" },
      financialAnalysis: { ratios: [{ year: "2025", roe: 3 }] },
      industryExposure: ["robotics"],
    };
    const ppaths = manifest.localizedFields("company_profile_version", profile).map((f) => f.path);
    for (const p of [
      "/strengths/0",
      "/weaknesses/0",
      "/businessAssessment",
      "/swot/opportunities/0",
      "/swot/threats/0",
      "/competitive/competitors/0/note",
      "/competitive/positioning",
    ])
      expect(ppaths).toContain(p);
    expect(ppaths.some((p) => p.includes("financialAnalysis") || p.includes("industryExposure"))).toBe(false);
    expect(manifest.promptKeyForField("company_profile_version", "/strengths/0")).toBe("company_profile.qualitative");

    const sketch = {
      schema: 2,
      meta: { outputLocale: "en" },
      canvas: {
        keyPartners: [{ text: "Partner", action: "raise", why: "Why" }],
        keyActivities: [{ text: { code: "payload.s2.sketch.fallback.item", params: {} } }, { text: "Assemble" }],
      },
      marketEntry: ["Step 1"],
      keyRisks: ["Risk"],
      scenarios: [{ name: "Optimistic", assumption: "Assumption" }],
    };
    const spaths = manifest.localizedFields("opportunity_sketch_version", sketch).map((f) => f.path);
    expect(spaths).toContain("/canvas/keyPartners/0/text");
    expect(spaths).toContain("/canvas/keyPartners/0/why");
    expect(spaths).not.toContain("/canvas/keyActivities/0/text");
    expect(spaths).toContain("/canvas/keyActivities/1/text");
    expect(spaths).toContain("/marketEntry/0");
    expect(spaths).toContain("/keyRisks/0");
    expect(spaths).toContain("/scenarios/0/assumption");
    expect(manifest.promptKeyForField("opportunity_sketch_version", "/marketEntry/0")).toBe("opportunity.sketch");
  });

  test("legacy payloads are detected as legacy prose; new-write payloads are not", () => {
    const legacyPayload = {
      businessAssessment: "이전 버전의 사업 평가",
      financialStrengths: ["이전 강점"],
    };
    expect(legacy.detectLegacyProse("synergy_version", legacyPayload).legacy).toBe(true);
    const newPayload = { meta: { outputLocale: "ko" }, businessAssessment: "새 평가" };
    expect(legacy.detectLegacyProse("synergy_version", newPayload).legacy).toBe(false);
  });
});

describe("localized_content source writes, read overlay and eager enqueue", () => {
  test("writes generated source rows with hashes and source locale in one transaction", () => {
    db.run("CREATE TABLE IF NOT EXISTS test_parent (id TEXT PRIMARY KEY)");
    const payload = {
      meta: { outputLocale: "en" },
      strengths: ["Strength one"],
      weaknesses: ["Weakness one"],
      businessAssessment: "Overall assessment",
      swot: { opportunities: ["Op"], threats: ["Threat"] },
      competitive: { competitors: [{ name: "C", note: "Competes" }], positioning: "Pos" },
    };
    const { result, localizedRows } = sourceWrites.withLocalizedSourceRows(
      db,
      {
        entityType: "company_profile_version",
        entityId: "cpv-1",
        payload,
        locale: "en",
        createdBy: "tester",
        createdAt: NOW,
      },
      () => {
        db.run("INSERT INTO test_parent (id) VALUES ('cpv-1')");
        return "ok";
      },
    );
    expect(result).toBe("ok");
    expect(localizedRows.length).toBe(7);
    for (const row of localizedRows) {
      expect(row.locale).toBe("en");
      expect(row.is_source).toBe(1);
      expect(row.provenance).toBe("generated");
      expect(row.status).toBe("fresh");
      expect(row.created_by).toBe("tester");
      expect(row.source_hash).toBe(sourceWrites.sha256Hex(row.content));
    }
    const paths = localizedRows.map((r) => r.field_path);
    expect(paths).toContain("/strengths/0");
    expect(paths).toContain("/competitive/positioning");
  });

  test("a failed source write rolls the parent transaction back", () => {
    db.run(
      `CREATE TRIGGER fail_loc_s2_s5 BEFORE INSERT ON localized_content
       BEGIN SELECT RAISE(ABORT, 'simulated localized_content failure'); END;`,
    );
    let threw = false;
    try {
      sourceWrites.withLocalizedSourceRows(
        db,
        {
          entityType: "company_profile_version",
          entityId: "cpv-rollback",
          payload: { meta: { outputLocale: "en" }, businessAssessment: "Assessment" },
          locale: "en",
          createdBy: "tester",
          createdAt: NOW,
        },
        () => db.run("INSERT INTO test_parent (id) VALUES ('cpv-rollback')"),
      );
    } catch (err) {
      threw = String(err).includes("simulated localized_content failure");
    }
    db.run("DROP TRIGGER IF EXISTS fail_loc_s2_s5");
    expect(threw).toBe(true);
    expect((db.query("SELECT COUNT(*) c FROM test_parent WHERE id = 'cpv-rollback'").get() as { c: number }).c).toBe(0);
    expect(
      (db.query("SELECT COUNT(*) c FROM localized_content WHERE entity_id = 'cpv-rollback'").get() as { c: number }).c,
    ).toBe(0);
  });

  test("overlay resolves requested locale -> fallback -> source, marks machine translation and never mutates stored payload", () => {
    const payload = {
      meta: { outputLocale: "en" },
      businessAssessment: "English source assessment",
      financialStrengths: ["Strength en"],
    };
    db.transaction(() => {
      sourceWrites.insertLocalizedSourceRows(db, {
        entityType: "synergy_version",
        entityId: "sv-1",
        payload,
        locale: "en",
        createdBy: "tester",
        createdAt: NOW,
      });
    })();
    const source = db
      .query("SELECT * FROM localized_content WHERE entity_id = 'sv-1' AND field_path = '/businessAssessment'")
      .get() as { source_hash: string };
    const translated = "한국어 기계 번역 평가";
    db.run(
      `INSERT INTO localized_content
        (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
         source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at, superseded_at, superseded_by)
       VALUES (?,?,?,?,?,?,0,'machine_translated','fresh',?,?,?,NULL,'localization-job',?,NULL,NULL)`,
      [
        "sv-1-ko",
        "synergy_version",
        "sv-1",
        "/businessAssessment",
        "ko",
        translated,
        source.source_hash,
        sourceWrites.sha256Hex(translated),
        "i18n.localize_fields",
        NOW,
      ],
    );
    const overlaid = read.overlayLocalized(payload, "synergy_version", "sv-1", "ko");
    expect(overlaid.businessAssessment).toBe(translated);
    expect(overlaid.financialStrengths).toEqual(["Strength en"]); // no ko row -> fallback to en source
    const meta = (overlaid as { _localization: any })._localization;
    expect(meta.requested).toBe("ko");
    expect(meta.served["/businessAssessment"]).toBe("ko");
    expect(meta.provenance["/businessAssessment"]).toBe("machine_translated");
    expect(meta.fallbacks).toContain("/financialStrengths/0");
    expect(payload.businessAssessment).toBe("English source assessment"); // stored payload untouched
  });

  test("default request-only policy enqueues no automatic localization job", () => {
    const jobs = enqueue.enqueueEagerLocalizationJobs(db, {
      entityType: "synergy_version",
      entityId: "sv-eager-1",
      sourceLocale: "en",
      createdBy: "tester",
    });
    expect(jobs).toEqual([]);
    const count = db
      .query(
        "SELECT COUNT(*) c FROM execution_job WHERE kind = 'localize_artifact' AND json_extract(payload_json, '$.entityId') = 'sv-eager-1'",
      )
      .get() as { c: number };
    expect(count.c).toBe(0);
  });
});

describe("UI LocalizedContentStatus renders fallback and legacy notices", () => {
  test("en render shows fallback, machine-translated, legacy badge and rerun action", async () => {
    const WEB = join(ROOT, "app/web-next");
    const { renderToStaticMarkup } = (await import(`${WEB}/node_modules/react-dom/server.js`)) as {
      renderToStaticMarkup: (el: unknown) => string;
    };
    const { createElement } = (await import(`${WEB}/node_modules/react/index.js`)) as {
      createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
    };
    const { NextIntlClientProvider } = (await import(`${WEB}/node_modules/next-intl`)) as {
      NextIntlClientProvider: unknown;
    };
    const { LocalizedContentStatus } = await import(`${WEB}/components/LocalizedContentStatus.tsx`);
    const en = JSON.parse(readFileSync(join(WEB, "locales/en.json"), "utf8"));
    const html = renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "en", messages: en, now: new Date(), timeZone: "Asia/Seoul" },
        createElement(LocalizedContentStatus, {
          localization: {
            requested: "en",
            served: { "/businessAssessment": "ko" },
            fallbacks: ["/businessAssessment"],
            stale: [],
            provenance: { "/businessAssessment": "machine_translated" },
          },
          legacyProse: { legacy: true, fields: ["/businessAssessment"], language: "ko" },
          onRerun: () => {},
        }),
      ),
    );
    expect(html).toContain("Machine-translated");
    expect(html).toContain("Korean (legacy text)");
    expect(html).toContain("Regenerate in this language");
    expect(html).toContain('data-testid="localized-content-status"');
  });
});
