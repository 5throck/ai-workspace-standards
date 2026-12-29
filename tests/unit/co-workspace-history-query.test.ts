/**
 * Conversation-resume slice 1 (design
 * docs/designs/2026-12-27-co-workspace-conversation-resume-design.md): bounded paging +
 * literal same-team search over RETAINED answer excerpts.
 *
 * Part A exercises the pure core (src/history-query.ts) without a gateway: ordering,
 * cursor semantics, Unicode/literal matching, caps and validation, the 100-row scan
 * ceiling, uniqueness across pages under concurrent inserts, and pruning.
 *
 * Part B exercises the wired endpoint (POST /tenants/:id/history/query) against the
 * in-process gateway: session + CSRF enforcement, per-request tenant authorization,
 * Cache-Control: no-store, scrub-seal blocking (and unsealed recovery), purge/busy
 * consistency, field minimality, and GET /history compatibility. Fixtures only — no live
 * data. NO prompt/question search exists here (slice 2 awaits its storage ADR).
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { request as httpRequest } from "node:http";
import {
  HISTORY_QUERY_MAX_CHARS,
  HISTORY_QUERY_MAX_PAGE,
  HISTORY_QUERY_SCAN_ROWS,
  normalizeHistoryQuery,
  parseHistoryBeforeSeq,
  parseHistoryPageSize,
  queryHistoryRows,
  type HistoryQueryRow,
} from "../../services/co-workspace/src/history-query";
import { HttpError } from "../../services/co-workspace/src/http";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createServer, createState } from "../../services/co-workspace/src/server";
import { purgeTenantTranscripts } from "../../services/co-workspace/src/variable-purge";
import type { GatewayState } from "../../services/co-workspace/src/state";

// ── Part A: pure core ─────────────────────────────────────────────────────────

const rows = (n: number, text: (seq: number) => string): HistoryQueryRow[] =>
  Array.from({ length: n }, (_, i) => ({ seq: n - i, at: `2026-12-27T00:00:${String(n - i).padStart(2, "0")}Z`, finalText: text(n - i) }));

describe("history-query core — ordering, cursor, exhaustion", () => {
  const data = rows(25, (seq) => `answer ${seq}`);

  test("browse (empty query) returns the newest page descending; exhausted at the end", () => {
    const page1 = queryHistoryRows(data, {});
    expect(page1.results).toHaveLength(20);
    expect(page1.results.map((r) => r.seq)).toEqual(Array.from({ length: 20 }, (_, i) => 25 - i));
    expect(page1.nextBeforeSeq).toBe(6); // the oldest row ON the page

    const page2 = queryHistoryRows(data, { beforeSeq: page1.nextBeforeSeq! });
    expect(page2.results.map((r) => r.seq)).toEqual([5, 4, 3, 2, 1]);
    expect(page2.nextBeforeSeq).toBeNull(); // exhausted — no older match exists
  });

  test("results across pages are unique and correctly ordered under concurrent inserts", () => {
    const store = [...data];
    const page1 = queryHistoryRows(store, {});
    expect(page1.nextBeforeSeq).not.toBeNull();
    // Concurrent inserts land BETWEEN pages (new turns get higher seqs).
    store.unshift({ seq: 27, at: "2026-12-27T01:00:00Z", finalText: "answer 27" });
    store.unshift({ seq: 26, at: "2026-12-27T00:30:00Z", finalText: "answer 26" });
    const page2 = queryHistoryRows(store, { beforeSeq: page1.nextBeforeSeq! });
    const all = [...page1.results, ...page2.results];
    const seqs = all.map((r) => r.seq);
    expect(new Set(seqs).size).toBe(seqs.length); // unique
    expect(seqs).toEqual([...seqs].sort((a, b) => b - a)); // descending throughout
    expect(page2.nextBeforeSeq).toBeNull();
    // New rows belong to a FRESH first page, never to an older-position cursor page.
    expect(page2.results.every((r) => r.seq < page1.nextBeforeSeq!)).toBe(true);
  });

  test("pruning to the retention ceiling: only the retained rows exist to scan", () => {
    const pruned = rows(100, (seq) => `kept ${seq}`);
    expect(queryHistoryRows(pruned, {}).results).toHaveLength(20); // default page size
    // A store holding its 100-row ceiling yields exactly 100 scannable rows.
    let page: ReturnType<typeof queryHistoryRows> | null = null;
    let scanned = 0;
    let cursor: number | null = null;
    for (;;) {
      page = queryHistoryRows(pruned, { beforeSeq: cursor, pageSize: HISTORY_QUERY_MAX_PAGE });
      scanned += page.results.length;
      if (page.nextBeforeSeq === null) break;
      cursor = page.nextBeforeSeq;
    }
    expect(scanned).toBe(100);
  });
});

describe("history-query core — literal Unicode-case-insensitive matching", () => {
  const data: HistoryQueryRow[] = [
    { seq: 4, at: "2026-12-27T00:04:00Z", finalText: "The Quarterly (Q4) NUMBERS look strong." },
    { seq: 3, at: "2026-12-27T00:03:00Z", finalText: "워크스페이스 회의록을 정리했습니다." },
    { seq: 2, at: "2026-12-27T00:02:00Z", finalText: "quarterly numbers again" },
    { seq: 1, at: "2026-12-27T00:01:00Z", finalText: "unrelated" },
  ];

  test("English query is case-insensitive", () => {
    expect(queryHistoryRows(data, { query: "QUARTERLY" }).results.map((r) => r.seq)).toEqual([4, 2]);
  });

  test("Korean query matches literally", () => {
    expect(queryHistoryRows(data, { query: "회의록" }).results.map((r) => r.seq)).toEqual([3]);
  });

  test("query punctuation is LITERAL — regex metacharacters never act as patterns", () => {
    expect(queryHistoryRows(data, { query: "(Q4)" }).results.map((r) => r.seq)).toEqual([4]);
    expect(queryHistoryRows(data, { query: ".*" }).results).toHaveLength(0);
    expect(queryHistoryRows(data, { query: "[" }).results).toHaveLength(0);
  });

  test("query is trimmed; a 300-char query is capped at 200 and still matches a prefix", () => {
    expect(queryHistoryRows(data, { query: "  quarterly  " }).results.map((r) => r.seq)).toEqual([4, 2]);
    const long = `${"x".repeat(300)}quarterly`;
    expect([...long].length).toBe(309);
    const capped = normalizeHistoryQuery(long);
    expect(capped.length).toBe(HISTORY_QUERY_MAX_CHARS);
    // The capped query no longer contains the phrase (it was cut off) — matches nothing.
    expect(queryHistoryRows(data, { query: long }).results).toHaveLength(0);
  });

  test("an empty/whitespace query browses; a non-string query is a 400", () => {
    expect(queryHistoryRows(data, { query: "   " }).results).toHaveLength(4);
    expect(() => normalizeHistoryQuery(42)).toThrow(HttpError);
  });
});

describe("history-query core — validation and bounds", () => {
  const data = rows(10, (seq) => `answer ${seq}`);

  test("beforeSeq must be a positive integer when present", () => {
    expect(parseHistoryBeforeSeq(undefined)).toBeNull();
    expect(parseHistoryBeforeSeq(null)).toBeNull();
    expect(parseHistoryBeforeSeq(7)).toBe(7);
    for (const bad of [0, -1, 1.5, "3", true]) {
      expect(() => parseHistoryBeforeSeq(bad as unknown as number)).toThrow(HttpError);
    }
    // The core re-validates whatever it is handed.
    expect(() => queryHistoryRows(data, { beforeSeq: 0 })).toThrow(HttpError);
  });

  test("pageSize defaults to 20 and clamps to [1, 50]", () => {
    expect(parseHistoryPageSize(undefined)).toBe(20);
    expect(parseHistoryPageSize(100)).toBe(HISTORY_QUERY_MAX_PAGE);
    expect(parseHistoryPageSize(0)).toBe(1);
    expect(() => parseHistoryPageSize("20" as unknown as number)).toThrow(HttpError);
  });

  test("the scan never exceeds the retained-row ceiling", () => {
    const beyondCeiling = rows(150, (seq) => `answer ${seq}`);
    // 150 rows handed in (never happens via TurnStore, but the core defends anyway):
    // pages only ever reach seq 51..150 — the oldest 50 rows are outside the scan.
    let cursor: number | null = null;
    const seen: number[] = [];
    for (;;) {
      const page = queryHistoryRows(beyondCeiling, { beforeSeq: cursor, pageSize: HISTORY_QUERY_MAX_PAGE });
      seen.push(...page.results.map((r) => r.seq));
      if (page.nextBeforeSeq === null) break;
      cursor = page.nextBeforeSeq;
    }
    expect(seen).toHaveLength(HISTORY_QUERY_SCAN_ROWS);
    expect(Math.min(...seen)).toBe(150 - HISTORY_QUERY_SCAN_ROWS + 1);
  });
});

// ── Part B: wired endpoint against the in-process gateway ─────────────────────

const TEAM_A = "resume-team-a";
const TEAM_B = "resume-team-b";
const SHARED_TEAM = "resume-shared";
const API_KEY = `test-key-${crypto.randomUUID()}`;
const KO_PHRASE = "워크스페이스 회의록 정리";
const PUNCT_PHRASE = "quarterly (Q4) numbers";
const TEAM_B_PHRASE = "cross-team-secret-phrase";
let state: GatewayState | null = null;
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = "";

beforeAll(async () => {
  const { mkdtempSync, mkdirSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = mkdtempSync(join(tmpdir(), "gw-history-query-"));
  const dataDir = join(root, "data");
  const workspaceDir = join(root, "ws");
  mkdirSync(workspaceDir, { recursive: true });
  state = createState(
    loadConfig({
      CO_WORKSPACE_HOST: "127.0.0.1",
      CO_WORKSPACE_PORT: "0",
      CO_WORKSPACE_DATA_DIR: dataDir,
      CO_WORKSPACE_WORKSPACE_DIR: workspaceDir,
      CO_WORKSPACE_VARIANTS: "co-architect",
      CO_WORKSPACE_LOGIN_REQUIRED: "true",
      CO_WORKSPACE_CSRF_REQUIRED: "true",
      CO_WORKSPACE_WEB_UI: "modular",
      CO_WORKSPACE_API_KEYS: API_KEY,
    }),
  );
  const owner = state.users.createUser({
    email: "owner@resume.test",
    name: "Resume Owner",
    password: "resume-password-1",
    role: "user",
  })!;
  const other = state.users.createUser({
    email: "other@resume.test",
    name: "Resume Other",
    password: "resume-password-2",
    role: "user",
  })!;
  // Shared team: `other` is a CURRENT group member (membership is revocable mid-request
  // for the state-change test).
  state.users.createGroup({ groupId: "resume-group", name: "Resume Group" });
  state.users.addMembers("resume-group", [other.principal]);
  for (const [tenantId, principal] of [[TEAM_A, owner.principal], [TEAM_B, other.principal]] as const) {
    const tenantFolder = join(dataDir, "storage", principal, tenantId);
    mkdirSync(join(tenantFolder, "project"), { recursive: true });
    mkdirSync(join(tenantFolder, "hermes-home"), { recursive: true });
    state.registry.upsert({
      tenantId,
      variant: "co-architect",
      status: "ready",
      createdAt: new Date().toISOString(),
      projectDir: join(tenantFolder, "project"),
      hermesHome: join(tenantFolder, "hermes-home"),
      sessions: 0,
      inputTokens: 0,
      outputTokens: 0,
      ownerPrincipal: principal,
      name: tenantId,
    });
  }
  // 15+ seeded turns (design acceptance: a 25-turn conversation) with known OLD answers.
  for (let i = 1; i <= 25; i++) {
    const text =
      i === 3 ? `오래된 답변: ${KO_PHRASE} 완료.` :
      i === 5 ? `old answer with ${PUNCT_PHRASE} inside` :
      i === 8 ? "oldest english needle here" :
      `filler answer ${i}`;
    state.turns.record(TEAM_A, { sessionId: `s-${i}`, exitCode: 0, finalText: text, inputTokens: 1, outputTokens: 1 });
  }
  state.turns.record(TEAM_B, { sessionId: "b-1", exitCode: 0, finalText: TEAM_B_PHRASE, inputTokens: 1, outputTokens: 1 });
  {
    // Throwaway team for the mid-body deletion state-change test.
    const tenantFolder = join(dataDir, "storage", owner.principal, "resume-del");
    mkdirSync(join(tenantFolder, "project"), { recursive: true });
    mkdirSync(join(tenantFolder, "hermes-home"), { recursive: true });
    state.registry.upsert({
      tenantId: "resume-del",
      variant: "co-architect",
      status: "ready",
      createdAt: new Date().toISOString(),
      projectDir: join(tenantFolder, "project"),
      hermesHome: join(tenantFolder, "hermes-home"),
      sessions: 0,
      inputTokens: 0,
      outputTokens: 0,
      ownerPrincipal: owner.principal,
      name: "resume-del",
    });
  }
  {
    const tenantFolder = join(dataDir, "storage", owner.principal, SHARED_TEAM);
    mkdirSync(join(tenantFolder, "project"), { recursive: true });
    mkdirSync(join(tenantFolder, "hermes-home"), { recursive: true });
    state.registry.upsert({
      tenantId: SHARED_TEAM,
      variant: "co-architect",
      status: "ready",
      createdAt: new Date().toISOString(),
      projectDir: join(tenantFolder, "project"),
      hermesHome: join(tenantFolder, "hermes-home"),
      sessions: 0,
      inputTokens: 0,
      outputTokens: 0,
      ownerPrincipal: owner.principal,
      name: SHARED_TEAM,
      teamKind: "shared",
      ownerGroup: "resume-group",
    });
    state.turns.record(SHARED_TEAM, { sessionId: "sh-1", exitCode: 0, finalText: "shared answer", inputTokens: 1, outputTokens: 1 });
  }
  server = createServer(state);
  baseUrl = `http://127.0.0.1:${server.port}`;
});

afterAll(() => {
  server?.stop(true);
  if (state) {
    for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) {
      try {
        (store as { close?: () => void }).close?.();
      } catch {
        /* best effort */
      }
    }
  }
});

const cookieCache = new Map<string, string>();
async function cookieFor(loginId: string, password: string, fresh = false): Promise<string> {
  // Login is rate-limited — one session per user for the whole file. Tests that
  // deliberately KILL a session must pass fresh=true (and drop the cache afterwards).
  const cacheKey = `${server?.port ?? ""}:${loginId}`;
  if (!fresh) {
    const cached = cookieCache.get(cacheKey);
    if (cached) return cached;
  }
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-requested-with": "co-workspace" },
    body: JSON.stringify({ loginId, password }),
    redirect: "manual",
  });
  expect(res.status).toBe(200);
  const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  cookieCache.set(cacheKey, cookie);
  return cookie;
}

/** Jar-free raw POST: chunked body so the test can pause MID-BODY and mutate gateway
 * state inside the route's body-await window (node:http bypasses Bun's fetch cookie jar). */
function rawPost(team: string, cookie: string, bodyChunks: string[], pauseMs = 0, key?: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const payload = bodyChunks.join("");
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port: server!.port,
        path: `/tenants/${team}/history/query`,
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(payload),
          cookie,
          "x-requested-with": "co-workspace",
          ...(key ? { authorization: `Bearer ${key}` } : {}),
        },
      },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on("error", reject);
    let i = 0;
    const writeNext = () => {
      if (i >= bodyChunks.length) {
        req.end();
        return;
      }
      req.write(bodyChunks[i]!);
      i++;
      if (pauseMs > 0 && i === 1) {
        setTimeout(writeNext, pauseMs); // hold the request mid-body
      } else {
        writeNext();
      }
    };
    writeNext();
  });
}

function query(team: string, cookie: string, body: unknown, csrf = true): Promise<Response> {
  return fetch(`${baseUrl}/tenants/${team}/history/query`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie,
      ...(csrf ? { "x-requested-with": "co-workspace" } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe("history/query endpoint — authorization", () => {
  test("the owner queries their own team; the response is minimal-field and no-store", async () => {
    const cookie = await cookieFor("owner", "resume-password-1");
    const res = await query(TEAM_A, cookie, {});
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { results: Array<Record<string, unknown>>; nextBeforeSeq: number };
    expect(body.results).toHaveLength(20);
    expect(body.nextBeforeSeq).toBe(6);
    // Field minimality: ONLY what the workspace view needs (no principal/session/tokens).
    for (const row of body.results) {
      expect(Object.keys(row).sort()).toEqual(["at", "finalText", "seq"]);
    }
  });

  test("no session → 401; an unrelated principal → 403 (no cross-team access)", async () => {
    const noAuth = await query(TEAM_A, "", {});
    expect(noAuth.status).toBe(401);
    const other = await cookieFor("other", "resume-password-2");
    const cross = await query(TEAM_A, other, {});
    expect(cross.status).toBe(403);
  });

  test("the CSRF guard applies to the mutating verb", async () => {
    const cookie = await cookieFor("owner", "resume-password-1");
    const res = await query(TEAM_A, cookie, {}, false);
    expect(res.status).toBe(403);
  });

  test("an unknown tenant → 404", async () => {
    const cookie = await cookieFor("owner", "resume-password-1");
    const res = await query("resume-missing", cookie, {});
    expect(res.status).toBe(404);
  });

  test("browser sessions ONLY: a valid API key without a session is rejected 401", async () => {
    // History-route review: the endpoint is a browser-session surface — a keycaller
    // (no cookie) must never inherit access through open mode or a configured key.
    const res = await fetch(`${baseUrl}/tenants/${TEAM_A}/history/query`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-requested-with": "co-workspace", authorization: `Bearer ${API_KEY}` },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: string }).error).toContain("sign-in required");
  });
});

describe("history/query endpoint — bounded body validation (review)", () => {
  test("malformed JSON → 400; non-object payloads → 400 (no silent {} fallback)", async () => {
    const cookie = await cookieFor("owner", "resume-password-1");
    const malformed = await fetch(`${baseUrl}/tenants/${TEAM_A}/history/query`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, "x-requested-with": "co-workspace" },
      body: '{"query": "unterminated',
    });
    expect(malformed.status).toBe(400);
    for (const raw of ["[1,2,3]", '"a string"', "7", "null"]) {
      const res = await fetch(`${baseUrl}/tenants/${TEAM_A}/history/query`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie, "x-requested-with": "co-workspace" },
        body: raw,
      });
      expect(res.status).toBe(400);
    }
  });

  test("an over-cap body → typed 413 before any parse", async () => {
    const cookie = await cookieFor("owner", "resume-password-1");
    const big = `{"query":"${"x".repeat(5000)}"}`;
    const res = await fetch(`${baseUrl}/tenants/${TEAM_A}/history/query`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, "x-requested-with": "co-workspace" },
      body: big,
    });
    expect(res.status).toBe(413);
    expect(((await res.json()) as { error: string }).error).toContain("4096");
  });
});

describe("history/query endpoint — state changes during the body await (review)", () => {
  test("scrub-sealing WHILE the body is in flight blocks the very request (post-await re-check)", async () => {
    const cookie = await cookieFor("owner", "resume-password-1");
    // The request sits mid-body while the team is sealed — the pre-parse gate saw an
    // unsealed team; the post-await re-check must still refuse with 409.
    const pending = rawPost(TEAM_A, cookie, ['{"query":"filler', ' answer 9"}'], 250);
    await Bun.sleep(60); // the first chunk reached the route; the pre-parse gates passed
    state!.variables.createScrubPendingMarker({ tenantId: TEAM_A, turnId: "s-mid", runtime: "hermes", entries: [] });
    state!.variables.markScrubSealed(TEAM_A, "s-mid");
    const res = await pending;
    expect(res.status).toBe(409);
    expect((JSON.parse(res.body) as { code?: string }).code).toBe("scrub_sealed");
    state!.variables.clearScrubPendingForTenant(TEAM_A);
    // Unsealed again: the same request shape succeeds (state actually took effect).
    const after = await query(TEAM_A, cookie, { query: "filler answer 9" });
    expect(after.status).toBe(200);
  });

  test("sign-out WHILE the body is in flight expires the very request (fresh session re-resolution)", async () => {
    // A THROWAWAY session: signing out must not poison the file's cached owner cookie.
    const cookie = await cookieFor("owner", "resume-password-1", true);
    const pending = rawPost(TEAM_A, cookie, ['{"query":"filler', ' answer 9"}'], 250);
    await Bun.sleep(60); // pre-parse gates passed with the session still valid
    // Ordinary state change: the user signs out (the session becomes invalid server-side).
    await fetch(`${baseUrl}/auth/logout`, {
      method: "POST",
      headers: { cookie, "x-requested-with": "co-workspace" },
    });
    const res = await pending;
    expect(res.status).toBe(401); // the post-await session re-resolution refuses
    expect((JSON.parse(res.body) as { error: string }).error).toContain("sign-in required");
    cookieCache.clear(); // the killed session is cached — later tests re-login
  });

  test("team deletion WHILE the body is in flight 404s the very request (fresh registry re-read)", async () => {
    const cookie = await cookieFor("owner", "resume-password-1");
    const pending = rawPost("resume-del", cookie, ['{"query":"', 'x"}'], 250);
    await Bun.sleep(60); // pre-parse gates passed with the team still registered
    await fetch(`${baseUrl}/tenants/resume-del`, {
      method: "DELETE",
      headers: { cookie, "x-requested-with": "co-workspace" },
    });
    const res = await pending;
    expect(res.status).toBe(404);
    expect((JSON.parse(res.body) as { error: string }).error).toContain("not found");
  });

  test("archiving WHILE the body is in flight refuses the very request (409 tenant_archived)", async () => {
    const cookie = await cookieFor("owner", "resume-password-1");
    const pending = rawPost(TEAM_A, cookie, ['{"query":"filler', ' answer 9"}'], 250);
    await Bun.sleep(60); // pre-parse gates passed with the team unarchived
    const rec = state!.registry.get(TEAM_A)!;
    state!.registry.upsert({ ...rec, archivedAt: new Date().toISOString() }); // quarantine mid-body
    const res = await pending;
    try {
      expect(res.status).toBe(409);
      expect((JSON.parse(res.body) as { code?: string }).code).toBe("tenant_archived");
    } finally {
      state!.registry.upsert(rec); // restore even if the assertion fires
    }
    expect((await query(TEAM_A, cookie, {})).status).toBe(200);
  });

  test("GET /history refuses archived-team reads (409, same quarantine rule)", async () => {
    const cookie = await cookieFor("owner", "resume-password-1");
    try {
      const rec = state!.registry.get(TEAM_A)!;
      state!.registry.upsert({ ...rec, archivedAt: new Date().toISOString() });
      // Jar-free raw GET (explicit cookie, no redirect follow): the archived quarantine
      // answer must be the typed 409, whatever the fetch-level redirect layer does.
      const res = await new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = httpRequest(
          { host: "127.0.0.1", port: server!.port, path: `/tenants/${TEAM_A}/history`, method: "GET", headers: { cookie, "x-requested-with": "co-workspace" } },
          (r) => {
            let body = "";
            r.on("data", (c) => (body += c));
            r.on("end", () => resolve({ status: r.statusCode ?? 0, body }));
          },
        );
        req.on("error", reject);
        req.end();
      });
      expect(res.status).toBe(409);
      expect((JSON.parse(res.body) as { code?: string }).code).toBe("tenant_archived");
    } finally {
      const rec = state!.registry.get(TEAM_A);
      if (rec) state!.registry.upsert({ ...rec, archivedAt: undefined });
    }
    expect((await fetch(`${baseUrl}/tenants/${TEAM_A}/history`, { headers: { cookie } })).status).toBe(200);
  });

  test("shared-membership removal WHILE the body is in flight revokes the very request", async () => {
    const member = await cookieFor("other", "resume-password-2");
    const pending = rawPost(SHARED_TEAM, member, ['{"query":"shared', ' answer"}'], 250);
    await Bun.sleep(60); // pre-parse gates passed with the member still in the group
    state!.users.removeMembers("resume-group", [(state!.users.findByLoginId("other") as { principal: string }).principal]);
    const res = await pending;
    expect(res.status).toBe(403); // live re-resolution after the body await
    // Membership restored for any later scenario.
    state!.users.addMembers("resume-group", [(state!.users.findByLoginId("other") as { principal: string }).principal]);
    const restored = await query(SHARED_TEAM, member, {});
    expect(restored.status).toBe(200);
  });
});

describe("history/query endpoint — cursor, search, seal, purge/busy consistency", () => {
  test("pagination over the 25 seeded turns is bounded and exhaustive", async () => {
    const cookie = await cookieFor("owner", "resume-password-1");
    const p1 = (await (await query(TEAM_A, cookie, {})).json()) as { results: Array<{ seq: number }>; nextBeforeSeq: number | null };
    expect(p1.results).toHaveLength(20);
    const p2 = (await (await query(TEAM_A, cookie, { beforeSeq: p1.nextBeforeSeq })).json()) as { results: Array<{ seq: number }>; nextBeforeSeq: number | null };
    expect(p2.results).toHaveLength(5);
    expect(p2.nextBeforeSeq).toBeNull();
    const seqs = [...p1.results, ...p2.results].map((r) => r.seq);
    expect(new Set(seqs).size).toBe(25);
    expect(seqs).toEqual([...seqs].sort((a, b) => b - a));
  });

  test("Korean and punctuation-literal queries find OLD answers outside the first browse page", async () => {
    const cookie = await cookieFor("owner", "resume-password-1");
    const ko = (await (await query(TEAM_A, cookie, { query: KO_PHRASE })).json()) as { results: Array<{ seq: number; finalText: string }> };
    expect(ko.results.map((r) => r.seq)).toEqual([3]);
    expect(ko.results[0]!.finalText).toContain(KO_PHRASE);
    const punct = (await (await query(TEAM_A, cookie, { query: "(Q4)" })).json()) as { results: Array<{ seq: number }> };
    expect(punct.results.map((r) => r.seq)).toEqual([5]);
    // Empty query after a search = fresh browse.
    const browse = (await (await query(TEAM_A, cookie, { query: "   " })).json()) as { results: Array<{ seq: number }> };
    expect(browse.results).toHaveLength(20);
  });

  test("invalid cursors and sizes are rejected or clamped", async () => {
    const cookie = await cookieFor("owner", "resume-password-1");
    expect((await query(TEAM_A, cookie, { beforeSeq: 0 })).status).toBe(400);
    expect((await query(TEAM_A, cookie, { beforeSeq: -3 })).status).toBe(400);
    expect((await query(TEAM_A, cookie, { beforeSeq: "2" })).status).toBe(400);
    expect((await query(TEAM_A, cookie, { query: 7 })).status).toBe(400);
    const big = (await (await query(TEAM_A, cookie, { pageSize: 100 })).json()) as { results: unknown[] };
    expect(big.results.length).toBeLessThanOrEqual(50);
  });

  test("scrub-seal blocks NEW reads; clearing the seal restores the retained rows", async () => {
    const cookie = await cookieFor("owner", "resume-password-1");
    // Seal the way the runtime does: a pending marker exists, then the scrub stage seals it.
    state!.variables.createScrubPendingMarker({ tenantId: TEAM_A, turnId: "s-3", runtime: "hermes", entries: [] });
    state!.variables.markScrubSealed(TEAM_A, "s-3");
    const sealed = await query(TEAM_A, cookie, {});
    expect(sealed.status).toBe(409);
    expect(((await sealed.json()) as { code?: string }).code).toBe("scrub_sealed");
    // Purge completion clears the markers (turn summaries are OUTSIDE the runtime purge
    // scope per the baseline) — the query serves the retained excerpts again.
    state!.variables.clearScrubPendingForTenant(TEAM_A);
    const unsealed = (await (await query(TEAM_A, cookie, {})).json()) as { results: unknown[] };
    expect(unsealed.results).toHaveLength(20);
  });

  test("purge refuses while a turn is busy (existing gate); the unsealed read-only query serves", async () => {
    const cookie = await cookieFor("owner", "resume-password-1");
    // Purge preconditions run sealed-first, so seal the team before exercising the busy gate.
    state!.variables.createScrubPendingMarker({ tenantId: TEAM_A, turnId: "s-4", runtime: "hermes", entries: [] });
    state!.variables.markScrubSealed(TEAM_A, "s-4");
    state!.activeProcs.set(TEAM_A, { kill: () => {} } as never);
    try {
      await expect(purgeTenantTranscripts(state!, TEAM_A, "owner")).rejects.toMatchObject({ status: 409, code: "turn_active" });
      // While the seal holds, new reads stay blocked (design: "Block new history query
      // reads while the team is scrub-sealed").
      expect((await query(TEAM_A, cookie, {})).status).toBe(409);
    } finally {
      state!.activeProcs.delete(TEAM_A);
      state!.variables.clearScrubPendingForTenant(TEAM_A);
    }
    // Unsealed + an active turn (busy): the read-only bounded query serves consistently.
    const during = await query(TEAM_A, cookie, { query: "filler answer 9" });
    expect(during.status).toBe(200);
    const body = (await during.json()) as { results: Array<{ seq: number }> };
    expect(body.results.map((r) => r.seq)).toEqual([9]);
  });

  test("no query text reaches the audit log; search stays out of URLs by construction", async () => {
    const cookie = await cookieFor("owner", "resume-password-1");
    await query(TEAM_A, cookie, { query: KO_PHRASE });
    const entries = JSON.stringify(state!.audit.list(200));
    expect(entries).not.toContain(KO_PHRASE);
    // URL carries no search text (body-only transport).
    expect(`${baseUrl}/tenants/${TEAM_A}/history/query`).not.toContain(encodeURIComponent(KO_PHRASE));
  });

  test("GET /history stays compatible: full records, same endpoint shape", async () => {
    const cookie = await cookieFor("owner", "resume-password-1");
    const res = await fetch(`${baseUrl}/tenants/${TEAM_A}/history`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { turns: Array<Record<string, unknown>> };
    expect(body.turns.length).toBeGreaterThan(15);
    expect(Object.keys(body.turns[0]!)).toContain("finalText");
    expect(Object.keys(body.turns[0]!)).toContain("actingPrincipal");
  });
});
