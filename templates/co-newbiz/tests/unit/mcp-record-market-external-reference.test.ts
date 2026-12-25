// @version 1.0.0
/**
 * MCP `record_market_external_reference` (ADR-0227) — end-to-end through the
 * in-process port against the real PUT route and a real database.
 *
 * Contract pinned here: an analyst-delegated principal records a reference
 * stored with captured_from "user" and created_by = the calling user (never a
 * service identity), audited as market_external_reference.set under that user;
 * a viewer-delegated principal is refused and nothing is written; an unknown
 * industry answers not found; route validation errors surface unchanged; a
 * second record supersedes the active one while keeping the earlier row.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-mcp-record-market-external-reference.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;

for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { InProcessRestPort, isHumanOnly } = await import("../../app/web-next/lib/mcp/in-process-port.ts");
const { callTool } = await import("../../mcp/co-newbiz/registry.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { resolveExternalReference } = await import("../../app/web-next/lib/market-calibration.ts");

const NOW = new Date().toISOString();
const INDUSTRY = `ind-mcp-extref-${Math.random().toString(36).slice(2, 8)}`;

const principal = (userId: string, role: string) => ({
  userId,
  role,
  scopes: ["read", "write", "propose"] as const,
  mustChangePassword: false,
  tokenId: "t",
  clientId: "c",
});

type ToolEnvelope = { data?: { reference?: Record<string, unknown> }; error?: { code?: string } };

const call = (userId: string, role: string, args: Record<string, unknown>) =>
  callTool(
    "http",
    { port: new InProcessRestPort(principal(userId, role)), scopes: ["read", "write", "propose"] },
    "record_market_external_reference",
    args,
  ) as Promise<ToolEnvelope>;

const GOOD_BODY = {
  source_label: "Example Research - Global Widget Market 2025",
  source_url: "https://example.com/widgets",
  market_geography: "global",
  target_year: 2030,
  external_cagr_pct: 6.5,
};

beforeAll(async () => {
  for (const [userId, role] of [
    ["ana", "analyst"],
    ["vic", "viewer"],
  ] as const) {
    await createUser(db, { userId, role, password: testPassword(`${userId}-1234567`), createdBy: "test", now: NOW });
    approveUser(db, { userId, approvedBy: "test", now: NOW });
  }
  db.run("UPDATE app_user SET must_change_password = 0");
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    INDUSTRY,
    "99201",
    "MCP 참조 테스트 산업",
    "mcp-extref-test",
    NOW,
  ]);
});

afterAll(async () => {
  resetDb();
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
      return;
    } catch {
      await Bun.sleep(50 * (attempt + 1));
    }
  }
});

const count = () =>
  (db.query("SELECT COUNT(*) AS n FROM market_external_reference WHERE industry_id = ?").get(INDUSTRY) as { n: number })
    .n;

describe("record_market_external_reference over the in-process port", () => {
  test("a viewer-delegated principal is refused and nothing is written", async () => {
    const res = await call("vic", "viewer", { industryId: INDUSTRY, body: GOOD_BODY });
    expect(res.error?.code).toBe("role_required");
    expect(count()).toBe(0);
  });

  test("an unknown industry answers not found and writes nothing", async () => {
    const res = await call("ana", "analyst", { industryId: "ind-does-not-exist", body: GOOD_BODY });
    expect(res.error?.code).toBe("not_found");
    expect(count()).toBe(0);
  });

  test("route validation errors surface unchanged (source_required, size_or_cagr_required)", async () => {
    const noSource = await call("ana", "analyst", {
      industryId: INDUSTRY,
      body: { ...GOOD_BODY, source_label: "  " },
    });
    expect(noSource.error?.code).toBe("source_required");
    const noBasis = await call("ana", "analyst", {
      industryId: INDUSTRY,
      body: { source_label: "x", market_geography: "global", target_year: 2030 },
    });
    expect(noBasis.error?.code).toBe("size_or_cagr_required");
    expect(count()).toBe(0);
  });

  test("an analyst-delegated call stores a user-captured reference attributed to the caller and audits it", async () => {
    const res = await call("ana", "analyst", { industryId: INDUSTRY, body: GOOD_BODY });
    expect(res.error ?? null).toBeNull();
    expect(res.data?.reference?.source_label).toBe(GOOD_BODY.source_label);
    expect(count()).toBe(1);
    const row = db
      .query(
        "SELECT captured_from, created_by, source_url, market_geography FROM market_external_reference WHERE industry_id = ?",
      )
      .get(INDUSTRY) as { captured_from: string; created_by: string; source_url: string; market_geography: string };
    expect(row).toEqual({
      captured_from: "user",
      created_by: "ana",
      source_url: GOOD_BODY.source_url,
      market_geography: "global",
    });
    const audit = db
      .query(
        "SELECT actor_user_id, target FROM audit_log WHERE action = 'market_external_reference.set' AND target LIKE ?",
      )
      .all(`${INDUSTRY}@%`) as Array<{ actor_user_id: string; target: string }>;
    // ADR-0165 addendum: audit_log has no detail column, so the call path rides in the target.
    expect(audit).toEqual([{ actor_user_id: "ana", target: `${INDUSTRY}@mcp` }]);
    expect(resolveExternalReference(db, INDUSTRY)?.source_label).toBe(GOOD_BODY.source_label);
  });

  test("a second record supersedes the active one and keeps the earlier row", async () => {
    const second = await call("ana", "analyst", {
      industryId: INDUSTRY,
      body: { ...GOOD_BODY, source_label: "Second Source", external_cagr_pct: 7.5 },
    });
    expect(second.error ?? null).toBeNull();
    expect(count()).toBe(2);
    expect(resolveExternalReference(db, INDUSTRY)?.source_label).toBe("Second Source");
    const superseded = db
      .query("SELECT COUNT(*) AS n FROM market_external_reference WHERE industry_id = ? AND superseded_at IS NOT NULL")
      .get(INDUSTRY) as { n: number };
    expect(superseded.n).toBe(1);
  });

  test("a REST cookie session records the same reference with via=ui in the audit target", async () => {
    const login = await nextRequest("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ userId: "ana", password: testPassword("ana-1234567") }),
    });
    const cookie = (login.headers.getSetCookie()[0] ?? "").split(";")[0];
    const res = await nextRequest(`/api/market-overview/industry/${INDUSTRY}/external-reference`, {
      method: "PUT",
      headers: { cookie },
      body: JSON.stringify({ ...GOOD_BODY, source_label: "Cookie Source", external_cagr_pct: 8 }),
    });
    expect(res.status).toBe(201);
    const via = (
      db
        .query("SELECT target FROM audit_log WHERE action = 'market_external_reference.set' AND target LIKE ?")
        .all(`${INDUSTRY}@%`) as Array<{ target: string }>
    ).map((r) => r.target);
    expect(via).toContain(`${INDUSTRY}@ui`);
  });
});

describe("source_label / source_url hardening (security review)", () => {
  const before = () => count();

  test.each([
    ["javascript:alert(1)"],
    ["JavaScript:alert(1)"],
    ["data:text/html,<script>alert(1)</script>"],
    ["ftp://example.com/report"],
    ["example.com/report"],
    ["//example.com/report"],
  ])("source_url %p is refused with invalid_source_url and nothing is written", async (url) => {
    const n = before();
    const res = await call("ana", "analyst", { industryId: INDUSTRY, body: { ...GOOD_BODY, source_url: url } });
    expect(res.error?.code).toBe("invalid_source_url");
    expect(count()).toBe(n);
  });

  test("a non-string source_url is refused", async () => {
    const res = await call("ana", "analyst", { industryId: INDUSTRY, body: { ...GOOD_BODY, source_url: 42 } });
    expect(res.error?.code).toBe("invalid_source_url");
  });

  test("http(s) URLs are accepted case-insensitively; absent, null and blank stay no-URL", async () => {
    for (const [url, expected] of [
      ["HTTPS://Example.com/Report", "HTTPS://Example.com/Report"],
      ["http://example.com/r", "http://example.com/r"],
      [null, null],
      ["   ", null],
    ] as const) {
      const res = await call("ana", "analyst", {
        industryId: INDUSTRY,
        body: { ...GOOD_BODY, source_label: `Case ${String(url)}`, source_url: url },
      });
      expect(res.error ?? null).toBeNull();
      expect(res.data?.reference?.source_url ?? null).toBe(expected);
    }
  });

  test("over-length source_label (>300) and source_url (>2048) are refused; the limits themselves pass", async () => {
    const n = before();
    const longLabel = await call("ana", "analyst", {
      industryId: INDUSTRY,
      body: { ...GOOD_BODY, source_label: "L".repeat(301) },
    });
    expect(longLabel.error?.code).toBe("source_label_too_long");
    const longUrl = await call("ana", "analyst", {
      industryId: INDUSTRY,
      body: { ...GOOD_BODY, source_url: `https://example.com/${"u".repeat(2049 - "https://example.com/".length)}` },
    });
    expect(longUrl.error?.code).toBe("source_url_too_long");
    expect(count()).toBe(n);

    const okLabel = "L".repeat(300);
    const okUrl = `https://example.com/${"u".repeat(2048 - "https://example.com/".length)}`;
    const atLimit = await call("ana", "analyst", {
      industryId: INDUSTRY,
      body: { ...GOOD_BODY, source_label: okLabel, source_url: okUrl },
    });
    expect(atLimit.error ?? null).toBeNull();
    expect(count()).toBe(n + 1);
  });
});

describe("retirement stays human-only", () => {
  test("DELETE external-reference is refused by the in-process port and supersedes nothing", async () => {
    const active = resolveExternalReference(db, INDUSTRY);
    expect(active).not.toBeNull();
    const port = new InProcessRestPort(principal("ana", "analyst"));
    const res = await port.delete(`/api/market-overview/industry/${INDUSTRY}/external-reference`);
    expect(res.error?.code).toBe("human_only");
    expect(resolveExternalReference(db, INDUSTRY)?.id).toBe(active?.id);
    expect(isHumanOnly("DELETE", `/api/market-overview/industry/${INDUSTRY}/external-reference`, null)).toBe(true);
    // PUT (registration) stays reachable.
    expect(isHumanOnly("PUT", `/api/market-overview/industry/${INDUSTRY}/external-reference`, {})).toBe(false);
  });

  test("no registry tool wraps the retirement route", async () => {
    const { REGISTRY } = await import("../../mcp/co-newbiz/registry.ts");
    for (const t of REGISTRY) {
      expect(
        t.routes.some((r) => r.startsWith("DELETE /api/market-overview/industry/{industryId}/external-reference")),
      ).toBe(false);
    }
  });
});
