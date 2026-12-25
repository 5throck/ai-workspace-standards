// PR 15 — Wave (d) S9–S12 route-level builders locale tests (ADR-0230 /
// design 2026-12-16-llm-output-locale §5, §7.3-§7.6, §8, §12 rows 13-15).
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-routes-s9-s12-locale.sqlite");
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
const manifest = await import("../../app/web-next/lib/localization/manifest.ts");
const sourceWrites = await import("../../app/web-next/lib/localization/source-writes.ts");
const read = await import("../../app/web-next/lib/localization/read.ts");
const legacy = await import("../../app/web-next/lib/localization/legacy-prose.ts");
const enqueue = await import("../../app/web-next/lib/localization/enqueue.ts");

const NOW = "2026-12-17T03:00:00.000Z";
const HANGUL = /[\uAC00-\uD7A3]/;

afterAll(() => {
  resetDb();
  if (PREV_DB === undefined) delete process.env.CO_NEWBIZ_DB_PATH;
  else process.env.CO_NEWBIZ_DB_PATH = PREV_DB;
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("S9–S12 prompt templates render in the requested output locale", () => {
  test("s9 dd_tailor draft and repair render declared params in ko and en", () => {
    const draft = renderPrompt("s9.dd_tailor.draft", {
      outputLocale: "en",
      params: { domain: "commercial", industry: "robotics", projectId: "proj-1" },
    });
    expect(draft.messages[0]?.content).toContain("Write every narrative value in English");
    expect(draft.messages[0]?.content).not.toMatch(HANGUL);
    expect(draft.messages[1]?.content).toContain("Domain: commercial");
    expect(draft.messages[1]?.content).toContain("Industry: robotics");
    expect(draft.messages[1]?.content).not.toMatch(HANGUL);
    expect(draft.agent.key).toBe("technical-dd-agent");
    expect(draft.agent.detail?.outputLocale).toBe("en");
    expect(draft.agent.detail?.template).toBe("s9.dd_tailor.draft");

    const repair = renderPrompt("s9.dd_tailor.repair", {
      outputLocale: "ko",
      params: { attempt: 1, rejectedText: "[]" },
    });
    expect(repair.messages[0]?.content).toContain("Write every narrative value in Korean");
    expect(repair.messages[1]?.content).toContain("attempt 1");
    expect(repair.agent.detail?.template).toBe("s9.dd_tailor.repair");
  });

  test("s10 templates (deal structure, site regulatory) render declared params", () => {
    const deal = renderPrompt("s10.deal_structure_recommendation", {
      outputLocale: "en",
      params: { context: "Project: p1\n[S8 adopted BC]\nNone adopted" },
    });
    expect(deal.messages[0]?.content).toContain("Write every narrative value in English");
    expect(deal.messages[1]?.content).toContain("Draft the investment-structure hypothesis");
    expect(deal.messages[1]?.content).toContain("Project: p1");
    expect(deal.messages[1]?.content).not.toMatch(HANGUL);

    const site = renderPrompt("s10.site_regulatory_draft", {
      outputLocale: "ko",
      params: { context: "Site name: Plant A\nAddress: Seoul" },
    });
    expect(site.messages[0]?.content).toContain("Write every narrative value in Korean");
    expect(site.messages[1]?.content).toContain("Site name: Plant A");
    expect(site.agent.key).toBe("legal-counsel");
  });

  test("s11 templates (integrated insight, report narration, project gate brief) render declared params", () => {
    const insight = renderPrompt("s11.integrated_insight", {
      outputLocale: "en",
      params: { context: '{"rag":{"grade":"B"}}' },
    });
    expect(insight.messages[1]?.content).toContain("integrated insight review");
    expect(insight.messages[1]?.content).toContain('{"rag":{"grade":"B"}}');
    expect(insight.agent.detail?.outputLocale).toBe("en");

    const report = renderPrompt("s11.report_narration", {
      outputLocale: "en",
      params: { facts: "NPV 10 / IRR 12%" },
    });
    expect(report.messages[1]?.content).toContain("Review facts:");
    expect(report.messages[1]?.content).toContain("NPV 10 / IRR 12%");

    const gate = renderPrompt("project.gate_brief", {
      outputLocale: "ko",
      params: { gate: "entity_ic", context: "[S9 DD]\nchecklist" },
    });
    expect(gate.messages[0]?.content).toContain("Write every narrative value in Korean");
    expect(gate.messages[1]?.content).toContain("entity_ic gate progress brief");
    expect(gate.agent.key).toBe("risk-officer");
  });

  test("s12 templates (monitoring brief, milestone suggest) render declared params and boolean conditionals", () => {
    const monitoring = renderPrompt("s12.monitoring_brief", {
      outputLocale: "en",
      params: { context: "Project: p1", transitionVocabulary: "graduate_to_core | reduce_or_divest" },
    });
    expect(monitoring.messages[1]?.content).toContain("Transition vocabulary: graduate_to_core");
    expect(monitoring.agent.detail?.outputLocale).toBe("en");

    const green = renderPrompt("s12.milestone_suggest", {
      outputLocale: "en",
      params: {
        greenfield: true,
        brownfield: false,
        otherTrack: false,
        track: "greenfield",
        caseBlock: "Case A (scenario base)",
        existingBlock: "none",
      },
    });
    expect(green.messages[1]?.content).toContain("Track: greenfield");
    expect(green.messages[1]?.content).not.toContain("Track: brownfield");
    expect(green.messages[1]?.content).toContain("Scope: brownfield integration (PMI) milestones are outside");
    const other = renderPrompt("s12.milestone_suggest", {
      outputLocale: "en",
      params: {
        greenfield: false,
        brownfield: false,
        otherTrack: true,
        track: "unknown",
        caseBlock: "not adopted",
        existingBlock: "none",
      },
    });
    expect(other.messages[1]?.content).toContain("Track: unknown.");
    expect(other.messages[1]?.content).not.toContain("Track: greenfield");
  });

  test("new S9–S12 templates are visible in the Flow Console catalog", () => {
    expect(PM_CATALOG["s9.dd_tailor"].agentKey).toBe("technical-dd-agent");
    expect(PM_CATALOG["s9.dd_tailor.draft"].activityId).toBe("technical-dd");
    expect(PM_CATALOG["s9.dd_tailor.repair"].agentKey).toBe("technical-dd-agent");
    expect(PM_CATALOG["s10.deal_structure_recommendation"].activityId).toBe("deal-structure-hypothesis");
    expect(PM_CATALOG["s10.site_regulatory_draft"].stageId).toBeNull();
    expect(PM_CATALOG["s11.integrated_insight"].activityId).toBe("ic-preparation");
    expect(PM_CATALOG["s11.report_narration"].agentKey).toBe("pm");
    expect(PM_CATALOG["project.gate_brief"].agentKey).toBe("risk-officer");
    expect(PM_CATALOG["s12.monitoring_brief"].activityId).toBe("portfolio-monitoring");
    expect(PM_CATALOG["s12.milestone_suggest"].stageId).toBe("S12");
  });
});

describe("S9–S12 deterministic prose codes render from catalogs", () => {
  test("stageText renders S9–S12 catalog keys in ko and en with ICU params", () => {
    expect(stageText("ko", "s9", "dd_tailor.commercial.0.label", { industry: "로봇" })).toContain("로봇");
    expect(stageText("en", "s9", "dd_tailor.commercial.0.label", { industry: "robotics" })).toContain("robotics");
    expect(stageText("ko", "s9", "dd_tailor.activity.summary", { count: 5 })).toContain("5건");
    expect(stageText("en", "s10", "deal_structure.manifest.s8_adopted")).toBe("S8 adopted Business Case summary");
    expect(stageText("en", "s10", "site_regulatory.fallback.synthesis", { site: "A", address: "B" })).toContain('"A"');
    expect(
      stageText("en", "s11", "integrated_insight.fallback.synthesis", {
        total: 3,
        unanswered: 1,
        failed: 0,
        certainty: stageText("en", "s11", "integrated_insight.fallback.certainty_met"),
        high: 2,
      }),
    ).toContain("1 of 3");
    expect(stageText("en", "s12", "monitoring.fallback.key_evidence", { scorecard: 2, certs: 1, talent: 3 })).toContain(
      "Scorecard 2",
    );
    expect(stageText("ko", "s12", "milestone.fallback.greenfield.0.title")).toContain("TRL");
    expect(stageProse("s12", "milestone.note.llm")).toEqual({
      code: "payload.s12.milestone.note.llm",
      params: {},
    });
  });

  test("ko and en catalogs have identical payload.s9–s12 key sets", () => {
    const ko = JSON.parse(readFileSync(join(ROOT, "app/web-next/locales/ko.json"), "utf8"));
    const en = JSON.parse(readFileSync(join(ROOT, "app/web-next/locales/en.json"), "utf8"));
    const flatten = (obj: Record<string, unknown>, prefix = ""): string[] =>
      Object.entries(obj).flatMap(([k, v]) =>
        v && typeof v === "object" && !Array.isArray(v)
          ? flatten(v as Record<string, unknown>, `${prefix}${k}.`)
          : [`${prefix}${k}`],
      );
    for (const stage of ["s9", "s10", "s11", "s12"]) {
      expect(flatten(en.payload[stage]).sort()).toEqual(flatten(ko.payload[stage]).sort());
    }
  });
});

describe("manifest extraction, localized source writes and legacy detection for S9 custom items", () => {
  test("project_checklist_item_custom manifest extracts narrative only", () => {
    const payload = { item_label: "Verify contracts", rationale: "Concentration risk", status: "proposed" };
    expect(manifest.localizedFields("project_checklist_item_custom", payload).map((f) => f.path)).toEqual([
      "/item_label",
      "/rationale",
    ]);
    expect(
      manifest.localizedFields("project_checklist_item_custom", { item_label: "Only label", rationale: null }),
    ).toEqual([{ path: "/item_label", text: "Only label" }]);
    expect(manifest.promptKeyForField("project_checklist_item_custom", "/item_label")).toBe("s9.dd_tailor");
    expect(manifest.manifestFor("project_checklist_item_custom")?.storage).toBe("inline");
  });

  test("source rows write transactionally and roll back together with the custom item", () => {
    db.run("CREATE TABLE IF NOT EXISTS test_parent_s912 (id TEXT PRIMARY KEY)");
    const payload = { item_label: "Verify contracts", rationale: "Concentration risk" };
    const { result, localizedRows } = sourceWrites.withLocalizedSourceRows(
      db,
      {
        entityType: "project_checklist_item_custom",
        entityId: "custom-s912-1",
        payload,
        locale: "en",
        createdBy: "tester",
        createdAt: NOW,
      },
      () => {
        db.run("INSERT INTO test_parent_s912 (id) VALUES ('custom-s912-1')");
        return "ok";
      },
    );
    expect(result).toBe("ok");
    expect(localizedRows.map((r) => r.field_path)).toEqual(["/item_label", "/rationale"]);
    for (const row of localizedRows) {
      expect(row.locale).toBe("en");
      expect(row.is_source).toBe(1);
      expect(row.provenance).toBe("generated");
      expect(row.source_hash).toBe(sourceWrites.sha256Hex(row.content));
      expect(row.prompt_key).toBe("s9.dd_tailor");
    }

    db.run(
      `CREATE TRIGGER fail_loc_s912 BEFORE INSERT ON localized_content
       BEGIN SELECT RAISE(ABORT, 'simulated localized_content failure'); END;`,
    );
    let threw = false;
    try {
      sourceWrites.withLocalizedSourceRows(
        db,
        {
          entityType: "project_checklist_item_custom",
          entityId: "custom-s912-rollback",
          payload,
          locale: "en",
          createdBy: "tester",
          createdAt: NOW,
        },
        () => db.run("INSERT INTO test_parent_s912 (id) VALUES ('custom-s912-rollback')"),
      );
    } catch (err) {
      threw = String(err).includes("simulated localized_content failure");
    }
    db.run("DROP TRIGGER IF EXISTS fail_loc_s912");
    expect(threw).toBe(true);
    expect(
      (db.query("SELECT COUNT(*) c FROM test_parent_s912 WHERE id = 'custom-s912-rollback'").get() as { c: number }).c,
    ).toBe(0);
    expect(
      (
        db.query("SELECT COUNT(*) c FROM localized_content WHERE entity_id = 'custom-s912-rollback'").get() as {
          c: number;
        }
      ).c,
    ).toBe(0);
  });

  test("read overlay resolves requested locale -> fallback -> source and never mutates the payload", () => {
    const payload = { item_label: "Verify contracts", rationale: "Concentration risk" };
    db.transaction(() => {
      sourceWrites.insertLocalizedSourceRows(db, {
        entityType: "project_checklist_item_custom",
        entityId: "custom-s912-overlay",
        payload,
        locale: "en",
        createdBy: "tester",
        createdAt: NOW,
      });
    })();
    const source = db
      .query(
        "SELECT source_hash FROM localized_content WHERE entity_id = 'custom-s912-overlay' AND field_path = '/item_label'",
      )
      .get() as { source_hash: string };
    const translated = "계약서 기준으로 검증";
    db.run(
      `INSERT INTO localized_content
        (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
         source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at, superseded_at, superseded_by)
       VALUES (?,?,?,?,?,?,0,'machine_translated','fresh',?,?,'i18n.localize_fields',NULL,'localization-job',?,NULL,NULL)`,
      [
        "custom-s912-ko",
        "project_checklist_item_custom",
        "custom-s912-overlay",
        "/item_label",
        "ko",
        translated,
        source.source_hash,
        sourceWrites.sha256Hex(translated),
        NOW,
      ],
    );
    const overlaid = read.overlayLocalized(payload, "project_checklist_item_custom", "custom-s912-overlay", "ko");
    expect(overlaid.item_label).toBe(translated);
    expect(overlaid.rationale).toBe("Concentration risk");
    const meta = (overlaid as { _localization: any })._localization;
    expect(meta.served["/item_label"]).toBe("ko");
    expect(meta.provenance["/item_label"]).toBe("machine_translated");
    expect(meta.fallbacks).toContain("/rationale");
    expect(payload.item_label).toBe("Verify contracts");
  });

  test("legacy payloads are detected as legacy prose; new writes are marked by meta.outputLocale", () => {
    expect(
      legacy.detectLegacyProse("project_checklist_item_custom", { item_label: "이전 항목", rationale: "사유" }).legacy,
    ).toBe(true);
    expect(
      legacy.detectLegacyProse("project_checklist_item_custom", {
        item_label: "새 항목",
        rationale: "사유",
        meta: { outputLocale: "ko" },
      }).legacy,
    ).toBe(false);
  });

  test("default request-only policy enqueues no automatic localization job", () => {
    const jobs = enqueue.enqueueEagerLocalizationJobs(db, {
      entityType: "project_checklist_item_custom",
      entityId: "custom-s912-eager",
      sourceLocale: "en",
      createdBy: "tester",
    });
    expect(jobs).toEqual([]);
    const count = db
      .query(
        "SELECT COUNT(*) c FROM execution_job WHERE kind = 'localize_artifact' AND json_extract(payload_json, '$.entityId') = 'custom-s912-eager'",
      )
      .get() as { c: number };
    expect(count.c).toBe(0);
  });
});
