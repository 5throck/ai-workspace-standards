import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = mkdtempSync(join(tmpdir(), "co-newbiz-supporting-source-"));
const databasePath = join(directory, "test.sqlite");
const previousPath = process.env.CO_NEWBIZ_DB_PATH;
process.env.CO_NEWBIZ_DB_PATH = databasePath;
const { getDb, resetDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { InProcessRestPort } = await import("../../app/web-next/lib/mcp/in-process-port.ts");
const { callTool } = await import("../../mcp/co-newbiz/registry.ts");
const { appendExternalReference, resolveExternalReference } = await import(
  "../../app/web-next/lib/market-calibration.ts"
);
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
resetDb();
runMigrations(databasePath);
const db = getDb(databasePath);

afterAll(() => {
  resetDb();
  if (previousPath === undefined) delete process.env.CO_NEWBIZ_DB_PATH;
  else process.env.CO_NEWBIZ_DB_PATH = previousPath;
  rmSync(directory, { recursive: true, force: true });
});

const timestamp = "2026-12-16T00:00:00.000Z";
const viewer = "evidence-viewer";
const analyst = "evidence-analyst";

function invoke(userId: string, role: string, tool: string, args: Record<string, unknown>) {
  const scopes = ["read", "write", "propose"] as const;
  const port = new InProcessRestPort({ userId, role, scopes, mustChangePassword: false, tokenId: "t", clientId: "c" });
  return callTool("http", { port, scopes: [...scopes] }, tool, args) as Promise<{
    data?: { source?: { id: string }; created?: boolean; sources?: { source_label: string }[] };
    error?: { code?: string };
  }>;
}

test("MCP adds audited evidence without changing active sizing data", async () => {
  for (const [userId, role] of [
    [analyst, "analyst"],
    [viewer, "viewer"],
  ] as const) {
    await createUser(db, { userId, role, password: "test-only-evidence-password", createdBy: "test", now: timestamp });
    approveUser(db, { userId, approvedBy: "test", now: timestamp });
  }
  db.run("UPDATE app_user SET must_change_password = 0 WHERE user_id IN (?, ?)", [analyst, viewer]);
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    "industry",
    "99201",
    "Supporting source test",
    "Supporting source test",
    timestamp,
  ]);
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?, ?, ?, ?, ?)",
    ["analysis", "industry", "completed", analyst, timestamp],
  );
  db.run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ["v11", "analysis", 11, '{"frozen":true}', analyst, timestamp],
  );
  const active = appendExternalReference(db, {
    industry_id: "industry",
    source_label: "Active reference",
    target_year: 2030,
    external_cagr_pct: 10,
    captured_from: "user",
    created_by: analyst,
    market_geography: "global",
  });

  const body = {
    source_label: "Supporting source A",
    source_url: "https://example.com/a",
    reference_year: 2025,
    geography: "Asia Pacific excluding China",
    market_scope: "industrial sensor",
    analysis_version_id: "v11",
    metrics: [{ label: "Market size", value: 2, unit: "USD billion", basis: "calculated", calculation: "3 minus 1" }],
  };
  const write = (value: object, userId = analyst, role = "analyst") =>
    invoke(userId, role, "record_market_supporting_source", { industryId: "industry", body: value });

  expect((await write(body, viewer, "viewer")).error?.code).toBe("role_required");
  expect((await write({ ...body, analysis_version_id: "other-version" })).error?.code).toBe("not_found");
  expect((await write({ ...body, metrics: [{ ...body.metrics[0], calculation: undefined }] })).error?.code).toBe(
    "invalid_supporting_source",
  );

  const first = await write(body);
  expect(first.data?.created).toBe(true);
  const retry = await write(body);
  expect(retry.data).toMatchObject({ source: { id: first.data?.source?.id }, created: false });
  expect(
    (await write({ ...body, source_label: "Supporting source B", source_url: "https://example.com/b" })).data?.created,
  ).toBe(true);

  const list = await invoke(viewer, "viewer", "list_market_supporting_sources", { industryId: "industry" });
  expect(list.data?.sources?.map(({ source_label }) => source_label).sort()).toEqual([
    "Supporting source A",
    "Supporting source B",
  ]);
  expect(
    db.query("SELECT actor_user_id FROM audit_log WHERE action = 'market_supporting_source.create'").all(),
  ).toEqual([{ actor_user_id: analyst }, { actor_user_id: analyst }]);
  expect(resolveExternalReference(db, "industry")).toEqual(active);
  expect(
    db.query("SELECT id, version_no, payload FROM market_sizing_version WHERE analysis_id = 'analysis'").all(),
  ).toEqual([{ id: "v11", version_no: 11, payload: '{"frozen":true}' }]);
});
