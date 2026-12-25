// @version 1.0.0
/**
 * Training wiki API routes (design 2026-12-19-training-demo-scenarios-design
 * §12.5 / PR-7a): GET /api/wiki/training and
 * GET /api/wiki/training/[locale]/[...slug]. Authentication matches the wiki
 * read routes (authenticate first; viewer role may read), lookups are key-set
 * only and unknown locale/slug/malformed input is a 404 envelope.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-training-wiki-api.sqlite");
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
const req = (path: string, init?: RequestInit) => nextRequest(path, init);

let viewerCookie = "";
let readToken = "";

async function loginCookie(userId: string, password: string): Promise<string> {
  const res = await req("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

beforeAll(async () => {
  await createUser(db, {
    userId: "trn-viewer",
    role: "viewer",
    password: testPassword("trn-123456"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "trn-viewer", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  viewerCookie = await loginCookie("trn-viewer", testPassword("trn-123456"));
  const tokenRes = await req("/api/tokens", {
    method: "POST",
    headers: { cookie: viewerCookie },
    body: JSON.stringify({ label: "training-wiki-read", scopes: ["read"] }),
  });
  readToken = (await tokenRes.json()).data.token as string;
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

describe("training wiki API authentication", () => {
  const SURFACES = ["/api/wiki/training", "/api/wiki/training/ko/setup", "/api/wiki/training/en/scenarios/brownfield"];

  for (const path of SURFACES) {
    test(`${path}: unauthenticated -> 401 unauthorized`, async () => {
      const res = await req(path);
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe("unauthorized");
    });
  }

  test("viewer session and read-scoped Bearer token read the same index/page", async () => {
    const cookieIndex = await req("/api/wiki/training", { headers: { cookie: viewerCookie } });
    expect(cookieIndex.status).toBe(200);
    const bearerIndex = await req("/api/wiki/training", { headers: { authorization: `Bearer ${readToken}` } });
    expect(bearerIndex.status).toBe(200);
    expect((await bearerIndex.json()).data.locales).toEqual(["ko", "en", "ja"]);

    const page = await req("/api/wiki/training/ja/guidelines", { headers: { cookie: viewerCookie } });
    expect(page.status).toBe(200);
    expect((await page.json()).data.locale).toBe("ja");
  });
});

describe("training wiki API index and page lookups", () => {
  test("GET /api/wiki/training returns locales and flat page summaries", async () => {
    const res = await req("/api/wiki/training", { headers: { cookie: viewerCookie } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.error).toBeNull();
    expect(body.data.locales).toEqual(["ko", "en", "ja"]);
    expect(body.meta.count).toBe(body.data.pages.length);
    const keys = body.data.pages.map((p: { locale: string; slug: string }) => `${p.locale}/${p.slug}`);
    expect(keys).toEqual(
      [...keys].sort((a: string, b: string) => {
        const localeOrder = ["ko", "en", "ja"];
        const [la, sa] = a.split("/");
        const [lb, sb] = b.split("/");
        return localeOrder.indexOf(la) - localeOrder.indexOf(lb) || (sa < sb ? -1 : sa > sb ? 1 : 0);
      }),
    );
    for (const expected of [
      "ko/readme",
      "en/readme",
      "ja/readme",
      "ko/setup",
      "en/guidelines",
      "ja/scenarios/brownfield",
      "ko/scenarios/greenfield",
      "en/overview",
    ]) {
      expect(keys).toContain(expected);
    }
  });

  test("GET /api/wiki/training/[locale]/[...slug] returns page content without frontmatter/H1", async () => {
    const res = await req("/api/wiki/training/ko/setup", { headers: { cookie: viewerCookie } });
    expect(res.status).toBe(200);
    const page = (await res.json()).data;
    expect(page.locale).toBe("ko");
    expect(page.slug).toBe("setup");
    expect(page.title.length).toBeGreaterThan(0);
    expect(page.doc_type).toBe("training-setup");
    expect(page.body).not.toMatch(/^---\n/);
    expect(page.body).not.toMatch(/^#\s+/);
    expect(page.body).toContain("(/wiki/training/ko/guidelines)");
  });

  test("catch-all slug resolves scenarios/brownfield and encoded segments safely", async () => {
    const nested = await req("/api/wiki/training/en/scenarios/brownfield", { headers: { cookie: viewerCookie } });
    expect(nested.status).toBe(200);
    expect((await nested.json()).data.slug).toBe("scenarios/brownfield");

    const encodedPath = await req("/api/wiki/training/en/scenarios%2Fbrownfield", {
      headers: { cookie: viewerCookie },
    });
    expect(encodedPath.status).toBe(200);
    expect((await encodedPath.json()).data.slug).toBe("scenarios/brownfield");

    const encodedLocale = await req("/api/wiki/training/%6Bo/setup", { headers: { cookie: viewerCookie } });
    expect(encodedLocale.status).toBe(200);
    expect((await encodedLocale.json()).data.locale).toBe("ko");

    const doubleEncoded = await req("/api/wiki/training/ko/%2573etup", { headers: { cookie: viewerCookie } });
    expect(doubleEncoded.status).toBe(200);
    expect((await doubleEncoded.json()).data.slug).toBe("setup");
  });

  test("unknown locale/slug, malformed encoding and prototype names are 404 not_found", async () => {
    for (const path of [
      "/api/wiki/training/fr/setup",
      "/api/wiki/training/ko/missing",
      "/api/wiki/training/ko/scenarios/missing",
      "/api/wiki/training/ko/%25zz",
      "/api/wiki/training/%25zz/setup",
      "/api/wiki/training/ko/__proto__",
      "/api/wiki/training/__proto__/setup",
      "/api/wiki/training/ko/constructor",
      "/api/wiki/training/ko/hasOwnProperty",
    ]) {
      const res = await req(path, { headers: { cookie: viewerCookie } });
      expect(res.status, path).toBe(404);
      expect((await res.json()).error.code, path).toBe("not_found");
    }
  });
});
