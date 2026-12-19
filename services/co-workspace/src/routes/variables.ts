/**
 * Team-scope and personal-scope variable API routes (design 2026-12-19 co-workspace
 * environment variables §1, §4, §5, §8, §10 stage 7). Session-authenticated only; bearer and
 * attach API keys cannot manage variables. Tenant id always comes from the server-resolved
 * registry record, never a request body; the personal scope owner is always the session
 * principal (never a path/query/body parameter).
 */

import { ATTACH_KIND } from "../attach";
import { requireTenantAccess } from "../access";
import { auditSafeEnvName } from "../env-names";
import { HttpError, jsonResponse, readJsonBody } from "../http";
import type { GatewayState } from "../state";
import type { TenantRecord } from "../tenant";
import type { UserRecord } from "../users";
import { parseEnvFile } from "../variable-import";
import type {
  RollbackVariableResult,
  VariableHistoryListing,
  VariableKind,
  WriteVariableResult,
} from "../variable-store";
import type { Ctx } from "./ctx";

export const VARIABLES_DISABLED_CODE = "variables_disabled";
export const VARIABLES_SESSION_CODE = "session_required";
export const VARIABLES_CSRF_CODE = "csrf_required";

/** Warning shown with personal variables (design §1/§10 stage 7): the agent can copy a
 * value it receives into shared project files that other team members can read. */
export const PERSONAL_VARIABLES_WARNING =
  "Personal variables apply only to your own turns. The agent can write their values into shared project files that other team members can see.";

export function assertVariablesEnabled(state: GatewayState): void {
  if (state.cfg.variablesMode === "off") {
    throw new HttpError(403, "variables_disabled", VARIABLES_DISABLED_CODE);
  }
}

/** Browser-session callers only (bearer / attach keys with no session are refused). */
export function requireVariablesSession(ctx: Ctx): UserRecord {
  if (!ctx.sessionUser) {
    throw new HttpError(401, "variables API requires a browser session", VARIABLES_SESSION_CODE);
  }
  return ctx.sessionUser;
}

/** CSRF header is mandatory on every mutating variables route, whatever CO_WORKSPACE_CSRF_REQUIRED. */
export function requireVariablesCsrf(req: Request): void {
  if (req.method === "GET" || req.method === "HEAD") return;
  if (req.headers.get("x-requested-with") !== "co-workspace") {
    throw new HttpError(403, "missing x-requested-with header (CSRF guard)", VARIABLES_CSRF_CODE);
  }
}

export type VariableRateKind = "write" | "import" | "stop";

/** Rate limits per principal: writes 30/min, imports 5/min, stop-turns 10/min. */
export function checkVariableRateLimit(state: GatewayState, kind: VariableRateKind, principal: string): void {
  const limiter =
    kind === "write"
      ? state.variablesWriteLimiter
      : kind === "import"
        ? state.variablesImportLimiter
        : state.variablesStopTurnsLimiter;
  if (!limiter.allow(principal)) {
    throw new HttpError(429, `variable ${kind} rate limit exceeded`, "rate_limited");
  }
}

export function decodeVariablePathSegment(raw: string, label = "name"): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, `invalid ${label} encoding`, "invalid_request");
  }
}

export function parseRequiredVersion(raw: string | null): number {
  if (raw === null || !/^\d+$/.test(raw)) {
    throw new HttpError(400, "version query parameter is required and must be a non-negative integer", "invalid_request");
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new HttpError(400, "version query parameter is required and must be a non-negative integer", "invalid_request");
  }
  return value;
}

export interface VariableWriteBody {
  kind?: "plain" | "secret";
  value?: string;
  expectedVersion: number;
  description?: string | null;
  injectFor?: string[];
}

/**
 * Validate the shared PUT body shape. Errors are static messages and never echo a submitted
 * value. `value` may be omitted on a same-kind replace (store semantics); a create missing it
 * and a secret->plain kind change missing it are refused by the store.
 */
export function parseVariableWriteBody(raw: unknown): VariableWriteBody {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new HttpError(400, "request body must be a JSON object", "invalid_request");
  }
  const body = raw as Record<string, unknown>;
  let kind: "plain" | "secret" | undefined;
  if (body.kind !== undefined) {
    if (body.kind !== "plain" && body.kind !== "secret") {
      throw new HttpError(400, "kind must be plain or secret", "invalid_request");
    }
    kind = body.kind;
  }
  let value: string | undefined;
  if (body.value !== undefined) {
    if (typeof body.value !== "string") throw new HttpError(400, "value must be a string", "invalid_request");
    value = body.value;
  }
  let expectedVersion = 0;
  if (body.expectedVersion !== undefined) {
    if (
      typeof body.expectedVersion !== "number" ||
      !Number.isInteger(body.expectedVersion) ||
      body.expectedVersion < 0
    ) {
      throw new HttpError(400, "expectedVersion must be a non-negative integer", "invalid_request");
    }
    expectedVersion = body.expectedVersion;
  }
  let description: string | null | undefined;
  if (body.description !== undefined) {
    if (body.description !== null && typeof body.description !== "string") {
      throw new HttpError(400, "description must be a string", "invalid_request");
    }
    description = body.description as string | null;
  }
  let injectFor: string[] | undefined;
  if (body.injectFor !== undefined) {
    if (!Array.isArray(body.injectFor) || !body.injectFor.every((v) => typeof v === "string")) {
      throw new HttpError(400, "injectFor must be an array of strings", "invalid_request");
    }
    injectFor = body.injectFor as string[];
  }
  return {
    ...(kind !== undefined ? { kind } : {}),
    ...(value !== undefined ? { value } : {}),
    expectedVersion,
    ...(description !== undefined ? { description } : {}),
    ...(injectFor !== undefined ? { injectFor } : {}),
  };
}

export const MAX_IMPORT_TEXT_BYTES = 256 * 1024;
export const MAX_IMPORT_ENTRIES = 500;

export interface VariableImportBody {
  text: string;
  dryRun: boolean;
  expectedVersions?: Record<string, number> | Array<{ name: string; expectedVersion: number }>;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/** Validate the import body without ever echoing submitted text or values in errors. */
export function parseVariableImportBody(raw: unknown): VariableImportBody {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new HttpError(400, "request body must be a JSON object", "invalid_request");
  }
  const body = raw as Record<string, unknown>;
  if (typeof body.text !== "string") {
    throw new HttpError(400, "text must be a string", "invalid_request");
  }
  if (Buffer.byteLength(body.text, "utf8") > MAX_IMPORT_TEXT_BYTES) {
    throw new HttpError(413, "import text is too large", "payload_too_large");
  }
  if (parseEnvFile(body.text).entries.length > MAX_IMPORT_ENTRIES) {
    throw new HttpError(400, "import text has too many entries", "invalid_request");
  }
  let dryRun = true;
  if (body.dryRun !== undefined) {
    if (typeof body.dryRun !== "boolean") {
      throw new HttpError(400, "dryRun must be a boolean", "invalid_request");
    }
    dryRun = body.dryRun;
  }
  let expectedVersions: VariableImportBody["expectedVersions"];
  if (body.expectedVersions !== undefined) {
    const ev = body.expectedVersions;
    if (Array.isArray(ev)) {
      const items: Array<{ name: string; expectedVersion: number }> = [];
      for (const item of ev) {
        if (typeof item !== "object" || item === null || Array.isArray(item)) {
          throw new HttpError(400, "invalid expectedVersions", "invalid_request");
        }
        const entry = item as Record<string, unknown>;
        if (typeof entry.name !== "string" || entry.name === "" || !isNonNegativeInteger(entry.expectedVersion)) {
          throw new HttpError(400, "invalid expectedVersions", "invalid_request");
        }
        items.push({ name: entry.name, expectedVersion: entry.expectedVersion });
      }
      expectedVersions = items;
    } else if (typeof ev === "object" && ev !== null) {
      const map: Record<string, number> = {};
      for (const [name, version] of Object.entries(ev as Record<string, unknown>)) {
        if (name === "" || !isNonNegativeInteger(version)) {
          throw new HttpError(400, "invalid expectedVersions", "invalid_request");
        }
        map[name] = version;
      }
      expectedVersions = map;
    } else {
      throw new HttpError(400, "invalid expectedVersions", "invalid_request");
    }
  }
  return { text: body.text, dryRun, ...(expectedVersions !== undefined ? { expectedVersions } : {}) };
}

/** Strip server-side exact value bytes; secrets keep their size bucket metadata only. */
export function publicVariableWriteResult(result: WriteVariableResult) {
  const { valueBytes, ...rest } = result;
  void valueBytes;
  const rule = result.classification.rule;
  return {
    ...rest,
    ...(rule !== undefined ? { classificationRule: rule } : {}),
  };
}

/** Rollback responses carry metadata only: never a value or exact value bytes. */
export function publicVariableRollbackResult(result: RollbackVariableResult) {
  const { valueBytes, ...rest } = result;
  void valueBytes;
  return rest;
}

export interface VariableRollbackBody {
  version: number;
  expectedVersion: number;
}

/** Validate the rollback body (both versions required non-negative integers); errors are static. */
export function parseVariableRollbackBody(raw: unknown): VariableRollbackBody {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new HttpError(400, "request body must be a JSON object", "invalid_request");
  }
  const body = raw as Record<string, unknown>;
  if (!isNonNegativeInteger(body.version)) {
    throw new HttpError(400, "version must be a non-negative integer", "invalid_request");
  }
  if (!isNonNegativeInteger(body.expectedVersion)) {
    throw new HttpError(400, "expectedVersion must be a non-negative integer", "invalid_request");
  }
  return { version: body.version, expectedVersion: body.expectedVersion };
}

export interface VariableTimelineEntry {
  at: string;
  actor: string;
  action: string;
  version: number;
  rollbackable: boolean;
}

const TIMELINE_ACTIONS = new Set([
  "variable.create",
  "variable.replace",
  "variable.kind.change",
  "variable.import",
]);

function parseAuditDetailFields(detail: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!detail) return out;
  for (const token of detail.split(/\s+/)) {
    const idx = token.indexOf("=");
    if (idx > 0) out[token.slice(0, idx)] = token.slice(idx + 1);
  }
  return out;
}

/**
 * Metadata-only timeline for one variable from audit rows for its scope target. Rows are
 * filtered in SQL by the exact `name=<name> ` detail prefix (newest 500 kept) and then
 * matched by exact detail fields; each entry must carry `version=<n>`. Only entries from the
 * current row incarnation are considered: the timeline resets at the last `variable.delete`
 * for the name and ignores entries older than the row's `createdAt` when supplied. Secrets
 * are never rollbackable.
 */
export function buildVariableTimeline(
  state: GatewayState,
  target: string,
  name: string,
  opts: { kind: VariableKind; availableVersions: number[]; createdAt?: string },
): VariableTimelineEntry[] {
  const available = new Set(opts.availableVersions);
  let timeline: VariableTimelineEntry[] = [];
  for (const entry of state.audit.entriesForTarget(target, "variable.", 500, `name=${name} `)) {
    const fields = parseAuditDetailFields(entry.detail);
    if (fields.name !== name) continue;
    if (entry.action === "variable.delete") {
      timeline = [];
      continue;
    }
    if (!TIMELINE_ACTIONS.has(entry.action)) continue;
    if (opts.createdAt !== undefined && entry.at < opts.createdAt) continue;
    const versionRaw = fields.version;
    if (versionRaw === undefined || !/^\d+$/.test(versionRaw)) continue;
    const version = Number(versionRaw);
    if (!Number.isSafeInteger(version)) continue;
    timeline.push({
      at: entry.at,
      actor: entry.actor,
      action: entry.action,
      version,
      rollbackable: opts.kind === "plain" && available.has(version),
    });
  }
  return timeline;
}

export interface VariableHistoryResponse {
  name: string;
  kind: VariableKind;
  createdAt: string;
  timeline: VariableTimelineEntry[];
  availableRollbackVersions: number[];
}

/** Build the shared history response: store metadata (no values) + audit timeline. */
export function buildVariableHistoryResponse(
  state: GatewayState,
  target: string,
  listing: VariableHistoryListing,
): VariableHistoryResponse {
  const availableRollbackVersions =
    listing.kind === "plain" ? listing.entries.map((e) => e.version).sort((a, b) => a - b) : [];
  const timeline = buildVariableTimeline(state, target, listing.name, {
    kind: listing.kind,
    availableVersions: availableRollbackVersions,
    createdAt: listing.createdAt,
  });
  return {
    name: listing.name,
    kind: listing.kind,
    createdAt: listing.createdAt,
    timeline,
    availableRollbackVersions,
  };
}

function isPasswordSetAdmin(user: UserRecord): boolean {
  return user.role === "admin" && Boolean(user.passwordHash);
}

function isSharedTeam(rec: TenantRecord): boolean {
  return rec.teamKind === "shared" || Boolean(rec.ownerPrincipal?.startsWith("group:"));
}

function isAttachTenantRecord(rec: TenantRecord): boolean {
  return rec.kind === ATTACH_KIND;
}

/**
 * Writer check (design §1): platform -> admin; shared team -> password-set admin; attach
 * tenant -> password-set admin (plain only enforced by the store); personal team -> owner only.
 *
 * Password-set is intentional and matches the existing admin-ready policy: `requireAdminReady`
 * (T-20261003-027) and the `requireTenantAccess` admin bypass both require a password hash
 * before any admin action, so a passwordless administrator must set a password first.
 */
export function canWriteTenantVariables(rec: TenantRecord, user: UserRecord): boolean {
  if (isAttachTenantRecord(rec)) return isPasswordSetAdmin(user);
  if (isSharedTeam(rec)) return isPasswordSetAdmin(user);
  return Boolean(rec.ownerPrincipal) && rec.ownerPrincipal === user.principal;
}

/**
 * Read value rule (design §1): plain values are revealed to owners, live group members and
 * administrators on shared/attach teams; an administrator who reaches a personal team only
 * through the admin bypass gets metadata only.
 */
export function tenantRevealsPlainValues(state: GatewayState, rec: TenantRecord, user: UserRecord): boolean {
  if (isAttachTenantRecord(rec)) return true;
  if (isSharedTeam(rec)) return true;
  if (rec.ownerPrincipal && rec.ownerPrincipal === user.principal) return true;
  const ownerGroup =
    rec.ownerGroup ?? (rec.ownerPrincipal?.startsWith("group:") ? rec.ownerPrincipal.slice("group:".length) : undefined);
  return Boolean(ownerGroup && state.users.groupsOf(user.principal).some((g) => g.groupId === ownerGroup));
}

function auditWriteRefused(
  state: GatewayState,
  actor: string,
  scope: "team" | "platform",
  scopeId: string,
  name: string | undefined,
  reason: string,
): void {
  const safeName = auditSafeEnvName(name);
  state.audit.record(actor, "variable.write.refused", `${scope}:${scopeId}`, `name=${safeName} reason=${reason}`);
}

function resolveTenantRecord(state: GatewayState, rawId: string): TenantRecord {
  const tenantId = decodeVariablePathSegment(rawId, "tenant id");
  const rec = state.registry.get(tenantId);
  if (!rec) throw new HttpError(404, "tenant not found");
  return rec;
}

function requireTenantAccessForWrite(
  state: GatewayState,
  req: Request,
  rec: TenantRecord,
  actor: string,
  name: string | undefined,
): void {
  try {
    requireTenantAccess(state, req, rec);
  } catch (err) {
    if (err instanceof HttpError && err.status === 403) {
      auditWriteRefused(state, actor, "team", rec.tenantId, name, "forbidden");
    }
    throw err;
  }
}

function assertTenantWriter(state: GatewayState, rec: TenantRecord, user: UserRecord, name: string | undefined): void {
  if (!canWriteTenantVariables(rec, user)) {
    auditWriteRefused(state, user.principal, "team", rec.tenantId, name, "forbidden");
    throw new HttpError(403, "forbidden: you cannot write variables on this tenant", "forbidden");
  }
}

export function applyWriteBody(body: VariableWriteBody) {
  return {
    ...(body.kind !== undefined ? { kind: body.kind } : {}),
    ...(body.value !== undefined ? { value: body.value } : {}),
    expectedVersion: body.expectedVersion,
    ...(body.description !== undefined ? { description: body.description } : {}),
    ...(body.injectFor !== undefined ? { injectFor: body.injectFor } : {}),
  };
}

/**
 * Personal-scope routes (`/me/variables*`, design §10 stage 7): session-only, self-only
 * management of the caller's own personal rows (scope_id = session principal). No tenant,
 * principal or scope parameter is accepted; admin callers manage only their own rows here,
 * and tenant/admin routes never write personal scope.
 */
export async function handlePersonalVariables(state: GatewayState, req: Request, ctx: Ctx): Promise<Response | null> {
  const { path } = ctx;
  const collection = path === "/me/variables";
  const item = path.match(/^\/me\/variables\/([^/]+)$/);
  const itemAction = path.match(/^\/me\/variables\/([^/]+)\/(history|rollback)$/);

  type Op = "list" | "put" | "delete" | "import" | "export" | "history" | "rollback";
  let op: Op | null = null;
  let subRaw: string | undefined;
  if (collection) {
    if (req.method === "GET") op = "list";
  } else if (item) {
    subRaw = item[1]!;
    if (req.method === "GET" && subRaw === "export") op = "export";
    else if (req.method === "POST" && subRaw === "import") op = "import";
    else if (req.method === "PUT" && subRaw !== "import" && subRaw !== "export") op = "put";
    else if (req.method === "DELETE" && subRaw !== "import" && subRaw !== "export") op = "delete";
  } else if (itemAction) {
    subRaw = itemAction[1]!;
    if (req.method === "GET" && itemAction[2] === "history") op = "history";
    else if (req.method === "POST" && itemAction[2] === "rollback") op = "rollback";
  }
  if (!op) return null;

  assertVariablesEnabled(state);
  if (req.method !== "GET" && req.method !== "HEAD") requireVariablesCsrf(req);
  const user = requireVariablesSession(ctx);
  const principal = user.principal;

  if (op === "list") {
    const entries = state.variables.listScope("personal", principal, {
      revealPlain: true,
      actor: principal,
    });
    const variables = entries.map((entry) => ({
      ...entry,
      source: "personal" as const,
      overrides: [],
    }));
    return jsonResponse({
      scope: "personal",
      principal,
      warning: PERSONAL_VARIABLES_WARNING,
      variables,
    });
  }

  if (op === "export") {
    const text = state.variables.exportVariables("personal", principal, principal);
    return new Response(text, {
      status: 200,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }

  if (op === "import") {
    const body = parseVariableImportBody(await readJsonBody(req));
    checkVariableRateLimit(state, "import", principal);
    const result = state.variables.importVariables({
      scope: "personal",
      scopeId: principal,
      text: body.text,
      dryRun: body.dryRun,
      ...(body.expectedVersions !== undefined ? { expectedVersions: body.expectedVersions } : {}),
      actor: principal,
    });
    return jsonResponse(result);
  }

  const name = decodeVariablePathSegment(subRaw!);

  if (op === "history") {
    const listing = state.variables.listVariableHistory({
      scope: "personal",
      scopeId: principal,
      name,
    });
    return jsonResponse(buildVariableHistoryResponse(state, `personal:${principal}`, listing));
  }

  if (op === "rollback") {
    const body = parseVariableRollbackBody(await readJsonBody(req));
    // Validate body before consuming a rate slot so malformed input never consumes quota.
    checkVariableRateLimit(state, "write", principal);
    const result = state.variables.rollbackVariable({
      scope: "personal",
      scopeId: principal,
      name,
      version: body.version,
      expectedVersion: body.expectedVersion,
      actor: principal,
    });
    return jsonResponse(publicVariableRollbackResult(result));
  }

  if (op === "put") {
    const body = parseVariableWriteBody(await readJsonBody(req));
    // Validate body before consuming a rate slot so malformed input never consumes quota.
    checkVariableRateLimit(state, "write", principal);
    const result = state.variables.writeVariable({
      scope: "personal",
      scopeId: principal,
      name,
      ...applyWriteBody(body),
      actor: principal,
    });
    return jsonResponse({
      ...publicVariableWriteResult(result),
      warning: PERSONAL_VARIABLES_WARNING,
      sharedFilesWarning: PERSONAL_VARIABLES_WARNING,
    });
  }

  // delete
  const version = parseRequiredVersion(ctx.url.searchParams.get("version"));
  checkVariableRateLimit(state, "write", principal);
  const result = state.variables.deleteVariable({
    scope: "personal",
    scopeId: principal,
    name,
    expectedVersion: version,
    actor: principal,
  });
  return jsonResponse({ deleted: true, name: result.name, version: result.version });
}

export async function handleVariables(state: GatewayState, req: Request, ctx: Ctx): Promise<Response | null> {
  const { path } = ctx;
  if (path === "/me/variables" || path.startsWith("/me/variables/")) {
    return handlePersonalVariables(state, req, ctx);
  }
  const collection = path.match(/^\/tenants\/([^/]+)\/variables$/);
  const item = path.match(/^\/tenants\/([^/]+)\/variables\/([^/]+)$/);
  const itemAction = path.match(/^\/tenants\/([^/]+)\/variables\/([^/]+)\/(history|rollback)$/);

  type Op = "list" | "put" | "delete" | "import" | "export" | "stop" | "history" | "rollback";
  let op: Op | null = null;
  let tenantRaw = "";
  let subRaw: string | undefined;
  if (collection) {
    if (req.method === "GET") {
      op = "list";
      tenantRaw = collection[1]!;
    }
  } else if (item) {
    tenantRaw = item[1]!;
    subRaw = item[2]!;
    if (req.method === "GET" && subRaw === "export") op = "export";
    else if (req.method === "POST" && subRaw === "import") op = "import";
    else if (req.method === "POST" && subRaw === "stop-turns") op = "stop";
    else if (req.method === "PUT" && subRaw !== "import" && subRaw !== "export" && subRaw !== "stop-turns") op = "put";
    else if (req.method === "DELETE" && subRaw !== "import" && subRaw !== "export" && subRaw !== "stop-turns") op = "delete";
  } else if (itemAction) {
    tenantRaw = itemAction[1]!;
    subRaw = itemAction[2]!;
    if (req.method === "GET" && itemAction[3] === "history") op = "history";
    else if (req.method === "POST" && itemAction[3] === "rollback") op = "rollback";
  }
  if (!op) return null;

  assertVariablesEnabled(state);
  if (req.method !== "GET" && req.method !== "HEAD") requireVariablesCsrf(req);
  const user = requireVariablesSession(ctx);

  if (op === "list") {
    const rec = resolveTenantRecord(state, tenantRaw);
    requireTenantAccess(state, req, rec);
    const revealPlain = tenantRevealsPlainValues(state, rec, user);
    const variables = state.variables.listEffectiveForTenant(rec.tenantId, {
      revealPlain,
      actor: user.principal,
      // The caller's own personal layer (never another member's) is resolved after
      // platform and team; personal plain values follow the existing reveal rule.
      principal: user.principal,
    });
    return jsonResponse({ tenantId: rec.tenantId, variables });
  }

  if (op === "export") {
    const rec = resolveTenantRecord(state, tenantRaw);
    requireTenantAccess(state, req, rec);
    if (!tenantRevealsPlainValues(state, rec, user)) {
      throw new HttpError(403, "forbidden: plain variable values are not revealed on this team", "forbidden");
    }
    const text = state.variables.exportVariables("team", rec.tenantId, user.principal);
    return new Response(text, {
      status: 200,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }

  if (op === "import") {
    const rec = resolveTenantRecord(state, tenantRaw);
    requireTenantAccessForWrite(state, req, rec, user.principal, "-");
    assertTenantWriter(state, rec, user, "-");
    const body = parseVariableImportBody(await readJsonBody(req));
    checkVariableRateLimit(state, "import", user.principal);
    const result = state.variables.importVariables({
      scope: "team",
      scopeId: rec.tenantId,
      text: body.text,
      dryRun: body.dryRun,
      ...(body.expectedVersions !== undefined ? { expectedVersions: body.expectedVersions } : {}),
      actor: user.principal,
      isAttachTenant: rec.kind === ATTACH_KIND,
    });
    return jsonResponse(result);
  }

  if (op === "stop") {
    const rec = resolveTenantRecord(state, tenantRaw);
    requireTenantAccessForWrite(state, req, rec, user.principal, "-");
    assertTenantWriter(state, rec, user, "-");
    checkVariableRateLimit(state, "stop", user.principal);
    let stopped = false;
    const proc = state.activeProcs.get(rec.tenantId);
    if (proc) {
      try {
        proc.kill();
        stopped = true;
      } catch {
        stopped = false;
      }
    }
    state.audit.record(user.principal, "variable.stop_turns", `team:${rec.tenantId}`, `stopped=${stopped}`);
    return jsonResponse({ stopped });
  }

  const name = decodeVariablePathSegment(subRaw!);

  if (op === "history") {
    const rec = resolveTenantRecord(state, tenantRaw);
    requireTenantAccess(state, req, rec);
    const listing = state.variables.listVariableHistory({
      scope: "team",
      scopeId: rec.tenantId,
      name,
    });
    return jsonResponse(buildVariableHistoryResponse(state, `team:${rec.tenantId}`, listing));
  }

  if (op === "rollback") {
    const rec = resolveTenantRecord(state, tenantRaw);
    requireTenantAccessForWrite(state, req, rec, user.principal, name);
    assertTenantWriter(state, rec, user, name);
    const body = parseVariableRollbackBody(await readJsonBody(req));
    // Validate body before consuming a rate slot so malformed input never consumes quota.
    checkVariableRateLimit(state, "write", user.principal);
    const result = state.variables.rollbackVariable({
      scope: "team",
      scopeId: rec.tenantId,
      name,
      version: body.version,
      expectedVersion: body.expectedVersion,
      actor: user.principal,
    });
    return jsonResponse(publicVariableRollbackResult(result));
  }

  if (op === "put") {
    const rec = resolveTenantRecord(state, tenantRaw);
    requireTenantAccessForWrite(state, req, rec, user.principal, name);
    assertTenantWriter(state, rec, user, name);
    const body = parseVariableWriteBody(await readJsonBody(req));
    // Validate body before consuming a rate slot so malformed input never consumes quota.
    checkVariableRateLimit(state, "write", user.principal);
    const result = state.variables.writeVariable({
      scope: "team",
      scopeId: rec.tenantId,
      name,
      ...applyWriteBody(body),
      actor: user.principal,
      isAttachTenant: rec.kind === ATTACH_KIND,
    });
    return jsonResponse(publicVariableWriteResult(result));
  }

  // delete
  const rec = resolveTenantRecord(state, tenantRaw);
  requireTenantAccessForWrite(state, req, rec, user.principal, name);
  assertTenantWriter(state, rec, user, name);
  const version = parseRequiredVersion(ctx.url.searchParams.get("version"));
  checkVariableRateLimit(state, "write", user.principal);
  const result = state.variables.deleteVariable({
    scope: "team",
    scopeId: rec.tenantId,
    name,
    expectedVersion: version,
    actor: user.principal,
  });
  return jsonResponse({ deleted: true, name: result.name, version: result.version });
}
