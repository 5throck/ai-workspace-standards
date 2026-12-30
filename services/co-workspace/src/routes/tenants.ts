import { basename, join, resolve } from "node:path";
import { publicTenant } from "../tenant";
import { modelsPayload } from "../openai";
import { genId } from "../util";
import { HttpError, jsonResponse, readJsonBody, readBoundedJsonObject } from "../http";
import { variantStatus } from "../pages";
import { callerPrincipal, callerPolicyFor, isPasswordSetAdmin, requireTenantAccess, resolveCallerKind, assertPrincipalQuota, assertQuota, assertProvisioningAllowed, assertTenantCap, captureStreamAuth, buildStreamGuard } from "../access";
import { sessionTokenFromCookie } from "../users";
import { clearRunRecoveryTimers, isRunExpired, isTerminal, killRunProcess } from "../runs";
import { buildRecoveryView, hasReconnectCapability } from "../recovery";
import { effectivePolicyFor } from "../policy";
import { getOrStartTenant, sanitizeProjectName, tenantKeyFor, startProvisioning, deleteTenantData } from "../lifecycle";
import { allocateAttachProviderKey, assertAttachHubAdmittable, ATTACH_KIND, resolveAttachDir } from "../attach";
import { MANAGED_ATTACH_KEY_NAME } from "../variable-store";
import { writeManagedAttachKeyVerified } from "../variable-migrations";
import { nativeChatResponse } from "../responses";
import type { GatewayState } from "../state";
import { validAttachmentTurnId } from "../attachment-policy";
import type { Ctx } from "./ctx";

/** Addendum 17: `attach_dir` (alias `existing_project`) — the existing checkout to attach to. */
function attachRawFromBody(body: Record<string, unknown>): string | null {
  const v = body.attach_dir ?? body.existing_project;
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

export async function handleTenants(state: GatewayState, req: Request, ctx: Ctx): Promise<Response | null> {
  const { path, url } = ctx;
  if (req.method === "GET" && path === "/v1/models") {
    const runtimeMeta: Record<string, { runtime: string; provider: string }> = {
      hermes: { runtime: "hermes", provider: "operator-configured" },
      antigravity: { runtime: "antigravity", provider: "Google (via agy)" },
      claude: { runtime: "claude", provider: "Anthropic (via Claude Code)" },
      codex: { runtime: "codex", provider: "OpenAI (via Codex CLI)" },
    };
    const rm = runtimeMeta[state.cfg.runtime] ?? { runtime: state.cfg.runtime, provider: "operator-configured" };
    const meta: Record<string, { status?: string; runtime?: string; provider?: string }> = {};
    for (const v of state.cfg.variants) {
      meta[v] = { status: variantStatus(state.cfg, v), ...rm };
    }
    return jsonResponse(modelsPayload(state.cfg.variants, meta));
  }

  if (req.method === "POST" && path === "/sessions") {
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const variant = typeof body.variant === "string" ? body.variant.trim() : "";
    if (!variant) throw new HttpError(400, "variant is required");
    if (!state.cfg.variants.includes(variant)) {
      throw new HttpError(400, `variant ${variant} is not in the allowlist: ${state.cfg.variants.join(", ")}`);
    }
    // 2026-10-02 gate design D3: provisioning is privileged — gate before any create.
    assertProvisioningAllowed(state, req, variant);
    // ── ADR-0092 Addendum 17: attach mode ────────────────────────────────────────────────
    // Identity is derived from the VERIFIED KEY only (Decision 6): client-asserted identity
    // fields (`principal`, `spoke_id`, `ownerPrincipal`) are never read for ownership.
    const attachRaw = attachRawFromBody(body);
    let name = typeof body.name === "string" ? sanitizeProjectName(body.name) : "";
    if (name) {
      if (state.registry.list().some((r) => r.name === name)) name = `${name}-${genId("").slice(0, 6)}`;
    }
    // ── Round-3 shared teams (D-S1/D-S5): an explicit `group` target creates — or
    // idempotently returns — the group's ONE shared team for this variant. Attach mode is
    // exclusive (a shared team is a scaffolded group workspace, never a hub checkout);
    // creation requires an authenticated principal who is a live member of the group (or a
    // password-set admin); the per-group team cap is enforced inside getOrStartTenant
    // against the GOVERNING group's policy (D-S6). ──
    const groupRaw = typeof body.group === "string" ? body.group.trim() : "";
    if (groupRaw) {
      if (attachRaw) {
        throw new HttpError(400, "a shared team cannot attach to an existing checkout — omit attach_dir", "shared_attach_conflict");
      }
      const caller = callerPrincipal(state, req);
      if (!caller) {
        state.audit.record("anonymous", "tenant.create.denied", groupRaw, "shared-team create requires an authenticated principal");
        throw new HttpError(403, "sign in to create a shared team");
      }
      if (!state.users.getGroupRecord(groupRaw)) {
        throw new HttpError(404, `group ${groupRaw} not found`);
      }
      if (!isPasswordSetAdmin(state, req) && !state.users.groupsOf(caller).some((g) => g.groupId === groupRaw)) {
        state.audit.record(caller, "tenant.create.denied", groupRaw, `shared-team create: not a member of ${groupRaw}`);
        throw new HttpError(403, "you are not a member of this group");
      }
      // Stage 2 concurrent-creation contract: a client Idempotency-Key on a shared create is
      // bound to the authorized principal + operation + payload; a repeated key returns the
      // SAME stable response (same status + body), and a key reused with a different payload
      // is refused. Keys are per-principal (a different caller's key is independent).
      const idemKey = (req.headers.get("idempotency-key") ?? "").trim().slice(0, 128);
      const idemOp = "sessions.shared";
      const idemPayload = JSON.stringify({ variant, group: groupRaw, name: name || null });
      const idemStoreKey = `${caller}|${idemOp}|${idemKey}`;
      if (idemKey) {
        const prior = state.idempotency.get(idemStoreKey);
        if (prior && Date.now() - prior.atMs < 15 * 60 * 1000) {
          if (prior.payloadKey !== idemPayload) {
            throw new HttpError(409, "idempotency key reused with a different payload", "idempotency_key_conflict");
          }
          return jsonResponse(prior.body, prior.status, { "idempotency-replayed": "true" });
        }
        if (prior) state.idempotency.delete(idemStoreKey);
      }
      const started = getOrStartTenant(state, variant, caller, caller, undefined, { groupId: groupRaw, name: name || undefined });
      const existing = !started.promise;
      const responseBody = { tenantId: started.rec.tenantId, name: started.rec.name, status: started.rec.status, ...(existing ? { existing: true } : {}) };
      const status = existing ? 200 : 202;
      if (idemKey) {
        if (state.idempotency.size > 500) {
          for (const [k, r] of state.idempotency) if (Date.now() - r.atMs >= 15 * 60 * 1000) state.idempotency.delete(k);
        }
        state.idempotency.set(idemStoreKey, { principal: caller, op: idemOp, payloadKey: idemPayload, status, body: responseBody, atMs: Date.now() });
      }
      return jsonResponse(responseBody, status);
    }
    let hubDir: string | null = null;
    if (attachRaw) {
      // Decision 4: docker isolation ONLY — process-isolated attach sessions would share the
      // gateway uid (read /proc/1/environ + the shared data dir). A launch blocker, not a warning.
      if (state.cfg.isolation !== "docker") {
        throw new HttpError(
          409,
          "attach mode requires CO_WORKSPACE_ISOLATION=docker — process-isolated sessions share the gateway uid and could read gateway secrets",
          "attach_requires_docker",
        );
      }
      // Volume mode cannot express the hub ticket-queue bind (volume-subpath mounts only) — fail closed.
      if (state.cfg.dataVolume) {
        throw new HttpError(
          409,
          "attach mode requires bind-mode docker isolation (CO_WORKSPACE_DATA_DIR_HOST); volume mode cannot mount the hub ticket-queue",
          "attach_requires_bind_mode",
        );
      }
      hubDir = resolveAttachDir(state.cfg, attachRaw);
      // Decisions 9/10: hub UNAVAILABLE → cancel its active attach sessions, refuse; then the
      // per-hub concurrent-session cap.
      assertAttachHubAdmittable(state, hubDir, callerPrincipal(state, req) ?? "anonymous");
    }
    const owner = callerPrincipal(state, req) ?? "anonymous";
    // One active team per (principal, variant): creation is keyed and idempotent, so a
    // /sessions-created team is visible to the lazy key lookup instead of diverging.
    const key = tenantKeyFor(variant, owner);
    const existing = state.registry.findByKey(key);
    if (existing) {
      if (hubDir) {
        // Addendum 6 invariant applies per (principal, variant) for attach tenants too — but
        // silently aliasing a request for hub X to a session bound to hub Y (or to a
        // scaffolded tenant whose projectDir is not the hub) would attach the caller to the
        // wrong tree. Idempotent ONLY for a re-attach to the SAME hub; otherwise 409.
        if (existing.kind === ATTACH_KIND && existing.attachHub && resolve(existing.attachHub) === resolve(hubDir)) {
          return jsonResponse({ tenantId: existing.tenantId, name: existing.name, status: existing.status, existing: true });
        }
        const bound = existing.kind === ATTACH_KIND ? `an attached session on ${basename(existing.attachHub ?? "")}` : "a scaffolded tenant";
        throw new HttpError(
          409,
          `this principal already owns a ${variant} session (${bound}) — detach/delete it before attaching to ${basename(hubDir)}`,
          "attach_conflict",
        );
      }
      return jsonResponse({ tenantId: existing.tenantId, name: existing.name, status: existing.status, existing: true });
    }
    assertTenantCap(state, owner, callerPolicyFor(state, req));
    // Decision 7: one low-limit provider key per attach session (pool; empty pool = the
    // deployment key per Addendum 9). With a usable managed store (Docker + active usable
    // ring) the key goes into the team-managed secret and is never persisted in the
    // registry row; otherwise the legacy plaintext record field stores it as before.
    const attachProviderKey = hubDir ? allocateAttachProviderKey(state) : undefined;
    const managedAttachKey = Boolean(
      hubDir && attachProviderKey && state.variables.canWriteManagedSecret(),
    );
    const rec = state.registry.create({
      variant,
      key,
      name: name || undefined,
      description: typeof body.description === "string" ? body.description : undefined,
      ownerPrincipal: owner,
      // §3.5 toolset scoping: the attach session's tools are the delegation task's declared
      // toolset, not the full default set. Attach requests cannot name a project — the
      // registry key (principal, variant) already pins one team per variant.
      ...(hubDir
        ? {
            kind: "attached" as const,
            attachHub: hubDir,
            projectDir: hubDir,
            ...(attachProviderKey && !managedAttachKey ? { attachProviderKey } : {}),
            attachToolsets: typeof body.toolsets === "string" && body.toolsets.trim() !== "" ? body.toolsets.trim() : undefined,
          }
        : {}),
    });
    if (managedAttachKey && attachProviderKey) {
      try {
        writeManagedAttachKeyVerified(state, rec.tenantId, attachProviderKey, owner);
        state.audit.record(
          owner,
          "variable.migrate.attach_key",
          `team:${rec.tenantId}`,
          `name=${MANAGED_ATTACH_KEY_NAME}`,
        );
      } catch (err) {
        // Fail closed: no plaintext key was ever written to the registry row, and the
        // newly created row is removed so a failed setup leaves no half-created tenant.
        try {
          if (
            state.variables.hasManagedSecret({
              scope: "team",
              scopeId: rec.tenantId,
              name: MANAGED_ATTACH_KEY_NAME,
            })
          ) {
            state.variables.purgeTenant(rec.tenantId, owner);
          }
        } catch {
          /* best effort */
        }
        try {
          state.registry.delete(rec.tenantId);
        } catch {
          /* best effort */
        }
        if (err instanceof HttpError) throw err;
        throw new HttpError(503, "variables_sealed", "variables_sealed");
      }
    }
    state.audit.record(owner, hubDir ? "tenant.attach" : "tenant.create", rec.tenantId, hubDir ? basename(hubDir) : variant);
    void startProvisioning(state, rec).catch(() => undefined);
    return jsonResponse(
      { tenantId: rec.tenantId, name: rec.name, status: rec.status, ...(hubDir ? { attached: basename(hubDir) } : {}) },
      202,
    );
  }

  if (req.method === "GET" && path === "/tenants") {
    // T-20260928-007: cross-user tenant metadata (owner, names, usage, provisioning
    // error strings) is not world-readable — admins see all, others see their own.
    // `?mine=1` remains accepted for backwards compat (same as the default for
    // non-admin callers).
    let list = state.registry.list();
    // Archived teams leave the member-facing list entirely (the admin console's
    // /admin/tenants?status=archived view manages them). Round-3 quarantine (QA S2): this is
    // the listing the composer and sidebar render, so an archived — in particular a
    // group-delete-quarantined — shared team is never offered for chat or shown to the
    // members of a recreated group id.
    list = list.filter((r) => !r.archivedAt);
    // T-20261003-027 (sub-feature 4): the admin-wide listing needs the one-time password set
    // complete — a passwordless admin sees their own tenants like any user until then.
    if (!isPasswordSetAdmin(state, req)) {
      const principal = callerPrincipal(state, req) ?? "anonymous";
      // Round-3 shared teams (D-S5/D-S10): members see the teams their groups own — the
      // live membership query, the same rule requireTenantAccess enforces — so the composer
      // lists a shared team next to the personal ones. The group's team is still hidden
      // from outsiders.
      const memberOf = new Set(state.users.groupsOf(principal).map((g) => g.groupId));
      list = list.filter(
        (r) =>
          (r.ownerPrincipal ?? "anonymous") === principal ||
          (r.teamKind === "shared" && r.ownerGroup !== undefined && memberOf.has(r.ownerGroup)),
      );
    }
    // Server-backed search for the team switcher (2026-12-19 UI design §"Team switcher"):
    // ?q= narrows by team name or variant, server-side, on the already-authorized set.
    const q = url.searchParams.get("q")?.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (r) => (r.name ?? "").toLowerCase().includes(q) || r.variant.toLowerCase().includes(q),
      );
    }
    return jsonResponse({ tenants: list.map(publicTenant) });
  }

  const tenantDetail = path.match(/^\/tenants\/([^/]+)$/);
  if (req.method === "GET" && tenantDetail) {
    const rec = state.registry.get(decodeURIComponent(tenantDetail[1]));
    if (!rec) throw new HttpError(404, `tenant ${tenantDetail[1]} not found`);
    requireTenantAccess(state, req, rec);
    return jsonResponse(publicTenant(rec));
  }

  const tenantDelete = path.match(/^\/tenants\/([^/]+)$/);
  if (req.method === "DELETE" && tenantDelete) {
    const tenantId = decodeURIComponent(tenantDelete[1]);
    const rec = state.registry.get(tenantId);
    if (!rec) throw new HttpError(404, `tenant ${tenantId} not found`);
    requireTenantAccess(state, req, rec);
    // Addendum 17 Decision 3: DELETE on an attached tenant = DETACH. A full-delete request is
    // refused with a typed 409 — the gateway never recurses into an attached checkout.
    if (rec.kind === ATTACH_KIND && ctx.url.searchParams.get("purge")) {
      state.audit.record(
        callerPrincipal(state, req) ?? "anonymous",
        "tenant.delete.refused",
        tenantId,
        "full delete requested on an attached tenant",
      );
      throw new HttpError(
        409,
        "attached tenants support DETACH only — the hub working tree is never deleted by the gateway (omit ?purge=1 to detach)",
        "attach_full_delete_refused",
      );
    }
    await deleteTenantData(state, rec, callerPrincipal(state, req) ?? "anonymous");
    return jsonResponse({ deleted: tenantId, name: rec.name ?? null, ...(rec.kind === ATTACH_KIND ? { detached: true } : {}) });
  }

  const tenantChat = path.match(/^\/tenants\/([^/]+)\/chat$/);
  if (req.method === "POST" && tenantChat) {
    // Fix round 1 (review item 1): capture BEFORE any await — the native provisioning
    // phase streams inside the request, and the captured version pins what it started under.
    const streamAuth = captureStreamAuth(state, req);
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const message = typeof body.message === "string" ? body.message : "";
    if (!message.trim()) throw new HttpError(400, "message is required");
    const rec = state.registry.get(decodeURIComponent(tenantChat[1]));
    if (!rec) throw new HttpError(404, `tenant ${tenantChat[1]} not found`);
    requireTenantAccess(state, req, rec);
    // Chat attachments (design 2026-12-20): validate the client turn id + staged ids
    // against the authenticated principal/tenant BEFORE opening the stream. runChat
    // rechecks and consumes them atomically inside the chat lock.
    let attachmentTurn: { turnId: string; attachmentIds: string[] } | undefined;
    let attachmentOwner: { principal: string; tenantId: string; turnId: string } | undefined;
    if (body.attachmentIds !== undefined) {
      if (!Array.isArray(body.attachmentIds) || body.attachmentIds.some((id) => typeof id !== "string")) {
        throw new HttpError(400, "attachmentIds must be an array of strings", "invalid_attachment_list");
      }
      const attachmentIds = body.attachmentIds as string[];
      if (attachmentIds.length > 0) {
        if (!validAttachmentTurnId(body.turnId)) {
          throw new HttpError(400, "invalid or missing turnId for attachments", "invalid_attachment_turn");
        }
        attachmentOwner = {
          principal: callerPrincipal(state, req) ?? "anonymous",
          tenantId: rec.tenantId,
          turnId: body.turnId,
        };
        if (state.cfg.isolation === "docker" && state.cfg.dataVolume && !state.cfg.attachmentsVolume) {
          await state.attachments.releaseTurn(attachmentOwner).catch(() => {});
          throw new HttpError(409, "attachments require CO_WORKSPACE_ATTACHMENTS_VOLUME in volume mode", "attachments_unavailable_volume_mode");
        }
        await state.attachments.validateTurn(attachmentOwner, attachmentIds);
        attachmentTurn = { turnId: body.turnId, attachmentIds };
      }
    }
    try {
      // Addendum 17 Decision 4: an attached tenant turns under docker isolation ONLY — refused
      // before the stream opens (the same contract as the quota 429s below). Covers the config
      // flipped after attach, not just creation-time.
      if (rec.kind === ATTACH_KIND && state.cfg.isolation !== "docker") {
        throw new HttpError(409, "attach tenant requires CO_WORKSPACE_ISOLATION=docker (process isolation would share the gateway uid)", "attach_requires_docker");
      }
      // Quota trips stay a plain 429 before streaming for ready tenants (contract of the
      // 429-before-streaming tests); a provisioning team is checked once it turns ready,
      // inside the stream where the progress frames are already flowing.
      if (rec.status !== "provisioning") {
        assertQuota(state.cfg, rec, undefined, effectivePolicyFor(state, rec.ownerPrincipal ?? "anonymous"));
        assertPrincipalQuota(state, rec.ownerPrincipal ?? "anonymous");
      }
      // The stream starts immediately: provisioning progress is streamed as `: …` comment
      // frames while the team prepares, instead of the response blocking until ready.
      // Round-3 shared teams (D-S4): the turn is attributed to the calling principal.
      const streamGuard = buildStreamGuard(state, streamAuth, rec.tenantId);
      if (streamGuard === null) throw new HttpError(401, "sign-in required"); // revoked before the stream opened
      const callerKind = resolveCallerKind(state, req, rec);
      // Browser reconnect eligibility (design 2026-12-28, default-off): requires the
      // feature flag, an authenticated COOKIE session, the explicit modular-browser client
      // capability header, and the trusted native surface. API-key, open-mode, legacy, and
      // compatible endpoints keep the existing disconnect behavior.
      const recoveryEligible =
        state.cfg.browserReconnect === true &&
        callerKind === "session" &&
        streamAuth.token !== null &&
        streamAuth.principal !== null &&
        hasReconnectCapability(req);
      return nativeChatResponse(
        state,
        rec,
        message,
        callerPrincipal(state, req) ?? "anonymous",
        undefined,
        callerKind,
        streamGuard,
        attachmentTurn,
        true, // trusted native UI surface — the ONLY caller eligible for question capture
        recoveryEligible,
      );
    } catch (err) {
      // Failed dispatch before the stream opened: release the validated turn's uploads
      // (design 2026-12-20: delete after failed dispatch; nativeChatResponse handles
      // subsequent stream-time failures itself).
      if (attachmentOwner && attachmentTurn) await state.attachments.releaseTurn(attachmentOwner).catch(() => {});
      throw err;
    }
  }

  // ── Stage 2 run-scoped cancel (design §"Concurrent creation and stream ownership") ──
  // The server-issued run ID (response header `x-run-id` on every chat dispatch) authorizes
  // the EXACT run: bound to tenant + submitting principal. The owner may stop their own
  // queued/running run; a password-set admin may stop any run (audited with the ADMIN actor,
  // independent of the run owner); anyone else gets a uniform 403. A repeated Stop returns
  // the same terminal outcome. Cancelling a QUEUED run never spawns a process (distinct from
  // terminating an active one); the legacy tenant-wide `POST /tenants/:id/cancel` is untouched.
  // ── Conversation-resume slice 2 (ADR 0119): team question-retention opt-in ──
  // Browser-session surface (owner or password-set admin only — shared members get a
  // uniform 403). Refuses ANY change while the infrastructure attestation is off
  // (typed 409 retention_not_attested). Audited WITHOUT text. The bounded body reader
  // rejects malformed/non-object input; only { enabled: boolean } is accepted.
  //
  // Question-slice review: the body await opens a state-change window — AFTER it, the
  // cookie session is re-resolved and the team re-fetched from the registry (no stale
  // rec reuse, no deleted/archived fallback); authorization, owner/admin, scaffolded
  // (ready) status, non-attached and non-archived state are all rechecked on the FRESH
  // record before the setting updates.
  const questionsRetentionRoute = path.match(/^\/tenants\/([^/]+)\/questions\/retention$/);
  if (req.method === "POST" && questionsRetentionRoute) {
    const tenantId = decodeURIComponent(questionsRetentionRoute[1]);
    const rec = state.registry.get(tenantId);
    if (!rec) throw new HttpError(404, `tenant ${tenantId} not found`);
    if (!state.users.resolveSession(sessionTokenFromCookie(req))) throw new HttpError(401, "sign-in required");
    requireTenantAccess(state, req, rec);
    const body = await readBoundedJsonObject(req, 1024);
    // State-change window closed — everything below re-resolves fresh.
    const sessionUser = state.users.resolveSession(sessionTokenFromCookie(req));
    if (!sessionUser) throw new HttpError(401, "sign-in required");
    const live = state.registry.get(tenantId);
    if (!live) throw new HttpError(404, `tenant ${tenantId} not found`);
    if (live.archivedAt) throw new HttpError(409, "tenant is archived", "tenant_archived");
    if (live.kind === "attached") throw new HttpError(409, "attached teams stay on answer-only history", "retention_attached");
    if (live.status !== "ready") throw new HttpError(409, "team is not scaffolded (provisioning or failed)", "team_not_ready");
    requireTenantAccess(state, req, live);
    const isOwner = sessionUser.principal === live.ownerPrincipal;
    const isAdmin = isPasswordSetAdmin(state, req);
    if (!isOwner && !isAdmin) throw new HttpError(403, "only the team owner or an authorized admin may change question retention");
    if (state.cfg.questionHistory !== "protected-volume") {
      throw new HttpError(409, "question retention requires the operator attestation CO_WORKSPACE_QUESTION_HISTORY=protected-volume", "retention_not_attested");
    }
    if (typeof body.enabled !== "boolean") throw new HttpError(400, "enabled must be a boolean");
    state.registry.upsert({ ...live, questionsOn: body.enabled });
    // Audit WITHOUT text — only the decision, never any question content.
    state.audit.record(sessionUser.principal, "tenant.questions.retention", tenantId, body.enabled ? "enabled" : "disabled");
    return jsonResponse({ tenantId, questionsOn: body.enabled });
  }

  const runCancel = path.match(/^\/tenants\/([^/]+)\/runs\/([^/]+)\/cancel$/);
  if (req.method === "POST" && runCancel) {
    const tenantId = decodeURIComponent(runCancel[1]);
    const runId = decodeURIComponent(runCancel[2]);
    const rec = state.registry.get(tenantId);
    if (!rec) throw new HttpError(404, `tenant ${tenantId} not found`);
    requireTenantAccess(state, req, rec);
    const run = state.runs.get(runId);
    // A run ID names a run only inside its own tenant — a mismatch is the same 404 as unknown.
    if (!run || run.tenantId !== tenantId) throw new HttpError(404, "run not found");
    const caller = callerPrincipal(state, req) ?? "anonymous";
    const adminStop = isPasswordSetAdmin(state, req) && caller !== run.principal;
    if (caller !== run.principal && !adminStop) {
      state.audit.record(caller, "run.cancel.denied", run.runId, "not the run owner");
      throw new HttpError(403, "forbidden");
    }
    if (run.cancelRequested || isTerminal(run.state)) {
      // Repeated Stop: same terminal outcome, no re-kill, no duplicate audit row.
      return jsonResponse({ runId: run.runId, state: run.cancelRequested ? "cancelled" : run.state });
    }
    run.cancelRequested = true;
    // Explicit Stop wins over a later successful runtime exit and ends any reconnect
    // grace window immediately (browser-reconnect design 2026-12-28).
    if (run.recovery && !run.recovery.cancelReason) run.recovery.cancelReason = "stop";
    clearRunRecoveryTimers(run);
    const target = run.state; // "queued" | "running"
    // Run-specific ownership: kill only the child registered for THIS exact run (never a
    // queued handoff's other-run process in the shared tenant slot).
    if (target === "running") killRunProcess(state, run);
    state.audit.record(
      caller,
      adminStop ? "admin.run.cancel" : "run.cancel",
      run.runId,
      `tenant=${tenantId} runOwner=${run.principal} target=${target}`,
    );
    return jsonResponse({ runId: run.runId, state: "cancelled", target });
  }

  // ── Browser reconnect: read-only exact-run recovery (design 2026-12-28) ──────────────
  // Default-off flag: when disabled the endpoint answers exactly like an unknown run.
  // Requires a FRESH cookie session on every read, current access to the live tenant, and
  // the submitting principal's own match to the run (admin Stop authority does not grant
  // answer recovery). Archive, deletion, and scrub-seal are enforced at read time.
  // Expired, unknown, mismatched, ineligible, and other-principal identifiers all get the
  // same uniform 404 — the endpoint never discloses another principal's run.
  const runRecovery = path.match(/^\/tenants\/([^/]+)\/runs\/([^/]+)\/recovery$/);
  if (req.method === "GET" && runRecovery) {
    if (state.cfg.browserReconnect !== true) throw new HttpError(404, "run not found");
    const tenantId = decodeURIComponent(runRecovery[1]);
    const runId = decodeURIComponent(runRecovery[2]);
    const sessionUser = state.users.resolveSession(sessionTokenFromCookie(req));
    if (!sessionUser) throw new HttpError(401, "sign-in required");
    const rec = state.registry.get(tenantId);
    if (!rec) throw new HttpError(404, "run not found");
    requireTenantAccess(state, req, rec); // archived → 409 tenant_archived; live membership (403)
    if (state.variables.listScrubPending().some((m) => m.tenantId === tenantId && m.sealedAt !== null)) {
      state.recoveryStats.reads.rejected += 1;
      throw new HttpError(409, "team is scrub-sealed — run recovery is blocked until the transcript purge completes", "scrub_sealed");
    }
    // Run TTL is enforced HERE too: an expired terminal record must not stay readable just
    // because no later beginRun/prune happened to sweep it.
    const candidate = state.runs.get(runId);
    const expired = candidate ? isRunExpired(candidate) : false;
    if (expired && candidate) state.runs.delete(candidate.runId);
    const run = expired ? undefined : candidate;
    if (!run || run.tenantId !== tenantId || !run.recovery?.eligible || run.principal !== sessionUser.principal || !run.turnId) {
      state.recoveryStats.reads.rejected += 1;
      throw new HttpError(404, "run not found");
    }
    return jsonResponse(buildRecoveryView(state, run), 200, { "Cache-Control": "no-store" });
  }

  return null;
}
