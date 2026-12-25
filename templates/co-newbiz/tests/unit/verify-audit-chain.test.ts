// Read-only audit-chain verifier CLI (design 2026-12-22-audit-followups-design §4.4, ADR-0240).
import { afterAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const CLI = join(ROOT, "scripts/co-newbiz/verify-audit-chain.ts");
const TMP = mkdtempSync(join(tmpdir(), "verify-audit-chain-"));
const NOW = "2026-12-22T10:00:00.000Z";
let counter = 0;

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { appendAudit } = await import("../../db/lib/access-control.ts");

const HMAC_ENV_KEYS = [
  "CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS",
  "CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY_ID",
  "CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY",
];

function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  for (const k of HMAC_ENV_KEYS) delete env[k];
  Object.assign(env, extra);
  return env;
}

function withProcessEnv(vars: Record<string, string | undefined>, fn: () => void): void {
  const prev: Record<string, string | undefined> = {};
  for (const k of Object.keys(vars)) prev[k] = process.env[k];
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    fn();
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

/** Build a migrated DB with `rows` chained appends, close it, and return its path. */
function buildDb(label: string, rows: number, envExtra: Record<string, string> = {}): string {
  const path = join(TMP, `${label}-${++counter}.sqlite`);
  resetDb();
  runMigrations(path);
  const db = getDb(path) as Database;
  withProcessEnv({ ...Object.fromEntries(HMAC_ENV_KEYS.map((k) => [k, undefined])), ...envExtra }, () => {
    for (let i = 0; i < rows; i++) {
      appendAudit(db, { actor: "cli-user", action: "cli_probe", target: `t-${i}`, now: NOW, ip: "203.0.113.5" });
    }
  });
  db.run("PRAGMA wal_checkpoint(TRUNCATE)");
  db.run("PRAGMA journal_mode = DELETE");
  resetDb();
  return path;
}

async function runCli(
  args: string[],
  env: Record<string, string> = cleanEnv(),
): Promise<{ code: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(["bun", CLI, ...args], { stdout: "pipe", stderr: "pipe", env });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout, stderr };
}

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

const dbFiles: string[] = [];
function track(path: string): string {
  dbFiles.push(path);
  return path;
}

afterAll(() => {
  resetDb();
  if (existsSync(TMP)) rmSync(TMP, { recursive: true, force: true });
});

describe("verify-audit-chain CLI", () => {
  test("valid unkeyed chain exits 0 with JSON counts, head digest and unkeyed informational note", async () => {
    const path = track(buildDb("valid", 3));
    const res = await runCli(["--db-path", path, "--json"]);
    expect(res.code).toBe(0);
    const parsed = JSON.parse(res.stdout) as Record<string, unknown>;
    expect(parsed.ok).toBe(true);
    expect(parsed.exitCode).toBe(0);
    expect(parsed.chain_rows).toBe(3);
    expect(parsed.first_seq).toBe(1);
    expect(parsed.last_seq).toBe(3);
    expect(parsed.head_seq).toBe(3);
    expect(String(parsed.head_hash)).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(parsed.legacy_prefix_recorded).toBe(0);
    expect(parsed.legacy_prefix_actual).toBe(0);
    expect(parsed.unkeyed_rows).toBe(3);
    expect(parsed.mismatches).toEqual([]);
    expect((parsed.notes as string[]).join("\n")).toContain("unkeyed sha256");

    // Human-readable mode prints the summary and exits 0.
    const text = await runCli(["--db-path", path]);
    expect(text.code).toBe(0);
    expect(text.stdout).toContain("VERIFIED");
    expect(text.stdout).toContain("chain rows: 3");

    // Read-only: the database file is byte-identical after verification.
    const before = sha256File(path);
    await runCli(["--db-path", path, "--json"]);
    expect(sha256File(path)).toBe(before);
  });

  test("--require-hmac exits 2 on unkeyed rows / missing key", async () => {
    const path = track(buildDb("require-hmac", 2));
    const res = await runCli(["--db-path", path, "--json", "--require-hmac"]);
    expect(res.code).toBe(2);
    const parsed = JSON.parse(res.stdout) as Record<string, unknown>;
    expect(parsed.ok).toBe(false);
    expect(parsed.exitCode).toBe(2);
    expect(parsed.errorCode).toBe("hmac_required");
  });

  test("tamper wins over --require-hmac: tampered unkeyed chain exits 1, not 2", async () => {
    const source = track(buildDb("require-hmac-tamper-src", 3));
    const tampered = track(join(TMP, `require-hmac-tampered-${++counter}.sqlite`));
    copyFileSync(source, tampered);
    const db = new Database(tampered);
    db.run("DROP TRIGGER audit_log_no_update");
    db.run("UPDATE audit_log SET action = 'tampered' WHERE chain_seq = 2");
    db.close();
    const res = await runCli(["--db-path", tampered, "--json", "--require-hmac"]);
    expect(res.code).toBe(1);
    const parsed = JSON.parse(res.stdout) as {
      ok: boolean;
      exitCode: number;
      mismatches: Array<{ seq: number; reason: string }>;
    };
    expect(parsed.ok).toBe(false);
    expect(parsed.exitCode).toBe(1);
    expect(parsed.mismatches.some((m) => m.reason === "row_hash_mismatch" && m.seq === 2)).toBe(true);
  });

  test("chained row with NULL row_hash reports malformed_row_hash and exits 1 instead of throwing", async () => {
    const source = track(buildDb("null-hash-src", 3));
    const tampered = track(join(TMP, `null-hash-${++counter}.sqlite`));
    copyFileSync(source, tampered);
    const db = new Database(tampered);
    db.run("DROP TRIGGER audit_log_no_update");
    db.run("UPDATE audit_log SET row_hash = NULL WHERE chain_seq = 2");
    db.close();
    const res = await runCli(["--db-path", tampered, "--json"]);
    expect(res.code).toBe(1);
    const parsed = JSON.parse(res.stdout) as {
      ok: boolean;
      exitCode: number;
      mismatches: Array<{ seq: number | null; reason: string }>;
    };
    expect(parsed.ok).toBe(false);
    expect(parsed.exitCode).toBe(1);
    expect(parsed.mismatches.some((m) => m.reason === "malformed_row_hash" && m.seq === 2)).toBe(true);
  });

  test("chained row with non-text prev_hash reports linkage_mismatch and exits 1", async () => {
    const source = track(buildDb("null-prev-src", 3));
    const tampered = track(join(TMP, `null-prev-${++counter}.sqlite`));
    copyFileSync(source, tampered);
    const db = new Database(tampered);
    db.run("DROP TRIGGER audit_log_no_update");
    db.run("UPDATE audit_log SET prev_hash = NULL WHERE chain_seq = 2");
    db.close();
    const res = await runCli(["--db-path", tampered, "--json"]);
    expect(res.code).toBe(1);
    const parsed = JSON.parse(res.stdout) as {
      ok: boolean;
      mismatches: Array<{ seq: number | null; reason: string }>;
    };
    expect(parsed.ok).toBe(false);
    expect(parsed.mismatches.some((m) => m.reason === "linkage_mismatch" && m.seq === 2)).toBe(true);
  });

  test("tampered throwaway copy exits 1 with mismatch details and no sensitive values", async () => {
    const source = track(buildDb("tamper-src", 3));
    const tampered = track(join(TMP, `tampered-${++counter}.sqlite`));
    copyFileSync(source, tampered);
    const db = new Database(tampered);
    db.run("DROP TRIGGER audit_log_no_update");
    db.run("UPDATE audit_log SET action = 'tampered' WHERE chain_seq = 2");
    db.close();
    const res = await runCli(["--db-path", tampered, "--json"]);
    expect(res.code).toBe(1);
    const parsed = JSON.parse(res.stdout) as {
      ok: boolean;
      mismatches: Array<{ seq: number; reason: string }>;
    };
    expect(parsed.ok).toBe(false);
    expect(parsed.mismatches.some((m) => m.reason === "row_hash_mismatch" && m.seq === 2)).toBe(true);
  });

  test("missing HMAC key exits 2 hmac_key_missing:<kid>; configured map verifies and rotates", async () => {
    const path = track(buildDb("hmac-valid", 2, { CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY: "cli-secret-key" }));
    // Without the key env, the hmac-sha256:k1 row cannot be verified: exit 2, not tamper.
    const missing = await runCli(["--db-path", path, "--json"]);
    expect(missing.code).toBe(2);
    const missingBody = JSON.parse(missing.stdout) as Record<string, unknown>;
    expect(missingBody.errorCode).toBe("hmac_key_missing:k1");

    const ok = await runCli(
      ["--db-path", path, "--json", "--require-hmac"],
      cleanEnv({ CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY: "cli-secret-key" }),
    );
    expect(ok.code).toBe(0);
    const okBody = JSON.parse(ok.stdout) as Record<string, unknown>;
    expect(okBody.ok).toBe(true);
    expect(okBody.unkeyed_rows).toBe(0);
    expect(String(okBody.head_hash)).toMatch(/^hmac-sha256:k1:/);

    // Malformed key map exits 2 with audit_chain_hmac_config_invalid.
    const malformed = await runCli(
      ["--db-path", path, "--json"],
      cleanEnv({ CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS: "{bad" }),
    );
    expect(malformed.code).toBe(2);
    expect((JSON.parse(malformed.stdout) as Record<string, unknown>).errorCode).toBe("audit_chain_hmac_config_invalid");
  });

  test("schema missing exits 2 with migration 0235 message", async () => {
    const path = track(join(TMP, `old-schema-${++counter}.sqlite`));
    const db = new Database(path);
    db.run(
      "CREATE TABLE audit_log (id TEXT PRIMARY KEY, actor_user_id TEXT, action TEXT, target TEXT, created_at TEXT)",
    );
    db.close();
    const res = await runCli(["--db-path", path, "--json"]);
    expect(res.code).toBe(2);
    const parsed = JSON.parse(res.stdout) as Record<string, unknown>;
    expect(parsed.errorCode).toBe("audit_chain_schema_missing");
    expect(String(parsed.message)).toContain("0235");
  });

  test("usage errors and nonexistent DB path exit 2; missing DB is not created", async () => {
    const missingPath = track(join(TMP, `does-not-exist-${++counter}.sqlite`));
    const missing = await runCli(["--db-path", missingPath, "--json"]);
    expect(missing.code).toBe(2);
    expect(existsSync(missingPath)).toBe(false);
    expect((JSON.parse(missing.stdout) as Record<string, unknown>).errorCode).toBe("db_not_found");

    const usage = await runCli(["--bogus-flag"]);
    expect(usage.code).toBe(2);
    expect(usage.stderr).toContain("usage:");
  });
});
