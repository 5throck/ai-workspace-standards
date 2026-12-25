/**
 * Unit tests for the S1 linked-industry serial queue (design
 * 2026-09-13-value-chain-linkage — meeting-2026-09-13 panel-review):
 *  - POST /api/market-overview/analyses with after_analysis_id creates a
 *    'pending' row and does NOT start the pipeline;
 *  - anchor validation (missing / self / failed anchors; pending and
 *    completed+rerun_in_progress anchors flatten to the queue root, cycle/self
 *    guards — 2026-12-15 D-19);
 *  - duplicate guards reuse in_progress, pending, and completed+rerun_in_progress
 *    rows with market_geography match enforcement (D-18);
 *  - claimNextPendingDependent claims exactly one row (concurrency 1),
 *    demand-side (전방/전전방) before supply-side, only when the root completed;
 *  - cancelPendingDependents fails the whole pending group with a reason;
 *  - recoverQueuePass heals stale in_progress rows and claims ready pendings.
 *
 * The claim/cancel helpers are exercised directly (not through a full
 * runSizingPipeline, which would make LLM calls); the spawn wiring on the
 * pipeline completion path is typechecked + manually verified.
 */

import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-linked-analysis-chaining.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
// Test seam — observe claim/cancel state transitions without spawning real pipelines.
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";

for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
// Creation suggests an English name through the LLM (ADR-0229); keep these route tests off the network.
const { setIndustryNameEnTranslator } = await import("../../app/web-next/lib/industry-name-en-suggest.ts");
setIndustryNameEnTranslator(async () => null);
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { claimNextPendingDependent, cancelPendingDependents, releaseQueueNext } = await import(
  "../../app/web-next/lib/market-sizing-pipeline.ts"
);

const NOW = new Date().toISOString();

function req(path: string, init?: RequestInit) {
  return nextRequest(path, init);
}
async function loginCookie(userId: string, password: string): Promise<string> {
  const res = await req("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  const setCookie = res.headers.getSetCookie()[0] ?? "";
  return setCookie.split(";")[0];
}

let analystCookie: string;
let viewerCookie: string;
let seq = 0;

function seedIndustry(name: string): string {
  const id = ("ind-" + String(++seq).padStart(4, "0")).padEnd(26, "x");
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [id, name, name, NOW]);
  return id;
}
function seedAnalysis(
  industryId: string,
  status: string,
  opts: {
    after?: string | null;
    relation?: string | null;
    createdAt?: string;
    startedAt?: string | null;
    geography?: string | null;
  } = {},
): string {
  const id = ("ana-" + String(++seq).padStart(4, "0")).padEnd(26, "x");
  if (opts.geography !== undefined) {
    db.run(
      `INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, after_analysis_id, linked_relation, started_at, market_geography)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        id,
        industryId,
        status,
        "test",
        opts.createdAt ?? NOW,
        opts.after ?? null,
        opts.relation ?? null,
        opts.startedAt ?? null,
        opts.geography,
      ],
    );
  } else {
    db.run(
      `INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, after_analysis_id, linked_relation, started_at)
       VALUES (?,?,?,?,?,?,?,?)`,
      [
        id,
        industryId,
        status,
        "test",
        opts.createdAt ?? NOW,
        opts.after ?? null,
        opts.relation ?? null,
        opts.startedAt ?? null,
      ],
    );
  }
  return id;
}
function statusOf(id: string): { status: string; error_message: string | null; started_at: string | null } {
  return db.query("SELECT status, error_message, started_at FROM market_sizing_analysis WHERE id = ?").get(id) as never;
}
function rowOf(id: string): {
  status: string;
  error_message: string | null;
  started_at: string | null;
  after_analysis_id: string | null;
  market_geography: string | null;
  linked_relation: string | null;
} {
  return db
    .query(
      "SELECT status, error_message, started_at, after_analysis_id, market_geography, linked_relation FROM market_sizing_analysis WHERE id = ?",
    )
    .get(id) as never;
}

beforeAll(async () => {
  await createUser(db, {
    userId: "analyst1",
    role: "analyst",
    password: testPassword("analyst-12345"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "analyst1", approvedBy: "test", now: NOW });
  await createUser(db, {
    userId: "viewer1",
    role: "viewer",
    password: testPassword("viewer-123456"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "viewer1", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  analystCookie = await loginCookie("analyst1", testPassword("analyst-12345"));
  viewerCookie = await loginCookie("viewer1", testPassword("viewer-123456"));
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("POST /api/market-overview/analyses — serial queue", () => {
  test("viewer cannot create analyses", async () => {
    const res = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: viewerCookie, "content-type": "application/json" },
      body: JSON.stringify({ name_ko: "테스트 산업", market_geography: "global" }),
    });
    expect(res.status).toBe(403);
  });

  test("running anchor → pending row, pipeline not started (202 deferred)", async () => {
    const rootInd = seedIndustry("루트 산업-큐");
    const linkedInd = seedIndustry("연계 산업-큐");
    const rootAna = seedAnalysis(rootInd, "in_progress");
    const res = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({
        name_ko: linkedInd,
        after_analysis_id: rootAna,
        linked_relation: "전방",
        market_geography: "global",
      }),
    });
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body.data.deferred).toBe(true);
    const row = statusOf(body.data.analysis_id);
    expect(row.status).toBe("pending");
    expect(row.started_at).toBeNull();
  });

  test("pending duplicate request reuses the queued row", async () => {
    const rootInd = seedIndustry("루트 산업-재사용");
    const linkedInd = seedIndustry("연계 산업-재사용");
    const rootAna = seedAnalysis(rootInd, "in_progress");
    const first = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({ name_ko: linkedInd, after_analysis_id: rootAna, market_geography: "global" }),
    });
    expect(first.status).toBe(202);
    const second = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({ name_ko: linkedInd, after_analysis_id: rootAna, market_geography: "global" }),
    });
    expect(second.status).toBe(200);
    const body = await second.json();
    expect(body.data.reused).toBe(true);
    expect(body.meta.status).toBe("pending");
  });

  test("missing anchor → 400; self anchor → 400", async () => {
    const res = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({ name_ko: "고아 산업", after_analysis_id: "nope", market_geography: "global" }),
    });
    expect(res.status).toBe(400);

    const ind = seedIndustry("자기 참조 산업");
    const selfAna = seedAnalysis(ind, "in_progress");
    const res2 = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({ name_ko: "자기 참조 산업", after_analysis_id: selfAna, market_geography: "global" }),
    });
    expect(res2.status).toBe(400);
  });

  test("failed anchor → 409; invalid relation → 400", async () => {
    const rootInd = seedIndustry("실패 루트 산업");
    const failedAna = seedAnalysis(rootInd, "failed");
    const res = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({ name_ko: "후속 산업-앵커실패", after_analysis_id: failedAna, market_geography: "global" }),
    });
    expect(res.status).toBe(409);

    const res2 = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({ name_ko: "후속 산업-관계오류", linked_relation: "대체", market_geography: "global" }),
    });
    expect(res2.status).toBe(400);
  });

  test("new analysis creation response carries reused:false + market_geography (201)", async () => {
    const name = `신규 지리 응답 산업-${seq + 1}`;
    const res = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({ name_ko: name, market_geography: "domestic" }),
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.data.reused).toBe(false);
    expect(body.data.market_geography).toBe("domestic");
    expect(rowOf(body.data.analysis_id).market_geography).toBe("domestic");
  });

  test("reused in_progress target returns market_geography and queues linked sibling pending", async () => {
    const targetName = "재사용 진행 대상";
    const targetInd = seedIndustry(targetName);
    const targetAna = seedAnalysis(targetInd, "in_progress", { geography: "global" });
    const reused = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({ name_ko: targetName, market_geography: "global" }),
    });
    expect(reused.status).toBe(200);
    const reusedBody = await reused.json();
    expect(reusedBody.data).toMatchObject({
      analysis_id: targetAna,
      reused: true,
      market_geography: "global",
    });
    expect(reusedBody.meta.status).toBe("in_progress");

    const linkedName = "재사용 진행 연계";
    const linkedInd = seedIndustry(linkedName);
    const linked = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({
        name_ko: linkedName,
        after_analysis_id: targetAna,
        linked_relation: "전방",
        market_geography: "global",
      }),
    });
    expect(linked.status).toBe(202);
    const linkedBody = await linked.json();
    expect(linkedBody.data.after_analysis_id).toBe(targetAna);
    const row = rowOf(linkedBody.data.analysis_id);
    expect(row.status).toBe("pending");
    expect(row.after_analysis_id).toBe(targetAna);
    expect(row.market_geography).toBe("global");
  });

  test("reused pending target + linked POST flattens to the queue root (202 deferred, not 409)", async () => {
    const rootInd = seedIndustry("펼침 루트");
    const rootAna = seedAnalysis(rootInd, "in_progress", { geography: "global" });
    const targetName = "펼침 대상 대기";
    const targetInd = seedIndustry(targetName);
    const targetPending = seedAnalysis(targetInd, "pending", {
      after: rootAna,
      relation: "후방",
      geography: "global",
    });
    const reused = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({ name_ko: targetName, market_geography: "global" }),
    });
    expect(reused.status).toBe(200);
    const reusedBody = await reused.json();
    expect(reusedBody.data).toMatchObject({
      analysis_id: targetPending,
      reused: true,
      market_geography: "global",
    });
    expect(reusedBody.meta.status).toBe("pending");

    const linkedName = "펼침 연계 산업";
    const linkedInd = seedIndustry(linkedName);
    const linked = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({
        name_ko: linkedName,
        after_analysis_id: targetPending,
        linked_relation: "전방",
        market_geography: "global",
      }),
    });
    expect(linked.status).toBe(202);
    const linkedBody = await linked.json();
    expect(linkedBody.data.deferred).toBe(true);
    expect(linkedBody.data.after_analysis_id).toBe(rootAna);
    const row = rowOf(linkedBody.data.analysis_id);
    expect(row.status).toBe("pending");
    expect(row.after_analysis_id).toBe(rootAna);
  });

  test("reused completed + rerun_in_progress=1 target is busy: 200 reused + linked pending sibling", async () => {
    const targetName = "보호 재분석 대상";
    const targetInd = seedIndustry(targetName);
    const targetAna = seedAnalysis(targetInd, "completed", { geography: "domestic" });
    db.run("UPDATE market_sizing_analysis SET rerun_in_progress = 1 WHERE id = ?", [targetAna]);
    const reused = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({ name_ko: targetName, market_geography: "domestic" }),
    });
    expect(reused.status).toBe(200);
    const reusedBody = await reused.json();
    expect(reusedBody.data).toMatchObject({
      analysis_id: targetAna,
      reused: true,
      market_geography: "domestic",
    });
    expect(reusedBody.meta).toMatchObject({ status: "completed", rerunInProgress: true });

    const linkedName = "보호 재분석 연계";
    const linkedInd = seedIndustry(linkedName);
    const linked = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({
        name_ko: linkedName,
        after_analysis_id: targetAna,
        linked_relation: "후방",
        market_geography: "domestic",
      }),
    });
    expect(linked.status).toBe(202);
    const linkedBody = await linked.json();
    expect(linkedBody.data.after_analysis_id).toBe(targetAna);
    expect(rowOf(linkedBody.data.analysis_id).status).toBe("pending");
  });

  test("reuse with a different or legacy-NULL stored geography returns 409 active_analysis_geography_mismatch", async () => {
    const domName = "불일치 국내 대상";
    const domInd = seedIndustry(domName);
    const domAna = seedAnalysis(domInd, "in_progress", { geography: "domestic" });
    const mismatch = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({ name_ko: domName, market_geography: "global" }),
    });
    expect(mismatch.status).toBe(409);
    const mbody = await mismatch.json();
    expect(mbody.error.code).toBe("active_analysis_geography_mismatch");
    expect(mbody.error.details).toEqual({
      analysis_id: domAna,
      stored_market_geography: "domestic",
      requested_market_geography: "global",
      status: "in_progress",
    });
    expect(rowOf(domAna).market_geography).toBe("domestic");
    expect(
      (
        db.query("SELECT COUNT(*) n FROM market_sizing_analysis WHERE industry_id = ?").get(domInd) as {
          n: number;
        }
      ).n,
    ).toBe(1);

    const legacyName = "불일치 레거시 대상";
    const legacyInd = seedIndustry(legacyName);
    const legacyAna = seedAnalysis(legacyInd, "pending", { geography: null });
    const legacyRes = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({ name_ko: legacyName, market_geography: "global" }),
    });
    expect(legacyRes.status).toBe(409);
    const lbody = await legacyRes.json();
    expect(lbody.error.code).toBe("active_analysis_geography_mismatch");
    expect(lbody.error.details).toEqual({
      analysis_id: legacyAna,
      stored_market_geography: null,
      requested_market_geography: "global",
      status: "pending",
    });
    expect(
      (
        db.query("SELECT COUNT(*) n FROM market_sizing_analysis WHERE industry_id = ?").get(legacyInd) as {
          n: number;
        }
      ).n,
    ).toBe(1);
  });

  test("failed root behind a pending anchor → 409 anchor_not_ready", async () => {
    const rootInd = seedIndustry("실패 루트 뒤 대기");
    const failedRoot = seedAnalysis(rootInd, "failed", { geography: "global" });
    const childInd = seedIndustry("대기 자식 앵커");
    const childPending = seedAnalysis(childInd, "pending", {
      after: failedRoot,
      relation: "전방",
      geography: "global",
    });
    const res = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({
        name_ko: "후속 산업-루트실패",
        after_analysis_id: childPending,
        market_geography: "global",
      }),
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("anchor_not_ready");
  });

  test("cyclic and overly deep anchor chains → 400 anchor_cycle", async () => {
    const indA = seedIndustry("순환 A");
    const indB = seedIndustry("순환 B");
    const anaA = seedAnalysis(indA, "in_progress", { geography: "global" });
    const anaB = seedAnalysis(indB, "in_progress", { geography: "global" });
    db.run("UPDATE market_sizing_analysis SET after_analysis_id = ? WHERE id = ?", [anaB, anaA]);
    db.run("UPDATE market_sizing_analysis SET after_analysis_id = ? WHERE id = ?", [anaA, anaB]);
    const cyclic = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({
        name_ko: "후속 산업-순환",
        after_analysis_id: anaA,
        market_geography: "global",
      }),
    });
    expect(cyclic.status).toBe(400);
    expect((await cyclic.json()).error.code).toBe("anchor_cycle");

    // 51 hops from the anchor — exceeds the depth-50 guard.
    let prev = seedAnalysis(seedIndustry("깊이 체인 0"), "in_progress", { geography: "global" });
    for (let i = 1; i <= 51; i++) {
      prev = seedAnalysis(seedIndustry(`깊이 체인 ${i}`), "in_progress", {
        after: prev,
        geography: "global",
      });
    }
    const deep = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({
        name_ko: "후속 산업-깊이",
        after_analysis_id: prev,
        market_geography: "global",
      }),
    });
    expect(deep.status).toBe(400);
    expect((await deep.json()).error.code).toBe("anchor_cycle");
  });

  test("target industry equal to the anchor root → 400 anchor_self", async () => {
    const rootName = "루트 자기참조 산업";
    const rootInd = seedIndustry(rootName);
    const rootAna = seedAnalysis(rootInd, "in_progress", { geography: "global" });
    const childInd = seedIndustry("자식 앵커 산업");
    const childPending = seedAnalysis(childInd, "pending", {
      after: rootAna,
      relation: "전방",
      geography: "global",
    });
    const res = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({ name_ko: rootName, after_analysis_id: childPending, market_geography: "global" }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("anchor_self");
  });

  test("flattened sibling stays serial: claim one at a time and cancelPendingDependents cancels it", async () => {
    const rootInd = seedIndustry("직렬 펼침 루트");
    const root = seedAnalysis(rootInd, "in_progress", { geography: "global" });
    const childInd = seedIndustry("직렬 펼침 대기 자식");
    const pendingChild = seedAnalysis(childInd, "pending", {
      after: root,
      relation: "후방",
      geography: "global",
      createdAt: "2026-09-13T01:00:00.000Z",
    });
    const linkedInd = seedIndustry("직렬 펼침 연계");
    const linkedRes = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({
        name_ko: linkedInd,
        after_analysis_id: pendingChild,
        linked_relation: "전방",
        market_geography: "global",
      }),
    });
    expect(linkedRes.status).toBe(202);
    const linkedId = (await linkedRes.json()).data.analysis_id as string;
    expect(rowOf(linkedId).after_analysis_id).toBe(root);

    db.run("UPDATE market_sizing_analysis SET status = 'completed', completed_at = ? WHERE id = ?", [NOW, root]);
    const firstClaimed = claimNextPendingDependent(db, root);
    expect(firstClaimed).toBe(linkedId); // demand-side priority retained
    expect(statusOf(pendingChild).status).toBe("pending"); // serial: only one claim
    db.run("UPDATE market_sizing_analysis SET status = 'completed' WHERE id = ?", [linkedId]);
    releaseQueueNext(db, linkedId);
    expect(statusOf(pendingChild).status).not.toBe("pending");

    // Flattened siblings are cancelled with the root group.
    const root2Ind = seedIndustry("취소 펼침 루트");
    const root2 = seedAnalysis(root2Ind, "in_progress", { geography: "global" });
    const child2Ind = seedIndustry("취소 펼침 자식");
    const child2 = seedAnalysis(child2Ind, "pending", { after: root2, geography: "global" });
    db.run("UPDATE market_sizing_analysis SET after_analysis_id = ? WHERE id = ?", [root2, child2]);
    const linked2Ind = seedIndustry("취소 펼침 연계");
    const linked2Res = await req("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie, "content-type": "application/json" },
      body: JSON.stringify({
        name_ko: linked2Ind,
        after_analysis_id: child2,
        linked_relation: "전방",
        market_geography: "global",
      }),
    });
    expect(linked2Res.status).toBe(202);
    const linked2Id = (await linked2Res.json()).data.analysis_id as string;
    cancelPendingDependents(db, root2, "루트 재분석으로 대기 취소 — 테스트");
    expect(statusOf(child2).status).toBe("failed");
    expect(statusOf(linked2Id).status).toBe("failed");
  });
});

describe("serial queue helpers", () => {
  test("claim: demand-side first, one at a time, only after root completed", () => {
    const rootInd = seedIndustry("클레임 루트");
    const root = seedAnalysis(rootInd, "in_progress");
    const back1 = seedIndustry("클레임 후방-1");
    const fwd1 = seedIndustry("클레임 전방-1");
    const fwd2 = seedIndustry("클레임 전방-2");
    // enqueue supply-side first, then two demand-side (out of created order)
    const pBack = seedAnalysis(back1, "pending", {
      after: root,
      relation: "후방",
      createdAt: "2026-09-13T01:00:00.000Z",
    });
    const pFwd1 = seedAnalysis(fwd1, "pending", {
      after: root,
      relation: "전방",
      createdAt: "2026-09-13T02:00:00.000Z",
    });
    const pFwd2 = seedAnalysis(fwd2, "pending", {
      after: root,
      relation: "전전방",
      createdAt: "2026-09-13T03:00:00.000Z",
    });

    // root not completed yet → nothing claims
    expect(claimNextPendingDependent(db, root)).toBeNull();

    // complete the root
    db.run("UPDATE market_sizing_analysis SET status = 'completed', completed_at = ? WHERE id = ?", [NOW, root]);

    const first = claimNextPendingDependent(db, root);
    expect([pFwd1, pFwd2]).toContain(first); // demand-side first despite later created_at
    expect(first).not.toBe(pBack);
    // concurrency 1: while the claimed one is in_progress, nothing else claims
    expect(claimNextPendingDependent(db, root)).toBeNull();
    db.run("UPDATE market_sizing_analysis SET status = 'completed' WHERE id = ?", [first!]);
    const second = claimNextPendingDependent(db, root);
    expect(second).not.toBeNull();
    expect(second).not.toBe(pBack); // still demand-side before supply-side
    db.run("UPDATE market_sizing_analysis SET status = 'completed' WHERE id = ?", [second!]);
    expect(claimNextPendingDependent(db, root)).toBe(pBack); // finally the supply-side
  });

  test("cancelPendingDependents fails the whole group with the reason", () => {
    const rootInd = seedIndustry("취소 루트");
    const root = seedAnalysis(rootInd, "in_progress");
    const d1 = seedAnalysis(seedIndustry("취소 연계-1"), "pending", { after: root });
    seedAnalysis(seedIndustry("취소 연계-2"), "pending", { after: root });
    cancelPendingDependents(db, root, "선행 분석 실패로 시작 취소 — 테스트");
    for (const id of [d1]) {
      const row = statusOf(id);
      expect(row.status).toBe("failed");
      expect(row.error_message).toContain("선행 분석 실패로 시작 취소");
    }
    const count = db
      .query("SELECT COUNT(*) n FROM market_sizing_analysis WHERE after_analysis_id = ? AND status = 'pending'")
      .get(root) as never as { n: number };
    expect(count.n).toBe(0);
  });

  test("releaseQueueNext starts a queued dependent only after the root completes", () => {
    const rootInd = seedIndustry("릴리즈 루트");
    const root = seedAnalysis(rootInd, "in_progress");
    const dep = seedAnalysis(seedIndustry("릴리즈 연계"), "pending", { after: root, relation: "전방" });

    // root still running → dependent stays pending even if the hook fires
    releaseQueueNext(db, root);
    expect(statusOf(dep).status).toBe("pending");

    // root completes → the hook (fired by the pipeline completion path) starts it
    db.run("UPDATE market_sizing_analysis SET status = 'completed', completed_at = ? WHERE id = ?", [NOW, root]);
    releaseQueueNext(db, root);
    // the fire-and-forget pipeline may complete fast; either way it must have LEFT 'pending'
    expect(statusOf(dep).status).not.toBe("pending");
  });

  test("recoverQueuePass heals stale in_progress and claims ready pendings", async () => {
    const { recoverQueuePass } = await import("../../app/web-next/lib/market-sizing-pipeline.ts");
    const staleInd = seedIndustry("스테일 루트");
    const staleRoot = seedAnalysis(staleInd, "in_progress", {
      createdAt: "2026-09-01T00:00:00.000Z",
      startedAt: "2026-09-01T00:00:00.000Z",
    });
    const orphan = seedAnalysis(seedIndustry("스테일 연계"), "pending", { after: staleRoot, relation: "전방" });

    const readyInd = seedIndustry("준비 루트");
    const readyRoot = seedAnalysis(readyInd, "completed");
    const readyDep = seedAnalysis(seedIndustry("준비 연계"), "pending", { after: readyRoot, relation: "전방" });

    const result = recoverQueuePass(db);

    // stale root → failed + its pending cancelled
    expect(result.healed).toContain(staleRoot);
    expect(statusOf(staleRoot).status).toBe("failed");
    expect(statusOf(orphan).status).toBe("failed");
    // ready pending → claimed and started
    expect(result.started).toContain(readyDep);
    expect(statusOf(readyDep).status).not.toBe("pending");
  });
});
