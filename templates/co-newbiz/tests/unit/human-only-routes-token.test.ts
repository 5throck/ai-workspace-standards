/**
 * Human decisions, approvals and deletions need a web session. The in-process MCP port refuses
 * HUMAN_ONLY_ROUTES; this proves the REST handlers refuse a personal API token too: every listed
 * route, every DELETE handler, and the routes where only some bodies or row states are a human act.
 * Propose and machine paths stay open to tokens.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const TEST_DB_PATH = testDataPath("test-human-only-routes-token.sqlite");
process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { issueApiToken } = await import("../../db/lib/api-tokens.ts");
const { HUMAN_ONLY_ROUTES } = await import("../../app/web-next/lib/mcp/in-process-port.ts");

const NOW = new Date().toISOString();
const tokens: Record<string, string> = {};

beforeAll(async () => {
  for (const role of ["analyst", "admin"] as const) {
    const userId = `token-${role}`;
    await createUser(db, { userId, role, password: testPassword("human-only-123456"), createdBy: "test", now: NOW });
    approveUser(db, { userId, approvedBy: "test", now: NOW });
    db.run("UPDATE app_user SET must_change_password = 0");
    tokens[role] = issueApiToken(db, { userId, label: "script", scopes: ["read", "write"], now: NOW }).token;
  }
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe.each(HUMAN_ONLY_ROUTES.filter((r) => !r.bodyField).map((r) => ({ ...r, label: `${r.method} ${r.pattern}` })))(
  "$label",
  (rule) => {
    test("a write-scoped API token is refused 403 human_only", async () => {
      const file = rule.pattern.replace(/:(\w+)/g, "[$1]");
      const module = await import(`../../app/web-next/app${file}/route.ts`);
      const params = Object.fromEntries([...rule.pattern.matchAll(/:(\w+)/g)].map((m) => [m[1], "missing"]));
      const token = tokens[rule.pattern.startsWith("/api/admin/") ? "admin" : "analyst"];
      const request = new Request(`http://localhost${rule.pattern.replace(/:\w+/g, "missing")}`, {
        method: rule.method,
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: "{}",
      });
      const res: Response = await module[rule.method](request, { params: Promise.resolve(params) });
      const json = (await res.json()) as { error?: { code?: string } };
      expect(`${res.status} ${json.error?.code}`).toBe("403 human_only");
    });
  },
);

const bearer = (method: string, path: string, body?: unknown, role = "analyst") =>
  new Request(`http://localhost${path}`, {
    method,
    headers: { authorization: `Bearer ${tokens[role]}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const outcome = async (res: Response) => {
  const json = (await res.json()) as { error?: { code?: string } };
  return `${res.status} ${json.error?.code}`;
};

const API_DIR = join(import.meta.dir, "../../app/web-next/app/api");
const DELETE_ROUTES = [...new Bun.Glob("**/route.ts").scanSync(API_DIR)].filter(
  (file) =>
    /export (const|async function) DELETE\b/.test(readFileSync(join(API_DIR, file), "utf8")) &&
    // The MCP endpoint authenticates OAuth access tokens itself; DELETE only ends a protocol session.
    file !== "mcp/route.ts",
);

describe.each(DELETE_ROUTES)("DELETE api/%s", (file) => {
  test("an API token cannot delete", async () => {
    const module = await import(join(API_DIR, file));
    const path = `/api/${file.replace(/\/route\.ts$/, "").replace(/\[\w+\]/g, "missing")}`;
    const params = Object.fromEntries([...file.matchAll(/\[(\w+)\]/g)].map((m) => [m[1], "missing"]));
    const res: Response = await module.DELETE(bearer("DELETE", path), { params: Promise.resolve(params) });
    // 403 human_only from authenticate(), or the route's own earlier cookie-session refusal.
    expect(await outcome(res)).toMatch(/^403 (human_only|session_required)$/);
  });
});

test("a percent-encoded path segment does not slip past the list", async () => {
  const { authenticate } = await import("../../app/web-next/lib/auth.ts");
  const result = authenticate(bearer("POST", "/api/projects/missing/%63lose", {}));
  expect(result.ok).toBe(false);
  if (!result.ok) expect(await outcome(result.response)).toBe("403 human_only");
});

test("propose and machine paths stay open to a token", async () => {
  const { authenticate } = await import("../../app/web-next/lib/auth.ts");
  for (const [method, path] of [
    ["POST", "/api/proposals"],
    ["PUT", "/api/opportunities/x/route-decision/draft"],
    ["POST", "/api/projects/x/business-case"],
    ["POST", "/api/projects/x/business-case/generate"],
    ["POST", "/api/projects/x/waivers"],
    ["POST", "/api/synergy/analyses"],
    ["POST", "/api/our-company/members/x/competitors"],
    ["POST", "/api/market-overview/industry/x/chain-links"],
  ]) {
    expect(authenticate(bearer(method, path, {})).ok).toBe(true);
  }
});
