/**
 * Registry migration v6 — environment variables schema only (design
 * docs/designs/2026-12-19-co-workspace-environment-variables-design.md §2, §8, §10 stage 2).
 *
 * v6 only adds tables and stays dormant behind CO_WORKSPACE_VARIABLES=off (which is not wired
 * in this release). These tests pin the stage-2 acceptance criteria: a fresh or upgraded
 * registry reaches head 6; the release-N binary opens and ignores a v6 registry; an older
 * (v5) binary refuses a v6 registry through the downgrade guard without mutating it.
 */

import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MIGRATION_HEAD,
  REGISTRY_MIGRATION_HEAD,
  REGISTRY_MIGRATION_STEPS,
  MigrationDowngradeError,
  runMigrations,
} from "../../services/co-workspace/src/migrations";
import { TenantRegistry } from "../../services/co-workspace/src/registry-db";
import { validateBootRequirements } from "../../services/co-workspace/src/boot-check";

function tempRoot(label: string): string {
  return mkdtempSync(join(tmpdir(), `gw-registry-v6-${label}-`));
}

function cleanup(root: string): void {
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

function userVersion(db: Database): number {
  return (db.query("PRAGMA user_version").get() as { user_version: number }).user_version;
}

function columns(db: Database, table: string): string[] {
  return (db.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name);
}

function tableExists(db: Database, table: string): boolean {
  return db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !== null;
}

/** Base tenants table as TenantRegistry's constructor creates it before runMigrations. */
function createBaseTenants(db: Database): void {
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(`CREATE TABLE IF NOT EXISTS tenants (
    tenant_id TEXT PRIMARY KEY,
    variant TEXT NOT NULL,
    status TEXT NOT NULL,
    name TEXT,
    owner_principal TEXT,
    key TEXT,
    created_at TEXT NOT NULL,
    data TEXT NOT NULL
  );`);
  db.exec("CREATE INDEX IF NOT EXISTS idx_tenants_owner ON tenants(owner_principal);");
}

function seedTenantRow(db: Database, tenantId: string, key: string | null, owner: string, createdAt: string): void {
  const rec = {
    tenantId,
    key: key ?? undefined,
    variant: "co-consult",
    status: "ready",
    createdAt,
    projectDir: `/data/storage/${owner}/p`,
    hermesHome: `/data/storage/${owner}/p/hermes-home`,
    ownerPrincipal: owner,
    sessions: 0,
    inputTokens: 0,
    outputTokens: 0,
  };
  db.query(
    "INSERT INTO tenants (tenant_id, variant, status, name, owner_principal, key, created_at, data) VALUES (?, ?, ?, NULL, ?, ?, ?, ?)",
  ).run(tenantId, rec.variant, rec.status, owner, key, createdAt, JSON.stringify(rec));
}

const V6_TABLES = ["variables", "variable_history", "variable_keys", "variable_meta", "variable_scrub_pending"];

function insertVariable(db: Database, overrides: Record<string, unknown> = {}): void {
  const row = {
    id: crypto.randomUUID(),
    scope: "team",
    scope_id: "gw-tenant",
    name: "FOO",
    kind: "plain",
    ciphertext: new Uint8Array([1, 2, 3]),
    nonce: new Uint8Array(12),
    wrapped_dek: new Uint8Array(32),
    wrap_nonce: new Uint8Array(12),
    kek_version: 1,
    value_bytes: 3,
    inject_for: JSON.stringify(["session", "bearer", "attach"]),
    description: null as string | null,
    version: 1,
    created_at: "2026-12-19T00:00:00.000Z",
    updated_at: "2026-12-19T00:00:00.000Z",
    updated_by: null as string | null,
    last_injected_at: null as string | null,
    ...overrides,
  };
  db.query(
    `INSERT INTO variables (id, scope, scope_id, name, kind, ciphertext, nonce, wrapped_dek, wrap_nonce,
       kek_version, value_bytes, inject_for, description, version, created_at, updated_at, updated_by, last_injected_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.id,
    row.scope,
    row.scope_id,
    row.name,
    row.kind,
    row.ciphertext,
    row.nonce,
    row.wrapped_dek,
    row.wrap_nonce,
    row.kek_version,
    row.value_bytes,
    row.inject_for,
    row.description,
    row.version,
    row.created_at,
    row.updated_at,
    row.updated_by,
    row.last_injected_at,
  );
}

describe("registry migration v6 — schema only, dormant behind off", () => {
  test("fresh TenantRegistry reaches head 6; tables present; registry operations still work", () => {
    const root = tempRoot("fresh");
    try {
      expect(MIGRATION_HEAD).toBe(6); // users.db head: v6 per-principal entitlement versions (UI design) on top of main's v4
      expect(REGISTRY_MIGRATION_HEAD).toBe(6);
      const registry = new TenantRegistry(root);
      const created = registry.create({ variant: "co-consult", key: "co-consult::alice", name: "Alice", ownerPrincipal: "alice" });
      expect(created.tenantId).toMatch(/^gw-/);
      const upserted = registry.create({ variant: "co-consult", name: "Bob", ownerPrincipal: "bob" });
      registry.upsert({ ...upserted, status: "ready" });
      expect(registry.get(upserted.tenantId)?.status).toBe("ready");
      expect(registry.findByKey("co-consult::alice")?.tenantId).toBe(created.tenantId);
      expect(registry.list().map((t) => t.tenantId).sort()).toEqual([created.tenantId, upserted.tenantId].sort());
      registry.close();

      const db = new Database(join(root, "tenants", "registry.db"));
      try {
        expect(userVersion(db)).toBe(6);
        for (const table of V6_TABLES) expect(tableExists(db, table)).toBe(true);
        expect(columns(db, "variables")).toEqual([
          "id",
          "scope",
          "scope_id",
          "name",
          "kind",
          "ciphertext",
          "nonce",
          "wrapped_dek",
          "wrap_nonce",
          "kek_version",
          "value_bytes",
          "inject_for",
          "description",
          "version",
          "created_at",
          "updated_at",
          "updated_by",
          "last_injected_at",
        ]);
        expect(columns(db, "variable_history")).toEqual([
          "variable_id",
          "version",
          "ciphertext",
          "nonce",
          "wrapped_dek",
          "wrap_nonce",
          "kek_version",
          "value_bytes",
          "created_at",
          "created_by",
        ]);
        expect(columns(db, "variable_keys")).toEqual(["kek_version", "kcv"]);
        expect(columns(db, "variable_meta")).toEqual(["id", "install_id", "process_exposed_versions"]);
        expect(columns(db, "variable_scrub_pending")).toEqual(["tenant_id", "turn_id", "runtime", "entries", "created_at", "sealed_at"]);
        const varIndexes = (db.query("PRAGMA index_list(variables)").all() as Array<{ name: string }>).map((i) => i.name);
        expect(varIndexes).toContain("idx_variables_scope");
        const scrubIndexes = (db.query("PRAGMA index_list(variable_scrub_pending)").all() as Array<{ name: string }>).map((i) => i.name);
        expect(scrubIndexes).toContain("idx_variable_scrub_pending_tenant");
      } finally {
        db.close();
      }

      // Re-open is an idempotent no-op: v6 is not re-applied, tenants preserved.
      const reopened = new TenantRegistry(root);
      expect(reopened.get(created.tenantId)?.name).toBe("Alice");
      reopened.close();
    } finally {
      cleanup(root);
    }
  });

  test("genuine v5 registry upgrades to v6: tenants preserved, v6 tables added", () => {
    const root = tempRoot("upgrade");
    try {
      mkdirSync(join(root, "tenants"), { recursive: true });
      const path = join(root, "tenants", "registry.db");
      const seed = new Database(path);
      try {
        createBaseTenants(seed);
        seedTenantRow(seed, "gw-aaaaaaaaaaaa", "co-consult::alice", "alice", "2026-12-01T00:00:00.000Z");
        seedTenantRow(seed, "gw-bbbbbbbbbbbb", null, "bob", "2026-12-02T00:00:00.000Z");
        const applied = runMigrations(seed, REGISTRY_MIGRATION_STEPS.filter((s) => s.version <= 5));
        expect(applied).toBe(1); // v5 only
        expect(userVersion(seed)).toBe(5);
        expect(tableExists(seed, "variables")).toBe(false);
      } finally {
        seed.close();
      }

      const registry = new TenantRegistry(root);
      expect(registry.list().map((t) => t.tenantId).sort()).toEqual(["gw-aaaaaaaaaaaa", "gw-bbbbbbbbbbbb"]);
      expect(registry.findByKey("co-consult::alice")?.ownerPrincipal).toBe("alice");
      registry.close();

      const db = new Database(path, { readonly: true });
      try {
        expect(userVersion(db)).toBe(6);
        for (const table of V6_TABLES) expect(tableExists(db, table)).toBe(true);
        expect((db.query("SELECT COUNT(*) AS n FROM tenants").get() as { n: number }).n).toBe(2);
      } finally {
        db.close();
      }
    } finally {
      cleanup(root);
    }
  });

  test("v6 is transactional: a mid-step failure rolls back to v5 with no half-applied tables", () => {
    const root = tempRoot("atomic");
    try {
      mkdirSync(join(root, "tenants"), { recursive: true });
      const path = join(root, "tenants", "registry.db");
      const db = new Database(path);
      try {
        createBaseTenants(db);
        seedTenantRow(db, "gw-aaaaaaaaaaaa", "co-consult::alice", "alice", "2026-12-01T00:00:00.000Z");
        runMigrations(db, REGISTRY_MIGRATION_STEPS.filter((s) => s.version <= 5));
        // Sabotage: a table occupying the first index name makes CREATE INDEX throw mid-step.
        db.exec("CREATE TABLE idx_variables_scope (x)");
        expect(() => runMigrations(db, REGISTRY_MIGRATION_STEPS)).toThrow();
        expect(userVersion(db)).toBe(5);
        for (const table of V6_TABLES) expect(tableExists(db, table)).toBe(false);
        expect((db.query("SELECT COUNT(*) AS n FROM tenants").get() as { n: number }).n).toBe(1);
      } finally {
        db.close();
      }
    } finally {
      cleanup(root);
    }
  });

  test("acceptance: release-N binary opens and ignores a v6 registry; user_version stays 6; flag not wired", () => {
    const root = tempRoot("accept-open");
    try {
      const registry = new TenantRegistry(root);
      const team = registry.create({ variant: "co-consult", key: "co-consult::carol", name: "Carol", ownerPrincipal: "carol" });
      registry.upsert({ ...team, status: "ready" });
      registry.close();

      // Re-open with the same release: works normally and does not touch v6 schema or version.
      const again = new TenantRegistry(root);
      expect(again.findByKey("co-consult::carol")?.status).toBe("ready");
      expect(again.list()).toHaveLength(1);
      again.close();

      const db = new Database(join(root, "tenants", "registry.db"), { readonly: true });
      try {
        expect(userVersion(db)).toBe(6);
        for (const table of V6_TABLES) expect((db.query(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n).toBe(0);
      } finally {
        db.close();
      }

      // Stage 2 is schema only: the flag is fixed at off and not functionally wired. Config,
      // registry and server never mention CO_WORKSPACE_VARIABLES; only boot-check validates
      // the fixed-off value (stage 1), refusing any other value.
      const srcDir = join(import.meta.dir, "../../services/co-workspace/src");
      for (const file of ["config.ts", "registry-db.ts", "server.ts"]) {
        const text = readFileSync(join(srcDir, file), "utf8");
        expect(text).not.toContain("CO_WORKSPACE_VARIABLES");
      }
      const base = {
        variants: ["co-consult"],
        workspaceDir: "/w",
        env: {} as Record<string, string | undefined>,
        exists: () => true,
      };
      const refused = validateBootRequirements({ ...base, env: { CO_WORKSPACE_VARIABLES: "store" } });
      expect(refused.ok).toBe(false);
      if (!refused.ok) {
        expect(refused.reasons.some((r) => r.includes("CO_WORKSPACE_VARIABLES"))).toBe(true);
      }
      expect(validateBootRequirements({ ...base, env: { CO_WORKSPACE_VARIABLES: "off" } }).ok).toBe(true);
    } finally {
      cleanup(root);
    }
  });

  test("acceptance: previous (v5) binary refuses a v6 registry and never mutates it", () => {
    const root = tempRoot("accept-refuse");
    try {
      const registry = new TenantRegistry(root);
      registry.create({ variant: "co-consult", key: "co-consult::dave", name: "Dave", ownerPrincipal: "dave" });
      registry.close();
      const path = join(root, "tenants", "registry.db");

      const v5Steps = REGISTRY_MIGRATION_STEPS.filter((s) => s.version <= 5);
      const oldBinary = new Database(path);
      try {
        expect(() => runMigrations(oldBinary, v5Steps)).toThrow(MigrationDowngradeError);
      } finally {
        oldBinary.close();
      }

      const check = new Database(path, { readonly: true });
      try {
        expect(userVersion(check)).toBe(6);
        for (const table of V6_TABLES) expect(tableExists(check, table)).toBe(true);
        expect((check.query("SELECT COUNT(*) AS n FROM tenants").get() as { n: number }).n).toBe(1);
      } finally {
        check.close();
      }
    } finally {
      cleanup(root);
    }
  });

  test("constraints: UNIQUE(scope, scope_id, name), CHECK kind/scope, meta id, history shape and cascade", () => {
    const root = tempRoot("constraints");
    try {
      mkdirSync(join(root, "tenants"), { recursive: true });
      const db = new Database(join(root, "tenants", "registry.db"));
      try {
        db.exec("PRAGMA foreign_keys = ON;");
        createBaseTenants(db);
        runMigrations(db, REGISTRY_MIGRATION_STEPS);

        insertVariable(db, { id: "var-1", scope: "team", scope_id: "t1", name: "FOO" });
        // Same name in a different scope instance is allowed; same triple is rejected.
        insertVariable(db, { id: "var-2", scope: "team", scope_id: "t2", name: "FOO" });
        insertVariable(db, { id: "var-3", scope: "platform", scope_id: "", name: "FOO" });
        expect(() => insertVariable(db, { id: "var-dup", scope: "team", scope_id: "t1", name: "FOO" })).toThrow(/UNIQUE/);
        // CHECK constraints reject unknown kind and scope values.
        expect(() => insertVariable(db, { id: "var-badkind", scope: "team", scope_id: "t1", name: "B", kind: "bogus" })).toThrow(/CHECK/);
        expect(() => insertVariable(db, { id: "var-badscope", scope: "org", scope_id: "t1", name: "C" })).toThrow(/CHECK/);

        // variable_history shape: previous encrypted values of plain rows.
        db.query(
          `INSERT INTO variable_history (variable_id, version, ciphertext, nonce, wrapped_dek, wrap_nonce, kek_version, value_bytes, created_at, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run("var-1", 1, new Uint8Array([9]), new Uint8Array(12), new Uint8Array(32), new Uint8Array(12), 1, 1, "2026-12-19T00:00:00.000Z", "alice");
        expect((db.query("SELECT COUNT(*) AS n FROM variable_history WHERE variable_id = 'var-1'").get() as { n: number }).n).toBe(1);
        // Duplicate (variable_id, version) rejected; missing FK target rejected under foreign_keys=ON.
        expect(() =>
          db
            .query(
              `INSERT INTO variable_history (variable_id, version, ciphertext, nonce, wrapped_dek, wrap_nonce, kek_version, value_bytes, created_at)
               VALUES ('var-1', 1, ?, ?, ?, ?, 1, 1, '2026-12-19T00:00:00.000Z')`,
            )
            .run(new Uint8Array([9]), new Uint8Array(12), new Uint8Array(32), new Uint8Array(12)),
        ).toThrow(/PRIMARY KEY|UNIQUE/);
        expect(() =>
          db
            .query(
              `INSERT INTO variable_history (variable_id, version, ciphertext, nonce, wrapped_dek, wrap_nonce, kek_version, value_bytes, created_at)
               VALUES ('missing', 1, ?, ?, ?, ?, 1, 1, '2026-12-19T00:00:00.000Z')`,
            )
            .run(new Uint8Array([9]), new Uint8Array(12), new Uint8Array(32), new Uint8Array(12)),
        ).toThrow(/FOREIGN KEY/);
        // ON DELETE CASCADE purges a row's history.
        db.query("DELETE FROM variables WHERE id = 'var-1'").run();
        expect((db.query("SELECT COUNT(*) AS n FROM variable_history WHERE variable_id = 'var-1'").get() as { n: number }).n).toBe(0);

        // variable_keys shape.
        db.query("INSERT INTO variable_keys (kek_version, kcv) VALUES (1, ?)").run(new Uint8Array(32));
        expect(() => db.query("INSERT INTO variable_keys (kek_version, kcv) VALUES (1, ?)").run(new Uint8Array(32))).toThrow(/PRIMARY KEY|UNIQUE/);

        // variable_meta is a single row (id = 1) with default process_exposed_versions '[]'.
        db.query("INSERT INTO variable_meta (id) VALUES (1)").run();
        const meta = db.query("SELECT install_id, process_exposed_versions FROM variable_meta WHERE id = 1").get() as {
          install_id: string | null;
          process_exposed_versions: string;
        };
        expect(meta.install_id).toBeNull();
        expect(meta.process_exposed_versions).toBe("[]");
        expect(() => db.query("INSERT INTO variable_meta (id) VALUES (2)").run()).toThrow(/CHECK/);

        // variable_scrub_pending composite primary key.
        db.query("INSERT INTO variable_scrub_pending (tenant_id, turn_id, runtime, entries, created_at) VALUES ('t1', 'turn-1', 'hermes', '[]', '2026-12-19T00:00:00.000Z')").run();
        expect(() =>
          db.query("INSERT INTO variable_scrub_pending (tenant_id, turn_id, runtime, entries, created_at) VALUES ('t1', 'turn-1', 'claude', '[]', '2026-12-19T00:00:00.000Z')").run(),
        ).toThrow(/PRIMARY KEY|UNIQUE/);
      } finally {
        db.close();
      }
    } finally {
      cleanup(root);
    }
  });
});
