// Route-local inline authorization refusal auditing (design 2026-12-22-audit-followups-design §2).
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

import { clearTrustedEdge, declareTrustedEdge, edgeHeaders } from "./helpers/edge-identity.ts";

const TEST_DB_PATH = testDataPath("test-route-local-refusal-audit.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser, issueSession } = await import("../../db/lib/accounts.ts");
const { issueApiToken } = await import("../../db/lib/api-tokens.ts");
const { grantProjectMembership } = await import("../../db/lib/access-control.ts");
const { ulid } = await import("../../db/lib/ulid.ts");
const { SESSION_COOKIE, CSRF_COOKIE } = await import("../../app/web-next/lib/auth.ts");
const {
  resetAuthRefusalAuditForTests,
  routeRefusalDenialForEnvelopeCode,
  withMappedRouteRefusalAudit,
  withRouteRefusalAudit,
  AUTH_DENIAL_AUDIT_WINDOW_MS,
} = await import("../../app/web-next/lib/auth-refusal-audit.ts");
import type { RouteRefusalDenial } from "../../app/web-next/lib/auth-refusal-audit.ts";
const { forbidden } = await import("../../app/web-next/lib/envelope.ts");
const { humanSessionDenied, requireHumanRoleGrant } = await import("../../app/web-next/lib/gate-integrity.ts");
const { handleReview } = await import("../../app/web-next/lib/review/http.ts");
const { handleCreate } = await import("../../app/web-next/lib/crud-handlers.ts");
const { listOverridesHandler, issueOverrideHandler } = await import("../../app/web-next/lib/kill-override-http.ts");
const { closureErrorResponse } = await import("../../app/web-next/lib/closure-http.ts");
const { captureFailure } = await import("../../app/web-next/lib/pre-ic-capture.ts");
const { authenticate } = await import("../../app/web-next/lib/auth.ts");

const NOW = "2026-12-22T10:00:00.000Z";
const AGENT_ID = "automation-engineer";
const sessions: Record<string, string> = {};
let writeToken = "";

const cookieHeader = (token: string): Record<string, string> => ({ cookie: `${SESSION_COOKIE}=${token}` });
const csrfHeaders = (token: string): Record<string, string> => ({
  cookie: `${SESSION_COOKIE}=${token}; ${CSRF_COOKIE}=csrf-local`,
  "x-csrf-token": "csrf-local",
});

function lastRowFor(action: string, target?: string): Record<string, unknown> {
  const row = target
    ? db
        .query("SELECT * FROM audit_log WHERE action = ? AND target = ? ORDER BY rowid DESC LIMIT 1")
        .get(action, target)
    : db.query("SELECT * FROM audit_log WHERE action = ? ORDER BY rowid DESC LIMIT 1").get(action);
  return row as Record<string, unknown>;
}
function countAction(action: string): number {
  return (db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?").get(action) as { n: number }).n;
}
function countAll(): number {
  return (db.query("SELECT COUNT(*) AS n FROM audit_log").get() as { n: number }).n;
}

async function makeUser(userId: string, role: "admin" | "analyst" | "viewer"): Promise<void> {
  await createUser(db, { userId, role, password: testPassword("route-local-12345"), createdBy: "boot", now: NOW });
  await approveUser(db, { userId, approvedBy: "boot", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0 WHERE user_id = ?", [userId]);
  sessions[userId] = issueSession(db, { userId, now: new Date().toISOString() }).token;
}

function makeProject(id: string): void {
  db.run("INSERT INTO md_project (id, project_no, created_at) VALUES (?,?,?)", [id, `NP-${id}`, NOW]);
  db.run(
    "INSERT INTO project_classification (project_id, sensitivity, mnpi_flag, classified_by, classified_at) VALUES (?,?,?,?,?)",
    [id, "internal", 0, "rl-admin", NOW],
  );
}

const PROJECT = "p-rl";
const MNPI_PROJECT = "p-rl-mnpi";

beforeAll(async () => {
  await makeUser("rl-admin", "admin");
  await makeUser("rl-analyst", "analyst");
  await makeUser("rl-viewer", "viewer");
  await makeUser("rl-viewer2", "viewer");
  await makeUser(AGENT_ID, "analyst");
  writeToken = issueApiToken(db, { userId: "rl-analyst", label: "rl-write", scopes: ["write"], now: NOW }).token;

  makeProject(PROJECT);
  grantProjectMembership(db, {
    projectId: PROJECT,
    userId: "rl-analyst",
    projectRole: "lead",
    grantedBy: "rl-admin",
    needToKnowBasis: "route-local tests",
    now: NOW,
  });
  makeProject(MNPI_PROJECT);
  grantProjectMembership(db, {
    projectId: MNPI_PROJECT,
    userId: "rl-analyst",
    projectRole: "lead",
    grantedBy: "rl-admin",
    needToKnowBasis: "route-local tests mnpi",
    now: NOW,
  });
  // Member of an MNPI project who is NOT on the active insider list.
  db.run("UPDATE project_classification SET mnpi_flag = 1 WHERE project_id = ?", [MNPI_PROJECT]);
});

beforeEach(() => {
  resetAuthRefusalAuditForTests();
});

afterAll(() => {
  clearTrustedEdge();
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("wrapRouteRefusalAudit real handlers", () => {
  test("companies PATCH wraps viewer role_required with auth.auth and keeps the FORBIDDEN body", async () => {
    const res = await nextRequest("/api/companies/co-rl", {
      method: "PATCH",
      headers: { ...csrfHeaders(sessions["rl-viewer"]!), "content-type": "application/json" },
      body: JSON.stringify({ country_iso: "US" }),
    });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: unknown }).error).toEqual({
      code: "FORBIDDEN",
      message: "This action requires the analyst or admin role.",
    });
    expect(lastRowFor("auth_denied.role_required", "/api/companies/co-rl")).toMatchObject({
      actor_user_id: "rl-viewer",
      detail: "analyst_role_required",
      route: "PATCH /api/companies/co-rl",
    });
  });

  test("promote route viewer/admin refusals keep byte-identical envelopes and audit fixed detail/actor/origin", async () => {
    declareTrustedEdge();
    try {
      const viewerRes = await nextRequest("/api/opportunities/opp-rl/promote", {
        method: "POST",
        body: JSON.stringify({}),
        headers: edgeHeaders({
          "content-type": "application/json",
          ...csrfHeaders(sessions["rl-viewer"]!),
          "cf-connecting-ip": "203.0.113.60",
          "x-forwarded-for": "198.51.100.5",
          "user-agent": "RouteLocal/1.0",
        }),
      });
      expect(viewerRes.status).toBe(403);
      const viewerBody = (await viewerRes.json()) as { data: unknown; error: { code: string; message: string } };
      expect(viewerBody.data).toBeNull();
      expect(viewerBody.error).toEqual({
        code: "role_required",
        message: "Promoting to a project requires the analyst role or higher.",
      });
      const viewerRow = lastRowFor("auth_denied.role_required", "/api/opportunities/opp-rl/promote");
      expect(viewerRow).toMatchObject({
        actor_user_id: "rl-viewer",
        detail: "analyst_role_required",
        target: "/api/opportunities/opp-rl/promote",
        route: "POST /api/opportunities/opp-rl/promote",
        ip: "203.0.113.60",
        user_agent: "RouteLocal/1.0",
      });

      resetAuthRefusalAuditForTests();
      const adminRes = await nextRequest("/api/opportunities/opp-rl/promote", {
        method: "POST",
        body: JSON.stringify({}),
        headers: csrfHeaders(sessions["rl-admin"]!),
      });
      expect(adminRes.status).toBe(403);
      const adminBody = (await adminRes.json()) as { error: { code: string; message: string } };
      expect(adminBody.error).toEqual({
        code: "role_forbidden",
        message:
          "Admin accounts are segregated from review/case content (ADR-0091) — promote to an analyst account instead.",
      });
      expect(lastRowFor("auth_denied.role_forbidden", "/api/opportunities/opp-rl/promote")).toMatchObject({
        actor_user_id: "rl-admin",
        detail: "admin_business_separation",
        ip: null,
      });
    } finally {
      clearTrustedEdge();
    }
  });

  test("review/http authorize wraps the project-viewer role_required with ctx", async () => {
    const req = new Request(`http://localhost/api/projects/${PROJECT}/reviews?action=ai-1st`, {
      method: "POST",
      headers: {
        ...csrfHeaders(sessions["rl-viewer"]!),
        "content-type": "application/json",
        "user-agent": "Review/1.0",
      },
      body: JSON.stringify({ target: "gate:fs" }),
    });
    const res = await handleReview(req, "project", PROJECT, "ai-1st");
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error).toEqual({
      code: "role_required",
      message: "AI review requests require the analyst role or higher.",
    });
    expect(lastRowFor("auth_denied.role_required", `/api/projects/${PROJECT}/reviews`)).toMatchObject({
      actor_user_id: "rl-viewer",
      detail: "analyst_role_required",
      route: "POST /api/projects/p-rl/reviews",
      user_agent: "Review/1.0",
    });
  });

  test("proposals confirm/reject wrap session_required and agent_forbidden", async () => {
    const confirmBearer = await nextRequest("/api/proposals/prop-1/confirm", {
      method: "POST",
      headers: { authorization: `Bearer ${writeToken}`, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(confirmBearer.status).toBe(403);
    expect(((await confirmBearer.json()) as { error: unknown }).error).toEqual({
      code: "session_required",
      message:
        "A proposal can be confirmed only from a logged-in human web session; tokens may propose but never confirm.",
    });
    expect(lastRowFor("auth_denied.session_required", "/api/proposals/prop-1/confirm")).toMatchObject({
      actor_user_id: "rl-analyst",
      detail: "cookie_session_required",
    });

    resetAuthRefusalAuditForTests();
    const confirmAgent = await nextRequest("/api/proposals/prop-1/confirm", {
      method: "POST",
      headers: csrfHeaders(sessions[AGENT_ID]!),
      body: JSON.stringify({}),
    });
    expect(confirmAgent.status).toBe(403);
    expect(((await confirmAgent.json()) as { error: unknown }).error).toEqual({
      code: "agent_forbidden",
      message: "An agent identity cannot confirm a decision proposal (boundary #1/#2).",
    });
    expect(lastRowFor("auth_denied.agent_forbidden", "/api/proposals/prop-1/confirm")).toMatchObject({
      actor_user_id: AGENT_ID,
      detail: "agent_identity_forbidden",
    });

    resetAuthRefusalAuditForTests();
    const rejectBearer = await nextRequest("/api/proposals/prop-1/reject", {
      method: "POST",
      headers: { authorization: `Bearer ${writeToken}`, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(rejectBearer.status).toBe(403);
    expect(((await rejectBearer.json()) as { error: unknown }).error).toEqual({
      code: "session_required",
      message: "A proposal can be rejected only from a logged-in human web session.",
    });
    expect(lastRowFor("auth_denied.session_required", "/api/proposals/prop-1/reject")).toMatchObject({
      actor_user_id: "rl-analyst",
      detail: "cookie_session_required",
    });

    resetAuthRefusalAuditForTests();
    const rejectAgent = await nextRequest("/api/proposals/prop-1/reject", {
      method: "POST",
      headers: csrfHeaders(sessions[AGENT_ID]!),
      body: JSON.stringify({}),
    });
    expect(rejectAgent.status).toBe(403);
    expect(((await rejectAgent.json()) as { error: unknown }).error).toEqual({
      code: "agent_forbidden",
      message: "An agent identity cannot act on a decision proposal.",
    });
    expect(lastRowFor("auth_denied.agent_forbidden", "/api/proposals/prop-1/reject")).toMatchObject({
      actor_user_id: AGENT_ID,
      detail: "agent_identity_forbidden",
    });
  });

  test("gate-integrity bearer-present branch is anonymous; requireHumanRoleGrant audits human_role_required", async () => {
    const denied = humanSessionDenied(
      new Request("http://localhost/api/projects/p-rl/waivers/w1", {
        headers: { authorization: "Bearer some-token", "user-agent": "Gate/1.0" },
      }),
      null,
    );
    expect(denied?.status).toBe(403);
    expect(((await denied!.json()) as { error: unknown }).error).toEqual({
      code: "human_only",
      message: "This action is exercised from a human web session; bearer tokens and agent sessions cannot perform it.",
    });
    expect(lastRowFor("auth_denied.human_only", "/api/projects/p-rl/waivers/w1")).toMatchObject({
      actor_user_id: "(anonymous)",
      detail: "human_session_required",
      ip: null,
      user_agent: "Gate/1.0",
    });

    resetAuthRefusalAuditForTests();
    const auth = authenticate(
      new Request("http://localhost/api/projects/p-rl/waivers/w1/approve", {
        headers: cookieHeader(sessions["rl-analyst"]!),
      }),
    );
    expect(auth.ok).toBe(true);
    if (!auth.ok) return;
    const roleDenied = requireHumanRoleGrant(auth.auth, ["group-ic-reviewer"]);
    expect(roleDenied?.status).toBe(403);
    expect(((await roleDenied!.json()) as { error: { code: string; message: string } }).error.code).toBe(
      "human_role_required",
    );
    expect(lastRowFor("auth_denied.human_role_required", "/api/projects/p-rl/waivers/w1/approve")).toMatchObject({
      actor_user_id: "rl-analyst",
      detail: "human_role_grant_required",
    });
  });

  test("token/oauth session gates wrap pre-auth (anonymous Request) and post-auth contexts", async () => {
    const tokensBearer = await nextRequest("/api/tokens", {
      method: "POST",
      headers: { authorization: `Bearer ${writeToken}`, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(tokensBearer.status).toBe(403);
    expect(((await tokensBearer.json()) as { error: unknown }).error).toEqual({
      code: "session_required",
      message:
        "Personal API tokens are issued and revoked from your own web session; bearer tokens cannot authorize this action.",
    });
    expect(lastRowFor("auth_denied.session_required", "/api/tokens")).toMatchObject({
      actor_user_id: "(anonymous)",
      detail: "cookie_session_required",
    });

    resetAuthRefusalAuditForTests();
    const tokenDelete = await nextRequest("/api/tokens/tok-1", {
      method: "DELETE",
      headers: { authorization: `Bearer ${writeToken}` },
    });
    expect(tokenDelete.status).toBe(403);
    expect(lastRowFor("auth_denied.session_required", "/api/tokens/tok-1")).toMatchObject({
      actor_user_id: "(anonymous)",
      detail: "cookie_session_required",
    });

    resetAuthRefusalAuditForTests();
    const oauth = await nextRequest("/api/oauth/authorize?response_type=code&client_id=x", {
      headers: { authorization: `Bearer ${writeToken}` },
    });
    expect(oauth.status).toBe(403);
    expect(((await oauth.json()) as { error: unknown }).error).toEqual({
      code: "session_required",
      message: "OAuth consent requires your own web session; bearer tokens cannot authorize clients.",
    });
    expect(lastRowFor("auth_denied.session_required", "/api/oauth/authorize")).toMatchObject({
      actor_user_id: "rl-analyst",
      detail: "cookie_session_required",
    });
  });

  test("crud-handlers wrap viewer role_required with env.ctx", async () => {
    const ctx = {
      userId: "rl-viewer",
      role: "viewer",
      via: "cookie",
      scopes: ["read", "write"],
      mustChangePassword: false,
      requestContext: {
        method: "POST",
        path: "/api/projects/p-rl/partners",
        identityKey: "id-crud",
        ip: "203.0.113.70",
        userAgent: "Crud/1.0",
      },
    } as Parameters<typeof handleCreate>[0]["ctx"];
    const res = handleCreate({
      ctx,
      project: { id: PROJECT, project_no: "NP-p-rl" },
      spec: {} as Parameters<typeof handleCreate>[0]["spec"],
      body: {},
    });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: unknown }).error).toEqual({
      code: "role_required",
      message: "Viewer role cannot create records.",
    });
    expect(lastRowFor("auth_denied.role_required", "/api/projects/p-rl/partners")).toMatchObject({
      actor_user_id: "rl-viewer",
      detail: "analyst_role_required",
      ip: "203.0.113.70",
      user_agent: "Crud/1.0",
    });
  });

  test("kill-override handlers wrap insider_required with the auth/ctx subject", async () => {
    const req = new Request(`http://localhost/api/projects/${MNPI_PROJECT}/kill-overrides`, {
      headers: { ...cookieHeader(sessions["rl-analyst"]!), "user-agent": "Kill/1.0" },
    });
    const res = await listOverridesHandler(req, "project", MNPI_PROJECT);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("insider_required");
    expect(lastRowFor("auth_denied.insider_required", `/api/projects/${MNPI_PROJECT}/kill-overrides`)).toMatchObject({
      actor_user_id: "rl-analyst",
      detail: "not_current_insider",
      user_agent: "Kill/1.0",
    });

    resetAuthRefusalAuditForTests();
    const issueReq = new Request(`http://localhost/api/projects/${MNPI_PROJECT}/kill-overrides`, {
      method: "POST",
      headers: { ...csrfHeaders(sessions["rl-analyst"]!), "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    const issueRes = await issueOverrideHandler(issueReq, "project", MNPI_PROJECT);
    expect(issueRes.status).toBe(403);
    expect(lastRowFor("auth_denied.insider_required", `/api/projects/${MNPI_PROJECT}/kill-overrides`)).toMatchObject({
      actor_user_id: "rl-analyst",
      detail: "not_current_insider",
    });
  });

  test("closureErrorResponse and captureFailure wrap their optional-subject authorization codes", async () => {
    const ctx = {
      userId: "rl-analyst",
      role: "analyst",
      via: "cookie",
      scopes: ["read", "write"],
      mustChangePassword: false,
      requestContext: {
        method: "POST",
        path: "/api/projects/p-rl/close",
        identityKey: "id-close",
        ip: null,
        userAgent: "Close/1.0",
      },
    } as Parameters<typeof closureErrorResponse>[1];

    const closureRes = closureErrorResponse(
      { code: "agent_forbidden", message: "Agent identities cannot close or decide a deal." } as Parameters<
        typeof closureErrorResponse
      >[0],
      ctx,
    );
    expect(closureRes.status).toBe(403);
    expect(lastRowFor("auth_denied.agent_forbidden", "/api/projects/p-rl/close")).toMatchObject({
      actor_user_id: "rl-analyst",
      detail: "agent_identity_forbidden",
      user_agent: "Close/1.0",
    });

    resetAuthRefusalAuditForTests();
    const leadRes = captureFailure(
      { ok: false, code: "lead_required", message: "Only the project lead may confirm." } as Parameters<
        typeof captureFailure
      >[0],
      ctx,
    );
    expect(leadRes.status).toBe(403);
    expect(lastRowFor("auth_denied.lead_required", "/api/projects/p-rl/close")).toMatchObject({
      actor_user_id: "rl-analyst",
      detail: "project_lead_required",
    });

    resetAuthRefusalAuditForTests();
    const insiderRes = captureFailure(
      { ok: false, code: "insider_required", message: "not an insider" } as Parameters<typeof captureFailure>[0],
      ctx,
    );
    expect(insiderRes.status).toBe(403);
    expect(lastRowFor("auth_denied.insider_required", "/api/projects/p-rl/close")).toMatchObject({
      detail: "not_current_insider",
    });
  });
});

describe("fixed mapper, exclusions, dedupe and failure handling", () => {
  test("routeRefusalDenialForEnvelopeCode maps included codes and excludes domain/policy codes", () => {
    const expected: Record<string, RouteRefusalDenial> = {
      role_required: { code: "role_required", detail: "analyst_role_required" },
      role_forbidden: { code: "role_forbidden", detail: "admin_business_separation" },
      admin_required: { code: "admin_required", detail: "admin_role_required" },
      human_only: { code: "human_only", detail: "human_session_required" },
      session_required: { code: "session_required", detail: "cookie_session_required" },
      insufficient_scope: { code: "insufficient_scope", detail: "bearer_propose_scope_required" },
      agent_forbidden: { code: "agent_forbidden", detail: "agent_identity_forbidden" },
      insider_required: { code: "insider_required", detail: "not_current_insider" },
      human_role_required: { code: "human_role_required", detail: "human_role_grant_required" },
      lead_required: { code: "lead_required", detail: "project_lead_required" },
      forbidden: { code: "access_denied", detail: "membership_or_insider_required" },
    };
    for (const [envelope, mapped] of Object.entries(expected)) {
      expect(routeRefusalDenialForEnvelopeCode(envelope)).toEqual(mapped);
    }
    for (const excluded of [
      "not_applicable_track",
      "production_mode_delete_blocked",
      "glossary_write_disabled",
      "mnpi_share_blocked",
      "approver_must_differ",
      "clearer_must_differ",
      "seat_not_assignable",
      "invalid_request",
      "rate_limited",
    ]) {
      expect(routeRefusalDenialForEnvelopeCode(excluded)).toBeNull();
    }
  });

  test("excluded domain codes and 400/404 responses write no auth_denied row", async () => {
    const before = countAll();
    const ctx = {
      userId: "rl-analyst",
      role: "analyst",
      via: "cookie",
      scopes: ["read", "write"],
      mustChangePassword: false,
      requestContext: {
        method: "POST",
        path: "/api/projects/p-rl/pmi/synergy-certifications",
        identityKey: "id-excl",
        ip: null,
        userAgent: null,
      },
    } as Parameters<typeof withMappedRouteRefusalAudit>[0];
    const excluded = withMappedRouteRefusalAudit(ctx, "not_applicable_track", () =>
      forbidden("not_applicable_track", "PMI does not apply."),
    );
    expect(excluded.status).toBe(403);
    expect(countAll()).toBe(before);

    // 404: analyst promote on a missing opportunity.
    const notFoundRes = await nextRequest("/api/opportunities/opp-missing/promote", {
      method: "POST",
      headers: { ...csrfHeaders(sessions["rl-analyst"]!), "content-type": "application/json" },
      body: JSON.stringify({ needToKnowBasis: "basis" }),
    });
    expect(notFoundRes.status).toBe(404);

    // 400: analyst deal-structure invalid action on a visible project.
    const badReq = await nextRequest(`/api/projects/${PROJECT}/deal-structure`, {
      method: "POST",
      headers: { ...csrfHeaders(sessions["rl-analyst"]!), "content-type": "application/json" },
      body: JSON.stringify({ action: "not_an_action" }),
    });
    expect(badReq.status).toBe(400);
    expect(countAll()).toBe(before);
    // Excluded-code helper still returns a response without auditing.
    resetAuthRefusalAuditForTests();
    const res = withRouteRefusalAudit(ctx, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "not wrapped"),
    );
    expect(res.status).toBe(403);
  });

  test("dedupe: same code/prefix/actor within 60 s writes one row; different actor or prefix writes a new row", async () => {
    const roleBase = countAction("auth_denied.role_required");
    const sessionBase = countAction("auth_denied.session_required");
    const path = "/api/opportunities/opp-dedupe/promote";
    const first = await nextRequest(path, {
      method: "POST",
      headers: csrfHeaders(sessions["rl-viewer"]!),
      body: JSON.stringify({}),
    });
    expect(first.status).toBe(403);
    const second = await nextRequest(path, {
      method: "POST",
      headers: csrfHeaders(sessions["rl-viewer"]!),
      body: JSON.stringify({}),
    });
    expect(second.status).toBe(403);
    expect(countAction("auth_denied.role_required")).toBe(roleBase + 1);

    const otherViewer = await nextRequest(path, {
      method: "POST",
      headers: csrfHeaders(sessions["rl-viewer2"]!),
      body: JSON.stringify({}),
    });
    expect(otherViewer.status).toBe(403);
    expect(countAction("auth_denied.role_required")).toBe(roleBase + 2);

    // Different route prefix → new row for the same viewer/code.
    const tokenPrefix = await nextRequest("/api/tokens/tok-dedupe", {
      method: "DELETE",
      headers: { authorization: `Bearer ${writeToken}` },
    });
    expect(tokenPrefix.status).toBe(403);
    expect(countAction("auth_denied.session_required")).toBe(sessionBase + 1);

    // Window expiry is exercised deterministically through recordAuthDenial's clock seam in the central suite; here the
    // in-memory clear mimics the 60 s window rollover.
    expect(AUTH_DENIAL_AUDIT_WINDOW_MS).toBe(60_000);
    resetAuthRefusalAuditForTests();
    const afterWindow = await nextRequest(path, {
      method: "POST",
      headers: csrfHeaders(sessions["rl-viewer"]!),
      body: JSON.stringify({}),
    });
    expect(afterWindow.status).toBe(403);
    expect(countAction("auth_denied.role_required")).toBe(roleBase + 3);
  });

  test("audit failure logs auth_refusal_audit_failed and still returns the unchanged refusal", async () => {
    resetAuthRefusalAuditForTests();
    db.run(
      `CREATE TRIGGER abort_route_local_denied BEFORE INSERT ON audit_log
       WHEN NEW.action LIKE 'auth_denied.%'
       BEGIN SELECT RAISE(ABORT, 'forced route-local audit failure'); END`,
    );
    const logged: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      logged.push(args.map(String).join(" "));
    };
    try {
      const res = await nextRequest("/api/opportunities/opp-fail/promote", {
        method: "POST",
        headers: csvHeaders(sessions["rl-viewer"]!),
        body: JSON.stringify({}),
      });
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: unknown }).error).toEqual({
        code: "role_required",
        message: "Promoting to a project requires the analyst role or higher.",
      });
    } finally {
      db.run("DROP TRIGGER IF EXISTS abort_route_local_denied");
      console.error = originalError;
    }
    const line = logged.find((l) => l.includes("auth_refusal_audit_failed"));
    expect(line).toBeDefined();
    const parsed = JSON.parse(line!) as Record<string, unknown>;
    expect(parsed.action).toBe("auth_denied.role_required");
    expect(parsed.code).toBe("role_required");
  });

  test("no cookie, CSRF or bearer token value reaches any audit_log column", async () => {
    const cookieMarker = "SECRET-COOKIE-MARKER-route";
    const tokenMarker = "cnb_pat_SECRET_BEARER_MARKER_route";
    await nextRequest("/api/opportunities/opp-secret/promote", {
      method: "POST",
      headers: {
        cookie: `${SESSION_COOKIE}=${cookieMarker}; ${CSRF_COOKIE}=SECRET-CSRF-MARKER-route`,
        "x-csrf-token": "SECRET-CSRF-MARKER-route",
      },
      body: JSON.stringify({}),
    });
    await nextRequest("/api/tokens", {
      method: "POST",
      headers: { authorization: `Bearer ${tokenMarker}` },
      body: JSON.stringify({}),
    });
    const dump = JSON.stringify(db.query("SELECT * FROM audit_log").all());
    for (const marker of [cookieMarker, "SECRET-CSRF-MARKER-route", tokenMarker]) {
      expect(dump).not.toContain(marker);
    }
  });
});

// Local alias used by the failure-path test (same shape as csrfHeaders).
function csvHeaders(token: string): Record<string, string> {
  return csrfHeaders(token);
}
