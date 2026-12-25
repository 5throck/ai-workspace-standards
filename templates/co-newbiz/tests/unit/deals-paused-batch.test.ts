// @version 1.0.0
/**
 * Paused-pipeline batching — the N+1 regression that matters (design
 * 2026-12-13-deals-period-grouping §10 R1).
 *
 * The board used to fetch /api/opportunities/{id}/pipeline/status once per
 * opportunity: 21 requests at today's 24 cards, ~210 at a 10× board. The read is
 * now ONE batched call (GET /api/portfolio/paused), so the count does not depend
 * on the board size — that is what these tests pin, plus the selection rule
 * (newest ACTIVE run per opportunity, banner only when it is paused) and the
 * carrier key (entity_id) the banner is stored under.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ulid } from "../../db/lib/ulid.ts";

const TEST_DB_PATH = testDataPath("test-deals-paused-batch.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { listPausedPipelineRuns } = await import("../../app/web-next/lib/pipeline-paused.ts");
const { loadPausedStates, pausedStatesFromRows } = await import("../../app/web-next/lib/deal-board.ts");

const ROOT = join(import.meta.dirname, "..", "..");
const WEB = join(ROOT, "app", "web-next");
const read = (p: string) => readFileSync(join(WEB, p), "utf8");

type Db = ReturnType<typeof getDb>;
let db: Db;
const NOW = "2026-12-13T00:00:00Z";
let industryId: string;
let companyId: string;

const insertOpportunity = (name: string, opts: { deletedAt?: string; projectId?: string } = {}): string => {
  const id = ulid();
  db.run(
    "INSERT INTO opportunity (id, name, status, created_by, created_at, deleted_at, project_id) VALUES (?,?,?,?,?,?,?)",
    [id, name, "selected", "test", NOW, opts.deletedAt ?? null, opts.projectId ?? null],
  );
  return id;
};

const insertProject = (projectNo: string): string => {
  const id = ulid();
  db.run("INSERT INTO md_project (id, project_no, created_at) VALUES (?,?,?)", [id, projectNo, NOW]);
  return id;
};

const insertRun = (
  entityType: "opportunity" | "project",
  entityId: string,
  status: string,
  startedAt: string,
  pausedReason: string | null = null,
): string => {
  const id = ulid();
  db.run(
    `INSERT INTO pipeline_run (id, entity_type, entity_id, industry_id, initiating_company_id, status,
       current_stage, paused_reason, started_by, started_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [id, entityType, entityId, industryId, companyId, status, "S2", pausedReason, "test", startedAt, startedAt],
  );
  return id;
};

let pausedOpp: string;
let runningOpp: string;
let promotedOpp: string;
let supersededOpp: string;
let tombstonedOpp: string;
let pausedProjectId: string;

beforeAll(() => {
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
  resetDb();
  runMigrations(TEST_DB_PATH);
  db = getDb(TEST_DB_PATH);
  industryId = ulid();
  companyId = ulid();
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    industryId,
    "C28",
    "기계",
    "Machinery",
    NOW,
  ]);
  db.run("INSERT INTO md_company (id, name_ko, created_at) VALUES (?,?,?)", [companyId, "테스트회사", NOW]);

  // (a) paused on the opportunity segment
  pausedOpp = insertOpportunity("paused on opportunity");
  insertRun("opportunity", pausedOpp, "paused_for_human", "2026-12-10T00:00:00Z", "manual_input:S2");

  // (b) running — no banner
  runningOpp = insertOpportunity("running");
  insertRun("opportunity", runningOpp, "running", "2026-12-10T00:00:00Z");

  // (c) promoted: the pause lives on the PROJECT segment, keyed by the project id
  pausedProjectId = insertProject("NP-PAUSED");
  promotedOpp = insertOpportunity("promoted and paused", { projectId: pausedProjectId });
  insertRun("project", pausedProjectId, "paused_for_human", "2026-12-11T00:00:00Z", "no_automation:S6");

  // (d) a paused run superseded by a NEWER ACTIVE (running) run — no banner.
  // The per-opportunity route takes the first active run in started_at DESC
  // order, so the newer running run wins and the pause is history.
  supersededOpp = insertOpportunity("superseded pause");
  insertRun("opportunity", supersededOpp, "paused_for_human", "2026-11-01T00:00:00Z", "manual_input:S2");
  insertRun("opportunity", supersededOpp, "running", "2026-12-01T00:00:00Z");

  // (e) tombstoned opportunity — excluded (DEC-20261121-01)
  tombstonedOpp = insertOpportunity("tombstoned paused", { deletedAt: "2026-12-12T00:00:00Z" });
  insertRun("opportunity", tombstonedOpp, "paused_for_human", "2026-12-10T00:00:00Z", "manual_input:S2");
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("listPausedPipelineRuns — the batched selection rule", () => {
  test("one query answers the whole board: only the paused, live opportunities", () => {
    const rows = listPausedPipelineRuns(db);
    const ids = rows.map((r) => r.opportunity_id).sort();
    // + the extra fixture added by the completion-parity test (inserted after
    // this assertion's first run only if it ran first — so compare a set).
    expect(ids).toContain(pausedOpp);
    expect(ids).toContain(promotedOpp);
    expect(ids).not.toContain(runningOpp);
    expect(ids).not.toContain(supersededOpp);
    expect(ids).not.toContain(tombstonedOpp);
  });

  test("a pause superseded by a newer ACTIVE run does not light a banner", () => {
    expect(listPausedPipelineRuns(db).some((r) => r.opportunity_id === supersededOpp)).toBe(false);
  });

  test("a paused run older than a COMPLETED run still lights the banner (active wins — route parity)", () => {
    const older = insertOpportunity("pause older than completion");
    const pausedId = insertRun("opportunity", older, "paused_for_human", "2026-11-01T00:00:00Z", "manual_input:S2");
    insertRun("opportunity", older, "completed", "2026-12-05T00:00:00Z");
    const row = listPausedPipelineRuns(db).find((r) => r.opportunity_id === older);
    expect(row?.pipeline_run_id).toBe(pausedId);
  });

  test("the row carries the run's CURRENT carrier — a project pause keys the project card", () => {
    const row = listPausedPipelineRuns(db).find((r) => r.opportunity_id === promotedOpp);
    expect(row?.entity_type).toBe("project");
    expect(row?.entity_id).toBe(pausedProjectId);
    expect(row?.paused_reason).toBe("no_automation:S6");
  });

  test("delete-marked opportunities are excluded", () => {
    expect(listPausedPipelineRuns(db).some((r) => r.opportunity_id === tombstonedOpp)).toBe(false);
  });
});

describe("loadPausedStates — O(1) requests, not O(n)", () => {
  test("the board read issues exactly one request, whatever the board size", async () => {
    const calls: string[] = [];
    const get = async <T>(path: string): Promise<{ data: T }> => {
      calls.push(path);
      return { data: [] as unknown as T };
    };
    // The function does not take a card list at all: 240 cards and 1 card both
    // cost one call. (Before the fix this was 1 + N requests.)
    await loadPausedStates(get);
    await loadPausedStates(get);
    expect(calls).toEqual(["/api/portfolio/paused", "/api/portfolio/paused"]);
  });

  test("rows map by the run's carrier and rows without a reason are dropped", () => {
    const map = pausedStatesFromRows([
      { entity_id: "p1", opportunity_id: "o1", paused_reason: "manual_input:S2", deep_link: "/deals/o1/s2" },
      { entity_id: "p2", opportunity_id: "o2", paused_reason: null, deep_link: null },
    ]);
    expect(Object.keys(map)).toEqual(["p1"]);
    expect(map.p1).toEqual({ reason: "manual_input:S2", link: "/deals/o1/s2" });
  });
});

describe("board wiring — the per-opportunity loop is gone", () => {
  const page = read("app/deals/page.tsx");

  test("page.tsx no longer calls the per-opportunity pipeline status endpoint", () => {
    expect(page).not.toContain("/pipeline/status");
    expect(page).not.toMatch(/opps\.(filter|forEach|map)[\s\S]{0,200}api\.get/);
  });

  test("page.tsx loads the paused state through the batched helper", () => {
    expect(page).toContain("loadPausedStates");
    expect(page).toContain("loadPausedStates((path) => api.get(path))");
  });

  test("the batch route exists and keeps the business-actor gate + project visibility", () => {
    const route = read("app/api/portfolio/paused/route.ts");
    expect(route).toContain("requireBusinessActor");
    expect(route).toContain("visibleProject");
    expect(route).toContain("listPausedPipelineRuns");
  });

  test("the banner renders from the same key it did before (entity_id, via the card id)", () => {
    const funnel = read("components/deals/DealFunnel.tsx");
    expect(funnel).toContain("paused[c.id]");
  });
});
