import { test, expect, beforeAll, afterAll } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { testDataPath } from "../helpers/test-data-path.ts";
const path = testDataPath("test-s1-proposal-alignment.sqlite");
process.env.CO_NEWBIZ_DB_PATH = path;
for (const suffix of ["", "-wal", "-shm"]) if (existsSync(path + suffix)) rmSync(path + suffix);
const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(path);
const db = getDb(path);
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const now = new Date().toISOString();
let cookie = "";
beforeAll(async () => {
  await createUser(db, {
    userId: "s1-alignment",
    role: "analyst",
    password: "test-password-123",
    createdBy: "test",
    now,
  });
  approveUser(db, { userId: "s1-alignment", approvedBy: "test", now });
  db.run("UPDATE app_user SET must_change_password = 0");
  const login = await nextRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId: "s1-alignment", password: "test-password-123" }),
  });
  cookie = (login.headers.getSetCookie()[0] ?? "").split(";")[0];
  for (const [id, name] of [
    ["align-self", "대상"],
    ["align-old", "과거 산업"],
    ["align-new", "현재 산업"],
  ])
    db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
      id,
      id,
      name,
      id,
      now,
    ]);
  for (const id of ["align-old-analysis", "align-new-analysis"])
    db.run("INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?,?,?,?,?)", [
      id,
      "align-self",
      "completed",
      "s1-alignment",
      now,
    ]);
  for (const [id, aid, ver, name, rel] of [
    ["align-v9", "align-old-analysis", 9, "과거 산업", "후방"],
    ["align-v1", "align-new-analysis", 1, "현재 산업", "전방"],
  ] as const)
    db.run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [
        id,
        aid,
        ver,
        JSON.stringify({
          matrix: {
            primarySource: {
              label: "Verified web source",
              url: "https://example.com/verified",
              origin: "pool",
              raw: { sizeB: 10, year: 2026, sourceType: "generic_web" },
            },
            chainDirection: { relatedIndustries: [{ name, relation: rel }] },
          },
        }),
        "s1-alignment",
        now,
      ],
    );
});
afterAll(() => {
  resetDb();
  for (const suffix of ["", "-wal", "-shm"]) if (existsSync(path + suffix)) rmSync(path + suffix);
});
const url = "/api/market-overview/industry/align-self";
test("selected analysis version controls proposals and read does not write", async () => {
  const before = (db.query("SELECT count(*) AS n FROM proxy_link").get() as { n: number }).n;
  const response = await nextRequest(`${url}?analysisId=align-new-analysis&versionNo=1`, { headers: { cookie } });
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.data.proposalContext).toEqual({
    analysisId: "align-new-analysis",
    versionNo: 1,
    industryId: "align-self",
  });
  expect(body.data.proposals).toEqual([
    expect.objectContaining({ name: "현재 산업", industry_id: "align-new", relation: "전방", key: 0 }),
  ]);
  expect((db.query("SELECT count(*) AS n FROM proxy_link").get() as { n: number }).n).toBe(before);
  const invalid = await nextRequest(`${url}?analysisId=align-new-analysis&versionNo=9`, { headers: { cookie } });
  expect(invalid.status).toBe(400);
});
test("approval rejects stale versions and guessed candidates without writes", async () => {
  const post = (body: object) =>
    nextRequest(`${url}/chain-links`, { method: "POST", headers: { cookie }, body: JSON.stringify(body) });
  const base = {
    approved_proposal: true,
    analysisId: "align-new-analysis",
    versionNo: 1,
    candidateKey: 0,
    industry_id: "align-new",
    relation: "전방",
    evidence_ref: "test",
  };
  expect((await post({ ...base, industry_id: "align-old" })).status).toBe(400);
  db.run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
    [
      "align-v2",
      "align-new-analysis",
      2,
      JSON.stringify({
        matrix: {
          primarySource: {
            label: "Verified web source",
            url: "https://example.com/verified",
            origin: "pool",
            raw: { sizeB: 10, year: 2026, sourceType: "generic_web" },
          },
          chainDirection: { relatedIndustries: [] },
        },
      }),
      "s1-alignment",
      now,
    ],
  );
  expect((await post(base)).status).toBe(400);
  expect(
    (
      db
        .query("SELECT count(*) AS n FROM proxy_link WHERE from_industry_id = ? OR to_industry_id = ?")
        .get("align-self", "align-self") as { n: number }
    ).n,
  ).toBe(0);
});
test("current verified candidate can be approved without modifying analysis", async () => {
  const response = await nextRequest(`${url}/chain-links`, {
    method: "POST",
    headers: { cookie },
    body: JSON.stringify({
      approved_proposal: true,
      analysisId: "align-old-analysis",
      versionNo: 9,
      candidateKey: 0,
      industry_id: "align-old",
      relation: "후방",
      evidence_ref: "test",
    }),
  });
  expect(response.status).toBe(201);
  const link = db
    .query(
      "SELECT from_industry_id, to_industry_id, relation, source FROM proxy_link WHERE from_industry_id = ? AND to_industry_id = ?",
    )
    .get("align-old", "align-self");
  expect(link).toMatchObject({ relation: "후방", source: "approved" });
  expect(
    (
      db.query("SELECT COUNT(*) AS n FROM market_sizing_version WHERE analysis_id = ?").get("align-old-analysis") as {
        n: number;
      }
    ).n,
  ).toBe(1);
});
test("active link relation is interpreted from the reverse endpoint", async () => {
  db.run("INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?,?,?,?,?)", [
    "align-reverse",
    "align-old",
    "completed",
    "s1-alignment",
    now,
  ]);
  db.run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
    [
      "align-reverse-v1",
      "align-reverse",
      1,
      JSON.stringify({
        matrix: {
          primarySource: {
            label: "Verified web source",
            url: "https://example.com/verified",
            origin: "pool",
            raw: { sizeB: 10, year: 2026, sourceType: "generic_web" },
          },
          chainDirection: { relatedIndustries: [{ name: "대상", relation: "전방" }] },
        },
      }),
      "s1-alignment",
      now,
    ],
  );
  const response = await nextRequest("/api/market-overview/industry/align-old?analysisId=align-reverse&versionNo=1", {
    headers: { cookie },
  });
  const body = await response.json();
  expect(response.status).toBe(200);
  expect(body.data.proposals).toHaveLength(0);
  expect(body.data.unmatchedProposals).toHaveLength(0);
});
