// PR 14 — Wave (d) S6–S8 route-level builders locale tests (ADR-0230 /
// design 2026-12-16-llm-output-locale §5, §7.3-§7.6, §8, §12 rows 13-15).
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-routes-s6-s8-locale.sqlite");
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
const { stageText, stageProse } = await import("../../app/web-next/lib/stage-prose.ts");
const { renderTechnicalDraftPrompt } = await import("../../app/web-next/lib/brownfield-technical-draft.ts");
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

describe("S6–S8 prompt templates render in the requested output locale", () => {
  test("s6 templates render English instructions and data; s6 knowledge variant works", () => {
    const universe = renderPrompt("s6.universe_criteria_draft", {
      outputLocale: "en",
      params: {
        oppName: "Robot opp",
        catalogLines: "[E1] S1 v3",
        longListCount: 2,
        hasExistingDefinition: false,
        existingDefinition: "",
      },
    });
    expect(universe.messages[0]?.content).toContain("Write every narrative value in English");
    expect(universe.messages[0]?.content).toContain("direction of the evaluation targets");
    expect(universe.messages[1]?.content).toContain("Review subject: Robot opp");
    expect(universe.messages[1]?.content).not.toMatch(/[\uAC00-\uD7A3]/);
    expect(universe.agent.detail?.outputLocale).toBe("en");

    const web = renderPrompt("s6.target_proposal_web_search.web", {
      outputLocale: "en",
      params: {
        oppName: "Robot opp",
        hasMarketScope: true,
        marketScope: "robotics",
        hasDefinition: false,
        definition: "",
        hasCapabilities: true,
        capabilities: "vision",
        hasCriteria: false,
        criteria: "",
        hasDirection: true,
        hasValueChain: true,
        valueChain: "midstream",
        hasPriority: true,
        priorityLines: "- vision systems (strong)",
        hasExclude: true,
        excludeLines: "- hobby robots (too small)",
        existingNames: "- Acme",
        hasIgnored: true,
        ignoredNames: "- OldCo",
        requiresCapability: true,
        sourceBlock: "[1] Source title\nURL: https://example.com",
      },
    });
    expect(web.messages[1]?.content).toContain("Prioritize companies matching the prioritized candidate types");
    expect(web.messages[1]?.content).toContain("- OldCo");
    expect(web.messages[1]?.content).toContain("[1] Source title");
    expect(web.agent.detail?.template).toBe("s6.target_proposal_web_search.web");
    const ko = renderPrompt("s6.universe_criteria_draft", {
      outputLocale: "ko",
      params: {
        oppName: "로봇",
        catalogLines: "[E1] S1 v3",
        longListCount: 1,
        hasExistingDefinition: true,
        existingDefinition: "old",
      },
    });
    expect(ko.messages[0]?.content).toContain("Write every narrative value in Korean");
    expect(ko.messages[1]?.content).toContain("Existing definition (reference only): old");
  });

  test("s7 templates (screening, technical, technical_report, deal_shape) render declared params", () => {
    const screening = renderPrompt("s7.screening_draft.screening", {
      outputLocale: "en",
      params: {
        targetName: "Acme",
        securedBlock: "== Secured information ==",
        itemsBlock: "t-01 — item",
        evidenceBlock: "t-01:\n  [1] Source",
      },
    });
    expect(screening.messages[1]?.content).toContain("Verdict scale — use exactly one of these five values");
    expect(screening.messages[1]?.content).toContain("Target candidate: Acme");
    expect(screening.agent.detail?.template).toBe("s7.screening_draft.screening");

    const tech = renderPrompt("s7.screening_draft.technical", {
      outputLocale: "en",
      params: { companyName: "Acme", itemsBlock: "- r1 — capability", profile: "p", disclosures: "d", web: "w" },
    });
    expect(tech.messages[1]?.content).toContain("[Evidence 3] Per-item web search evidence");
    expect(tech.messages[1]?.content).not.toContain("[Evidence 4]");
    const techReport = renderTechnicalDraftPrompt(
      "Acme",
      [{ id: "r1", label: "capability", description: null }],
      { profile: "p", disclosures: "d", web: "w", businessReport: "## 20260318001708:rnd\nbody" },
      "en",
    );
    expect(techReport.messages[1]?.content).toContain("[Evidence 4] Latest business report body excerpts");
    expect(techReport.agent.detail?.template).toBe("s7.screening_draft.technical_report");

    const deal = renderPrompt("s7.deal_shape_recommend", {
      outputLocale: "en",
      params: {
        oppName: "Robot opp",
        shortlistBlock: "- 1. Acme",
        hasUniverse: true,
        universeDefinition: "{}",
        hasCapability: false,
        capabilityBlock: "",
        hasRecorded: false,
        recordedBlock: "",
        shapeCodes: "full_acquisition, joint_venture",
      },
    });
    expect(deal.messages[1]?.content).toContain("Shape codes: full_acquisition, joint_venture");
    expect(deal.messages[1]?.content).toContain("Decide overall viability first");
    expect(deal.messages[1]?.content).not.toMatch(/[\uAC00-\uD7A3]/);
  });

  test("s8 templates (business_case_prose, adoption, ev_band, price_evidence) render declared params", () => {
    const prose = renderPrompt("s8.business_case_prose", {
      outputLocale: "en",
      agentKey: "financial-analyst",
      params: { stepRole: "financial analyst (financial-analyst)", scenario: "base", deterministicBlock: "NPV 10" },
    });
    expect(prose.messages[0]?.content).toContain("Write every narrative value in English");
    expect(prose.messages[1]?.content).toContain("Step/role: financial analyst");
    expect(prose.agent.key).toBe("financial-analyst");
    expect(prose.agent.detail?.outputLocale).toBe("en");

    const adoption = renderPrompt("s8.business_case_adoption", {
      outputLocale: "en",
      params: {
        caseBlock: "- id=c1 base",
        killsBlock: "None",
        hasInvest: true,
        investBlock: "investment uncertainty",
        adoptionBlock: "Not adopted",
      },
    });
    expect(adoption.messages[1]?.content).toContain("[Investment uncertainty (S5 simulation output, reference)]");
    expect(adoption.messages[1]?.content).toContain("recommended_model_id must be exactly the id");

    const ev = renderPrompt("s8.ev_band_recommend.draft", {
      outputLocale: "ko",
      params: {
        targetCompany: "Acme",
        revenueLine: "100 million KRW (DART)",
        referenceBand: "0.5–2×",
        confirmedLine: "none",
      },
    });
    expect(ev.messages[0]?.content).toContain("Write every narrative value in Korean");
    expect(ev.messages[1]?.content).toContain("Output schema:");
    expect(ev.agent.detail?.template).toBe("s8.ev_band_recommend.draft");
    const repair = renderPrompt("s8.ev_band_recommend.repair", {
      outputLocale: "en",
      params: { failure: "min must be greater than 0", rejectedText: "{}" },
    });
    expect(repair.messages[1]?.content).toContain("Failure reason: min must be greater than 0");
    expect(repair.agent.detail?.template).toBe("s8.ev_band_recommend.repair");

    const price = renderPrompt("s8.price_evidence", {
      outputLocale: "en",
      params: { subject: "Acme sensor", evidenceBlock: "[1] Listing\nURL: https://example.com\nprice 10 USD" },
    });
    expect(price.messages[1]?.content).toContain("Target: Acme sensor");
    expect(price.messages[1]?.content).toContain("accept a price only when the currency and unit are stated");
  });

  test("new templates are visible in the Flow Console catalog", () => {
    expect(PM_CATALOG["s6.target_proposal_web_search.web"].activityId).toBe("target-longlist");
    expect(PM_CATALOG["s7.screening_draft.screening"].agentKey).toBe("brownfield-agent");
    expect(PM_CATALOG["s7.deal_shape_recommend"].activityId).toBe("deal-shape-evaluation");
    expect(PM_CATALOG["s8.business_case_prose"].purpose).toBe(PM_CATALOG["s8.business_case_prose"].purpose);
    expect(PM_CATALOG["s8.ev_band_recommend.draft"].activityId).toBe("valuation");
    expect(PM_CATALOG["s8.price_evidence"].agentKey).toBe("quant-methodologist");
    expect(PM_CATALOG["s7.screening_draft.technical"].purpose).toBe(PM_CATALOG["s7.screening_draft"].purpose);
  });
});

describe("S6–S8 deterministic prose codes render from catalogs", () => {
  test("stageText renders S6–S8 catalog keys in ko and en with ICU params", () => {
    expect(stageText("ko", "s6", "universe.note.parse_failed")).toContain("LLM 응답");
    expect(stageText("en", "s6", "universe.note.parse_failed")).toContain("Could not parse the LLM reply");
    expect(stageText("en", "s6", "web_search.note.knowledge_unverified", { reason: "test reason" })).toContain(
      "test reason —",
    );
    expect(stageText("en", "s7", "screening.note.summary", { total: 4, proposed: 3, secured: 2, web: 1 })).toContain(
      "3 of 4",
    );
    expect(stageText("ko", "s8", "ev_band.note.failure", { reason: "boom" })).toContain("boom");
    expect(stageText("en", "s8", "price_evidence.note.no_verified_candidates", { count: 5 })).toContain("Reviewed 5");
    const ref = stageProse("s6", "universe.manifest.long_list");
    expect(ref).toEqual({ code: "payload.s6.universe.manifest.long_list", params: {} });
  });

  test("ko and en catalogs have identical payload.s6–s8 key sets", () => {
    const ko = JSON.parse(readFileSync(join(ROOT, "app/web-next/locales/ko.json"), "utf8"));
    const en = JSON.parse(readFileSync(join(ROOT, "app/web-next/locales/en.json"), "utf8"));
    const flatten = (obj: Record<string, unknown>, prefix = ""): string[] =>
      Object.entries(obj).flatMap(([k, v]) =>
        v && typeof v === "object" && !Array.isArray(v)
          ? flatten(v as Record<string, unknown>, `${prefix}${k}.`)
          : [`${prefix}${k}`],
      );
    for (const stage of ["s6", "s7", "s8"]) {
      expect(flatten(en.payload[stage]).sort()).toEqual(flatten(ko.payload[stage]).sort());
    }
  });
});

describe("manifest extraction, localized source writes and legacy detection for S6–S8 entities", () => {
  test("opportunity_target_universe and opportunity_deal_shape_evaluation manifests extract narrative only", () => {
    const universe = {
      definition: "Robotics integrators in Korea",
      criteria: ["Midstream", "Korea"],
      scope: "Korea",
      financial_criteria: "Revenue > 100B KRW",
      min_long_list: 3,
      direction_version: 1,
      meta: { outputLocale: "en" },
    };
    const upaths = manifest.localizedFields("opportunity_target_universe", universe).map((f) => f.path);
    expect(upaths).toEqual(["/definition", "/criteria/0", "/criteria/1", "/scope", "/financial_criteria"]);
    expect(manifest.promptKeyForField("opportunity_target_universe", "/definition")).toBe("s6.universe_criteria_draft");

    const row = { id: "dse-1", rationale: "Acquisition is viable", shape: "full_acquisition", viable: true };
    const dpaths = manifest.localizedFields("opportunity_deal_shape_evaluation", row).map((f) => f.path);
    expect(dpaths).toEqual(["/rationale"]);
    expect(manifest.promptKeyForField("opportunity_deal_shape_evaluation", "/rationale")).toBeNull();
  });

  test("source rows write transactionally and roll back on failure", () => {
    db.run("CREATE TABLE IF NOT EXISTS test_parent_s68 (id TEXT PRIMARY KEY)");
    const payload = {
      definition: "Robotics integrators in Korea",
      criteria: ["Midstream"],
      scope: "Korea",
      financial_criteria: null,
      min_long_list: 3,
      meta: { outputLocale: "en" },
    };
    const { result, localizedRows } = sourceWrites.withLocalizedSourceRows(
      db,
      {
        entityType: "opportunity_target_universe",
        entityId: "opp-universe-1",
        payload,
        locale: "en",
        createdBy: "tester",
        createdAt: NOW,
      },
      () => {
        db.run("INSERT INTO test_parent_s68 (id) VALUES ('opp-universe-1')");
        return "ok";
      },
    );
    expect(result).toBe("ok");
    expect(localizedRows.map((r) => r.field_path)).toEqual(["/definition", "/criteria/0", "/scope"]);
    for (const row of localizedRows) {
      expect(row.locale).toBe("en");
      expect(row.is_source).toBe(1);
      expect(row.provenance).toBe("generated");
      expect(row.status).toBe("fresh");
      expect(row.source_hash).toBe(sourceWrites.sha256Hex(row.content));
    }

    db.run(
      `CREATE TRIGGER fail_loc_s68 BEFORE INSERT ON localized_content
       BEGIN SELECT RAISE(ABORT, 'simulated localized_content failure'); END;`,
    );
    let threw = false;
    try {
      sourceWrites.withLocalizedSourceRows(
        db,
        {
          entityType: "opportunity_deal_shape_evaluation",
          entityId: "dse-rollback",
          payload: { rationale: "Assessment" },
          locale: "en",
          createdBy: "tester",
          createdAt: NOW,
        },
        () => db.run("INSERT INTO test_parent_s68 (id) VALUES ('dse-rollback')"),
      );
    } catch (err) {
      threw = String(err).includes("simulated localized_content failure");
    }
    db.run("DROP TRIGGER IF EXISTS fail_loc_s68");
    expect(threw).toBe(true);
    expect(
      (db.query("SELECT COUNT(*) c FROM test_parent_s68 WHERE id = 'dse-rollback'").get() as { c: number }).c,
    ).toBe(0);
    expect(
      (db.query("SELECT COUNT(*) c FROM localized_content WHERE entity_id = 'dse-rollback'").get() as { c: number }).c,
    ).toBe(0);
  });

  test("mutable source replacement supersedes the old source and marks translations stale", () => {
    const base = {
      entityType: "opportunity_target_universe",
      entityId: "opp-mutable-1",
      locale: "ko",
      createdBy: "tester",
      createdAt: NOW,
    };
    sourceWrites.replaceLocalizedSourceRows(db, { ...base, payload: { definition: "초기 정의", criteria: [] } });
    const source = db
      .query(
        "SELECT id, source_hash FROM localized_content WHERE entity_id = 'opp-mutable-1' AND field_path = '/definition' AND superseded_at IS NULL",
      )
      .get() as { id: string; source_hash: string };
    db.run(
      `INSERT INTO localized_content
        (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
         source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at, superseded_at, superseded_by)
       VALUES (?,?,?,?,?,?,0,'machine_translated','fresh',?,?,'i18n.localize_fields',NULL,'localization-job',?,NULL,NULL)`,
      [
        "mut-ko-1",
        base.entityType,
        base.entityId,
        "/definition",
        "en",
        "Initial definition",
        source.source_hash,
        sourceWrites.sha256Hex("Initial definition"),
        NOW,
      ],
    );
    sourceWrites.replaceLocalizedSourceRows(db, {
      ...base,
      payload: { definition: "변경된 정의", criteria: [] },
      createdAt: "2026-12-17T01:00:00.000Z",
    });
    const oldSource = db.query("SELECT superseded_at FROM localized_content WHERE id = ?").get(source.id) as {
      superseded_at: string | null;
    };
    expect(oldSource.superseded_at).not.toBeNull();
    const translation = db.query("SELECT status FROM localized_content WHERE id = 'mut-ko-1'").get() as {
      status: string;
    };
    expect(translation.status).toBe("stale");
  });

  test("overlay resolves requested locale -> fallback -> source and never mutates the payload", () => {
    const payload = {
      definition: "English target universe definition",
      criteria: ["Midstream"],
      scope: "Korea",
      meta: { outputLocale: "en" },
    };
    db.transaction(() => {
      sourceWrites.insertLocalizedSourceRows(db, {
        entityType: "opportunity_target_universe",
        entityId: "opp-overlay-1",
        payload,
        locale: "en",
        createdBy: "tester",
        createdAt: NOW,
      });
    })();
    const source = db
      .query(
        "SELECT source_hash FROM localized_content WHERE entity_id = 'opp-overlay-1' AND field_path = '/definition'",
      )
      .get() as { source_hash: string };
    const translated = "한국어 대상 유니버스 정의";
    db.run(
      `INSERT INTO localized_content
        (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
         source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at, superseded_at, superseded_by)
       VALUES (?,?,?,?,?,?,0,'machine_translated','fresh',?,?,?,NULL,'localization-job',?,NULL,NULL)`,
      [
        "opp-overlay-ko",
        "opportunity_target_universe",
        "opp-overlay-1",
        "/definition",
        "ko",
        translated,
        source.source_hash,
        sourceWrites.sha256Hex(translated),
        "i18n.localize_fields",
        NOW,
      ],
    );
    const overlaid = read.overlayLocalized(payload, "opportunity_target_universe", "opp-overlay-1", "ko");
    expect(overlaid.definition).toBe(translated);
    expect(overlaid.criteria).toEqual(["Midstream"]);
    const meta = (overlaid as { _localization: any })._localization;
    expect(meta.served["/definition"]).toBe("ko");
    expect(meta.provenance["/definition"]).toBe("machine_translated");
    expect(meta.fallbacks).toContain("/criteria/0");
    expect(payload.definition).toBe("English target universe definition");
  });

  test("legacy payloads are detected as legacy prose; new writes are marked by meta.outputLocale", () => {
    expect(
      legacy.detectLegacyProse("opportunity_target_universe", { definition: "이전 정의", criteria: [] }).legacy,
    ).toBe(true);
    expect(
      legacy.detectLegacyProse("opportunity_target_universe", {
        definition: "새 정의",
        meta: { outputLocale: "ko" },
      }).legacy,
    ).toBe(false);
  });

  test("default request-only policy enqueues no automatic localization job", () => {
    const jobs = enqueue.enqueueEagerLocalizationJobs(db, {
      entityType: "opportunity_target_universe",
      entityId: "opp-eager-1",
      sourceLocale: "en",
      createdBy: "tester",
    });
    expect(jobs).toEqual([]);
    const count = db
      .query(
        "SELECT COUNT(*) c FROM execution_job WHERE kind = 'localize_artifact' AND json_extract(payload_json, '$.entityId') = 'opp-eager-1'",
      )
      .get() as { c: number };
    expect(count.c).toBe(0);
  });
});

describe("UI localized status renders on S6 universe card", () => {
  test("en render shows the fallback badge on a served fallback locale", async () => {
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
    const { UniverseDirectionCard } = await import(`${WEB}/components/stages/brownfield/UniverseDirectionCard.tsx`);
    const en = JSON.parse(readFileSync(join(WEB, "locales/en.json"), "utf8"));
    const html = renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "en", messages: en, now: new Date(), timeZone: "Asia/Seoul" },
        createElement(UniverseDirectionCard, {
          universe: {
            definition: "Target universe definition",
            _localization: {
              requested: "en",
              served: { "/definition": "ko" },
              fallbacks: ["/definition"],
              stale: [],
              provenance: { "/definition": "generated" },
            },
          },
        }),
      ),
    );
    expect(html).toContain("Shown in");
    expect(html).toContain('data-testid="localized-content-status"');
  });
});
