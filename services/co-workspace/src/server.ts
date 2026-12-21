/**
 * Team Gateway HTTP server (ADR-0092). One bun process serving:
 *   - native REST:   POST /sessions, GET /tenants[/:id], POST /tenants/:id/chat (raw SSE)
 *   - OpenAI wire:   GET /v1/models, POST /v1/chat/completions (SSE chunks or JSON)
 *   - dev aid:       GET / (single-file demo chat page)
 * Phase 0 posture (D6): loopback bind by default, no auth, single process, per-tenant
 * HERMES_HOME isolation, per-tenant chat serialization.
 *
 * This file keeps the shared request preamble (path normalisation, session, CSRF/auth/login
 * gates), the ordered route-area dispatch, the 404 and error mapping. Route handlers live in
 * ./routes/*; everything else the gateway exports is re-exported below.
 */


import { dockerProbe, dockerVolumeProbe, loadConfig } from "./config";
import { credentialValid, presentedCredential, requestAuthorized } from "./auth";
import { requireAdminEntitlement } from "./access";
import { sessionTokenFromCookie } from "./users";
import { csrfRequired, sweepOutbox } from "./hardening";
import { exportTenantLoopRegistry } from "./tenant-loop";
import { validateBootRequirements } from "./boot-check";
import { primeBrokerLimits } from "./broker-limits";
import { HttpError, jsonResponse, resolveClientIp, withAdminHeaders } from "./http";
import type { GatewayState } from "./state";
import { createState } from "./state";
import { bootstrapAdminFromEnv, isolationPostureWarning, openModeWarning, runtimeProviderKeyWarning } from "./access";
import { runtimeProviderKeyEnv } from "./config";
import type { Ctx } from "./routes/ctx";
import { handlePublic } from "./routes/public";
import { handleTenants } from "./routes/tenants";
import { handleVariables } from "./routes/variables";
import { handleCompat } from "./routes/compat";
import { handleFiles } from "./routes/files";
import { handleAttachments } from "./routes/attachments";
import { handleAtlas } from "./routes/atlas";
import { handleAuth } from "./routes/auth";
import { handleAdmin } from "./routes/admin/index";
import { handleGemini } from "./routes/gemini";
import { reapOrphanedTurns } from "./reaper";
import { recoverScrubMarkersAtBoot } from "./variable-scrub";
import { runOptionalVariableMigrations } from "./variable-migrations";

export { resolveClientIp } from "./http";
export { createState } from "./state";
export type { GatewayState } from "./state";
export { variantStatus } from "./pages";
export {
  bootstrapAdminFromEnv,
  callerPrincipal,
  resolveCallerKind,
  isAdminCaller,
  requireTenantAccess,
  principalTokenUsage,
  assertPrincipalQuota,
  windowUsage,
  assertQuota,
  oauthStateMatches,
  openModeWarning,
  isolationPostureWarning,
  runtimeProviderKeyWarning,
} from "./access";
export { provisionTenant, sanitizeProjectName, tenantKeyFor, hostSidePath, getOrStartTenant, resolveLazyTenant, deleteTenantData, removeUnrelocatedScaffold, sweepOrphanedScaffolds, sweepOrphanedStorage } from "./lifecycle";
import { sweepOrphanedScaffolds, sweepOrphanedStorage } from "./lifecycle";
export { runChat, resolveAuthDir } from "./chat";
export { openaiChatResponse } from "./responses";
export { recoverScrubMarkersAtBoot, recoverPendingScrubsAtBoot } from "./variable-scrub";
export {
  runOptionalVariableMigrations,
  loadManagedProviderKey,
  writeManagedProviderKeyVerified,
} from "./variable-migrations";
export type { VariableMigrationSummary, VariableMigrationSkipReason } from "./variable-migrations";
export {
  setTranscriptPurgeTestHooks,
  setPurgeTestHooks,
  purgeTenantTranscripts,
  TranscriptPurgeError,
} from "./variable-purge";

export async function handleRequest(state: GatewayState, req: Request, peerIp?: string): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  // 2026-12-19 UI design (§Admin-only access): admin/Atlas surfaces carry no-store +
  // Vary: Cookie on EVERY response — including signed-out 302s and 500 errors.
  const adminSurface = path === "/admin" || path === "/admin.js" || path.startsWith("/admin/");
  try {
    const sessionUser = state.users.resolveSession(sessionTokenFromCookie(req));
    const clientIp = resolveClientIp(state.cfg.trustProxy, req, peerIp);
    // SEC-09: keyless-mode CSRF guard — mutating routes need the custom header (a cross-site
    // form cannot set it without a preflight; the server sends no CORS headers).
    const hasApiKey = credentialValid(state.cfg, presentedCredential(req));
    if (
      csrfRequired(state.cfg, hasApiKey) &&
      req.method !== "GET" &&
      req.headers.get("x-requested-with") !== "co-workspace"
    ) {
      throw new HttpError(403, "missing x-requested-with header (CSRF guard)");
    }
    // Phase 2 auth gate + Wave B: a route passes with a valid API key OR a signed-in session
    // (cookie). Exemptions: `GET /`, `GET /health`, and the sign-in page itself (`GET /login`).
    // /auth/* is the self-service auth surface (login/logout/signup/verify/me): it must stay
    // reachable without an API key even when keys are configured, or sign-in itself is
    // impossible. The routes authenticate themselves; the loginRequired gate below still
    // exempts them from session demands.
    const authRoute = path.startsWith("/auth/");
    const authorized =
      authRoute ||
      requestAuthorized(state.cfg, req, `${req.method} ${path}`) ||
      (state.cfg.apiKeys.length > 0 && Boolean(sessionUser));
    if (!authorized) {
      throw new HttpError(401, "missing or invalid API key");
    }
    // Wave B gate: when login is required, the web UI demands a session; the API demands a
    // key (Bearer) or a valid session — a key-authenticated caller satisfies the demand
    // without a session. Exempt: /login page, /auth/*, /health.
    // 2026-12-19 UI design (§Admin-only access): signed-out API requests answer 401 (as for
    // other gateway APIs) — including GETs on /admin/* and Atlas API routes — while PAGE
    // navigations pass through sign-in first (302). Preserves the legacy 302 for the
    // workspace surfaces (/ and non-admin paths).
    if (state.cfg.loginRequired) {
      const exempt =
        path === "/login" ||
        path === "/i18n.js" || // the login page's module imports it before a session exists
        path.startsWith("/auth/") ||
        path === "/health";
      if (!exempt && !sessionUser && !hasApiKey) {
        const pageNavigation =
          req.method === "GET" &&
          (path === "/" ||
            path === "/admin" ||
            path === "/admin/atlas" ||
            !path.startsWith("/admin/"));
        if (pageNavigation) {
          const redirect = new Response(null, { status: 302, headers: { location: "/login" } });
          return adminSurface ? withAdminHeaders(redirect) : redirect;
        }
        throw new HttpError(401, "sign-in required");
      }
    }
    // R1 gate: a session opened with an admin-issued temp credential is confined to the
    // auth surface (finish the rotation via PATCH /auth/me, sign out) plus the shell pages
    // the forced-change dialog renders on. `/admin` is a shell page: its handler redirects a
    // must-change session to `/`. Every other area — tenants, chat, admin API, files —
    // answers 403 until the password is rotated. API-key callers carry no session, so they
    // pass; a caller presenting both satisfies the gate only via the session branch.
    if (sessionUser?.mustChangePassword) {
      const shell = req.method === "GET" && ["/", "/login", "/app-helpers.js", "/health", "/admin"].includes(path);
      if (!authRoute && !shell) {
        throw new HttpError(403, "password change required — your sign-in used a temporary password");
      }
    }
    const ctx: Ctx = { url, path, sessionUser, clientIp };
    // 2026-12-19 UI design (§Admin-only access) — fix round 1 (review item 4): ONE uniform
    // admin check for EVERY /admin/* API path, BEFORE route resolution — a non-admin gets
    // the same byte-identical 403 whether the route exists, was removed (410 pointers), or
    // never existed, on any method. The page surfaces (`/admin`, `/admin/atlas` on
    // GET/HEAD) and the admin.js asset keep their redirect/page semantics; /admin.js is
    // served by routes/public.ts. requireAdminEntitlement re-runs inside the handlers as
    // defense in depth.
    const pageExempt = (path === "/admin" || path === "/admin/atlas") && (req.method === "GET" || req.method === "HEAD");
    if ((path === "/admin" || path.startsWith("/admin/")) && path !== "/admin.js" && !pageExempt) {
      requireAdminEntitlement(state, req);
    }
    const routed =
      (await handlePublic(state, req, ctx)) ??
      (await handleTenants(state, req, ctx)) ??
      (await handleVariables(state, req, ctx)) ??
      (await handleCompat(state, req, ctx)) ??
      (await handleFiles(state, req, ctx)) ??
      (await handleAttachments(state, req, ctx)) ??
      (await handleAtlas(state, req, ctx)) ??
      (await handleAuth(state, req, ctx)) ??
      (await handleAdmin(state, req, ctx)) ??
      (await handleGemini(state, req, ctx));
    if (routed) return routed;

    throw new HttpError(404, `no route: ${req.method} ${path}`);
  } catch (err) {
    if (err instanceof HttpError) {
      const res = jsonResponse({ error: err.message, ...(err.code ? { code: err.code } : {}) }, err.status);
      // Fix round 1 (review item 3): ERROR responses on the admin/Atlas surfaces carry the
      // same no-store + Vary: Cookie mandate as successes — a cached 403/401/404 would
      // replay stale authorization state across principals.
      return adminSurface ? withAdminHeaders(res) : res;
    }
    // Malformed percent-encoding in a path segment (decodeURIComponent throws URIError)
    // is a client error, not an internal one — answer 400 with the normal error JSON.
    if (err instanceof URIError) {
      const res = jsonResponse({ error: "malformed path encoding" }, 400);
      return adminSurface ? withAdminHeaders(res) : res;
    }
    // 2026-10-03 review M1: non-HttpError throws carry internals (fs paths, SQLite and
    // spawn stderr tails). Log the full error server-side; the client gets a generic body.
    console.error(`[co-workspace] 500 on ${req.method} ${path}:`, err);
    const res = jsonResponse({ error: "internal error" }, 500);
    return adminSurface ? withAdminHeaders(res) : res;
  }
}

export function createServer(state: GatewayState) {
  return Bun.serve({
    port: state.cfg.port,
    hostname: state.cfg.host,
    idleTimeout: 255,
    fetch: (req, server) => handleRequest(state, req, server.requestIP(req)?.address),
  });
}

if (import.meta.main) {
  console.log(`[co-workspace] running as uid ${process.getuid?.() ?? "n/a"}`);
  // Pre-boot validation before opening stores/recording boot audits: static env/ring checks.
  const cfg = loadConfig();
  const preboot = validateBootRequirements({
    variants: cfg.variants,
    workspaceDir: cfg.workspaceDir,
    dataDir: cfg.dataDir,
    env: process.env,
  });
  if (!preboot.ok) {
    for (const reason of preboot.reasons) console.error(reason);
    process.exit(1);
  }
  const state = createState(cfg);
  if (state.turnOverrides) {
    console.log(`[co-workspace] turn-config overlay applied: ${state.turnOverrides.applied.join(", ")}`);
    for (const w of state.turnOverrides.warnings) console.warn(`[co-workspace] turn-config warning: ${w}`);
  }
  // D3.2 boot validation (spec docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md §5.2):
  // re-run with store-derived checks (active KCV, secret row count) before listening.
  const boot = validateBootRequirements({
    variants: state.cfg.variants,
    workspaceDir: state.cfg.workspaceDir,
    dataDir: state.cfg.dataDir,
    env: process.env,
    variableChecks: {
      getStoredKcv: (v) => state.variables.getStoredKcv(v),
      secretRowCount: state.variables.secretRowCount(),
      installMismatch: state.variables.installMismatchState,
    },
  });
  if (!boot.ok) {
    for (const reason of boot.reasons) console.error(reason);
    process.exit(1);
  }
  for (const warning of boot.warnings) console.warn(warning);
  // Design 2026-12-19 §8 optional migrations: one-shot, audited, resumable, skipped while
  // the ring is absent/unusable or isolation is not Docker. Runs before serving turns.
  const migrations = runOptionalVariableMigrations(state);
  if (!migrations.skipped) {
    if (migrations.providerKeyMigrated || migrations.attachKeysMigrated > 0) {
      console.log(
        `[co-workspace] variable migrations: provider_key=${migrations.providerKeyMigrated ? "migrated" : "none"} attach_keys=${migrations.attachKeysMigrated}`,
      );
    }
    if (migrations.providerKeyFailed || migrations.attachKeysFailed > 0) {
      console.warn(
        `[co-workspace] variable migrations incomplete: provider_key_failed=${migrations.providerKeyFailed} attach_keys_failed=${migrations.attachKeysFailed}`,
      );
    }
  }
  // Design 2026-12-19 §3 item 10: process every persisted scrub marker before serving.
  // Rebuilt literal sets let unchanged rows re-scrub; lost/changed rows seal the team.
  const scrubRecovery = recoverScrubMarkersAtBoot(state);
  if (scrubRecovery.processed > 0) {
    console.log(
      `[co-workspace] scrub markers: processed=${scrubRecovery.processed} cleared=${scrubRecovery.cleared} sealed=${scrubRecovery.sealed}`,
    );
  }
  // Design 2026-12-19 §3 item 11: read the broker policy limits at boot when Docker turns
  // can inject variables (best effort; injecting turns require a fresh matching answer).
  await primeBrokerLimits(state);
  // 2026-10-03 review H3: graceful shutdown — kill running turn children, drain the chat
  // locks with a bound, checkpoint the SQLite WALs, then exit. Docker mode is rescued by
  // the reaper + `init: true`; bare-host process mode previously left orphaned children
  // and open handles behind (open handles also block data-dir deletion on Windows).
  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[co-workspace] ${signal} — killing ${state.activeProcs.size} active turn(s), draining locks…`);
    for (const proc of state.activeProcs.values()) {
      try {
        proc.kill();
      } catch {
        /* already exited */
      }
    }
    void Promise.race([
      Promise.allSettled([...state.chatLocks.values()]),
      new Promise((r) => setTimeout(r, 10_000)),
    ]).then(() => {
      for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) {
        try {
          store.close();
        } catch {
          /* best effort */
        }
      }
      process.exit(0);
    });
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
  bootstrapAdminFromEnv(state);
  // SEC-14: expire verification mails older than 24h at startup.
  const swept = sweepOutbox(state.cfg.dataDir);
  if (swept) console.log(`[co-workspace] outbox sweep: ${swept} expired file(s) removed`);
  const openWarn = openModeWarning(state.cfg);
  if (openWarn) console.warn(openWarn);
  // 2026-10-03 review H1: credential-protected deployments must see the real process-mode
  // boundary (same-uid agents read /proc/1/environ + the shared data dir).
  const isoWarn = isolationPostureWarning(state.cfg);
  if (isoWarn) console.warn(isoWarn);
  // 2026-10-03 CLI provider-key design (D3): the configured key cannot serve this runtime.
  const keyWarn = runtimeProviderKeyWarning(state.cfg);
  if (keyWarn) console.warn(keyWarn);
  // Credential-mode visibility: what the non-hermes turns will authenticate with.
  if (state.cfg.runtime !== "hermes") {
    const keyEnv = runtimeProviderKeyEnv(state.cfg.runtime, state.cfg);
    const mode = keyEnv
      ? `provider-key (${Object.keys(keyEnv).join(", ")})`
      : "interactive CLI login (provider-key off, not applicable, or family mismatch)";
    console.log(`[co-workspace] runtime ${state.cfg.runtime}: credentials = ${mode}`);
  }
  // chatLocks/activeProcs are memory-only: docker mode is covered by the orphan reaper below,
  // process mode children die with the gateway container (bare-host `bun`: stop the process
  // group or accept up to runBudgetSeconds of orphan runtime).
  // P2-5: a restart orphans in-flight "provisioning" records (the promise map is memory-only).
  for (const t of state.registry.list()) {
    if (t.status === "provisioning") {
      t.status = "failed";
      t.error = "interrupted by server restart — create a new session";
      state.registry.upsert(t);
    }
  }
  // 2026-10-02 gate design G5: remove Projects/gw-<12hex> dirs with no registry row —
  // the residue of scaffolds killed by a gateway death mid-provision (no catch ran).
  const sweptScaffolds = sweepOrphanedScaffolds(state);
  if (sweptScaffolds.error) console.warn(`[co-workspace] scaffold sweep failed: ${sweptScaffolds.error}`);
  else if (sweptScaffolds.removed.length > 0) {
    console.log(`[co-workspace] scaffold sweep: removed ${sweptScaffolds.removed.join(", ")}`);
  }
  // T-20261003-026: the same reconcile for the storage tree — storage/<P>/<N> folders whose
  // registry row is gone (death between relocation and the next registry write, or a partial
  // delete) were never cleaned otherwise.
  const sweptStorage = sweepOrphanedStorage(state);
  if (sweptStorage.error) console.warn(`[co-workspace] storage sweep failed: ${sweptStorage.error}`);
  if (sweptStorage.removed.length > 0) {
    console.log(`[co-workspace] storage sweep: removed ${sweptStorage.removed.join(", ")}`);
  }
  // WP2 (design 2026-11-08-gw-tenant-loop-and-hardening-design §4.5): refresh the
  // tenant-loop registry export once at boot — the workspace reader fails closed on a
  // stale (>24h) export, so every boot must rewrite it. Loud on failure (§4.5).
  const bootLoopExport = exportTenantLoopRegistry(state);
  if (!bootLoopExport.ok) console.warn(`[co-workspace] tenant-loop export failed: ${bootLoopExport.error}`);
  else if (bootLoopExport.tenants > 0) console.log(`[co-workspace] tenant-loop export: ${bootLoopExport.tenants} tenant(s) written`);
  if (state.cfg.isolation === "docker") {
    const probe = dockerProbe(state.cfg.dockerBin);
    if (!probe.ok) {
      console.error(`[co-workspace] docker isolation unusable: ${probe.error ?? "probe failed"}`);
      process.exit(1);
    }
    if (state.cfg.isolation === "docker" && state.cfg.runtime === "antigravity") {
      // 2026-10-03 sibling-turns design (D7): antigravity stays excluded from docker
      // isolation — the agy CLI is login-only with no verifiable Linux artifact to bake
      // or mount into the runtime image. claude/codex proceed (their CLIs are baked into
      // the image and the broker policy carries their runtime profiles).
      console.error(
        `[co-workspace] docker-isolated turns for runtime "antigravity" are not available (the agy CLI is login-only with no verifiable Linux artifact) — ` +
          `use CO_WORKSPACE_ISOLATION=process (the image bakes agy; login state via the creds overlay), or CO_WORKSPACE_RUNTIME=hermes|claude|codex`,
      );
      process.exit(1);
    }
    console.log(`[co-workspace] docker isolation: server ${probe.version}`);
    if (state.cfg.dataVolume) {
      const vp = dockerVolumeProbe(state.cfg.dockerBin, state.cfg.dataVolume);
      if (!vp.ok) {
        console.error(
          `[co-workspace] data volume "${state.cfg.dataVolume}" missing or uninspectable: ${vp.error ?? "probe failed"}` +
            ` - run: docker volume create ${state.cfg.dataVolume}`,
        );
        process.exit(1);
      }
      console.log(`[co-workspace] volume mode: tenant data volume "${state.cfg.dataVolume}" ok`);
    }
    const reap = reapOrphanedTurns(state.cfg);
    if (reap.error) console.warn(`[co-workspace] orphan turn reap failed: ${reap.error}`);
    else console.log(`[co-workspace] orphan turn reap: found ${reap.found}, removed ${reap.killed}`);
    // 2026-10-03 review M6: the boot reap alone leaked a container whose kill failed until
    // the next gateway restart. Hourly interval reap — idempotent, instance-labeled.
    const reaper = setInterval(() => {
      const r = reapOrphanedTurns(state.cfg);
      if (r.found > 0 || r.error) {
        console.log(`[co-workspace] orphan turn reap: found ${r.found}, removed ${r.killed}${r.error ? `, error: ${r.error}` : ""}`);
      }
    }, 60 * 60 * 1000);
    reaper.unref();
  }
  const server = createServer(state);
  console.log(`[co-workspace] listening on http://${state.cfg.host}:${server.port}`);
  console.log(`[co-workspace] variants: ${state.cfg.variants.join(", ")}`);
  console.log(`[co-workspace] data dir: ${state.cfg.dataDir}`);
  console.log(`[co-workspace] workspace: ${state.cfg.workspaceDir}`);
}
