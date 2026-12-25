// @version 1.0.0
/**
 * Admin source-domain registry API (migration 0223): GET list/filters,
 * POST create, PATCH update/deactivate, GET candidates — against the real
 * Route Handlers via nextRequest() on a scratch SQLite, plus admin-only auth,
 * validation/duplicate status codes and audit rows.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TMP = mkdtempSync(join(tmpdir(), "admin-source-domains-api-"));
const TEST_DB_PATH = join(TMP, "admin-source-domains.sqlite");
process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { ulid } = await import("../../db/lib/ulid.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");

const NOW = new Date().toISOString();
const BASE = "/api/admin/source-domains";

let adminCookie: string;
let analystCookie: string;
let viewerCookie: string;
let adminUserId: string;

async function loginCookie(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  expect(res.status).toBe(200);
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

const jsonOf = async (res: Response) => await res.json();
async function errCode(res: Response): Promise<string | undefined> {
  const body = (await res
    .clone()
    .json()
    .catch(() => null)) as { error?: { code?: string } } | null;
  return body?.error?.code;
}
const get = (path: string, cookie?: string) => nextRequest(path, cookie ? { headers: { cookie } } : undefined);
const send = (method: string, path: string, cookie: string | null, payload: unknown) =>
  nextRequest(path, {
    method,
    headers: cookie ? { cookie } : {},
    ...(payload === undefined ? {} : { body: typeof payload === "string" ? payload : JSON.stringify(payload) }),
  });
const auditRows = (action: string, target: string) =>
  db
    .query("SELECT actor_user_id AS actor, action, target FROM audit_log WHERE action = ? AND target = ?")
    .all(action, target) as Array<{
    actor: string;
    action: string;
    target: string;
  }>;

beforeAll(async () => {
  adminUserId = "sdadmin";
  for (const [userId, role, password] of [
    [adminUserId, "admin", testPassword("sdadmin-123")],
    ["sdanalyst", "analyst", testPassword("sdanalyst-1")],
    ["sdviewer", "viewer", testPassword("sdviewer-1")],
  ] as const) {
    await createUser(db, { userId, role, password, createdBy: "test", now: NOW });
    approveUser(db, { userId, approvedBy: "test", now: NOW });
  }
  db.run("UPDATE app_user SET must_change_password = 0 WHERE user_id IN ('sdadmin','sdanalyst','sdviewer')");
  adminCookie = await loginCookie(adminUserId, testPassword("sdadmin-123"));
  analystCookie = await loginCookie("sdanalyst", testPassword("sdanalyst-1"));
  viewerCookie = await loginCookie("sdviewer", testPassword("sdviewer-1"));
});

afterAll(() => {
  resetDb();
  rmSync(TMP, { recursive: true, force: true });
});

describe("access control (admin-only)", () => {
  test("unauthenticated requests are 401 across the surface", async () => {
    expect((await get(BASE)).status).toBe(401);
    expect((await get(`${BASE}/candidates`)).status).toBe(401);
    expect((await send("POST", BASE, null, {})).status).toBe(401);
    expect((await send("PATCH", `${BASE}/kdi`, null, { active: false })).status).toBe(401);
  });

  test("analyst and viewer are 403 admin_required", async () => {
    for (const cookie of [analystCookie, viewerCookie]) {
      const list = await get(BASE, cookie);
      expect(list.status).toBe(403);
      expect(await errCode(list)).toBe("admin_required");
      expect((await get(`${BASE}/candidates`, cookie)).status).toBe(403);
      expect((await send("POST", BASE, cookie, {})).status).toBe(403);
      expect((await send("PATCH", `${BASE}/kdi`, cookie, { active: false })).status).toBe(403);
    }
  });
});

describe("GET /api/admin/source-domains", () => {
  test("lists all seeded entries with categories and category metadata", async () => {
    const res = await get(BASE, adminCookie);
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    const data = body.data;
    expect(data.total).toBe(101);
    expect(data.items).toHaveLength(101);
    expect(data.categories).toContain("financial_disclosure");
    expect(data.categories).toHaveLength(8);
    expect(data.category_meta.financial_disclosure).toEqual({
      label_ko: "재무공시·공식 기업정보",
      label_en: "Financial disclosure & official company records",
      credibility_tier: 1,
    });
    const item = data.items.find((i: { id: string }) => i.id === "kdi");
    expect(Object.keys(item).sort()).toEqual(
      [
        "id",
        "name_ko",
        "name_en",
        "site_url",
        "domains",
        "category",
        "markets",
        "priority",
        "active",
        "source",
        "notes",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at",
      ].sort(),
    );
    expect(item).toMatchObject({
      id: "kdi",
      domains: ["kdi.re.kr"],
      active: true,
      source: "seed",
      category: "research_institute",
    });
  });

  test("supports q/category/market/active/limit/offset filters and rejects bad filters", async () => {
    const byCat = await jsonOf(await get(`${BASE}?category=financial_disclosure`, adminCookie));
    expect(byCat.data.total).toBe(27);
    expect(byCat.data.items.every((i: { category: string }) => i.category === "financial_disclosure")).toBe(true);

    const byQ = await jsonOf(await get(`${BASE}?q=dart`, adminCookie));
    expect(byQ.data.items.map((i: { id: string }) => i.id)).toContain("korea-dart");

    const byMarket = await jsonOf(await get(`${BASE}?market=domestic`, adminCookie));
    expect(byMarket.data.items.every((i: { markets: string[] }) => i.markets.includes("domestic"))).toBe(true);

    const paged = await jsonOf(await get(`${BASE}?limit=2&offset=1`, adminCookie));
    expect(paged.data.items).toHaveLength(2);
    expect(paged.data.total).toBe(101);

    expect((await get(`${BASE}?active=maybe`, adminCookie)).status).toBe(400);
    expect((await get(`${BASE}?limit=abc`, adminCookie)).status).toBe(400);
    expect((await get(`${BASE}?category=bogus`, adminCookie)).status).toBe(400);
    expect((await get(`${BASE}?market=bogus`, adminCookie)).status).toBe(400);
  });
});

describe("POST /api/admin/source-domains", () => {
  test("creates an entry, returns 201 {item}, persists and audits s1_source_domain.create", async () => {
    const res = await send("POST", BASE, adminCookie, {
      id: "admin-created",
      name_ko: "관리자 신규",
      name_en: "Admin Created",
      site_url: "https://admin-created.com",
      domains: ["admin-created.com"],
      category: "market_research",
      markets: ["global"],
      priority: 1,
      notes: "created via API",
    });
    expect(res.status).toBe(201);
    const data = (await jsonOf(res)).data;
    expect(data.item).toMatchObject({
      id: "admin-created",
      name_ko: "관리자 신규",
      name_en: "Admin Created",
      site_url: "https://admin-created.com",
      domains: ["admin-created.com"],
      category: "market_research",
      markets: ["global"],
      priority: 1,
      active: true,
      source: "admin",
      notes: "created via API",
      created_by: adminUserId,
      updated_by: adminUserId,
    });
    expect(typeof data.item.created_at).toBe("string");
    expect(auditRows("s1_source_domain.create", "admin-created")).toHaveLength(1);
    expect(auditRows("s1_source_domain.create", "admin-created")[0].actor).toBe(adminUserId);
    const list = await jsonOf(await get(`${BASE}?q=admin-created`, adminCookie));
    expect(list.data.total).toBe(1);
  });

  test("duplicate/invalid body responses: 409/422/400", async () => {
    const dupId = await send("POST", BASE, adminCookie, {
      id: "admin-created",
      name_ko: "x",
      name_en: "x",
      domains: ["another-domain.com"],
      category: "generic_web",
    });
    expect(dupId.status).toBe(409);
    expect(await errCode(dupId)).toBe("source_domain_id_exists");

    const dupDomain = await send("POST", BASE, adminCookie, {
      id: "duplicate-domain-entry",
      name_ko: "x",
      name_en: "x",
      domains: ["kdi.re.kr"],
      category: "generic_web",
    });
    expect(dupDomain.status).toBe(409);
    expect(await errCode(dupDomain)).toBe("source_domain_duplicate_domain");

    const invalid = await send("POST", BASE, adminCookie, {
      id: "invalid-entry",
      name_ko: "x",
      name_en: "x",
      domains: ["not a host"],
      category: "generic_web",
    });
    expect(invalid.status).toBe(422);
    expect(await errCode(invalid)).toBe("invalid_source_domain");
    const invalidBody = await jsonOf(invalid);
    expect(invalidBody.error.details.errors.length).toBeGreaterThan(0);

    const badUrl = await send("POST", BASE, adminCookie, {
      id: "bad-url-entry",
      name_ko: "x",
      name_en: "x",
      domains: ["bad-url-entry.com"],
      category: "generic_web",
      site_url: "javascript:alert(1)",
    });
    expect(badUrl.status).toBe(422);

    const unknown = await send("POST", BASE, adminCookie, {
      id: "unknown-field-entry",
      name_ko: "x",
      name_en: "x",
      domains: ["unknown-field-entry.com"],
      category: "generic_web",
      unexpected: true,
    });
    expect(unknown.status).toBe(400);
    expect(await errCode(unknown)).toBe("invalid_request");

    expect((await send("POST", BASE, adminCookie, "not json")).status).toBe(400);
    expect((await send("POST", BASE, adminCookie, [1, 2])).status).toBe(400);
  });
});

describe("PATCH /api/admin/source-domains/[id]", () => {
  test("updates fields and audits changed field names only", async () => {
    const res = await send("PATCH", `${BASE}/admin-created`, adminCookie, {
      priority: 2,
      notes: "revised note",
      site_url: "https://www.admin-created.com/new",
    });
    expect(res.status).toBe(200);
    const item = (await jsonOf(res)).data.item;
    expect(item).toMatchObject({
      id: "admin-created",
      priority: 2,
      notes: "revised note",
      site_url: "https://www.admin-created.com/new",
      updated_by: adminUserId,
    });
    const audits = db
      .query("SELECT target FROM audit_log WHERE action = 's1_source_domain.update' AND target LIKE ?")
      .all("admin-created:%") as Array<{ target: string }>;
    expect(audits).toHaveLength(1);
    expect(audits[0].target).toContain("priority");
    expect(audits[0].target).toContain("notes");
    expect(audits[0].target).toContain("site_url");
    expect(audits[0].target).not.toContain("revised note");
  });

  test("soft-deactivates via active=false and reactivates via active=true", async () => {
    const off = await send("PATCH", `${BASE}/kdi`, adminCookie, { active: false });
    expect(off.status).toBe(200);
    expect((await jsonOf(off)).data.item.active).toBe(false);
    const inactive = await jsonOf(await get(`${BASE}?active=false`, adminCookie));
    expect(inactive.data.items.map((i: { id: string }) => i.id)).toContain("kdi");
    const active = await jsonOf(await get(`${BASE}?active=true`, adminCookie));
    expect(active.data.items.map((i: { id: string }) => i.id)).not.toContain("kdi");
    const auditTargets = db
      .query("SELECT target FROM audit_log WHERE action = 's1_source_domain.update' AND target LIKE 'kdi:%'")
      .all() as Array<{ target: string }>;
    expect(auditTargets.some((r) => r.target.includes("active"))).toBe(true);

    const on = await send("PATCH", `${BASE}/kdi`, adminCookie, { active: true });
    expect(on.status).toBe(200);
    expect((await jsonOf(on)).data.item.active).toBe(true);
  });

  test("404 unknown, 400 malformed/empty/unknown fields, 422 invalid, 409 duplicate domain", async () => {
    const missing = await send("PATCH", `${BASE}/does-not-exist`, adminCookie, { active: false });
    expect(missing.status).toBe(404);
    expect(await errCode(missing)).toBe("not_found");

    expect((await send("PATCH", `${BASE}/kdi`, adminCookie, {})).status).toBe(400);
    expect((await send("PATCH", `${BASE}/kdi`, adminCookie, { id: "new-id" })).status).toBe(400);
    expect((await send("PATCH", `${BASE}/kdi`, adminCookie, "not json")).status).toBe(400);

    const invalid = await send("PATCH", `${BASE}/kdi`, adminCookie, { category: "bogus" });
    expect(invalid.status).toBe(422);
    expect(await errCode(invalid)).toBe("invalid_source_domain");

    const dup = await send("PATCH", `${BASE}/kdi`, adminCookie, { domains: ["kiet.re.kr"] });
    expect(dup.status).toBe(409);
    expect(await errCode(dup)).toBe("source_domain_duplicate_domain");
  });
});

describe("GET /api/admin/source-domains/candidates", () => {
  test("suggests unregistered external-reference domains with metadata", async () => {
    const indId = `ind-${ulid()}`;
    db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
      indId,
      `K${indId.slice(-6)}`,
      "시험 산업",
      "Test Industry",
      NOW,
    ]);
    const insertRef = (id: string, url: string, label: string, createdAt: string) => {
      db.run(
        `INSERT INTO market_external_reference
          (id, industry_id, version_no, source_label, source_url, target_year, external_cagr_pct, external_size_b,
           captured_from, created_by, created_at, market_geography, base_year, base_size_b)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, indId, 1, label, url, 2030, 5.0, 12.3, "user", "test", createdAt, "global", 2026, 12.3],
      );
    };
    insertRef(`mer-${ulid()}`, "https://www.candidate-research.com/report", "Candidate Research", NOW);
    insertRef(`mer-${ulid()}`, "https://www.gminsights.com/report", "Global Market Insights", NOW);

    const res = await get(`${BASE}/candidates`, adminCookie);
    expect(res.status).toBe(200);
    const candidates = (await jsonOf(res)).data.candidates;
    const domains = candidates.map((c: { domain: string }) => c.domain);
    expect(domains).toContain("candidate-research.com");
    expect(domains).not.toContain("gminsights.com");
    const cand = candidates.find((c: { domain: string }) => c.domain === "candidate-research.com");
    expect(cand).toMatchObject({
      domain: "candidate-research.com",
      sample_url: "https://www.candidate-research.com/report",
      source_label: "Candidate Research",
      count: 1,
      suggested_category: "market_research",
      suggested_markets: ["global"],
    });
    expect(typeof cand.last_seen_at).toBe("string");
  });
});
