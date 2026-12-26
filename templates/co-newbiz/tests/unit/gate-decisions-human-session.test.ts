/**
 * A gate verdict is a human act: both gate-decisions POST routes accept a web
 * session only. A personal API token (any scope), and the in-process MCP
 * principal, answer 403 human_only and record nothing.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-gate-decisions-human-session.sqlite");
process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { issueApiToken } = await import("../../db/lib/api-tokens.ts");
const { runAsPrincipal } = await import("../../app/web-next/lib/mcp/principal-context.ts");
const { seedReadyProject, NOW, GENUINE } = await import("./_gate-integrity-support.ts");

const ANALYST = "human-session-analyst";
let cookie = "";
let token = "";
let projectId = "";
let oppId = "";

beforeAll(async () => {
  const password = testPassword("human-session-123456");
  await createUser(db, { userId: ANALYST, role: "analyst", password, createdBy: "test", now: NOW });
  approveUser(db, { userId: ANALYST, approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  const res = await nextRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId: ANALYST, password }),
  });
  cookie = (res.headers.getSetCookie()[0] ?? "").split(";")[0];
  token = issueApiToken(db, { userId: ANALYST, label: "script", scopes: ["read", "write"], now: NOW }).token;
  ({ projectId, oppId } = seedReadyProject(db, ANALYST));
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

const count = (entityType: string, entityId: string) =>
  (
    db
      .query("SELECT COUNT(*) AS c FROM gate_decision WHERE entity_type = ? AND entity_id = ?")
      .get(entityType, entityId) as { c: number }
  ).c;

const CASES = [
  { name: "project", type: "project", gate: "fs", id: () => projectId, base: "projects" },
  { name: "opportunity", type: "opportunity", gate: "screening", id: () => oppId, base: "opportunities" },
] as const;

describe.each(CASES)("POST /api/$base/[id]/gate-decisions - human session only", (c) => {
  const path = () => `/api/${c.base}/${c.id()}/gate-decisions`;
  const body = () =>
    JSON.stringify({ gate: c.gate, decision: "hold", rationale: GENUINE, missing_artifacts: ["pending item"] });

  async function expectRefused(res: Response, before: number) {
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("human_only");
    expect(count(c.type, c.id())).toBe(before);
  }

  test("a write-scoped bearer token is refused and nothing is recorded", async () => {
    const before = count(c.type, c.id());
    const res = await nextRequest(path(), {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: body(),
    });
    await expectRefused(res, before);
  });

  test("the delegated MCP principal is refused and nothing is recorded", async () => {
    const before = count(c.type, c.id());
    const res = await runAsPrincipal(
      {
        userId: ANALYST,
        role: "analyst",
        scopes: ["read", "write"],
        mustChangePassword: false,
        tokenId: "t",
        clientId: "c",
      },
      () => nextRequest(path(), { method: "POST", body: body() }),
    );
    await expectRefused(res, before);
  });

  test("the web session records the decision (201)", async () => {
    const before = count(c.type, c.id());
    const res = await nextRequest(path(), { method: "POST", headers: { cookie }, body: body() });
    expect(res.status).toBe(201);
    expect(count(c.type, c.id())).toBe(before + 1);
  });
});
