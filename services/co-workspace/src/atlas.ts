/**
 * Atlas hub-and-spoke read model (spec
 * docs/designs/2026-12-19-co-workspace-architecture-and-ui-design.md §"Topology and source
 * model" + §"Identity, visibility and evidence contract").
 *
 * An INTERNAL READ CONTRACT over three authoritative sources — never an import of the
 * workspace-root scripts (service invariant): the service reads the files and mirrors the
 * minimal semantics it must evaluate, keeping every other consumer of those files
 * authoritative over their own formats:
 *
 *   1. Registry topology      `<workspaceDir>/docs/workspace-schema.json` → `hub_topology`
 *                              (registered hubs/domains/assets + `consumers[]` minimums).
 *   2. Variant declaration    `<workspaceDir>/templates/<variant>/variant.json` → `hub`
 *                              (role + `consumes[]` DOMAIN minimums — a separate facet from
 *                              the registry's asset-level minimums).
 *   3. Hub lifecycle state    `<workspaceDir>/Projects/<hub>/.pipeline-state/hub-<hub>.state.json`
 *                              (declared operational state under a TTL lease; an expired or
 *                              missing lease downgrades a declaration to UNAVAILABLE for
 *                              consumers).
 *
 * Evidence semantics (design §"Identity, visibility and evidence contract"): within an
 * authorized scope, **absent** means a validated complete source contains no record, while
 * **unavailable** means its coverage or freshness cannot support a conclusion. Canonical-only
 * consumers may legitimately have no local copy — a missing consumer-side file reads as
 * declared, never as a delivery failure. Everything unavailable reads as unknown.
 *
 * All functions are deterministic given their inputs (explicit dirs + nowMs) so the unit
 * suite runs on mkdtemp fixtures with pinned clocks.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/** Tenant/variant identifiers follow the template-slug shape everywhere else in the service. */
const CO_SLUG_RE = /^co-[a-z0-9-]{1,40}$/;

export interface TopologyEntry {
  asset: string;
  domain: string;
  hub_variant?: string;
  category?: string;
  origin?: string;
  canonical_path?: string;
  version?: string;
  consumers?: Array<{ variant: string; minimum_version?: string }>;
}

export interface TopologyHub {
  name: string;
  domain: string;
  hub_remote?: string;
  capabilities?: string[];
}

export interface HubTopologyDoc {
  domains?: string[];
  categories?: string[];
  hubs?: TopologyHub[];
  entries?: TopologyEntry[];
}

export interface TopologySource {
  /** Workspace-relative path the projection was read from. */
  path: string;
  /** Source revision: the registry file's mtime (ms). */
  revisionMs: number | null;
  /** When the gateway read the file (ms). */
  fetchedAtMs: number;
}

export type ObservationStatus = "present" | "absent" | "unavailable";

export interface AssetFacetRow {
  /** Registered identity (workspace-schema hub_topology.entries). */
  asset: string;
  domain: string;
  category: string | null;
  hubVariant: string | null;
  /** Declared consumption — two separately sourced minimums, provenance labeled. */
  declared: {
    /** Asset-level minimum from the registry entry's consumers[] — null when this variant is
     * not named there. */
    registryMinimum: string | null;
    /** Domain-level minimum from the variant manifest's hub.consumes — null when the
     * manifest does not declare this domain (or the manifest itself is unavailable). */
    manifestMinimum: string | null;
    /** Both sources present and disagreeing — shown as conflicting evidence, never merged. */
    disagree: boolean;
  };
  /** Observed delivery. */
  observed: {
    /** Canonical hub-side asset copy (from the registry's canonical_path). */
    canonical: ObservationStatus;
    /** Registry-declared version of the asset (only meaningful when canonical = present). */
    version: string | null;
    /** The spoke-side copy under templates/<variant>/… — `not-present` is legitimate for a
     * canonical-only consumer; `unavailable` means the observation could not be made. */
    consumerCopy: "present" | "not-present" | "unavailable";
  };
  /** Aggregate support status for the UI: observed delivery beats declaration; anything
   * that cannot be concluded reads as unavailable. */
  status: "observed" | "declared" | "unavailable";
  /** Evidence provenance: where each facet was read, with revision + fetch time. */
  evidence: {
    registry: TopologySource | null;
    manifestSource: string | null;
  };
}

export interface HubLifecycleRow {
  domain: string;
  hub: string;
  /** Whether the registry carries a hub row for this domain. */
  registered: boolean;
  /** Separately sourced lifecycle status. */
  lifecycle: {
    /** effective operational state a consumer should act on (null = not attested). */
    operationalState: string | null;
    declaredOperationalState: string | null;
    bootstrapState: string | null;
    leaseDeclaredAt: string | null;
    leaseExpiresAt: string | null;
    leaseValid: boolean;
    /** present | absent | unavailable — the state file's own coverage. */
    source: "present" | "absent" | "unavailable";
    /** read time (ms) for the evidence panel. */
    readAtMs: number;
  };
}

export interface TenantSupportView {
  /** The spoke identity: the team's variant and its declared hub posture. */
  spoke: {
    variant: string;
    variantVersion: string | null;
    hubRole: string | null;
    /** Declared domain minimums from the manifest (unavailable manifest → null). */
    manifestConsumes: Array<{ domain: string; minimum_version?: string }> | null;
    /** manifest availability: ok | absent | unavailable */
    manifestStatus: "ok" | "absent" | "unavailable";
    manifestSource: string | null;
  };
  /** Registry topology availability (the pinned static projection). */
  topology: {
    source: TopologySource | null;
    status: "ok" | "unavailable";
    error: string | null;
  };
  /** Hub domains relevant to this spoke: every domain the registry or the manifest
   * connects to the variant — never the full workspace registry. */
  hubs: HubLifecycleRow[];
  /** Asset rows for those domains (the "available support providers" list). */
  assets: AssetFacetRow[];
}

// ── Defensive file readers ───────────────────────────────────────────────────

function readJsonOrNull(path: string): { data: unknown; mtimeMs: number } | null {
  if (!existsSync(path)) return null;
  try {
    const raw = readFileSync(path, "utf8");
    const mtimeMs = statSync(path).mtimeMs;
    return { data: JSON.parse(raw), mtimeMs };
  } catch {
    return null;
  }
}

function readJsonStrict(path: string): { data: unknown; mtimeMs: number } | { error: string } {
  if (!existsSync(path)) return { error: "absent" };
  try {
    const raw = readFileSync(path, "utf8");
    const mtimeMs = statSync(path).mtimeMs;
    return { data: JSON.parse(raw), mtimeMs };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

// ── Source 1: registry topology ──────────────────────────────────────────────

const TOPOLOGY_REL = "docs/workspace-schema.json";

export function loadHubTopologyDoc(workspaceDir: string, nowMs: number = Date.now()): {
  topology: HubTopologyDoc;
  source: TopologySource | null;
  error: string | null;
} {
  const path = join(workspaceDir, TOPOLOGY_REL);
  const read = readJsonStrict(path);
  if ("error" in read) {
    // Absent vs unreadable both fail closed: the consumer must not conclude anything
    // about support from a topology it cannot validate (unavailable ≠ absent).
    return { topology: {}, source: null, error: read.error === "absent" ? "topology registry absent" : `topology registry unreadable: ${read.error}` };
  }
  const ht = (read.data as { hub_topology?: HubTopologyDoc } | null)?.hub_topology;
  if (!ht || typeof ht !== "object") {
    return { topology: {}, source: null, error: "topology registry carries no hub_topology" };
  }
  return {
    topology: ht,
    source: { path: TOPOLOGY_REL, revisionMs: read.mtimeMs, fetchedAtMs: nowMs },
    error: null,
  };
}

// ── Source 2: variant declaration ────────────────────────────────────────────

export interface VariantDeclaration {
  name: string;
  version: string | null;
  status: string | null;
  hubRole: string | null;
  consumes: Array<{ domain: string; minimum_version?: string }> | null;
}

export function loadVariantDeclaration(
  workspaceDir: string,
  variant: string,
): VariantDeclaration | { unavailable: "absent" | "unavailable" } {
  if (!CO_SLUG_RE.test(variant)) return { unavailable: "unavailable" };
  const path = join(workspaceDir, "templates", variant, "variant.json");
  const read = readJsonStrict(path);
  if ("error" in read) return { unavailable: read.error === "absent" ? "absent" : "unavailable" };
  const v = read.data as { name?: string; version?: string; status?: string; hub?: { role?: string; consumes?: Array<{ domain?: string; minimum_version?: string }> } | null };
  const consumes = Array.isArray(v.hub?.consumes)
    ? v.hub!.consumes!.filter((c): c is { domain: string; minimum_version?: string } => typeof c?.domain === "string")
    : null;
  return {
    name: typeof v.name === "string" ? v.name : variant,
    version: typeof v.version === "string" ? v.version : null,
    status: typeof v.status === "string" ? v.status : null,
    hubRole: typeof v.hub?.role === "string" ? v.hub.role : null,
    consumes,
  };
}

// ── Source 3: hub lifecycle state file ───────────────────────────────────────

interface HubStateFileShape {
  hub?: string;
  bootstrap_state?: string | null;
  operational_state?: string | null;
  ttl_lease?: { declared_at?: string; expires_at?: string } | null;
}

/**
 * Minimal mirror of the hub lifecycle semantics (design
 * 2026-11-01-hub-consolidation-design §3.3): an operational declaration stands only while
 * its TTL lease is valid — expired or missing → the consumer reads UNAVAILABLE; no state
 * file → NOT-ATTESTED (null). A corrupt file fails closed to unavailable, never to a
 * trustable value. The authoritative writer/validator lives in the workspace-root tooling;
 * this reader changes nothing.
 */
export function readHubLifecycle(workspaceDir: string, hub: string, nowMs: number): HubLifecycleRow["lifecycle"] {
  const base: HubLifecycleRow["lifecycle"] = {
    operationalState: null,
    declaredOperationalState: null,
    bootstrapState: null,
    leaseDeclaredAt: null,
    leaseExpiresAt: null,
    leaseValid: false,
    source: "absent",
    readAtMs: nowMs,
  };
  if (!CO_SLUG_RE.test(hub)) return { ...base, source: "unavailable" };
  const path = join(workspaceDir, "Projects", hub, ".pipeline-state", `hub-${hub}.state.json`);
  if (!existsSync(path)) return base; // absent state = never attested — a fact, not an error
  const read = readJsonOrNull(path);
  if (!read) return { ...base, source: "unavailable" };
  const state = read.data as HubStateFileShape | null;
  if (!state || typeof state !== "object") return { ...base, source: "unavailable" };
  const declared = typeof state.operational_state === "string" ? state.operational_state : null;
  const lease = state.ttl_lease ?? null;
  const expiresAt = typeof lease?.expires_at === "string" ? lease.expires_at : null;
  const declaredAt = typeof lease?.declared_at === "string" ? lease.declared_at : null;
  const expMs = expiresAt ? Date.parse(expiresAt) : Number.NaN;
  const leaseValid = expiresAt !== null && !Number.isNaN(expMs) && expMs > nowMs;
  return {
    operationalState: declared === null ? null : leaseValid ? declared : "UNAVAILABLE",
    declaredOperationalState: declared,
    bootstrapState: typeof state.bootstrap_state === "string" ? state.bootstrap_state : null,
    leaseDeclaredAt: declaredAt,
    leaseExpiresAt: expiresAt,
    leaseValid,
    source: "present",
    readAtMs: nowMs,
  };
}

// ── Consumer-side copy observation ───────────────────────────────────────────

/**
 * Where a consumer's local copy of a canonical asset would live. Derived by swapping the
 * registry's canonical `templates/<hub_variant>/…` prefix for the consumer template dir;
 * when the canonical path does not follow that shape the observation cannot be made and
 * reads as unavailable (never guessed).
 */
function consumerCopyPath(workspaceDir: string, canonicalPath: string | undefined, variant: string): string | null {
  if (typeof canonicalPath !== "string" || !canonicalPath || !CO_SLUG_RE.test(variant)) return null;
  const rel = relative(`templates`, canonicalPath);
  if (!rel || rel.startsWith("..") || rel.split(/[\\/]/).length < 2) return null;
  const rest = rel.split(/[\\/]/).slice(1).join("/");
  if (!rest) return null;
  return join(workspaceDir, "templates", variant, rest);
}

// ── The scoped projection ────────────────────────────────────────────────────

/**
 * The tenant-scoped support view: only the domains the registry or the manifest connect to
 * this variant, only the assets named for it. Serialized server-side after the caller's
 * tenant authorization has passed — the projection never carries another spoke's rows.
 */
export function tenantSupportView(opts: {
  workspaceDir: string;
  variant: string;
  nowMs?: number;
}): TenantSupportView {
  const nowMs = opts.nowMs ?? Date.now();
  const { workspaceDir, variant } = opts;
  const { topology, source, error } = loadHubTopologyDoc(workspaceDir, nowMs);
  const decl = loadVariantDeclaration(workspaceDir, variant);
  const declarationOk = !("unavailable" in decl);
  const manifestConsumes = declarationOk && decl.consumes ? decl.consumes : null;
  const entries = Array.isArray(topology.entries) ? topology.entries : [];
  const hubRowsByName = new Map<string, TopologyHub>();
  for (const h of Array.isArray(topology.hubs) ? topology.hubs : []) {
    if (typeof h?.name === "string") hubRowsByName.set(h.name, h);
  }

  // Relevant assets: registry names the variant in consumers[], or the manifest declares
  // the entry's domain. Deduplicated by (domain, asset).
  const rows: AssetFacetRow[] = [];
  const seen = new Set<string>();
  const relevantDomains = new Set<string>();
  for (const entry of entries) {
    if (!entry || typeof entry.asset !== "string" || typeof entry.domain !== "string") continue;
    const registryConsumer = Array.isArray(entry.consumers)
      ? entry.consumers.find((c) => c?.variant === variant)
      : undefined;
    const manifestForDomain =
      manifestConsumes?.find((c) => c.domain === entry.domain) ?? null;
    if (!registryConsumer && !manifestForDomain) continue;
    const dedupeKey = `${entry.domain}::${entry.asset}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    relevantDomains.add(entry.domain);
    const registryMinimum = typeof registryConsumer?.minimum_version === "string" ? registryConsumer.minimum_version : null;
    const manifestMinimum = typeof manifestForDomain?.minimum_version === "string" ? manifestForDomain.minimum_version : null;
    // Canonical observation: present → the hub carries what the registry claims; a
    // registry row whose canonical copy is gone is a CONFLICT (missing evidence), not an
    // absence — the view cannot conclude the hub provides the asset.
    const canonicalPath = typeof entry.canonical_path === "string" ? entry.canonical_path : undefined;
    let canonical: ObservationStatus;
    if (!canonicalPath) {
      canonical = "unavailable"; // registry names no canonical path — observation impossible
    } else if (existsSync(join(workspaceDir, canonicalPath))) {
      canonical = "present";
    } else {
      canonical = "absent"; // validated complete source has no record at the claimed path
    }
    const consumerPath = consumerCopyPath(workspaceDir, canonicalPath, variant);
    const consumerCopy: AssetFacetRow["observed"]["consumerCopy"] = !consumerPath
      ? "unavailable"
      : existsSync(consumerPath)
        ? "present"
        : "not-present";
    const version = typeof entry.version === "string" ? entry.version : null;
    rows.push({
      asset: entry.asset,
      domain: entry.domain,
      category: typeof entry.category === "string" ? entry.category : null,
      hubVariant: typeof entry.hub_variant === "string" ? entry.hub_variant : null,
      declared: {
        registryMinimum,
        manifestMinimum,
        disagree: registryMinimum !== null && manifestMinimum !== null && registryMinimum !== manifestMinimum,
      },
      observed: { canonical, version, consumerCopy },
      // present canonical beats the paper declaration; a canonical absence or an
      // unmakeable observation downgrades the row to unavailable regardless of paper.
      status: canonical === "present" ? "observed" : "unavailable",
      evidence: {
        registry: source,
        manifestSource: declarationOk ? `templates/${variant}/variant.json` : null,
      },
    });
  }
  // A manifest-declared domain with NO registry entries still surfaces (declared-only
  // consumption — missing registry evidence is shown, not hidden).
  if (manifestConsumes) {
    for (const c of manifestConsumes) {
      if (!relevantDomains.has(c.domain)) relevantDomains.add(c.domain);
    }
  }

  const hubs: HubLifecycleRow[] = [...relevantDomains].sort().map((domain) => {
    // Registry convention: the hub row is keyed by domain (hub name == domain for every
    // registered hub); an unregistered domain still surfaces, as missing evidence.
    const hubRow = hubRowsByName.get(domain);
    const hubName = hubRow?.name ?? domain;
    return {
      domain,
      hub: hubName,
      registered: hubRow !== undefined,
      lifecycle: readHubLifecycle(workspaceDir, hubName, nowMs),
    };
  });

  return {
    spoke: {
      variant,
      variantVersion: declarationOk ? decl.version : null,
      hubRole: declarationOk ? decl.hubRole : null,
      manifestConsumes,
      manifestStatus: declarationOk ? "ok" : "absent",
      manifestSource: declarationOk ? `templates/${variant}/variant.json` : null,
    },
    topology: { source, status: source ? "ok" : "unavailable", error },
    hubs,
    assets: rows.sort((a, b) => a.domain.localeCompare(b.domain) || a.asset.localeCompare(b.asset)),
  };
}

// ── Delegation ticket projection (design §"Delegation and attach boundary" stage 4) ──
//
// An ALLOWLIST-only read of the workspace delegation store (`tickets/*.yaml` +
// `tickets/governance/*.yaml`). The parser reads ONLY top-level scalar lines for the
// allowlisted keys — ticket titles, descriptions, bodies, results, error strings,
// fingerprints, history actors and any nested/block-scalar content are NEVER read into
// memory beyond the line scan and never serialized. Every field missing from the ticket
// is null; timestamps are coarse (date precision). No in-app action is executable from
// this projection (`actions` is always empty until a separately reviewed action contract
// exists); ticket knowledge confers no access — the route is admin-gated and audited.

export interface DelegationTicketRow {
  /** Opaque ticket reference (file id). */
  ref: string;
  kind: string | null;
  status: string | null;
  priority: string | null;
  /** Coarse created timestamp (date precision, ISO). */
  createdAt: string | null;
  source: "tickets" | "governance";
  /** Computed permissible action identifiers — empty until an action contract exists. */
  actions: string[];
}

const TICKET_ALLOWLIST = new Set(["id", "kind", "status", "priority", "created_at"]);
const TICKET_MAX_BYTES = 64 * 1024;
const DELEGATION_MAX_ROWS = 200;

function unquoteScalar(raw: string): string | null {
  let v = raw.trim();
  if (!v) return null;
  if (v === ">" || v === ">-" || v === "|" || v === "|-" || v === "null" || v === "~") return null;
  if ((v.startsWith("'") && v.endsWith("'")) || (v.startsWith('"') && v.endsWith('"'))) {
    v = v.slice(1, -1);
  }
  return v.length > 0 && v.length <= 120 ? v : null;
}

/** Read ONLY the allowlisted top-level scalars of a ticket file (see comment above). */
function parseTicketScalars(text: string): Partial<Record<string, string>> {
  const out: Partial<Record<string, string>> = {};
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith(" ") || line.startsWith("\t") || line.startsWith("#") || line.startsWith("-")) continue;
    const m = /^([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1]!;
    if (!TICKET_ALLOWLIST.has(key)) continue; // title/description/result/error/fingerprint/history: never read
    const value = unquoteScalar(m[2]!);
    if (value !== null) out[key] = value;
  }
  return out;
}

/** Scan the workspace delegation store and project the allowlisted fields. */
export function readDelegationTickets(workspaceDir: string): {
  status: "ok" | "absent";
  rows: DelegationTicketRow[];
  skipped: number;
  total: number;
} {
  const rows: DelegationTicketRow[] = [];
  let skipped = 0;
  let total = 0;
  let anyDir = false;
  const scan = (dir: string, source: "tickets" | "governance") => {
    if (!existsSync(dir)) return;
    anyDir = true;
    let names: string[] = [];
    try {
      names = readdirSync(dir).filter((n) => /\.ya?ml$/i.test(n)).sort();
    } catch {
      skipped += 1;
      return;
    }
    for (const name of names) {
      const file = join(dir, name);
      try {
        const st = statSync(file);
        if (!st.isFile() || st.size > TICKET_MAX_BYTES) {
          skipped += 1;
          continue;
        }
        total += 1;
        const scalars = parseTicketScalars(readFileSync(file, "utf8"));
        const ref = scalars.id ?? name.replace(/\.ya?ml$/i, "");
        const created = scalars.created_at ?? null;
        rows.push({
          ref,
          kind: scalars.kind ?? null,
          status: scalars.status ?? null,
          priority: scalars.priority ?? null,
          createdAt: created && /^\d{4}-\d{2}-\d{2}/.test(created) ? created.slice(0, 10) : null,
          source,
          actions: [],
        });
      } catch {
        skipped += 1;
      }
    }
  };
  scan(join(workspaceDir, "tickets"), "tickets");
  scan(join(workspaceDir, "tickets", "governance"), "governance");
  rows.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || a.ref.localeCompare(b.ref));
  return {
    status: anyDir ? "ok" : "absent",
    rows: rows.slice(0, DELEGATION_MAX_ROWS),
    skipped,
    total,
  };
}
