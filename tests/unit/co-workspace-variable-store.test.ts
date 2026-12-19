/** Variable store + boot initialization tests (design 2026-12-19 §2, §4, §5, §7; stage 3). */
import { afterAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AuditLog } from "../../services/co-workspace/src/hardening";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createState } from "../../services/co-workspace/src/state";
import { deleteTenantData } from "../../services/co-workspace/src/lifecycle";
import { HttpError } from "../../services/co-workspace/src/http";
import { validateBootRequirements } from "../../services/co-workspace/src/boot-check";
import {
  VariableStore,
  VariableSealedError,
} from "../../services/co-workspace/src/variable-store";
import { parseKeyring } from "../../services/co-workspace/src/variable-ring";
import {
  computeKcv,
  decryptHistoryValue,
  deriveSubkeys,
  encryptHistoryValue,
  historyAssociatedData,
} from "../../services/co-workspace/src/variable-crypto";

const KEY1 = Buffer.alloc(32, 0x51);
const KEY2 = Buffer.alloc(32, 0x52);
const KEY3 = Buffer.alloc(32, 0x53);
const INSTALL = Buffer.alloc(16, 0x61);
const INSTALL2 = Buffer.alloc(16, 0x62);

function ringText(opts: { install?: Buffer; keys?: Array<[number, Buffer]>; active?: number } = {}): string {
  const install = opts.install ?? INSTALL;
  const keys = opts.keys ?? [[1, KEY1]];
  const active = opts.active ?? keys[0]![0];
  const lines = [`install=${install.toString("base64")}`, `active=${active}`];
  for (const [v, k] of keys) lines.push(`${v}:${k.toString("base64")}`);
  return lines.join("\n") + "\n";
}

const dirs: string[] = [];
function tempDir(label = "varstore"): string {
  const dir = mkdtempSync(join(tmpdir(), `co-workspace-${label}-`));
  dirs.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of dirs) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      /* best effort */
    }
  }
});

function openStore(
  dir: string,
  opts: {
    audit?: AuditLog;
    ring?: string | null;
    isolation?: "process" | "docker";
    variablesMode?: "off" | "store" | "inject";
    processAck?: boolean;
  } = {},
): VariableStore {
  const audit = opts.audit ?? new AuditLog(dir);
  const ring = opts.ring === undefined ? ringText() : opts.ring;
  return new VariableStore({
    dataDir: dir,
    audit,
    ring: ring ? parseKeyring(ring) : null,
    ringError: ring === null ? null : null,
    variablesMode: opts.variablesMode ?? "store",
    isolation: opts.isolation ?? "docker",
    processAck: opts.processAck ?? false,
  });
}

function closeGatewayState(state: ReturnType<typeof createState>): void {
  for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) {
    try {
      store.close();
    } catch {
      /* best effort */
    }
  }
}

function auditActions(dir: string): Array<{ action: string; detail: string | null; target: string | null; actor: string }> {
  const log = new AuditLog(dir);
  try {
    return log.list(500) as Array<{ action: string; detail: string | null; target: string | null; actor: string }>;
  } finally {
    log.close();
  }
}

function expectHttpError(fn: () => unknown, status: number, code?: string): HttpError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(HttpError);
    const he = err as HttpError;
    expect(he.status).toBe(status);
    if (code !== undefined) expect(he.code).toBe(code);
    return he;
  }
  throw new Error("expected an HttpError but none was thrown");
}

describe("variable store writes and validation", () => {
  test("plain/secret create, default inject_for, classification rule/override, short warning, versions", () => {
    const dir = tempDir("crud");
    const store = openStore(dir);
    const plain = store.writeVariable({
      scope: "team",
      scopeId: "gw-team",
      name: "GREETING",
      value: "hello",
      expectedVersion: 0,
      actor: "alice",
    });
    expect(plain.kind).toBe("plain");
    expect(plain.version).toBe(1);
    expect(plain.injectFor).toEqual(["session", "bearer", "attach"]);
    expect(plain.classification).toEqual({ kind: "plain" });
    expect(plain.action).toBe("variable.create");
    expect(plain.description).toBeNull();

    const secret = store.writeVariable({
      scope: "team",
      scopeId: "gw-team",
      name: "MY_API_KEY",
      value: "short",
      expectedVersion: 0,
      actor: "alice",
    });
    expect(secret.kind).toBe("secret");
    expect(secret.classification.rule).toBe("name contains KEY");
    expect(secret.injectFor).toEqual(["session", "bearer"]);
    expect(secret.shortSecretWarning).toContain("8");
    expect(secret.warnings.length).toBe(1);
    expect(secret.sizeBucket).toBe("< 256 B");

    const overridden = store.writeVariable({
      scope: "team",
      scopeId: "gw-team",
      name: "TOKEN_FIELD",
      value: "not a secret",
      kind: "plain",
      expectedVersion: 0,
      actor: "alice",
    });
    expect(overridden.kind).toBe("plain");
    expect(overridden.classification).toEqual({ kind: "secret", rule: "name contains TOKEN" });
    expect(overridden.classificationOverridden).toBe(true);

    const classifiedSecret = store.writeVariable({
      scope: "team",
      scopeId: "gw-team",
      name: "PEM_BLOB",
      value: "-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----",
      expectedVersion: 0,
      actor: "alice",
    });
    expect(classifiedSecret.kind).toBe("secret");
    expect(classifiedSecret.classification.rule).toBe("value is a PEM block");

    // Replace increments version and keeps id.
    const replaced = store.writeVariable({
      scope: "team",
      scopeId: "gw-team",
      name: "GREETING",
      value: "hello2",
      expectedVersion: 1,
      actor: "bob",
    });
    expect(replaced.action).toBe("variable.replace");
    expect(replaced.version).toBe(2);
    expect(replaced.id).toBe(plain.id);

    // Stale version returns 409 and leaves content unchanged.
    expectHttpError(
      () =>
        store.writeVariable({
          scope: "team",
          scopeId: "gw-team",
          name: "GREETING",
          value: "stale",
          expectedVersion: 1,
          actor: "bob",
        }),
      409,
      "version_mismatch",
    );
    const read = store.decryptRowForRead(store.getRowByName("team", "gw-team", "GREETING")!);
    expect(read).toBe("hello2");

    const audit = auditActions(dir);
    expect(audit.some((a) => a.action === "variable.create" && a.detail === "name=GREETING version=1")).toBe(true);
    expect(audit.some((a) => a.action === "variable.replace" && a.detail === "name=GREETING version=2")).toBe(true);
    expect(audit.some((a) => a.actor === "alice" && a.action === "variable.create")).toBe(true);

    // Strict description semantics: omitted keeps the existing description; explicit null clears it.
    const described = store.writeVariable({
      scope: "team",
      scopeId: "gw-team",
      name: "DESCRIBED",
      value: "v1",
      description: "keep me",
      expectedVersion: 0,
      actor: "alice",
    });
    expect(described.description).toBe("keep me");
    const kept = store.writeVariable({
      scope: "team",
      scopeId: "gw-team",
      name: "DESCRIBED",
      value: "v2",
      expectedVersion: 1,
      actor: "alice",
    });
    expect(kept.description).toBe("keep me");
    expect(store.getRowByName("team", "gw-team", "DESCRIBED")!.description).toBe("keep me");
    const cleared = store.writeVariable({
      scope: "team",
      scopeId: "gw-team",
      name: "DESCRIBED",
      value: "v3",
      description: null,
      expectedVersion: 2,
      actor: "alice",
    });
    expect(cleared.description).toBeNull();
    expect(store.getRowByName("team", "gw-team", "DESCRIBED")!.description).toBeNull();
    const reset = store.writeVariable({
      scope: "team",
      scopeId: "gw-team",
      name: "DESCRIBED",
      value: "v4",
      description: "new desc",
      expectedVersion: 3,
      actor: "alice",
    });
    expect(reset.description).toBe("new desc");

    store.close();
  });

  test("invalid and reserved names are never echoed in refusal audits", () => {
    const dir = tempDir("safe-name-audit");
    const store = openStore(dir);
    const sentinel = `S3CRET-"name"-${crypto.randomUUID()}`;
    const invalidName = `API_KEY=${sentinel}`;
    expectHttpError(
      () => store.writeVariable({ scope: "team", scopeId: "t", name: invalidName, value: "v", expectedVersion: 0 }),
      400,
      "format",
    );
    const auditText = JSON.stringify(auditActions(dir));
    for (const form of [sentinel, JSON.stringify(sentinel).slice(1, -1)]) {
      expect(auditText).not.toContain(form);
    }
    expect(
      auditActions(dir).some((a) => a.action === "variable.write.refused" && a.detail === "name=- reason=format"),
    ).toBe(true);

    expectHttpError(
      () => store.writeVariable({ scope: "team", scopeId: "t", name: "PATH", value: "v", expectedVersion: 0 }),
      400,
      "reserved",
    );
    expect(
      auditActions(dir).some((a) => a.action === "variable.write.refused" && a.detail === "name=- reason=reserved"),
    ).toBe(true);
    store.close();
  });

  test("validation refusals: format, reserved, size, NUL, description, count, injectFor; audited with reasons", () => {
    const dir = tempDir("validate");
    const store = openStore(dir);
    const refused = (fn: () => unknown, code: string) => {
      const err = expectHttpError(fn, 400, code);
      const last = auditActions(dir).find((a) => a.action === "variable.write.refused");
      expect(last?.detail).toContain(`reason=${code}`);
      return err;
    };
    refused(
      () => store.writeVariable({ scope: "team", scopeId: "t", name: "lower", value: "v", expectedVersion: 0 }),
      "format",
    );
    refused(
      () => store.writeVariable({ scope: "team", scopeId: "t", name: "PATH", value: "v", expectedVersion: 0 }),
      "reserved",
    );
    refused(
      () => store.writeVariable({ scope: "team", scopeId: "t", name: "LD_PRELOAD", value: "v", expectedVersion: 0 }),
      "reserved",
    );
    refused(
      () => store.writeVariable({ scope: "team", scopeId: "t", name: "BIG", value: "x".repeat(4097), expectedVersion: 0 }),
      "size",
    );
    refused(
      () => store.writeVariable({ scope: "team", scopeId: "t", name: "NUL", value: "a\0b", expectedVersion: 0 }),
      "format",
    );
    refused(
      () =>
        store.writeVariable({
          scope: "team",
          scopeId: "t",
          name: "DESC",
          value: "v",
          description: "d".repeat(201),
          expectedVersion: 0,
        }),
      "size",
    );
    refused(
      () =>
        store.writeVariable({
          scope: "team",
          scopeId: "t",
          name: "INJ",
          value: "v",
          injectFor: ["none"],
          expectedVersion: 0,
        }),
      "format",
    );
    // Max description/value accepted at boundary.
    const ok = store.writeVariable({
      scope: "team",
      scopeId: "t",
      name: "EDGE",
      value: "x".repeat(4096),
      description: "d".repeat(200),
      expectedVersion: 0,
    });
    expect(ok.valueBytes).toBe(4096);

    // Count limit: 100 rows per scope instance.
    for (let i = 1; i <= 100; i++) {
      const name = `ROW_${String(i).padStart(3, "0")}`;
      store.writeVariable({ scope: "team", scopeId: "count-scope", name, value: "v", expectedVersion: 0 });
    }
    refused(
      () => store.writeVariable({ scope: "team", scopeId: "count-scope", name: "ROW_101", value: "v", expectedVersion: 0 }),
      "count",
    );
    expect(store.countRows("team", "count-scope")).toBe(100);
    store.close();
  });

  test("secret rules return exact statuses and audit reasons", () => {
    const dir = tempDir("policy2");
    const store = openStore(dir, { isolation: "docker" });
    const expectRefused = (fn: () => unknown, status: number, code: string, reason = code) => {
      expectHttpError(fn, status, code);
      const last = auditActions(dir).find((a) => a.action === "variable.write.refused");
      expect(last?.detail).toContain(`reason=${reason}`);
    };
    expectRefused(
      () =>
        store.writeVariable({
          scope: "team",
          scopeId: "t",
          name: "S1",
          value: "secret-value",
          kind: "secret",
          injectFor: ["session", "attach"],
          expectedVersion: 0,
        }),
      409,
      "secrets_unsupported_for_attach",
    );
    expectRefused(
      () =>
        store.writeVariable({
          scope: "team",
          scopeId: "t",
          name: "S2",
          value: "secret-value",
          kind: "secret",
          injectFor: ["attach"],
          expectedVersion: 0,
        }),
      409,
      "secrets_unsupported_for_attach",
    );
    // Attach tenant (tenant row kind=attached) refuses team secret.
    const tenant = { tenantId: "gw-attach", variant: "co-consult", status: "ready", createdAt: new Date().toISOString() };
    store.db
      .query("INSERT INTO tenants (tenant_id, variant, status, name, owner_principal, key, created_at, data) VALUES (?, ?, ?, NULL, ?, ?, ?, ?)")
      .run(
        "gw-attach",
        "co-consult",
        "ready",
        "group:hub",
        null,
        tenant.createdAt,
        JSON.stringify({ ...tenant, kind: "attached", attachHub: "/w/Projects/co-hub", projectDir: "/w/Projects/co-hub" }),
      );
    expectRefused(
      () =>
        store.writeVariable({
          scope: "team",
          scopeId: "gw-attach",
          name: "S3",
          value: "secret-value",
          kind: "secret",
          expectedVersion: 0,
        }),
      409,
      "secrets_unsupported_for_attach",
    );
    // Plain rows on attach tenants still write.
    const plain = store.writeVariable({
      scope: "team",
      scopeId: "gw-attach",
      name: "PLAIN_OK",
      value: "plain",
      expectedVersion: 0,
    });
    expect(plain.kind).toBe("plain");
    // Process isolation refuses secrets.
    const pdir = tempDir("policy-process");
    const pstore = openStore(pdir, { isolation: "process", processAck: true });
    expectHttpError(
      () =>
        pstore.writeVariable({
          scope: "team",
          scopeId: "t",
          name: "P_SECRET",
          value: "secret-value",
          kind: "secret",
          expectedVersion: 0,
        }),
      409,
      "secrets_require_docker",
    );
    expect(auditActions(pdir).some((a) => a.action === "variable.write.refused" && a.detail?.includes("reason=secrets_require_docker"))).toBe(true);
    pstore.close();
    store.close();
    void INSTALL2;
    void KEY3;
  });

  test("kind changes: secret->plain requires value, plain->secret purges history, history keeps last 10", () => {
    const dir = tempDir("history");
    const store = openStore(dir);
    const v1 = store.writeVariable({ scope: "team", scopeId: "t", name: "PLAINX", value: "one", expectedVersion: 0 });
    const v2 = store.writeVariable({ scope: "team", scopeId: "t", name: "PLAINX", value: "two", expectedVersion: v1.version });
    expect(v2.version).toBe(2);
    const historyCount = (id: string) =>
      Number((store.db.query("SELECT COUNT(*) AS n FROM variable_history WHERE variable_id = ?").get(id) as { n: number }).n);
    expect(historyCount(v1.id)).toBe(1);
    const histRow = store.db
      .query("SELECT version, ciphertext, nonce, wrapped_dek, wrap_nonce, kek_version FROM variable_history WHERE variable_id = ? AND version = 1")
      .get(v1.id) as {
      version: number;
      ciphertext: Uint8Array;
      nonce: Uint8Array;
      wrapped_dek: Uint8Array;
      wrap_nonce: Uint8Array;
      kek_version: number;
    };
    expect(
      decryptHistoryValue({
        kek: KEY1,
        installId: INSTALL,
        id: v1.id,
        version: 1,
        kekVersion: 1,
        ciphertext: Buffer.from(histRow.ciphertext),
        nonce: Buffer.from(histRow.nonce),
        wrappedDek: Buffer.from(histRow.wrapped_dek),
        wrapNonce: Buffer.from(histRow.wrap_nonce),
      }),
    ).toBe("one");
    // History entry is not a copy of live ciphertext and does not decrypt with live AD.
    const live = store.getRowByName("team", "t", "PLAINX")!;
    expect(Buffer.from(histRow.ciphertext).equals(live.ciphertext)).toBe(false);
    // Chain 11 more writes; only last 10 history versions remain.
    let version = 2;
    for (let i = 0; i < 11; i++) {
      const res = store.writeVariable({
        scope: "team",
        scopeId: "t",
        name: "PLAINX",
        value: `value-${i}`,
        expectedVersion: version,
      });
      version = res.version;
    }
    expect(version).toBe(13);
    const kept = store.db
      .query("SELECT version FROM variable_history WHERE variable_id = ? ORDER BY version ASC")
      .all(v1.id) as Array<{ version: number }>;
    expect(kept.length).toBe(10);
    expect(kept[0]!.version).toBe(3);
    expect(kept[kept.length - 1]!.version).toBe(12);

    // plain -> secret purges history.
    const secret = store.writeVariable({
      scope: "team",
      scopeId: "t",
      name: "PLAINX",
      value: "now-secret",
      kind: "secret",
      expectedVersion: version,
    });
    expect(secret.action).toBe("variable.kind.change");
    expect(secret.version).toBe(14);
    expect(historyCount(v1.id)).toBe(0);
    expect(auditActions(dir).some((a) => a.action === "variable.kind.change" && a.detail === "name=PLAINX version=14")).toBe(true);

    // secret -> plain without value refused; with value accepted.
    expectHttpError(
      () =>
        store.writeVariable({
          scope: "team",
          scopeId: "t",
          name: "PLAINX",
          kind: "plain",
          expectedVersion: 14,
        }),
      400,
      "kind_change_requires_value",
    );
    const plainAgain = store.writeVariable({
      scope: "team",
      scopeId: "t",
      name: "PLAINX",
      value: "visible-again",
      kind: "plain",
      expectedVersion: 14,
    });
    expect(plainAgain.kind).toBe("plain");
    expect(plainAgain.version).toBe(15);

    // Delete removes row and history and audits.
    store.writeVariable({ scope: "team", scopeId: "t", name: "PLAINX", value: "again", expectedVersion: 15 });
    store.deleteVariable({ scope: "team", scopeId: "t", name: "PLAINX", expectedVersion: 16, actor: "alice" });
    expect(store.getRowByName("team", "t", "PLAINX")).toBeNull();
    expect(historyCount(v1.id)).toBe(0);
    expect(auditActions(dir).some((a) => a.action === "variable.delete" && a.detail === "name=PLAINX version=16")).toBe(true);
    expectHttpError(
      () => store.deleteVariable({ scope: "team", scopeId: "t", name: "PLAINX", expectedVersion: 1 }),
      404,
      "not_found",
    );
    store.close();
  });
});

describe("import and export", () => {
  test("dry-run diff groups, no value leaks, atomic confirm with expectedVersions, audit events", () => {
    const dir = tempDir("import");
    const store = openStore(dir);
    const scopeId = "gw-import";
    store.writeVariable({ scope: "team", scopeId, name: "GREETING", value: "old", expectedVersion: 0 });
    store.writeVariable({ scope: "team", scopeId, name: "SAME", value: "keep", expectedVersion: 0 });
    store.writeVariable({ scope: "team", scopeId, name: "API_TOKEN", value: "old-secret", expectedVersion: 0 });
    store.writeVariable({
      scope: "team",
      scopeId,
      name: "SAFE_KEY",
      value: "plainval",
      kind: "plain",
      expectedVersion: 0,
    });

    const text = [
      "GREETING=new",
      "SAME=keep",
      "NEW_PLAIN=added-plain",
      "NEW_SECRET=added-secret",
      "API_TOKEN=replacement-secret",
      "SAFE_KEY=incoming",
      "CO_WORKSPACE_X=nope",
      `TOO_BIG=${"x".repeat(4097)}`,
    ].join("\n");
    const dry = store.importVariables({ scope: "team", scopeId, text, dryRun: true });
    expect(dry.ok).toBe(true);
    expect(dry.dryRun).toBe(true);
    expect(dry.applied).toBe(false);
    expect(dry.added.map((i) => i.name).sort()).toEqual(["NEW_PLAIN", "NEW_SECRET"]);
    expect(dry.changed.map((i) => i.name)).toEqual(["GREETING"]);
    expect(dry.unchanged.map((i) => i.name)).toEqual(["SAME"]);
    expect(dry.replace.map((i) => i.name)).toEqual(["API_TOKEN"]);
    expect(dry.rejected.map((r) => [r.name, r.reason]).sort()).toEqual(
      [
        ["CO_WORKSPACE_X", "reserved"],
        ["SAFE_KEY", "kind_change_requires_edit"],
        ["TOO_BIG", "size"],
      ].sort(),
    );
    expect(dry.counts).toEqual({ total: 8, added: 2, changed: 1, unchanged: 1, replace: 1, rejected: 3 });
    for (const item of [...dry.added, ...dry.changed, ...dry.unchanged, ...dry.replace]) {
      expect(item.expectedVersion).toBe(item.version);
    }
    const dryJson = JSON.stringify(dry);
    for (const value of ["old-secret", "replacement-secret", "added-secret", "added-plain", "incoming", "nope"]) {
      expect(dryJson).not.toContain(value);
    }
    // Dry-run stored nothing.
    expect(store.getRowByName("team", scopeId, "NEW_PLAIN")).toBeNull();
    expect(store.decryptRowForRead(store.getRowByName("team", scopeId, "GREETING")!)).toBe("old");
    expect(store.getRowByName("team", scopeId, "API_TOKEN")!.version).toBe(1);

    // Confirm with a stale expectedVersion rejects atomically and stores nothing.
    const expected = Object.fromEntries(
      [...dry.added, ...dry.changed, ...dry.unchanged, ...dry.replace].map((i) => [i.name, i.expectedVersion]),
    );
    const stale = { ...expected, GREETING: 99 };
    expectHttpError(
      () => store.importVariables({ scope: "team", scopeId, text, dryRun: false, expectedVersions: stale, actor: "alice" }),
      409,
      "version_mismatch",
    );
    expect(store.getRowByName("team", scopeId, "NEW_PLAIN")).toBeNull();
    expect(store.decryptRowForRead(store.getRowByName("team", scopeId, "GREETING")!)).toBe("old");

    // Confirm without expectedVersions, or with partial coverage, refuses 400 and stores nothing.
    for (const partial of [
      undefined,
      Object.fromEntries([...dry.added, ...dry.changed, ...dry.replace].map((i) => [i.name, i.expectedVersion])),
    ]) {
      const err = expectHttpError(
        () =>
          store.importVariables({
            scope: "team",
            scopeId,
            text,
            dryRun: false,
            ...(partial !== undefined ? { expectedVersions: partial } : {}),
            actor: "alice",
          }),
        400,
        "invalid_request",
      );
      expect(err.message).toBe("expectedVersions is required for every imported variable");
      expect(err.message).not.toContain("NEW_PLAIN");
    }
    expect(store.getRowByName("team", scopeId, "NEW_PLAIN")).toBeNull();
    expect(store.decryptRowForRead(store.getRowByName("team", scopeId, "GREETING")!)).toBe("old");

    // Correct confirm applies added/changed/replace atomically with variable.import audits.
    const confirmed = store.importVariables({
      scope: "team",
      scopeId,
      text,
      dryRun: false,
      expectedVersions: expected,
      actor: "alice",
    });
    expect(confirmed.ok).toBe(true);
    expect(confirmed.applied).toBe(true);
    expect(confirmed.added.map((i) => i.name).sort()).toEqual(["NEW_PLAIN", "NEW_SECRET"]);
    expect(confirmed.changed.map((i) => i.name)).toEqual(["GREETING"]);
    expect(confirmed.replace.map((i) => i.name)).toEqual(["API_TOKEN"]);
    expect(store.decryptRowForRead(store.getRowByName("team", scopeId, "GREETING")!)).toBe("new");
    expect(store.decryptRowForRead(store.getRowByName("team", scopeId, "NEW_PLAIN")!)).toBe("added-plain");
    expect(store.getRowByName("team", scopeId, "NEW_SECRET")!.kind).toBe("secret");
    expect(store.decryptRowForRead(store.getRowByName("team", scopeId, "API_TOKEN")!)).toBe("replacement-secret");
    expect(store.getRowByName("team", scopeId, "SAFE_KEY")!.kind).toBe("plain");
    expect(store.decryptRowForRead(store.getRowByName("team", scopeId, "SAFE_KEY")!)).toBe("plainval");
    const imports = auditActions(dir).filter((a) => a.action === "variable.import");
    expect(imports.length).toBe(4);
    expect(imports.every((a) => a.actor === "alice" && !/secret|replacement|added|old/.test(a.detail ?? ""))).toBe(true);

    // Duplicate names reject and name both line numbers; nothing stored.
    const dup = store.importVariables({ scope: "team", scopeId, text: "DUP=1\nOTHER=2\nDUP=3\n", dryRun: true });
    expect(dup.ok).toBe(false);
    const dupErr = dup.errors.find((e) => e.reason === "duplicate_name");
    expect(dupErr?.line).toBe(3);
    expect(dupErr?.firstLine).toBe(1);
    expect(dupErr?.lines).toEqual([1, 3]);
    expect(dup.errors.some((e) => e.reason === "missing_equals")).toBe(false);
    const missing = store.importVariables({ scope: "team", scopeId, text: "GOOD=1\nnot-an-assignment\n", dryRun: true });
    expect(missing.ok).toBe(false);
    expect(missing.errors[0]?.reason).toBe("missing_equals");
    expect(missing.errors[0]?.line).toBe(2);
    expect(store.getRowByName("team", scopeId, "DUP")).toBeNull();

    // Export emits plain values and secret placeholders only.
    const exported = store.exportVariables("team", scopeId, "alice");
    expect(exported).toContain("GREETING=new");
    expect(exported).toContain("# API_TOKEN=<secret, not exported>");
    expect(exported).toContain("# NEW_SECRET=<secret, not exported>");
    expect(exported).not.toContain("replacement-secret");
    expect(exported).not.toContain("added-secret");
    expect(auditActions(dir).some((a) => a.action === "variable.export" && a.actor === "alice")).toBe(true);
    store.close();
  });

  test("confirm requires expectedVersions coverage for every non-rejected row; stale/extra names refused", () => {
    const dir = tempDir("import-coverage");
    const store = openStore(dir);
    const scopeId = "gw-import-coverage";
    store.writeVariable({ scope: "team", scopeId, name: "EXISTING", value: "keep", expectedVersion: 0 });
    const text = ["EXISTING=keep", "NEW_ONE=one", "PATH=reserved-value"].join("\n");

    const dry = store.importVariables({ scope: "team", scopeId, text, dryRun: true });
    expect(dry.unchanged.map((i) => i.name)).toEqual(["EXISTING"]);
    expect(dry.added.map((i) => i.name)).toEqual(["NEW_ONE"]);
    expect(dry.rejected.map((r) => [r.name, r.reason])).toEqual([["PATH", "reserved"]]);

    const confirm = (expectedVersions?: Record<string, number>) =>
      store.importVariables({
        scope: "team",
        scopeId,
        text,
        dryRun: false,
        ...(expectedVersions !== undefined ? { expectedVersions } : {}),
        actor: "alice",
      });

    // Missing expectedVersions entirely -> 400 with no echoed values; nothing stored.
    const noMap = expectHttpError(() => confirm(undefined), 400, "invalid_request");
    expect(noMap.message).toBe("expectedVersions is required for every imported variable");
    expect(store.getRowByName("team", scopeId, "NEW_ONE")).toBeNull();

    // Partial coverage omits the unchanged row -> 400; nothing stored.
    expectHttpError(() => confirm({ NEW_ONE: 0 }), 400, "invalid_request");
    expect(store.getRowByName("team", scopeId, "NEW_ONE")).toBeNull();

    // Stale expectedVersion on an included row -> 409; nothing stored.
    expectHttpError(() => confirm({ EXISTING: 99, NEW_ONE: 0 }), 409, "version_mismatch");
    expect(store.getRowByName("team", scopeId, "NEW_ONE")).toBeNull();

    // Extra/unknown supplied name with a stale version is refused safely.
    expectHttpError(() => confirm({ EXISTING: 1, NEW_ONE: 0, GHOST: 7 }), 409, "version_mismatch");
    expect(store.getRowByName("team", scopeId, "NEW_ONE")).toBeNull();

    // Complete coverage applies added rows and reports rejected rows without storing them.
    const ok = confirm({ EXISTING: 1, NEW_ONE: 0, GHOST: 0 });
    expect(ok.ok).toBe(true);
    expect(ok.applied).toBe(true);
    expect(store.decryptRowForRead(store.getRowByName("team", scopeId, "NEW_ONE")!)).toBe("one");
    expect(store.getRowByName("team", scopeId, "PATH")).toBeNull();
    expect(ok.rejected.some((r) => r.name === "PATH" && r.reason === "reserved")).toBe(true);
    store.close();
  });
});

describe("sealing, tampering, status and key coverage", () => {
  test("tampered ciphertext/kind is auth_failed, audited on read, and counted separately in status", () => {
    const dir = tempDir("tamper");
    const store = openStore(dir);
    const created = store.writeVariable({ scope: "team", scopeId: "t", name: "PLAIN_A", value: "hello-world", expectedVersion: 0 });
    const row = store.getRowByName("team", "t", "PLAIN_A")!;
    const tampered = Buffer.from(row.ciphertext);
    tampered[0] = tampered[0]! ^ 1;
    store.db.query("UPDATE variables SET ciphertext = ? WHERE id = ?").run(tampered, created.id);
    const listed = store.listScope("team", "t", { revealPlain: true, actor: "alice" });
    expect(listed[0]!.value).toBeUndefined();
    expect(listed[0]!.sealed).toBe(true);
    expect(listed[0]!.sealedReason).toBe("auth_failed");
    expect(JSON.stringify(listed)).not.toContain("hello-world");
    expect(auditActions(dir).some((a) => a.action === "variable.decrypt.failed" && a.detail === "name=PLAIN_A reason=auth_failed")).toBe(true);
    const status = store.getVariableStatus();
    expect(status.sealed.auth_failed["1"]).toBe(1);
    expect(status.sealed.missing_version).toEqual({});
    try {
      store.decryptRowForRead(store.getRowByName("team", "t", "PLAIN_A")!);
      throw new Error("expected sealed error");
    } catch (err) {
      expect(err).toBeInstanceOf(VariableSealedError);
      expect((err as VariableSealedError).status).toBe(503);
      expect((err as VariableSealedError).code).toBe("variables_sealed");
    }

    // Flip kind via direct database edit: authentication fails (kind is in AD).
    const second = store.writeVariable({ scope: "team", scopeId: "t", name: "PLAIN_B", value: "hello-again", expectedVersion: 0 });
    store.db.query("UPDATE variables SET kind = 'secret' WHERE id = ?").run(second.id);
    expect(store.tryDecrypt(store.getRowById(second.id)!).reason).toBe("auth_failed");
    store.close();
  });

  test("row copied from another data dir fails authentication", () => {
    const dirA = tempDir("copy-a");
    const dirB = tempDir("copy-b");
    const a = openStore(dirA, { ring: ringText({ install: INSTALL }) });
    const created = a.writeVariable({ scope: "team", scopeId: "t", name: "COPIED", value: "value-a", expectedVersion: 0 });
    const row = a.getRowById(created.id)!;
    a.close();

    const b = openStore(dirB, { ring: ringText({ install: INSTALL2 }) });
    b.db
      .query(
        `INSERT INTO variables (id, scope, scope_id, name, kind, ciphertext, nonce, wrapped_dek, wrap_nonce, kek_version,
          value_bytes, inject_for, description, version, created_at, updated_at, updated_by, last_injected_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        row.id,
        row.scope,
        row.scopeId,
        row.name,
        row.kind,
        row.ciphertext,
        row.nonce,
        row.wrappedDek,
        row.wrapNonce,
        row.kekVersion,
        row.valueBytes,
        JSON.stringify(row.injectFor),
        null,
        1,
        row.createdAt,
        row.updatedAt,
        null,
        null,
      );
    const entries = b.listScope("team", "t", { revealPlain: true });
    expect(entries[0]!.value).toBeUndefined();
    expect(entries[0]!.sealedReason).toBe("auth_failed");
    expect(auditActions(dirB).some((a2) => a2.action === "variable.decrypt.failed" && a2.detail?.includes("reason=auth_failed"))).toBe(true);
    b.close();
  });

  test("install mismatch seals all rows and refuses writes with 503 variables_sealed", () => {
    const dir = tempDir("install-mismatch");
    const store = openStore(dir, { ring: ringText({ install: INSTALL }) });
    store.writeVariable({ scope: "team", scopeId: "t", name: "KEEP", value: "v", expectedVersion: 0 });
    store.close();
    const reopened = openStore(dir, { ring: ringText({ install: INSTALL2 }) });
    expect(reopened.installMismatchState).toBe(true);
    expect(reopened.getBootResult().installMismatch).toBe(true);
    expectHttpError(
      () =>
        reopened.writeVariable({ scope: "team", scopeId: "t", name: "NEW", value: "v", expectedVersion: 0 }),
      503,
      "variables_sealed",
    );
    const status = reopened.getVariableStatus();
    expect(status.installMismatch).toBe(true);
    expect(status.sealed.missing_version["1"]).toBe(1);
    reopened.close();
  });

  test("install-id mismatch boots through validateBootRequirements with a warning while rows stay sealed", () => {
    const dir = tempDir("install-boot");
    const ringA = ringText({ install: INSTALL, keys: [[1, KEY1]], active: 1 });
    const cfgA = loadConfig({
      CO_WORKSPACE_DATA_DIR: dir,
      CO_WORKSPACE_VARIABLES: "store",
      CO_WORKSPACE_VARS_KEYRING: ringA,
      CO_WORKSPACE_ISOLATION: "docker",
    });
    const stateA = createState(cfgA);
    stateA.variables.writeVariable({
      scope: "team",
      scopeId: "t",
      name: "KEEP",
      value: "value-under-install-a",
      expectedVersion: 0,
      actor: "system",
    });
    closeGatewayState(stateA);

    // Same KEK bytes but a different install id: every stored row is sealed.
    const ringB = ringText({ install: INSTALL2, keys: [[1, KEY1]], active: 1 });
    const cfgB = loadConfig({
      CO_WORKSPACE_DATA_DIR: dir,
      CO_WORKSPACE_VARIABLES: "store",
      CO_WORKSPACE_VARS_KEYRING: ringB,
      CO_WORKSPACE_ISOLATION: "docker",
    });
    const stateB = createState(cfgB);
    expect(stateB.variables.installMismatchState).toBe(true);
    const boot = validateBootRequirements({
      variants: ["co-consult"],
      workspaceDir: "/w",
      env: {
        CO_WORKSPACE_VARIABLES: "store",
        CO_WORKSPACE_VARS_KEYRING: ringB,
        CO_WORKSPACE_ISOLATION: "docker",
        CO_WORKSPACE_DATA_DIR_HOST: "/d",
      },
      exists: () => true,
      stat: () => null,
      uid: 1000,
      dataDir: dir,
      variableChecks: {
        getStoredKcv: (v) => stateB.variables.getStoredKcv(v),
        secretRowCount: stateB.variables.secretRowCount(),
        installMismatch: stateB.variables.installMismatchState,
      },
    });
    expect(boot.ok).toBe(true);
    if (boot.ok) {
      expect(boot.warnings.join("\n")).toContain("install id differs");
      expect(boot.warnings.join("\n")).not.toContain("failed its key-check");
    }
    const status = stateB.variables.getVariableStatus();
    expect(status.installMismatch).toBe(true);
    expect(status.sealed.missing_version["1"]).toBe(1);
    expect(JSON.stringify(stateB.variables.listScope("team", "t", { revealPlain: true }))).not.toContain(
      "value-under-install-a",
    );
    try {
      stateB.variables.decryptRowForRead(stateB.variables.getRowByName("team", "t", "KEEP")!);
      throw new Error("expected sealed error");
    } catch (err) {
      expect(err).toBeInstanceOf(VariableSealedError);
      expect((err as VariableSealedError).status).toBe(503);
      expect((err as VariableSealedError).code).toBe("variables_sealed");
    }
    expectHttpError(
      () =>
        stateB.variables.writeVariable({
          scope: "team",
          scopeId: "t",
          name: "NEW",
          value: "v",
          expectedVersion: 0,
        }),
      503,
      "variables_sealed",
    );
    closeGatewayState(stateB);
  });

  test("missing or failed non-active version seals only its rows; active mismatch fails boot check", () => {
    const dir = tempDir("coverage");
    const first = openStore(dir, { ring: ringText({ keys: [[1, KEY1]], active: 1 }) });
    first.writeVariable({ scope: "team", scopeId: "t", name: "V1ROW", value: "v1", expectedVersion: 0 });
    first.close();

    // Version 1 absent from the new ring: row sealed missing_version, v2 writes still work.
    const missingV1 = openStore(dir, { ring: ringText({ keys: [[2, KEY2]], active: 2 }) });
    expect(missingV1.getBootResult().failedVersions).toEqual([]);
    expect(missingV1.getVariableStatus().sealed.missing_version["1"]).toBe(1);
    missingV1.writeVariable({ scope: "team", scopeId: "t", name: "V2ROW", value: "v2", expectedVersion: 0 });
    missingV1.close();

    // Version 1 present but wrong key: KCV fails non-active, row sealed, boot check warns not fails.
    const failedV1 = openStore(dir, { ring: ringText({ keys: [[1, KEY2], [2, KEY2]], active: 2 }) });
    expect(failedV1.getBootResult().failedVersions).toEqual([1]);
    expect(failedV1.getVariableStatus().sealed.missing_version["1"]).toBe(1);
    const ring2 = ringText({ keys: [[1, KEY2], [2, KEY2]], active: 2 });
    const bootOk = validateBootRequirements({
      variants: ["co-consult"],
      workspaceDir: "/w",
      env: {
        CO_WORKSPACE_VARIABLES: "store",
        CO_WORKSPACE_VARS_KEYRING: ring2,
        CO_WORKSPACE_ISOLATION: "docker",
        CO_WORKSPACE_DATA_DIR_HOST: "/d",
      },
      exists: () => true,
      stat: () => null,
      uid: 1000,
      dataDir: dir,
      variableChecks: { getStoredKcv: (v) => failedV1.getStoredKcv(v) },
    });
    expect(bootOk.ok).toBe(true);
    if (bootOk.ok) expect(bootOk.warnings.join("\n")).toContain("version 1 failed its key-check");
    failedV1.close();

    // Active version mismatch: boot-check refuses.
    const dir2 = tempDir("active-mismatch");
    const seed = openStore(dir2, { ring: ringText({ keys: [[1, KEY1]], active: 1 }) });
    seed.writeVariable({ scope: "team", scopeId: "t", name: "X", value: "x", expectedVersion: 0 });
    seed.close();
    const badActive = openStore(dir2, { ring: ringText({ keys: [[1, KEY2]], active: 1 }) });
    expect(badActive.getBootResult().activeKcvMismatch).toBe(true);
    expect(badActive.getBootResult().failedVersions).toEqual([1]);
    const activeRefused = validateBootRequirements({
      variants: ["co-consult"],
      workspaceDir: "/w",
      env: {
        CO_WORKSPACE_VARIABLES: "store",
        CO_WORKSPACE_VARS_KEYRING: ringText({ keys: [[1, KEY2]], active: 1 }),
        CO_WORKSPACE_ISOLATION: "docker",
        CO_WORKSPACE_DATA_DIR_HOST: "/d",
      },
      exists: () => true,
      stat: () => null,
      uid: 1000,
      dataDir: dir2,
      variableChecks: { getStoredKcv: (v) => badActive.getStoredKcv(v) },
    });
    expect(activeRefused.ok).toBe(false);
    if (!activeRefused.ok) expect(activeRefused.reasons.join("\n")).toContain("active version 1 failed its key-check");
    badActive.close();
  });
});

describe("boot initialization, audits and process exposure", () => {
  test("createState emits keyring.load and flag audits; process ack records exposed versions and blocks secret writes", () => {
    const dir = tempDir("boot");
    const ring = ringText({ keys: [[1, KEY1], [2, KEY2]], active: 2 });
    const cfg = loadConfig({
      CO_WORKSPACE_DATA_DIR: dir,
      CO_WORKSPACE_VARIABLES: "store",
      CO_WORKSPACE_VAR_KEYRING_FILE: "/unused",
      CO_WORKSPACE_VARS_KEYRING_FILE: "/run/secrets/co_workspace_keyring",
      CO_WORKSPACE_VARS_KEYRING: ring,
      CO_WORKSPACE_VARS_PROCESS_ACK: "1",
      CO_WORKSPACE_ISOLATION: "process",
    });
    expect(cfg.variablesMode).toBe("store");
    expect(cfg.variablesProcessAck).toBe(true);
    const state = createState(cfg);
    const boot = state.variables.getBootResult();
    expect(boot.ringLoaded).toBe(true);
    expect(boot.processAckRecorded).toBe(true);
    expect(boot.exposedVersions).toEqual([1, 2]);
    expect(state.variables.processExposedVersions).toEqual([1, 2]);
    const meta = state.variables.db
      .query("SELECT install_id, process_exposed_versions FROM variable_meta WHERE id = 1")
      .get() as { install_id: string; process_exposed_versions: string };
    expect(meta.install_id).toBe(INSTALL.toString("base64"));
    expect(JSON.parse(meta.process_exposed_versions)).toEqual([1, 2]);
    const audits = auditActions(dir);
    expect(audits.some((a) => a.action === "variables.process_ack")).toBe(true);
    const load = audits.find((a) => a.action === "variables.keyring.load");
    expect(load?.detail).toContain("active=2");
    expect(load?.detail).toContain("versions=1,2");
    expect(load?.detail).toContain("rows=1:0,2:0");
    const flag = audits.find((a) => a.action === "variables.flag");
    expect(flag?.detail).toBe("from=off to=store");

    // Under process isolation a secret write is refused with secrets_require_docker.
    expectHttpError(
      () =>
        state.variables.writeVariable({
          scope: "team",
          scopeId: "t",
          name: "PROC_SECRET",
          value: "long-enough-secret",
          kind: "secret",
          expectedVersion: 0,
        }),
      409,
      "secrets_require_docker",
    );
    // Exposed versions survive and block fresh secrets back under Docker isolation.
    const ringAudit = audits.filter((a) => a.action === "variables.keyring.load").length;
    expect(ringAudit).toBe(1);
    state.variables.close();
    state.registry.close();
    state.turns.close();
    state.users.close();
    state.audit.close();

    const dockerAudit = new AuditLog(dir);
    const dockerStore = openStore(dir, {
      audit: dockerAudit,
      ring: ringText({ keys: [[1, KEY1], [2, KEY2]], active: 2 }),
      isolation: "docker",
      variablesMode: "store",
    });
    expect(dockerStore.isActiveVersionExposed()).toBe(true);
    expectHttpError(
      () =>
        dockerStore.writeVariable({
          scope: "team",
          scopeId: "t",
          name: "DOCK_SECRET",
          value: "long-enough-secret",
          kind: "secret",
          expectedVersion: 0,
        }),
      409,
      "kek_rotation_required",
    );
    const flagOffAudit = auditActions(dir);
    dockerStore.close();
    expect(flagOffAudit.length).toBeGreaterThan(0);
  });

  test("process ack is not recorded while a secret row exists; flag rollback emits from=store to=off", () => {
    const dir = tempDir("ack-secret");
    const ring = ringText();
    const docker = openStore(dir, { ring });
    docker.writeVariable({
      scope: "team",
      scopeId: "t",
      name: "EXISTING_SECRET",
      value: "long-enough-secret",
      kind: "secret",
      expectedVersion: 0,
    });
    docker.close();

    const processStore = openStore(dir, {
      ring,
      isolation: "process",
      variablesMode: "store",
      processAck: true,
    });
    expect(processStore.getBootResult().processAckRecorded).toBe(false);
    expect(processStore.processExposedVersions).toEqual([]);
    expect(auditActions(dir).some((a) => a.action === "variables.process_ack")).toBe(false);
    processStore.close();

    // off rollback emits flag audit from=store to=off and keeps data.
    const offStore = openStore(dir, {
      ring: null,
      variablesMode: "off",
      isolation: "docker",
    });
    const flagAudit = auditActions(dir).filter((a) => a.action === "variables.flag");
    expect(flagAudit.some((a) => a.detail === "from=store to=off")).toBe(true);
    expect(offStore.getRowByName("team", "t", "EXISTING_SECRET")?.kind).toBe("secret");
    offStore.close();
  });

  test("listEffectiveForTenant merges platform/team/personal in precedence order with metadata only", () => {
    const dir = tempDir("effective");
    const store = openStore(dir);
    store.writeVariable({ scope: "platform", scopeId: "", name: "REGION", value: "global", expectedVersion: 0 });
    store.writeVariable({ scope: "platform", scopeId: "", name: "PLATFORM_TOKEN", value: "platform-secret-value", expectedVersion: 0 });
    store.writeVariable({ scope: "team", scopeId: "gw-t1", name: "REGION", value: "team-region", expectedVersion: 0 });
    store.writeVariable({ scope: "team", scopeId: "gw-t1", name: "PLAIN_TEAM", value: "team-plain", expectedVersion: 0 });
    store.writeVariable({ scope: "personal", scopeId: "alice", name: "REGION", value: "alice-region", expectedVersion: 0 });

    const teamList = store.listEffectiveForTenant("gw-t1", { revealPlain: true });
    const region = teamList.find((r) => r.name === "REGION")!;
    expect(region.source).toBe("team");
    expect(region.value).toBe("team-region");
    expect(region.overrides.map((o) => o.scope)).toEqual(["platform"]);
    expect(region.overrides[0]!.version).toBe(1);
    const token = teamList.find((r) => r.name === "PLATFORM_TOKEN")!;
    expect(token.source).toBe("platform");
    expect(token.kind).toBe("secret");
    expect(token.value).toBeUndefined();
    expect(token.injectFor).toEqual(["session", "bearer"]);
    expect(token.sizeBucket).toBeDefined();
    expect(JSON.stringify(teamList)).not.toContain("platform-secret-value");
    expect(JSON.stringify(teamList)).not.toContain("valueBytes");

    const withPersonal = store.listEffectiveForTenant("gw-t1", { principal: "alice", revealPlain: true });
    expect(withPersonal.find((r) => r.name === "REGION")!.source).toBe("personal");
    expect(withPersonal.find((r) => r.name === "REGION")!.value).toBe("alice-region");

    // callerKind filtering happens after precedence; secret lacks attach by default.
    const attachOnly = store.listEffectiveForTenant("gw-t1", { callerKind: "attach" });
    expect(attachOnly.some((r) => r.name === "PLATFORM_TOKEN")).toBe(false);
    expect(attachOnly.some((r) => r.name === "PLAIN_TEAM")).toBe(true);
    expect(store.listEffectiveForTenant("gw-t1", { callerKind: "none" })).toEqual([]);
    store.close();
  });
});

describe("maintenance, lifecycle purge and leak scan", () => {
  test("checkpoint busy is audited as variables.checkpoint.busy and never treated as done", () => {
    const dir = tempDir("checkpoint");
    const store = openStore(dir);
    const row = store.writeVariable({ scope: "team", scopeId: "t", name: "CP", value: "v", expectedVersion: 0 });
    const reader = new Database(store.registryPath);
    try {
      reader.exec("BEGIN");
      reader.query("SELECT COUNT(*) AS n FROM variables").get();
      store.deleteVariable({ scope: "team", scopeId: "t", name: "CP", expectedVersion: row.version, actor: "alice" });
      const busy = auditActions(dir).filter((a) => a.action === "variables.checkpoint.busy");
      expect(busy.length).toBeGreaterThan(0);
      expect(busy[0]!.detail).toBe("db=registry");
    } finally {
      reader.exec("ROLLBACK");
      reader.close();
    }
    // Next write retries the checkpoint; it succeeds once the reader released.
    store.writeVariable({ scope: "team", scopeId: "t", name: "NEXT", value: "v2", expectedVersion: 0 });
    store.close();
  });

  test("deleteTenantData purges team rows and scrub markers with variable.purge audit; personal purge works", async () => {
    const dir = tempDir("lifecycle");
    const cfg = loadConfig({
      CO_WORKSPACE_DATA_DIR: dir,
      CO_WORKSPACE_VARIABLES: "store",
      CO_WORKSPACE_VARS_KEYRING: ringText(),
      CO_WORKSPACE_ISOLATION: "docker",
    });
    const state = createState(cfg);
    const rec = state.registry.create({ variant: "co-consult", name: "TeamPurge", ownerPrincipal: "alice" });
    state.variables.writeVariable({
      scope: "team",
      scopeId: rec.tenantId,
      name: "TEAM_VAR",
      value: "plain",
      expectedVersion: 0,
      actor: "alice",
    });
    state.variables.writeVariable({
      scope: "personal",
      scopeId: "alice",
      name: "PERSONAL_VAR",
      value: "plain",
      expectedVersion: 0,
      actor: "alice",
    });
    state.variables.db
      .query(
        "INSERT INTO variable_scrub_pending (tenant_id, turn_id, runtime, entries, created_at, sealed_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(rec.tenantId, "turn-1", "hermes", "[]", new Date().toISOString(), null);
    await deleteTenantData(state, rec, "admin");
    expect(state.variables.getRowByName("team", rec.tenantId, "TEAM_VAR")).toBeNull();
    expect(state.registry.get(rec.tenantId)).toBeUndefined();
    const scrubLeft = state.variables.db
      .query("SELECT COUNT(*) AS n FROM variable_scrub_pending WHERE tenant_id = ?")
      .get(rec.tenantId) as { n: number };
    expect(scrubLeft.n).toBe(0);
    const audits = auditActions(dir);
    expect(audits.some((a) => a.action === "variable.purge" && a.target === `team:${rec.tenantId}` && a.detail === "count=1")).toBe(true);
    expect(audits.some((a) => a.action === "tenant.delete")).toBe(true);

    const purgedPersonal = state.variables.purgePersonal("alice", "admin");
    expect(purgedPersonal).toBe(1);
    expect(state.variables.getRowByName("personal", "alice", "PERSONAL_VAR")).toBeNull();
    expect(auditActions(dir).some((a) => a.action === "variable.purge" && a.target === "personal:alice" && a.detail === "count=1")).toBe(true);
    state.variables.close();
    state.registry.close();
    state.turns.close();
    state.users.close();
    state.audit.close();
  });

  test("leak scan: raw and JSON-escaped sentinels are absent from registry DB/WAL/audit after create/replace/delete", () => {
    const dir = tempDir("leak");
    const store = openStore(dir);
    const sentinel = `S3CR3T-"quoted"-SENTINEL-${crypto.randomUUID()}`;
    const escaped = JSON.stringify(sentinel).slice(1, -1);
    const created = store.writeVariable({
      scope: "team",
      scopeId: "t",
      name: "LEAK_SECRET",
      value: sentinel,
      kind: "secret",
      expectedVersion: 0,
      actor: "alice",
    });
    expect(JSON.stringify(created)).not.toContain(sentinel);
    store.writeVariable({
      scope: "team",
      scopeId: "t",
      name: "LEAK_SECRET",
      value: "replacement-" + sentinel,
      kind: "secret",
      expectedVersion: 1,
      actor: "alice",
    });
    const exported = store.exportVariables("team", "t", "alice");
    expect(exported).not.toContain(sentinel);
    store.deleteVariable({ scope: "team", scopeId: "t", name: "LEAK_SECRET", expectedVersion: 2, actor: "alice" });
    store.close();

    const files = [
      join(dir, "tenants", "registry.db"),
      join(dir, "tenants", "registry.db-wal"),
      join(dir, "tenants", "audit.db"),
      join(dir, "tenants", "audit.db-wal"),
    ].filter((p) => existsSync(p));
    expect(files.length).toBeGreaterThanOrEqual(2);
    for (const file of files) {
      const bytes = readFileSync(file);
      for (const form of [sentinel, escaped]) {
        expect(bytes.indexOf(Buffer.from(form, "utf8"))).toBe(-1);
      }
    }
  });
});
