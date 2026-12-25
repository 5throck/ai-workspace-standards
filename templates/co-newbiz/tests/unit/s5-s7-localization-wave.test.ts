// S5–S7 multilingual localization wave (design 2026-12-19-multilingual-coverage
// §8 rows S5–S7): table-row read-route overlays en/ja, write-path locale/source
// capture, shared checklist display catalogs (all families), eval-draft
// meta.outputLocale + overlay, and UI status badges.
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-s5-s7-localization-wave.sqlite");
const PREV_DB = process.env.CO_NEWBIZ_DB_PATH;
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { ulid } = await import("../../db/lib/ulid.ts");
const { insertLocalizedSourceRows, sha256Hex } = await import("../../app/web-next/lib/localization/source-writes.ts");
const { LIBRARY_CHECKLIST_ITEMS } = await import("../../app/web-next/lib/library.generated.ts");
const { checklistDisplayText } = await import("../../app/web-next/lib/dd-checklist-ko.ts");
const { screeningItemsForLocale } = await import("../../app/web-next/lib/brownfield-targets.ts");
const { serializeDraftPayload } = await import("../../db/repositories/brownfield-eval-draft.repository.ts");

resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const NOW = "2026-12-19T00:00:00.000Z";
const ANALYST = "i18n-s57-analyst";
const PW = testPassword("i18n-s57-123");
const json = JSON.stringify;
const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;
let cookie = "";

function req(path: string, init: RequestInit = {}) {
  return nextRequest(path, init);
}

async function login(userId: string, pw: string): Promise<string> {
  const res = await req("/api/auth/login", { method: "POST", body: json({ userId, password: pw }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

function seedOpp(name = "I18N S5-S7 Opp", industryId: string | null = null): string {
  const id = ulid();
  db.run(
    "INSERT INTO opportunity (id, name, market_scope, status, created_by, created_at, industry_id) VALUES (?,?,?,?,?,?,?)",
    [id, name, "robotics", "selected", ANALYST, NOW, industryId],
  );
  return id;
}

function seedIndustryVersion(): { industryId: string; analysisId: string; versionId: string } {
  const industryId = `ind-${ulid()}`;
  const analysisId = `ana-${ulid()}`;
  const versionId = `ver-${ulid()}`;
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    industryId,
    industryId,
    "i18n industry",
    "i18n industry",
    NOW,
  ]);
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, completed_at) VALUES (?,?,?,?,?,?)",
    [analysisId, industryId, "completed", ANALYST, NOW, NOW],
  );
  db.run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at, data_confidence_grade) VALUES (?,?,?,?,?,?,?)",
    [
      versionId,
      analysisId,
      1,
      json({
        matrix: {
          anchor: { sources: [], total: 100 },
          scope: { regions: ["kr"], segments: ["Stage V"], unit_basis: "usd_m_year" },
          primarySource: {
            label: "Verified web source",
            url: "https://example.com/verified",
            origin: "pool",
            raw: { sizeB: 100, year: 2026, sourceType: "generic_web" },
            toAnchor2026: { anchorTotal: 100, method: "same_year", factor: 1 },
            rankKeys: {
              recordedReference: 1,
              consensusTier: 0,
              periodDistance: 0,
              definitionFit: "unassessable_small_pool",
              publicationTier: 4,
              identityOrder: 0,
            },
          },
        },
      }),
      ANALYST,
      NOW,
      "B",
    ],
  );
  return { industryId, analysisId, versionId };
}

function insertTranslation(
  entityType: string,
  entityId: string,
  fieldPath: string,
  locale: string,
  content: string,
  sourceHash: string,
): void {
  db.run(
    `INSERT INTO localized_content
      (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
       source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at, superseded_at, superseded_by)
     VALUES (?,?,?,?,?,?,0,'machine_translated','fresh',?,?,'i18n.localize_fields',NULL,'localization-job',?,NULL,NULL)`,
    [`lc-${ulid()}`, entityType, entityId, fieldPath, locale, content, sourceHash, sha256Hex(content), NOW],
  );
}

function sourceHash(entityType: string, entityId: string, fieldPath: string, locale = "ko"): string {
  const row = db
    .query(
      "SELECT source_hash FROM localized_content WHERE entity_type = ? AND entity_id = ? AND field_path = ? AND locale = ? AND is_source = 1 AND superseded_at IS NULL ORDER BY created_at DESC LIMIT 1",
    )
    .get(entityType, entityId, fieldPath, locale) as { source_hash: string } | null;
  if (!row) throw new Error(`missing source row ${entityType}/${entityId}/${fieldPath}/${locale}`);
  return row.source_hash;
}

beforeAll(async () => {
  await createUser(db, { userId: ANALYST, role: "analyst", password: PW, createdBy: "test", now: NOW });
  approveUser(db, { userId: ANALYST, approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  cookie = await login(ANALYST, PW);
});

afterAll(() => {
  resetDb();
  if (PREV_DB === undefined) delete process.env.CO_NEWBIZ_DB_PATH;
  else process.env.CO_NEWBIZ_DB_PATH = PREV_DB;
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("S5 greenfield_assessment read overlay and write capture", () => {
  test("en/ja GET overlays narrative fields and attaches _localization", async () => {
    const oppId = seedOpp("Greenfield i18n");
    const assessmentId = `gf-${ulid()}`;
    db.run(
      `INSERT INTO greenfield_assessment (id, opportunity_id, entry_strategy, alternatives_considered, rationale, capability_gaps_json, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        assessmentId,
        oppId,
        "직접 구축",
        "파트너십",
        "역량 확보",
        json([{ capability: "정밀 가공", note: "장비 투자 필요" }]),
        ANALYST,
        NOW,
        NOW,
      ],
    );
    insertLocalizedSourceRows(db, {
      entityType: "greenfield_assessment",
      entityId: assessmentId,
      payload: {
        id: assessmentId,
        entry_strategy: "직접 구축",
        alternatives_considered: "파트너십",
        rationale: "역량 확보",
        capability_gaps: [{ note: "장비 투자 필요" }],
      },
      locale: "ko",
      createdBy: "test",
      createdAt: NOW,
    });
    insertTranslation(
      "greenfield_assessment",
      assessmentId,
      "/rationale",
      "en",
      "Build internal capability",
      sourceHash("greenfield_assessment", assessmentId, "/rationale"),
    );
    const enRes = await req(`/api/greenfield/${oppId}?locale=en`, { headers: { cookie } });
    expect(enRes.status).toBe(200);
    const en = ((await enRes.json()) as any).data.assessment;
    expect(en.rationale).toBe("Build internal capability");
    expect(en.entry_strategy).toBe("직접 구축"); // no en row -> source fallback
    expect(en._localization.requested).toBe("en");
    expect(en._localization.served["/rationale"]).toBe("en");
    expect(en._localization.provenance["/rationale"]).toBe("machine_translated");
    expect(en._localization.fallbacks).toContain("/entry_strategy");
    expect(en._localization.fallbacks).toContain("/capability_gaps/0/note");

    const jaRes = await req(`/api/greenfield/${oppId}?locale=ja`, { headers: { cookie } });
    expect(jaRes.status).toBe(200);
    const ja = ((await jaRes.json()) as any).data.assessment;
    expect(ja.rationale).toBe("Build internal capability"); // ja -> en fallback
    expect(ja._localization.requested).toBe("ja");
    expect(ja._localization.served["/rationale"]).toBe("en");
    expect(ja._localization.fallbacks).toContain("/rationale");
  });

  test("POST captures content_locale, output meta and source rows in the request locale", async () => {
    const oppId = seedOpp("Greenfield save");
    const res = await req(`/api/greenfield/${oppId}?locale=en`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: json({
        entry_strategy: "Build",
        alternatives_considered: "Partner",
        rationale: "Evidence for direct entry",
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.data.id).toBeTruthy();
    expect(body.data.meta.outputLocale).toBe("en");
    const row = db
      .query("SELECT id, content_locale FROM greenfield_assessment WHERE opportunity_id = ?")
      .get(oppId) as { id: string; content_locale: string };
    expect(row.content_locale).toBe("en");
    const rows = db
      .query(
        "SELECT field_path, locale, is_source FROM localized_content WHERE entity_type = 'greenfield_assessment' AND entity_id = ? AND superseded_at IS NULL ORDER BY field_path",
      )
      .all(row.id) as Array<{ field_path: string; locale: string; is_source: number }>;
    expect(rows.map((r) => r.field_path)).toEqual(["/alternatives_considered", "/entry_strategy", "/rationale"]);
    expect(rows.every((r) => r.locale === "en" && r.is_source === 1)).toBe(true);
  });
});

describe("entry_market and entry_market_step read overlay and write capture", () => {
  test("PUT captures source rows and GET overlays market_brief and step note in en/ja", async () => {
    const { industryId, analysisId, versionId } = seedIndustryVersion();
    const oppId = seedOpp("Entry market i18n", industryId);
    db.run("UPDATE opportunity SET sizing_analysis_id = ?, sizing_version_id = ? WHERE id = ?", [
      analysisId,
      versionId,
      oppId,
    ]);
    const put = await req(`/api/opportunities/${oppId}/entry-market-derivation?locale=ko`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: json({
        market_brief: "진입 시장 개요",
        steps: [{ base: "s1_anchor", factor: 0.8, source: "report", as_of: "2026-01", note: "지역 비중 근거" }],
      }),
    });
    expect(put.status).toBe(200);
    const em = db.query("SELECT id FROM entry_market WHERE opportunity_id = ?").get(oppId) as { id: string };
    const step = db
      .query("SELECT id FROM entry_market_step WHERE entry_market_id = ? ORDER BY seq LIMIT 1")
      .get(em.id) as { id: string };
    insertTranslation(
      "entry_market",
      em.id,
      "/market_brief",
      "en",
      "Entry market overview",
      sourceHash("entry_market", em.id, "/market_brief", "ko"),
    );
    insertTranslation(
      "entry_market_step",
      step.id,
      "/note",
      "en",
      "Regional weight rationale",
      sourceHash("entry_market_step", step.id, "/note", "ko"),
    );
    const enRes = await req(`/api/opportunities/${oppId}/entry-market-derivation?locale=en`, {
      headers: { cookie },
    });
    expect(enRes.status).toBe(200);
    const en = ((await enRes.json()) as any).data;
    expect(en.market_brief).toBe("Entry market overview");
    expect(en._localization.requested).toBe("en");
    expect(en._localization.served["/market_brief"]).toBe("en");
    expect(en.derivation.steps[0].note).toBe("Regional weight rationale");
    expect(en.derivation.steps[0]._localization.requested).toBe("en");
    expect(en.derivation.steps[0]._localization.served["/note"]).toBe("en");

    const jaRes = await req(`/api/opportunities/${oppId}/entry-market-derivation?locale=ja`, {
      headers: { cookie },
    });
    expect(jaRes.status).toBe(200);
    const ja = ((await jaRes.json()) as any).data;
    expect(ja.market_brief).toBe("Entry market overview"); // ja -> en fallback
    expect(ja.derivation.steps[0].note).toBe("Regional weight rationale");
    expect(ja._localization.requested).toBe("ja");
    expect(ja._localization.served["/market_brief"]).toBe("en");
    expect(ja._localization.fallbacks).toContain("/market_brief");

    // A later en write updates the source rows to the request locale.
    const putEn = await req(`/api/opportunities/${oppId}/entry-market-derivation?locale=en`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: json({ market_brief: "English market brief" }),
    });
    expect(putEn.status).toBe(200);
    const sourceRow = db
      .query(
        "SELECT locale, content FROM localized_content WHERE entity_type = 'entry_market' AND entity_id = ? AND field_path = '/market_brief' AND is_source = 1 AND superseded_at IS NULL",
      )
      .get(em.id) as { locale: string; content: string };
    expect(sourceRow).toEqual({ locale: "en", content: "English market brief" });
  });
});

describe("S6/S7 brownfield_target read overlay, write capture and checklist catalog", () => {
  test("target list/detail/exclude overlay universe_note, screening rationale and checklist labels", async () => {
    const oppId = seedOpp("Brownfield target i18n");
    const createRes = await req(`/api/brownfield/${oppId}/targets?locale=ko`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: json({ company_name: "i18n target", universe_note: "전략 적합" }),
    });
    expect(createRes.status).toBe(201);
    const targetId = ((await createRes.json()) as any).data.id as string;
    const createdRow = db.query("SELECT content_locale FROM brownfield_target WHERE id = ?").get(targetId) as {
      content_locale: string;
    };
    expect(createdRow.content_locale).toBe("ko");
    expect(sourceHash("brownfield_target", targetId, "/universe_note", "ko")).toBeTruthy();

    const screenRes = await req(`/api/brownfield/${oppId}/targets/${targetId}?locale=ko`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: json({
        states: { "t-01": "confirmed" },
        evidence: { "t-01": { rationale: "근거 문장", kind: "secured" } },
      }),
    });
    expect(screenRes.status).toBe(200);
    insertTranslation(
      "brownfield_target",
      targetId,
      "/universe_note",
      "en",
      "Strategic fit",
      sourceHash("brownfield_target", targetId, "/universe_note", "ko"),
    );
    insertTranslation(
      "brownfield_target",
      targetId,
      "/screening_evidence/t-01/rationale",
      "en",
      "Evidence sentence",
      sourceHash("brownfield_target", targetId, "/screening_evidence/t-01/rationale", "ko"),
    );
    const detailRes = await req(`/api/brownfield/targets/${targetId}?locale=en`, { headers: { cookie } });
    expect(detailRes.status).toBe(200);
    const detail = ((await detailRes.json()) as any).data;
    expect(detail.target.universe_note).toBe("Strategic fit");
    expect(detail.target.screening_evidence["t-01"].rationale).toBe("Evidence sentence");
    expect(detail.target._localization.requested).toBe("en");
    expect(detail.target._localization.served["/universe_note"]).toBe("en");
    expect(detail.target._localization.served["/screening_evidence/t-01/rationale"]).toBe("en");
    expect(detail.checklist[0].text).toContain("Equity acquisition feasibility");
    expect(HANGUL.test(detail.checklist.map((i: { text: string }) => i.text).join(" "))).toBe(false);

    const listRes = await req(`/api/brownfield/${oppId}/targets?locale=ja`, { headers: { cookie } });
    expect(listRes.status).toBe(200);
    const list = ((await listRes.json()) as any).data;
    expect(list.targets[0].universe_note).toBe("Strategic fit"); // ja -> en fallback
    expect(list.targets[0]._localization.requested).toBe("ja");
    expect(list.targets[0]._localization.fallbacks).toContain("/universe_note");
    expect(list.checklist[0].text).toContain("株式取得の可能性");
    expect(HANGUL.test(list.checklist.map((i: { text: string }) => i.text).join(" "))).toBe(false);

    const excludeRes = await req(`/api/brownfield/${oppId}/targets/${targetId}/exclude?locale=en`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: json({ reason: "Regulatory barrier" }),
    });
    expect(excludeRes.status).toBe(200);
    const excluded = ((await excludeRes.json()) as any).data;
    expect(excluded.exclusion_reason).toBe("Regulatory barrier");
    expect(excluded._localization.requested).toBe("en");
    const excludedRow = db.query("SELECT content_locale FROM brownfield_target WHERE id = ?").get(targetId) as {
      content_locale: string;
    };
    expect(excludedRow.content_locale).toBe("en");
    const exclusionSource = db
      .query(
        "SELECT locale, content FROM localized_content WHERE entity_type = 'brownfield_target' AND entity_id = ? AND field_path = '/exclusion_reason' AND is_source = 1 AND superseded_at IS NULL",
      )
      .get(targetId) as { locale: string; content: string };
    expect(exclusionSource).toEqual({ locale: "en", content: "Regulatory barrier" });
  });

  test("all checklist families have ko/en/ja display catalogs with locale resolution", () => {
    const ko = JSON.parse(readFileSync(join(PROJECT_ROOT, "app/web-next/locales/ko.json"), "utf8")) as any;
    const en = JSON.parse(readFileSync(join(PROJECT_ROOT, "app/web-next/locales/en.json"), "utf8")) as any;
    const ja = JSON.parse(readFileSync(join(PROJECT_ROOT, "app/web-next/locales/ja.json"), "utf8")) as any;
    const koItems = ko.components.ddChecklist.items;
    const enItems = en.components.ddChecklist.items;
    for (const [checklistId, items] of Object.entries(LIBRARY_CHECKLIST_ITEMS)) {
      const itemList = items as Array<{ id: string; text: string }>;
      expect(Object.keys(koItems[checklistId] ?? {}).sort(), `${checklistId} ko`).toEqual(
        itemList.map((i) => i.id).sort(),
      );
      expect(Object.keys(enItems[checklistId] ?? {}).sort(), `${checklistId} en`).toEqual(
        itemList.map((i) => i.id).sort(),
      );
      for (const item of itemList) {
        const koText = koItems[checklistId][item.id] as string;
        const enText = enItems[checklistId][item.id] as string;
        expect(typeof koText).toBe("string");
        expect(koText.trim().length).toBeGreaterThan(0);
        expect(typeof enText).toBe("string");
        expect(enText.trim().length).toBeGreaterThan(0);
        expect(HANGUL.test(enText), `${checklistId}/${item.id}`).toBe(false);
        const enDisplay = checklistDisplayText(checklistId, item.id, item.text, "en");
        expect(enDisplay.translated).toBe(true);
        expect(enDisplay.text).toBe(enText);
        const jaDisplay = checklistDisplayText(checklistId, item.id, item.text, "ja");
        expect(jaDisplay.translated).toBe(true);
        expect(jaDisplay.text).toBe(ja.components.ddChecklist.items[checklistId][item.id]);
      }
    }
    const screeningEn = screeningItemsForLocale("en");
    expect(screeningEn.length).toBeGreaterThan(0);
    expect(HANGUL.test(screeningEn.map((i) => i.text).join(" "))).toBe(false);
  });
});

describe("S6/S7 eval draft version meta.outputLocale and payload overlay", () => {
  test("schema accepts meta.outputLocale and GET overlays version payload fields in en/ja", async () => {
    const oppId = seedOpp("Eval draft i18n");
    const targetId = `t-${ulid()}`;
    db.run(
      `INSERT INTO brownfield_target (id, opportunity_id, company_name, status, created_at, updated_at)
       VALUES (?,?,?,?,?,?)`,
      [targetId, oppId, "Draft target", "pending", NOW, NOW],
    );
    const payload = {
      schema: 1,
      category: "technical",
      meta: { outputLocale: "ko" },
      criteria_snapshot: [{ criterion_id: "c1", label: "Capability", weight: 1, source: "custom", rubric: null }],
      items: [
        {
          criterion_id: "c1",
          proposed_status: null,
          reason: "근거 부족",
          metrics: [],
          note: "확인 안됨",
          citations: [],
        },
      ],
      human_items: [],
      provisional_score: { score: null, scored_weight: 0, total_weight: 1 },
      dart: null,
      evidence: { disclosures: [], business_report: null, profile: { present: false, version_no: null }, web: [] },
      llm: null,
      runner: { user_id: ANALYST, via: "ui" },
      generated_at: NOW,
    };
    const payloadText = serializeDraftPayload(payload, "technical");
    expect(JSON.parse(payloadText).meta).toEqual({ outputLocale: "ko" });
    const versionId = `bedv-${ulid()}`;
    db.run(
      `INSERT INTO brownfield_eval_draft_version (id, brownfield_target_id, category, version_no, run_id, provisional_score,
         proposed_count, unverified_count, evidence_grade, input_hash, payload, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [versionId, targetId, "technical", 1, null, null, 0, 1, "U", "hash-1", payloadText, ANALYST, NOW],
    );
    insertLocalizedSourceRows(db, {
      entityType: "brownfield_eval_draft_version",
      entityId: versionId,
      payload,
      locale: "ko",
      createdBy: "test",
      createdAt: NOW,
    });
    insertTranslation(
      "brownfield_eval_draft_version",
      versionId,
      "/items/0/reason",
      "en",
      "Insufficient evidence",
      sourceHash("brownfield_eval_draft_version", versionId, "/items/0/reason", "ko"),
    );
    const enRes = await req(
      `/api/brownfield/${oppId}/targets/${targetId}/eval-draft-versions?category=technical&include=payload&locale=en`,
      { headers: { cookie } },
    );
    expect(enRes.status).toBe(200);
    const en = ((await enRes.json()) as any).data.versions[0];
    expect(en.payload.items[0].reason).toBe("Insufficient evidence");
    expect(en.payload.items[0].note).toBe("확인 안됨"); // no en row -> source fallback
    expect(en.payload.meta).toEqual({ outputLocale: "ko" });
    expect(en.payload._localization.requested).toBe("en");
    expect(en.payload._localization.served["/items/0/reason"]).toBe("en");
    expect(en.payload._localization.fallbacks).toContain("/items/0/note");

    const jaRes = await req(
      `/api/brownfield/${oppId}/targets/${targetId}/eval-draft-versions?category=technical&include=payload&locale=ja`,
      { headers: { cookie } },
    );
    expect(jaRes.status).toBe(200);
    const ja = ((await jaRes.json()) as any).data.versions[0];
    expect(ja.payload.items[0].reason).toBe("根拠不足"); // English fallback is rendered as a localized marker
    expect(ja.payload._localization.requested).toBe("ja");
    expect(ja.payload._localization.served["/items/0/reason"]).toBe("en");
  });
});

describe("S6/S7 UI localization status badges", () => {
  test("AI eval version table renders the fallback badge from payload _localization", async () => {
    const WEB = join(PROJECT_ROOT, "app/web-next");
    const { renderToStaticMarkup } = (await import(`${WEB}/node_modules/react-dom/server.js`)) as {
      renderToStaticMarkup: (el: unknown) => string;
    };
    const { createElement } = (await import(`${WEB}/node_modules/react/index.js`)) as {
      createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
    };
    const { NextIntlClientProvider } = (await import(`${WEB}/node_modules/next-intl`)) as {
      NextIntlClientProvider: unknown;
    };
    const { VersionTable } = await import(`${WEB}/components/stages/brownfield/AiEvalVersionPanel.tsx`);
    const en = JSON.parse(readFileSync(join(WEB, "locales/en.json"), "utf8"));
    const html = renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "en", messages: en, now: new Date(), timeZone: "Asia/Seoul" },
        createElement(VersionTable, {
          category: "technical",
          versions: [
            {
              id: "v1",
              category: "technical",
              version_no: 1,
              provisional_score: null,
              proposed_count: 1,
              unverified_count: 0,
              evidence_grade: "C",
              created_at: NOW,
              applied_count: 0,
              reviewed_count: 0,
              payload: {
                criteria_snapshot: [{ criterion_id: "c1", label: "Capability" }],
                items: [{ criterion_id: "c1", proposed_status: "pass", note: "Proposal" }],
                human_items: [],
                meta: { outputLocale: "ko" },
                _localization: {
                  requested: "en",
                  served: { "/items/0/note": "ko" },
                  fallbacks: ["/items/0/note"],
                  stale: [],
                  provenance: { "/items/0/note": "generated" },
                },
              },
            },
          ],
        }),
      ),
    );
    expect(html).toContain("Shown in Korean — English not available yet");
    expect(html).toContain('data-testid="localized-content-status"');
  });

  test("S5 and S6/S7 components wire LocalizedContentStatus to _localization", () => {
    const greenfield = readFileSync(join(PROJECT_ROOT, "app/web-next/components/stages/GreenfieldStage.tsx"), "utf8");
    expect(greenfield).toContain("LocalizedContentStatus");
    expect(greenfield).toContain("selected.assessment?._localization");
    const entryFlow = readFileSync(join(PROJECT_ROOT, "app/web-next/components/EntryMarketFlow.tsx"), "utf8");
    expect(entryFlow).toContain("LocalizedContentStatus");
    expect(entryFlow).toContain("flow?._localization");
    const longlist = readFileSync(
      join(PROJECT_ROOT, "app/web-next/components/stages/brownfield/LonglistTable.tsx"),
      "utf8",
    );
    expect(longlist).toContain("LocalizedContentStatus");
    expect(longlist).toContain("tgt._localization");
    const shortlist = readFileSync(
      join(PROJECT_ROOT, "app/web-next/components/stages/brownfield/ShortlistSection.tsx"),
      "utf8",
    );
    expect(shortlist).toContain("checklistDisplayText");
    const precheck = readFileSync(
      join(PROJECT_ROOT, "app/web-next/components/brownfield-target/TargetPrecheckTab.tsx"),
      "utf8",
    );
    expect(precheck).toContain("checklistDisplayText");
  });
});
