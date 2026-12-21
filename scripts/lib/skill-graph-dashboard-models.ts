#!/usr/bin/env bun
// @version 1.0.1
// v1.0.1 (2026-12-22, T-20261222-003 — spec
//          docs/designs/2026-12-22-review-findings-remediation-design.md):
//          declared_consumer relations map missing/invalid/unconfigured project
//          projections to missing-checkout instead of false evidenced (matches
//          consumes_domain and the relation's own reason text).
// v1.0.0 (2026-12-19, work/skill-graph-dashboard-implementation): presentation-neutral
//          read models for the integrated skill-graph dashboard (design
//          docs/designs/2026-12-19-skill-graph-dashboard-design.md §"Service and data
//          contract" items 1-3). Reuses the existing compatibility reader
//          (skill-graph-compat), fleet-membership SSOT (lib/fleet), snapshot
//          freshness semantics (lib/snapshot-freshness) and the fleet reporter's
//          exported history helpers (deriveGaps, scanSkillGraphTickets). Pure over
//          injected config: every path comes from DashboardConfig, every clock from
//          an option, so fixtures are deterministic (same discipline as
//          lib/snapshot-freshness.ts).
//
// Snapshot contract (design §"Service and data contract" item 3):
//   - Immutable validated snapshot with schemaVersion, builtAt (collection time),
//     per-source revision + status, and a content-derived snapshotId.
//   - Core graph failure aborts promotion (SnapshotBuildError); the caller keeps
//     the previous usable snapshot via buildSnapshotKeepingLastGood.
//   - Missing / invalid / stale / excluded inputs are explicit SourceStatus values,
//     never silently dropped. History node-level diffs require both rows to carry
//     graph-level detail; otherwise the aggregate level is returned with an
//     explicit unavailable reason.
//
// Import-safety: no side effects; I/O only through the load helpers below.

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, isAbsolute, join, resolve, sep } from "node:path";
import {
  capabilityOf,
  loadSkillGraph,
  nameOf,
  splitScopedId,
  type SkillGraphEdgeV2,
  type SkillGraphNodeV2,
  type SkillGraphV2,
} from "./skill-graph-compat.ts";
import { assessSnapshotFreshness, type SnapshotFreshness } from "./snapshot-freshness.ts";
import { listFleetProjects } from "./fleet.ts";
import { deriveGaps, scanSkillGraphTickets } from "../skill-graph-fleet-report.ts";
import type { HistoryGap, HistoryTicket } from "../skill-graph-fleet-report.ts";

// ── Config ───────────────────────────────────────────────────────────────────

export const DASHBOARD_SCHEMA_VERSION = 1;

/** Every path the dashboard may ever read is declared here — the server has no
 * arbitrary-path read surface (design: "read configured roots only"). */
export interface DashboardConfig {
  /** Workspace root all relative paths resolve against. */
  root: string;
  /** Optional additional checkout holding `Projects/<key>/docs/skill-graph.json`. */
  projectsDir: string | null;
  graphRelativePath: string;
  overridesRelativePath: string;
  schemaRelativePath: string;
  fleetMembershipRelativePath: string;
  metricsRelativeDir: string;
  backfillRelativePath: string;
  ticketsRelativeDir: string;
  ticketsArchiveRelativeDir: string;
  templatesRelativeDir: string;
  /** Skew windows (design "Release contracts": pilot defaults 24h graph / 7d telemetry). */
  graphSkewHours: number;
  telemetrySkewDays: number;
  /** Detailed history retention window; older rows are marked expired-detailed. */
  retentionDays: number;
  /** Aggregate weekly-history retention window (design: 12 months). */
  aggregateRetentionDays: number;
}

export function defaultDashboardConfig(overrides?: Partial<DashboardConfig>): DashboardConfig {
  return {
    root: overrides?.root ?? process.cwd(),
    projectsDir: overrides?.projectsDir ?? null,
    graphRelativePath: "docs/skill-graph.json",
    overridesRelativePath: "docs/skill-graph.overrides.json",
    schemaRelativePath: "docs/workspace-schema.json",
    fleetMembershipRelativePath: "docs/fleet-membership.json",
    metricsRelativeDir: join("memory", "skill-graph-metrics"),
    backfillRelativePath: join("memory", "skill-graph-metrics", "root-backfill.json"),
    ticketsRelativeDir: "tickets",
    ticketsArchiveRelativeDir: join("tickets", "archive"),
    templatesRelativeDir: "templates",
    graphSkewHours: 24,
    telemetrySkewDays: 7,
    retentionDays: 90,
    aggregateRetentionDays: 365,
    ...overrides,
  };
}

// ── Source status ────────────────────────────────────────────────────────────

export type SourceStatus = "fresh" | "stale-carried-forward" | "invalid" | "missing" | "excluded";

export interface SourceRecord {
  key: string;
  /** Workspace-relative path (projectsDir sources are reported as `projects/<key>/...`). */
  relativePath: string;
  status: SourceStatus;
  /** Content sha256 for files; date for metric snapshots; version for the schema; null when absent. */
  revision: string | null;
  revisionKind: "content-sha256" | "date" | "version" | "absent";
  /** Local file mtime, explicitly labeled non-authoritative (mtime is clone-dependent). */
  observedAt: string | null;
  observedAtBasis: "mtime" | "none";
  bytes: number | null;
  /** Content-derived digest for AGGREGATE sources whose `revision` cannot pin
   * actual content (project-projections, metrics-snapshots). Included in the
   * snapshot id (QA round 2 b). */
  contentDigest?: string | null;
  note?: string;
}

// ── Metric (fleet) history rows ──────────────────────────────────────────────

/** Per-date fleet snapshot row. Unknown fields are `null` (explicit missingness). */
export interface MetricRow {
  date: string;
  raw: Record<string, unknown> | null;
  projects: Record<string, { nodes: number; edges: number; skills: number }> | null;
  fleetPresence: Record<string, number> | null;
  convergence: {
    converged: string[];
    divergenceWithHashes: Array<{ capability: string; hashes: Record<string, string[]> }>;
    hashUnknown: string[];
  } | null;
  fanIn2: { threshold: number; capabilities: Array<{ capability: string; fanIn: number; projects: string[] }> } | null;
  newSkills: string[] | null;
  vanishedSkills: string[] | null;
  transient: Array<{ id: string; branch?: string; reason?: string }> | null;
  parseError?: string;
}

export interface TopologyRelation {
  type: "provides" | "declared_consumer" | "consumes_domain" | "observed_installation" | "delegation_route";
  from: string;
  to: string;
  /** Which scope the version constraint is evaluated at (design: co-architect fixture). */
  declaredScope: "asset" | "domain" | "n/a";
  minimumVersion: string | null;
  status: "evidenced" | "unresolved-canonical" | "missing-checkout" | "unavailable";
  evidence: {
    source: string;
    relativePath: string;
    version?: string | null;
    canonicalPath?: string | null;
    observedVersion?: string | null;
    observedHash?: string | null;
    reason?: string;
  };
}

export interface TopologyAsset {
  asset: string;
  domain: string;
  category: string | null;
  version: string | null;
  canonicalPath: string | null;
  /** Root-graph node resolved by scoped identity/path when present, else null. */
  canonicalNodeId: string | null;
  canonicalResolution: "resolved" | "unresolved" | "no-canonical-path";
  consumers: Array<{ variant: string; minimumVersion: string }>;
}

export interface TopologyHub {
  name: string;
  domain: string;
  capabilities: string[];
}

export interface ManifestRecord {
  variant: string;
  relativePath: string;
  status: SourceStatus;
  hubConsumes: Array<{ domain: string; minimumVersion: string }> | null;
  version: string | null;
  note?: string;
}

export interface ProjectProjection {
  key: string;
  /** Relative path of the project graph, or null when no projects dir is configured. */
  graphRelativePath: string | null;
  status: "loaded" | "missing" | "invalid" | "unconfigured";
  nodeCount: number | null;
  skillCount: number | null;
  agentCount: number | null;
  /** capability -> observed node summary (version/hash) from the project graph. */
  capabilities: Record<string, { nodeId: string; version: string | null; contentHash: string | null }> | null;
  error?: string;
}

export interface DashboardSnapshot {
  snapshotId: string;
  schemaVersion: number;
  builtAt: string;
  configRoot: string;
  sources: SourceRecord[];
  graph: SkillGraphV2;
  nodeCount: number;
  edgeCount: number;
  byId: Map<string, SkillGraphNodeV2>;
  outEdges: Map<string, SkillGraphEdgeV2[]>;
  inEdges: Map<string, SkillGraphEdgeV2[]>;
  capabilityIndex: Map<string, SkillGraphNodeV2[]>;
  scopeIndex: Map<string, SkillGraphNodeV2[]>;
  scopes: string[];
  hubs: TopologyHub[];
  assets: TopologyAsset[];
  relations: TopologyRelation[];
  manifests: Record<string, ManifestRecord>;
  projects: Record<string, ProjectProjection>;
  fleet: { members: string[]; source: "registry" | "unavailable"; note: string };
  metrics: {
    rows: MetricRow[];
    freshness: SnapshotFreshness;
    gaps: HistoryGap[];
    retention: { detailedDays: number; aggregateDays: number; todayIso: string };
  };
  backfill: { provenance: string | null; graphHeadSha: string | null; rows: Array<Record<string, unknown>> } | null;
  tickets: { items: HistoryTicket[]; status: "loaded" | "missing"; note: string };
  warnings: string[];
}

export class SnapshotBuildError extends Error {
  constructor(
    message: string,
    public readonly failedSource: string,
    public readonly detail: string,
  ) {
    super(message);
    this.name = "SnapshotBuildError";
  }
}

// ── Small helpers ────────────────────────────────────────────────────────────

export function sha256Hex(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

/** Normalize native path separators to POSIX forward slashes. Relative paths
 * emitted into snapshot models and served source evidence are always
 * repository-relative POSIX, independent of the host OS (Windows `path.join`
 * and `path.relative` yield backslashes). Idempotent on POSIX paths. */
export function toPosixPath(p: string): string {
  return p.replace(/\\/g, "/");
}

/** Resolve `relPath` inside `root`, refusing escapes and absolute traversal.
 * Symlink-aware: when the target EXISTS, its REAL path must still live inside
 * the root, so a symlink planted inside the root cannot reach outside (QA
 * blocker 1). A nonexistent target returns the prefix-checked path — absence
 * is the caller's state (missing ≠ excluded); any other stat error fails closed. */
export function resolveInsideRoot(root: string, relPath: string): string | null {
  if (!relPath || relPath.startsWith("/") || relPath.includes("\0")) return null;
  const absRoot = resolve(root);
  const abs = resolve(absRoot, relPath);
  if (abs !== absRoot && !abs.startsWith(absRoot + sep)) return null;
  try {
    const real = realpathSync(abs);
    const realRoot = realpathSync(absRoot);
    if (real === realRoot || real.startsWith(realRoot + sep)) return real;
    return null; // existing target resolves outside the root → refuse
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "ENOENT") return abs; // missing file: absence is the caller's state
    return null; // unreadable → fail closed
  }
}

/** Source-read allowlist: the request must land inside the workspace root OR
 * one of the explicitly configured extra roots (e.g. the projects dir). Every
 * candidate root gets the full resolveInsideRoot treatment (prefix + realpath);
 * only an EXISTING in-root hit is returned, so a path absent from the primary
 * root can still resolve under an extra root. */
export function resolveInsideAllowedRoots(root: string, relPath: string, extraRoots: string[] = []): string | null {
  for (const r of [root, ...extraRoots.filter(Boolean)]) {
    const hit = resolveInsideRoot(r, relPath);
    if (hit && existsSync(hit)) return hit;
  }
  return null;
}

/** Read a file if present, returning {exists, content} — callers classify status. */
function readIfPresent(absPath: string): {
  exists: boolean;
  content: string | null;
  mtime: string | null;
  bytes: number | null;
} {
  if (!existsSync(absPath)) return { exists: false, content: null, mtime: null, bytes: null };
  const st = statSync(absPath);
  return { exists: true, content: readFileSync(absPath, "utf-8"), mtime: st.mtime.toISOString(), bytes: st.size };
}

/** Parse strict semver "x.y.z"; null when not parseable (unknown version). */
export function parseSemver(v: string | null | undefined): [number, number, number] | null {
  if (!v) return null;
  const m = v.trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** -1/0/1 semver ordering; non-parseable inputs order as unknown (never equal to a known one). */
export function compareSemver(a: string | null, b: string | null): number | null {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  if (pa[0] !== pb[0]) return pa[0] < pb[0] ? -1 : 1;
  if (pa[1] !== pb[1]) return pa[1] < pb[1] ? -1 : 1;
  if (pa[2] !== pb[2]) return pa[2] < pb[2] ? -1 : 1;
  return 0;
}

/** `observed >= minimum` per semver; null when either version is unknown. */
export function semverSatisfies(
  minimum: string | null | undefined,
  observed: string | null | undefined,
): boolean | null {
  const c = compareSemver(observed ?? null, minimum ?? null);
  if (c === null) return null;
  return c >= 0;
}

function recordSource(
  root: string,
  key: string,
  relPath: string,
  revisionKind: SourceRecord["revisionKind"],
  revision: (content: string) => string | null,
  now: Date,
  skewHours: number,
): { record: SourceRecord; content: string | null } {
  const abs = resolveInsideRoot(root, relPath);
  if (!abs) {
    return {
      record: {
        key,
        relativePath: toPosixPath(relPath),
        status: "excluded",
        revision: null,
        revisionKind: "absent",
        observedAt: null,
        observedAtBasis: "none",
        bytes: null,
        note: "path resolves outside the configured root",
      },
      content: null,
    };
  }
  const file = readIfPresent(abs);
  if (!file.exists) {
    return {
      record: {
        key,
        relativePath: toPosixPath(relPath),
        status: "missing",
        revision: null,
        revisionKind: "absent",
        observedAt: null,
        observedAtBasis: "none",
        bytes: null,
        note: "file not present in this checkout",
      },
      content: null,
    };
  }
  const content = file.content!;
  const rev = revision(content);
  let status: SourceStatus = "fresh";
  if (file.mtime) {
    const ageMs = now.getTime() - new Date(file.mtime).getTime();
    if (ageMs > skewHours * 3_600_000) status = "stale-carried-forward";
  }
  return {
    record: {
      key,
      relativePath: toPosixPath(relPath),
      status,
      revision: rev,
      revisionKind,
      observedAt: file.mtime,
      observedAtBasis: "mtime",
      bytes: file.bytes,
    },
    content,
  };
}

// ── Snapshot build ───────────────────────────────────────────────────────────

export interface BuildSnapshotOptions {
  /** Collection time (injected for deterministic tests). */
  now?: Date;
  /** Local calendar date for the freshness gate (injected; the lib never reads the clock). */
  todayIso?: string;
}

export interface SnapshotBuildResult {
  snapshot: DashboardSnapshot | null;
  /** True when the previous snapshot was retained because the refresh failed. */
  keptPrevious: boolean;
  failure?: { source: string; detail: string };
}

/** Validate the core graph. Returns an error detail string, or null when valid. */
export function validateCoreGraph(parsed: unknown): string | null {
  if (!parsed || typeof parsed !== "object") return "root graph is not an object";
  const g = parsed as Record<string, unknown>;
  if (!Array.isArray(g.nodes)) return "root graph has no nodes array";
  if (!Array.isArray(g.edges)) return "root graph has no edges array";
  const ids = new Set<string>();
  for (const n of g.nodes as Array<Record<string, unknown>>) {
    if (!n || typeof n.id !== "string" || !n.id) return "node without an id";
    if (typeof n.type !== "string" || !n.type) return `node ${String(n.id)} without a type`;
    ids.add(n.id);
  }
  for (const e of g.edges as Array<Record<string, unknown>>) {
    if (!e || typeof e.type !== "string") return "edge without a type";
    if (typeof e.from !== "string" || !ids.has(e.from)) return `edge from unresolved node ${String(e?.from)}`;
    if (typeof e.to !== "string" || !ids.has(e.to)) return `edge to unresolved node ${String(e?.to)}`;
  }
  return null;
}

export function buildSnapshot(config: DashboardConfig, opts: BuildSnapshotOptions = {}): DashboardSnapshot {
  const now = opts.now ?? new Date();
  const todayIso = opts.todayIso ?? localCalendarDate(now);
  const warnings: string[] = [];
  const sources: SourceRecord[] = [];

  // 1. Core graph — failure aborts promotion (design item 3).
  const core = recordSource(
    config.root,
    "root-graph",
    config.graphRelativePath,
    "content-sha256",
    sha256Hex,
    now,
    config.graphSkewHours,
  );
  sources.push(core.record);
  if (!core.content) {
    throw new SnapshotBuildError(
      "core graph source missing",
      "root-graph",
      `${config.graphRelativePath} is not present in ${config.root}`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(core.content);
  } catch (err) {
    throw new SnapshotBuildError(
      "core graph failed validation",
      "root-graph",
      `JSON parse error: ${(err as Error).message}`,
    );
  }
  const invalidReason = validateCoreGraph(parsed);
  if (invalidReason) {
    throw new SnapshotBuildError("core graph failed validation", "root-graph", invalidReason);
  }
  const graph = loadSkillGraph(join(config.root, config.graphRelativePath))!;
  if (graph.nodes.length === 0) {
    throw new SnapshotBuildError("core graph failed validation", "root-graph", "root graph has zero nodes");
  }

  // 2. Optional supporting sources — explicit status, never fatal.
  const overrides = recordSource(
    config.root,
    "machine-overrides",
    config.overridesRelativePath,
    "content-sha256",
    sha256Hex,
    now,
    config.telemetrySkewDays * 24,
  );
  sources.push(overrides.record);
  const schema = recordSource(
    config.root,
    "topology-registry",
    config.schemaRelativePath,
    "content-sha256",
    sha256Hex,
    now,
    config.telemetrySkewDays * 24,
  );
  sources.push(schema.record);
  const membership = recordSource(
    config.root,
    "fleet-membership",
    config.fleetMembershipRelativePath,
    "content-sha256",
    sha256Hex,
    now,
    config.telemetrySkewDays * 24,
  );
  sources.push(membership.record);

  // 3. Metric history snapshots (memory/skill-graph-metrics/snapshot-YYYY-MM-DD.json).
  const metricsAbs = resolveInsideRoot(config.root, config.metricsRelativeDir);
  const rows: MetricRow[] = [];
  const metricFileDigests: string[] = [];
  if (metricsAbs && existsSync(metricsAbs)) {
    for (const f of readdirSync(metricsAbs)) {
      const m = /^snapshot-(\d{4}-\d{2}-\d{2})\.json$/.exec(f);
      if (!m) continue;
      const date = m[1]!;
      const rawBytes = readFileSync(join(metricsAbs, f));
      try {
        const raw = JSON.parse(rawBytes.toString("utf-8")) as Record<string, unknown>;
        rows.push(toMetricRow(date, raw));
      } catch (err) {
        rows.push({
          date,
          raw: null,
          projects: null,
          fleetPresence: null,
          convergence: null,
          fanIn2: null,
          newSkills: null,
          vanishedSkills: null,
          transient: null,
          parseError: (err as Error).message,
        });
      }
      metricFileDigests.push(`${date}:${sha256Hex(rawBytes)}`);
    }
    rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }
  const freshness = assessSnapshotFreshness({
    dir: metricsAbs ?? join(config.root, config.metricsRelativeDir),
    todayIso,
  });
  if (!metricsAbs || !existsSync(metricsAbs)) {
    warnings.push(`metrics dir missing: ${config.metricsRelativeDir}`);
  }
  const gaps = deriveGaps(rows.filter((r) => !r.parseError).map((r) => r.date));
  sources.push({
    key: "metrics-snapshots",
    relativePath: toPosixPath(config.metricsRelativeDir),
    status: rows.length === 0 ? "missing" : freshness.status === "fail" ? "stale-carried-forward" : "fresh",
    revision: rows.length ? rows[rows.length - 1]!.date : null,
    contentDigest: metricFileDigests.length ? sha256Hex(metricFileDigests.sort().join("\n")) : null,
    revisionKind: "date",
    observedAt: null,
    observedAtBasis: "none",
    bytes: null,
    note: rows.length
      ? `${rows.length} dated snapshots; latest ${rows[rows.length - 1]!.date}`
      : "no snapshot-YYYY-MM-DD.json files",
  });

  // 4. Root backfill timeline.
  const backfillSrc = recordSource(
    config.root,
    "root-backfill",
    config.backfillRelativePath,
    "content-sha256",
    sha256Hex,
    now,
    config.telemetrySkewDays * 24,
  );
  sources.push(backfillSrc.record);
  let backfill: DashboardSnapshot["backfill"] = null;
  if (backfillSrc.content) {
    try {
      const bf = JSON.parse(backfillSrc.content) as Record<string, unknown>;
      backfill = {
        provenance: typeof bf.provenance === "string" ? bf.provenance : null,
        graphHeadSha: typeof bf.graphHeadSha === "string" ? bf.graphHeadSha : null,
        rows: Array.isArray(bf.rows) ? (bf.rows as Array<Record<string, unknown>>) : [],
      };
    } catch (err) {
      warnings.push(`root backfill unparseable: ${(err as Error).message}`);
    }
  }

  // 5. Governance tickets (history model).
  const ticketsAbs = resolveInsideRoot(config.root, config.ticketsRelativeDir);
  const archiveAbs = resolveInsideRoot(config.root, config.ticketsArchiveRelativeDir);
  let ticketItems: HistoryTicket[] = [];
  let ticketsStatus: "loaded" | "missing" = "missing";
  let ticketsNote = "tickets directory not present in this checkout";
  if (ticketsAbs && existsSync(ticketsAbs)) {
    try {
      ticketItems = scanSkillGraphTickets(ticketsAbs, archiveAbs && existsSync(archiveAbs) ? archiveAbs : "");
      ticketsStatus = "loaded";
      ticketsNote = `${ticketItems.length} runner skill-graph tickets (live + archive)`;
    } catch (err) {
      ticketsNote = `ticket scan failed: ${(err as Error).message}`;
    }
  }
  sources.push({
    key: "tickets",
    relativePath: toPosixPath(config.ticketsRelativeDir),
    status: ticketsStatus === "loaded" ? "fresh" : "missing",
    revision: null,
    revisionKind: "absent",
    observedAt: null,
    observedAtBasis: "none",
    bytes: null,
    note: ticketsNote,
  });

  // 6. Topology registry projection (hubs + assets) from the workspace schema.
  let hubs: TopologyHub[] = [];
  let assets: TopologyAsset[] = [];
  let registryNote = "hub_topology absent — topology view unavailable";
  if (schema.content) {
    try {
      const parsedSchema = JSON.parse(schema.content) as { hub_topology?: { hubs?: unknown; entries?: unknown } };
      const ht = parsedSchema.hub_topology;
      if (ht && Array.isArray(ht.hubs) && Array.isArray(ht.entries)) {
        const byId = graph ? new Map(graph.nodes.map((n) => [n.id, n] as const)) : new Map<string, SkillGraphNodeV2>();
        hubs = (ht.hubs as Array<Record<string, unknown>>).map((h) => ({
          name: String(h.name),
          domain: String(h.domain),
          capabilities: Array.isArray(h.capabilities) ? (h.capabilities as unknown[]).map(String) : [],
        }));
        assets = (ht.entries as Array<Record<string, unknown>>).map((e) => {
          const canonicalPath = typeof e.canonical_path === "string" ? e.canonical_path : null;
          let canonicalNodeId: string | null = null;
          let resolution: TopologyAsset["canonicalResolution"] = "no-canonical-path";
          if (canonicalPath) {
            resolution = "unresolved";
            for (const n of byId.values()) {
              if (Array.isArray(n.mirrors) && (n.mirrors as string[]).includes(canonicalPath)) {
                canonicalNodeId = n.id;
                resolution = "resolved";
                break;
              }
            }
            if (!canonicalNodeId) {
              for (const n of byId.values()) {
                if (n.type === "skill" && capabilityOf(n) === String(e.asset)) {
                  canonicalNodeId = n.id;
                  resolution = "resolved";
                  break;
                }
              }
            }
          }
          return {
            asset: String(e.asset),
            domain: String(e.domain),
            category: typeof e.category === "string" ? e.category : null,
            version: typeof e.version === "string" ? e.version : null,
            canonicalPath,
            canonicalNodeId,
            canonicalResolution: resolution,
            consumers: Array.isArray(e.consumers)
              ? (e.consumers as Array<Record<string, unknown>>)
                  .filter((c) => typeof c.variant === "string")
                  .map((c) => ({
                    variant: String(c.variant),
                    minimumVersion: typeof c.minimum_version === "string" ? c.minimum_version : "",
                  }))
              : [],
          };
        });
        registryNote = `${hubs.length} hubs, ${assets.length} registered assets`;
      } else {
        schema.record.status = "invalid";
        registryNote = "hub_topology.hubs/entries missing or not arrays";
      }
    } catch (err) {
      schema.record.status = "invalid";
      registryNote = `schema parse error: ${(err as Error).message}`;
    }
  }

  // 7. Variant manifests (hub.consumes domain declarations).
  const scopes = [...new Set(graph.nodes.map((n) => n.scope ?? scopeFallback(n)))].sort();
  const variants = scopes.filter((s) => s.startsWith("co-"));
  const manifests: Record<string, ManifestRecord> = {};
  for (const variant of variants) {
    const rel = toPosixPath(join(config.templatesRelativeDir, variant, "variant.json"));
    const src = recordSource(
      config.root,
      `manifest:${variant}`,
      rel,
      "content-sha256",
      sha256Hex,
      now,
      config.telemetrySkewDays * 24,
    );
    sources.push(src.record);
    if (!src.content) {
      manifests[variant] = {
        variant,
        relativePath: rel,
        status: "missing",
        hubConsumes: null,
        version: null,
        note: src.record.note,
      };
      continue;
    }
    try {
      const parsedManifest = JSON.parse(src.content) as Record<string, unknown>;
      const hub = parsedManifest.hub as Record<string, unknown> | undefined;
      const consumes = Array.isArray(hub?.consumes)
        ? (hub!.consumes as Array<Record<string, unknown>>)
            .filter((c) => typeof c.domain === "string")
            .map((c) => ({
              domain: String(c.domain),
              minimumVersion: typeof c.minimum_version === "string" ? c.minimum_version : "",
            }))
        : [];
      manifests[variant] = {
        variant,
        relativePath: rel,
        status: "fresh",
        hubConsumes: consumes,
        version: typeof parsedManifest.version === "string" ? parsedManifest.version : null,
      };
    } catch (err) {
      manifests[variant] = {
        variant,
        relativePath: rel,
        status: "invalid",
        hubConsumes: null,
        version: null,
        note: (err as Error).message,
      };
    }
  }

  // 8. Project projections (observed evidence; configured extra checkout only).
  const projects: Record<string, ProjectProjection> = {};
  const projectsRoot = config.projectsDir ? resolve(config.projectsDir) : null;
  if (!projectsRoot || !existsSync(projectsRoot)) {
    for (const variant of variants) {
      projects[variant] = {
        key: variant,
        graphRelativePath: null,
        status: config.projectsDir ? "missing" : "unconfigured",
        nodeCount: null,
        skillCount: null,
        agentCount: null,
        capabilities: null,
        error: config.projectsDir
          ? `no checkout at configured projects dir for ${variant}`
          : "no projects dir configured — observed evidence unavailable",
      };
    }
    sources.push({
      key: "project-projections",
      relativePath: toPosixPath(projectsRoot ?? "(unconfigured)"),
      status: config.projectsDir ? "missing" : "excluded",
      revision: null,
      revisionKind: "absent",
      observedAt: null,
      observedAtBasis: "none",
      bytes: null,
      note: config.projectsDir
        ? "projects dir configured but absent"
        : "projects dir not configured; observed evidence unavailable",
    });
  } else {
    const projectsLabel = basename(projectsRoot);
    for (const variant of variants) {
      const rel = toPosixPath(join(projectsLabel, variant, "docs", "skill-graph.json"));
      const abs = join(projectsRoot, variant, "docs", "skill-graph.json");
      const pg = loadSkillGraph(abs);
      if (!pg) {
        projects[variant] = {
          key: variant,
          graphRelativePath: existsSync(abs) ? rel : null,
          status: existsSync(abs) ? "invalid" : "missing",
          nodeCount: null,
          skillCount: null,
          agentCount: null,
          capabilities: null,
          error: existsSync(abs) ? "project graph unparseable" : "project graph not present in checkout",
        };
        continue;
      }
      const caps: Record<string, { nodeId: string; version: string | null; contentHash: string | null }> = {};
      let skills = 0;
      let agents = 0;
      for (const n of pg.nodes) {
        if (n.type !== "skill" && n.type !== "agent") continue;
        if (n.type === "skill") skills++;
        else agents++;
        caps[capabilityOf(n)] = { nodeId: n.id, version: n.version ?? null, contentHash: n.content_hash ?? null };
      }
      projects[variant] = {
        key: variant,
        graphRelativePath: rel,
        status: "loaded",
        nodeCount: pg.nodes.length,
        skillCount: skills,
        agentCount: agents,
        capabilities: caps,
      };
    }
    const loadedCount = Object.values(projects).filter((p) => p.status === "loaded").length;
    const projectDigests: string[] = [];
    for (const [variant, proj] of Object.entries(projects)) {
      let sha: string | null = null;
      if (proj.graphRelativePath) {
        try {
          sha = sha256Hex(readFileSync(resolve(projectsRoot!, proj.graphRelativePath.replace(/^[^/]+\//, ""))));
        } catch {
          sha = null;
        }
      }
      projectDigests.push(`${variant}:${proj.status}:${sha ?? "none"}`);
    }
    sources.push({
      key: "project-projections",
      relativePath: toPosixPath(config.projectsDir!),
      status: loadedCount > 0 ? "fresh" : "missing",
      revision: null,
      contentDigest: sha256Hex(projectDigests.sort().join("\n")),
      revisionKind: "absent",
      observedAt: null,
      observedAtBasis: "none",
      bytes: null,
      note: `${loadedCount}/${variants.length} project graphs loaded from the configured projects dir`,
    });
  }

  // 9. Fleet membership via the SSOT (lib/fleet.ts is the sole code path).
  let fleet: DashboardSnapshot["fleet"];
  try {
    const members = listFleetProjects(config.root);
    fleet = {
      members,
      source: "registry",
      note: `${members.length} members via lib/fleet.ts (Projects/co-* minus registry exclusions)`,
    };
  } catch (err) {
    fleet = { members: [], source: "unavailable", note: `fleet membership unavailable: ${(err as Error).message}` };
    warnings.push(fleet.note);
  }

  // 10. Topology relations with evidence (design §Hub-and-spoke topology).
  const relations = buildRelations(hubs, assets, manifests, projects, schema.record, fleet);

  // 11. Content-derived, restart-stable snapshot id (collection time excluded).
  const canon = JSON.stringify({
    schemaVersion: DASHBOARD_SCHEMA_VERSION,
    sources: sources
      .map((s) => ({ k: s.key, s: s.status, r: s.revision, d: s.contentDigest ?? null }))
      .sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0)),
  });
  const snapshotId = `sg-${sha256Hex(canon).slice(0, 16)}`;

  // Adjacency + indexes.
  const byId = new Map(graph.nodes.map((n) => [n.id, n] as const));
  const outEdges = new Map<string, SkillGraphEdgeV2[]>();
  const inEdges = new Map<string, SkillGraphEdgeV2[]>();
  for (const e of graph.edges) {
    if (!outEdges.has(e.from)) outEdges.set(e.from, []);
    outEdges.get(e.from)!.push(e);
    if (!inEdges.has(e.to)) inEdges.set(e.to, []);
    inEdges.get(e.to)!.push(e);
  }
  const capabilityIndex = new Map<string, SkillGraphNodeV2[]>();
  const scopeIndex = new Map<string, SkillGraphNodeV2[]>();
  for (const n of graph.nodes) {
    if (n.type === "skill" || n.type === "agent") {
      const cap = capabilityOf(n);
      if (!capabilityIndex.has(cap)) capabilityIndex.set(cap, []);
      capabilityIndex.get(cap)!.push(n);
    }
    const sc = n.scope ?? scopeFallback(n);
    if (!scopeIndex.has(sc)) scopeIndex.set(sc, []);
    scopeIndex.get(sc)!.push(n);
  }

  return {
    snapshotId,
    schemaVersion: DASHBOARD_SCHEMA_VERSION,
    builtAt: now.toISOString(),
    configRoot: config.root,
    sources,
    graph,
    nodeCount: graph.nodes.length,
    edgeCount: graph.edges.length,
    byId,
    outEdges,
    inEdges,
    capabilityIndex,
    scopeIndex,
    scopes,
    hubs,
    assets,
    relations,
    manifests,
    projects,
    fleet,
    metrics: {
      rows,
      freshness,
      gaps,
      retention: { detailedDays: config.retentionDays, aggregateDays: config.aggregateRetentionDays, todayIso },
    },
    backfill,
    tickets: { items: ticketItems, status: ticketsStatus, note: ticketsNote },
    warnings,
  };
}

/** Build then keep the previous snapshot on failure (design: "Keep the previous
 * usable snapshot on failure and surface its age and the failed source"). */
export function buildSnapshotKeepingLastGood(
  previous: DashboardSnapshot | null,
  config: DashboardConfig,
  opts: BuildSnapshotOptions = {},
): SnapshotBuildResult {
  try {
    return { snapshot: buildSnapshot(config, opts), keptPrevious: false };
  } catch (err) {
    if (err instanceof SnapshotBuildError) {
      return {
        snapshot: previous,
        keptPrevious: previous !== null,
        failure: { source: err.failedSource, detail: err.detail },
      };
    }
    return {
      snapshot: previous,
      keptPrevious: previous !== null,
      failure: { source: "(unknown)", detail: (err as Error).message },
    };
  }
}

/** Single authoritative scope resolver: explicit `scope` field, else the
 * variant layer tag, else parsed from the scoped id, else root/common. */
export function scopeOf(n: SkillGraphNodeV2): string {
  return scopeFallback(n);
}

function scopeFallback(n: SkillGraphNodeV2): string {
  // Non skill/agent/phase node types (procedure.*, gate.*, stage.*, …) carry
  // no `scope` field and their ids are dotted, not `type:scope/name`. The
  // layer tag is authoritative for them (design node schema).
  if (typeof n.layer === "string" && n.layer.startsWith("variant:")) {
    return n.layer.slice("variant:".length);
  }
  const id = n.id;
  const m = /^(skill|agent|phase):([^/]+)\//.exec(id);
  if (m) return m[2]!;
  const dotted = /^(procedure|gate|stage)\.(co-[a-z0-9-]+)\./.exec(id);
  if (dotted) return dotted[2]!;
  if (typeof n.layer === "string" && n.layer === "common") return "common";
  return "root";
}

function toMetricRow(date: string, raw: Record<string, unknown>): MetricRow {
  const projectsRaw = raw.projects as Record<string, Record<string, unknown>> | undefined;
  const projects: MetricRow["projects"] = projectsRaw
    ? Object.fromEntries(
        Object.entries(projectsRaw)
          .filter(([, v]) => v && typeof v.nodes === "number")
          .map(([k, v]) => [
            k,
            {
              nodes: v.nodes as number,
              edges: typeof v.edges === "number" ? v.edges : 0,
              skills: typeof v.skills === "number" ? v.skills : 0,
            },
          ]),
      )
    : null;
  const convRaw = raw.convergence as Record<string, unknown> | undefined;
  const convergence: MetricRow["convergence"] = convRaw
    ? {
        converged: Array.isArray(convRaw.converged) ? (convRaw.converged as unknown[]).map(String) : [],
        divergenceWithHashes: Array.isArray(convRaw.convergenceWithDivergence)
          ? (convRaw.convergenceWithDivergence as Array<Record<string, unknown>>).map((c) => ({
              capability: String(c.capability),
              hashes: (c.hashes && typeof c.hashes === "object" ? c.hashes : {}) as Record<string, string[]>,
            }))
          : [],
        hashUnknown: Array.isArray(convRaw.hashUnknown) ? (convRaw.hashUnknown as unknown[]).map(String) : [],
      }
    : null;
  const fanRaw = raw.fanIn2 as Record<string, unknown> | undefined;
  const fanIn2: MetricRow["fanIn2"] = fanRaw
    ? {
        threshold: typeof fanRaw.threshold === "number" ? fanRaw.threshold : 2,
        capabilities: Array.isArray(fanRaw.capabilities)
          ? (fanRaw.capabilities as Array<Record<string, unknown>>).map((c) => ({
              capability: String(c.capability),
              fanIn: typeof c.fanIn === "number" ? c.fanIn : 0,
              projects: Array.isArray(c.projects) ? (c.projects as unknown[]).map(String) : [],
            }))
          : [],
      }
    : null;
  return {
    date,
    raw,
    projects,
    fleetPresence: (raw.fleetPresence as Record<string, number>) ?? null,
    convergence,
    fanIn2,
    newSkills: Array.isArray(raw.newSkills) ? (raw.newSkills as unknown[]).map(String) : null,
    vanishedSkills: Array.isArray(raw.vanishedSkills) ? (raw.vanishedSkills as unknown[]).map(String) : null,
    transient: Array.isArray(raw.transient)
      ? (raw.transient as Array<Record<string, unknown>>).map((t) => ({
          id: String(t.id),
          branch: typeof t.branch === "string" ? t.branch : undefined,
          reason: typeof t.reason === "string" ? t.reason : undefined,
        }))
      : null,
  };
}

function buildRelations(
  hubs: TopologyHub[],
  assets: TopologyAsset[],
  manifests: Record<string, ManifestRecord>,
  projects: Record<string, ProjectProjection>,
  schemaSource: SourceRecord,
  fleet: DashboardSnapshot["fleet"],
): TopologyRelation[] {
  const rel: TopologyRelation[] = [];
  const schemaEvidence = () => ({
    source: "topology-registry",
    relativePath: "docs/workspace-schema.json",
    reason: schemaSource.status,
  });

  // provides: hub -> registered asset (registry domain/category/version/canonical path).
  for (const asset of assets) {
    const hub = hubs.find((h) => h.domain === asset.domain);
    rel.push({
      type: "provides",
      from: hub ? `hub:${hub.name}` : `domain:${asset.domain}`,
      to: `asset:${asset.domain}/${asset.asset}`,
      declaredScope: "n/a",
      minimumVersion: asset.version,
      status: asset.canonicalNodeId ? "evidenced" : asset.canonicalPath ? "unresolved-canonical" : "evidenced",
      evidence: { ...schemaEvidence(), version: asset.version, canonicalPath: asset.canonicalPath },
    });
    // declared_consumer (asset-scoped): registry consumers[] with asset-level minimum version.
    for (const c of asset.consumers) {
      const observed = projects[c.variant]?.capabilities?.[asset.asset] ?? null;
      const projectStatus = projects[c.variant]?.status ?? "missing";
      rel.push({
        type: "declared_consumer",
        from: `project:${c.variant}`,
        to: `asset:${asset.domain}/${asset.asset}`,
        declaredScope: "asset",
        minimumVersion: c.minimumVersion || null,
        status: projectStatus === "loaded" ? "evidenced" : "missing-checkout",
        evidence: {
          ...schemaEvidence(),
          version: asset.version,
          observedVersion: observed?.version ?? null,
          observedHash: observed?.contentHash ?? null,
          reason: (() => {
            if (observed === null) {
              return projectStatus === "loaded"
                ? "capability not present in the observed project graph"
                : `project projection ${projectStatus}`;
            }
            // The declared_consumer constraint is the CONSUMER's minimum_version
            // evaluated at asset scope — not the hub asset's current release
            // version (a consumer may legitimately declare an older minimum).
            const minimum = c.minimumVersion || asset.version;
            if (!observed.version || !minimum) return "version comparison unknown (missing version)";
            return semverSatisfies(minimum, observed.version)
              ? `observed ${observed.version} satisfies declared minimum ${minimum}`
              : `observed ${observed.version} is below declared minimum ${minimum}`;
          })(),
        },
      });
      // observed_installation: project -> concrete scoped node, citing the inspected graph.
      if (observed) {
        rel.push({
          type: "observed_installation",
          from: `project:${c.variant}`,
          to: observed.nodeId,
          declaredScope: "n/a",
          minimumVersion: null,
          status: "evidenced",
          evidence: {
            source: "project-projection",
            relativePath: projects[c.variant]?.graphRelativePath ?? "(unknown)",
            observedVersion: observed.version,
            observedHash: observed.contentHash,
          },
        });
      }
    }
  }

  // consumes_domain (domain-scoped): variant.json hub.consumes declarations.
  for (const [variant, manifest] of Object.entries(manifests)) {
    if (!manifest.hubConsumes) continue;
    for (const c of manifest.hubConsumes) {
      const hub = hubs.find((h) => h.domain === c.domain);
      rel.push({
        type: "consumes_domain",
        from: `project:${variant}`,
        to: hub ? `hub:${hub.name}` : `domain:${c.domain}`,
        declaredScope: "domain",
        minimumVersion: c.minimumVersion || null,
        status: manifest.status === "fresh" ? "evidenced" : "missing-checkout",
        evidence: {
          source: `manifest:${variant}`,
          relativePath: manifest.relativePath,
          reason:
            manifest.status !== "fresh"
              ? `manifest ${manifest.status}`
              : "domain-scoped declaration from variant.json hub.consumes",
        },
      });
    }
  }

  // delegation_route: operator-defined routing only. No routing source is
  // configured in this workspace, so every row is an explicit unavailable state.
  for (const hub of hubs) {
    rel.push({
      type: "delegation_route",
      from: "project:(fleet)",
      to: `hub:${hub.name}`,
      declaredScope: "n/a",
      minimumVersion: null,
      status: "unavailable",
      evidence: {
        source: "(none)",
        relativePath: "(none)",
        reason: "no operator-defined routing source configured; eligible routes are not asserted",
      },
    });
  }
  void fleet;
  return rel;
}

// ── Queries ──────────────────────────────────────────────────────────────────

export interface SearchParams {
  q?: string;
  type?: string;
  scope?: string;
  capability?: string;
  page?: number;
  perPage?: number;
}

export interface PagedResult<T> {
  total: number;
  page: number;
  perPage: number;
  items: T[];
  truncated: boolean;
}

export const SEARCH_PER_PAGE_DEFAULT = 50;
export const SEARCH_PER_PAGE_MAX = 200;

export function searchNodes(snapshot: DashboardSnapshot, params: SearchParams): PagedResult<SkillGraphNodeV2> {
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const perPage = Math.min(SEARCH_PER_PAGE_MAX, Math.max(1, Math.floor(params.perPage ?? SEARCH_PER_PAGE_DEFAULT)));
  const q = (params.q ?? "").toLowerCase();
  const type = params.type ?? null;
  const scope = params.scope ?? null;
  const capability = params.capability ?? null;

  let pool: SkillGraphNodeV2[];
  if (capability) {
    pool = snapshot.capabilityIndex.get(capability) ?? [];
  } else if (scope) {
    pool = snapshot.scopeIndex.get(scope) ?? [];
  } else {
    pool = snapshot.graph.nodes;
  }
  const filtered = pool.filter((n) => {
    if (type && n.type !== type) return false;
    if (scope && capability && (n.scope ?? scopeFallback(n)) !== scope) return false;
    if (!q) return true;
    const name = nameOf(n).toLowerCase();
    const id = n.id.toLowerCase();
    const cap = (n.type === "skill" || n.type === "agent" ? capabilityOf(n) : "").toLowerCase();
    return name.includes(q) || id.includes(q) || cap.includes(q);
  });
  const start = (page - 1) * perPage;
  return {
    total: filtered.length,
    page,
    perPage,
    items: filtered.slice(start, start + perPage),
    truncated: false,
  };
}

export type Direction = "in" | "out" | "both";
export const NEIGHBORHOOD_MAX_DEPTH = 2;
export const NEIGHBORHOOD_MAX_EDGES = 500;

export interface NeighborhoodParams {
  id: string;
  depth?: number;
  direction?: Direction;
  types?: string[];
  maxEdges?: number;
}

export interface NeighborhoodResult {
  root: string;
  nodes: Array<{
    id: string;
    type: string;
    name: string | null;
    scope: string | null;
    layer: string;
    version: string | null;
    contentHash: string | null;
    depth: number;
  }>;
  edges: Array<{ type: string; from: string; to: string; source: string | null }>;
  edgeCount: number;
  truncated: boolean;
  omittedEdges: number;
}

/** Typed, directed, bounded neighborhood (design query table). Depth is capped
 * at 2 and output at 500 edges; overruns set `truncated` with the omitted count. */
export function neighborhood(snapshot: DashboardSnapshot, params: NeighborhoodParams): NeighborhoodResult | null {
  const root = snapshot.byId.get(params.id);
  if (!root) return null;
  const depth = Math.min(NEIGHBORHOOD_MAX_DEPTH, Math.max(1, Math.floor(params.depth ?? 1)));
  const maxEdges = Math.min(NEIGHBORHOOD_MAX_EDGES, Math.max(1, Math.floor(params.maxEdges ?? 120)));
  const direction: Direction = params.direction ?? "both";
  const typeSet = params.types && params.types.length ? new Set(params.types) : null;

  const nodes = new Map<
    string,
    {
      id: string;
      type: string;
      name: string | null;
      scope: string | null;
      layer: string;
      version: string | null;
      contentHash: string | null;
      depth: number;
    }
  >();
  const edges: NeighborhoodResult["edges"] = [];
  const seenEdges = new Set<string>();
  let omittedEdges = 0;
  let truncated = false;

  nodes.set(root.id, summarizeNode(root, 0));
  let frontier = [root.id];
  for (let d = 1; d <= depth; d++) {
    const next: string[] = [];
    for (const id of frontier) {
      const dirs: Array<[SkillGraphEdgeV2[], "out" | "in"]> = [];
      if (direction === "out" || direction === "both") dirs.push([snapshot.outEdges.get(id) ?? [], "out"]);
      if (direction === "in" || direction === "both") dirs.push([snapshot.inEdges.get(id) ?? [], "in"]);
      for (const [list, dir] of dirs) {
        for (const e of list) {
          if (typeSet && !typeSet.has(e.type)) continue;
          const key = `${e.type}\u0000${e.from}\u0000${e.to}`;
          if (seenEdges.has(key)) continue;
          if (edges.length >= maxEdges) {
            omittedEdges++;
            truncated = true;
            continue;
          }
          seenEdges.add(key);
          edges.push({ type: e.type, from: e.from, to: e.to, source: typeof e.source === "string" ? e.source : null });
          const other = dir === "out" ? e.to : e.from;
          if (!nodes.has(other)) {
            const n = snapshot.byId.get(other);
            if (n) {
              nodes.set(other, summarizeNode(n, d));
              next.push(other);
            }
          }
        }
      }
    }
    frontier = next;
  }
  return {
    root: root.id,
    nodes: [...nodes.values()],
    edges,
    edgeCount: edges.length,
    truncated,
    omittedEdges,
  };
}

export function summarizeNode(n: SkillGraphNodeV2, depth: number): NeighborhoodResult["nodes"][number] {
  return {
    id: n.id,
    type: n.type,
    name: typeof n.name === "string" ? n.name : null,
    scope: n.scope ?? splitScopedId(n.id)?.scope ?? null,
    layer: n.layer,
    version: n.version ?? null,
    contentHash: n.content_hash ?? null,
    depth,
  };
}

export interface NodeEvidence {
  source: string;
  relativePath: string | null;
  detail: string;
}

export interface NodeDetail {
  id: string;
  type: string;
  name: string | null;
  scope: string | null;
  layer: string;
  version: string | null;
  contentHash: string | null;
  mirrors: string[];
  inDegree: number;
  outDegree: number;
  edgeTypesIn: Record<string, number>;
  edgeTypesOut: Record<string, number>;
  capability: string | null;
  relations: Array<{ direction: "in" | "out"; type: string; other: string; source: string | null }>;
  evidence: NodeEvidence[];
  /** Declared vs observed status against the topology registry when applicable. */
  declared: Array<{ asset: string; domain: string; minimumVersion: string | null; status: string }> | null;
  observedStatus: "present" | "unknown";
  unavailable: string[];
}

export function nodeDetail(snapshot: DashboardSnapshot, id: string): NodeDetail | null {
  const n = snapshot.byId.get(id);
  if (!n) return null;
  const ins = snapshot.inEdges.get(id) ?? [];
  const outs = snapshot.outEdges.get(id) ?? [];
  const countBy = (list: SkillGraphEdgeV2[]) =>
    list.reduce<Record<string, number>>((acc, e) => {
      acc[e.type] = (acc[e.type] ?? 0) + 1;
      return acc;
    }, {});
  const evidence: NodeEvidence[] = [
    {
      source: "root-graph",
      relativePath: "docs/skill-graph.json",
      detail: `snapshot ${snapshot.snapshotId}; layer ${n.layer}`,
    },
  ];
  if (Array.isArray(n.mirrors) && n.mirrors.length > 0) {
    evidence.push({
      source: "mirror-paths",
      relativePath: (n.mirrors as string[])[0] ?? null,
      detail: `${(n.mirrors as string[]).length} mirror path(s) recorded by the generator`,
    });
  }
  const unavailable: string[] = [];
  const isCap = n.type === "skill" || n.type === "agent";
  const cap = isCap ? capabilityOf(n) : null;
  let declared: NodeDetail["declared"] = null;
  if (isCap && cap) {
    const assetRows = snapshot.assets.filter((a) => a.asset === cap);
    if (assetRows.length > 0) {
      const nodeScope = n.scope ?? scopeFallback(n);
      declared = assetRows.map((a) => {
        const consumers = a.consumers.map((c) => `${c.variant} ≥${c.minimumVersion}`).join(", ");
        let status: string;
        if (a.consumers.some((c) => c.variant === nodeScope)) status = "declared-consumer";
        else if (a.domain === nodeScope) status = "canonical-provider";
        else status = consumers ? `declared for other scopes: ${consumers}` : "registered, no declared consumers";
        return {
          asset: a.asset,
          domain: a.domain,
          minimumVersion: a.consumers.find((c) => c.variant === nodeScope)?.minimumVersion ?? null,
          status,
        };
      });
    }
    if (!n.content_hash)
      unavailable.push("content hash unknown for this node — cross-project comparison is an unknown state");
    if (n.version == null) unavailable.push("version unknown for this node");
  }
  const observedScope = n.scope ?? scopeFallback(n);
  const project = isCap ? snapshot.projects[observedScope] : undefined;
  const observedStatus: NodeDetail["observedStatus"] =
    project && project.status === "loaded" && project.capabilities?.[cap!] ? "present" : "unknown";
  if ((isCap && !project) || (isCap && project && project.status !== "loaded")) {
    unavailable.push(`observed project projection for ${observedScope}: ${project ? project.status : "unknown"}`);
  }
  const relations = [
    ...ins.map((e) => ({
      direction: "in" as const,
      type: e.type,
      other: e.from,
      source: typeof e.source === "string" ? e.source : null,
    })),
    ...outs.map((e) => ({
      direction: "out" as const,
      type: e.type,
      other: e.to,
      source: typeof e.source === "string" ? e.source : null,
    })),
  ];
  return {
    id: n.id,
    type: n.type,
    name: typeof n.name === "string" ? n.name : null,
    scope: scopeOf(n),
    layer: n.layer,
    version: n.version ?? null,
    contentHash: n.content_hash ?? null,
    mirrors: Array.isArray(n.mirrors) ? (n.mirrors as string[]).slice() : [],
    inDegree: ins.length,
    outDegree: outs.length,
    edgeTypesIn: countBy(ins),
    edgeTypesOut: countBy(outs),
    capability: cap,
    relations,
    evidence,
    declared,
    observedStatus,
    unavailable,
  };
}

// ── Compare ──────────────────────────────────────────────────────────────────

export interface CompareCell {
  project: string;
  status: "present" | "absent" | "no-projection";
  nodeId: string | null;
  version: string | null;
  contentHash: string | null;
  /** Declared asset-scoped minimum version from the registry, when the capability is a registered asset. */
  declaredMinimumVersion: string | null;
  declaredScope: "asset" | "domain" | null;
  comparison: "satisfies" | "below-minimum" | "unknown-version" | "unknown-hash" | "not-declared";
  comparisonDetail: string;
}

export interface CompareRow {
  capability: string;
  type: "skill" | "agent";
  canonical: { nodeId: string | null; version: string | null; contentHash: string | null };
  cells: CompareCell[];
}

export const COMPARE_ROWS_DEFAULT = 50;
export const COMPARE_ROWS_MAX = 200;

export function compareMatrix(
  snapshot: DashboardSnapshot,
  params: {
    projects?: string[];
    capability?: string;
    type?: "skill" | "agent";
    q?: string;
    page?: number;
    perPage?: number;
  } = {},
): {
  rows: PagedResult<CompareRow>;
  projects: string[];
  projectProjections: Record<string, ProjectProjection["status"]>;
} {
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const perPage = Math.min(COMPARE_ROWS_MAX, Math.max(1, Math.floor(params.perPage ?? COMPARE_ROWS_DEFAULT)));
  const requested = params.projects?.filter((p) => p && snapshot.scopeIndex.has(p)) ?? [];
  const projects = requested.length ? requested : snapshot.scopes.filter((s) => s.startsWith("co-"));
  const type = params.type ?? null;
  const q = (params.q ?? "").toLowerCase();
  const capFilter = params.capability ?? null;

  const caps = [...snapshot.capabilityIndex.keys()]
    .filter((c) => {
      if (capFilter && c !== capFilter) return false;
      if (q && !c.toLowerCase().includes(q)) return false;
      return true;
    })
    .sort();
  const rows: CompareRow[] = [];
  for (const cap of caps) {
    const entries = snapshot.capabilityIndex.get(cap)!;
    const first = entries[0]!;
    const nodeType = first.type as "skill" | "agent";
    if (type && nodeType !== type) continue;
    const canonicalEntry =
      entries.find((n) => (n.scope ?? "") === "root") ?? entries.find((n) => (n.scope ?? "") === "common") ?? null;
    const cells: CompareCell[] = projects.map((p) => {
      const proj = snapshot.projects[p];
      const observed = proj?.capabilities?.[cap] ?? null;
      const assetRows = snapshot.assets.filter((a) => a.asset === cap);
      const consumerDecl = assetRows.flatMap((a) =>
        a.consumers.filter((c) => c.variant === p).map((c) => ({ min: c.minimumVersion, domain: a.domain })),
      );
      const domainDecl =
        snapshot.manifests[p]?.hubConsumes?.find((h) => assetRows.some((a) => a.domain === h.domain)) ?? null;
      const declaredMinimum = consumerDecl[0]?.min ?? null;
      const declaredScope: CompareCell["declaredScope"] = consumerDecl.length ? "asset" : domainDecl ? "domain" : null;
      if (observed) {
        let comparison: CompareCell["comparison"] = "not-declared";
        let detail = "present in the project projection";
        if (declaredMinimum) {
          if (!observed.version || !declaredMinimum) {
            comparison = "unknown-version";
            detail = "declared minimum or observed version missing — comparison unknown";
          } else if (semverSatisfies(declaredMinimum, observed.version)) {
            comparison = "satisfies";
            detail = `observed ${observed.version} satisfies declared minimum ${declaredMinimum}`;
          } else {
            comparison = "below-minimum";
            detail = `observed ${observed.version} is below declared minimum ${declaredMinimum}`;
          }
        } else if (assetRows.length && !consumerDecl.length) {
          comparison = "not-declared";
          detail = "asset registered for another scope";
        }
        if (comparison !== "unknown-version" && !observed.contentHash) {
          comparison = "unknown-hash";
          detail = "observed node has no content hash — hash comparison unknown";
        }
        return {
          project: p,
          status: "present",
          nodeId: observed.nodeId,
          version: observed.version,
          contentHash: observed.contentHash,
          declaredMinimumVersion: declaredMinimum,
          declaredScope,
          comparison,
          comparisonDetail: detail,
        };
      }
      const status: CompareCell["status"] = !proj || proj.status !== "loaded" ? "no-projection" : "absent";
      return {
        project: p,
        status,
        nodeId: null,
        version: null,
        contentHash: null,
        declaredMinimumVersion: declaredMinimum,
        declaredScope,
        comparison: "not-declared",
        comparisonDetail:
          !proj || proj.status !== "loaded"
            ? `project projection ${proj?.status ?? "unknown"}`
            : "capability absent from the project graph",
      };
    });
    rows.push({
      capability: cap,
      type: nodeType,
      canonical: {
        nodeId: canonicalEntry?.id ?? null,
        version: canonicalEntry?.version ?? null,
        contentHash: canonicalEntry?.content_hash ?? null,
      },
      cells,
    });
  }
  const start = (page - 1) * perPage;
  return {
    rows: { total: rows.length, page, perPage, items: rows.slice(start, start + perPage), truncated: false },
    projects,
    projectProjections: Object.fromEntries(projects.map((p) => [p, snapshot.projects[p]?.status ?? "unknown"])),
  };
}

// ── History ──────────────────────────────────────────────────────────────────

function daysBetweenIso(todayIso: string, dateIso: string): number {
  const a = Date.UTC(Number(todayIso.slice(0, 4)), Number(todayIso.slice(5, 7)) - 1, Number(todayIso.slice(8, 10)));
  const b = Date.UTC(Number(dateIso.slice(0, 4)), Number(dateIso.slice(5, 7)) - 1, Number(dateIso.slice(8, 10)));
  return Math.round((a - b) / 86_400_000);
}

export type RetentionState = "retained" | "expired-detailed" | "expired-aggregate";

/** Retention verdict for a dated row (design §Release contracts: 90 days
 * detailed snapshots / 12 months weekly aggregate history). */
export function retentionOfDate(snapshot: DashboardSnapshot, dateIso: string): RetentionState {
  const r = snapshot.metrics.retention;
  const age = daysBetweenIso(r.todayIso, dateIso);
  if (age > r.aggregateDays) return "expired-aggregate";
  if (age > r.detailedDays) return "expired-detailed";
  return "retained";
}

export function historySummary(snapshot: DashboardSnapshot): {
  freshness: SnapshotFreshness;
  series: Array<{
    date: string;
    retention: RetentionState;
    projects: Record<string, { nodes: number; edges: number; skills: number }> | null;
    convergedCount: number | null;
    divergentCount: number | null;
    newSkills: string[] | null;
    vanishedSkills: string[] | null;
    parseError?: string;
  }>;
  gaps: HistoryGap[];
  tickets: HistoryTicket[];
  ticketStatus: "loaded" | "missing";
  unavailable: string[];
} {
  const unavailable: string[] = [];
  if (snapshot.metrics.rows.length === 0) unavailable.push("no dated fleet snapshots — trend unavailable");
  const series = snapshot.metrics.rows.map((r) => ({
    date: r.date,
    retention: retentionOfDate(snapshot, r.date),
    projects: r.projects,
    convergedCount: r.convergence ? r.convergence.converged.length : null,
    divergentCount: r.convergence ? r.convergence.divergenceWithHashes.length : null,
    newSkills: r.newSkills,
    vanishedSkills: r.vanishedSkills,
    parseError: r.parseError,
  }));
  if (snapshot.tickets.status !== "loaded") unavailable.push(snapshot.tickets.note);
  return {
    freshness: snapshot.metrics.freshness,
    series,
    gaps: snapshot.metrics.gaps,
    tickets: snapshot.tickets.items,
    ticketStatus: snapshot.tickets.status,
    unavailable,
  };
}

export type ChangesLevel = "aggregate" | "nodes";

export interface ChangesResult {
  level: ChangesLevel;
  from: string;
  to: string;
  detailAvailable: boolean;
  unavailableReason: string | null;
  aggregate?: {
    projectsDelta: Record<string, { nodes: number | null; edges: number | null; skills: number | null }>;
    newSkills: string[] | null;
    vanishedSkills: string[] | null;
    convergenceDelta: { convergedBefore: number | null; convergedAfter: number | null } | null;
    fanIn2Before: number | null;
    fanIn2After: number | null;
  };
  nodes?: {
    scope: "root-agents";
    addedAgents: string[];
    removedAgents: string[];
    addedEdges: string[];
    removedEdges: string[];
    hashCoverage: "with-hashes" | "hashes-null" | "mixed";
    provenance: string | null;
  };
  staleness: { from: string; to: string; source: "metrics-snapshots" | "root-backfill" };
}

/** Diff two dated rows. Aggregate level derives from metric snapshots; node
 * level derives from the root-backfill timeline (rows whose `date` is the
 * latest at or before the requested date — commit-granularity, not fleet-snapshot
 * dates). Missing inputs → explicit unavailable reason (never fabricated). */
export function changesBetweenDates(
  snapshot: DashboardSnapshot,
  from: string,
  to: string,
  level: ChangesLevel = "aggregate",
): ChangesResult | null {
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateRe.test(from) || !dateRe.test(to)) return null;
  const rowOf = (date: string) => snapshot.metrics.rows.find((r) => r.date === date) ?? null;
  const a = rowOf(from);
  const b = rowOf(to);
  const result: ChangesResult = {
    level,
    from,
    to,
    detailAvailable: false,
    unavailableReason: null,
    staleness: { from, to, source: level === "nodes" ? "root-backfill" : "metrics-snapshots" },
  };
  const detailedDays = snapshot.metrics.retention.detailedDays;
  const aggregateDays = snapshot.metrics.retention.aggregateDays;
  const aggregateExpired =
    retentionOfDate(snapshot, from) === "expired-aggregate" || retentionOfDate(snapshot, to) === "expired-aggregate";
  const detailedExpired =
    retentionOfDate(snapshot, from) !== "retained" || retentionOfDate(snapshot, to) !== "retained";
  if (level === "nodes") {
    const bfRows = snapshot.backfill?.rows ?? [];
    const pick = (date: string) => {
      let best: Record<string, unknown> | null = null;
      for (const r of bfRows) {
        const d = typeof r.date === "string" ? r.date : null;
        if (d && d <= date && (!best || (best.date as string) < d)) best = r;
      }
      return best;
    };
    const ra = pick(from);
    const rb = pick(to);
    if (!ra || !rb) {
      const missing = [!ra ? from : null, !rb ? to : null].filter(Boolean).join(", ");
      result.unavailableReason = `root-backfill has no row at or before ${missing} — node-level history unavailable`;
      return result;
    }
    if (detailedExpired) {
      // Retention (design §Release contracts): node-level detail beyond the
      // detailed window is unavailable; aggregate deltas stay available while
      // within the aggregate window.
      const aggOk = a && b && !a.parseError && !b.parseError && !aggregateExpired;
      if (aggOk) {
        result.aggregate = aggregateDelta(a!, b!);
        result.detailAvailable = true;
        result.unavailableReason = `node-level detail expired-retention — detailed history is retained ${detailedDays} days (${from}..${to}); aggregate deltas are shown`;
      } else {
        result.detailAvailable = false;
        result.unavailableReason = `expired-retention — detailed history is retained ${detailedDays} days${aggregateExpired ? ` and aggregate history ${aggregateDays} days` : ""} (requested ${from}..${to})`;
      }
      return result;
    }
    const agentsOf = (r: Record<string, unknown>): Map<string, string | null> => {
      const agents = (r.agents as Record<string, unknown> | undefined)?.n as Array<[string, string | null]> | undefined;
      return new Map((agents ?? []).map(([id, hash]) => [id, hash ?? null]));
    };
    const edgesOf = (r: Record<string, unknown>): Set<string> => {
      const edges = (r.agents as Record<string, unknown> | undefined)?.e as Array<[string, string, string]> | undefined;
      return new Set((edges ?? []).map(([t, f, to2]) => `${t}:${f}->${to2}`));
    };
    const A = agentsOf(ra);
    const B = agentsOf(rb);
    const addedAgents = [...B.keys()].filter((k) => !A.has(k)).sort();
    const removedAgents = [...A.keys()].filter((k) => !B.has(k)).sort();
    const EA = edgesOf(ra);
    const EB = edgesOf(rb);
    const addedEdges = [...EB].filter((k) => !EA.has(k)).sort();
    const removedEdges = [...EA].filter((k) => !EB.has(k)).sort();
    const hashStates = [...B.values(), ...A.values()];
    const withHash = hashStates.some((h) => h !== null);
    const withoutHash = hashStates.some((h) => h === null);
    result.nodes = {
      scope: "root-agents",
      addedAgents,
      removedAgents,
      addedEdges,
      removedEdges,
      hashCoverage: withHash && withoutHash ? "mixed" : withHash ? "with-hashes" : "hashes-null",
      provenance: snapshot.backfill?.provenance ?? null,
    };
    // Aggregate context is attached when both dates also have fleet snapshots.
    if (a && b && !a.parseError && !b.parseError) {
      result.aggregate = aggregateDelta(a, b);
      result.detailAvailable = true;
    } else {
      result.detailAvailable = true;
      result.unavailableReason =
        "aggregate fleet deltas unavailable for these dates (no dated fleet snapshot) — node-level detail is from the root-backfill timeline";
    }
    return result;
  }
  if (!a || !b) {
    const missing = [!a ? from : null, !b ? to : null].filter(Boolean).join(", ");
    result.unavailableReason = `no dated fleet snapshot for ${missing}`;
    return result;
  }
  if (aggregateExpired) {
    result.unavailableReason = `expired-retention — aggregate history is retained ${aggregateDays} days (requested ${from}..${to})`;
    return result;
  }
  if (a.parseError || b.parseError) {
    result.unavailableReason = `snapshot parse error for ${a.parseError ? from : to}`;
    return result;
  }
  result.aggregate = aggregateDelta(a, b);
  result.detailAvailable = true;
  return result;
}

function aggregateDelta(a: MetricRow, b: MetricRow): NonNullable<ChangesResult["aggregate"]> {
  const keys = [...new Set([...Object.keys(a.projects ?? {}), ...Object.keys(b.projects ?? {})])].sort();
  return {
    projectsDelta: Object.fromEntries(
      keys.map((k) => [
        k,
        {
          nodes: a.projects?.[k] && b.projects?.[k] ? b.projects![k]!.nodes - a.projects![k]!.nodes : null,
          edges: a.projects?.[k] && b.projects?.[k] ? b.projects![k]!.edges - a.projects![k]!.edges : null,
          skills: a.projects?.[k] && b.projects?.[k] ? b.projects![k]!.skills - a.projects![k]!.skills : null,
        },
      ]),
    ),
    newSkills: b.newSkills,
    vanishedSkills: b.vanishedSkills,
    convergenceDelta: {
      convergedBefore: a.convergence ? a.convergence.converged.length : null,
      convergedAfter: b.convergence ? b.convergence.converged.length : null,
    },
    fanIn2Before: a.fanIn2 ? a.fanIn2.capabilities.length : null,
    fanIn2After: b.fanIn2 ? b.fanIn2.capabilities.length : null,
  };
}

// ── Project overview ─────────────────────────────────────────────────────────

export interface ProjectGraphResult {
  project: string;
  status: ProjectProjection["status"];
  snapshotId: string;
  nodeCount: number;
  edgeCount: number;
  nodes: Array<{
    id: string;
    type: string;
    name: string | null;
    capability: string | null;
    version: string | null;
    contentHash: string | null;
    degree: number;
    mirrors: string[];
  }>;
  edges: Array<{ type: string; from: string; to: string; source: string | null }>;
  hubRelations: TopologyRelation[];
  unavailable: string[];
}

export const PROJECT_GRAPH_MAX_NODES = 400;

/** Snapshot-pinned project view: nodes of the project's layer in the root graph,
 * plus declared/observed hub relations. Distinct same-named skills stay distinct
 * because ids are scoped (design §Project drill-down). */
export function projectGraph(
  snapshot: DashboardSnapshot,
  key: string,
  opts: { maxNodes?: number } = {},
): ProjectGraphResult | null {
  const scopeNodes = snapshot.scopeIndex.get(key);
  if (!scopeNodes) return null;
  const maxNodes = Math.min(PROJECT_GRAPH_MAX_NODES, Math.max(1, Math.floor(opts.maxNodes ?? PROJECT_GRAPH_MAX_NODES)));
  const ids = new Set(scopeNodes.map((n) => n.id));
  const nodes = scopeNodes
    .map((n) => ({
      id: n.id,
      type: n.type,
      name: typeof n.name === "string" ? n.name : null,
      capability: n.type === "skill" || n.type === "agent" ? capabilityOf(n) : null,
      version: n.version ?? null,
      contentHash: n.content_hash ?? null,
      degree: (snapshot.outEdges.get(n.id)?.length ?? 0) + (snapshot.inEdges.get(n.id)?.length ?? 0),
      mirrors: Array.isArray(n.mirrors) ? (n.mirrors as string[]).slice() : [],
    }))
    .sort((a, b) => b.degree - a.degree || (a.id < b.id ? -1 : 1));
  const capped = nodes.slice(0, maxNodes);
  const capIds = new Set(capped.map((n) => n.id));
  const edges = snapshot.graph.edges
    .filter((e) => ids.has(e.from) || ids.has(e.to))
    .filter((e) => capIds.has(e.from) && capIds.has(e.to))
    .map((e) => ({ type: e.type, from: e.from, to: e.to, source: typeof e.source === "string" ? e.source : null }));
  const hubRelations = snapshot.relations.filter(
    (r) => (r.from === `project:${key}` || r.from === `hub:${key}`) && r.status !== "unavailable",
  );
  const unavailable: string[] = [];
  const proj = snapshot.projects[key];
  if (proj && proj.status !== "loaded")
    unavailable.push(`observed project projection: ${proj.status} — ${proj.error ?? "no detail"}`);
  return {
    project: key,
    status: proj?.status ?? "unknown",
    snapshotId: snapshot.snapshotId,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    nodes: capped,
    edges,
    hubRelations,
    unavailable: [
      ...unavailable,
      ...(nodes.length > capped.length ? [`node list capped at ${maxNodes} of ${nodes.length} by degree`] : []),
    ],
  };
}

/** Local calendar date (host timezone) — same discipline as lib/local-date.ts. */
function localCalendarDate(d: Date): string {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

// ── Scope bundles (overview "Structure" view) ────────────────────────────────

export interface ScopeBundle {
  fromScope: string;
  toScope: string;
  count: number;
  types: Record<string, number>;
  sampleEdges: Array<{ type: string; from: string; to: string }>;
}

export const SCOPE_BUNDLES_MAX = 100;

/** Aggregate cross-scope edges into directed region bundles for the overview
 * sphere. Only edges whose endpoints resolve to known scopes; same-scope edges
 * never bundle. Sorted by count desc then pair for determinism, capped. */
export function scopeBundles(snapshot: DashboardSnapshot, opts: { max?: number } = {}): ScopeBundle[] {
  const acc = new Map<string, ScopeBundle>();
  for (const e of snapshot.graph.edges) {
    const fs = scopeFallback(snapshot.byId.get(e.from) ?? ({ id: e.from } as SkillGraphNodeV2));
    const ts = scopeFallback(snapshot.byId.get(e.to) ?? ({ id: e.to } as SkillGraphNodeV2));
    if (fs === ts) continue;
    const key = `${fs}\u0000${ts}`;
    let b = acc.get(key);
    if (!b) {
      b = { fromScope: fs, toScope: ts, count: 0, types: {}, sampleEdges: [] };
      acc.set(key, b);
    }
    b.count++;
    b.types[e.type] = (b.types[e.type] ?? 0) + 1;
    if (b.sampleEdges.length < 3) b.sampleEdges.push({ type: e.type, from: e.from, to: e.to });
  }
  const max = Math.min(SCOPE_BUNDLES_MAX, Math.max(1, Math.floor(opts.max ?? SCOPE_BUNDLES_MAX)));
  return [...acc.values()]
    .sort((a, b) => b.count - a.count || (a.fromScope + a.toScope < b.fromScope + b.toScope ? -1 : 1))
    .slice(0, max);
}

// Re-export for server/tests convenience.
export { isAbsolute };
