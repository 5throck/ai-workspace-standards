// @version 1.0.0
/**
 * PUT/GET /api/market-overview/industry/:industryId/external-reference with a
 * reference that states no CAGR (design 2026-12-15-s1-external-cagr-null-precision-design,
 * ADR-0228 D-1/D-2): the PUT stores NULL (not the 0 sentinel) and keeps a stated
 * CAGR at two decimals; the GET view exposes `effective_cagr_pct` / `cagr_basis`
 * (`stated` | `implied` | `none`) so the UI can label an implied value as computed.
 * The validator still requires at least one of CAGR / size (400
 * size_or_cagr_required), and a viewer/unauthorized lookup keeps the existing
 * 403 / 404 semantics.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-external-reference-null-cagr.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;

for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");

const NOW = new Date().toISOString();
const PASSWORDS: Record<string, string> = { ana: testPassword("ana-1234567"), vic: testPassword("vic-1234567") };
let analystCookie: string;
let viewerCookie: string;
let industryId: string;

async function loginCookie(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

const url = (id: string) => `/api/market-overview/industry/${encodeURIComponent(id)}/external-reference`;
const put = (body: Record<string, unknown>, cookie = analystCookie, id = industryId) =>
  nextRequest(url(id), { method: "PUT", headers: { cookie }, body: JSON.stringify(body) });
const get = (cookie = analystCookie, id = industryId) => nextRequest(url(id), { headers: { cookie } });

beforeAll(async () => {
  for (const [userId, role] of [
    ["ana", "analyst"],
    ["vic", "viewer"],
  ] as const) {
    await createUser(db, { userId, role, password: PASSWORDS[userId], createdBy: "test", now: NOW });
    approveUser(db, { userId, approvedBy: "test", now: NOW });
  }
  db.run("UPDATE app_user SET must_change_password = 0");
  analystCookie = await loginCookie("ana", PASSWORDS.ana);
  viewerCookie = await loginCookie("vic", PASSWORDS.vic);
  industryId = `ind-null-cagr-${Math.random().toString(36).slice(2, 8)}`;
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    industryId,
    "99201",
    "무기재 CAGR 테스트 산업",
    "null-cagr-test",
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

type RefBody = { data?: { reference?: Record<string, any> | null } };

describe("external-reference route — a reference without a stated CAGR", () => {
  test("PUT with sizes and no CAGR stores NULL and the GET flags the CAGR as implied", async () => {
    const res = await put({
      source_label: "Hydrogen Market Companies, Size & Trends 2026-2035",
      market_geography: "global",
      target_year: 2035,
      external_size_b: 594.97,
      base_year: 2026,
      base_size_b: 304.73,
    });
    expect(res.status).toBe(201);
    const created = ((await res.json()) as RefBody).data?.reference;
    expect(created?.external_cagr_pct).toBeNull();
    expect(created?.cagr_basis).toBe("implied");
    expect(created?.effective_cagr_pct).toBe(7.72);
    const row = db
      .query("SELECT external_cagr_pct FROM market_external_reference WHERE id = ?")
      .get(created?.id as string) as { external_cagr_pct: number | null };
    expect(row.external_cagr_pct).toBeNull();

    const got = ((await (await get()).json()) as RefBody).data?.reference;
    expect(got?.external_cagr_pct).toBeNull();
    expect(got?.cagr_basis).toBe("implied");
    expect(got?.effective_cagr_pct).toBe(7.72);
  });

  test("PUT with only a target size (no base, no CAGR) is basis none — not stated, never 0", async () => {
    const res = await put({
      source_label: "size only",
      market_geography: "global",
      target_year: 2030,
      external_size_b: 42.5,
    });
    expect(res.status).toBe(201);
    const ref = ((await res.json()) as RefBody).data?.reference;
    expect(ref?.external_cagr_pct).toBeNull();
    expect(ref?.cagr_basis).toBe("none");
    expect(ref?.effective_cagr_pct).toBeNull();
  });

  test("a stated 7.73% survives at two decimals with basis stated", async () => {
    const res = await put({
      source_label: "stated",
      market_geography: "global",
      target_year: 2035,
      external_cagr_pct: 7.73,
    });
    expect(res.status).toBe(201);
    const ref = ((await res.json()) as RefBody).data?.reference;
    expect(ref?.external_cagr_pct).toBe(7.73);
    expect(ref?.cagr_basis).toBe("stated");
    expect(ref?.effective_cagr_pct).toBe(7.73);
  });

  test("neither a CAGR nor a size is still rejected (400 size_or_cagr_required)", async () => {
    const res = await put({ source_label: "empty", market_geography: "global", target_year: 2030 });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error?: { code?: string } }).toMatchObject({
      error: { code: "size_or_cagr_required" },
    });
  });

  test("access: a viewer cannot record (403) and an unknown industry is 404", async () => {
    const forbidden = await put(
      { source_label: "x", market_geography: "global", target_year: 2030, external_cagr_pct: 5 },
      viewerCookie,
    );
    expect(forbidden.status).toBe(403);
    const missing = await get(analystCookie, "ind-does-not-exist");
    expect(missing.status).toBe(404);
  });
});
