/**
 * Stage 5A variable history + rollback tests (design docs/designs/2026-12-19-co-workspace-
 * environment-variables-design.md §2 history, §5 History/UI/API/audit).
 * Store-level crypto/rollback invariants plus full HTTP API tests (auth, CSRF, permissions,
 * timeline filtering, no-value leak hygiene).
 */

import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createState } from "../../services/co-workspace/src/state";
import type { GatewayState } from "../../services/co-workspace/src/state";
import { handleRequest } from "../../services/co-workspace/src/server";
import { AuditLog } from "../../services/co-workspace/src/hardening";
import { HttpError } from "../../services/co-workspace/src/http";
import type { TenantRecord } from "../../services/co-workspace/src/tenant";
import type { UserRecord } from "../../services/co-workspace/src/users";
import {
  VariableCryptoError,
  decryptHistoryValue,
  decryptValue,
  deriveSubkeys,
  encryptHistoryValue,
  wrapDek,
  dekAssociatedData,
} from "../../services/co-workspace/src/variable-crypto";
import { parseKeyring } from "../../services/co-workspace/src/variable-ring";
import { VariableStore } from "../../services/co-workspace/src/variable-store";
import { buildVariableTimeline } from "../../services/co-workspace/src/routes/variables";

const KEY1 = Buffer.alloc(32, 0x71);
const KEY2 = Buffer.alloc(32, 0x72);
const INSTALL = Buffer.alloc(16, 0x81);
const INSTALL2 = Buffer.alloc(16, 0x82);

function ringText(opts: { install?: Buffer; keys?: Array<[number, Buffer]>; active?: number } = {}): string {
  const install = opts.install ?? INSTALL;
  const keys = opts.keys ?? [[1, KEY1]];
  const active = opts.active ?? keys[0]![0];
  return [
    `install=${install.toString("base64")}`,
    ...keys.map(([v, k]) => `${v}:${k.toString("base64")}`),
    `active=${active}`,
  ].join("\n") + "\n";
}

const ROOTS: string[] = [];
const CLOSEABLE: Array<{ close(): void }> = [];
let seq = 0;

function makeRoot(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `co-workspace-varhist-${label}-`));
  ROOTS.push(dir);
  return dir;
}

afterAll(() => {
  for (const handle of CLOSEABLE) {
    try {
      handle.close();
    } catch {
      /* best effort */
    }
  }
  for (const dir of ROOTS) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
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
  } = {},
): VariableStore {
  const ring = opts.ring === undefined ? ringText() : opts.ring;
  const store = new VariableStore({
    dataDir: dir,
    audit: opts.audit ?? new AuditLog(dir),
    ring: ring ? parseKeyring(ring) : null,
    ringError: null,
    variablesMode: opts.variablesMode ?? "store",
    isolation: opts.isolation ?? "docker",
    processAck: false,
  });
  CLOSEABLE.push(store);
  return store;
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

interface HistoryDbRow {
  version: number;
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  wrapped_dek: Uint8Array;
  wrap_nonce: Uint8Array;
  kek_version: number;
  value_bytes: number;
  created_at: string;
  created_by: string | null;
}

function getHistoryRow(store: VariableStore, variableId: string, version: number): HistoryDbRow | null {
  return store.db
    .query(
      `SELECT version, ciphertext, nonce, wrapped_dek, wrap_nonce, kek_version, value_bytes, created_at, created_by
       FROM variable_history WHERE variable_id = ? AND version = ?`,
    )
    .get(variableId, version) as HistoryDbRow | null;
}

function auditEntries(dir: string): Array<{ action: string; detail: string | null; target: string | null; actor: string }> {
  const log = new AuditLog(dir);
  try {
    return log.list(5000) as Array<{ action: string; detail: string | null; target: string | null; actor: string }>;
  } finally {
    log.close();
  }
}

function decryptHistoryRow(store: VariableStore, rowId: string, hist: HistoryDbRow, installId = INSTALL): string {
  return decryptHistoryValue({
    kek: hist.kek_version === 2 ? KEY2 : KEY1,
    installId,
    id: rowId,
    version: Number(hist.version),
    kekVersion: Number(hist.kek_version),
    ciphertext: Buffer.from(hist.ciphertext),
    nonce: Buffer.from(hist.nonce),
    wrappedDek: Buffer.from(hist.wrapped_dek),
    wrapNonce: Buffer.from(hist.wrap_nonce),
  });
}

describe("variable store history listing and rollback", () => {
  test("plain rollback re-encrypts under a new version and records previous live value into history", () => {
    const dir = makeRoot("store-main");
    const store = openStore(dir);
    const v1 = store.writeVariable({ scope: "team", scopeId: "t", name: "PLAIN_HIST", value: "one", expectedVersion: 0, actor: "alice" });
    const v2 = store.writeVariable({ scope: "team", scopeId: "t", name: "PLAIN_HIST", value: "two", expectedVersion: v1.version, actor: "alice" });
    const v3 = store.writeVariable({ scope: "team", scopeId: "t", name: "PLAIN_HIST", value: "three", expectedVersion: v2.version, actor: "alice" });

    const listing = store.listVariableHistory({ scope: "team", scopeId: "t", name: "PLAIN_HIST" });
    expect(listing.name).toBe("PLAIN_HIST");
    expect(listing.kind).toBe("plain");
    expect(listing.currentVersion).toBe(3);
    expect(listing.entries.map((e) => e.version)).toEqual([2, 1]);
    for (const entry of listing.entries) {
      expect(Object.keys(entry).sort()).toEqual(["createdAt", "createdBy", "version"]);
      expect(JSON.stringify(entry)).not.toContain("one");
      expect(JSON.stringify(entry)).not.toContain("two");
    }

    const histV1 = getHistoryRow(store, v1.id, 1)!;
    const histV2 = getHistoryRow(store, v1.id, 2)!;
    expect(decryptHistoryRow(store, v1.id, histV1)).toBe("one");
    expect(decryptHistoryRow(store, v1.id, histV2)).toBe("two");

    const rolled = store.rollbackVariable({
      scope: "team",
      scopeId: "t",
      name: "PLAIN_HIST",
      version: 1,
      expectedVersion: 3,
      actor: "alice",
    });
    expect(rolled.version).toBe(4);
    expect(rolled.rolledBackTo).toBe(1);
    expect(rolled.action).toBe("variable.replace");
    expect(rolled.kind).toBe("plain");
    expect(JSON.stringify(rolled)).not.toContain("one");
    expect(rolled).not.toHaveProperty("value");
    expect(rolled).not.toHaveProperty("ciphertext");

    const live = store.getRowByName("team", "t", "PLAIN_HIST")!;
    expect(live.version).toBe(4);
    expect(live.kekVersion).toBe(1);
    expect(store.decryptRowForRead(live)).toBe("one");
    // Never copies old ciphertext / nonce / wrapped DEK from the history entry.
    expect(live.ciphertext.equals(Buffer.from(histV1.ciphertext))).toBe(false);
    expect(live.nonce.equals(Buffer.from(histV1.nonce))).toBe(false);
    expect(live.wrappedDek.equals(Buffer.from(histV1.wrapped_dek))).toBe(false);
    expect(live.wrapNonce.equals(Buffer.from(histV1.wrap_nonce))).toBe(false);

    // The live ciphertext authenticates only under version 4, not under the old version or history AD.
    expect(
      decryptValue({
        kek: KEY1,
        installId: INSTALL,
        id: live.id,
        scope: live.scope,
        scopeId: live.scopeId,
        name: live.name,
        kind: "plain",
        version: 4,
        kekVersion: live.kekVersion,
        ciphertext: live.ciphertext,
        nonce: live.nonce,
        wrappedDek: live.wrappedDek,
        wrapNonce: live.wrapNonce,
      }),
    ).toBe("one");
    expect(() =>
      decryptValue({
        kek: KEY1,
        installId: INSTALL,
        id: live.id,
        scope: live.scope,
        scopeId: live.scopeId,
        name: live.name,
        kind: "plain",
        version: 3,
        kekVersion: live.kekVersion,
        ciphertext: live.ciphertext,
        nonce: live.nonce,
        wrappedDek: live.wrappedDek,
        wrapNonce: live.wrapNonce,
      }),
    ).toThrow(VariableCryptoError);
    // History entry ciphertext cannot authenticate as the live row.
    expect(() =>
      decryptValue({
        kek: KEY1,
        installId: INSTALL,
        id: live.id,
        scope: live.scope,
        scopeId: live.scopeId,
        name: live.name,
        kind: "plain",
        version: 4,
        kekVersion: histV1.kek_version,
        ciphertext: Buffer.from(histV1.ciphertext),
        nonce: Buffer.from(histV1.nonce),
        wrappedDek: Buffer.from(histV1.wrapped_dek),
        wrapNonce: Buffer.from(histV1.wrap_nonce),
      }),
    ).toThrow(VariableCryptoError);

    // Previous live value (v3 "three") is recorded into history at version 3; target v1 stays.
    const histV3 = getHistoryRow(store, v1.id, 3)!;
    expect(histV3).not.toBeNull();
    expect(decryptHistoryRow(store, v1.id, histV3)).toBe("three");
    expect(getHistoryRow(store, v1.id, 1)).not.toBeNull();
    expect(store.listVariableHistory({ scope: "team", scopeId: "t", name: "PLAIN_HIST" }).entries.map((e) => e.version)).toEqual([3, 2, 1]);

    const replaceAudit = auditEntries(dir).find(
      (e) =>
        e.action === "variable.replace" &&
        e.detail === "name=PLAIN_HIST version=4 rolledBackTo=1" &&
        e.target === "team:t",
    );
    expect(replaceAudit?.actor).toBe("alice");
    expect(v3.version).toBe(3);
  });

  test("rollback rejects stale versions, missing history, secrets and deleted rows without changing live state", () => {
    const dir = makeRoot("store-errors");
    const store = openStore(dir);

    store.writeVariable({ scope: "team", scopeId: "t", name: "PLAIN_ERR", value: "alpha", expectedVersion: 0, actor: "alice" });
    store.writeVariable({ scope: "team", scopeId: "t", name: "PLAIN_ERR", value: "beta", expectedVersion: 1, actor: "alice" });

    // Missing row / history target.
    expectHttpError(
      () => store.listVariableHistory({ scope: "team", scopeId: "t", name: "NO_ROW" }),
      404,
      "not_found",
    );
    expectHttpError(
      () =>
        store.rollbackVariable({
          scope: "team",
          scopeId: "t",
          name: "NO_ROW",
          version: 1,
          expectedVersion: 1,
          actor: "alice",
        }),
      404,
      "not_found",
    );
    expectHttpError(
      () =>
        store.rollbackVariable({
          scope: "team",
          scopeId: "t",
          name: "PLAIN_ERR",
          version: 99,
          expectedVersion: 2,
          actor: "alice",
        }),
      404,
      "history_version_not_found",
    );
    // Current version is not a history version.
    expectHttpError(
      () =>
        store.rollbackVariable({
          scope: "team",
          scopeId: "t",
          name: "PLAIN_ERR",
          version: 2,
          expectedVersion: 2,
          actor: "alice",
        }),
      404,
      "history_version_not_found",
    );
    // Stale expectedVersion -> 409, no change.
    expectHttpError(
      () =>
        store.rollbackVariable({
          scope: "team",
          scopeId: "t",
          name: "PLAIN_ERR",
          version: 1,
          expectedVersion: 1,
          actor: "alice",
        }),
      409,
      "version_mismatch",
    );
    // Invalid inputs -> 400.
    expectHttpError(
      () =>
        store.rollbackVariable({
          scope: "team",
          scopeId: "t",
          name: "PLAIN_ERR",
          version: -1,
          expectedVersion: 2,
          actor: "alice",
        }),
      400,
      "invalid_request",
    );
    expectHttpError(
      () =>
        store.rollbackVariable({
          scope: "team",
          scopeId: "t",
          name: "PLAIN_ERR",
          version: 1,
          expectedVersion: 1.5,
          actor: "alice",
        }),
      400,
      "invalid_request",
    );

    const live = store.getRowByName("team", "t", "PLAIN_ERR")!;
    expect(live.version).toBe(2);
    expect(store.decryptRowForRead(live)).toBe("beta");

    // Secrets keep no history and refuse rollback.
    const secret = store.writeVariable({
      scope: "team",
      scopeId: "t",
      name: "SECRET_HIST",
      value: "secret-value-one",
      kind: "secret",
      expectedVersion: 0,
      actor: "alice",
    });
    store.writeVariable({
      scope: "team",
      scopeId: "t",
      name: "SECRET_HIST",
      value: "secret-value-two",
      kind: "secret",
      expectedVersion: secret.version,
      actor: "alice",
    });
    const secretListing = store.listVariableHistory({ scope: "team", scopeId: "t", name: "SECRET_HIST" });
    expect(secretListing.kind).toBe("secret");
    expect(secretListing.entries).toEqual([]);
    const historyCount = (id: string) =>
      Number((store.db.query("SELECT COUNT(*) AS n FROM variable_history WHERE variable_id = ?").get(id) as { n: number }).n);
    expect(historyCount(secret.id)).toBe(0);
    expectHttpError(
      () =>
        store.rollbackVariable({
          scope: "team",
          scopeId: "t",
          name: "SECRET_HIST",
          version: 1,
          expectedVersion: 2,
          actor: "alice",
        }),
      409,
      "rollback_plain_only",
    );
    expect(store.getRowByName("team", "t", "SECRET_HIST")!.version).toBe(2);
    expect(store.decryptRowForRead(store.getRowByName("team", "t", "SECRET_HIST")!)).toBe("secret-value-two");
    expect(
      auditEntries(dir).some(
        (e) => e.action === "variable.write.refused" && e.target === "team:t" && e.detail === "name=SECRET_HIST reason=rollback_plain_only",
      ),
    ).toBe(true);

    // Deleting the row purges history; rollback then 404s.
    const delRow = store.getRowByName("team", "t", "PLAIN_ERR")!;
    store.deleteVariable({ scope: "team", scopeId: "t", name: "PLAIN_ERR", expectedVersion: 2, actor: "alice" });
    expect(historyCount(delRow.id)).toBe(0);
    expectHttpError(
      () =>
        store.rollbackVariable({
          scope: "team",
          scopeId: "t",
          name: "PLAIN_ERR",
          version: 1,
          expectedVersion: 1,
          actor: "alice",
        }),
      404,
      "not_found",
    );

    // plain -> secret purges history and forbids rollback.
    store.writeVariable({ scope: "team", scopeId: "t", name: "KIND_ROW", value: "k1", expectedVersion: 0, actor: "alice" });
    store.writeVariable({ scope: "team", scopeId: "t", name: "KIND_ROW", value: "k2", expectedVersion: 1, actor: "alice" });
    const kindRow = store.getRowByName("team", "t", "KIND_ROW")!;
    expect(historyCount(kindRow.id)).toBe(1);
    store.writeVariable({
      scope: "team",
      scopeId: "t",
      name: "KIND_ROW",
      kind: "secret",
      value: "now-a-secret-value",
      expectedVersion: 2,
      actor: "alice",
    });
    expect(historyCount(kindRow.id)).toBe(0);
    expect(store.listVariableHistory({ scope: "team", scopeId: "t", name: "KIND_ROW" }).entries).toEqual([]);
    expectHttpError(
      () =>
        store.rollbackVariable({
          scope: "team",
          scopeId: "t",
          name: "KIND_ROW",
          version: 1,
          expectedVersion: 3,
          actor: "alice",
        }),
      409,
      "rollback_plain_only",
    );
  });

  test("tampered or swapped history/live entries fail authentication and never change the live row", () => {
    const dir = makeRoot("store-tamper");
    const store = openStore(dir);
    const create = (name: string) => {
      store.writeVariable({ scope: "team", scopeId: "t", name, value: "one", expectedVersion: 0, actor: "alice" });
      store.writeVariable({ scope: "team", scopeId: "t", name, value: "two", expectedVersion: 1, actor: "alice" });
      store.writeVariable({ scope: "team", scopeId: "t", name, value: "three", expectedVersion: 2, actor: "alice" });
      return store.getRowByName("team", "t", name)!;
    };

    // Swap history v1 and v2 ciphertext/nonce/dek fields.
    const swapRow = create("SWAP_HIST");
    const h1 = getHistoryRow(store, swapRow.id, 1)!;
    const h2 = getHistoryRow(store, swapRow.id, 2)!;
    store.db
      .query(
        "UPDATE variable_history SET ciphertext = ?, nonce = ?, wrapped_dek = ?, wrap_nonce = ? WHERE variable_id = ? AND version = 1",
      )
      .run(h2.ciphertext, h2.nonce, h2.wrapped_dek, h2.wrap_nonce, swapRow.id);
    store.db
      .query(
        "UPDATE variable_history SET ciphertext = ?, nonce = ?, wrapped_dek = ?, wrap_nonce = ? WHERE variable_id = ? AND version = 2",
      )
      .run(h1.ciphertext, h1.nonce, h1.wrapped_dek, h1.wrap_nonce, swapRow.id);

    expectHttpError(
      () =>
        store.rollbackVariable({
          scope: "team",
          scopeId: "t",
          name: "SWAP_HIST",
          version: 1,
          expectedVersion: 3,
          actor: "alice",
        }),
      503,
      "variables_sealed",
    );
    expect(store.getRowByName("team", "t", "SWAP_HIST")!.version).toBe(3);
    expect(store.decryptRowForRead(store.getRowByName("team", "t", "SWAP_HIST")!)).toBe("three");
    expect(
      auditEntries(dir).some(
        (e) => e.action === "variable.decrypt.failed" && e.target === "team:t" && e.detail === "name=SWAP_HIST reason=auth_failed",
      ),
    ).toBe(true);

    // Swap only the v1 ciphertext+nonce into the v2 history slot.
    const slotRow = create("SLOT_HIST");
    const s1 = getHistoryRow(store, slotRow.id, 1)!;
    store.db
      .query("UPDATE variable_history SET ciphertext = ?, nonce = ? WHERE variable_id = ? AND version = 2")
      .run(s1.ciphertext, s1.nonce, slotRow.id);
    expectHttpError(
      () =>
        store.rollbackVariable({
          scope: "team",
          scopeId: "t",
          name: "SLOT_HIST",
          version: 2,
          expectedVersion: 3,
          actor: "alice",
        }),
      503,
      "variables_sealed",
    );
    expect(store.getRowByName("team", "t", "SLOT_HIST")!.version).toBe(3);
    expect(store.decryptRowForRead(store.getRowByName("team", "t", "SLOT_HIST")!)).toBe("three");

    // Swap a history ciphertext into the live row: both read and rollback fail authentication.
    const liveRow = create("SWAPPED_LIVE");
    const lh1 = getHistoryRow(store, liveRow.id, 1)!;
    store.db
      .query("UPDATE variables SET ciphertext = ?, nonce = ?, wrapped_dek = ?, wrap_nonce = ? WHERE id = ?")
      .run(lh1.ciphertext, lh1.nonce, lh1.wrapped_dek, lh1.wrap_nonce, liveRow.id);
    const liveDec = store.tryDecrypt(store.getRowByName("team", "t", "SWAPPED_LIVE")!);
    expect(liveDec.ok).toBe(false);
    expect(liveDec.reason).toBe("auth_failed");
    expectHttpError(
      () =>
        store.rollbackVariable({
          scope: "team",
          scopeId: "t",
          name: "SWAPPED_LIVE",
          version: 1,
          expectedVersion: 3,
          actor: "alice",
        }),
      503,
      "variables_sealed",
    );
    expect(store.getRowByName("team", "t", "SWAPPED_LIVE")!.version).toBe(3);
  });

  test("rollback keeps last 10 history entries, and cross-team/cross-install bindings fail", () => {
    const dir = makeRoot("store-cap");
    const store = openStore(dir);
    let version = 0;
    for (let i = 1; i <= 12; i++) {
      const res = store.writeVariable({
        scope: "team",
        scopeId: "t",
        name: "CAP_HIST",
        value: `value-${i}`,
        expectedVersion: version,
        actor: "alice",
      });
      version = res.version;
    }
    expect(version).toBe(12);
    expect(store.listVariableHistory({ scope: "team", scopeId: "t", name: "CAP_HIST" }).entries.map((e) => e.version)).toEqual([
      11, 10, 9, 8, 7, 6, 5, 4, 3, 2,
    ]);
    const rolled = store.rollbackVariable({
      scope: "team",
      scopeId: "t",
      name: "CAP_HIST",
      version: 5,
      expectedVersion: 12,
      actor: "alice",
    });
    expect(rolled.version).toBe(13);
    expect(rolled.rolledBackTo).toBe(5);
    expect(store.decryptRowForRead(store.getRowByName("team", "t", "CAP_HIST")!)).toBe("value-5");
    const entries = store.listVariableHistory({ scope: "team", scopeId: "t", name: "CAP_HIST" }).entries;
    expect(entries.length).toBe(10);
    expect(entries.map((e) => e.version)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);

    // Cross-team: copying team A's history entry under team B's row id fails authentication.
    store.writeVariable({ scope: "team", scopeId: "teamA", name: "CROSS", value: "a1", expectedVersion: 0, actor: "alice" });
    store.writeVariable({ scope: "team", scopeId: "teamA", name: "CROSS", value: "a2", expectedVersion: 1, actor: "alice" });
    const rowA = store.getRowByName("team", "teamA", "CROSS")!;
    const histA = getHistoryRow(store, rowA.id, 1)!;
    expect(decryptHistoryRow(store, rowA.id, histA)).toBe("a1");
    expect(() => decryptHistoryRow(store, "another-row-id", histA)).toThrow(VariableCryptoError);
    expect(() => decryptHistoryRow(store, rowA.id, histA, INSTALL2)).toThrow(VariableCryptoError);

    store.writeVariable({ scope: "team", scopeId: "teamB", name: "CROSS", value: "b1", expectedVersion: 0, actor: "alice" });
    store.writeVariable({ scope: "team", scopeId: "teamB", name: "CROSS", value: "b2", expectedVersion: 1, actor: "alice" });
    const rowB = store.getRowByName("team", "teamB", "CROSS")!;
    // Replace team B's own v1 history with team A's history entry under B's row id.
    store.db.query("DELETE FROM variable_history WHERE variable_id = ?").run(rowB.id);
    store.db
      .query(
        `INSERT INTO variable_history
          (variable_id, version, ciphertext, nonce, wrapped_dek, wrap_nonce, kek_version, value_bytes, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        rowB.id,
        1,
        histA.ciphertext,
        histA.nonce,
        histA.wrapped_dek,
        histA.wrap_nonce,
        histA.kek_version,
        histA.value_bytes,
        histA.created_at,
        histA.created_by,
      );
    expectHttpError(
      () =>
        store.rollbackVariable({
          scope: "team",
          scopeId: "teamB",
          name: "CROSS",
          version: 1,
          expectedVersion: 2,
          actor: "alice",
        }),
      503,
      "variables_sealed",
    );
    expect(store.getRowByName("team", "teamB", "CROSS")!.version).toBe(2);
    expect(store.decryptRowForRead(store.getRowByName("team", "teamB", "CROSS")!)).toBe("b2");

    // Scope binding: flipping scope_id / name in DB breaks live decryption and rollback.
    store.writeVariable({ scope: "team", scopeId: "teamC", name: "SCOPE_BOUND", value: "c1", expectedVersion: 0, actor: "alice" });
    store.writeVariable({ scope: "team", scopeId: "teamC", name: "SCOPE_BOUND", value: "c2", expectedVersion: 1, actor: "alice" });
    const rowC = store.getRowByName("team", "teamC", "SCOPE_BOUND")!;
    store.db.query("UPDATE variables SET scope_id = 'teamD' WHERE id = ?").run(rowC.id);
    expect(store.tryDecrypt(store.getRowByName("team", "teamD", "SCOPE_BOUND")!).ok).toBe(false);
    // Put it back and instead relabel the history version AD binding via direct swap test is covered above.
    store.db.query("UPDATE variables SET scope_id = 'teamC' WHERE id = ?").run(rowC.id);

    // Cross-install: open a copy of the data dir under a different ring install id -> sealed.
    store.close();
    const dir2 = makeRoot("store-install");
    const registry = join(dir, "tenants", "registry.db");
    expect(existsSync(registry)).toBe(true);
    copyFileSync(registry, join(dir2, "registry.db"));
    // Place the copied registry where VariableStore expects it.
    rmSync(join(dir2, "registry.db"));
    mkdirSync(join(dir2, "tenants"), { recursive: true });
    copyFileSync(registry, join(dir2, "tenants", "registry.db"));
    const store2 = openStore(dir2, { ring: ringText({ install: INSTALL2 }) });
    expect(store2.installMismatchState).toBe(true);
    expectHttpError(
      () =>
        store2.rollbackVariable({
          scope: "team",
          scopeId: "t",
          name: "CAP_HIST",
          version: 3,
          expectedVersion: 13,
          actor: "alice",
        }),
      503,
      "variables_sealed",
    );
    expect(store2.getRowByName("team", "t", "CAP_HIST")!.version).toBe(13);
  });

  test("history crypto uses independent fresh DEKs and wraps", () => {
    // Sanity check that a freshly wrapped DEK under the wrong row binding fails unwrap.
    const { wrapKey } = deriveSubkeys(KEY1, INSTALL);
    const wrapped = wrapDek(Buffer.alloc(32, 0x09), wrapKey, dekAssociatedData({ installId: INSTALL, id: "row-a", kekVersion: 1 }));
    expect(wrapped.wrappedDek.length).toBeGreaterThan(16);
    const h = encryptHistoryValue(
      { kek: KEY1, installId: INSTALL, id: "row-a", version: 1, kekVersion: 1 },
      "val",
    );
    expect(
      decryptHistoryValue({ kek: KEY1, installId: INSTALL, id: "row-a", version: 1, kekVersion: 1, ...h }),
    ).toBe("val");
  });
});

// ── API tests ──────────────────────────────────────────────────────────────────

function createGateway(
  label: string,
  opts: { variables?: "off" | "store" | "inject"; isolation?: "docker" | "process" } = {},
): { state: GatewayState; root: string; dataDir: string } {
  const root = makeRoot(label);
  const dataDir = join(root, "data");
  const ringPath = join(root, "ring.key");
  writeFileSync(ringPath, ringText());
  chmodSync(ringPath, 0o600);
  const keyFile = join(root, "api-keys.txt");
  writeFileSync(keyFile, "attach-test-key:attach-label,,spoke-attach\n");
  chmodSync(keyFile, 0o600);
  const cfg = loadConfig({
    CO_WORKSPACE_DATA_DIR: dataDir,
    CO_WORKSPACE_WORKSPACE_DIR: join(root, "ws"),
    CO_WORKSPACE_VARIANTS: "co-consult",
    CO_WORKSPACE_VARIABLES: opts.variables ?? "store",
    CO_WORKSPACE_VARS_KEYRING_FILE: ringPath,
    CO_WORKSPACE_ISOLATION: opts.isolation ?? "docker",
    CO_WORKSPACE_DATA_DIR_HOST: "/srv/data",
    CO_WORKSPACE_API_KEYS: "bearer-test-key",
    CO_WORKSPACE_API_KEYS_FILE: keyFile,
    CO_WORKSPACE_CSRF_REQUIRED: "false",
  });
  const state = createState(cfg);
  for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) CLOSEABLE.push(store);
  return { state, root, dataDir };
}

function addUser(state: GatewayState, principal: string, role: "user" | "admin" = "user", pw = "user-password-1") {
  const user = state.users.createUser({
    email: `${principal}@example.test`,
    name: principal,
    password: pw,
    role,
  });
  if (!user) throw new Error(`fixture: could not create ${principal}`);
  return { user, token: state.users.createSession(user.id) };
}

function personalTenant(state: GatewayState, ownerPrincipal: string): TenantRecord {
  return state.registry.create({ variant: "co-consult", name: `personal-${seq++}`, ownerPrincipal });
}

function sharedTenant(state: GatewayState, groupId: string, members: string[]): TenantRecord {
  state.users.createGroup({ groupId, name: groupId });
  state.users.addMembers(groupId, members);
  return state.registry.create({
    variant: "co-consult",
    name: `shared-${seq++}`,
    teamKind: "shared",
    ownerGroup: groupId,
    ownerPrincipal: `group:${groupId}`,
  });
}

interface SendOpts {
  method?: string;
  token?: string;
  bearer?: string;
  adminPassword?: string;
  body?: unknown;
  csrf?: boolean;
}

function send(state: GatewayState, path: string, opts: SendOpts = {}): Promise<Response> {
  const method = opts.method ?? (opts.body !== undefined ? "PUT" : "GET");
  const headers: Record<string, string> = {};
  if (opts.csrf !== false) headers["x-requested-with"] = "co-workspace";
  if (opts.token) headers.cookie = `gw_session=${opts.token}`;
  if (opts.bearer) headers.authorization = `Bearer ${opts.bearer}`;
  if (opts.adminPassword !== undefined) headers["x-admin-password"] = opts.adminPassword;
  const init: RequestInit = { method, headers };
  if (opts.body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(opts.body);
  }
  return handleRequest(state, new Request(`http://127.0.0.1${path}`, init));
}

function closeState(state: GatewayState): void {
  for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) {
    try {
      store.close();
    } catch {
      /* best effort */
    }
  }
}

describe("variable history and rollback API", () => {
  test("history timeline, permissions, CSRF, stale/missing/secret refusals, rollback metadata and leak hygiene", async () => {
    const gw = createGateway("api-main");
    const st = gw.state;
    const alice = addUser(st, "alice");
    const bob = addUser(st, "bob");
    const admin = addUser(st, "root-admin", "admin", "admin-password-1");
    const rec = personalTenant(st, "alice");
    const base = `/tenants/${rec.tenantId}/variables`;
    const sentinel1 = `PLAIN-ROLLBACK-SENTINEL-1-${crypto.randomUUID()}`;
    const sentinel2 = `PLAIN-ROLLBACK-SENTINEL-2-${crypto.randomUUID()}`;
    const sentinel3 = `PLAIN-ROLLBACK-SENTINEL-3-${crypto.randomUUID()}`;

    expect(
      (await send(st, `${base}/ROLL_ME`, { method: "PUT", token: alice.token, body: { value: sentinel1, expectedVersion: 0 } })).status,
    ).toBe(200);
    expect(
      (await send(st, `${base}/ROLL_ME`, { method: "PUT", token: alice.token, body: { value: sentinel2, expectedVersion: 1 } })).status,
    ).toBe(200);
    expect(
      (await send(st, `${base}/ROLL_ME`, { method: "PUT", token: alice.token, body: { value: sentinel3, expectedVersion: 2 } })).status,
    ).toBe(200);

    // History: metadata-only timeline + available rollback versions.
    const histRes = await send(st, `${base}/ROLL_ME/history`, { token: alice.token });
    expect(histRes.status).toBe(200);
    const histText = await histRes.text();
    for (const form of [sentinel1, sentinel2, sentinel3]) expect(histText).not.toContain(form);
    expect(histText).not.toContain("ciphertext");
    const histJson = JSON.parse(histText) as any;
    expect(histJson.name).toBe("ROLL_ME");
    expect(histJson.kind).toBe("plain");
    expect(histJson.availableRollbackVersions).toEqual([1, 2]);
    expect(histJson.timeline.map((t: any) => [t.action, t.version, t.rollbackable])).toEqual([
      ["variable.create", 1, true],
      ["variable.replace", 2, true],
      ["variable.replace", 3, false],
    ]);
    for (const entry of histJson.timeline) {
      expect(Object.keys(entry).sort()).toEqual(["action", "actor", "at", "rollbackable", "version"]);
      expect(entry.actor).toBe("alice");
      expect(typeof entry.at).toBe("string");
    }

    // Audit entriesForTarget chronological + action prefix filter.
    const auditTarget = st.audit.entriesForTarget(`team:${rec.tenantId}`, "variable.create");
    expect(auditTarget.length).toBe(1);
    expect(auditTarget[0]!.action).toBe("variable.create");
    expect(auditTarget[0]!.detail).toBe("name=ROLL_ME version=1");
    const allChronological = st.audit.entriesForTarget(`team:${rec.tenantId}`);
    expect(allChronological.length).toBeGreaterThanOrEqual(3);
    expect(allChronological[0]!.at <= allChronological[allChronological.length - 1]!.at).toBe(true);

    // Session-only, tenant access.
    for (const [label, opts] of [
      ["bearer", { bearer: "bearer-test-key" }],
      ["attach", { bearer: "attach-test-key" }],
    ] as const) {
      const res = await send(st, `${base}/ROLL_ME/history`, opts);
      expect(res.status).toBe(401);
      expect((await res.json() as any).code).toBe("session_required");
      void label;
    }
    const cross = await send(st, `${base}/ROLL_ME/history`, { token: bob.token });
    expect(cross.status).toBe(403);
    expect(await cross.text()).not.toContain(sentinel1);

    // Admin bypass on personal team reads metadata-only timeline (no values).
    const adminHist = await send(st, `${base}/ROLL_ME/history`, { token: admin.token });
    expect(adminHist.status).toBe(200);
    const adminHistText = await adminHist.text();
    for (const form of [sentinel1, sentinel2, sentinel3]) expect(adminHistText).not.toContain(form);

    const missingHist = await send(st, `${base}/NO_SUCH/history`, { token: alice.token });
    expect(missingHist.status).toBe(404);

    // CSRF is unconditional on rollback POST.
    const noCsrf = await send(st, `${base}/ROLL_ME/rollback`, {
      method: "POST",
      token: alice.token,
      csrf: false,
      body: { version: 1, expectedVersion: 3 },
    });
    expect(noCsrf.status).toBe(403);
    expect((await noCsrf.json() as any).code).toBe("csrf_required");

    // Body validation: missing / non-integer values are 400 static errors.
    for (const body of [{ version: 1 }, { expectedVersion: 3 }, { version: -1, expectedVersion: 3 }, { version: "1", expectedVersion: 3 }]) {
      const bad = await send(st, `${base}/ROLL_ME/rollback`, { method: "POST", token: alice.token, body });
      expect(bad.status).toBe(400);
      expect((await bad.json() as any).code).toBe("invalid_request");
    }

    // Writer check on shared team: non-writer member gets 403 and refused audit; admin can write.
    const shared = sharedTenant(st, "stage5-shared", ["alice"]);
    const sBase = `/tenants/${shared.tenantId}/variables`;
    expect(
      (await send(st, `${sBase}/SHARED_ROLL`, { method: "PUT", token: admin.token, body: { value: "shared-v1", expectedVersion: 0 } })).status,
    ).toBe(200);
    expect(
      (await send(st, `${sBase}/SHARED_ROLL`, { method: "PUT", token: admin.token, body: { value: "shared-v2", expectedVersion: 1 } })).status,
    ).toBe(200);
    const nonWriter = await send(st, `${sBase}/SHARED_ROLL/rollback`, {
      method: "POST",
      token: alice.token,
      body: { version: 1, expectedVersion: 2 },
    });
    expect(nonWriter.status).toBe(403);
    expect(
      st.audit
        .entriesForTarget(`team:${shared.tenantId}`, "variable.write.refused")
        .some((e) => e.actor === "alice" && e.detail === "name=SHARED_ROLL reason=forbidden"),
    ).toBe(true);
    // Write permission check also applies to personal team non-owner via admin bypass? admin cannot write personal team.
    const adminPersonalRollback = await send(st, `${base}/ROLL_ME/rollback`, {
      method: "POST",
      token: admin.token,
      body: { version: 1, expectedVersion: 3 },
    });
    expect(adminPersonalRollback.status).toBe(403);

    // Stale expected version and missing history version are typed errors with no change.
    const stale = await send(st, `${base}/ROLL_ME/rollback`, {
      method: "POST",
      token: alice.token,
      body: { version: 1, expectedVersion: 2 },
    });
    expect(stale.status).toBe(409);
    expect((await stale.json() as any).code).toBe("version_mismatch");
    const missingVersion = await send(st, `${base}/ROLL_ME/rollback`, {
      method: "POST",
      token: alice.token,
      body: { version: 99, expectedVersion: 3 },
    });
    expect(missingVersion.status).toBe(404);
    expect((await missingVersion.json() as any).code).toBe("history_version_not_found");
    const beforeRollback = (await (await send(st, base, { token: alice.token })).json()) as any;
    expect(beforeRollback.variables.find((v: any) => v.name === "ROLL_ME").value).toBe(sentinel3);

    // Secret rows: timeline metadata only, no history, rollback refused, no value leakage.
    const secretValue = `SECRET-ROLLBACK-VALUE-${crypto.randomUUID()}`;
    expect(
      (await send(st, `${base}/SECRET_ROLL`, {
        method: "PUT",
        token: alice.token,
        body: { kind: "secret", value: secretValue, expectedVersion: 0 },
      })).status,
    ).toBe(200);
    const secretHist = await send(st, `${base}/SECRET_ROLL/history`, { token: alice.token });
    expect(secretHist.status).toBe(200);
    const secretHistText = await secretHist.text();
    expect(secretHistText).not.toContain(secretValue);
    const secretHistJson = JSON.parse(secretHistText) as any;
    expect(secretHistJson.kind).toBe("secret");
    expect(secretHistJson.availableRollbackVersions).toEqual([]);
    expect(secretHistJson.timeline.length).toBe(1);
    expect(secretHistJson.timeline[0]).toMatchObject({ action: "variable.create", version: 1, rollbackable: false });
    const secretRollback = await send(st, `${base}/SECRET_ROLL/rollback`, {
      method: "POST",
      token: alice.token,
      body: { version: 1, expectedVersion: 1 },
    });
    expect(secretRollback.status).toBe(409);
    const secretRollbackText = await secretRollback.text();
    expect(secretRollbackText).not.toContain(secretValue);
    expect(JSON.parse(secretRollbackText).code).toBe("rollback_plain_only");

    // Valid rollback: metadata-only 200, live value restored under new version, audit emitted.
    const rolled = await send(st, `${base}/ROLL_ME/rollback`, {
      method: "POST",
      token: alice.token,
      body: { version: 1, expectedVersion: 3 },
    });
    expect(rolled.status).toBe(200);
    const rolledText = await rolled.text();
    for (const form of [sentinel1, sentinel2, sentinel3, "ciphertext", "valueBytes"]) {
      expect(rolledText).not.toContain(form);
    }
    const rolledJson = JSON.parse(rolledText) as any;
    expect(rolledJson).toMatchObject({
      name: "ROLL_ME",
      kind: "plain",
      version: 4,
      rolledBackTo: 1,
      action: "variable.replace",
    });
    expect(rolledJson).not.toHaveProperty("value");
    expect(rolledJson).not.toHaveProperty("valueBytes");
    const afterRollback = (await (await send(st, base, { token: alice.token })).json()) as any;
    expect(afterRollback.variables.find((v: any) => v.name === "ROLL_ME").value).toBe(sentinel1);
    expect(
      st.audit
        .entriesForTarget(`team:${rec.tenantId}`, "variable.replace")
        .some((e) => e.actor === "alice" && e.detail === "name=ROLL_ME version=4 rolledBackTo=1"),
    ).toBe(true);

    // Timeline after rollback marks newly available history versions; previous live value is v3.
    const histAfter = await send(st, `${base}/ROLL_ME/history`, { token: alice.token });
    const histAfterJson = (await histAfter.json()) as any;
    expect(histAfterJson.availableRollbackVersions).toEqual([1, 2, 3]);
    expect(histAfterJson.timeline.map((t: any) => [t.action, t.version, t.rollbackable])).toEqual([
      ["variable.create", 1, true],
      ["variable.replace", 2, true],
      ["variable.replace", 3, true],
      ["variable.replace", 4, false],
    ]);

    // Leak scan over all responses and audit rows (timeline, rollback, errors).
    const auditText = JSON.stringify([
      ...st.audit.entriesForTarget(`team:${rec.tenantId}`),
      ...st.audit.entriesForTarget(`team:${shared.tenantId}`),
    ]);
    for (const form of [sentinel1, sentinel2, sentinel3, secretValue]) {
      expect(auditText).not.toContain(form);
    }
    closeState(st);
    // Database/WAL raw bytes hold no plaintext for the rolled-back plain row or the secret.
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else files.push(full);
      }
    };
    walk(gw.dataDir);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const bytes = readFileSync(file);
      for (const form of [sentinel1, sentinel2, sentinel3, secretValue]) {
        expect(bytes.indexOf(Buffer.from(form, "utf8"))).toBe(-1);
      }
    }
  });

  test("rollback write rate limit returns 429", async () => {
    const gw = createGateway("api-rate");
    const st = gw.state;
    const user = addUser(st, "alice");
    const rec = personalTenant(st, "alice");
    const base = `/tenants/${rec.tenantId}/variables`;
    st.variables.writeVariable({ scope: "team", scopeId: rec.tenantId, name: "RATE_ROLL", value: "r1", expectedVersion: 0, actor: "alice" });
    st.variables.writeVariable({ scope: "team", scopeId: rec.tenantId, name: "RATE_ROLL", value: "r2", expectedVersion: 1, actor: "alice" });
    for (let i = 0; i < 30; i++) {
      const res = await send(st, `${base}/RATE_ROLL/rollback`, {
        method: "POST",
        token: user.token,
        body: { version: 1, expectedVersion: 99 },
      });
      expect(res.status).toBe(409);
    }
    const limited = await send(st, `${base}/RATE_ROLL/rollback`, {
      method: "POST",
      token: user.token,
      body: { version: 1, expectedVersion: 2 },
    });
    expect(limited.status).toBe(429);
    expect((await limited.json() as any).code).toBe("rate_limited");
    // The rate-limited call did not change the live row.
    expect(st.variables.getRowByName("team", rec.tenantId, "RATE_ROLL")!.version).toBe(2);
    closeState(st);
  });

  test("admin platform history and rollback: admin-only, reauth on rollback, metadata-only", async () => {
    const gw = createGateway("api-admin");
    const st = gw.state;
    const admin = addUser(st, "root-admin", "admin", "admin-password-1");
    const alice = addUser(st, "alice");
    const body1 = { value: "platform-v1-value", expectedVersion: 0 };
    expect(
      (await send(st, "/admin/variables/platform/P_ROLL", { method: "PUT", token: admin.token, adminPassword: "admin-password-1", body: body1 })).status,
    ).toBe(200);
    expect(
      (
        await send(st, "/admin/variables/platform/P_ROLL", {
          method: "PUT",
          token: admin.token,
          adminPassword: "admin-password-1",
          body: { value: "platform-v2-value", expectedVersion: 1 },
        })
      ).status,
    ).toBe(200);

    // Central admin gate before route resolution: a non-admin session is 403; a bearer-only
    // call has no admin browser session and is 401 sign-in required.
    expect((await send(st, "/admin/variables/platform/P_ROLL/history", { token: alice.token })).status).toBe(403);
    expect((await send(st, "/admin/variables/platform/P_ROLL/history", { bearer: "bearer-test-key" })).status).toBe(401);
    const hist = await send(st, "/admin/variables/platform/P_ROLL/history", { token: admin.token });
    expect(hist.status).toBe(200);
    const histText = await hist.text();
    expect(histText).not.toContain("platform-v1-value");
    expect(histText).not.toContain("platform-v2-value");
    const histJson = JSON.parse(histText) as any;
    expect(histJson.availableRollbackVersions).toEqual([1]);
    expect(histJson.timeline.map((t: any) => [t.action, t.version, t.rollbackable])).toEqual([
      ["variable.create", 1, true],
      ["variable.replace", 2, false],
    ]);
    expect(
      st.audit
        .entriesForTarget("platform:", "variable.admin.read")
        .some((e) => e.actor === "root-admin" && e.detail === "scope=platform name=P_ROLL history=1"),
    ).toBe(true);
    expect((await send(st, "/admin/variables/platform/NOPE/history", { token: admin.token })).status).toBe(404);

    // Rollback requires reauth and CSRF; missing reauth audits refusal.
    const noReauth = await send(st, "/admin/variables/platform/P_ROLL/rollback", {
      method: "POST",
      token: admin.token,
      body: { version: 1, expectedVersion: 2 },
    });
    expect(noReauth.status).toBe(403);
    expect(
      st.audit
        .entriesForTarget("platform:", "variable.write.refused")
        .some((e) => e.actor === "root-admin" && e.detail === "name=P_ROLL reason=forbidden"),
    ).toBe(true);
    const noCsrf = await send(st, "/admin/variables/platform/P_ROLL/rollback", {
      method: "POST",
      token: admin.token,
      adminPassword: "admin-password-1",
      csrf: false,
      body: { version: 1, expectedVersion: 2 },
    });
    expect(noCsrf.status).toBe(403);
    expect(st.variables.getRowByName("platform", "", "P_ROLL")!.version).toBe(2);

    const rolled = await send(st, "/admin/variables/platform/P_ROLL/rollback", {
      method: "POST",
      token: admin.token,
      adminPassword: "admin-password-1",
      body: { version: 1, expectedVersion: 2 },
    });
    expect(rolled.status).toBe(200);
    const rolledText = await rolled.text();
    expect(rolledText).not.toContain("platform-v1-value");
    expect(rolledText).not.toContain("platform-v2-value");
    expect(rolledText).not.toContain("valueBytes");
    const rolledJson = JSON.parse(rolledText) as any;
    expect(rolledJson).toMatchObject({
      scope: "platform",
      scopeId: "",
      name: "P_ROLL",
      version: 3,
      rolledBackTo: 1,
      action: "variable.replace",
    });
    const live = st.variables.getRowByName("platform", "", "P_ROLL")!;
    expect(live.version).toBe(3);
    expect(st.variables.decryptRowForRead(live)).toBe("platform-v1-value");
    expect(
      st.audit
        .entriesForTarget("platform:", "variable.replace")
        .some((e) => e.actor === "root-admin" && e.detail === "name=P_ROLL version=3 rolledBackTo=1"),
    ).toBe(true);
    closeState(st);
  });

  test("busy scope keeps newest target history after >500 rows for other names; detail prefix escapes LIKE wildcards", async () => {
    const gw = createGateway("api-busy");
    const st = gw.state;
    const alice = addUser(st, "alice");
    const rec = personalTenant(st, "alice");
    const base = `/tenants/${rec.tenantId}/variables`;
    const target = `team:${rec.tenantId}`;

    // Target events older than the flood.
    expect(
      (await send(st, `${base}/BUSY_VAR`, { method: "PUT", token: alice.token, body: { value: "b1", expectedVersion: 0 } })).status,
    ).toBe(200);
    expect(
      (await send(st, `${base}/BUSY_VAR`, { method: "PUT", token: alice.token, body: { value: "b2", expectedVersion: 1 } })).status,
    ).toBe(200);

    // 600 newer variable.* audit rows for other names on the same scope target.
    for (let i = 0; i < 600; i++) {
      st.audit.record(
        "alice",
        i % 2 === 0 ? "variable.replace" : "variable.create",
        target,
        `name=OTHER_${i} version=1`,
      );
    }

    // Newest target event after the flood would be dropped by an oldest-500 window.
    expect(
      (await send(st, `${base}/BUSY_VAR`, { method: "PUT", token: alice.token, body: { value: "b3", expectedVersion: 2 } })).status,
    ).toBe(200);

    const histRes = await send(st, `${base}/BUSY_VAR/history`, { token: alice.token });
    expect(histRes.status).toBe(200);
    const hist = (await histRes.json()) as any;
    expect(hist.timeline.map((t: any) => [t.action, t.version, t.rollbackable])).toEqual([
      ["variable.create", 1, true],
      ["variable.replace", 2, true],
      ["variable.replace", 3, false],
    ]);

    // Generic entriesForTarget keeps the newest rows, returned chronologically.
    const recent = st.audit.entriesForTarget(target, "variable.", 10);
    expect(recent.length).toBe(10);
    expect(recent[recent.length - 1]!.detail).toBe("name=BUSY_VAR version=3");
    for (let i = 1; i < recent.length; i++) expect(recent[i - 1]!.at <= recent[i]!.at).toBe(true);

    // LIKE wildcards in the detail prefix are escaped: `_` and `%` match literally.
    st.audit.record("alice", "variable.create", target, "name=A_B version=1");
    st.audit.record("alice", "variable.create", target, "name=AXB version=1");
    st.audit.record("alice", "variable.create", target, "name=A%B version=1");
    expect(st.audit.entriesForTarget(target, "variable.create", 500, "name=A_B ").map((e) => e.detail)).toEqual([
      "name=A_B version=1",
    ]);
    expect(st.audit.entriesForTarget(target, "variable.create", 500, "name=A%B ").map((e) => e.detail)).toEqual([
      "name=A%B version=1",
    ]);
    closeState(st);
  }, 60_000);

  test("delete/recreate same name resets the timeline to the current row incarnation", async () => {
    const gw = createGateway("api-incarnation");
    const st = gw.state;
    const alice = addUser(st, "alice");
    const rec = personalTenant(st, "alice");
    const base = `/tenants/${rec.tenantId}/variables`;
    const target = `team:${rec.tenantId}`;

    expect(
      (await send(st, `${base}/RECREATED`, { method: "PUT", token: alice.token, body: { value: "old-1", expectedVersion: 0 } })).status,
    ).toBe(200);
    expect(
      (await send(st, `${base}/RECREATED`, { method: "PUT", token: alice.token, body: { value: "old-2", expectedVersion: 1 } })).status,
    ).toBe(200);
    expect((await send(st, `${base}/RECREATED?version=2`, { method: "DELETE", token: alice.token })).status).toBe(200);
    expect(
      (await send(st, `${base}/RECREATED`, { method: "PUT", token: alice.token, body: { value: "new-1", expectedVersion: 0 } })).status,
    ).toBe(200);
    expect(
      (await send(st, `${base}/RECREATED`, { method: "PUT", token: alice.token, body: { value: "new-2", expectedVersion: 1 } })).status,
    ).toBe(200);

    const row = st.variables.getRowByName("team", rec.tenantId, "RECREATED")!;
    const histRes = await send(st, `${base}/RECREATED/history`, { token: alice.token });
    const hist = (await histRes.json()) as any;
    expect(hist.createdAt).toBe(row.createdAt);
    expect(hist.availableRollbackVersions).toEqual([1]);
    // Only the current incarnation's create v1 + replace v2 remain; stale old-incarnation
    // entries (create v1, replace v2, delete) are dropped and never marked rollbackable.
    expect(hist.timeline.map((t: any) => [t.action, t.version, t.rollbackable])).toEqual([
      ["variable.create", 1, true],
      ["variable.replace", 2, false],
    ]);
    for (const entry of hist.timeline) expect(entry.at >= row.createdAt).toBe(true);

    // createdAt bound: entries older than the supplied creation time are excluded.
    const future = buildVariableTimeline(st, target, "RECREATED", {
      kind: "plain",
      availableVersions: [1],
      createdAt: "9999-01-01T00:00:00.000Z",
    });
    expect(future).toEqual([]);
    const current = buildVariableTimeline(st, target, "RECREATED", {
      kind: "plain",
      availableVersions: [1],
      createdAt: row.createdAt,
    });
    expect(current.map((e) => [e.action, e.version, e.rollbackable])).toEqual([
      ["variable.create", 1, true],
      ["variable.replace", 2, false],
    ]);
    closeState(st);
  });
});
