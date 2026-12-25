// @version 1.0.0
/**
 * "최근 활동순" — the activity sort the /deals design deferred (§11 open
 * question 3) and then decided to build (design
 * 2026-12-13-deals-period-grouping §11.2).
 *
 * Pinned here:
 *   - the activity timestamp is `MAX(gate_decision.decided_at)` per entity, for
 *     BOTH carriers (opportunity and project), keyed by (entity_type, entity_id)
 *     — the join listGateAging already uses;
 *   - an entity with no decision row is NULL, never a fabricated time, and the
 *     SORT still has a key for it: creation date as the documented secondary,
 *     placed after every card that genuinely has activity;
 *   - the aggregate is ONE grouped scan per board read (shared LEFT JOIN), not a
 *     per-row subquery — asserted through EXPLAIN QUERY PLAN, including the one
 *     residual temp b-tree the opportunities read already had;
 *   - grouping stays on `created_at`: the activity sort only reorders cards
 *     inside a period group;
 *   - the existing created-at and name sorts are untouched by the new field.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ulid } from "../../db/lib/ulid.ts";

const TEST_DB_PATH = testDataPath("test-deals-activity.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { listProjectPipeline } = await import("../../app/web-next/lib/gate-aging.ts");
const { ACTIVITY_COLUMN, activityJoin, lastActivityByEntity } = await import("../../app/web-next/lib/deal-activity.ts");
const { groupByMonth, BOARD_SORTS } = await import("../../app/web-next/lib/deal-period.ts");

const ROOT = join(import.meta.dirname, "..", "..");
const WEB = join(ROOT, "app", "web-next");
const read = (p: string) => readFileSync(join(WEB, p), "utf8");

// The repo has no jsdom: the card view is rendered with renderToStaticMarkup
// (the GrowthBannerViews pattern the other board test uses too).
// biome-ignore lint/suspicious/noExplicitAny: test reads untyped module namespaces and JSON catalogs
type Loose = any;
const { renderToStaticMarkup } = (await import(`${WEB}/node_modules/react-dom/server.js`)) as Loose;
const { createElement } = (await import(`${WEB}/node_modules/react/index.js`)) as Loose;
const { NextIntlClientProvider } = (await import(`${WEB}/node_modules/next-intl`)) as Loose;
const ko = (await import(`${WEB}/locales/ko.json`)).default as Record<string, Loose>;
const en = (await import(`${WEB}/locales/en.json`)).default as Record<string, Loose>;
const { DealFunnel } = (await import(`${WEB}/components/deals/DealFunnel.tsx`)) as Loose;

type Db = ReturnType<typeof getDb>;
let db: Db;

const insertOpportunity = (name: string, createdAt: string): string => {
  const id = ulid();
  db.run("INSERT INTO opportunity (id, name, status, created_by, created_at) VALUES (?,?,?,?,?)", [
    id,
    name,
    "identified",
    "test",
    createdAt,
  ]);
  return id;
};

const insertProject = (projectNo: string, createdAt: string): string => {
  const id = ulid();
  db.run("INSERT INTO md_project (id, project_no, created_at) VALUES (?,?,?)", [id, projectNo, createdAt]);
  return id;
};

const insertDecision = (
  entityType: "opportunity" | "project",
  entityId: string,
  gate: string,
  decision: "go" | "hold" | "kill",
  decidedAt: string,
): void => {
  db.run(
    `INSERT INTO gate_decision (id, entity_type, entity_id, gate, decision, rationale, decided_by, decided_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    [ulid(), entityType, entityId, gate, decision, "fixture", "test", decidedAt],
  );
};

// Opportunities: one with several decisions, one with a single decision, one
// with none at all.
let oppMulti: string;
let oppSingle: string;
let oppSilent: string;
// Projects: one with history, one created but never decided, one promoted from
// the multi-decision opportunity (a project carries its OWN decisions).
let projMulti: string;
let projSilent: string;

beforeAll(() => {
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
  resetDb();
  runMigrations(TEST_DB_PATH);
  db = getDb(TEST_DB_PATH);

  oppMulti = insertOpportunity("multi-decision opportunity", "2026-11-10T00:00:00Z");
  // Out of insertion order on purpose: the aggregate must report the NEWEST,
  // not the last written row.
  insertDecision("opportunity", oppMulti, "pre_fs", "hold", "2026-11-20T00:00:00Z");
  insertDecision("opportunity", oppMulti, "screening", "go", "2026-11-12T00:00:00Z");
  insertDecision("opportunity", oppMulti, "pre_fs", "go", "2026-11-30T00:00:00Z");

  oppSingle = insertOpportunity("single-decision opportunity", "2026-12-01T00:00:00Z");
  insertDecision("opportunity", oppSingle, "screening", "go", "2026-12-05T00:00:00Z");

  oppSilent = insertOpportunity("never decided opportunity", "2026-12-10T00:00:00Z");

  projMulti = insertProject("NP-ACT", "2026-10-05T00:00:00Z");
  insertDecision("project", projMulti, "fs", "hold", "2026-10-20T00:00:00Z");
  insertDecision("project", projMulti, "fs", "go", "2026-11-02T00:00:00Z");

  projSilent = insertProject("NP-QUIET", "2026-12-08T00:00:00Z");
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("activity aggregate — newest decision per entity, both carriers", () => {
  test("the opportunity aggregate reports MAX(decided_at), not the first or last row", () => {
    const map = lastActivityByEntity(db, "opportunity");
    expect(map.get(oppMulti)).toBe("2026-11-30T00:00:00Z");
    expect(map.get(oppSingle)).toBe("2026-12-05T00:00:00Z");
  });

  test("an entity with no decision row has no entry — absence is not a timestamp", () => {
    expect(lastActivityByEntity(db, "opportunity").has(oppSilent)).toBe(false);
    expect(lastActivityByEntity(db, "project").has(projSilent)).toBe(false);
  });

  test("kinds do not leak: a project id never picks up an opportunity's decisions", () => {
    expect(lastActivityByEntity(db, "project").get(oppMulti)).toBeUndefined();
    expect(lastActivityByEntity(db, "opportunity").get(projMulti)).toBeUndefined();
  });

  test("listProjectPipeline carries the newest project decision and null for a quiet project", () => {
    const rows = listProjectPipeline(db);
    expect(rows.find((r) => r.projectId === projMulti)?.lastActivityAt).toBe("2026-11-02T00:00:00Z");
    expect(rows.find((r) => r.projectId === projSilent)?.lastActivityAt).toBeNull();
  });

  test("the project read's order is unchanged: newest registration first", () => {
    expect(listProjectPipeline(db).map((r) => r.projectNo)).toEqual(["NP-QUIET", "NP-ACT"]);
  });

  test("the join the two board reads actually use returns the same value", () => {
    const rows = db
      .query(
        `SELECT opportunity.id AS id, ${ACTIVITY_COLUMN} FROM opportunity ${activityJoin("opportunity", "opportunity.id")}`,
      )
      .all() as Array<{ id: string; last_activity_at: string | null }>;
    const byId = new Map(rows.map((r) => [r.id, r.last_activity_at]));
    expect(byId.get(oppMulti)).toBe("2026-11-30T00:00:00Z");
    expect(byId.get(oppSingle)).toBe("2026-12-05T00:00:00Z");
    expect(byId.get(oppSilent)).toBeNull();
  });
});

describe("activity query plan — one grouped scan, no per-row subquery", () => {
  const plan = (sql: string) =>
    (db.query(`EXPLAIN QUERY PLAN ${sql}`).all() as Array<{ detail: string }>).map((r) => r.detail).join(" | ");

  test("the pipeline read keeps its created-at index and joins ONE materialized aggregate", () => {
    const detail = plan(
      `SELECT p.id, p.project_no, COALESCE(p.project_name, p.project_no) AS pname, p.track, p.created_at, ${ACTIVITY_COLUMN}
         FROM md_project p ${activityJoin("project", "p.id")}
        WHERE p.status = 'open' AND p.deleted_at IS NULL
        ORDER BY p.created_at DESC`,
    );
    expect(detail).toContain("idx_md_project_status_created");
    // The aggregate is materialized once from a covering index, then probed per row.
    expect(detail).toContain("MATERIALIZE");
    expect(detail).toContain("SEARCH gate_decision USING COVERING INDEX idx_gate_decision_entity");
    expect(detail).toContain("AUTOMATIC COVERING INDEX");
    expect(detail).not.toContain("CORRELATED SCALAR SUBQUERY");
    // No sort spill: ORDER BY created_at DESC is already the index order.
    expect(detail).not.toContain("TEMP B-TREE");
  });

  test("the opportunities read adds no sort: its one temp b-tree is the pre-existing ORDER BY", () => {
    const filters =
      "WHERE (deleted_at IS NULL OR (? = 1 AND project_id IS NOT NULL)) AND (? IS NULL OR status = ?) AND (? IS NULL OR project_id = ?)";
    const baseline = plan(`SELECT id, name, status, created_at FROM opportunity ${filters} ORDER BY created_at DESC`);
    const withActivity = plan(
      `SELECT id, name, status, created_at, ${ACTIVITY_COLUMN} FROM opportunity ${activityJoin(
        "opportunity",
        "opportunity.id",
      )} ${filters} ORDER BY created_at DESC`,
    );
    // The baseline scan can't use an index (the OR'd tombstone filter), so the
    // ORDER BY already spilled to a temp b-tree before this change. The activity
    // join must not add a second one.
    const count = (s: string) => s.split("TEMP B-TREE").length - 1;
    expect(count(baseline)).toBe(1);
    expect(count(withActivity)).toBe(1);
    expect(withActivity).toContain("SEARCH gate_decision USING COVERING INDEX idx_gate_decision_entity");
    expect(withActivity).toContain("AUTOMATIC COVERING INDEX");
    expect(withActivity).not.toContain("CORRELATED SCALAR SUBQUERY");
  });

  test("no new index or migration was needed: the aggregate rides idx_gate_decision_entity", () => {
    const index = db
      .query("SELECT sql FROM sqlite_master WHERE type='index' AND name='idx_gate_decision_entity'")
      .get() as { sql: string } | null;
    expect(index?.sql).toContain("entity_type, entity_id");
  });
});

/* ── the sort itself (pure) ───────────────────────────────────────────────── */

type SortCard = {
  id: string;
  name: string;
  createdAt?: string | null;
  lastActivityAt?: string | null;
};
const card = (id: string, createdAt: string | null, lastActivityAt: string | null = null, name = id): SortCard => ({
  id,
  name,
  createdAt,
  lastActivityAt,
});

const activitySorted = (cards: SortCard[]): string[] =>
  groupByMonth(cards, { sort: "activity" }).flatMap((g) => g.items.map((c) => c.id));

describe("activity sort — order and honesty (design §11.2)", () => {
  test("newest decision first, across BOTH card kinds in one group", () => {
    const cards = [
      card("opp-old-activity", "2026-12-01T00:00:00Z", "2026-12-02T00:00:00Z"),
      card("proj-new-activity", "2026-12-03T00:00:00Z", "2026-12-11T00:00:00Z"),
      card("opp-mid-activity", "2026-12-02T00:00:00Z", "2026-12-05T00:00:00Z"),
    ];
    expect(activitySorted(cards)).toEqual(["proj-new-activity", "opp-mid-activity", "opp-old-activity"]);
  });

  test("a card with no recorded activity sorts after every card that has one", () => {
    const cards = [
      card("quiet-and-newest", "2026-12-12T00:00:00Z"),
      card("quiet-older", "2026-12-02T00:00:00Z"),
      card("quiet-oldest", "2026-12-01T00:00:00Z"),
      card("active-old-decision", "2026-12-03T00:00:00Z", "2026-12-04T00:00:00Z"),
    ];
    expect(activitySorted(cards)).toEqual([
      "active-old-decision",
      // The no-activity tail falls back to the documented secondary key,
      // created_at, newest first — an untouched old item never jumps the queue.
      "quiet-and-newest",
      "quiet-older",
      "quiet-oldest",
    ]);
  });

  test("an untouched old item never outranks a newly created one", () => {
    const cards = [card("old-untouched", "2025-06-01T00:00:00Z"), card("new-today", "2026-12-13T00:00:00Z")];
    expect(activitySorted(cards)).toEqual(["new-today", "old-untouched"]);
  });

  test("a decision recorded today outranks a same-month registration that never moved", () => {
    const cards = [
      card("created-later-no-activity", "2026-12-12T00:00:00Z"),
      card("created-earlier-decided-today", "2026-12-01T00:00:00Z", "2026-12-13T00:00:00Z"),
    ];
    expect(activitySorted(cards)).toEqual(["created-earlier-decided-today", "created-later-no-activity"]);
  });

  test("activity never lifts a card above a NEWER registration month — grouping wins by design", () => {
    // The design's own ruling: the period is the outer axis, so a card registered
    // in the current month outranks an older-registered card that moved today.
    // The board says this out loud next to the sort control (sortActivityNote).
    const groups = groupByMonth(
      [
        card("nov-registered-active-today", "2026-11-01T00:00:00Z", "2026-12-13T00:00:00Z"),
        card("dec-registered-quiet", "2026-12-12T00:00:00Z"),
      ],
      { sort: "activity" },
    );
    expect(groups.map((g) => g.id)).toEqual(["2026-12", "2026-11"]);
    expect(groups[0].items.map((c) => c.id)).toEqual(["dec-registered-quiet"]);
  });

  test("equal activity falls back to newer registration, then to input order (stable)", () => {
    const sameMoment = "2026-12-05T00:00:00Z";
    const cards = [
      card("older-registration", "2026-11-01T00:00:00Z", sameMoment),
      card("newer-registration", "2026-12-01T00:00:00Z", sameMoment),
    ];
    expect(activitySorted(cards)).toEqual(["newer-registration", "older-registration"]);
    const twins = [
      card("first", "2026-12-01T00:00:00Z", sameMoment),
      card("second", "2026-12-01T00:00:00Z", sameMoment),
    ];
    expect(activitySorted(twins)).toEqual(["first", "second"]);
    expect(activitySorted([...twins].reverse())).toEqual(["second", "first"]);
  });

  test("grouping stays on created_at: activity never moves a card to another month", () => {
    const groups = groupByMonth(
      [
        card("nov-created-dec-active", "2026-11-28T00:00:00Z", "2026-12-10T00:00:00Z"),
        card("dec-created", "2026-12-02T00:00:00Z", "2026-12-03T00:00:00Z"),
      ],
      { sort: "activity" },
    );
    expect(groups.map((g) => g.id)).toEqual(["2026-12", "2026-11"]);
    expect(groups.find((g) => g.id === "2026-11")?.items.map((c) => c.id)).toEqual(["nov-created-dec-active"]);
  });

  test("the activity sort is registered; the three existing sorts keep their rules", () => {
    expect(BOARD_SORTS).toEqual(["newest", "oldest", "name", "activity"]);
    const cards = [
      card("a", "2026-12-01T00:00:00Z", "2026-12-09T00:00:00Z", "Alpha"),
      card("b", "2026-12-05T00:00:00Z", null, "Beta"),
    ];
    const ids = (sort: "newest" | "oldest" | "name") => groupByMonth(cards, { sort })[0].items.map((c) => c.id);
    // Unchanged by lastActivityAt: registration and name only.
    expect(ids("newest")).toEqual(["b", "a"]);
    expect(ids("oldest")).toEqual(["a", "b"]);
    expect(ids("name")).toEqual(["a", "b"]);
  });
});

/* ── the card + the control ───────────────────────────────────────────────── */

describe("board wiring — the card signal and the sort control", () => {
  const page = read("app/deals/page.tsx");
  const funnel = read("components/deals/DealFunnel.tsx");

  test("both card kinds feed the activity timestamp from their API field", () => {
    expect(page).toContain("last_activity_at");
    expect(page).toContain("lastActivityAt: p.lastActivityAt ?? null");
    expect(page).toContain("activityText: boardDateText(o.last_activity_at)");
  });

  test("the sort select offers the activity option, newest-registration stays the default", () => {
    expect(page).toContain('["activity", "pages.deals.sortActivity"]');
    expect(page).toContain('useState<BoardSort>("newest")');
  });

  test("the board states that grouping stays on the registration month", () => {
    expect(page).toContain("sortActivityNote");
  });

  test("the card renders the activity date only when one exists", () => {
    expect(funnel).toContain("c.activityText &&");
    expect(funnel).toContain('t("pages.deals.activityOn"');
  });
});

describe("DealFunnel — the activity date is visible and honest in both locales", () => {
  const render = (el: unknown, locale: "ko" | "en") =>
    renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale, messages: locale === "ko" ? ko : en, now: new Date("2026-12-13T03:00:00Z"), timeZone: "Asia/Seoul" },
        el,
      ),
    );

  const base = {
    kind: "opportunity" as const,
    id: "o1",
    name: "Alpha deal",
    queryText: "Alpha deal",
    stage: "S2",
    stageLabel: "S2",
    holdLabelKeys: null,
    tone: "gray" as const,
    hold: false,
    track: null,
    meta: "매력도 — · 시너지 —",
    href: "/deals/o1",
    createdAt: "2026-12-04T01:00:00Z",
    dateText: "2026-12-04",
  };

  test("a card with a decision shows both dates, labelled by locale", () => {
    const html = render(
      createElement(DealFunnel, {
        cards: [{ ...base, lastActivityAt: "2026-11-30T05:45:00Z", activityText: "2026-11-30" }],
        paused: {},
      }),
      "ko",
    );
    expect(html).toContain("2026-12-04"); // registration
    expect(html).toContain("활동 2026-11-30");
    expect(
      render(createElement(DealFunnel, { cards: [{ ...base, activityText: "2026-11-30" }], paused: {} }), "en"),
    ).toContain("active 2026-11-30");
  });

  test("a card with no recorded activity shows no activity date — no fabricated timestamp", () => {
    const html = render(
      createElement(DealFunnel, { cards: [{ ...base, lastActivityAt: null, activityText: null }], paused: {} }),
      "ko",
    );
    expect(html).toContain("2026-12-04");
    expect(html).not.toContain("활동");
  });
});
