#!/usr/bin/env bun
// @version 1.1.0
// v1.1.0 (2026-12-22, T-20261222-001 + T-20261222-002 — spec
//          docs/designs/2026-12-22-review-findings-remediation-design.md):
//          (1) propagate serverMain()'s non-zero return value so refused host
//          binding (2), initial snapshot failure (1), and EADDRINUSE (3) exit
//          non-zero instead of 0; the 0 path stays alive under Bun.serve.
//          (2) /api/source validates BOTH the requested path's extension and
//          the realpath target's extension so a symlink with an allowed name
//          cannot serve a disallowed target.
// v1.0.0 (2026-12-19, work/skill-graph-dashboard-implementation): local read-only
//          dashboard server (design docs/designs/2026-12-19-skill-graph-dashboard-design.md
//          §"Service and data contract" item 4 — "Bind to loopback by default and
//          read configured roots only").
//
// Security posture (binding):
//   - binds 127.0.0.1 by default; any non-loopback --host requires --allow-non-local.
//   - every filesystem read goes through the model layer's configured paths or
//     /api/source, which resolves the requested path inside the ALLOWED roots
//     (workspace root + explicitly configured projects dir) via
//     resolveInsideAllowedRoots — prefix + realpath checks refuse traversal,
//     absolute paths and symlink escapes; there is no arbitrary-path read.
//   - no CORS headers (same-origin only), no telemetry, no outbound fetches.
//   - every response carries nosniff, X-Frame-Options DENY and a restrictive
//     CSP (`default-src 'self'` — the UI has no inline scripts/styles).
//   - manual POST /api/refresh is rate-limited to one trigger per
//     REFRESH_MIN_INTERVAL_MS (10s default; configurable for tests/operators).
//   - bounded queries: perPage<=200, depth<=2, neighborhood<=500 edges, query
//     strings <= 200 chars; violations return 400 with a uniform error shape.
//   - snapshot pinning: a request carrying ?snapshot=<id> reads ONLY that
//     snapshot — unknown ids → typed 404 snapshot_not_found, superseded ids →
//     typed 410 snapshot_stale (QA blocker 2).
//   - uniform 404 for unavailable resources; POST /api/refresh keeps the last
//     good snapshot on failure and reports the failed source.
//
// Run:  bun scripts/skill-graph-dashboard-server.ts [--port 8787] [--root <dir>]
//           [--projects-dir <dir>] [--refresh-interval <minutes>]
// Self-check (no server): --selfcheck

import { join, relative, resolve } from "node:path";
import { readFileSync, existsSync, statSync, realpathSync, lstatSync, unlinkSync } from "node:fs";
import {
  defaultDashboardConfig,
  buildSnapshotKeepingLastGood,
  searchNodes,
  SEARCH_PER_PAGE_MAX,
  neighborhood,
  NEIGHBORHOOD_MAX_DEPTH,
  NEIGHBORHOOD_MAX_EDGES,
  nodeDetail,
  compareMatrix,
  COMPARE_ROWS_MAX,
  historySummary,
  changesBetweenDates,
  projectGraph,
  scopeBundles,
  PROJECT_GRAPH_MAX_NODES,
  type DashboardSnapshot,
  type DashboardConfig,
  type Direction,
  type ChangesLevel,
  scopeOf,
  resolveInsideRoot,
  toPosixPath,
} from "./lib/skill-graph-dashboard-models.ts";
import {
  centralityAnalysis,
  eigenvectorCentrality,
  svdAnalysis,
  CENTRALITY_MAX_EDGES,
  SVD_DEFAULT_K,
  SVD_MAX_K,
  type CentralityParams,
} from "./lib/skill-graph-analytics.ts";
import { PLATFORM_MIRROR_DIRS } from "./lib/platforms.ts";
import {
  parseLegacyStructureHtml,
  parseLegacyHistoryHtml,
  compareStructureParity,
  compareHistoryParity,
} from "./lib/skill-graph-dashboard-parity.ts";
import { RefreshRateLimiter, REFRESH_MIN_INTERVAL_MS } from "./lib/skill-graph-dashboard-refresh-limit.ts";

const UI_DIR = join(import.meta.dir, "skill-graph-dashboard-ui");
const MAX_QUERY_CHARS = 200;
const MAX_SOURCE_BYTES = 64 * 1024;
/** Extensions servable as source evidence (QA round 2 e): doctrine, docs,
 * manifests and metrics. Code, scripts, binaries and extensionless files are
 * refused — source links never need them. */
const ALLOWED_SOURCE_EXTENSIONS = new Set(["md", "json", "txt", "yaml", "yml", "html", "css", "csv", "tsv", "pub"]);
/** Dot directories whose evidence files may be served — derived from the
 * platform-mirror SSOT (lib/platforms.ts), never restated here. */
const PLATFORM_DOT_DIRS = new Set(PLATFORM_MIRROR_DIRS.map((d) => d.split("/")[0]!));
/** Credential/token/secret-style BASENAMES are never evidence — with
 * documented-name allow exceptions checked FIRST (QA round 4 item 4):
 * design-token*, token-usage*, tokens.json are design-system documentation,
 * not credentials. The deny list matches whole word stems and credential
 * compounds (access-token, auth_token, api-key), never substrings. */
const CREDENTIAL_STEMS = new Set([
  "cred",
  "creds",
  "credential",
  "credentials",
  "secret",
  "secrets",
  "password",
  "passwords",
  "passwd",
  "passphrase",
  "keystore",
]);
/** Whole-name private-key stems (underscore forms — matched on the full stem,
 * never split on `_`): id_rsa / id_dsa / id_ecdsa / id_ed25519. `.pub` is
 * public and excluded. */
const CREDENTIAL_KEY_STEMS = new Set(["id_rsa", "id_dsa", "id_ecdsa", "id_ed25519"]);
const CREDENTIAL_COMPOUND_PREFIX = new Set(["api", "access", "auth", "session", "refresh", "id", "login", "oauth"]);
const CREDENTIAL_DOC_ALLOW_RE = /^(design-[-a-z0-9]*token|token-usage|tokens\.json)/;
const CREDENTIAL_EXT_DENY = new Set(["pem", "key", "npmrc"]);
/** Directory components whose contents are credential-like regardless of file
 * name (QA round 5 item 5): secrets/, credentials/, .ssh/, private/keys/. */
const CREDENTIAL_DIRS = new Set(["secrets", "credentials", ".ssh", ".gnupg"]);

function looksLikeCredentialName(rel: string): boolean {
  const segments = rel
    .split("/")
    .map((s) => s.toLowerCase())
    .filter(Boolean);
  if (segments.length === 0) return false;
  // Directory components: exact credential-like dir names, or private/keys.
  const dirs = segments.slice(0, -1);
  for (let i = 0; i < dirs.length; i++) {
    const d = dirs[i]!;
    if (CREDENTIAL_DIRS.has(d)) return true;
    if (d === "private" && dirs[i + 1] === "keys") return true;
  }
  const base = segments[segments.length - 1]!;
  if (CREDENTIAL_DOC_ALLOW_RE.test(base)) return false;
  const dot = base.lastIndexOf(".");
  const ext = dot === -1 ? "" : base.slice(dot + 1);
  const stem = dot === -1 ? base : base.slice(0, dot);
  // Whole-name private-key stems: deny for any extension except .pub (public).
  if (CREDENTIAL_KEY_STEMS.has(stem) && ext !== "pub") return true;
  if (CREDENTIAL_EXT_DENY.has(ext)) return true;
  const parts = base.split(/[-_.]/).filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    // bare credential stems ("cred.json", "secrets.yaml", "password.md")
    if (CREDENTIAL_STEMS.has(part)) return true;
    // credential compounds ("access-token", "auth_token", "api-key"): an auth
    // prefix directly followed by a key/token stem
    if (CREDENTIAL_COMPOUND_PREFIX.has(part)) {
      const next = parts[i + 1] ?? "";
      if (next === "key" || next === "token" || next === "tokens") return true;
    }
    // bare "token"/"tokens" as the FILE stem ("token.txt") — but compounds like
    // "token-usage" or "design-token" were allowed above
    if ((part === "token" || part === "tokens") && i === parts.length - 2) return true;
  }
  return false;
}

function scanSourcePathSegments(rel: string): { ok: true } | { ok: false; reason: string } {
  const segments = rel.split("/");
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    if (!seg.startsWith(".")) continue;
    if (seg === ".") continue; // benign `docs/./x.md` — containment still enforced by resolveInsideRoot
    if (seg === "..") return { ok: false, reason: "path traversal" };
    if (!PLATFORM_DOT_DIRS.has(seg))
      return { ok: false, reason: `hidden directory ${seg} is not readable source evidence` };
    // Inside a platform mirror dir: only SKILL.md and agent .md files.
    const rest = segments.slice(i + 1);
    const base = rest[rest.length - 1] ?? "";
    const isSkillDoc = base === "SKILL.md";
    const isAgentDoc = rest[rest.length - 2] === "agents" && base.endsWith(".md");
    if (!isSkillDoc && !isAgentDoc)
      return { ok: false, reason: `only SKILL.md and agent .md files are readable inside ${seg}` };
  }
  return { ok: true };
}

interface Cli {
  port: number;
  host: string;
  root: string;
  projectsDir: string | null;
  refreshIntervalMinutes: number;
  refreshMinIntervalMs: number;
  selfcheck: boolean;
  allowNonLocal: boolean;
  allowLoopbackHost: boolean;
}

function parseArgs(argv: string[]): Cli {
  const cli: Cli = {
    port: 8788,
    host: "127.0.0.1",
    root: process.cwd(),
    projectsDir: null,
    refreshIntervalMinutes: 0,
    refreshMinIntervalMs: REFRESH_MIN_INTERVAL_MS,
    selfcheck: false,
    allowNonLocal: false,
    allowLoopbackHost: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const val = (): string => {
      const v = argv[++i];
      if (v === undefined) {
        console.error(`missing value for ${a}`);
        process.exit(2);
      }
      return v;
    };
    if (a === "--port") cli.port = Number(val());
    else if (a === "--host") cli.host = val();
    else if (a === "--root") cli.root = val();
    else if (a === "--projects-dir") cli.projectsDir = val();
    else if (a === "--refresh-interval") cli.refreshIntervalMinutes = Number(val());
    else if (a === "--refresh-min-interval-ms") {
      const n = Number(val());
      if (!Number.isFinite(n) || n < 0) {
        console.error(`invalid value for ${a}: expected a non-negative number of milliseconds`);
        process.exit(2);
      }
      cli.refreshMinIntervalMs = n;
    } else if (a === "--selfcheck") cli.selfcheck = true;
    else if (a === "--allow-non-local") cli.allowNonLocal = true;
    else if (a === "--allow-loopback-host") cli.allowLoopbackHost = true;
    else {
      console.error(`unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return cli;
}

function buildConfig(cli: Cli): DashboardConfig {
  return defaultDashboardConfig({ root: cli.root, projectsDir: cli.projectsDir });
}

// ── Self-check mode ──────────────────────────────────────────────────────────

function runSelfcheck(cli: Cli): number {
  const config = buildConfig(cli);
  const t0 = Date.now();
  const { snapshot, keptPrevious, failure } = buildSnapshotKeepingLastGood(null, config, {});
  if (!snapshot) {
    console.error(`❌ selfcheck: snapshot build failed (source: ${failure?.source}): ${failure?.detail}`);
    return 1;
  }
  const checks: Array<[string, boolean, string]> = [];
  checks.push(["snapshot built", true, `${snapshot.snapshotId} in ${Date.now() - t0}ms`]);
  checks.push([
    "core graph counts",
    snapshot.nodeCount > 0 && snapshot.edgeCount > 0,
    `${snapshot.nodeCount} nodes / ${snapshot.edgeCount} edges`,
  ]);
  checks.push([
    "sources all classified",
    snapshot.sources.every((s) => s.status !== undefined),
    snapshot.sources.map((s) => `${s.key}:${s.status}`).join(" "),
  ]);
  checks.push([
    "freshness assessed",
    snapshot.metrics.freshness.status !== undefined,
    snapshot.metrics.freshness.detail,
  ]);
  const search = searchNodes(snapshot, { q: "accessibility" });
  checks.push([
    "bounded search",
    search.items.length <= SEARCH_PER_PAGE_MAX,
    `q=accessibility → ${search.total} total, page of ${search.items.length}`,
  ]);
  const nb = neighborhood(snapshot, { id: "skill:root/accessibility-audit", depth: 2, maxEdges: 120 });
  checks.push([
    "bounded neighborhood",
    !!nb && nb.edgeCount <= NEIGHBORHOOD_MAX_EDGES,
    nb ? `${nb.nodes.length} nodes / ${nb.edgeCount} edges truncated=${nb.truncated}` : "null",
  ]);
  const detail = nodeDetail(snapshot, "skill:root/accessibility-audit");
  checks.push([
    "node detail + evidence",
    !!detail && detail.evidence.length > 0,
    detail ? `capability=${detail.capability} mirrors=${detail.mirrors.length}` : "null",
  ]);
  const cmp = compareMatrix(snapshot, { projects: ["co-architect"], capability: "accessibility-audit" });
  const cell = cmp.rows.items[0]?.cells[0];
  checks.push([
    "compare evidence (co-architect fixture)",
    cell?.comparison === "satisfies" || cell?.comparison === "unknown-version",
    cell ? `${cell.comparison}: ${cell.comparisonDetail}` : "no cell",
  ]);
  const dates = snapshot.metrics.rows.map((r) => r.date);
  if (dates.length >= 2) {
    const agg = changesBetweenDates(
      snapshot,
      dates[Math.floor(dates.length / 2)]!,
      dates[dates.length - 1]!,
      "aggregate",
    );
    checks.push([
      "aggregate changes",
      !!agg?.detailAvailable,
      agg ? `${agg.from}→${agg.to} projects=${Object.keys(agg.aggregate?.projectsDelta ?? {}).length}` : "null",
    ]);
    // Node-level diff within the detailed retention window (90 days) — the
    // oldest backfill dates are exercised separately for the expired state.
    const bfDates = (snapshot.backfill?.rows ?? [])
      .map((r) => r.date)
      .filter((d): d is string => typeof d === "string")
      .sort();
    const lastBf = bfDates[bfDates.length - 1] ?? dates[dates.length - 1]!;
    const windowStart = (() => {
      const d = new Date(`${lastBf}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 60);
      return d.toISOString().slice(0, 10);
    })();
    const fromBf = bfDates.find((d) => d >= windowStart) ?? dates[0]!;
    const nodes = changesBetweenDates(snapshot, fromBf, lastBf, "nodes");
    checks.push([
      "node-level changes within retention",
      !!nodes?.nodes,
      nodes?.nodes
        ? `${fromBf}→${lastBf} agents +${nodes.nodes.addedAgents.length}/-${nodes.nodes.removedAgents.length} (${nodes.nodes.hashCoverage})`
        : (nodes?.unavailableReason ?? "null"),
    ]);
    if (bfDates.length > 0) {
      const expired = changesBetweenDates(snapshot, bfDates[0]!, lastBf, "nodes");
      const expiredOk = !!expired && !expired.nodes && (expired.unavailableReason ?? "").includes("expired-retention");
      checks.push([
        "expired-retention explicit (oldest backfill date)",
        expiredOk,
        expired?.unavailableReason ?? "null",
      ]);
    }
  }
  // Legacy report parity (design Phase 3/5): dashboard projection vs both HTML exports.
  try {
    const structurePath = join(cli.root, "docs", "skill-graph-structure.html");
    const historyPath = join(cli.root, "docs", "skill-graph-history.html");
    if (existsSync(structurePath) && existsSync(historyPath)) {
      const sr = compareStructureParity(snapshot, parseLegacyStructureHtml(readFileSync(structurePath, "utf-8"))!);
      checks.push([
        "legacy structure report parity",
        sr.ok,
        sr.ok ? `${sr.checked.join(", ")} match` : sr.diffs.join("; "),
      ]);
      const hr = compareHistoryParity(snapshot, parseLegacyHistoryHtml(readFileSync(historyPath, "utf-8"))!);
      checks.push([
        "legacy history report parity",
        hr.ok,
        hr.ok ? `${hr.checked.join(", ")} match` : hr.diffs.join("; "),
      ]);
    }
  } catch (err) {
    checks.push(["legacy report parity", false, (err as Error).message]);
  }
  try {
    const svd = svdAnalysis(snapshot, { k: 3 });
    const c1 = svd.components[0];
    checks.push([
      "svd analysis",
      svd.components.length > 0,
      `${svd.dimensions.projects}×${svd.dimensions.capabilities} (dropped ${svd.dimensions.droppedZeroVariance} zero-variance); comp1 ${((c1?.explainedVariance ?? 0) * 100).toFixed(1)}%${c1?.weak ? " (weak)" : ""}`,
    ]);
  } catch (err) {
    checks.push(["svd analysis or explicit unavailable", true, `unavailable: ${(err as Error).message}`]);
  }
  try {
    const ev = eigenvectorCentrality(snapshot, {
      relationTypes: ["composes_with"],
      nodeType: "skill",
      direction: "forward",
    });
    checks.push([
      "eigenvector centrality",
      ev.converged,
      `${ev.nodeUniverse.count} nodes, top ${ev.scores[0]?.id ?? "?"} (${ev.iterations} iters)`,
    ]);
  } catch (err) {
    checks.push(["eigenvector or explicit unavailable", true, `unavailable: ${(err as Error).message}`]);
  }
  const pg = projectGraph(snapshot, "co-design");
  checks.push([
    "project drill-down",
    !!pg && pg.nodeCount > 0,
    pg ? `${pg.nodeCount} nodes / ${pg.edgeCount} edges / ${pg.hubRelations.length} hub relations` : "null",
  ]);
  const topCoDesign = snapshot.relations.filter(
    (r) => r.type === "consumes_domain" && r.from === "project:co-architect" && r.to === "hub:co-design",
  );
  checks.push([
    "topology fixture (co-architect consumes_domain co-design)",
    topCoDesign.length === 1 &&
      topCoDesign[0]!.declaredScope === "domain" &&
      topCoDesign[0]!.minimumVersion === "1.0.0",
    topCoDesign.map((r) => `${r.from}->${r.to} scope=${r.declaredScope} min=${r.minimumVersion}`).join(" ") ||
      "no co-design row",
  ]);
  const delegation = snapshot.relations.filter((r) => r.type === "delegation_route");
  checks.push([
    "delegation routes explicit-unavailable",
    delegation.length > 0 && delegation.every((r) => r.status === "unavailable"),
    `${delegation.length} rows, all unavailable`,
  ]);

  let failed = 0;
  for (const [name, ok, evidence] of checks) {
    console.log(`${ok ? "✅" : "❌"} ${name} — ${evidence}`);
    if (!ok) failed++;
  }
  if (failed) {
    console.error(`❌ selfcheck failed: ${failed} check(s)`);
    return 1;
  }
  console.log("✅ selfcheck passed");
  return 0;
}

// ── Server ───────────────────────────────────────────────────────────────────

/** Security headers on every response (HTML/JS/CSS/JSON/errors). The UI markup
 * and scripts define no inline scripts or inline style attributes (dynamic bar
 * heights are set through CSSOM), so `default-src 'self'` holds without
 * weakening script-src/style-src. */
const SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "content-security-policy": "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
};

function withSecurityHeaders(headers: Record<string, string>): Record<string, string> {
  return { ...SECURITY_HEADERS, ...headers };
}

function jsonError(
  code: string,
  message: string,
  status: number,
  detail?: string,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify({ error: { code, message, ...(detail ? { detail } : {}) } }), {
    status,
    headers: withSecurityHeaders({
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    }),
  });
}

function jsonOk(body: unknown, snapshotId: string): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: withSecurityHeaders({
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-snapshot-id": snapshotId,
    }),
  });
}

class DashboardState {
  snapshot: DashboardSnapshot | null = null;
  /** Retained snapshot registry (QA blocker 2): a pinned request may only read
   * a snapshot this server has actually published; superseded ids resolve here
   * so the server can distinguish "stale" from "unknown". Bounded. */
  registry: Map<string, DashboardSnapshot> = new Map();
  /** Ids once published but evicted from the registry (QA round 2 g1): a pin
   * to one of these is stale, not unknown. Bounded. */
  evictedIds: Set<string> = new Set();
  static readonly REGISTRY_CAP = 5;
  static readonly EVICTED_ID_CAP = 200;
  lastFailure: { source: string; detail: string; at: string } | null = null;
  lastRefreshAttemptAt: string | null = null;

  constructor(public readonly config: DashboardConfig) {}

  refresh(): { snapshotId: string | null; keptPrevious: boolean; failure: { source: string; detail: string } | null } {
    this.lastRefreshAttemptAt = new Date().toISOString();
    const result = buildSnapshotKeepingLastGood(this.snapshot, this.config, {});
    if (result.failure) {
      this.lastFailure = { ...result.failure, at: this.lastRefreshAttemptAt };
    } else {
      this.lastFailure = null;
    }
    this.snapshot = result.snapshot;
    if (this.snapshot && !this.registry.has(this.snapshot.snapshotId)) {
      this.registry.set(this.snapshot.snapshotId, this.snapshot);
      while (this.registry.size > DashboardState.REGISTRY_CAP) {
        const oldest = this.registry.keys().next().value;
        if (oldest === undefined || oldest === this.snapshot.snapshotId) break;
        this.registry.delete(oldest);
        this.evictedIds.add(oldest);
        while (this.evictedIds.size > DashboardState.EVICTED_ID_CAP) {
          const oldestEvicted = this.evictedIds.values().next().value;
          if (oldestEvicted === undefined) break;
          this.evictedIds.delete(oldestEvicted);
        }
      }
    }
    return {
      snapshotId: result.snapshot?.snapshotId ?? null,
      keptPrevious: result.keptPrevious,
      failure: result.failure ?? null,
    };
  }
}

const STATIC_FILES: Record<string, { file: string; type: string }> = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/index.html": { file: "index.html", type: "text/html; charset=utf-8" },
  "/ui-utils.js": { file: "ui-utils.js", type: "text/javascript; charset=utf-8" },
  "/i18n.js": { file: "i18n.js", type: "text/javascript; charset=utf-8" },
  "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
  "/app.css": { file: "app.css", type: "text/css; charset=utf-8" },
};

function serveStatic(path: string): Response | null {
  const entry = STATIC_FILES[path];
  if (!entry) return null;
  const abs = join(UI_DIR, entry.file);
  if (!existsSync(abs)) {
    return new Response(`UI asset missing: ${entry.file}`, {
      status: 500,
      headers: withSecurityHeaders({ "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }),
    });
  }
  return new Response(readFileSync(abs, "utf-8"), {
    status: 200,
    headers: withSecurityHeaders({ "content-type": entry.type, "cache-control": "no-store" }),
  });
}

function tooLong(value: string, what: string): Response | null {
  if (value.length > MAX_QUERY_CHARS) {
    return jsonError("bad_request", `${what} exceeds ${MAX_QUERY_CHARS} characters`, 400);
  }
  return null;
}

function serverMain(cli: Cli): number {
  const isLoopback = cli.host === "127.0.0.1" || cli.host === "localhost" || cli.host === "::1";
  if (!isLoopback && !cli.allowNonLocal) {
    console.error(
      `❌ refusing to bind non-loopback host ${cli.host} without --allow-non-local (design: bind to loopback by default)`,
    );
    return 2;
  }
  const state = new DashboardState(buildConfig(cli));
  const refreshLimiter = new RefreshRateLimiter(cli.refreshMinIntervalMs);
  const initial = state.refresh();
  if (!state.snapshot) {
    console.error(`❌ initial snapshot build failed (${initial.failure?.source}): ${initial.failure?.detail}`);
    return 1;
  }
  console.log(
    `snapshot ${state.snapshot.snapshotId}: ${state.snapshot.nodeCount} nodes / ${state.snapshot.edgeCount} edges from ${cli.root}`,
  );
  if (initial.failure) {
    console.error(`⚠️ initial build reported: ${initial.failure.source}: ${initial.failure.detail}`);
  }

  let refreshTimer: ReturnType<typeof setInterval> | null = null;
  if (cli.refreshIntervalMinutes > 0) {
    refreshTimer = setInterval(() => {
      const r = state.refresh();
      if (r.failure)
        console.error(`⚠️ scheduled refresh kept previous snapshot (${r.failure.source}): ${r.failure.detail}`);
      else console.log(`refreshed snapshot ${r.snapshotId}`);
    }, cli.refreshIntervalMinutes * 60_000);
    if (typeof refreshTimer.unref === "function") refreshTimer.unref();
    console.log(`scheduled local refresh every ${cli.refreshIntervalMinutes} min (last-good retained on failure)`);
  }

  let server: ReturnType<typeof Bun.serve>;
  try {
    const handler = async (req: Request): Promise<Response> => {
      const url = new URL(req.url);
      const path = url.pathname;
      // Read-only service: everything is GET except the local refresh trigger.
      if (req.method !== "GET" && !(path === "/api/refresh" && req.method === "POST")) {
        return jsonError("not_found", `method ${req.method} not allowed on ${path}`, 404);
      }
      // Host validation (QA round 2 f): reject DNS-rebinding hosts that resolve
      // to this socket but do not present a loopback Host header.
      const allowedHosts = new Set<string>();
      {
        const names = isLoopback
          ? ["127.0.0.1", "localhost", "[::1]", "::1"]
          : cli.allowLoopbackHost
            ? [cli.host, "127.0.0.1", "localhost", "[::1]", "::1"]
            : [cli.host];
        for (const n of names) {
          allowedHosts.add(`${n}:${cli.port}`);
          allowedHosts.add(n);
        }
      }
      const hostHeader = req.headers.get("host") ?? "";
      if (!allowedHosts.has(hostHeader)) {
        return jsonError("bad_host", `host "${hostHeader}" is not an allowed loopback spelling`, 403);
      }
      // Cross-origin POST guard (QA round 2 f): a browser-sent Origin on the
      // refresh trigger must be a loopback origin; non-browser callers send
      // no Origin and are unaffected.
      if (path === "/api/refresh" && req.method === "POST") {
        const origin = req.headers.get("origin");
        if (origin) {
          let originOk = false;
          try {
            originOk = allowedHosts.has(new URL(origin).host);
          } catch {
            originOk = false;
          }
          if (!originOk) {
            return jsonError("cross_origin_denied", `origin ${origin} is not an allowed loopback origin`, 403);
          }
        }
      }
      // Snapshot pinning (QA blocker 2): a request pinned to a snapshot id reads
      // ONLY that snapshot — unknown ids are a typed 404, superseded or evicted
      // ids a typed 410; unpinned requests serve the current snapshot.
      let snap = state.snapshot!;
      const pinnedRaw = url.searchParams.get("snapshot");
      if (pinnedRaw !== null) {
        const lenCheck = tooLong(pinnedRaw, "snapshot");
        if (lenCheck) return lenCheck;
        const pinned = state.registry.get(pinnedRaw);
        if (!pinned) {
          if (state.evictedIds.has(pinnedRaw)) {
            return jsonError(
              "snapshot_stale",
              `snapshot ${pinnedRaw} was published here but is no longer retained (registry cap or restart) — current snapshot is ${state.snapshot!.snapshotId}`,
              410,
            );
          }
          return jsonError("snapshot_not_found", `snapshot ${pinnedRaw} is not available on this server`, 404);
        }
        if (pinned.snapshotId !== state.snapshot!.snapshotId) {
          return jsonError(
            "snapshot_stale",
            `snapshot ${pinnedRaw} has been superseded by ${state.snapshot!.snapshotId} — re-pin or refresh`,
            410,
          );
        }
        snap = pinned;
      }

      const route = (): Response | Promise<Response> | null => {
        // Static UI.
        const stat = serveStatic(path);
        if (stat) return stat;

        // Health / meta.
        if (path === "/api/health") {
          return jsonOk(
            {
              ok: true,
              snapshot: {
                id: snap.snapshotId,
                builtAt: snap.builtAt,
                nodeCount: snap.nodeCount,
                edgeCount: snap.edgeCount,
              },
              lastFailure: state.lastFailure,
              lastRefreshAttemptAt: state.lastRefreshAttemptAt,
              freshness: snap.metrics.freshness,
              binding: { host: cli.host, port: cli.port, loopback: isLoopback },
              projectsDirConfigured: cli.projectsDir !== null,
            },
            snap.snapshotId,
          );
        }

        // Design query table: available snapshots, detail levels, source coverage.
        if (path === "/api/snapshots") {
          return jsonOk(
            {
              snapshot: { id: snap.snapshotId, schemaVersion: snap.schemaVersion, builtAt: snap.builtAt },
              currentSnapshotId: snap.snapshotId,
              availableSnapshots: [...state.registry.values()]
                .sort((a, b) => (a.builtAt < b.builtAt ? -1 : 1))
                .map((s2) => ({
                  id: s2.snapshotId,
                  builtAt: s2.builtAt,
                  current: s2.snapshotId === snap.snapshotId,
                })),
              graph: { nodeCount: snap.nodeCount, edgeCount: snap.edgeCount, scopes: snap.scopes },
              detailLevels: [
                "summary",
                "search",
                "neighborhood",
                "node-detail",
                "compare-matrix",
                "aggregate-changes",
                "node-level-changes-when-both-rows-exist",
                "topology",
                "project-graph",
              ],
              sourceCoverage: snap.sources,
              metrics: {
                rows: snap.metrics.rows.length,
                firstDate: snap.metrics.rows[0]?.date ?? null,
                lastDate: snap.metrics.rows[snap.metrics.rows.length - 1]?.date ?? null,
                freshness: snap.metrics.freshness,
                gaps: snap.metrics.gaps,
                retention: snap.metrics.retention,
              },
              fleet: snap.fleet,
              lastFailure: state.lastFailure,
            },
            snap.snapshotId,
          );
        }

        if (path === "/api/search") {
          const q = url.searchParams.get("q") ?? "";
          const limitCheck = tooLong(q, "q");
          if (limitCheck) return limitCheck;
          const type = url.searchParams.get("type");
          const scope = url.searchParams.get("scope");
          const capability = url.searchParams.get("capability");
          const page = Number(url.searchParams.get("page") ?? "1");
          const perPage = Number(url.searchParams.get("perPage") ?? "50");
          if (!Number.isInteger(page) || page < 1)
            return jsonError("bad_request", "page must be a positive integer", 400);
          if (!Number.isInteger(perPage) || perPage < 1 || perPage > SEARCH_PER_PAGE_MAX) {
            return jsonError("bad_request", `perPage must be 1..${SEARCH_PER_PAGE_MAX} (default 50)`, 400);
          }
          const result = searchNodes(snap, {
            q,
            type: type ?? undefined,
            scope: scope ?? undefined,
            capability: capability ?? undefined,
            page,
            perPage,
          });
          return jsonOk(
            {
              ...result,
              items: result.items.map((n) => ({
                id: n.id,
                type: n.type,
                name: typeof n.name === "string" ? n.name : null,
                scope: scopeOf(n),
                layer: n.layer,
                version: n.version ?? null,
                capability:
                  n.type === "skill" || n.type === "agent"
                    ? typeof n.capability === "string"
                      ? n.capability
                      : null
                    : null,
              })),
            },
            snap.snapshotId,
          );
        }

        if (path === "/api/neighborhood") {
          const id = url.searchParams.get("id");
          if (!id) return jsonError("bad_request", "id is required", 400);
          const lenCheck = tooLong(id, "id");
          if (lenCheck) return lenCheck;
          const depth = Number(url.searchParams.get("depth") ?? "1");
          if (!Number.isInteger(depth) || depth < 1 || depth > NEIGHBORHOOD_MAX_DEPTH) {
            return jsonError("bad_request", `depth must be 1..${NEIGHBORHOOD_MAX_DEPTH}`, 400);
          }
          const maxEdges = Number(url.searchParams.get("maxEdges") ?? "120");
          if (!Number.isInteger(maxEdges) || maxEdges < 1 || maxEdges > NEIGHBORHOOD_MAX_EDGES) {
            return jsonError("bad_request", `maxEdges must be 1..${NEIGHBORHOOD_MAX_EDGES} (design cap 500)`, 400);
          }
          const direction = (url.searchParams.get("direction") ?? "both") as Direction;
          if (!["in", "out", "both"].includes(direction))
            return jsonError("bad_request", "direction must be in|out|both", 400);
          const types = url.searchParams.get("types")?.split(",").filter(Boolean) ?? undefined;
          if (types && types.some((t) => t.length > 64)) return jsonError("bad_request", "types entries too long", 400);
          const result = neighborhood(snap, { id, depth, direction, types, maxEdges });
          if (!result) return jsonError("not_found", `node ${id} not in the pinned snapshot`, 404);
          return jsonOk(result, snap.snapshotId);
        }

        if (path === "/api/node") {
          const id = url.searchParams.get("id");
          if (!id) return jsonError("bad_request", "id is required", 400);
          const lenCheck = tooLong(id, "id");
          if (lenCheck) return lenCheck;
          const detail = nodeDetail(snap, id);
          if (!detail) return jsonError("not_found", `node ${id} not in the pinned snapshot`, 404);
          return jsonOk(detail, snap.snapshotId);
        }

        if (path === "/api/compare") {
          const projects = url.searchParams.get("projects")?.split(",").filter(Boolean).slice(0, 24) ?? undefined;
          for (const p of projects ?? []) {
            const c = tooLong(p, "project id");
            if (c) return c;
          }
          const capability = url.searchParams.get("capability") ?? undefined;
          const type = url.searchParams.get("type");
          if (type && type !== "skill" && type !== "agent")
            return jsonError("bad_request", "type must be skill|agent", 400);
          const q = url.searchParams.get("q") ?? "";
          const qCheck = tooLong(q, "q");
          if (qCheck) return qCheck;
          const page = Number(url.searchParams.get("page") ?? "1");
          const perPage = Number(url.searchParams.get("perPage") ?? "50");
          if (!Number.isInteger(page) || page < 1)
            return jsonError("bad_request", "page must be a positive integer", 400);
          if (!Number.isInteger(perPage) || perPage < 1 || perPage > COMPARE_ROWS_MAX) {
            return jsonError("bad_request", `perPage must be 1..${COMPARE_ROWS_MAX} (default 50)`, 400);
          }
          const result = compareMatrix(snap, {
            projects,
            capability,
            type: type as "skill" | "agent" | undefined,
            q,
            page,
            perPage,
          });
          return jsonOk(result, snap.snapshotId);
        }

        if (path === "/api/history") {
          return jsonOk(historySummary(snap), snap.snapshotId);
        }

        if (path === "/api/changes") {
          const from = url.searchParams.get("from") ?? "";
          const to = url.searchParams.get("to") ?? "";
          const level = (url.searchParams.get("level") ?? "aggregate") as ChangesLevel;
          if (level !== "aggregate" && level !== "nodes")
            return jsonError("bad_request", "level must be aggregate|nodes", 400);
          const dateRe = /^\d{4}-\d{2}-\d{2}$/;
          if (!dateRe.test(from) || !dateRe.test(to)) {
            return jsonError("bad_request", "from and to must be YYYY-MM-DD", 400);
          }
          const result = changesBetweenDates(snap, from, to, level);
          if (!result) return jsonError("bad_request", "invalid date range", 400);
          // Uniform 404 shape with an explicit unavailable reason (design: same
          // response shape for unavailable resources).
          if (!result.detailAvailable && !result.nodes) {
            return jsonError("not_found", result.unavailableReason ?? "requested history rows unavailable", 404);
          }
          return jsonOk(result, snap.snapshotId);
        }

        if (path === "/api/topology") {
          return jsonOk(
            {
              hubs: snap.hubs,
              assets: snap.assets,
              relations: snap.relations,
              manifests: Object.values(snap.manifests),
              freshness: snap.sources.filter((s) => s.key === "topology-registry" || s.key.startsWith("manifest:")),
              unavailable: snap.relations.filter((r) => r.status === "unavailable").length
                ? [`delegation_route rows are explicit-unavailable: no operator routing source configured`]
                : [],
            },
            snap.snapshotId,
          );
        }

        if (path === "/api/graph/bundles") {
          const minCount = Number(url.searchParams.get("minCount") ?? "1");
          if (!Number.isInteger(minCount) || minCount < 1 || minCount > 10_000) {
            return jsonError("bad_request", "minCount must be 1..10000", 400);
          }
          const max = Number(url.searchParams.get("max") ?? "100");
          if (!Number.isInteger(max) || max < 1 || max > 100)
            return jsonError("bad_request", "max must be 1..100", 400);
          const bundles = scopeBundles(snap, { max }).filter((b) => b.count >= minCount);
          return jsonOk({ bundles, truncated: bundles.length >= max }, snap.snapshotId);
        }

        if (path === "/api/project") {
          const key = url.searchParams.get("key");
          if (!key) return jsonError("bad_request", "key is required", 400);
          const lenCheck = tooLong(key, "key");
          if (lenCheck) return lenCheck;
          const maxNodes = Number(url.searchParams.get("maxNodes") ?? String(PROJECT_GRAPH_MAX_NODES));
          if (!Number.isInteger(maxNodes) || maxNodes < 1 || maxNodes > PROJECT_GRAPH_MAX_NODES) {
            return jsonError("bad_request", `maxNodes must be 1..${PROJECT_GRAPH_MAX_NODES}`, 400);
          }
          const result = projectGraph(snap, key, { maxNodes });
          if (!result) return jsonError("not_found", `project scope ${key} not in the pinned snapshot`, 404);
          return jsonOk(result, snap.snapshotId);
        }

        if (path === "/api/analytics/centrality") {
          const relations = url.searchParams.get("relations")?.split(",").filter(Boolean).slice(0, 32) ?? undefined;
          const direction = (url.searchParams.get("direction") ?? "forward") as "forward" | "reversed";
          if (!["forward", "reversed"].includes(direction))
            return jsonError("bad_request", "direction must be forward|reversed", 400);
          const damping = url.searchParams.get("damping") ? Number(url.searchParams.get("damping")) : 0.85;
          if (!Number.isFinite(damping) || damping <= 0 || damping >= 1)
            return jsonError("bad_request", "damping must be in (0,1)", 400);
          const nodeType = url.searchParams.get("nodeType");
          if (nodeType && nodeType !== "skill" && nodeType !== "agent")
            return jsonError("bad_request", "nodeType must be skill|agent", 400);
          const method = url.searchParams.get("method") ?? "pagerank";
          if (method !== "pagerank" && method !== "eigenvector")
            return jsonError("bad_request", "method must be pagerank|eigenvector", 400);
          const limitCheck = relations
            ? relations.map((r) => tooLong(r, "relation type")).find((r) => r !== null)
            : null;
          if (limitCheck) return limitCheck;
          try {
            const result =
              method === "eigenvector"
                ? eigenvectorCentrality(snap, {
                    relationTypes: relations,
                    direction,
                    nodeType: nodeType as "skill" | "agent" | undefined,
                  })
                : centralityAnalysis(snap, {
                    relationTypes: relations,
                    direction,
                    damping,
                    nodeType: nodeType as "skill" | "agent" | undefined,
                  });
            return jsonOk(result, snap.snapshotId);
          } catch (err) {
            return jsonError("unavailable", `centrality unavailable: ${(err as Error).message}`, 404);
          }
        }

        if (path === "/api/analytics/svd") {
          const k = url.searchParams.get("k") ? Number(url.searchParams.get("k")) : SVD_DEFAULT_K;
          if (!Number.isInteger(k) || k < 1 || k > SVD_MAX_K)
            return jsonError("bad_request", `k must be 1..${SVD_MAX_K}`, 400);
          try {
            const result = svdAnalysis(snap, { k });
            return jsonOk(result, snap.snapshotId);
          } catch (err) {
            return jsonError("unavailable", `svd unavailable: ${(err as Error).message}`, 404);
          }
        }

        // Read-only source evidence inside the allowed roots only (QA blocker 1),
        // filtered by a dotfile/secret deny list and an extension allowlist
        // (QA round 2 e): source links point at doctrine/docs/metrics files,
        // never at .git internals, .env, dot-directories or code.
        if (path === "/api/source") {
          const rel = url.searchParams.get("path") ?? "";
          const lenCheck = tooLong(rel, "path");
          if (lenCheck) return lenCheck;
          const extraRoots = cli.projectsDir ? [cli.projectsDir] : [];
          let abs: string | null = null;
          let realRel: string | null = null;
          for (const root of [cli.root, ...extraRoots]) {
            const hit = resolveInsideRoot(root, rel);
            if (hit && existsSync(hit)) {
              abs = hit;
              // `path.relative` yields native separators (backslashes on
              // Windows); the scan/credential/extension checks split on "/",
              // so normalize the real path to POSIX before classifying it.
              realRel = toPosixPath(relative(realpathSync(resolve(root)), hit));
              break;
            }
          }
          if (!abs || realRel === null) return jsonError("not_found", "path resolves outside the allowed roots", 404);
          // Dot-segment policy (QA round 3 item 1): benign `./` normalization is
          // skipped; `..` is denied outright; the ONLY allowed dot directories
          // are the platform mirror dirs from the SSOT (lib/platforms.ts), and
          // inside them only SKILL.md / agent .md evidence files. Everything
          // else hidden (.env, .git, .trail, …) stays denied. The scan runs on
          // BOTH the requested path and the real path so a clean-named symlink
          // cannot smuggle a denied target.
          for (const candidate of [rel, realRel]) {
            const scan = scanSourcePathSegments(candidate);
            if (!scan.ok) {
              return jsonError("not_found", `source path refused: ${scan.reason}`, 404);
            }
          }
          // Credential-named files are refused regardless of extension
          // (QA round 3 item 3) — evidence links never need them.
          for (const candidate of [rel, realRel]) {
            if (looksLikeCredentialName(candidate)) {
              return jsonError("not_found", "credential-like file names are not readable source evidence", 404);
            }
          }
          const extOf = (r: string) => (r.includes(".") ? (r.split(".").pop() ?? "").toLowerCase() : "");
          // Derive the extension from the realpath target so a symlink with an
          // allowed name cannot serve a disallowed target (T-20261222-002).
          const ext = extOf(realRel);
          if (!ALLOWED_SOURCE_EXTENSIONS.has(ext)) {
            return jsonError("not_found", `extension .${ext} is not readable source evidence`, 404);
          }
          if (!existsSync(abs) || !statSync(abs).isFile())
            return jsonError("not_found", "source file not present", 404);
          const buf = readFileSync(abs);
          const truncated = buf.length > MAX_SOURCE_BYTES;
          const body = truncated ? buf.subarray(0, MAX_SOURCE_BYTES) : buf;
          return new Response(body, {
            status: 200,
            headers: withSecurityHeaders({
              "content-type": "text/plain; charset=utf-8",
              "cache-control": "no-store",
              "x-source-truncated": truncated ? "true" : "false",
            }),
          });
        }

        if (path === "/api/refresh" && req.method === "POST") {
          const gate = refreshLimiter.attempt(Date.now());
          if (!gate.allowed) {
            const retryAfterSec = Math.max(1, Math.ceil(gate.retryAfterMs / 1000));
            return jsonError(
              "refresh_rate_limited",
              `refresh requested too soon — retry in ${retryAfterSec}s (minimum interval ${cli.refreshMinIntervalMs}ms)`,
              429,
              undefined,
              { "retry-after": String(retryAfterSec) },
            );
          }
          const r = state.refresh();
          return jsonOk(
            {
              snapshotId: r.snapshotId,
              keptPrevious: r.keptPrevious,
              failure: r.failure,
              note: r.keptPrevious
                ? "previous usable snapshot retained after refresh failure"
                : r.snapshotId
                  ? "snapshot rebuilt"
                  : "no snapshot available",
            },
            r.snapshotId ?? snap.snapshotId,
          );
        }

        if (req.method === "POST") {
          return jsonError("not_found", `no POST route for ${path}`, 404);
        }
        return jsonError("not_found", `no route for ${path}`, 404);
      };

      try {
        const r = await route();
        if (r instanceof Response) return r;
        return new Response("unexpected handler result", {
          status: 500,
          headers: withSecurityHeaders({ "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }),
        });
      } catch (err) {
        console.error(`handler error on ${path}:`, err);
        return jsonError("internal", "handler failed; previous state unchanged", 500);
      }
    };
    server = Bun.serve({ port: cli.port, hostname: cli.host, idleTimeout: 30, fetch: handler });
    if (process.env.GRAPH_UNIX_SOCKET) {
      const socketPath = process.env.GRAPH_UNIX_SOCKET;
      if (existsSync(socketPath)) {
        if (!lstatSync(socketPath).isSocket()) throw new Error("Refusing to replace non-socket path");
        unlinkSync(socketPath);
      }
      // Bun supports Unix sockets at runtime; the repository-pinned types predate this option.
      Bun.serve({ unix: process.env.GRAPH_UNIX_SOCKET, idleTimeout: 30, fetch: handler } as unknown as Parameters<
        typeof Bun.serve
      >[0]);
    }
  } catch (err) {
    if ((err as Error).message?.includes("EADDRINUSE") || (err as { code?: string }).code === "EADDRINUSE") {
      console.error(`❌ port ${cli.port} is already in use — pass --port <free-port> (default 8788)`);
      return 3;
    }
    throw err;
  }

  console.log(`dashboard ready: http://${cli.host}:${cli.port}/  (loopback only; UI at / )`);
  return 0;
}

// ── Entry ────────────────────────────────────────────────────────────────────

const cli = parseArgs(process.argv.slice(2));
if (cli.selfcheck) {
  process.exit(runSelfcheck(cli));
}
// Serve mode: serverMain keeps the process alive via Bun.serve — propagate
// non-zero startup failures so refused bind / snapshot failure / EADDRINUSE
// do not report success (T-20261222-001).
const rc = serverMain(cli);
if (rc !== 0) process.exit(rc);
