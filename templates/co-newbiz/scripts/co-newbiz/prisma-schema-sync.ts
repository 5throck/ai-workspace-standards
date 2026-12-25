#!/usr/bin/env bun
// @version 1.0.0
/**
 * prisma-schema-sync.ts — keeps app/web-next/prisma/schema.prisma a generated,
 * read-only projection of db/migrations (ADR-0211, design
 * 2026-12-09-prisma-schema-drift D1/D2/D5).
 *
 *   bun run db:prisma-sync                       # --write: regenerate the file
 *   bun scripts/co-newbiz/prisma-schema-sync.ts --check
 *
 * Both modes build a throwaway database from db/migrations in a fresh
 * mkdtemp directory and introspect THAT database only. Shared safety rule
 * (D5): DATABASE_URL and CO_NEWBIZ_DB_PATH are set explicitly for the Prisma
 * child process and the run aborts if the database path is not under the OS
 * temp directory — prisma.config.ts falls back to the .env files when
 * DATABASE_URL is unset, which could otherwise introspect a real database.
 * The pull runs against a skeleton schema (generator + datasource only) so
 * the output depends on the migrations alone, never on the current file.
 *
 * Exit codes for --check: 0 = file matches the migrations, 1 = drift,
 * 2 = could not verify (Prisma engine missing or the pull failed). Exit 2 is
 * never a pass (review-model rule: silence is not approval).
 * --write also runs `prisma validate` and `prisma generate` against the temp
 * URL so a file that would break the Docker build (Dockerfile runs
 * `prisma generate`) fails here instead of at release time.
 */
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { resetDb } from "../../db/client.ts";
import { runMigrations } from "../../db/migrate.ts";
import { die } from "../lib/error-handling.ts";

const REPO_ROOT = join(import.meta.dirname, "../..");
export const WEB_DIR = join(REPO_ROOT, "app/web-next");
export const SCHEMA_PATH = join(WEB_DIR, "prisma/schema.prisma");
export const FIX_COMMAND = "bun run db:prisma-sync";

/** Generator/datasource block the pull runs against (and therefore emits). */
const SKELETON = `generator client {
  provider        = "prisma-client-js"
  previewFeatures = ["partialIndexes"]
}

datasource db {
  provider = "sqlite"
}
`;

export const GENERATED_HEADER = [
  "// GENERATED from db/migrations by `bun run db:prisma-sync` -- do not edit by hand.",
  "// Read-only, lossy projection of the migrated schema (ADR-0211): tables, columns,",
  "// primary keys, unique/partial/plain indexes and FK relations only. Views, triggers,",
  "// CHECK constraints, expression indexes and a second partial unique on an already",
  "// unique column are not represented; db/migrations/ is the source of truth.",
  '// Models marked @@ignore, and fields annotated "Nullable primary key", have no NOT NULL',
  "// primary key in the database (design 2026-12-09-prisma-schema-drift D7; the set is",
  "// pinned in tests/unit/prisma-schema-structure.test.ts and may only shrink).",
].join("\n");

export interface TempDb {
  dir: string;
  dbPath: string;
  cleanup: () => void;
}

/** Abort unless `path` resolves under the OS temp directory (D5 safety rule). */
export function assertUnderTmp(path: string): void {
  const root = realpathSync(tmpdir());
  const real = realpathSync(path);
  if (!real.startsWith(root + sep)) {
    throw new Error(`refusing to introspect ${real}: not under the OS temp directory ${root}`);
  }
}

/** Build a fresh database from db/migrations under a new mkdtemp directory. */
export function buildMigratedTempDb(): TempDb {
  const dir = mkdtempSync(join(tmpdir(), "prisma-schema-sync-"));
  assertUnderTmp(dir);
  const dbPath = join(dir, "schema.sqlite");
  resetDb();
  try {
    runMigrations(dbPath);
  } finally {
    resetDb();
  }
  assertUnderTmp(dbPath);
  return {
    dir,
    dbPath,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function prismaBin(): string | null {
  for (const name of ["prisma", "prisma.exe", "prisma.cmd"]) {
    const p = join(WEB_DIR, "node_modules/.bin", name);
    if (existsSync(p)) return p;
  }
  return null;
}

interface RunResult {
  ok: boolean;
  stdout: string;
  stderr: string;
}

function runPrisma(bin: string, args: string[], dbPath: string): RunResult {
  assertUnderTmp(dbPath);
  const proc = Bun.spawnSync([bin, ...args], {
    cwd: WEB_DIR,
    env: { ...process.env, DATABASE_URL: `file:${dbPath}`, CO_NEWBIZ_DB_PATH: dbPath },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { ok: proc.exitCode === 0, stdout: proc.stdout.toString(), stderr: proc.stderr.toString() };
}

/** Pull output for the temp database, or a "could not verify" reason. */
function pullSchema(db: TempDb): { text: string } | { unverifiable: string } {
  const bin = prismaBin();
  if (!bin) return { unverifiable: "Prisma CLI not installed (app/web-next/node_modules/.bin/prisma missing)" };
  const skeleton = join(db.dir, "skeleton.prisma");
  writeFileSync(skeleton, SKELETON);
  const r = runPrisma(bin, ["db", "pull", "--print", "--schema", skeleton], db.dbPath);
  if (!r.ok || !/^model \w+ \{/m.test(r.stdout)) {
    return { unverifiable: `prisma db pull failed: ${r.stderr.trim().split("\n").slice(-3).join(" | ")}` };
  }
  return { text: r.stdout };
}

/** Doc comment the generator places above a nullable single-column primary key. */
export const NULLABLE_ID_NOTE =
  "/// Nullable primary key in the database (NOT NULL missing, design 2026-12-09-prisma-schema-drift D7); shown as required because Prisma rejects an optional @id.";

/**
 * Deterministic generator rule (not a hand edit): `db pull` emits a nullable
 * single-column primary key as `Type? @id` when the table is an FK target,
 * which `prisma validate` rejects (P1012) and would break the Docker
 * `prisma generate` step. The field is rendered required and annotated with
 * NULLABLE_ID_NOTE so the projection stays valid and still says what the
 * database holds. Tier 1 pins these tables together with the @@ignore set.
 */
export function annotateNullableIds(schema: string): string {
  return schema.replace(
    /^( +)(\w+)( +)(\w+)\?( +)@id\b/gm,
    (_m, indent, name, gap, type, gap2) => `${indent}${NULLABLE_ID_NOTE}\n${indent}${name}${gap}${type} ${gap2}@id`,
  );
}

/** The file content --write produces for a given pull output. */
export function renderSchema(pulled: string): string {
  return `${GENERATED_HEADER}\n\n${annotateNullableIds(pulled.replace(/\r\n/g, "\n").trimEnd())}\n`;
}

/**
 * Normalization for --check (D5): CRLF->LF, trailing whitespace stripped,
 * leading header comment block excluded, `sqlite_autoindex_*` map arguments
 * dropped (their names vary with constraint order and table rebuilds), and
 * alignment whitespace collapsed.
 */
export function normalizeForCheck(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let i = 0;
  while (i < lines.length && (lines[i].trim().startsWith("//") || lines[i].trim() === "")) i++;
  return lines
    .slice(i)
    .map((l) =>
      l
        .replace(/\(map: "sqlite_autoindex_[^"]*"\)/g, "")
        .replace(/, map: "sqlite_autoindex_[^"]*"/g, "")
        .replace(/\s+$/, "")
        .replace(/(\S) {2,}/g, "$1 "),
    )
    .join("\n")
    .trimEnd();
}

function firstDifference(a: string, b: string): string {
  const al = a.split("\n");
  const bl = b.split("\n");
  for (let i = 0; i < Math.max(al.length, bl.length); i++) {
    if (al[i] !== bl[i])
      return `line ${i + 1} (normalized)\n  file:       ${al[i] ?? "<eof>"}\n  migrations: ${bl[i] ?? "<eof>"}`;
  }
  return "";
}

function main(): void {
  const args = process.argv.slice(2);
  const mode = args.includes("--check") ? "check" : args.includes("--write") || args.length === 0 ? "write" : null;
  if (!mode) die("usage: prisma-schema-sync.ts [--write | --check]");

  const db = buildMigratedTempDb();
  try {
    const pulled = pullSchema(db);
    if ("unverifiable" in pulled) {
      console.error(
        `COULD NOT VERIFY: ${pulled.unverifiable}. This is not a pass; Tier 1 (prisma-schema-structure.test.ts) still runs.`,
      );
      process.exitCode = 2;
      return;
    }
    const generated = renderSchema(pulled.text);

    if (mode === "check") {
      const current = existsSync(SCHEMA_PATH) ? readFileSync(SCHEMA_PATH, "utf-8") : "";
      const a = normalizeForCheck(current);
      const b = normalizeForCheck(generated);
      if (a === b) {
        console.log("OK: app/web-next/prisma/schema.prisma matches db/migrations.");
        return;
      }
      console.error(
        `DRIFT: app/web-next/prisma/schema.prisma does not match db/migrations.\n${firstDifference(a, b)}\nFix: ${FIX_COMMAND}`,
      );
      process.exitCode = 1;
      return;
    }

    // Validate a temp copy first so an invalid projection never replaces the file.
    const bin = prismaBin() as string;
    const candidate = join(db.dir, "candidate.prisma");
    writeFileSync(candidate, generated);
    const v = runPrisma(bin, ["validate", "--schema", candidate], db.dbPath);
    if (!v.ok) {
      console.error(`prisma validate failed on the regenerated schema; file left unchanged:\n${v.stderr.trim()}`);
      process.exitCode = 1;
      return;
    }
    const previous = existsSync(SCHEMA_PATH) ? readFileSync(SCHEMA_PATH, "utf-8") : null;
    writeFileSync(SCHEMA_PATH, generated);
    const g = runPrisma(bin, ["generate", "--schema", SCHEMA_PATH], db.dbPath);
    if (!g.ok) {
      if (previous !== null) writeFileSync(SCHEMA_PATH, previous);
      console.error(`prisma generate failed on the regenerated schema; file restored:\n${g.stderr.trim()}`);
      process.exitCode = 1;
      return;
    }
    const models = (generated.match(/^model \w+ \{/gm) ?? []).length;
    const ignored = (generated.match(/^\s+@@ignore$/gm) ?? []).length;
    const nullableIds = generated.split(NULLABLE_ID_NOTE).length - 1;
    console.log(
      `Wrote app/web-next/prisma/schema.prisma: ${models} models (${ignored} @@ignore, ${nullableIds} nullable @id annotated); prisma validate and generate passed.`,
    );
  } finally {
    db.cleanup();
  }
}

if (import.meta.main) main();
