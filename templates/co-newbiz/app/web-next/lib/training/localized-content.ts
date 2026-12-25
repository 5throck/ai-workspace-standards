// Authored ko/en/ja scenario narrative (design 2026-12-19-training-demo-scenarios
// §6.3, §6.4). Model-narrative fields are seeded into localized_content as a ko
// source mirror (is_source=1, byte-identical to the base column) plus en and ja
// human-edited rows — no runtime LLM translation. The content catalog lives in
// content.json so the source-code Korean-literal baseline does not grow.
import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { ulid } from "../../../../db/lib/ulid.ts";
import { getLocaleEntry } from "../../i18n/config.ts";
import contentData from "./content.json";
import type { TrainingDealCopy } from "./catalog.ts";
import type { TrainingScenarioDef, TrainingScenarioSeed, TrainingTrack } from "./types.ts";

export interface LocalizedContentEntry {
  phase: "base" | "afterS4" | "afterS5";
  entityType: string;
  entityId: string;
  path: string;
  ko: string;
  en: string;
  ja: string;
}

interface ContentCatalog {
  version: number;
  tracks: Record<TrainingTrack, LocalizedContentEntry[]>;
}

const CATALOG = contentData as ContentCatalog;

const ENTITY_TABLE: Record<string, string> = {
  market_sizing_version: "market_sizing_version",
  opportunity: "opportunity",
  synergy_version: "synergy_version",
  route_decision: "route_decision",
  brownfield_target: "brownfield_target",
  greenfield_assessment: "greenfield_assessment",
  venture_transition_decision: "venture_transition_decision",
  financing_sources_uses: "financing_sources_uses",
  valuation_simulation: "valuation_simulation",
};

const TRAINING_CONTENT_ACTOR = "system:training-scenario";

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function checkpointAllows(phase: LocalizedContentEntry["phase"], checkpoint: string | null): boolean {
  if (phase === "base") return true;
  if (checkpoint === "S4") return false;
  if (phase === "afterS5" && checkpoint === "S5") return false;
  return true;
}

export function localizedEntriesFor(track: TrainingTrack, checkpoint: string | null): LocalizedContentEntry[] {
  return CATALOG.tracks[track].filter((entry) => checkpointAllows(entry.phase, checkpoint));
}

/** Expected authored localized_content row count for a scenario run (3 locales per field). */
export function expectedLocalizedRowCount(def: TrainingScenarioDef, learners = 1): number {
  const copies = def.mode === "practice" ? learners : 1;
  return localizedEntriesFor(def.track, def.checkpoint).length * copies * 3;
}

interface EntityContext {
  prefix: string;
  seed: TrainingScenarioSeed;
}

function resolveEntityId(template: string, ctx: EntityContext): string {
  return template
    .replaceAll("{prefix}", ctx.prefix)
    .replaceAll("{versionId}", ctx.seed.versionId)
    .replaceAll("{opportunityId}", ctx.seed.opportunityId)
    .replaceAll("{projectId}", ctx.seed.projectId);
}

function ensureLocaleRow(db: Database, code: string, now: string): void {
  const existing = db.query("SELECT code FROM md_locale WHERE code = ?").get(code) as { code: string } | null;
  if (existing) return;
  const entry = getLocaleEntry(code);
  db.run("INSERT OR IGNORE INTO md_locale (code, status, synced_at) VALUES (?, ?, ?)", [
    code,
    entry?.status ?? "active",
    now,
  ]);
}

function entityExists(db: Database, table: string, id: string): boolean {
  const safe = table.replace(/[^A-Za-z0-9_]/g, "");
  return !!db.query(`SELECT 1 FROM "${safe}" WHERE id = ? LIMIT 1`).get(id);
}

function insertRow(
  db: Database,
  opts: {
    entityType: string;
    entityId: string;
    fieldPath: string;
    locale: string;
    content: string;
    isSource: 0 | 1;
    sourceHash: string;
    contentHash: string;
    now: string;
  },
): void {
  db.run(
    `INSERT INTO localized_content
       (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
        source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at,
        superseded_at, superseded_by)
     VALUES (?,?,?,?,?,?,?, 'human_edited', 'fresh', ?,?,NULL,NULL,?,?,NULL,NULL)`,
    [
      ulid(),
      opts.entityType,
      opts.entityId,
      opts.fieldPath,
      opts.locale,
      opts.content,
      opts.isSource,
      opts.sourceHash,
      opts.contentHash,
      TRAINING_CONTENT_ACTOR,
      opts.now,
    ],
  );
}

export interface SeedLocalizedContentResult {
  fields: number;
  rows: number;
  skipped: string[];
}

/** Seed authored ko source + en + ja rows for one deal copy (run-scoped entity ids). */
export function seedTrainingLocalizedContent(
  db: Database,
  opts: { track: TrainingTrack; checkpoint: string | null; prefix: string; seed: TrainingScenarioSeed; now: string },
): SeedLocalizedContentResult {
  ensureLocaleRow(db, "ko", opts.now);
  ensureLocaleRow(db, "en", opts.now);
  ensureLocaleRow(db, "ja", opts.now);
  const entries = localizedEntriesFor(opts.track, opts.checkpoint);
  const ctx: EntityContext = { prefix: opts.prefix, seed: opts.seed };
  let fields = 0;
  let rows = 0;
  const skipped: string[] = [];
  for (const entry of entries) {
    const entityId = resolveEntityId(entry.entityId, ctx);
    const table = ENTITY_TABLE[entry.entityType];
    if (!table || !entityExists(db, table, entityId)) {
      skipped.push(`${entry.entityType}:${entityId}:${entry.path}`);
      continue;
    }
    const sourceHash = sha256(entry.ko);
    insertRow(db, {
      entityType: entry.entityType,
      entityId,
      fieldPath: entry.path,
      locale: "ko",
      content: entry.ko,
      isSource: 1,
      sourceHash,
      contentHash: sourceHash,
      now: opts.now,
    });
    insertRow(db, {
      entityType: entry.entityType,
      entityId,
      fieldPath: entry.path,
      locale: "en",
      content: entry.en,
      isSource: 0,
      sourceHash,
      contentHash: sha256(entry.en),
      now: opts.now,
    });
    insertRow(db, {
      entityType: entry.entityType,
      entityId,
      fieldPath: entry.path,
      locale: "ja",
      content: entry.ja,
      isSource: 0,
      sourceHash,
      contentHash: sha256(entry.ja),
      now: opts.now,
    });
    fields += 1;
    rows += 3;
  }
  return { fields, rows, skipped };
}

/** Machine-contract tokens that must be identical multisets across ko/en/ja. */
export function machineContractTokens(text: string): string[] {
  const matches = text.match(/ADR-\d{4}|S\d+(?:[-–]\d+)?|\d+(?:\.\d+)?|https?:\/\/\S+/g) ?? [];
  return matches.slice().sort();
}

export interface VerifyLocalizedContentResult {
  issues: string[];
  verifiedFields: number;
  rowCount: number;
}

/** Verify authored localized_content completeness + machine-contract parity for a run. */
export function verifyTrainingLocalizedContent(
  db: Database,
  opts: { track: TrainingTrack; checkpoint: string | null; copies: TrainingDealCopy[] },
): VerifyLocalizedContentResult {
  const issues: string[] = [];
  let verifiedFields = 0;
  let rowCount = 0;
  for (const copy of opts.copies) {
    const prefix = copy.idPrefix ?? "";
    const ctx: EntityContext = { prefix, seed: copy.seed };
    for (const entry of localizedEntriesFor(opts.track, opts.checkpoint)) {
      const entityId = resolveEntityId(entry.entityId, ctx);
      const table = ENTITY_TABLE[entry.entityType];
      if (!table || !entityExists(db, table, entityId)) continue;
      const rows = db
        .query(
          `SELECT locale, content, is_source, provenance, source_hash, content_hash, created_by
             FROM localized_content
            WHERE entity_type = ? AND entity_id = ? AND field_path = ? AND superseded_at IS NULL
              AND locale IN ('ko','en','ja')
            ORDER BY locale`,
        )
        .all(entry.entityType, entityId, entry.path) as Array<{
        locale: string;
        content: string;
        is_source: number;
        provenance: string;
        source_hash: string;
        content_hash: string;
        created_by: string;
      }>;
      rowCount += rows.length;
      const byLocale = new Map(rows.map((r) => [r.locale, r]));
      const ko = byLocale.get("ko");
      const en = byLocale.get("en");
      const ja = byLocale.get("ja");
      if (!ko || !en || !ja) {
        issues.push(
          `localized_content missing locale rows for ${entry.entityType}:${entityId}:${entry.path} (found ${[...byLocale.keys()].sort().join(",") || "none"})`,
        );
        continue;
      }
      const expected = {
        ko: { content: entry.ko, isSource: 1 },
        en: { content: entry.en, isSource: 0 },
        ja: { content: entry.ja, isSource: 0 },
      } as const;
      for (const locale of ["ko", "en", "ja"] as const) {
        const row = byLocale.get(locale);
        if (!row) continue;
        const exp = expected[locale];
        if (row.content !== exp.content) {
          issues.push(`localized_content content mismatch for ${entry.entityType}:${entityId}:${entry.path}:${locale}`);
        }
        if (row.is_source !== exp.isSource) {
          issues.push(
            `localized_content is_source mismatch for ${entry.entityType}:${entityId}:${entry.path}:${locale}`,
          );
        }
        if (row.provenance !== "human_edited") {
          issues.push(
            `localized_content provenance ${row.provenance} for ${entry.entityType}:${entityId}:${entry.path}:${locale}`,
          );
        }
        if (row.created_by !== TRAINING_CONTENT_ACTOR) {
          issues.push(
            `localized_content created_by ${row.created_by} for ${entry.entityType}:${entityId}:${entry.path}:${locale}`,
          );
        }
        if (row.source_hash !== sha256(entry.ko)) {
          issues.push(
            `localized_content source_hash mismatch for ${entry.entityType}:${entityId}:${entry.path}:${locale}`,
          );
        }
        if (row.content_hash !== sha256(exp.content)) {
          issues.push(
            `localized_content content_hash mismatch for ${entry.entityType}:${entityId}:${entry.path}:${locale}`,
          );
        }
      }
      const koTokens = machineContractTokens(entry.ko);
      for (const [locale, text] of [
        ["en", entry.en],
        ["ja", entry.ja],
      ] as const) {
        const tokens = machineContractTokens(text);
        if (tokens.join("|") !== koTokens.join("|")) {
          issues.push(
            `localized_content machine-contract parity mismatch for ${entry.entityType}:${entityId}:${entry.path}:${locale}`,
          );
        }
      }
      verifiedFields += 1;
    }
  }
  return { issues, verifiedFields, rowCount };
}
