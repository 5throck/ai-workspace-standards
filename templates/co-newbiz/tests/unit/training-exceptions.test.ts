// @version 1.0.0
// Training showcase exception module (§5.7), IC committee sessions, authored
// ko/en/ja localized_content seeding, and training-specific wiki page coverage.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";

const DIR = mkdtempSync(join(tmpdir(), "co-newbiz-training-exceptions-"));
const DB_PATH = join(DIR, "training.sqlite");
const SAVED_DEPLOYMENT_PROFILE = process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE;
process.env.CO_NEWBIZ_DB_PATH = DB_PATH;
process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
process.env.CO_NEWBIZ_LLM_API_KEY = "";
process.env.CO_NEWBIZ_LLM_MODEL = "";
process.env.DART_API_KEY = "";
process.env.TAVILY_API_KEY = "";
process.env.ECOS_API_KEY = "";
process.env.KRX_API_KEY = "";
process.env.WEB_SEARCH_DDG_ENABLED = "false";

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { applyTrainingScenario, removeTrainingScenario } = await import("../../app/web-next/lib/training/engine.ts");
const { runIdPrefix } = await import("../../app/web-next/lib/training/catalog.ts");
const { verifyTrainingLocalizedContent } = await import("../../app/web-next/lib/training/localized-content.ts");
const { verifyTrainingExceptions, trainingExceptionIds } = await import(
  "../../scripts/co-newbiz/seed-training-exceptions.ts"
);
const { listCommitteeSessions } = await import("../../app/web-next/lib/committee-session.ts");
const { unknownTrainingTokens } = await import("../../app/web-next/lib/training/tokens.ts");
const { parseFrontmatter } = await import("../../scripts/co-newbiz/sync-wiki-projection.ts");

const ROOT = join(import.meta.dirname, "../..");
const ACTOR = "train-admin-exceptions";
let db: Database;

beforeEach(() => {
  process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE = "training";
});
afterEach(() => {
  if (SAVED_DEPLOYMENT_PROFILE === undefined) delete process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE;
  else process.env.CO_NEWBIZ_DEPLOYMENT_PROFILE = SAVED_DEPLOYMENT_PROFILE;
});
beforeAll(() => {
  resetDb();
  runMigrations(DB_PATH);
  db = getDb(DB_PATH);
});
afterAll(() => {
  resetDb();
  if (existsSync(DIR)) rmSync(DIR, { recursive: true, force: true });
});

describe("showcase exception module, IC committees and localized scenario content", () => {
  test("bf-s1-s12: all ten exception facts, IC committee sessions, authored ko/en/ja rows", async () => {
    const res = await applyTrainingScenario({ scenarioId: "bf-s1-s12", actor: ACTOR, locale: "ko" });
    const prefix = runIdPrefix("brownfield", res.run_seq);
    const copy = res.verification.deal_copies[0]!;
    expect(copy.opportunity_id).toBe(`${prefix}-opportunity`);
    expect(copy.project_id).toBe(`${prefix}-project`);

    const exceptions = verifyTrainingExceptions(db, { track: "brownfield", prefix: `${prefix}-ex` });
    expect(exceptions.issues).toEqual([]);
    expect(exceptions.facts).toMatchObject({
      "exceptions.hold.decision": "hold",
      "exceptions.nogo.approval": "rejected",
      "exceptions.conditional.open_conditions": 1,
      "exceptions.kill_override.active": 1,
      "exceptions.rag_cap.grade": "C",
      "exceptions.stale.rows": 1,
      "exceptions.pending_countersign.state": "pending_countersign",
      "exceptions.waiver.rejected": 1,
      "exceptions.s1_evidence_review.states": "pending,rejected",
      "exceptions.data_confidence.unknown": 1,
    });
    const ids = trainingExceptionIds("brownfield", `${prefix}-ex`);
    expect(
      db
        .query("SELECT learning_capture FROM gate_decision WHERE entity_id = ? AND decision = 'kill'")
        .get(ids.killOpportunityId),
    ).toBeTruthy();
    expect(db.query("SELECT 1 FROM closure_record WHERE entity_id = ?").get(ids.killOpportunityId)).toBeTruthy();

    // Committee type coverage: route-steering + target-longlist-shortlist on the opportunity,
    // entity-ic + group-ic on the project.
    const oppSessions = listCommitteeSessions(copy.opportunity_id);
    const oppKeys = new Set(oppSessions.map((s) => s.meta.committee_key));
    expect(oppKeys.has("route-steering-committee")).toBe(true);
    expect(oppKeys.has("target-longlist-shortlist-committee")).toBe(true);
    const projectSessions = listCommitteeSessions(copy.project_id, "project");
    const projectKeys = new Set(projectSessions.map((s) => s.meta.committee_key));
    expect(projectKeys.has("entity-ic-committee")).toBe(true);
    expect(projectKeys.has("group-ic-committee")).toBe(true);

    // Authored localized_content: 25 fields x 3 locales = 75 rows, each field has ko/en/ja.
    const authored = db
      .query(
        "SELECT entity_type, entity_id, field_path, locale, is_source, provenance FROM localized_content WHERE created_by = 'system:training-scenario' AND entity_id LIKE ?",
      )
      .all(`${prefix}%`) as Array<{
      entity_type: string;
      entity_id: string;
      field_path: string;
      locale: string;
      is_source: number;
      provenance: string;
    }>;
    expect(authored).toHaveLength(75);
    expect(authored.every((r) => r.provenance === "human_edited")).toBe(true);
    expect(authored.filter((r) => r.locale === "ko").every((r) => r.is_source === 1)).toBe(true);
    expect(authored.filter((r) => r.locale !== "ko").every((r) => r.is_source === 0)).toBe(true);
    const fields = new Map<string, Set<string>>();
    for (const r of authored) {
      const key = `${r.entity_type}:${r.entity_id}:${r.field_path}`;
      const set = fields.get(key) ?? new Set<string>();
      set.add(r.locale);
      fields.set(key, set);
    }
    expect(fields.size).toBe(25);
    for (const locales of fields.values()) expect([...locales].sort()).toEqual(["en", "ja", "ko"]);
    const localized = verifyTrainingLocalizedContent(db, {
      track: "brownfield",
      checkpoint: null,
      copies: [
        {
          learnerNo: null,
          idPrefix: prefix,
          seed: {
            industryId: `${prefix}-industry`,
            companyId: `${prefix}-company`,
            analysisId: `${prefix}-analysis`,
            versionId: `${prefix}-analysis-v1`,
            opportunityId: `${prefix}-opportunity`,
            projectId: `${prefix}-project`,
            killedOpportunityId: `${prefix}-killed-opportunity`,
          },
        },
      ],
    });
    expect(localized.issues).toEqual([]);
    expect(localized.verifiedFields).toBe(25);
    expect(res.counts.localized_rows).toBeGreaterThanOrEqual(75);

    const removed = removeTrainingScenario({ runId: res.run_id, actor: ACTOR });
    expect(removed.status).toBe("removed");
    expect(removed.fk_violations).toBe(0);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    // Immutable exception rows are retained as history after removal.
    expect(
      db.query("SELECT 1 FROM gate_decision_stale WHERE decision_id = ?").get(`${prefix}-ex-stale-screening-go`),
    ).toBeTruthy();
    expect(
      db.query("SELECT 1 FROM kill_criteria_override WHERE entity_id = ?").get(ids.killCriteriaProjectId),
    ).toBeTruthy();
  }, 180_000);

  test("gf-s1-s12: exception facts, route-steering + IC committees, authored ko/en/ja rows", async () => {
    const res = await applyTrainingScenario({ scenarioId: "gf-s1-s12", actor: ACTOR, locale: "en" });
    const prefix = runIdPrefix("greenfield", res.run_seq);
    const copy = res.verification.deal_copies[0]!;
    const exceptions = verifyTrainingExceptions(db, { track: "greenfield", prefix: `${prefix}-ex` });
    expect(exceptions.issues).toEqual([]);
    expect(exceptions.facts["exceptions.rag_cap.grade"]).toBe("C");
    expect(exceptions.facts["exceptions.kill_override.active"]).toBe(1);
    const oppKeys = new Set(listCommitteeSessions(copy.opportunity_id).map((s) => s.meta.committee_key));
    expect(oppKeys.has("route-steering-committee")).toBe(true);
    const projectKeys = new Set(listCommitteeSessions(copy.project_id, "project").map((s) => s.meta.committee_key));
    expect(projectKeys.has("entity-ic-committee")).toBe(true);
    expect(projectKeys.has("group-ic-committee")).toBe(true);
    const authoredCount = Number(
      (
        db
          .query(
            "SELECT COUNT(*) AS n FROM localized_content WHERE created_by = 'system:training-scenario' AND entity_id LIKE ?",
          )
          .get(`${prefix}%`) as { n: number }
      ).n,
    );
    expect(authoredCount).toBe(66); // 22 fields x 3 locales
    const localized = verifyTrainingLocalizedContent(db, {
      track: "greenfield",
      checkpoint: null,
      copies: [
        {
          learnerNo: null,
          idPrefix: prefix,
          seed: {
            industryId: `${prefix}-industry`,
            companyId: `${prefix}-company`,
            analysisId: `${prefix}-analysis`,
            versionId: `${prefix}-analysis-v1`,
            opportunityId: `${prefix}-opportunity`,
            projectId: `${prefix}-project`,
          },
        },
      ],
    });
    expect(localized.issues).toEqual([]);
    expect(localized.verifiedFields).toBe(22);
    const removed = removeTrainingScenario({ runId: res.run_id, actor: ACTOR });
    expect(removed.status).toBe("removed");
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  }, 180_000);
});

describe("training-specific general wiki pages", () => {
  const pages: Array<[string, string, string, string]> = [
    [
      "95-training-getting-started",
      "95-훈련-시작하기.md",
      "95-training-getting-started.md",
      "95-training-getting-started.md",
    ],
    [
      "96-training-practice-brownfield",
      "96-훈련-실습-과제-브라운필드.md",
      "96-training-practice-brownfield.md",
      "96-training-practice-brownfield.md",
    ],
    [
      "97-training-practice-greenfield",
      "97-훈련-실습-과제-그린필드.md",
      "97-training-practice-greenfield.md",
      "97-training-practice-greenfield.md",
    ],
    ["98-training-exceptions", "98-훈련-예외-경로.md", "98-training-exceptions.md", "98-training-exceptions.md"],
    ["99-training-setup", "99-훈련-설정-안내.md", "99-training-setup.md", "99-training-setup.md"],
  ];
  test("ko/en/ja training pages carry shared ids, counterparts, valid tokens and no hardcoded demo IDs", () => {
    for (const [id, koFile, enFile, jaFile] of pages) {
      for (const [locale, file] of [
        ["ko", koFile],
        ["en", enFile],
        ["ja", jaFile],
      ] as const) {
        const raw = readFileSync(join(ROOT, "docs", "wiki", locale, file), "utf-8");
        const { attrs, body } = parseFrontmatter(raw);
        expect(attrs.id).toBe(id);
        expect(attrs.lang).toBe(locale);
        if (locale !== "ko") expect(attrs.counterpart).toBe(id);
        expect(unknownTrainingTokens(body)).toEqual([]);
        expect(body).not.toMatch(/demo-s1-s12-|demo-gf-|trn-(?:bf|gf)-r\d+/);
        expect(body).toContain(`/wiki/training/${locale}/`);
        expect(body).toMatch(/training-token:\{[a-zA-Z]+\}/);
      }
    }
  });
});
