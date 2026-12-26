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

describe("creating or editing a record cannot reach a guarded decision", () => {
  let cookie = "";
  beforeAll(async () => {
    const res = await nextRequest("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ userId: ANALYST, password: testPassword("conditional-123456") }),
    });
    cookie = (res.headers.getSetCookie()[0] ?? "").split(";")[0] ?? "";
  });
  const as = (who: "token" | "session", method: string, path: string, body: unknown) =>
    nextRequest(path, {
      method,
      headers: who === "token" ? { authorization: `Bearer ${token}` } : { cookie, origin: "http://localhost" },
      body: JSON.stringify(body),
    });
  const refused = async (res: Response) => {
    expect(res.status).toBe(403);
    expect(await code(res)).toBe("human_only");
  };
  const count = (sql: string, ...args: string[]) => (db.query(sql).get(...args) as { n: number }).n;

  test("creating an opportunity as selected", async () => {
    const byName = "SELECT COUNT(*) AS n FROM opportunity WHERE name = ?";
    await refused(await as("token", "POST", "/api/opportunities", { name: "sel-probe", status: "selected" }));
    expect(count(byName, "sel-probe")).toBe(0);
    expect((await as("token", "POST", "/api/opportunities", { name: "open-probe" })).status).toBe(201);
    expect((await as("session", "POST", "/api/opportunities", { name: "sel-probe", status: "selected" })).status).toBe(
      201,
    );
  });

  test.each([
    ["opportunity-keyed", "bt-id-a", (id: string) => `/api/brownfield/${oppId}/targets/${id}`],
    ["target-keyed", "bt-id-b", (id: string) => `/api/brownfield/targets/${id}`],
  ])("replacing a Short List candidate's identity (%s route)", async (_name, id, path) => {
    db.run(
      "INSERT INTO brownfield_target (id, opportunity_id, company_name, status, created_at, updated_at) VALUES (?,?,?,?,?,?)",
      [id, oppId, `Listed ${id}`, "shortlisted", NOW, NOW],
    );
    const row = () =>
      db.query("SELECT company_name, dart_corp_code FROM brownfield_target WHERE id = ?").get(id) as {
        company_name: string;
        dart_corp_code: string | null;
      };
    await refused(await as("token", "PATCH", path(id), { company_name: "Someone Else" }));
    await refused(await as("token", "PATCH", path(id), { dart_corp_code: "00000001" }));
    expect(row()).toEqual({ company_name: `Listed ${id}`, dart_corp_code: null });
    const note = await as("token", "PATCH", path(id), { company_name: `Listed ${id}`, universe_note: "note" });
    expect(note.status).toBe(200);
    expect((await as("session", "PATCH", path(id), { company_name: `Renamed ${id}` })).status).toBe(200);
    expect(row().company_name).toBe(`Renamed ${id}`);
  });

  test("registering a partner past sourcing", async () => {
    const path = `/api/projects/${projectId}/partners`;
    const base = { name: "Partner probe", partner_type: "jv" };
    await refused(await as("token", "POST", path, { ...base, status: "signed" }));
    await refused(await as("token", "POST", path, { ...base, nda_signed: true }));
    expect(count("SELECT COUNT(*) AS n FROM partner_candidate WHERE name = ?", base.name)).toBe(0);
    expect((await as("token", "POST", path, base)).status).toBe(201);
    expect((await as("session", "POST", path, { ...base, name: "Partner signed", status: "signed" })).status).toBe(201);
  });

  test("registering an excluded competitor again", async () => {
    db.run("INSERT INTO md_company (id, name_ko, created_at) VALUES (?,?,?)", ["co-subject", "Subject", NOW]);
    const path = "/api/companies/co-subject/competitors";
    expect((await as("token", "POST", path, { name: "Rival" })).status).toBe(201);
    db.run("UPDATE company_competitor SET status = 'excluded' WHERE name = 'Rival'");
    await refused(await as("token", "POST", path, { name: "Rival" }));
    expect((await as("session", "POST", path, { name: "Rival" })).status).toBe(201);
  });
});
