/**
 * ARTEX HTTP client — TEMPLATE STARTER (trimmed subset).
 *
 * Pure consumer of the stock ARTEX image's REST surface (upstream-pristine,
 * DEC-20261119-02): no ARTEX code is vendored here — this file only speaks the
 * documented protocol. Same path and export names as the co-security project's
 * src/services/artex-client.ts, so the project's fuller copy (its complete endpoint
 * surface: assets, companies, chat, retests, traffic pointers) replaces this file
 * without import edits. The project's copy is authoritative after creation.
 *
 * Auth model (§2.2): headless admin-session acquisition. One fixed admin user
 * (`ARTEX`), 7-day HS256 JWT. The token lives in process memory only; expiry is read
 * from the JWT `exp` claim. Proactive re-login at exp−24h; reactive re-login on any
 * 401 with exactly one call retry. ARTEX throttles login failures per peer (5 free
 * failures, then 30s→10min exponential cooldown), so login itself is never retried in
 * a loop: one attempt per acquire, a 429 arms a >=30s local cooldown, and subsequent
 * attempts inside the window fail fast as `auth_rate_limited` without touching ARTEX.
 *
 * Bearer-only: every authenticated request carries `Authorization: Bearer <token>`.
 * ARTEX v0.7.1 removed URL session tokens upstream (#660 — "URLs must never carry
 * reusable session credentials"); no URL query-string credential appears anywhere here.
 *
 * All ARTEX responses are external input (§8): one zod parse at this boundary before
 * any typed code sees the data (unknown keys stripped, length caps bounded).
 */
import {
  artexCoverageSchema,
  artexFindingSchema,
  artexHealthSchema,
  artexTaskDtoSchema,
  type ArtexCoverage,
  type ArtexFinding,
  type ArtexHealth,
  type ArtexTaskDto,
} from "../domain/contracts";
import { z } from "zod";

export type ArtexProbeReason =
  | "unconfigured"
  | "network_error"
  | "unhealthy"
  | "service_mismatch"
  | "version_unknown"
  | "version_floor"
  | "auth_failed"
  | "auth_rate_limited"
  | "credential_missing"
  | "api_surface_changed"
  | "unexpected_status";

export interface ArtexProbeResult {
  ok: boolean;
  reason?: ArtexProbeReason;
  /**
   * Non-failing warning: `version_floor` when ARTEX_ENFORCE_VERSION_FLOOR=false, or
   * `version_unverified` when the image reports no runtime version (the pinned
   * v0.7.2 unauthenticated health) — the latter is emitted whatever
   * ARTEX_ENFORCE_VERSION_FLOOR says.
   */
  warning?: string;
  version?: string;
  floor?: string;
  checkedAt: string;
}

export class ArtexClientError extends Error {
  constructor(readonly reason: ArtexProbeReason, message?: string, readonly status?: number) {
    super(message ?? `artex: ${reason}`);
  }
}

export interface ArtexClientOptions {
  baseUrl: string;
  /** Minimum supported ARTEX version (semver-ish `N.N(.N)` prefix compare). */
  minVersion: string;
  /** false = a floor miss downgrades to a probe warning instead of failing. */
  enforceVersionFloor: boolean;
  /** Admin password (the credential entered at /setup) — decrypt/resolve at the caller. */
  password?: string;
  /** HTTP timeout per request (ms). */
  timeoutMs?: number;
}

const loginResponseSchema = z.object({ token: z.string().min(10).max(8000) });
const PROBE_CACHE_MS = 60_000;
const LOGIN_COOLDOWN_MS = 30_000; // ARTEX cooldown base (>=30s backoff before the next attempt)
const PROACTIVE_REFRESH_MS = 24 * 3_600_000; // re-login at exp − 24h

/** Strip a leading `v` and return the `N.N(.N)?` version prefix, or null. */
export function parseVersionPrefix(raw: string): string | null {
  const m = /^v?(\d+\.\d+(?:\.\d+)?)/.exec(String(raw ?? "").trim());
  return m ? m[1]! : null;
}

export function versionAtLeast(version: string, floor: string): boolean {
  const v = parseVersionPrefix(version);
  const f = parseVersionPrefix(floor) ?? floor;
  if (!v || !f) return false;
  const a = v.split(".").map(Number);
  const b = f.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const ai = a[i] ?? 0;
    const bi = b[i] ?? 0;
    if (ai > bi) return true;
    if (ai < bi) return false;
  }
  return true;
}

function decodeJwtExp(token: string): number | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8")) as { exp?: number };
    return typeof payload.exp === "number" ? payload.exp : null;
  } catch {
    return null;
  }
}

interface RawResponse {
  status: number;
  json: unknown;
}

export class ArtexClient {
  private token: string | null = null;
  private tokenExp: number | null = null;
  /** Until this timestamp further login attempts fail fast (ARTEX 429 respect). */
  private loginCooldownUntil = 0;
  private probeCache: ArtexProbeResult | null = null;

  constructor(private opts: ArtexClientOptions) {}

  /** Rotation / probe invalidation: discard the in-memory token and probe cache. */
  clearAuth(): void {
    this.token = null;
    this.tokenExp = null;
    this.probeCache = null;
  }

  get baseUrl(): string {
    return this.opts.baseUrl.replace(/\/$/, "");
  }

  private async password(): Promise<string> {
    if (this.opts.password) return this.opts.password;
    throw new ArtexClientError("credential_missing", "artex admin password is not configured");
  }

  private async raw(path: string, init?: RequestInit): Promise<RawResponse> {
    const url = `${this.baseUrl}${path}`;
    let res: Response;
    try {
      res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? 10_000),
        headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
      });
    } catch (err) {
      throw new ArtexClientError("network_error", `artex request failed: ${String(err)}`);
    }
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      json = null; // non-JSON body — surface the status
    }
    return { status: res.status, json };
  }

  /**
   * One login attempt. Never retried internally: a wrong password will not fix itself,
   * and ARTEX throttles failures per peer (§2.2). 429 arms the local cooldown.
   */
  async login(): Promise<string> {
    const now = Date.now();
    if (now < this.loginCooldownUntil) {
      throw new ArtexClientError("auth_rate_limited", "artex login cooldown in effect");
    }
    const res = await this.raw("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username: "ARTEX", password: await this.password() }),
    });
    if (res.status === 429) {
      this.loginCooldownUntil = now + LOGIN_COOLDOWN_MS;
      throw new ArtexClientError("auth_rate_limited", "artex login rate limited", 429);
    }
    if (res.status === 401 || res.status === 403) {
      throw new ArtexClientError("auth_failed", "artex rejected the admin credential", res.status);
    }
    if (res.status !== 200) {
      throw new ArtexClientError("unexpected_status", `artex login returned ${res.status}`, res.status);
    }
    const parsed = loginResponseSchema.safeParse(res.json);
    if (!parsed.success) throw new ArtexClientError("api_surface_changed", "artex login response malformed");
    this.token = parsed.data.token;
    this.tokenExp = decodeJwtExp(this.token);
    return this.token;
  }

  private tokenFresh(): boolean {
    if (!this.token || this.tokenExp == null) return false;
    return Date.now() / 1000 < this.tokenExp - PROACTIVE_REFRESH_MS / 1000;
  }

  /** Acquire a valid token: proactive refresh at exp−24h, else cached. One attempt. */
  async ensureToken(): Promise<string> {
    if (this.tokenFresh()) return this.token!;
    return this.login();
  }

  /**
   * Authenticated request with the §2.2 reactive path: on any 401 the token is
   * discarded, re-login happens once, and the call is retried exactly once — then the
   * call fails as auth_failed. No retry loops anywhere.
   */
  private async authed(path: string, init?: RequestInit): Promise<RawResponse> {
    await this.ensureToken();
    let res = await this.raw(path, this.withToken(init));
    if (res.status === 401) {
      this.token = null;
      this.tokenExp = null;
      await this.login();
      res = await this.raw(path, this.withToken(init));
      if (res.status === 401) {
        throw new ArtexClientError("auth_failed", "artex rejected the credential after re-login", 401);
      }
    }
    return res;
  }

  private withToken(init?: RequestInit): RequestInit {
    return { ...init, headers: { ...(init?.headers ?? {}), authorization: `Bearer ${this.token}` } };
  }

  /**
   * Unauthenticated health endpoint (design §1.4). `{"ok":true}` is the whole body on
   * the pinned v0.7.2 image (unchanged from v0.7.1); `service` and `version` are
   * optional when present (the authenticated response carries them).
   */
  async health(): Promise<ArtexHealth> {
    const res = await this.raw("/api/health");
    if (res.status !== 200) {
      throw new ArtexClientError("unexpected_status", `artex /api/health returned ${res.status}`, res.status);
    }
    const parsed = artexHealthSchema.safeParse(res.json);
    if (!parsed.success) throw new ArtexClientError("api_surface_changed", "artex health response malformed");
    return parsed.data;
  }

  /**
   * Compat probe (§4.2) — the upgrade-resilience mechanism: reachability, service
   * identity, version floor, then an authenticated API-surface check. Result cached
   * for 60s; `invalidateProbe()` forces a re-run.
   */
  invalidateProbe(): void {
    this.probeCache = null;
  }

  async probe(force = false): Promise<ArtexProbeResult> {
    if (!force && this.probeCache && Date.now() - Date.parse(this.probeCache.checkedAt) < PROBE_CACHE_MS) {
      return this.probeCache;
    }
    const result = await this.probeOnce();
    this.probeCache = result;
    return result;
  }

  private async probeOnce(): Promise<ArtexProbeResult> {
    const checkedAt = new Date().toISOString();
    const fail = (reason: ArtexProbeReason): ArtexProbeResult => ({ ok: false, reason, checkedAt });
    // 1. reachability + health (unauthenticated health, upstream-auth-exempt).
    // Contract per the project's migration design §9.1 Amendment 2026-12-19 and
    // upgrade design 2026-12-21: the unauthenticated v0.7.2 health answers
    // `{"ok":true}` only. `ok:false` is `unhealthy`;
    // `service` is optional passthrough and only a PRESENT non-`artex` value is
    // `service_mismatch` — when absent, identity is established by the authenticated
    // API-surface check in step 3.
    let health: ArtexHealth;
    try {
      health = await this.health();
    } catch (err) {
      return fail(err instanceof ArtexClientError ? err.reason : "network_error");
    }
    if (!health.ok) return fail("unhealthy");
    if (health.service !== undefined && health.service !== "artex") {
      return { ...fail("service_mismatch"), version: health.version };
    }
    // 2. version floor. Only health.version is read (the v0.3.15 image reports it;
    // the unauthenticated v0.7.2 response does not). No other endpoint is called for
    // a version. `version` is
    // undefined when none is reported.
    const version = health.version;
    const versionReported = version !== undefined;
    const base = { ...(versionReported ? { version } : {}), floor: this.opts.minVersion, checkedAt };
    if (versionReported) {
      // reported but unparseable ("dev") = version_unknown — still fails
      const prefix = parseVersionPrefix(version);
      if (!prefix) return { ...fail("version_unknown"), ...base };
      if (!versionAtLeast(version, this.opts.minVersion)) {
        if (this.opts.enforceVersionFloor) return { ...fail("version_floor"), ...base };
        return { ok: true, warning: "version_floor", ...base };
      }
    }
    // 3. API-surface check on authenticated endpoints (the mismatch catcher)
    try {
      const tasks = await this.authed("/api/tasks");
      if (tasks.status !== 200) {
        return { ...fail(tasks.status === 404 || tasks.status === 501 ? "api_surface_changed" : "unexpected_status"), ...base };
      }
      if (tasks.json === null || typeof tasks.json !== "object") {
        return { ...fail("api_surface_changed"), ...base };
      }
      const findings = await this.authed("/api/exploration/findings?page=1&limit=1");
      if (findings.status === 401) return { ...fail("auth_failed"), ...base };
      if (findings.status !== 200) {
        return { ...fail(findings.status === 404 || findings.status === 501 ? "api_surface_changed" : "unexpected_status"), ...base };
      }
      const rows = extractFindingsRows(findings.json);
      if (rows === null) return { ...fail("api_surface_changed"), ...base };
      for (const row of rows) {
        const parsed = artexFindingSchema.safeParse(row);
        // Load-bearing fields: severity / vulnclass / summary must survive the parse.
        if (!parsed.success || !parsed.data.severity || !parsed.data.summary) {
          return { ...fail("api_surface_changed"), ...base };
        }
      }
      // No runtime version reported (the unauthenticated pinned v0.7.2 response): the floor cannot be
      // enforced by probe, whatever ARTEX_ENFORCE_VERSION_FLOOR says — failing closed
      // here would make ARTEX permanently unavailable. The probe passes with warning
      // `version_unverified`; the image's version is proven by the ARTEX_TAG pin /
      // image-label check instead.
      return { ok: true, ...(versionReported ? {} : { warning: "version_unverified" }), ...base };
    } catch (err) {
      return fail(err instanceof ArtexClientError ? err.reason : "network_error");
    }
  }

  // ---------- task lifecycle (§4.3) ----------

  async createTask(req: { name: string; description: string; goal: string; timeoutSeconds: number; coverageEnabled: boolean }): Promise<ArtexTaskDto> {
    const res = await this.authed("/api/tasks", {
      method: "POST",
      body: JSON.stringify({
        name: req.name,
        description: req.description,
        goal: req.goal,
        timeout_seconds: req.timeoutSeconds,
        coverage_enabled: req.coverageEnabled,
        // v0.7.2 defaults Turbo mode ON for a new task when the field is omitted
        // (auto-accepting its approval requests). Human approval gates stay in
        // force, so opt out explicitly; v0.7.1 ignores the unknown field.
        turbo: false,
      }),
    });
    if (res.status !== 201) {
      throw new ArtexClientError("unexpected_status", `artex task create returned ${res.status}: ${stringifyDetail(res.json)}`, res.status);
    }
    const parsed = artexTaskDtoSchema.safeParse(res.json);
    if (!parsed.success) throw new ArtexClientError("api_surface_changed", "artex task DTO malformed");
    return parsed.data;
  }

  /** Per-task findings pull (upstream cap 200 nodes; array response). */
  async listFindings(taskId: string): Promise<ArtexFinding[]> {
    const res = await this.authed(`/api/exploration/findings?task=${encodeURIComponent(taskId)}`);
    if (res.status !== 200) {
      throw new ArtexClientError("unexpected_status", `artex findings pull returned ${res.status}`, res.status);
    }
    const rows = extractFindingsRows(res.json);
    if (rows === null) throw new ArtexClientError("api_surface_changed", "artex findings response malformed");
    const out: ArtexFinding[] = [];
    for (const row of rows) {
      const parsed = artexFindingSchema.safeParse(row);
      if (!parsed.success) throw new ArtexClientError("api_surface_changed", "artex finding row malformed");
      out.push(parsed.data);
    }
    return out;
  }

  /** ARTEX's own task coverage (§5.4) — reference metadata only, never our metric. */
  async getTaskCoverage(taskId: string): Promise<ArtexCoverage> {
    const res = await this.authed(`/api/tasks/${encodeURIComponent(taskId)}/coverage`);
    if (res.status !== 200) {
      throw new ArtexClientError("unexpected_status", `artex coverage pull returned ${res.status}`, res.status);
    }
    const parsed = artexCoverageSchema.safeParse(res.json);
    if (!parsed.success) throw new ArtexClientError("api_surface_changed", "artex coverage response malformed");
    return parsed.data;
  }
}

/** ARTEX findings endpoints return a bare array (per-task / un-paged) or {items:[...]}
 * (paged global) — tolerate both, reject anything else. */
function extractFindingsRows(json: unknown): unknown[] | null {
  if (Array.isArray(json)) return json;
  if (json !== null && typeof json === "object") {
    const items = (json as Record<string, unknown>)["items"];
    if (Array.isArray(items)) return items;
  }
  return null;
}

function stringifyDetail(json: unknown): string {
  if (json !== null && typeof json === "object") {
    const err = (json as Record<string, unknown>)["error"];
    if (typeof err === "string") return err.slice(0, 200);
  }
  return "";
}
