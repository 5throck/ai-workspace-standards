/**
 * Routes where only some bodies or row states are a human act: a personal API token is refused
 * that part, nothing is written, and the web session still performs it.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-human-only-conditional-token.sqlite");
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
const { seedReadyProject, NOW } = await import("./_gate-integrity-support.ts");

const ANALYST = "conditional-analyst";
let token = "";
let projectId = "";
let oppId = "";

beforeAll(async () => {
  const password = testPassword("conditional-123456");
  await createUser(db, { userId: ANALYST, role: "analyst", password, createdBy: "test", now: NOW });
  approveUser(db, { userId: ANALYST, approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  token = issueApiToken(db, { userId: ANALYST, label: "script", scopes: ["read", "write"], now: NOW }).token;
  ({ projectId, oppId } = seedReadyProject(db, ANALYST));
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

const send = (path: string, body: unknown) =>
  nextRequest(path, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
const code = async (res: Response) => ((await res.json()) as { error?: { code?: string } }).error?.code;

describe("body-conditional human acts refuse an API token", () => {
  test.each([
    ["four-axis completion", () => `/api/projects/${projectId}/deal-structure`, { action: "complete_four_axis" }],
    [
      "accepting calibration proposals",
      () => "/api/market-overview/industry/x/calibration-cycle",
      { acceptProposals: true },
    ],
    [
      "approving a proposed chain link",
      () => "/api/market-overview/industry/x/chain-links",
      { approved_proposal: true },
    ],
    ["deciding a grade adjustment", () => "/api/portfolio/backtest/proposals", { action: "approve" }],
    ["recording an IC review step", () => `/api/projects/${projectId}/ic-review-steps`, { action: "record" }],
  ])("%s", async (_name, path, body) => {
    const res = await send(path(), body);
    expect(res.status).toBe(403);
    expect(await code(res)).toBe("human_only");
  });

  test("filing a grade adjustment proposal stays open to the token", async () => {
    const res = await send("/api/portfolio/backtest/proposals", { action: "propose" });
    expect(await code(res)).not.toBe("human_only");
  });
});

describe("excluding a candidate", () => {
  const seedTarget = (id: string, status: string) =>
    db.run(
      "INSERT INTO brownfield_target (id, opportunity_id, company_name, status, created_at, updated_at) VALUES (?,?,?,?,?,?)",
      [id, oppId, `Candidate ${id}`, status, NOW, NOW],
    );
  const statusOf = (id: string) =>
    (db.query("SELECT status FROM brownfield_target WHERE id = ?").get(id) as { status: string }).status;

  test("a token cannot remove a candidate a person put on the Short List", async () => {
    seedTarget("bt-short", "shortlisted");
    const res = await send(`/api/brownfield/${oppId}/targets/bt-short/exclude`, { reason: "out of scope" });
    expect(res.status).toBe(403);
    expect(await code(res)).toBe("human_only");
    expect(statusOf("bt-short")).toBe("shortlisted");
  });
});
