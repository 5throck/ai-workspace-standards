/**
 * Home conversation search (design
 * docs/designs/2026-12-27-co-workspace-home-conversation-search-design.md): the
 * workspace-level POST /search/conversations scanner.
 *
 * Covers the bounded scan contract on synthetic fixtures (no live data):
 *   - browser-session only (401), off-posture unavailable, empty query instructions,
 *     typed 400/413 bodies, no-store on every response;
 *   - caps: 50 registry window / 10 eligible teams / 20 results per response, mid-team
 *     continuation with `lastSeq`, resume-at-first-unexamined continuation;
 *   - deterministic tenant-ID order, unique results across pages, exhausted semantics,
 *     partial-with-no-matches vs exhausted, match beyond the first window;
 *   - exclusions: archived, attached, opted-out, sealed, no-access, revoked membership;
 *   - continuation re-checks current policy (opt-out, archive, seal, membership removal);
 *   - query text never reaches audit.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { request as httpRequest } from "node:http";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createServer, createState } from "../../services/co-workspace/src/server";
import { CONV_SEARCH_BODY_CAP } from "../../services/co-workspace/src/history-query";
import type { GatewayState } from "../../services/co-workspace/src/state";
import type { Server } from "node:http";

interface Suite {
  state: GatewayState;
  server: ReturnType<typeof createServer>;
  baseUrl: string;
  root: string;
  dataDir: string;
}

const SUITES: Suite[] = [];

async function makeSuite(posture: "protected-volume" | "off"): Promise<Suite> {
  const root = mkdtempSync(join(tmpdir(), "gw-home-search-"));
  const dataDir = join(root, "data");
  const ws = join(root, "ws");
  mkdirSync(ws, { recursive: true });
  mkdirSync(join(root, "seed"), { recursive: true });
  const state = createState(
    loadConfig({
      CO_WORKSPACE_HOST: "127.0.0.1",
      CO_WORKSPACE_PORT: "0",
      CO_WORKSPACE_DATA_DIR: dataDir,
      CO_WORKSPACE_WORKSPACE_DIR: ws,
      CO_WORKSPACE_VARIANTS: "co-architect",
      CO_WORKSPACE_LOGIN_REQUIRED: "true",
      CO_WORKSPACE_CSRF_REQUIRED: "true",
      CO_WORKSPACE_WEB_UI: "modular",
      CO_WORKSPACE_TENANT_MAX_TURNS: "100",
      CO_WORKSPACE_PRINCIPAL_MAX_TOKENS: "200000",
      CO_WORKSPACE_QUESTION_HISTORY: posture,
      ...(posture === "protected-volume" ? { CO_WORKSPACE_ISOLATION: "docker" } : {}),
    }),
  );
  const server = createServer(state);
  const suite: Suite = { state, server, baseUrl: `http://127.0.0.1:${server.port}`, root, dataDir };
  SUITES.push(suite);
  return suite;
}

function seedTeam(suite: Suite, tenantId: string, ownerPrincipal: string, extra: Record<string, unknown> = {}): void {
  const folder = join(suite.dataDir, "storage", ownerPrincipal, tenantId);
  mkdirSync(join(folder, "project"), { recursive: true });
  mkdirSync(join(folder, "hermes-home"), { recursive: true });
  suite.state.registry.upsert({
    tenantId,
    variant: "co-architect",
    status: "ready",
    createdAt: new Date().toISOString(),
    projectDir: join(folder, "project"),
    hermesHome: join(folder, "hermes-home"),
    sessions: 0,
    inputTokens: 0,
    outputTokens: 0,
    ownerPrincipal,
    name: tenantId,
    ...extra,
  });
}

function addQuestion(suite: Suite, tenantId: string, excerpt: string): void {
  suite.state.turns.record(tenantId, {
    sessionId: "s",
    exitCode: 0,
    inputTokens: 1,
    outputTokens: 1,
    finalText: "answer",
    callerKind: "session",
    question: { excerpt, truncated: excerpt.length > 40 },
  });
}

async function login(baseUrl: string, loginId: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-requested-with": "co-workspace" },
    body: JSON.stringify({ loginId, password }),
    redirect: "manual",
  });
  expect(res.status).toBe(200);
  return (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

interface SearchResult {
  teamId: string;
  teamName: string;
  seq: number;
  at: string;
  question: string;
  truncated: boolean;
}
interface SearchResponse {
  results?: SearchResult[];
  moreResults?: boolean;
  continuation?: { registryIndex: number; lastTeamId?: string; lastSeq?: number | null } | null;
  exhausted?: boolean;
  instructions?: boolean;
  unavailable?: boolean;
}

function postRaw(baseUrl: string, cookie: string, body: string): Promise<{ status: number; body: string; headers: Record<string, string | string[] | undefined> }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port: Number(new URL(baseUrl).port),
        path: "/search/conversations",
        method: "POST",
        headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), ...(cookie ? { cookie } : {}), "x-requested-with": "co-workspace" },
      },
      (res) => {
        let text = "";
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: text, headers: res.headers }));
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

let A: Suite;
let OWNER = "";
let OWNER_ID = "";
let MEMBER = "";
let MEMBER_ID = "";
let OTHER_ID = "";
const ELIGIBLE_ONCE = ["h02-owned", "h04-owned", "h06-owned", "h08-owned", "h10-owned", "h12-owned", "h14-owned", "h16-owned", "h18-owned", "h20-owned", "h22-owned", "h24-owned"];

beforeAll(async () => {
  A = await makeSuite("protected-volume");
  const owner = A.state.users.createUser({ email: "hs-owner@home.test", name: "HS Owner", password: "hs-password-1", role: "user" })!;
  const member = A.state.users.createUser({ email: "hs-member@home.test", name: "HS Member", password: "hs-password-2", role: "user" })!;
  const other = A.state.users.createUser({ email: "hs-other@home.test", name: "HS Other", password: "hs-password-3", role: "user" })!;
  OWNER_ID = "hs-owner";
  MEMBER_ID = "hs-member";
  OTHER_ID = "hs-other";
  A.state.users.createGroup({ groupId: "hs-group", name: "HS Group" });
  A.state.users.addMembers("hs-group", [member.principal]);
  const ownerP = owner.principal;

  // Interleaved registry order (tenant IDs sort lexicographically):
  // h00-many  — eligible, 25 "needle-many" questions (mid-team 20-result cap)
  // h01-arch  — archived, opted in, has "needle-once"
  // h02..h24  — 12 eligible owner teams, 2 "needle-once" questions each (h22 also
  //             carries a unique "h22-only-marker"; h00..h20 alphabetical before h22)
  // h03-attached, h05-optedout, h07-sealed, h09-other — ineligible, each with "needle-once"
  // h30-shared — shared team (owner group), 1 "needle-shared" question (member access)
  seedTeam(A, "h00-many", ownerP, { name: "Many Team", questionsOn: true });
  for (let i = 1; i <= 25; i++) addQuestion(A, "h00-many", `needle-many question ${i}`);

  seedTeam(A, "h01-arch", ownerP, { name: "Archived Team", questionsOn: true, archivedAt: new Date().toISOString() });
  addQuestion(A, "h01-arch", "needle-once archived team");

  for (let i = 2; i <= 24; i += 2) {
    const id = `h${String(i).padStart(2, "0")}-owned`;
    seedTeam(A, id, ownerP, { name: `Owned ${i}`, questionsOn: true });
    addQuestion(A, id, `needle-once team ${i} first`);
    addQuestion(A, id, `needle-once team ${i} second`);
    if (i === 22) addQuestion(A, id, "h22-only-marker unique question");
  }

  seedTeam(A, "h03-attached", ownerP, { name: "Attached Team", kind: "attached", questionsOn: true });
  addQuestion(A, "h03-attached", "needle-once attached team");

  seedTeam(A, "h05-optedout", ownerP, { name: "Opted Out Team" }); // questionsOn absent
  addQuestion(A, "h05-optedout", "needle-once opted out team");

  seedTeam(A, "h07-sealed", ownerP, { name: "Sealed Team", questionsOn: true });
  addQuestion(A, "h07-sealed", "needle-once sealed team");
  A.state.variables.createScrubPendingMarker({ tenantId: "h07-sealed", turnId: "sealed-turn", runtime: "hermes", entries: [] });
  A.state.variables.markScrubSealed("h07-sealed", "sealed-turn");

  seedTeam(A, "h09-other", other.principal, { name: "Other User Team", questionsOn: true });
  addQuestion(A, "h09-other", "needle-once other user team");

  seedTeam(A, "h30-shared", ownerP, { name: "Shared Team", teamKind: "shared", ownerGroup: "hs-group", questionsOn: true });
  addQuestion(A, "h30-shared", "needle-shared group question");

  OWNER = await login(A.baseUrl, OWNER_ID, "hs-password-1");
  MEMBER = await login(A.baseUrl, MEMBER_ID, "hs-password-2");
});

afterAll(() => {
  for (const s of SUITES) {
    s.server.stop(true);
    for (const store of [s.state.variables, s.state.registry, s.state.turns, s.state.users, s.state.audit]) {
      try {
        (store as { close?: () => void }).close?.();
      } catch {
        /* best effort */
      }
    }
    rmSync(s.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

async function search(cookie: string, body: unknown): Promise<{ status: number; res: Response; data: SearchResponse }> {
  const res = await fetch(`${A.baseUrl}/search/conversations`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, "x-requested-with": "co-workspace" },
    body: JSON.stringify(body),
  });
  let data: SearchResponse = {};
  try {
    data = (await res.json()) as SearchResponse;
  } catch {
    /* non-JSON error body */
  }
  return { status: res.status, res, data };
}

describe("home conversation search — API contract", () => {
  test("browser session required: no-session and bogus-cookie POSTs are 401", async () => {
    const anon = await postRaw(A.baseUrl, "", JSON.stringify({ query: "needle-once" }));
    expect(anon.status).toBe(401);
    expect(anon.body).not.toContain("needle-once");
    const bogus = await postRaw(A.baseUrl, "gw_session=nope", JSON.stringify({ query: "needle-once" }));
    expect(bogus.status).toBe(401);
  });

  test("off posture answers unavailable; empty query answers instructions; both no-store", async () => {
    const empty = await search(OWNER, { query: "   " });
    expect(empty.status).toBe(200);
    expect(empty.data).toEqual({ instructions: true });
    expect(empty.res.headers.get("cache-control")).toBe("no-store");

    const off = await makeSuite("off");
    const offUser = off.state.users.createUser({ email: "off@home.test", name: "Off", password: "off-password-1", role: "user" })!;
    seedTeam(off, "off-team", offUser.principal, { questionsOn: true });
    addQuestion(off, "off-team", "needle-once off posture");
    const cookie = await login(off.baseUrl, "off", "off-password-1");
    const res = await fetch(`${off.baseUrl}/search/conversations`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, "x-requested-with": "co-workspace" },
      body: JSON.stringify({ query: "needle-once" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ unavailable: true });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  test("bounded body: malformed/non-object/non-string query are 400, over-cap is 413", async () => {
    for (const raw of ["{not json", "[]", JSON.stringify({ query: 5 }), JSON.stringify({ query: "x", continuation: 5 }), JSON.stringify({ query: "x", continuation: { registryIndex: "1" } }), JSON.stringify({ query: "x", continuation: { registryIndex: -1 } })]) {
      const out = await postRaw(A.baseUrl, OWNER, raw);
      expect(out.status).toBe(400);
    }
    const big = JSON.stringify({ query: "x".repeat(CONV_SEARCH_BODY_CAP + 100) });
    const over = await postRaw(A.baseUrl, OWNER, big);
    expect(over.status).toBe(413);
    expect(over.body).not.toContain("xxxx");
  });

  test("query text never reaches the audit log", async () => {
    await search(OWNER, { query: "needle-once" });
    const actions = A.state.audit.list(200).map((e) => JSON.stringify(e));
    expect(actions.some((e) => e.includes("needle-once") || e.includes("needle-shared"))).toBe(false);
  });
});

describe("home conversation search — scan contract", () => {
  test("page 1: deterministic tenant-ID order, 10-team cap, 20-result cap, ineligible teams never appear", async () => {
    const { status, res, data } = await search(OWNER, { query: "needle-once" });
    expect(status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(data.results).toHaveLength(18); // h02..h18 × 2 (10 eligible teams incl. h00-many)
    expect(data.moreResults).toBe(true);
    expect(data.exhausted).toBe(false);
    expect(data.continuation).toEqual({ registryIndex: expect.any(Number) });
    // Deterministic order: teams by sorted tenant ID, seq ascending within a team.
    const ordered = data.results!.map((r) => `${r.teamId}#${r.seq}`);
    const expected = ["h02-owned", "h04-owned", "h06-owned", "h08-owned", "h10-owned", "h12-owned", "h14-owned", "h16-owned", "h18-owned"].flatMap((t) => [`${t}#1`, `${t}#2`]);
    expect(ordered).toEqual(expected);
    // Ineligible teams with matching questions are absent.
    for (const t of ["h01-arch", "h03-attached", "h05-optedout", "h07-sealed", "h09-other"]) {
      expect(data.results!.some((r) => r.teamId === t)).toBe(false);
    }
    const first = data.results![0]!;
    expect(first.teamName).toBe("Owned 2");
    expect(first.question).toBe("needle-once team 2 first");
    expect(typeof first.at).toBe("string");
    expect(first.at.length).toBeGreaterThan(0);
  });

  test("continuation pages walk the remaining teams once, unique, then exhaust", async () => {
    const seen: string[] = [];
    let cont: SearchResponse["continuation"] | undefined;
    let pages = 0;
    for (;;) {
      const { status, data } = await search(OWNER, { query: "needle-once", ...(cont ? { continuation: cont } : {}) });
      expect(status).toBe(200);
      pages++;
      for (const r of data.results ?? []) seen.push(`${r.teamId}#${r.seq}`);
      if (!data.moreResults) {
        expect(data.exhausted).toBe(true);
        expect(data.continuation ?? null).toBeNull();
        break;
      }
      cont = data.continuation;
      expect(pages).toBeLessThan(10);
    }
    expect(pages).toBe(2);
    expect(seen).toHaveLength(24); // 12 eligible teams × 2, nothing from the 5 ineligible teams
    expect(new Set(seen).size).toBe(24);
    expect(seen.filter((k) => k.startsWith("h22-owned"))).toHaveLength(2);
    expect(seen.filter((k) => k.startsWith("h24-owned"))).toHaveLength(2);
  });

  test("mid-team 20-result cut continues within the same team via lastSeq", async () => {
    const p1 = await search(OWNER, { query: "needle-many" });
    expect(p1.status).toBe(200);
    expect(p1.data.results).toHaveLength(20);
    expect(p1.data.results!.map((r) => r.seq)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(p1.data.moreResults).toBe(true);
    expect(p1.data.continuation?.lastTeamId).toBe("h00-many");
    expect(p1.data.continuation?.lastSeq).toBe(20);
    const p2 = await search(OWNER, { query: "needle-many", continuation: p1.data.continuation });
    expect(p2.status).toBe(200);
    expect(p2.data.results!.map((r) => r.seq)).toEqual([21, 22, 23, 24, 25]);
    // Remaining registry entries were not examined yet → moreResults stays true.
    expect(p2.data.moreResults).toBe(true);
    const p3 = await search(OWNER, { query: "needle-many", continuation: p2.data.continuation });
    expect(p3.data.results).toEqual([]);
    expect(p3.data.moreResults).toBe(false);
    expect(p3.data.exhausted).toBe(true);
  });

  test("no matches: partial (more teams remain) differs from exhausted", async () => {
    const p1 = await search(OWNER, { query: "zzz-no-such-phrase" });
    expect(p1.data.results).toEqual([]);
    expect(p1.data.moreResults).toBe(true);
    expect(p1.data.exhausted).toBe(false);
    const p2 = await search(OWNER, { query: "zzz-no-such-phrase", continuation: p1.data.continuation });
    expect(p2.data.results).toEqual([]);
    expect(p2.data.moreResults).toBe(false);
    expect(p2.data.exhausted).toBe(true);
  });

  test("a match beyond the 10-team window is found via continuation (h22-only marker)", async () => {
    const p1 = await search(OWNER, { query: "h22-only-marker" });
    expect(p1.data.results).toEqual([]);
    expect(p1.data.moreResults).toBe(true);
    const p2 = await search(OWNER, { query: "h22-only-marker", continuation: p1.data.continuation });
    expect(p2.data.results).toHaveLength(1);
    expect(p2.data.results![0]!.teamId).toBe("h22-owned");
    expect(p2.data.exhausted).toBe(true);
  });

  test("shared team: a current group member sees its saved question; an unrelated user does not", async () => {
    const member = await search(MEMBER, { query: "needle-shared" });
    expect(member.status).toBe(200);
    expect(member.data.results).toHaveLength(1);
    expect(member.data.results![0]!.teamId).toBe("h30-shared");
    expect(member.data.results![0]!.teamName).toBe("Shared Team");
    const other = await login(A.baseUrl, OTHER_ID, "hs-password-3");
    const unrelated = await search(other, { query: "needle-shared" });
    expect(unrelated.status).toBe(200);
    expect(unrelated.data.results).toEqual([]);
  });
});

describe("home conversation search — current-policy re-checks", () => {
  test("membership removal revokes the shared team on the very next search; restore returns it", async () => {
    const member = A.state.users.findByLoginId(MEMBER_ID) as { principal: string };
    A.state.users.removeMembers("hs-group", [member.principal]);
    const removed = await search(MEMBER, { query: "needle-shared" });
    expect(removed.data.results).toEqual([]);
    A.state.users.addMembers("hs-group", [member.principal]);
    const restored = await search(MEMBER, { query: "needle-shared" });
    expect(restored.data.results).toHaveLength(1);
  });

  test("continuation re-checks opt-out: a team opted out between pages is excluded", async () => {
    const p1 = await search(OWNER, { query: "needle-once" });
    const rec = A.state.registry.get("h22-owned")!;
    A.state.registry.upsert({ ...rec, questionsOn: false });
    const p2 = await search(OWNER, { query: "needle-once", continuation: p1.data.continuation });
    expect(p2.data.results!.map((r) => r.teamId)).toEqual(["h20-owned", "h20-owned", "h24-owned", "h24-owned"]);
    expect(p2.data.results!.some((r) => r.teamId === "h22-owned")).toBe(false);
    expect(p2.data.exhausted).toBe(true);
    A.state.registry.upsert({ ...rec, questionsOn: true }); // restore for following tests
  });

  test("continuation re-checks archive and seal: excluded teams produce no results", async () => {
    const p1 = await search(OWNER, { query: "needle-once" });
    const rec24 = A.state.registry.get("h24-owned")!;
    A.state.registry.upsert({ ...rec24, archivedAt: new Date().toISOString() });
    A.state.variables.createScrubPendingMarker({ tenantId: "h20-owned", turnId: "late-seal", runtime: "hermes", entries: [] });
    A.state.variables.markScrubSealed("h20-owned", "late-seal");
    const p2 = await search(OWNER, { query: "needle-once", continuation: p1.data.continuation });
    // h20 (sealed) and h24 (archived) are gone; h22 remains and exhausts the walk.
    expect(p2.data.results!.map((r) => r.teamId)).toEqual(["h22-owned", "h22-owned"]);
    expect(p2.data.moreResults).toBe(false);
    expect(p2.data.exhausted).toBe(true);
  });
});
