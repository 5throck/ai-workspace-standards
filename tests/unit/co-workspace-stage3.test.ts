/**
 * Stage 3-4 remaining-scope tests (2026-12-19 UI design):
 *
 *   - Operator work queue read model (`GET /admin/work-queue`): provisioning failures,
 *     tenant-loop export freshness, bounded audit signals; admin-only, uniform denials,
 *     no-store + Vary: Cookie.
 *   - Admin-read audit for user SEARCH (`user.search`; exports already audited).
 *   - Delegation ticket projection (stage 4): allowlisted read of the workspace ticket
 *     store — titles, descriptions, results, errors, fingerprints and history actors are
 *     never read or serialized; admin-only + flag-gated + audited.
 *   - Stage 5 automated accessibility baseline: WCAG AA contrast of the design tokens
 *     (both themes) computed from the shipped CSS, and reduced-motion coverage.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { handleRequest } from "../../services/co-workspace/src/server";
import { createState } from "../../services/co-workspace/src/state";
import { readDelegationTickets } from "../../services/co-workspace/src/atlas";
import { tenantLoopRegistryPath } from "../../services/co-workspace/src/tenant-loop";
import type { GatewayState } from "../../services/co-workspace/src/state";

const ROOTS: string[] = [];
const CLOSEABLE: Array<{ close(): void }> = [];
const WEB = join(import.meta.dir, "..", "..", "services", "co-workspace", "web");

afterAll(() => {
  for (const h of CLOSEABLE) {
    try {
      h.close();
    } catch {
      /* best effort */
    }
  }
  for (const d of ROOTS) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function makeState(name: string, env: Record<string, string> = {}): { state: GatewayState; ws: string } {
  const root = mkdtempSync(join(tmpdir(), `gw-stage3-${name}-`));
  ROOTS.push(root);
  const ws = join(root, "ws");
  mkdirSync(join(ws, "templates", "co-architect"), { recursive: true });
  writeFileSync(join(ws, "templates", "co-architect", "variant.json"), JSON.stringify({ name: "co-architect", version: "0.1.0", status: "stable" }));
  const state = createState(
    loadConfig({
      CO_WORKSPACE_DATA_DIR: join(root, "data"),
      CO_WORKSPACE_WORKSPACE_DIR: ws,
      CO_WORKSPACE_VARIANTS: "co-architect",
      CO_WORKSPACE_LOGIN_REQUIRED: "false",
      ...env,
    }),
  );
  for (const s of [state.variables, state.registry, state.turns, state.users, state.audit]) CLOSEABLE.push(s);
  return { state, ws };
}

function adminToken(state: GatewayState, name = "root-s3"): string {
  const admin = state.users.createUser({ email: `${name}@s3.test`, name, password: "password-1", role: "admin" })!;
  return state.users.createSession(admin.id);
}
function userToken(state: GatewayState, name = "alice"): string {
  const user = state.users.createUser({ email: `${name}@s3.test`, name, password: "password-1", role: "user" })!;
  return state.users.createSession(user.id);
}
function send(state: GatewayState, path: string, opts: { method?: string; token?: string } = {}): Promise<Response> {
  const headers: Record<string, string> = { "x-requested-with": "co-workspace" };
  if (opts.token) headers.cookie = `gw_session=${opts.token}`;
  return handleRequest(state, new Request(`http://127.0.0.1${path}`, { method: opts.method ?? "GET", headers }));
}
function seedTenant(state: GatewayState, tenantId: string, status: "ready" | "failed", owner: string, error?: string) {
  state.registry.upsert({
    tenantId,
    variant: "co-architect",
    status,
    createdAt: new Date().toISOString(),
    projectDir: "/unused/p",
    hermesHome: "/unused/h",
    sessions: 0,
    inputTokens: 0,
    outputTokens: 0,
    ownerPrincipal: owner,
    name: `team-${tenantId}`,
    ...(error ? { error } : {}),
  });
}

// ── Work queue ──────────────────────────────────────────────────────────────

describe("GET /admin/work-queue — operator work queue read model", () => {
  test("admin receives provisioning failures + tenant-loop status + bounded audit signals", async () => {
    const { state, ws } = makeState("wq", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    const tok = adminToken(state);
    const alice = state.users.createUser({ email: "wq-alice@s3.test", name: "Alice", password: "password-1", role: "user" })!;
    seedTenant(state, "wq-failed", "failed", alice.principal, "scaffold exploded (redacted test string)");
    seedTenant(state, "wq-ok", "ready", alice.principal);
    // Recent audit activity (login failure + a denied access signal).
    state.audit.record("wq-prober", "login.failed", undefined, "bad password");
    state.audit.record("wq-prober", "tenant.access.denied", "wq-ok", "owner=x");
    const res = await send(state, "/admin/work-queue", { token: tok });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("vary")).toBe("Cookie");
    const body = (await res.json()) as {
      asOf: string;
      provisioningFailures: Array<{ tenantId: string; variant: string; error: string | null }>;
      tenantLoop: { status: string; writtenAt: string | null };
      auditSignals: { windowMinutes: number; loginFailed: number; accessDenied: number };
    };
    expect(body.provisioningFailures.map((f) => f.tenantId)).toEqual(["wq-failed"]);
    expect(body.provisioningFailures[0]!.error).toContain("scaffold exploded");
    expect(body.tenantLoop.status).toBe("missing"); // no export file yet
    expect(body.auditSignals).toEqual({ windowMinutes: 60, loginFailed: 1, accessDenied: 1 });
    expect(new Date(body.asOf).getTime()).toBeGreaterThan(0);

    // A fresh export → status "ok"; an old writtenAt → "stale".
    const exportPath = tenantLoopRegistryPath(ws);
    mkdirSync(join(ws, ".pipeline-state"), { recursive: true });
    writeFileSync(exportPath, JSON.stringify({ schemaVersion: 1, writtenAt: new Date().toISOString(), tenants: [] }));
    const fresh = (await (await send(state, "/admin/work-queue", { token: tok })).json()) as { tenantLoop: { status: string } };
    expect(fresh.tenantLoop.status).toBe("ok");
    writeFileSync(exportPath, JSON.stringify({ schemaVersion: 1, writtenAt: "2026-01-01T00:00:00.000Z", tenants: [{ tenantId: "t" }] }));
    const stale = (await (await send(state, "/admin/work-queue", { token: tok })).json()) as { tenantLoop: { status: string } };
    expect(stale.tenantLoop.status).toBe("stale");
  });

  test("non-admin gets the uniform 403; signed-out gets 401", async () => {
    const { state } = makeState("wq-deny");
    const tok = userToken(state);
    const denied = await send(state, "/admin/work-queue", { token: tok });
    expect(denied.status).toBe(403);
    expect(await denied.text()).toBe(JSON.stringify({ error: "forbidden" }, null, 2));
    const anon = await send(state, "/admin/work-queue");
    expect(anon.status).toBe(401);
  });
});

// ── Audit: user search ──────────────────────────────────────────────────────

describe("admin-read audit — user search", () => {
  test("GET /admin/users?q= writes a user.search row with the terms; a plain listing does not", async () => {
    const { state } = makeState("audit-search");
    const tok = adminToken(state);
    userToken(state, "searchable-one");
    userToken(state, "other-two");
    await send(state, "/admin/users?q=searchable", { token: tok });
    const rows = state.audit.list(50).filter((e) => e.action === "user.search");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.detail).toContain('terms="searchable"');
    await send(state, "/admin/users", { token: tok });
    expect(state.audit.list(50).filter((e) => e.action === "user.search")).toHaveLength(1);
  });
});

// ── Delegation projection ───────────────────────────────────────────────────

const SECRET_TITLE = "SECRET TITLE — should never leave the parser";
const SECRET_DESC = "SECRET DESCRIPTION with private pointer PRIV-12345";
const SECRET_RESULT = "SECRET RESULT do not show";
const SECRET_FP = "sha256:deadbeefcafebabe";

function writeTickets(ws: string) {
  mkdirSync(join(ws, "tickets", "governance"), { recursive: true });
  writeFileSync(
    join(ws, "tickets", "T-20261219-001.yaml"),
    `schemaVersion: 1
id: T-20261219-001
fingerprint: ${SECRET_FP}
kind: manual
title: ${SECRET_TITLE}
priority: normal
status: waiting
created_at: '2026-12-19T09:00:00.000+09:00'
result: ${SECRET_RESULT}
error: null
description: >-
  ${SECRET_DESC}
history:
  - at: '2026-12-19T09:00:00.000+09:00'
    from: null
    to: backlog
    actor: secret-actor
`,
  );
  writeFileSync(
    join(ws, "tickets", "governance", "T-20261102-002.yaml"),
    `id: T-20261102-002
kind: manual
title: ${SECRET_TITLE}
priority: high
status: done
created_at: '2026-11-02T09:52:40.651+09:00'
description: >-
  ${SECRET_DESC}
`,
  );
  writeFileSync(join(ws, "tickets", "not-a-ticket.txt"), "ignored");
}

describe("Stage 4 — delegation ticket projection (allowlisted, redacted)", () => {
  test("readDelegationTickets returns ONLY allowlisted fields — titles/descriptions/results/fingerprints/history never enter the projection", () => {
    const { ws } = makeState("del-read");
    writeTickets(ws);
    const view = readDelegationTickets(ws);
    expect(view.status).toBe("ok");
    expect(view.rows.map((r) => r.ref).sort()).toEqual(["T-20261102-002", "T-20261219-001"]);
    const serialized = JSON.stringify(view);
    for (const secret of [SECRET_TITLE, SECRET_DESC, SECRET_RESULT, SECRET_FP, "secret-actor", "PRIV-12345", "history", "fingerprint"]) {
      expect(serialized, secret).not.toContain(secret);
    }
    for (const row of view.rows) {
      expect(Object.keys(row).sort()).toEqual(["actions", "createdAt", "kind", "priority", "ref", "source", "status"]);
      expect(row.actions).toEqual([]); // no executable action until a reviewed action contract
    }
    const byRef = new Map(view.rows.map((r) => [r.ref, r]));
    expect(byRef.get("T-20261219-001")).toEqual({
      ref: "T-20261219-001",
      kind: "manual",
      status: "waiting",
      priority: "normal",
      createdAt: "2026-12-19", // coarse (date precision)
      source: "tickets",
      actions: [],
    });
    expect(byRef.get("T-20261102-002")!.source).toBe("governance");
  });

  test("missing store → status absent, empty rows", () => {
    const { ws } = makeState("del-absent");
    const view = readDelegationTickets(ws);
    expect(view).toEqual({ status: "absent", rows: [], skipped: 0, total: 0 });
  });

  test("GET /admin/atlas/delegation: admin 200 audited + redacted; non-admin uniform 403; flag off 404", async () => {
    const { state: on, ws } = makeState("del-on", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    writeTickets(ws);
    const admin = adminToken(on);
    const res = await send(on, "/admin/atlas/delegation", { token: admin });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("vary")).toBe("Cookie");
    const text = await res.text();
    expect(text).toContain("T-20261219-001");
    for (const secret of [SECRET_TITLE, SECRET_DESC, SECRET_RESULT, SECRET_FP]) expect(text).not.toContain(secret);
    expect(on.audit.list(50).some((e) => e.action === "atlas.delegation.read")).toBe(true);
    // non-admin → uniform 403
    const nonAdmin = userToken(on, "del-bob");
    const denied = await send(on, "/admin/atlas/delegation", { token: nonAdmin });
    expect(denied.status).toBe(403);
    expect(await denied.text()).toBe(JSON.stringify({ error: "forbidden" }, null, 2));
    // flag off → 404 for the admin
    const { state: off, ws: wsOff } = makeState("del-off");
    writeTickets(wsOff);
    const adminOff = adminToken(off);
    expect((await send(off, "/admin/atlas/delegation", { token: adminOff })).status).toBe(404);
  });
});

// ── Stage 5 automated a11y baseline ─────────────────────────────────────────

function parseTokens(css: string, block: "dark" | "light"): Record<string, string> {
  const cssBlock = block === "dark" ? css.slice(css.indexOf(":root {"), css.indexOf("[data-theme=\"light\"]")) : css.slice(css.indexOf("[data-theme=\"light\"]"));
  const vars: Record<string, string> = {};
  for (const m of cssBlock.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)) vars[m[1]!] = m[2]!.toLowerCase();
  return vars;
}
function luminance(hex: string): number {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
  const f = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrast(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (la + 0.05) / (lb + 0.05);
}

describe("Stage 5 — automated accessibility baseline", () => {
  test("design tokens meet WCAG 2.1 AA (4.5:1) for text pairs in BOTH themes", () => {
    const css = readFileSync(join(WEB, "app", "tokens.css"), "utf8");
    const dark = parseTokens(css, "dark");
    const light = parseTokens(css, "light");
    const pairs: Array<[string, string]> = [
      ["fg", "bg"],
      ["fg", "panel"],
      ["muted", "bg"],
      ["muted", "panel"],
      ["faint", "bg"],
      ["accent", "bg"],
      ["accent", "panel"],
      ["ok", "panel"],
      ["warn", "panel"],
      ["danger", "panel"],
      ["danger", "bg"],
    ];
    for (const [theme, vars] of [["dark", dark], ["light", light]] as const) {
      for (const [a, b] of pairs) {
        const ratio = contrast(vars[a]!, vars[b]!);
        expect(ratio, `${theme} --${a} on --${b} (${vars[a]} / ${vars[b]})`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test("reduced-motion is honored: animations live behind prefers-reduced-motion guards", () => {
    const index = readFileSync(join(WEB, "index.html"), "utf8");
    // The only keyframe animations are the voice orb pulse/spin — and the page disables
    // them under prefers-reduced-motion.
    expect(index).toContain("@keyframes voicePulse");
    expect(index).toContain("@media (prefers-reduced-motion: reduce)");
    const tokens = readFileSync(join(WEB, "app", "tokens.css"), "utf8");
    expect(tokens).not.toContain("@keyframes"); // the token sheet defines no motion
  });

  test("icon-only controls expose accessible names in the static markup", () => {
    const index = readFileSync(join(WEB, "index.html"), "utf8");
    // Header icon buttons carry titles (used as accessible names) and the language select
    // an aria-label; the theme/switch buttons are labelled.
    for (const marker of ['data-i18n-title="workspace.collapseLeft"', 'data-i18n-title="workspace.switcherButtonTitle"', 'data-i18n-title="workspace.themeTitle"', 'data-i18n-aria-label="common.language"', 'data-i18n-aria-label="workspace.variant"']) {
      expect(index, marker).toContain(marker);
    }
    const admin = readFileSync(join(WEB, "admin.html"), "utf8");
    expect(admin).toContain('data-i18n-aria-label="admin.navAria"');
    expect(admin).toContain('data-i18n-aria-label="common.language"');
    expect(admin).toContain('data-i18n-aria-label="admin.detailsAria"');
    const atlas = readFileSync(join(WEB, "app", "shell.js"), "utf8");
    expect(atlas).toContain('n.setAttribute("aria-label", tr("atlas.navAria"))');
    expect(atlas).toContain('langSel.setAttribute("aria-label", tr("common.language"))');
  });
});
