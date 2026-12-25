// @version 1.0.0
/**
 * Schema-document drift guard — the check §14 of `docs/architecture/db-schema.md`
 * specifies ("Drift guard (built — `tests/unit/db-schema-doc-drift.test.ts`)").
 *
 * The defect this closes: the document claimed full coverage of a 68-table schema at
 * migration 0011 while the applied schema had grown to 214 tables. Nothing compared
 * the two, so nine months of pipeline tables were built ahead of their reference.
 *
 * Method (the same one the audit that produced §14 used): apply the repo's own
 * migration runner to a scratch database — `runMigrations(dbPath)`, the call
 * `tests/unit/migration-runner.test.ts` and every `migration-*.test.ts` already
 * makes, never a second runner — then read the applied schema from `sqlite_master`
 * rather than parsing migration SQL, so a table rebuilt by 0019/0028/0033/0124/
 * 0137/0185 is seen in its final shape.
 *
 * "Described" means the table is the SUBJECT of a documentation row: its name is
 * the first cell of a markdown table row under a `| Table | ... |` header. A
 * backticked mention anywhere else — in another table's Purpose cell, in prose, or
 * inside §14's own register — does NOT count. That distinction is the whole point:
 * a laxer rule would let the register satisfy the check by naming a table it
 * explicitly says it does not describe.
 *
 * The allowlist is not a constant in this file. It is §14's register section,
 * parsed from the document, so the document stays the single record: documenting a
 * table removes its register entry (and this test fails until it does), while an
 * undocumented one is legal only while the register names it. §14's per-family
 * Count column is asserted against the names actually listed, because a register
 * whose arithmetic has drifted is not a record.
 *
 * Deliberately one-directional: a documented table that no longer exists does NOT
 * fail this test. The document is the statement of intent and has historically run
 * a stage ahead of the migrations (the 68-table pass documented tables before they
 * landed); making that a red would give the guard a second, unrelated meaning and
 * a reader could no longer tell "the schema moved" from "the doc is planning
 * ahead". Such names are reported on stderr instead, so they stay visible.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { getDb, resetDb } from "../../db/client.ts";
import { runMigrations } from "../../db/migrate.ts";

const TEST_DB_PATH = testDataPath("test-db-schema-doc-drift.sqlite");
const SCHEMA_DOC = join(import.meta.dirname, "../../docs/architecture/db-schema.md");

/**
 * Tables the migration runner owns, not the data model: §14 counts "214 tables in
 * the applied schema (plus the runner's own `schema_migrations`)" and excludes it
 * from every family. Keeping the exclusion named and here means it is a stated
 * decision, not a silent `NOT LIKE` in a query.
 */
const RUNNER_OWNED_TABLES = new Set(["schema_migrations"]);

/**
 * Where a row would belong for a table nobody has placed yet — display only, so a
 * failure tells the next person which section to write in. The first two entries
 * are the document's own described sections; the rest mirror §14's family column
 * (the register's own vocabulary) for the areas that have no section yet. Ordered:
 * first match wins.
 */
const FAMILY_HINTS: Array<{ family: string; match: RegExp }> = [
  { family: "§2 Master Data Catalog", match: /^md_/ },
  {
    family: "§3 Fact and Observation Tables",
    match: /^(raw_payload|fact_|staging_|data_change_log|proxy_link|value_chain_link)/,
  },
  {
    family: "Gate, decision and deal-intake surfaces",
    match:
      /^(gate_|decision|investment_decision|deal_|s5_plan|condition_precedent|kill_criteria|review_claim|ic_review|portfolio_|confidence_grade)/,
  },
  {
    family: "DD evidence and brownfield evaluation",
    match: /^(brownfield_|dd_|contract_coc|risk_assessment_|partner_dd)/,
  },
  { family: "S2/S3 opportunity and synergy surfaces", match: /^(opportunity|synergy_)/ },
  {
    family: "S1 market-sizing inputs and proxy chain",
    match:
      /^(market_|market_sizing|entry_market|base_rate|benchmark_|stock_|calibration_|proxy_chain|industry_driver|target_scope|segment_axis)/,
  },
  { family: "Greenfield site and establishment state", match: /^(site$|site_|greenfield_|entity_establishment)/ },
  {
    family: "Financial model, financing and project state",
    match:
      /^(business_case|valuation_|investment_simulation|financing_|target_costing|fx_|closure_|venture_|project_|request_idempotency)/,
  },
  {
    family: "Scheduling and run bookkeeping",
    match: /^(schedule_|activity_run|agent_run|agent_position|process_run|pipeline_run|stage_sla|job_|execution_job)/,
  },
  {
    family: "Identity, sessions, sharing and notification delivery",
    match:
      /^(app_user|password_history|session|share_|user_|notify_|notification_|system_setting|dry_run|oauth_|api_token)/,
  },
  { family: "DART external evidence and caches", match: /^dart_/ },
  { family: "Reporting, review sampling and scoring", match: /^(report_|review_audit|route_decision)/ },
  { family: "Company profile and competitive evidence", match: /^(company_|antitrust|competitor)/ },
];

const UNCLASSIFIED = "unclassified — no §14 family matches this name";

function familyHint(table: string): string {
  return FAMILY_HINTS.find((h) => h.match.test(table))?.family ?? UNCLASSIFIED;
}

interface DocFacts {
  /** Tables that are the subject of a documentation row (first cell, backticked). */
  described: Set<string>;
  /** §14's register: family label → the table names it lists. */
  registered: Map<string, string[]>;
  /** §14's Count column, per family — asserted against the names actually listed. */
  familyCounts: Map<string, number>;
}

function cells(line: string): string[] {
  return line
    .split("|")
    .slice(1, -1)
    .map((c) => c.trim());
}

function backticked(cell: string): string[] {
  return [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
}

const isRow = (line: string) => line.trimStart().startsWith("|");
const isDivider = (line: string) => /^\|[\s:|-]+\|?\s*$/.test(line.trim());

/**
 * Parse a schema document into the facts the guard needs. Exported so the "what
 * counts as a describing row" rule is itself under test with fixtures.
 *
 * Only tables introduced by a `| Table | ... |` header are read as coverage.
 * §11's index table (`| Index | Table | Reason |`) is skipped by that rule — its
 * first cell is a column list like `idx_obs_latest(series_id, period_id DESC)`,
 * which would otherwise look like a table name and quietly shrink the allowlist.
 */
export function parseSchemaDoc(markdown: string): DocFacts {
  const lines = markdown.split("\n");
  const described = new Set<string>();
  const registered = new Map<string, string[]>();
  const familyCounts = new Map<string, number>();

  for (let i = 0; i < lines.length - 1; i++) {
    if (!isRow(lines[i]) || !isDivider(lines[i + 1])) continue;
    const header = cells(lines[i]);
    const rows: string[][] = [];
    for (let j = i + 2; j < lines.length && isRow(lines[j]); j++) rows.push(cells(lines[j]));

    if (header[0] === "Table") {
      for (const row of rows) for (const name of backticked(row[0])) described.add(name);
    } else if (header[0] === "Family") {
      for (const row of rows) {
        registered.set(row[0], backticked(row[2] ?? ""));
        familyCounts.set(row[0], Number(row[1]));
      }
    }
  }
  return { described, registered, familyCounts };
}

function migratedTables(): string[] {
  const db = getDb(TEST_DB_PATH);
  const rows = db
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as { name: string }[];
  return rows.map((r) => r.name);
}

interface Fixture {
  doc: DocFacts;
  tables: string[];
}

let fixture: Fixture;

beforeAll(() => {
  for (const suffix of ["", "-wal", "-shm"]) {
    const p = TEST_DB_PATH + suffix;
    if (existsSync(p)) rmSync(p);
  }
  process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
  resetDb();
  runMigrations(TEST_DB_PATH);
  fixture = { doc: parseSchemaDoc(readFileSync(SCHEMA_DOC, "utf-8")), tables: migratedTables() };
});

afterAll(() => {
  resetDb();
  for (const suffix of ["", "-wal", "-shm"]) {
    const p = TEST_DB_PATH + suffix;
    if (existsSync(p)) rmSync(p);
  }
});

describe("describing-row rule", () => {
  test("the first cell of a Table row describes; a mention in another cell does not", () => {
    const doc = parseSchemaDoc(
      [
        "| Table | Purpose | Key Fields |",
        "|---|---|---|",
        "| `permit` / `permit_edge` | two tables in one row | `id` |",
        "| `md_project` | owner of `run` and `dd_finding` | `id` |",
        "",
        "| Index | Table | Reason |",
        "|---|---|---|",
        "| `idx_something(col)` | `md_project` | why |",
      ].join("\n"),
    );
    expect([...doc.described].sort()).toEqual(["md_project", "permit", "permit_edge"]);
  });

  test("a register mention never counts as a description (the hazard this guard exists for)", () => {
    const doc = parseSchemaDoc(
      [
        "| Table | Purpose | Key Fields |",
        "|---|---|---|",
        "| `described_table` | real row | `id` |",
        "| Family | Count | Tables |",
        "|---|---|---|",
        "| Some family | 1 | `described_table` |",
        "| Another family | 1 | `undescribed_table` |",
      ].join("\n"),
    );
    expect(doc.described.has("undescribed_table")).toBe(false);
    expect([...doc.registered.keys()]).toEqual(["Some family", "Another family"]);
    expect([...doc.familyCounts.entries()]).toEqual([
      ["Some family", 1],
      ["Another family", 1],
    ]);
  });
});

describe("migrated schema vs docs/architecture/db-schema.md", () => {
  test("every migrated table is described by a document row or listed in the §14 register", () => {
    const registeredNames = new Set([...fixture.doc.registered.values()].flat());
    const missing = fixture.tables.filter(
      (t) => !RUNNER_OWNED_TABLES.has(t) && !fixture.doc.described.has(t) && !registeredNames.has(t),
    );

    const absent = [...fixture.doc.described].filter((d) => !fixture.tables.includes(d)).sort();
    if (absent.length > 0) {
      console.warn(
        `[db-schema-doc-drift] ${absent.length} documented table(s) have no table in the applied schema — ` +
          `the document is ahead of (or behind) the migrations: ${absent.join(", ")}`,
      );
    }

    const report = missing.map((t) => `  ${t}  →  ${familyHint(t)}`);
    expect(
      missing,
      [
        `${missing.length} migrated table(s) are neither described in docs/architecture/db-schema.md`,
        "nor listed in its §14 Coverage Register.",
        "",
        "Fix one of the two ways:",
        "  - describe the table (give it a row under a `| Table |` header), or",
        "  - add it to the right family in §14 so the gap is recorded instead of silent.",
        "",
        "Undescribed, unregistered:",
        ...report,
      ].join("\n"),
    ).toEqual([]);
  });

  test("the §14 register and the described tables are disjoint, and the register is internally sound", () => {
    const problems: string[] = [];
    const seen = new Map<string, string>();

    for (const [family, names] of fixture.doc.registered) {
      for (const name of names) {
        if (fixture.doc.described.has(name)) {
          problems.push(`${name} is described AND registered (family "${family}") — drop the register entry`);
        }
        if (!fixture.tables.includes(name)) {
          problems.push(`${name} is registered (family "${family}") but is not a table in the applied schema`);
        }
        const previous = seen.get(name);
        if (previous !== undefined) {
          problems.push(`${name} is listed twice (families "${previous}" and "${family}")`);
        }
        seen.set(name, family);
      }
    }

    // The Count column, asserted against the names actually listed: the audit that
    // produced §14 carried an off-by-one that cancelled against another one, and an
    // arithmetic slip inside the record is exactly what this guard is for.
    for (const [family, names] of fixture.doc.registered) {
      const claimed = fixture.doc.familyCounts.get(family);
      if (!Number.isInteger(claimed) || claimed !== names.length) {
        problems.push(`family "${family}" claims ${String(claimed)} table(s) but lists ${names.length}`);
      }
    }

    expect(problems, problems.join("\n")).toEqual([]);
  });
});
