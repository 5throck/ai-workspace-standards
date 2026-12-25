// In-memory SQLite fixture for localization unit tests (migrations 0117 and
// 0225 only — no live database is touched).
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { splitSqlStatements } from "../../../db/migrate.ts";
import { insertLocalizedSourceRows } from "../../../app/web-next/lib/localization/source-writes.ts";

export const LOCALIZATION_TEST_NOW = "2026-12-16T00:00:00.000Z";

function runMigration(db: Database, file: string): void {
  const sql = readFileSync(join(import.meta.dirname, "..", "..", "..", "db", "migrations", file), "utf-8");
  for (const statement of splitSqlStatements(sql)) db.run(statement);
}

export function localizationMemoryDb(opts: { executionJobs?: boolean } = {}): Database {
  const db = new Database(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.run("CREATE TABLE app_user (id TEXT PRIMARY KEY NOT NULL, user_id TEXT)");
  db.run("CREATE TABLE market_sizing_analysis (id TEXT PRIMARY KEY NOT NULL)");
  runMigration(db, "0225_localized_content.sql");
  if (opts.executionJobs !== false) runMigration(db, "0117_execution_job.sql");
  db.run("INSERT INTO md_locale (code, status, synced_at) VALUES ('ko','active',?), ('en','active',?)", [
    LOCALIZATION_TEST_NOW,
    LOCALIZATION_TEST_NOW,
  ]);
  return db;
}

export function fixtureVersionPayload() {
  return {
    stepSummaries: [
      {
        step: 1,
        summary: "시장 규모는 12.5% 성장했습니다 [U1] [[needs_verification]] https://example.com/a — KSIC 2611.",
        source: "llm",
        pendingInputs: [],
      },
    ],
    matrix: {
      limitations: ["한계 설명"],
      chainDirection: { position: "midstream", note: "가치사슬 설명", relatedIndustries: [] },
      competitive: {
        structure: "경쟁 구조",
        players: [
          {
            name: "Player A",
            tier: "leader",
            note: { code: "payload.s1.competitive.player_note", params: { note: "플레이어 설명" } },
            attributes: [],
          },
        ],
      },
      qualitative: { opportunityFactors: [], riskFactors: [] },
      externalForecast: { gapAnalysis: "", newDrivers: [] },
      crossValidation: [],
      verificationLedger: [],
      killCriteriaProposals: [],
      demandPipeline: [],
      regulatoryComparison: [],
      regions: [],
    },
    meta: { outputLocale: "ko" },
  };
}

export function seedVersionSourceRows(
  db: Database,
  opts: { entityId?: string; locale?: string; payload?: unknown } = {},
): { entityId: string; payload: unknown } {
  const entityId = opts.entityId ?? "ver-localization-1";
  const payload = opts.payload ?? fixtureVersionPayload();
  insertLocalizedSourceRows(db, {
    entityType: "market_sizing_version",
    entityId,
    payload,
    locale: opts.locale ?? "ko",
    createdBy: "test-source",
    createdAt: LOCALIZATION_TEST_NOW,
  });
  return { entityId, payload };
}

export function insertLocalizedRow(
  db: Database,
  row: {
    id?: string;
    entityId: string;
    fieldPath: string;
    locale: string;
    content: string;
    isSource?: number;
    provenance?: string;
    status?: string;
    sourceHash: string;
    contentHash?: string;
    promptKey?: string | null;
    llmCallId?: string | null;
    createdBy?: string;
    createdAt?: string;
    supersededAt?: string | null;
  },
): string {
  const id = row.id ?? `row-${Math.random().toString(36).slice(2, 12)}`;
  db.run(
    `INSERT INTO localized_content
      (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
       source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at, superseded_at, superseded_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)`,
    [
      id,
      "market_sizing_version",
      row.entityId,
      row.fieldPath,
      row.locale,
      row.content,
      row.isSource ?? 0,
      row.provenance ?? "machine_translated",
      row.status ?? "fresh",
      row.sourceHash,
      row.contentHash ?? row.sourceHash,
      row.promptKey ?? "i18n.localize_fields",
      row.llmCallId ?? null,
      row.createdBy ?? "localization-job",
      row.createdAt ?? LOCALIZATION_TEST_NOW,
      row.supersededAt ?? null,
    ],
  );
  return id;
}
