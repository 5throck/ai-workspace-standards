// @version 1.0.0
/**
 * Tier 1 drift check (design 2026-12-09-prisma-schema-drift D5, ADR-0211):
 * app/web-next/prisma/schema.prisma must mirror the table layer of the schema
 * that db/migrations produces. No Prisma binary is needed; the database is a
 * throwaway file under the OS temp directory (D5 safety rule).
 *
 * Compared in both directions: table names vs model names, named index names
 * vs `map: "..."` names (sqlite_autoindex_* excluded), and column names vs
 * scalar field names per table. The tables without a NOT NULL primary key are
 * pinned (D7): a new one fails, and a fixed one must be removed from the pin
 * so the set can only shrink. Tier 2 (exact pull equality) is
 * `bun run db:prisma-check`.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import {
  buildMigratedTempDb,
  FIX_COMMAND,
  GENERATED_HEADER,
  NULLABLE_ID_NOTE,
  SCHEMA_PATH,
  type TempDb,
} from "../../scripts/co-newbiz/prisma-schema-sync.ts";

/** D7 pin: tables whose primary key lacks NOT NULL at migration 0205. May only shrink. */
const NULLABLE_PK_TABLES = [
  "antitrust",
  "brownfield_target",
  "brownfield_target_evidence",
  "company_group",
  "company_group_member",
  "company_profile_version",
  "contract_coc",
  "dd_interview",
  "deal_archive",
  "deal_comment",
  "dry_run_session",
  "entry_market",
  "entry_market_competitive",
  "entry_market_fx",
  "entry_market_step",
  "greenfield_assessment",
  "investment_decision",
  "llm_call_log",
  "market_sizing_analysis",
  "market_sizing_version",
  "md_business_target",
  "notification",
  "notification_delivery",
  "notification_recipient_policy",
  "opportunity_sketch_version",
  "opportunity_target_scope",
  "pipeline_run",
  "portfolio_entry",
  "project_business_goal",
  "report_render",
  "share_access",
  "share_link",
  "site",
  "stage_sla",
  "synergy_analysis",
  "synergy_linkage_item",
  "synergy_shortlist_curation",
  "synergy_version",
  "target_costing_analysis",
  "target_scope_region",
  "target_scope_segment",
  "venture_transition_decision",
];

/**
 * Named indexes `db pull` drops although they are plain column indexes: a second
 * partial unique on a column that already carries a field-level `@unique`
 * (Prisma keeps one). Expression indexes (COALESCE(...) keys) are excluded
 * generically in readDb because Prisma cannot represent them at all.
 */
const PULL_DROPPED_INDEXES = new Set(["idx_route_decision_one_draft"]);

const SCALAR =
  /^ {2}(\w+)\s+(?:String|Int|BigInt|Float|Decimal|Boolean|DateTime|Json|Bytes|Unsupported\("[^"]*"\))(?:\?|\[\])?(?:\s|$)/;

interface PrismaStructure {
  models: Map<string, Set<string>>;
  indexNames: Set<string>;
  ignored: Set<string>;
  annotatedNullableId: Set<string>;
}

function parseSchema(text: string): PrismaStructure {
  const models = new Map<string, Set<string>>();
  const indexNames = new Set<string>();
  const ignored = new Set<string>();
  const annotatedNullableId = new Set<string>();
  for (const m of text.matchAll(/^model (\w+) \{\n([\s\S]*?)^\}/gm)) {
    const [, name, body] = m;
    const fields = new Set<string>();
    for (const line of body.split("\n")) {
      if (/^\s+@@ignore\s*$/.test(line)) ignored.add(name);
      if (line.trim() === NULLABLE_ID_NOTE) annotatedNullableId.add(name);
      if (!line.includes("@relation")) {
        for (const idx of line.matchAll(/map: "([^"]+)"/g)) {
          if (!idx[1].startsWith("sqlite_autoindex_")) indexNames.add(idx[1]);
        }
      }
      const f = line.match(SCALAR);
      if (f) fields.add(f[1]);
    }
    models.set(name, fields);
  }
  return { models, indexNames, ignored, annotatedNullableId };
}

interface DbStructure {
  tables: Map<string, Set<string>>;
  indexNames: Set<string>;
  nullablePk: Set<string>;
}

function readDb(path: string): DbStructure {
  const db = new Database(path, { readonly: true });
  try {
    const tables = new Map<string, Set<string>>();
    const nullablePk = new Set<string>();
    const names = db
      .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as { name: string }[];
    for (const { name } of names) {
      const cols = db.query(`PRAGMA table_info("${name}")`).all() as {
        name: string;
        type: string;
        notnull: number;
        pk: number;
      }[];
      tables.set(name, new Set(cols.map((c) => c.name)));
      const pk = cols.filter((c) => c.pk > 0);
      const rowidAlias = pk.length === 1 && pk[0].type.toUpperCase() === "INTEGER";
      if (pk.length === 0 || (!rowidAlias && pk.some((c) => c.notnull === 0))) nullablePk.add(name);
    }
    const idx = db
      .query("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_autoindex_%'")
      .all() as { name: string }[];
    const isExpression = (n: string): boolean =>
      (db.query(`PRAGMA index_xinfo("${n}")`).all() as { key: number; cid: number }[]).some(
        (r) => r.key === 1 && r.cid === -2,
      );
    const indexNames = new Set(idx.map((r) => r.name).filter((n) => !isExpression(n) && !PULL_DROPPED_INDEXES.has(n)));
    return { tables, indexNames, nullablePk };
  } finally {
    db.close();
  }
}

const minus = (a: Iterable<string>, b: Set<string>): string[] => [...a].filter((x) => !b.has(x)).sort();
const hint = ` (fix: ${FIX_COMMAND})`;

/** Every structural disagreement as a readable line; empty means aligned. */
function compareStructure(db: DbStructure, schema: PrismaStructure): string[] {
  const problems: string[] = [];
  const tableNames = new Set(db.tables.keys());
  const modelNames = new Set(schema.models.keys());
  for (const t of minus(tableNames, modelNames)) problems.push(`table ${t} has no model${hint}`);
  for (const m of minus(modelNames, tableNames)) problems.push(`model ${m} has no table (dropped or renamed?)${hint}`);
  for (const i of minus(db.indexNames, schema.indexNames))
    problems.push(`index ${i} missing from schema.prisma${hint}`);
  for (const i of minus(schema.indexNames, db.indexNames))
    problems.push(`index ${i} in schema.prisma but not in the database${hint}`);
  for (const [t, cols] of db.tables) {
    const fields = schema.models.get(t);
    if (!fields) continue;
    for (const c of minus(cols, fields)) problems.push(`column ${t}.${c} has no field${hint}`);
    for (const f of minus(fields, cols)) problems.push(`field ${t}.${f} has no column${hint}`);
  }
  const flagged = new Set([...schema.ignored, ...schema.annotatedNullableId]);
  for (const t of minus(db.nullablePk, flagged))
    problems.push(`table ${t} has no NOT NULL primary key but is neither @@ignore nor annotated${hint}`);
  for (const t of minus(flagged, db.nullablePk))
    problems.push(`model ${t} is flagged as nullable-PK but its table has a NOT NULL primary key${hint}`);
  return problems;
}

let tmp: TempDb;
let dbStructure: DbStructure;
let schemaText: string;

beforeAll(() => {
  tmp = buildMigratedTempDb();
  dbStructure = readDb(tmp.dbPath);
  schemaText = readFileSync(SCHEMA_PATH, "utf-8");
});

afterAll(() => tmp?.cleanup());

describe("schema.prisma mirrors the migrated table layer (Tier 1)", () => {
  test("carries the generated header (never hand-edited)", () => {
    expect(schemaText.startsWith(GENERATED_HEADER)).toBe(true);
  });

  test("tables, named indexes, columns and nullable-PK flags agree in both directions", () => {
    expect(compareStructure(dbStructure, parseSchema(schemaText))).toEqual([]);
  });

  test("tables without a NOT NULL primary key match the D7 pin (new ones fail; fixed ones must be unpinned)", () => {
    const pinned = new Set(NULLABLE_PK_TABLES);
    const added = minus(dbStructure.nullablePk, pinned).map(
      (t) => `new nullable-PK table ${t}: declare the primary key NOT NULL`,
    );
    const fixed = minus(pinned, dbStructure.nullablePk).map(
      (t) => `${t} now has a NOT NULL primary key: remove it from NULLABLE_PK_TABLES`,
    );
    expect([...added, ...fixed]).toEqual([]);
  });
});

describe("Tier 1 catches mutations (design rollout step 2)", () => {
  test("a deleted model fails", () => {
    const mutated = schemaText.replace(/^model request_idempotency \{[\s\S]*?^\}\n/m, "");
    expect(compareStructure(dbStructure, parseSchema(mutated))).toContain(
      `table request_idempotency has no model${hint}`,
    );
  });

  test("a deleted index name fails", () => {
    const mutated = schemaText.replace(/,? ?map: "ux_value_chain_link_edge_live"/, "");
    expect(compareStructure(dbStructure, parseSchema(mutated))).toContain(
      `index ux_value_chain_link_edge_live missing from schema.prisma${hint}`,
    );
  });

  test("a leftover model for a dropped table fails", () => {
    const mutated = `${schemaText}\nmodel screening_longlist {\n  id String @id\n}\n`;
    expect(compareStructure(dbStructure, parseSchema(mutated))).toContain(
      `model screening_longlist has no table (dropped or renamed?)${hint}`,
    );
  });
});
