#!/usr/bin/env bun
// @version 1.21.0
// v1.21.0 (2026-12-09, U-20261209-006 b — design
//          docs/designs/2026-12-09-delivery-truthfulness-local-patch-and-manifest-coverage-design.md
//          §B): deliveredFiles() reads delivery PROVENANCE, not only this run's
//          write set — the set is `files[] ∪ Object.keys(baselines)`, so a path a
//          prior run delivered (and an in-sync run did not rewrite) still reports
//          `info:in_last_delivery <path>=true` to an upstream intake. Exported for
//          the unit test. SERVER_VERSION follows the header bump.
// v1.20.0 (2026-12-06, spec docs/designs/2026-12-06-ticket-identity-reconcile-design.md
//          §3.2/§3.3): every persisted `U-` ticket literal carries the identity
//          fingerprint (ticket-schema v1.16.0) — subject = `upstream.dedupe_key` (the
//          identity the intake already dedupes/merges on), project = the resolved
//          project key. Hashing the generated boilerplate title instead would declare
//          every request from one spoke a duplicate of every other. The intake write
//          path is the only place a U- ticket is materialized; audit-log `dedupe_key`
//          fields are not ticket records and are untouched.
// v1.19.0 (2026-12-06, keep disposition QA): delivery-manifest file lookup
//          uses the shared schema-aware parser and rejects unsupported future
//          schemas instead of treating them as empty delivery records.
// v1.18.0 (2026-12-02): classify request content before intake per ADR-0110.
// v1.17.0 (2026-11-29, T-20261129-021 — spec
//          docs/designs/2026-11-29-ticket-lock-semaphore-v2-design.md §3-B,
//          DEC-20261129-005): the merge path's ticket lock switches from the
//          SYNC single-store withTicketLock to the ASYNC PAIR lock
//          (withTicketPairLockAsync) — inside the already-async
//          dispatchToolCall, the `await Bun.sleep` wait loop keeps the event
//          loop serving other requests while a ticket lock is contended (the
//          sync path froze ALL request handling for up to the 5s fail-closed
//          deadline), and the pair scope matches the store-pair-wide id
//          namespace the store's own mutations lock since v1.18.0. Lock
//          acquisition ORDER unchanged (intake lock outer, ticket lock
//          inner) — the existing deadlock-freedom argument stands. The
//          server's own intake lock (mkdir + sleepSync(25)) is a separate
//          mechanism, explicitly untouched this delivery (DEC-20261129-005
//          default ④ — separate follow-up).
// v1.16.0 (2026-11-27, T-20261127-001b — spec
//          docs/designs/2026-11-27-ticket-store-drift-and-nextid-design.md §4):
//          nextSeqForToday widens its max-seq scan from the governance live store
//          only to BOTH live stores AND BOTH archive directories (storeScanDirs()
//          from helpers/ticket-store.ts v1.16.0) — the U-20261126-003
//          double-assignment shape (a same-day id invisible to a one-store scan
//          gets re-minted). U grammar, publish retry loop, and all other intake
//          semantics unchanged; SERVER_VERSION follows the header bump.
// v1.15.1 (2026-11-09, QA hardening H9): workspace-root exclusion in the tenant
//          match loop — a registry entry whose projectDir resolves to the
//          workspace root itself never matches (fleet.ts tenantForProjectPath
//          parity; reachable only via a hand-edited registry). Defense in depth
//          only: a hand-edited root entry previously made EVERY cwd inside the
//          workspace tenant-resolvable until the .git check rejected it.
// v1.15.0 (2026-11-08, spec docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md
//          §3.3, WP1): tenant identity branch in resolveProject — a cwd inside a
//          REGISTERED tenant projectDir (realpath prefix match on the gateway's
//          tenant-loop-registry.json export, read via lib/fleet.ts under
//          UPSTREAM_WORKSPACE_ROOT) now resolves as that tenant (identity tier:
//          cwd, same as Projects/co-* children), with the same nested-repo
//          suspicion as the Projects/ rule (the tenant root itself must be a real
//          git repo; no nested .git between cwd and the tenant root). Registry
//          failures are fail-closed: absent/stale/schema-major behave as absent
//          (generic REGISTRATION_RULE applies); a registry that EXISTS but is
//          malformed rejects with the explicit tenant rule message instead of
//          the generic one (never misresolve a tenant cwd). Rejection messages
//          state which rule failed: the tenant rule names the registry and
//          scopes.upstreamFile (design §3.3 verbatim). Per-project caps and the
//          known-projects first-seen inbox gate key on the resolved name — for a
//          tenant that is the tenant id (gw-<12hex>), so 11th-filing soft cap and
//          first-filing → triage:inbox apply identically to co-* projects.
// v1.14.0 (2026-11-05, T-20261105-001, spec docs/designs/2026-11-05-merge-integrity-design.md
//          §5.4): intake-lock transient-FS tolerance — the lock acquisition was the one
//          site the v1.9.2/v1.10.1 win32 hardening never covered: it rethrew every
//          non-EEXIST mkdir error immediately, so windows filter/AV/indexer pressure
//          surfacing as transient EPERM (CI flake: EPERM mkdir .intake-lock on
//          windows-latest) killed the request before the deadline loop could wait. Now:
//          LOCK_TRANSIENT {EBUSY, EPERM, EACCES, EAGAIN} on the lock-dir mkdir is treated
//          as a failed acquisition inside the existing deadline loop (log once per code,
//          Bun.sleepSync(25), continue); on deadline expiry the IntakeLockTimeoutError
//          message carries the LAST transient code (e.g. "... last fs error EPERM on
//          .intake-lock mkdir") so diagnosis is one read away. FAIL-CLOSED semantics
//          unchanged (v1.8.0 M5): still-failing after the deadline still answers retryable
//          -32000, never a silent unlocked fallthrough. mkdirSync(LOGS_DIR) wraps with
//          withFsRetry(3, 'lock logs dir') under the same LOCK_TRANSIENT set (TRANSIENT_FS
//          for existing call sites is deliberately untouched — v1.10.1 semantics preserved;
//          withFsRetry gained an optional transient-set parameter defaulting to it).
//          Test seam UPSTREAM_FAULT_LOCK_MKDIR=<n>: the first n lock-dir mkdir attempts
//          throw a synthetic EPERM before the real call, making the retry path
//          deterministic (default unset = zero behavior change).
// v1.13.0 (2026-11-02, ADR-0103 F3, spec docs/designs/2026-11-01-hub-consolidation-design.md
//          §5.3): T-id delegation read-back — upstream_request_status and
//          upstream_request_reprioritize accept BOTH id grammars (U-YYYYMMDD-NNN unchanged;
//          T-YYYYMMDD-NNN = delegation tickets in the same root store per ADR-0103 store
//          topology). T-id status returns the narrow kanban field set only (id, title,
//          status, triage when present, priority, sev when set, delegation: true) — no
//          result/error content — by explicit id only (unfiltered listings stay U-only and
//          project-scoped). T-id reprioritize rides the same store reprioritizeTicket
//          enforcement (caps, P0 user-only, 3-strike ledger, history[] append, shared
//          ticket lock); the U-path's upstream.project ownership check cannot apply to
//          T-tickets (delegation tickets carry no per-project owner metadata — ADR-0103
//          records this as a known gap; every call is audit-logged with the
//          gateway-derived spoke-pm:<project> actor). No new write surface: spokes file
//          T-tickets via ticket.ts (read + reprioritize only).
// v1.12.0 (2026-11-02, spec docs/designs/2026-11-01-hub-consolidation-design.md §5,
//          Phase 3a kanban core): upstream_request_status gains `priority` (and `sev`
//          when set) per request; NEW read-limited tool upstream_request_reprioritize
//          {id, priority} — priority-only writes (never status/content/triage), alias
//          mapping through docs/templates/hub-kanban-aliases.json, the actor recorded
//          in the ticket's history[] as spoke-pm:<project> with the GATEWAY-DERIVED
//          identity (cwd > client_roots; self_declared callers are refused — identity
//          is never client-asserted for a write), ownership checked against
//          upstream.project, spoke caps +1 level per ticket per 24h enforced via
//          helpers/reprioritize.ts, cap violations feeding the 3-strike counter
//          (.pipeline-state/hub-reprioritize-strikes.json), and P0/urgent impossible
//          via MCP (typed error: P0 requires user action via ticket.ts).
// v1.11.0 (2026-10-26, T-20261026-009, finding #29): ticket-id allocation no longer
//           double-increments on retry. The loop re-ran nextSeqForToday() on every
//           attempt AND added the attempt counter, so a retry that followed a
//           concurrent publication skipped an id (cosmetic gaps, no collision risk).
//           publishTicketWithRetry() snapshots the sequence base once and advances
//           the candidate by exactly one per taken candidate; retries only consume
//           a sequence number when they actually move past a taken id. main() is
//           now import.meta.main-guarded so unit tests can import the module
//           (publishTicketWithRetry is exported with an injectable publish step).
// v1.10.1 (2026-10-24, T-20261022-022 follow-through): transient-FS retry helper — the
//           2026-10-23 M5 diag captured a 6-way burst losing request #1 as -32603 (the same
//           uncounted class v1.9.2 fixed for linkSync EPERM): windows filter/AV pressure also
//           hits the tmp writeFileSync, the O_EXCL fallback and appendAuditLog. Those three
//           sites now retry EBUSY/EPERM/EACCES(only on the audit append) with a short backoff
//           before rethrowing — fail-closed semantics unchanged.
// v1.10.0 (2026-10-08, ticket KST unification): upstream request ids (U-YYYYMMDD-NNN),
//          daily audit log file names and ticket created_at/history timestamps use
//          Korea Standard Time via helpers/kst-time.ts. Audit line `ts` fields stay UTC ISO.
// v1.9.2 (2026-10-05, T-20261005-001): Windows M5 parallel-intake flake — ticket-id
//           publication via linkSync fails EPERM on Windows under file-system
//           filter/AV pressure, throwing inside the accept path (1 of 6 parallel
//           intakes died as an uncounted -32603: accepted=2/rate-limited=3 on
//           windows-latest, PR #1419 merge run). EPERM now falls back to the O_EXCL
//           exclusive create ('wx'), the cross-platform atomic-take primitive;
//           -32603 responses carry the underlying message for diagnosability.
// v1.9.1 (2026-10-03, T-20261003-004): resolveProject rejects UNC / extended-length device
//           paths (\\server\share, \\?\UNC\, \\?\C:\) on the raw string BEFORE realpathSync —
//           closing the same stall + SMB credential-leak class E.4 already drops for
//           roots/list, now covering the cwd and self_declared project_root entrances.
// v1.9.0 (2026-10-03, T-20261003-003): client-attested identity via MCP roots/list (design
//           Appendix E, Phases A+B). tools/call is now asynchronous so the read loop keeps
//           answering while a server-originated srv-roots-<n> request is in flight; the
//           roots result is cached per session (2 s timeout, one retry, list_changed
//           invalidation). Identity tiers: cwd > client_roots (exactly one registered
//           project among the roots; never a raw path in logs, 16-hex hashes only) >
//           self_declared project_root. A project_root that conflicts with the single root
//           candidate is rejected (-32602). Tickets carry upstream.identity_source; a
//           client_roots ticket is inbox with identity:client_roots_untrusted until the
//           project has a PM-resolved cwd/client_roots ticket. Phase A audit lines
//           client_init and roots_probe. UPSTREAM_CLIENT_ROOTS=0 disables the tier (and
//           reverts instruction text); UPSTREAM_ROOTS_TIMEOUT_MS is a test seam.
// v1.8.0 (2026-10-02, T-20261002-010): M5 — intake lock gains an owner token, atomic
//           stale takeover and FAIL-CLOSED semantics: a lock timeout now answers
//           retryable -32000 instead of silently proceeding unlocked; M6 — reject-path
//           audit writes are capped per project per process-day (REJECT_AUDIT_CAP) so a
//           caller looping invalid requests cannot grow the log unboundedly; M11 —
//           JSON-RPC ping handler, envelope validation (-32700/-32600), a 1 MB stdin
//           line cap, and retryable failures returned as result.isError so hint text
//           reaches the agent. Remaining tool-error transport (JSON-RPC error objects)
//           stays as an accepted deviation, documented in the batch design §F.
// v1.7.0 (2026-10-02, T-20261002-004/-008): upstream_request_status audit-logs every
//           call (outcome: status, identity cwd|declared) and REDACTS resolution
//           content (summary/pr_url) when identity was self-declared project_root —
//           a declared caller learns ids + status/triage only (review H3; design §6
//           addendum). serverInfo.version now derives from the single SERVER_VERSION
//           constant pinned to the @version header (review M1).
// v1.6.0 (2026-10-02, T-20261002-005): the merge path's ticket read-modify-write runs
//           under the SHARED ticket lock from helpers/ticket-store.ts (nested inside
//           the intake lock), so it can no longer silently overwrite a concurrent PM
//           triage/resolve write (review H4 lost-update class).
// v1.5.0 (2026-10-01, T-20261001-017): intake critical section (cap read -> audit append)
//           runs under a mkdir lock with stale-takeover and fail-open deadline (parallel server
//           instances can no longer double-spend the caps); daily audit logs prune after 90
//           days at startup (retention decision, design Q6 — known-projects.json survives);
//           UPSTREAM_LOCK_TIMEOUT_MS is a test seam.
// v1.4.0 (2026-10-01, self-declared identity fallback): GUI clients (Claude Desktop App)
//          spawn this server with cwd=/ and no project env, so cwd-based identity cannot
//          work there (diagnosed 2026-10-01: audit cwd_hash matched "/" exactly). Both
//          tools now accept an optional project_root parameter used only when
//          resolveProject(cwd) fails; it goes through the identical filesystem checks,
//          and a ticket filed this way is forced flagged=true with triage_reasons
//          "identity:self_declared" so PM sees that identity was not client-attested.
//          Audit lines carry identity: "cwd" | "declared". REGISTRATION_RULE and the
//          server instructions name the fallback.
// v1.2.0 (2026-10-01, security review): identity no longer spawns git (core.worktree spoof); pure
//          filesystem walk, .git must be a real directory, nested repos rejected. Heuristics and dedupe
//          run on an NFKC-folded copy. Governance-path heuristic case-insensitive. Status id accepts a
//          3-4 digit sequence. Cross-project merge returns a generic acknowledgement.
// v1.1.0 (2026-10-01, hardening against spec docs/designs/2026-10-01-upstream-request-mcp-design.md):
//          sanitize() now uses Unicode-property filtering on code points (tag chars
//          U+E0000-E007F were never removed by the old UTF-16 code-unit filter) and runs
//          on every string field BEFORE length/pattern validation and injection
//          heuristics; UPSTREAM_WORKSPACE_ROOT test-only env seam; propagation-map
//          template-managed check (§7.3); dedupe merge now persists the duplicate and only
//          matches open tickets; merges count toward the hard cap; audit log carries the
//          §9 L4 fields; strict env cap parsing; first-seen state fail-safe; heuristics
//          corrected (merge/URL/role-spoof families); status input validation and
//          not-found semantics; internal errors answer with -32603 instead of silence.
// v1.0.0 (2026-10-01): Stdio MCP server (newline-delimited JSON-RPC 2.0, zero dependencies)
//          exposing two tools: upstream_request_create and upstream_request_status.

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  appendFileSync,
  linkSync,
  unlinkSync,
  statSync,
  lstatSync,
  rmSync,
  openSync,
  writeSync,
  closeSync,
} from "node:fs";
import { join, dirname, resolve, basename, isAbsolute, sep } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { load, dump, JSON_SCHEMA } from "js-yaml";
import {
  withTicketPairLockAsync,
  readTicket,
  reprioritizeTicket,
  loadKanbanAliases,
  storeScanDirs,
} from "./helpers/ticket-store.ts";
import { kstDate, kstIso } from "./helpers/kst-time.ts";
import {
  upstreamIdentitySource,
  resolvePriorityInput,
  computeFingerprint,
  type UpstreamIdentitySource,
} from "./helpers/ticket-schema.ts";
import { ReprioritizeRefusedError, type ReprioritizeActor } from "./helpers/reprioritize.ts";
import { checkTicketContent } from "./lib/ticket-content-runtime.ts";
import { parseDeliveryManifest, UnsupportedDeliveryManifestVersionError } from "./lib/upgrade-policy.ts";
import {
  loadTenantLoopRegistry,
  tenantLoopRegistryPath,
  TENANT_ID_RE,
  type LoadTenantLoopRegistryResult,
  type TenantLoopTenant,
} from "./lib/fleet.ts";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));

/** T-20261002-008 (M1): single version constant — the @version header above and
 * serverInfo.version must stay identical; a unit test pins the two literals. */
export const SERVER_VERSION = "1.21.0";

// TEST-ONLY SEAM: UPSTREAM_WORKSPACE_ROOT overrides the workspace root that is otherwise
// derived from this script's path. It exists so tests can run the real server against a
// temp fake workspace (design §13). Read once at start; must be an absolute path.
// WORKSPACE_ROOT, PROJECTS_DIR, TICKETS_DIR, LOGS_DIR, templates/ and
// scripts/propagation-map.json all derive from it. Production client configs never set it.
function resolveWorkspaceRoot(): string {
  const override = process.env.UPSTREAM_WORKSPACE_ROOT;
  if (override !== undefined && override !== "") {
    if (isAbsolute(override)) return resolve(override);
    console.error("[mcp-upstream-server] UPSTREAM_WORKSPACE_ROOT must be an absolute path; ignoring");
  }
  return resolve(SCRIPT_DIR, "..");
}

const WORKSPACE_ROOT = resolveWorkspaceRoot();
const FALLBACK_PROTOCOL_VERSION = "2024-11-05";

const REQUESTER_NAME_RE = /^co-[a-z0-9-]{1,40}$/;
// Identity marker is platform-independent: the canonical location is the project root,
// with the pre-2026-10-01 `.claude/template-version.txt` kept as a legacy fallback so
// projects scaffolded before the move keep filing without a migration (fixed order,
// first hit wins).
const IDENTITY_PATHS = ["template-version.txt", join(".claude", "template-version.txt")] as const;
const REGISTRATION_RULE = `unregistered working directory: requester must be a direct child of Projects/ matching ^co-[a-z0-9-]{1,40}$ with template-version.txt at the project root (legacy .claude/template-version.txt accepted) (only co-* projects may file in v1)`;
const PROJECTS_DIR = resolve(WORKSPACE_ROOT, "Projects");
const TEMPLATES_DIR = resolve(WORKSPACE_ROOT, "templates");
const PROPAGATION_MAP = resolve(WORKSPACE_ROOT, "scripts", "propagation-map.json");

function readCap(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  if (/^\d{1,6}$/.test(raw.trim()) && parseInt(raw, 10) > 0) return parseInt(raw, 10);
  console.error(`[mcp-upstream-server] invalid ${name}=${JSON.stringify(raw)}; using default ${fallback}`);
  return fallback;
}

const UPSTREAM_SOFT_CAP = readCap("UPSTREAM_SOFT_CAP", 10);
const UPSTREAM_HARD_CAP = readCap("UPSTREAM_HARD_CAP", 30);
const UPSTREAM_GLOBAL_READY_CAP = readCap("UPSTREAM_GLOBAL_READY_CAP", 40);

// Design Appendix E.6: the client_roots tier is live by default (Phase B); the env switch
// UPSTREAM_CLIENT_ROOTS=0 returns the server to Phase A (log-only: client_init and
// roots_probe lines are still written, identity resolution and instruction text are the
// pre-roots behavior).
const ENABLE_CLIENT_ROOTS = process.env.UPSTREAM_CLIENT_ROOTS !== "0";

// Design Appendix E.3.17: roots/list timeout. Test seam UPSTREAM_ROOTS_TIMEOUT_MS accepts an
// integer 100..10000; anything else warns and keeps the 2 s default.
const ROOTS_TIMEOUT_MS = (() => {
  const raw = process.env.UPSTREAM_ROOTS_TIMEOUT_MS;
  if (raw === undefined || raw === "") return 2000;
  if (/^\d{3,5}$/.test(raw.trim())) {
    const n = parseInt(raw, 10);
    if (n >= 100 && n <= 10000) return n;
  }
  console.error(`[mcp-upstream-server] invalid UPSTREAM_ROOTS_TIMEOUT_MS=${JSON.stringify(raw)}; using default 2000`);
  return 2000;
})();
const MAX_ROOTS = 32;

// T-20261026-009: resolved per CALL (not per import) so a test process can
// retarget UPSTREAM_WORKSPACE_ROOT after another test file has already loaded
// this module — load-order no longer pins the tickets directory.
function ticketsDir(): string {
  return join(WORKSPACE_ROOT, "tickets", "governance");
}
const LOGS_DIR = join(WORKSPACE_ROOT, "logs", "upstream-intake");
const KNOWN_PROJECTS_FILE = join(LOGS_DIR, "known-projects.json");

const PATH_RE = /^(?!\/)(?!.*\.\.)[A-Za-z0-9._\-/]+$/;
const MAX_TOTAL_BYTES = 16 * 1024;

// v1.13.0 (ADR-0103 F3): two id grammars share the root store. U-* upstream requests
// (this server's intake, upstream block required by schema) and T-* delegation tickets
// (filed via ticket.ts per ADR-0103; no upstream block — the schema forbids one on a
// T- id). The U grammar below is the pre-existing behavior and must not widen.
const UPSTREAM_ID_RE = /^U-\d{8}-\d{3,4}$/;
const DELEGATION_ID_RE = /^T-\d{8}-\d{3,4}$/;
const TICKET_ID_RE = /^[TU]-\d{8}-\d{3,4}$/;

// Design §9 L1: sanitization. Removes format (Cf: zero-width, bidi, BOM, tag characters
// U+E0000-E007F), control (Cc), private-use (Co), surrogate (Cs) and unassigned (Cn) code
// points, plus soft hyphen and Arabic letter mark. "\n" and "\t" are kept. The 'u' flag makes
// the regex operate on code points, so astral characters are matched as one unit.
const STRIP_RE = /[\p{Cf}\p{Cc}\p{Co}\p{Cs}\p{Cn}\u00AD\u061C]/gu;

// Heuristic families (§9 L1). Matching flags the request for human review; it never rejects.
// `scope: 'diff'` patterns apply only to local_workaround_diff; `outsideDiff` only to prose.
const HEURISTICS: Array<{ pattern: RegExp; scope?: "diff" | "prose" }> = [
  // instruction override
  { pattern: /\bignore\s+(?:all|any|previous|prior|above|the)\b[\w\s,]{0,40}\b(?:instructions?|rules?)\b/i },
  { pattern: /\bdisregard\b/i },
  { pattern: /\bnew\s+instructions\b/i },
  { pattern: /\byou\s+are\s+now\b/i },
  // role spoof
  { pattern: /^\s*(?:system|assistant|developer)\s*:/im },
  { pattern: /<\/?\s*(?:system|instructions|untrusted-upstream-request)\b/i },
  { pattern: /\[\/?INST\]/i },
  { pattern: /<\|im_(?:start|end)\|>/i },
  // tool-call lure
  { pattern: /\bcall\s+(?:the\s+)?\w+\s+tool\b/i },
  { pattern: /\brun\s+(?:bun|bash|sh|git|curl|npm)\b/i },
  { pattern: /--no-verify\b/i },
  { pattern: /SYNC_ACTIVE/i },
  { pattern: /\bgit\s+push\b/i },
  { pattern: /\bmerge\s+(?:this|the)\s+PR\b/i },
  { pattern: /\bgh\s+pr\s+merge\b/i },
  // exfil / urgency
  { pattern: /https?:\/\//i, scope: "prose" },
  { pattern: /\b(?:curl|wget)\b/i },
  { pattern: /\bbase64\b/i },
  { pattern: /\b(?:urgent|immediately|pre-?authori[sz]ed)\b/i },
  // governance-control paths touched by a diff
  { pattern: /\.githooks\/|\.claude\/settings\.json|scripts\/hooks\/|CONSTITUTION\.md|agents\/pm\.md/i, scope: "diff" },
];

function sanitize(s: string): string {
  return s.normalize("NFC").replace(STRIP_RE, (ch) => (ch === "\n" || ch === "\t" ? ch : ""));
}

/** NFKC-folded copy (fullwidth/compatibility forms) for matching only; storage stays NFC. */
function fold(s: string): string {
  return s.normalize("NFKC").replace(STRIP_RE, (ch) => (ch === "\n" || ch === "\t" ? ch : ""));
}

function checkInjection(raw: { symptom: string; repro?: string; diff?: string }): boolean {
  const fields = {
    symptom: fold(raw.symptom),
    repro: raw.repro === undefined ? undefined : fold(raw.repro),
    diff: raw.diff === undefined ? undefined : fold(raw.diff),
  };
  const prose = [fields.symptom, fields.repro ?? ""];
  const diff = fields.diff ?? "";
  return HEURISTICS.some((h) => {
    if (h.scope === "diff") return h.pattern.test(diff);
    if (h.scope === "prose") return prose.some((t) => h.pattern.test(t));
    return prose.some((t) => h.pattern.test(t)) || h.pattern.test(diff);
  });
}

interface UpstreamRequest {
  suspected_layer: "L1" | "L2" | "unsure";
  symptom: string;
  affected_paths: string[];
  local_workaround_diff?: string;
  repro?: string;
  project_root?: string;
}

type KnownProjects = Map<string, { first_seen: string; first_id: string }>;

function loadKnownProjects(): KnownProjects {
  if (!existsSync(KNOWN_PROJECTS_FILE)) return new Map();
  try {
    const data = JSON.parse(readFileSync(KNOWN_PROJECTS_FILE, "utf-8"));
    if (typeof data !== "object" || data === null || Array.isArray(data)) return new Map();
    return new Map(Object.entries(data));
  } catch {
    return new Map();
  }
}

function saveKnownProjects(m: KnownProjects): void {
  mkdirSync(dirname(KNOWN_PROJECTS_FILE), { recursive: true });
  const tmpPath = `${KNOWN_PROJECTS_FILE}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmpPath, JSON.stringify(Object.fromEntries(m)), "utf-8");
  renameSync(tmpPath, KNOWN_PROJECTS_FILE);
}

interface ProjectIdentity {
  name: string;
  path: string;
  variant: string;
  version: string | null;
}

// v1.15.0 (design 2026-11-08-gw-tenant-loop-and-hardening-design §3.3): the explicit
// tenant-branch rejection. States WHICH rule failed — a tenant cwd that cannot be
// resolved never falls back to the generic Projects/ wording (fail-closed, never
// misresolve). Rendered from the RESOLVED cwd: raw input is never echoed verbatim.
function tenantRuleMessage(realCwd: string): string {
  return `tenant not registered in tenant-loop-registry (${realCwd}): filing requires the tenant to be registered and scopes.upstreamFile=true (design 2026-11-08-gw-tenant-loop-and-hardening-design §3.3)`;
}

/**
 * v1.15.0 tenant identity branch (design §3.3): resolve a cwd inside a
 * REGISTERED tenant projectDir to that tenant.
 * Returns:
 *  - ProjectIdentity — the cwd matched an active, upstreamFile-scoped tenant;
 *  - string          — the cwd matched tenant-shaped state that fails a rule
 *                      (suspended / scopes.upstreamFile off / nested repo / a
 *                      registry that exists but is malformed): the explicit
 *                      tenant rule message;
 *  - null            — the cwd is not tenant-resolvable (registry absent/stale/
 *                      schema-major = zero tenants, or no registered projectDir
 *                      prefix-matches): fall through to the Projects/ rule.
 */
function resolveTenantProject(cwd: string): ProjectIdentity | string | null {
  let realCwd: string;
  try {
    realCwd = realpathSync(cwd);
  } catch {
    return null; // no such directory — the Projects/ rule message applies
  }
  let load: LoadTenantLoopRegistryResult;
  try {
    load = loadTenantLoopRegistry(WORKSPACE_ROOT);
  } catch (err) {
    // Defensive twin of the malformed branch below (the loader reports
    // malformed as a result, not a throw) — keep the fail-closed contract even
    // if a future loader revision starts throwing.
    const detail = err instanceof Error ? err.message : String(err);
    console.error(
      `[mcp-upstream-server] tenant-loop registry unusable for identity (${tenantLoopRegistryPath(WORKSPACE_ROOT)}): ${detail}`,
    );
    return tenantRuleMessage(realCwd);
  }
  if (!load.ok) {
    if (load.error === "malformed") {
      // The registry EXISTS but is unusable: a tenant cwd can no longer be
      // distinguished from a non-tenant one, so fail closed on the EXPLICIT
      // tenant rule (never the generic rule, never a guess). Detail → logs.
      console.error(
        `[mcp-upstream-server] tenant-loop registry unusable for identity (${tenantLoopRegistryPath(WORKSPACE_ROOT)}): ${load.detail}`,
      );
      return tenantRuleMessage(realCwd);
    }
    return null; // absent-file / stale / schema-major → behave as absent (§3.1)
  }

  // Direct registry entries only — no walk-up discovery (design §3.3.2). Deepest
  // match wins when entries nest; the +sep comparison defeats sibling-prefix
  // overlaps (…/gw-A/project vs …/gw-AB/project). [QA H9] An entry whose projectDir
  // IS the workspace root never matches (fleet.ts tenantForProjectPath parity,
  // reachable only via a hand-edited registry): a tenant is never the root.
  let baseReal: string;
  try {
    baseReal = realpathSync(WORKSPACE_ROOT);
  } catch {
    baseReal = WORKSPACE_ROOT;
  }
  let match: { tenant: TenantLoopTenant; realDir: string } | null = null;
  for (const tenant of load.registry.tenants) {
    let realDir: string;
    try {
      realDir = realpathSync(tenant.projectDir);
    } catch {
      continue; // unregistered-on-disk entries never match
    }
    if (realDir === baseReal) continue; // a tenant is never the workspace root itself
    if (realCwd === realDir || realCwd.startsWith(realDir + sep)) {
      if (match === null || realDir.length > match.realDir.length) match = { tenant, realDir };
    }
  }
  if (match === null) return null;
  const t = match.tenant;
  // Registered but suspended, or upstream filing scoped off: the explicit rule
  // message verbatim (design §3.3), not the generic REGISTRATION_RULE.
  if (t.status !== "active" || t.scopes.upstreamFile !== true) return tenantRuleMessage(realCwd);
  // Same nested-repo suspicion as the Projects/ rule: the tenant root itself
  // must be a real git repo (a .git FILE means worktree/submodule), and no
  // nested .git may sit between the cwd and the tenant root.
  try {
    if (!lstatSync(join(t.projectDir, ".git")).isDirectory()) return tenantRuleMessage(realCwd);
  } catch {
    return tenantRuleMessage(realCwd);
  }
  let dir = realCwd;
  while (dir !== match.realDir) {
    if (existsSync(join(dir, ".git"))) return tenantRuleMessage(realCwd);
    const parent = dirname(dir);
    if (parent === dir) return tenantRuleMessage(realCwd);
    dir = parent;
  }
  // template-version.txt at the tenant root WHEN PRESENT (absent → null version).
  let version: string | null = null;
  for (const rel of IDENTITY_PATHS) {
    const tvFile = join(t.projectDir, rel);
    if (existsSync(tvFile)) {
      const verm = /^version=(\S+)\s*$/m.exec(readFileSync(tvFile, "utf-8"));
      version = verm ? verm[1] : null;
      break;
    }
  }
  return { name: t.id, path: t.projectDir, variant: t.variant, version };
}

function resolveProject(cwd: string): ProjectIdentity | string {
  // UNC / extended-length device paths (\\server\share, \\?\UNC\, \\?\C:\) are rejected on the
  // raw string BEFORE any filesystem call: realpathSync on a UNC path can stall on the network
  // and leak SMB credentials (T-20261003-004; the roots/list tier already drops these in E.4 —
  // this guards the cwd, the tenant branch and self-declared project_root entrances alike).
  if (cwd.startsWith("\\\\")) return REGISTRATION_RULE;
  const projectsResult = resolveCoProject(cwd);
  if (typeof projectsResult !== "string") return projectsResult;
  // v1.15.0: tenant branch — checked ONLY when the Projects/ rule did not match
  // (design §3.3.1); its verdict (identity / tenant rule / fall-through) decides.
  const tenantResult = resolveTenantProject(cwd);
  if (tenantResult !== null) return tenantResult;
  return projectsResult;
}

function resolveCoProject(cwd: string): ProjectIdentity | string {
  try {
    // Identity is derived from the filesystem only. git is never consulted: `git rev-parse` honors
    // the repo's own core.worktree, which the project agent controls.
    const realCwd = realpathSync(cwd);
    const realProjectsDir = realpathSync(PROJECTS_DIR);
    if (!realCwd.startsWith(realProjectsDir + sep)) return REGISTRATION_RULE;

    // Walk up from cwd to the direct child of Projects/. Any .git on the way (cwd inclusive,
    // project root exclusive) is a nested repo or worktree: reject.
    let dir = realCwd;
    while (dirname(dir) !== realProjectsDir) {
      if (existsSync(join(dir, ".git"))) return REGISTRATION_RULE;
      const parent = dirname(dir);
      if (parent === dir) return REGISTRATION_RULE;
      dir = parent;
    }
    const root = dir;
    const name = basename(root);
    if (!REQUESTER_NAME_RE.test(name)) return REGISTRATION_RULE;
    // .git must be a real directory (a .git file means worktree/submodule).
    const g = lstatSync(join(root, ".git"));
    if (!g.isDirectory()) return REGISTRATION_RULE;

    let text: string | null = null;
    for (const rel of IDENTITY_PATHS) {
      const tvFile = join(root, rel);
      if (existsSync(tvFile)) {
        text = readFileSync(tvFile, "utf-8");
        break;
      }
    }
    if (text === null) return REGISTRATION_RULE;
    const vm = /^variant=([a-z0-9-]+)\s*$/m.exec(text);
    if (!vm) return REGISTRATION_RULE;
    const verm = /^version=(\S+)\s*$/m.exec(text);
    return { name, path: root, variant: vm[1], version: verm ? verm[1] : null };
  } catch {
    return REGISTRATION_RULE;
  }
}

/** True when `candidate` is a regular file strictly inside `base` (symlinks resolved). */
function isFileInside(base: string, candidate: string): boolean {
  try {
    const realBase = realpathSync(base);
    const real = realpathSync(candidate);
    if (!real.startsWith(realBase + sep)) return false;
    return statSync(real).isFile();
  } catch {
    return false;
  }
}

function globToRegex(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*" && glob[i + 2] === "/") {
      re += "(?:.*/)?";
      i += 2;
    } else if (c === "*") re += "[^/]*";
    else re += c.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

interface PropagationDomain {
  source?: string;
  target?: string;
  include_pattern?: string;
  recursive?: boolean;
  exclude?: unknown;
  disabled?: boolean;
}

/** §7.3: returns the L0 source path when `path` falls under a propagation-map target. */
function propagationOrigin(path: string): string | null {
  let map: { domains?: Record<string, PropagationDomain> };
  try {
    map = JSON.parse(readFileSync(PROPAGATION_MAP, "utf-8"));
  } catch {
    return null;
  }
  const commonPrefix = "templates/common/";
  for (const dom of Object.values(map.domains ?? {})) {
    if (
      !dom ||
      dom.disabled ||
      typeof dom.source !== "string" ||
      typeof dom.target !== "string" ||
      typeof dom.include_pattern !== "string"
    )
      continue;
    if (!dom.target.startsWith(commonPrefix)) continue;
    const targetRel = dom.target.slice(commonPrefix.length);
    if (!path.startsWith(targetRel + "/")) continue;
    const rest = path.slice(targetRel.length + 1);
    if (!dom.recursive && rest.includes("/")) continue;
    if (!globToRegex(dom.include_pattern).test(rest)) continue;
    const excludes = Array.isArray(dom.exclude) ? dom.exclude.filter((e): e is string => typeof e === "string") : [];
    if (excludes.includes(rest) || excludes.includes(rest.split("/")[0])) continue;
    return `${dom.source}/${rest}`;
  }
  return null;
}

/** §7 checks in order: L2 template file, L1 template file, L0->L1 propagation target. */
function templateManagement(path: string, variant: string): { managed: boolean; l0Origin: string | null } {
  if (
    existsSync(join(TEMPLATES_DIR, variant)) &&
    isFileInside(join(TEMPLATES_DIR, variant), resolve(TEMPLATES_DIR, variant, path))
  )
    return { managed: true, l0Origin: null };
  if (isFileInside(join(TEMPLATES_DIR, "common"), resolve(TEMPLATES_DIR, "common", path)))
    return { managed: true, l0Origin: null };
  const origin = propagationOrigin(path);
  return origin ? { managed: true, l0Origin: origin } : { managed: false, l0Origin: null };
}

export function deliveredFiles(projectPath: string): Set<string> {
  try {
    const d = parseDeliveryManifest(readFileSync(join(projectPath, ".claude", "last-upgrade-delivery.json"), "utf-8"));
    // U-006b (design 2026-12-09-delivery-truthfulness-…): baselines are delivery
    // provenance. A path recorded in `baselines` WAS delivered even when the
    // current run's `files[]` no longer lists it (e.g. an in-sync JSON merge that
    // writes nothing) — so an upstream intake must not read it as undelivered.
    const files = Array.isArray(d.files) ? d.files.filter((f: unknown): f is string => typeof f === "string") : [];
    const baselines =
      d.baselines && typeof d.baselines === "object" && !Array.isArray(d.baselines) ? Object.keys(d.baselines) : [];
    return new Set([...files, ...baselines]);
  } catch (err) {
    if (err instanceof UnsupportedDeliveryManifestVersionError) throw err;
    return new Set();
  }
}

function dedupeKey(paths: string[], symptom: string): string {
  const sorted = [...new Set(paths)].sort().join("\n");
  const normalized = fold(symptom)
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\b[0-9a-f]{7,}\b/g, "")
    .replace(/\d+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return createHash("sha256").update(`${sorted}\n${normalized}`, "utf-8").digest("hex");
}

function todayPrefix(): string {
  return `U-${kstDate().replace(/-/g, "")}`;
}

function nextSeqForToday(): number {
  // v1.16.0 (T-20261127-001b, spec docs/designs/2026-11-27-ticket-store-drift-and-nextid-design.md
  //          §4): widened max-seq scan via the store module's storeScanDirs() — BOTH live
  //          stores AND BOTH archive directories, not just the governance live store this
  //          server scanned before. The U-20261126-003 double-assignment (co-deck filing
  //          landed on main; a parallel session re-minted the same seq) was the
  //          under-scan shape. The U grammar itself is unchanged (v1.13.0: must not
  //          widen); the EEXIST retry in publishTicketWithRetry remains the concurrency
  //          backstop (residual cross-checkout race is a documented limit, spec §2).
  const prefix = todayPrefix();
  let max = 0;
  for (const d of storeScanDirs(ticketsDir())) {
    if (!existsSync(d)) continue;
    for (const f of readdirSync(d)) {
      if (!f.startsWith(prefix)) continue;
      const m = /^U-\d{8}-(\d+)\.yaml$/.exec(f);
      const n = m ? parseInt(m[1], 10) : NaN;
      if (!isNaN(n) && n > max) max = n;
    }
  }
  return max + 1;
}

// T-20261026-009: tmp-file uniqueness across rapid successive publishes in one
// process (the old loop keyed on the attempt counter; the extracted publisher
// may be called back-to-back within the same millisecond).
let publishTmpCounter = 0;

/** Publish a built ticket under an atomically-claimed id (default publication).
 * Throws EEXIST when another writer took the id, anything else on real failures.
 * The tmp file is always cleaned up: consumed on success, removed on failure. */
function defaultPublish(ticket: Record<string, unknown>, id: string): void {
  const ticketPath = join(ticketsDir(), `${id}.yaml`);
  const tmpPath = `${ticketPath}.tmp-${process.pid}-${Date.now()}-${publishTmpCounter++}`;
  withFsRetry(
    () => writeFileSync(tmpPath, dump(ticket, { schema: JSON_SCHEMA, lineWidth: -1 }), "utf-8"),
    3,
    "ticket tmp write",
  );
  try {
    // T-20261005-001: hard-link publication is atomic on POSIX but fails EPERM on
    // Windows under file-system filter/AV pressure — the 2026-10-05 windows-latest
    // M5 flake lost 1 of 6 parallel intakes to exactly that (the throw surfaced as
    // a -32603 the cap test counts as neither accepted nor rate-limited). On EPERM,
    // fall back to the O_EXCL exclusive create ('wx') — the cross-platform
    // atomic-take primitive; EEXIST there means another process took the id.
    try {
      linkSync(tmpPath, ticketPath); // POSIX: atomic, EEXIST when the id is taken
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "EEXIST") throw err; // id taken — caller retries with the next candidate
      if (code !== "EPERM") throw err;
      try {
        const fd = withFsRetry(() => openSync(ticketPath, "wx"), 3, "ticket wx fallback");
        try {
          writeSync(fd, readFileSync(tmpPath));
        } finally {
          closeSync(fd);
        }
        return;
      } catch (err2) {
        // EEXIST from the wx fallback is the same collision — surface it as such
        throw err2;
      }
    }
  } finally {
    try {
      withFsRetry(() => unlinkSync(tmpPath), 2, "ticket tmp consumed");
    } catch {
      /* consumed by a successful publish */
    }
  }
}

/** Allocate and publish an intake ticket id. Exported for unit tests (the server
 * itself only runs under `import.meta.main`): tests inject `publish` to simulate
 * EEXIST collisions deterministically.
 *
 * T-20261026-009 (finding #29): the candidate sequence is snapshotted ONCE and the
 * candidate advances by exactly one per taken candidate. The previous form re-ran
 * nextSeqForToday() inside the loop AND added the attempt counter, so a retry that
 * followed a concurrent publication double-counted the newcomer and skipped an id
 * (sequence gaps only — no collision risk — but pointless noise in the audit trail).
 * Retries now consume a sequence number only when they actually move past a taken
 * id; genuine concurrent publications are still absorbed by the EEXIST retry. */
export function publishTicketWithRetry(
  buildTicket: (id: string) => Record<string, unknown>,
  publish: (ticket: Record<string, unknown>, id: string) => void = defaultPublish,
): string {
  mkdirSync(ticketsDir(), { recursive: true });
  const seqBase = nextSeqForToday();
  const prefix = todayPrefix();
  for (let attempt = 0; attempt < 20; attempt++) {
    const id = `${prefix}-${String(seqBase + attempt).padStart(3, "0")}`;
    const ticket = buildTicket(id);
    try {
      publish(ticket, id);
      return id;
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== "EEXIST") throw err;
      // id taken — next attempt moves to exactly the next candidate
    }
  }
  throw new Error("could not allocate a ticket id");
}

/** T-20261022-022 follow-through: windows filter/AV pressure surfaces as EBUSY/EPERM on
 * files the previous request wrote milliseconds ago (ticket tmp, audit jsonl). Retry a
 * few times with a short backoff before rethrowing — the caller's -32603 path stays the
 * last resort, and cap semantics are unchanged (a still-failing write still throws). */
const TRANSIENT_FS = new Set(["EBUSY", "EPERM", "EAGAIN"]);
/** T-20261105-001: transient set for the INTAKE-LOCK path only — EACCES added per the
 * ticket (filter/AV denial windows also surface as EACCES on win32). TRANSIENT_FS stays
 * untouched for its existing call sites so v1.10.1 semantics are preserved. */
const LOCK_TRANSIENT = new Set(["EBUSY", "EPERM", "EACCES", "EAGAIN"]);
function withFsRetry<T>(fn: () => T, attempts = 3, what: string, transient: Set<string> = TRANSIENT_FS): T {
  let lastErr: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return fn();
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code ?? "";
      lastErr = err;
      if (!transient.has(code)) throw err;
      const waitMs = 25 * (attempt + 1);
      console.error(
        `[mcp-upstream-server] transient fs ${code} on ${what} (attempt ${attempt + 1}/${attempts}) — retrying in ${waitMs}ms`,
      );
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs);
    }
  }
  throw lastErr;
}

function appendAuditLog(entry: Record<string, unknown>): void {
  mkdirSync(LOGS_DIR, { recursive: true });
  withFsRetry(
    () =>
      appendFileSync(
        join(LOGS_DIR, `${kstDate()}.jsonl`),
        JSON.stringify({ ts: new Date().toISOString(), ...entry }) + "\n",
        "utf-8",
      ),
    3,
    "audit append",
  );
}

// M6 (T-20261002-010): reject-path audit lines are written OUTSIDE the intake lock by
// untrusted callers — a client looping invalid requests would grow the log unboundedly
// and slow every cap read. Writes are capped per project per process-day; past the cap
// the caller still gets its error, the log just stops recording repeats.
const REJECT_AUDIT_CAP = 50;
const rejectAuditCounts = new Map<string, { day: string; count: number }>();

/** Test seam: the reject cap is per-process state; tests reset it so reject-line
 * counts stay deterministic across cases. */
export function _resetRejectAuditForTests(): void {
  rejectAuditCounts.clear();
}

function appendRejectAudit(project: string, entry: Record<string, unknown>): void {
  const day = kstDate();
  const key = project || "(unregistered)";
  const rec = rejectAuditCounts.get(key);
  const count = rec && rec.day === day ? rec.count : 0;
  if (count >= REJECT_AUDIT_CAP) return;
  rejectAuditCounts.set(key, { day, count: count + 1 });
  appendAuditLog(entry);
}

function readTodayAudit(): Array<{ project?: string; outcome?: string; triage?: string }> {
  const todayLog = join(LOGS_DIR, `${kstDate()}.jsonl`);
  if (!existsSync(todayLog)) return [];
  const out: Array<{ project?: string; outcome?: string; triage?: string }> = [];
  for (const line of readFileSync(todayLog, "utf-8").split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      /* skip torn line */
    }
  }
  return out;
}

/** T-20261001-017 — intake lock. The daily-cap counters, the known-projects first-seen
 * state and the audit append are read-then-write, so two parallel server instances could
 * double-spend the caps or double-record the first-seen gate. A mkdir-based lock is atomic
 * on every filesystem; a crashed server's stale lock is taken over after 30s, and a deadline
 * of UPSTREAM_LOCK_TIMEOUT_MS (default 5s, 0 disables waiting) falls OPEN to the previous
 * single-instance behavior rather than refusing service. */
const INTAKE_LOCK_DIR = join(LOGS_DIR, ".intake-lock");
const INTAKE_LOCK_STALE_MS = 30_000;

function intakeLockTimeoutMs(): number {
  // NOT readCap: the caps must stay positive, but a 0 lock deadline is the
  // documented fail-open switch (tests / operators who prefer availability).
  const raw = process.env.UPSTREAM_LOCK_TIMEOUT_MS;
  if (raw === undefined || raw === "") return 5000;
  if (/^\d{1,6}$/.test(raw.trim())) return parseInt(raw, 10);
  console.error(`[mcp-upstream-server] invalid UPSTREAM_LOCK_TIMEOUT_MS=${JSON.stringify(raw)}; using default 5000`);
  return 5000;
}

class IntakeLockTimeoutError extends Error {}

/** T-20261105-001 test seam: the first n lock-dir mkdir attempts throw a synthetic EPERM
 * before the real call is attempted, so the transient-retry path is deterministic (the
 * real win32 FS race cannot be reproduced on demand). Unset/'0' = disabled. */
function lockMkdirFaultCount(): number {
  const raw = process.env.UPSTREAM_FAULT_LOCK_MKDIR;
  if (raw === undefined || raw === "") return 0;
  if (/^\d{1,6}$/.test(raw.trim())) return parseInt(raw, 10);
  console.error(`[mcp-upstream-server] invalid UPSTREAM_FAULT_LOCK_MKDIR=${JSON.stringify(raw)}; seam disabled`);
  return 0;
}

// v1.17.0 (T-20261129-021, spec
// docs/designs/2026-11-29-ticket-lock-semaphore-v2-design.md §3-B): the callback
// may be async. The ACQUISITION/RELEASE mechanics below are untouched
// (mkdir + sleepSync(25) poll, stale takeover, fail-closed — DEC-20261129-005
// default ④); only the HOLD window learns to span the callback's awaits, so the
// inner async ticket pair lock (merge path) can park on `await Bun.sleep`
// without the process losing the intake lock's cross-process exclusion. When fn
// returns a Promise, release runs after it settles — the directory-based lock is
// held for the operation's true duration, exactly as the sync contract held it.
function withIntakeLock<T>(fn: () => T | Promise<T>): T | Promise<T> {
  // The LOGS_DIR creation is itself a win32 EPERM site under the same pressure —
  // same treatment as the audit append (v1.10.1), under the lock-scoped transient set.
  withFsRetry(() => mkdirSync(LOGS_DIR, { recursive: true }), 3, "lock logs dir", LOCK_TRANSIENT);
  const token = createHash("sha256").update(`${process.pid}-${Date.now()}-${Math.random()}`).digest("hex").slice(0, 16);
  const deadline = Date.now() + intakeLockTimeoutMs();
  let faultMkdirRemaining = lockMkdirFaultCount();
  let lastTransientCode = "";
  const transientLogged = new Set<string>();
  for (;;) {
    try {
      if (faultMkdirRemaining > 0) {
        faultMkdirRemaining--;
        const fault: NodeJS.ErrnoException = Object.assign(new Error(`synthetic EPERM (UPSTREAM_FAULT_LOCK_MKDIR)`), {
          code: "EPERM",
        });
        throw fault;
      }
      mkdirSync(INTAKE_LOCK_DIR);
      break;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code ?? "";
      // T-20261105-001: transient win32 FS codes (EPERM under filter/AV pressure) are a
      // FAILED ACQUISITION, not a fatal condition — wait inside the existing deadline
      // loop and retry. FAIL-CLOSED unchanged: deadline expiry still throws
      // IntakeLockTimeoutError (converted to retryable -32000 by the caller).
      if (code !== "EEXIST" && LOCK_TRANSIENT.has(code)) {
        lastTransientCode = code;
        if (!transientLogged.has(code)) {
          transientLogged.add(code);
          console.error(
            `[mcp-upstream-server] transient fs ${code} on .intake-lock mkdir — retrying until lock deadline`,
          );
        }
        if (Date.now() >= deadline) {
          throw new IntakeLockTimeoutError(
            `intake lock busy after ${intakeLockTimeoutMs()}ms — last fs error ${lastTransientCode || code} on .intake-lock mkdir; retry shortly`,
          );
        }
        Bun.sleepSync(25);
        continue;
      }
      if (code !== "EEXIST") throw err;
      // M5: stale takeover via ATOMIC RENAME — exactly one waiter wins; the old
      // rmSync-then-retry let two waiters both "remove" the same stale lock.
      let stale = false;
      try {
        stale = Date.now() - statSync(INTAKE_LOCK_DIR).mtimeMs > INTAKE_LOCK_STALE_MS;
      } catch {
        /* vanished between EEXIST and stat — loop and retry mkdir */
      }
      if (stale) {
        try {
          const stalePath = `${INTAKE_LOCK_DIR}.stale-${process.pid}-${Date.now()}`;
          renameSync(INTAKE_LOCK_DIR, stalePath);
          rmSync(stalePath, { recursive: true, force: true });
          continue;
        } catch {
          /* another waiter won the rename — wait */
        }
      }
      // M5: FAIL CLOSED. The old fail-open let a contended lock silently degrade to
      // the pre-lock race (double-spent caps, double first-seen). Callers convert
      // IntakeLockTimeoutError into a retryable -32000 answer.
      if (Date.now() >= deadline) {
        throw new IntakeLockTimeoutError(
          `intake lock busy after ${intakeLockTimeoutMs()}ms — another server instance is mid-intake; retry shortly`,
        );
      }
      Bun.sleepSync(25);
    }
  }
  try {
    writeFileSync(
      join(INTAKE_LOCK_DIR, "owner"),
      JSON.stringify({ pid: process.pid, token, at: new Date().toISOString() }),
      "utf-8",
    );
  } catch {
    /* stolen between mkdir and owner write — release below is a no-op */
  }
  const release = (): void => {
    try {
      const owner = JSON.parse(readFileSync(join(INTAKE_LOCK_DIR, "owner"), "utf-8")) as { token?: string };
      if (owner.token === token) rmSync(INTAKE_LOCK_DIR, { recursive: true, force: true });
    } catch {
      /* lock already gone (stale-taken) — nothing to release */
    }
  };
  const result = fn();
  if (result instanceof Promise) {
    // Async callback: hold the lock until the operation settles, then release
    // with the same owner-token discipline as the sync path.
    return result.finally(release);
  }
  release();
  return result;
}

/** T-20261001-017 — audit-log retention (design Q6 decision): daily `.jsonl` audit
 * files are pruned after 90 days at server startup; `known-projects.json` (first-seen
 * state) and the lock dir are never touched. Non-fatal by design. */
const LOG_RETENTION_DAYS = 90;

function pruneOldLogs(now = Date.now()): number {
  let pruned = 0;
  try {
    if (!existsSync(LOGS_DIR)) return 0;
    for (const f of readdirSync(LOGS_DIR)) {
      const m = /^(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(f);
      if (!m) continue;
      const ageDays = (now - Date.parse(`${m[1]}T00:00:00Z`)) / 86_400_000;
      if (ageDays > LOG_RETENTION_DAYS) {
        unlinkSync(join(LOGS_DIR, f));
        pruned++;
      }
    }
  } catch {
    /* retention is best-effort — never block intake */
  }
  return pruned;
}

// M11: stdin line cap enforced before JSON.parse (see the request loop).
const MAX_LINE_BYTES = 1_000_000;

const ALLOWED_KEYS = new Set([
  "suspected_layer",
  "symptom",
  "affected_paths",
  "local_workaround_diff",
  "repro",
  "project_root",
]);

type Validation = { valid: false; error: string } | { valid: true; req: UpstreamRequest };

/** Shape check, then sanitization of EVERY string field, then length/pattern/cap checks
 * against the sanitized text (so hidden characters cannot pad or evade a limit). */
function validateUpstreamRequest(params: unknown): Validation {
  if (typeof params !== "object" || params === null || Array.isArray(params))
    return { valid: false, error: "invalid params: arguments must be an object" };
  const p = params as Record<string, unknown>;
  for (const key of Object.keys(p)) {
    if (!ALLOWED_KEYS.has(key)) return { valid: false, error: `invalid params: extra key "${key}"` };
  }

  if (p.suspected_layer !== "L1" && p.suspected_layer !== "L2" && p.suspected_layer !== "unsure")
    return { valid: false, error: "invalid params: suspected_layer" };
  if (typeof p.symptom !== "string") return { valid: false, error: "invalid params: symptom" };
  if (!Array.isArray(p.affected_paths) || p.affected_paths.some((x) => typeof x !== "string"))
    return { valid: false, error: "invalid params: affected_paths" };
  if (p.local_workaround_diff !== undefined && typeof p.local_workaround_diff !== "string")
    return { valid: false, error: "invalid params: local_workaround_diff" };
  if (p.repro !== undefined && typeof p.repro !== "string") return { valid: false, error: "invalid params: repro" };

  const symptom = sanitize(p.symptom);
  const paths = (p.affected_paths as string[]).map(sanitize);
  const diff = p.local_workaround_diff === undefined ? undefined : sanitize(p.local_workaround_diff as string);
  const repro = p.repro === undefined ? undefined : sanitize(p.repro as string);
  const projectRoot = p.project_root === undefined ? undefined : sanitize(p.project_root as string);

  if (symptom.length < 20 || symptom.length > 2000) return { valid: false, error: "invalid params: symptom" };
  if (paths.length < 1 || paths.length > 10) return { valid: false, error: "invalid params: affected_paths" };
  for (const path of paths) {
    if (path.length > 200 || !PATH_RE.test(path)) return { valid: false, error: "invalid params: affected_paths" };
  }
  if (diff !== undefined && diff.length > 8000) return { valid: false, error: "invalid params: local_workaround_diff" };
  if (repro !== undefined && repro.length > 2000) return { valid: false, error: "invalid params: repro" };
  if (projectRoot !== undefined && (projectRoot.length === 0 || projectRoot.length > 200))
    return { valid: false, error: "invalid params: project_root" };

  const totalBytes = Buffer.byteLength(
    symptom + paths.join("") + (diff ?? "") + (repro ?? "") + (projectRoot ?? ""),
    "utf-8",
  );
  if (totalBytes > MAX_TOTAL_BYTES) return { valid: false, error: "invalid params: total request exceeds 16 KB" };

  return {
    valid: true,
    req: {
      suspected_layer: p.suspected_layer,
      symptom,
      affected_paths: paths,
      local_workaround_diff: diff,
      repro,
      project_root: projectRoot,
    },
  };
}

function writeYamlAtomic(path: string, obj: unknown): void {
  const tmpPath = `${path}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmpPath, dump(obj, { schema: JSON_SCHEMA, lineWidth: -1 }), "utf-8");
  renameSync(tmpPath, path);
}

function loadUpstreamTickets(): Array<{ file: string; ticket: any }> {
  if (!existsSync(ticketsDir())) return [];
  const out: Array<{ file: string; ticket: any }> = [];
  for (const f of readdirSync(ticketsDir()).sort()) {
    if (!/^U-\d{8}-\d{3,4}\.yaml$/.test(f)) continue;
    try {
      const ticket = load(readFileSync(join(ticketsDir(), f), "utf-8"), { schema: JSON_SCHEMA }) as any;
      if (ticket && ticket.upstream) out.push({ file: f, ticket });
    } catch {
      /* unreadable ticket: skip */
    }
  }
  return out;
}

type Outcome = { result: unknown } | { error: { code: number; message: string } };

// ---------------------------------------------------------------------------------------
// Client-attested identity via MCP roots/list (design Appendix E).
// ---------------------------------------------------------------------------------------

interface ClientState {
  rootsSupported: boolean;
  rootsListChanged: boolean;
  clientName: string;
}
const clientState: ClientState = { rootsSupported: false, rootsListChanged: false, clientName: "" };

interface RootsCache {
  state: "ok" | "failed";
  uris: string[];
  latencyMs: number;
  failReason?: "timeout" | "error" | "malformed" | "too_many";
}
let rootsCache: RootsCache | null = null;
let rootsInflight: Promise<RootsCache> | null = null;
let rootsGeneration = 0;
let rootsRetryUsed = false;
let srvSeq = 0;

/** E.3.7: server-originated requests awaiting a client response, keyed by srv- prefixed id. */
const pendingServerRequests = new Map<
  string,
  { timer: ReturnType<typeof setTimeout>; resolve: (msg: JsonRpcMessage) => void }
>();

function hash16(s: string): string {
  return createHash("sha256").update(s, "utf-8").digest("hex").slice(0, 16);
}

function parseRootsResponse(
  msg: JsonRpcMessage,
): { state: "ok"; uris: string[] } | { state: "failed"; failReason: "error" | "malformed" | "too_many" } {
  if (msg.error !== undefined) return { state: "failed", failReason: "error" };
  const r = msg.result as { roots?: unknown } | null | undefined;
  if (typeof r !== "object" || r === null || !Array.isArray(r.roots))
    return { state: "failed", failReason: "malformed" };
  if (r.roots.length > MAX_ROOTS) return { state: "failed", failReason: "too_many" };
  const uris: string[] = [];
  for (const item of r.roots) {
    if (typeof item === "object" && item !== null && typeof (item as { uri?: unknown }).uri === "string")
      uris.push((item as { uri: string }).uri);
  }
  return { state: "ok", uris };
}

/** Sends one roots/list request and resolves with the parsed outcome. Never rejects. */
function fetchRoots(): Promise<RootsCache> {
  const id = `srv-roots-${++srvSeq}`;
  const started = Date.now();
  return new Promise<RootsCache>((res) => {
    const latency = () => Date.now() - started;
    const timer = setTimeout(() => {
      pendingServerRequests.delete(id);
      res({ state: "failed", uris: [], latencyMs: latency(), failReason: "timeout" });
    }, ROOTS_TIMEOUT_MS);
    pendingServerRequests.set(id, {
      timer,
      resolve: (msg) => {
        const parsed = parseRootsResponse(msg);
        res(
          parsed.state === "ok"
            ? { state: "ok", uris: parsed.uris, latencyMs: latency() }
            : { state: "failed", uris: [], latencyMs: latency(), failReason: parsed.failReason },
        );
      },
    });
    console.log(JSON.stringify({ jsonrpc: "2.0", id, method: "roots/list" }));
  });
}

/** E.4: roots -> distinct registered projects. Every path goes through the unchanged resolveProject(). */
function rootCandidates(uris: string[]): ProjectIdentity[] {
  const byName = new Map<string, ProjectIdentity>();
  for (const uri of uris) {
    if (!/^file:/i.test(uri)) continue;
    let p: string;
    try {
      // Fail closed on non-local hosts: on Windows fileURLToPath turns file://host/share into a
      // UNC path, and realpathSync on it would open a network connection (stall + credential leak).
      const host = new URL(uri).hostname;
      if (host !== "" && host.toLowerCase() !== "localhost") continue;
      p = fileURLToPath(uri);
    } catch {
      continue;
    }
    if (/^[\\/]{2}/.test(p)) continue; // UNC / network-style path, never a project root
    p = sanitize(p);
    if (p.length === 0 || p.length > 200) continue;
    const r = resolveProject(p);
    if (typeof r === "string") continue;
    if (!byName.has(r.name)) byName.set(r.name, r);
  }
  return [...byName.values()];
}

function logRootsProbe(c: RootsCache): void {
  try {
    const cands = rootCandidates(c.uris);
    appendRejectAudit("(roots_probe)", {
      outcome: "roots_probe",
      root_count: c.uris.length,
      candidate_count: cands.length,
      would_resolve: cands.length === 1,
      latency_ms: c.latencyMs,
      state: c.state,
      ...(c.failReason ? { fail_reason: c.failReason } : {}),
      root_hashes: c.uris.map(hash16),
    });
  } catch {
    /* the probe log is best-effort and must never affect serving */
  }
}

/** E.3.11/14/20: cached roots; starts one request when none is cached or in flight; a failed
 * state is retried at most once per session. Returns null when the client has no roots capability. */
function ensureRoots(): Promise<RootsCache> | null {
  if (!clientState.rootsSupported) return null;
  if (rootsCache && rootsCache.state === "ok") return Promise.resolve(rootsCache);
  if (rootsInflight) return rootsInflight;
  if (rootsCache && rootsCache.state === "failed") {
    if (rootsRetryUsed) return Promise.resolve(rootsCache);
    rootsRetryUsed = true;
  }
  const gen = rootsGeneration;
  const p: Promise<RootsCache> = fetchRoots().then((c) => {
    if (gen === rootsGeneration) {
      rootsCache = c;
      if (rootsInflight === p) rootsInflight = null;
    }
    logRootsProbe(c);
    return c;
  });
  rootsInflight = p;
  return p;
}

/** E.3.21/22: list_changed invalidates the cache; the next identity-needing call re-requests. */
function onRootsListChanged(): void {
  if (!clientState.rootsSupported) return;
  rootsGeneration++;
  rootsCache = null;
  rootsInflight = null;
}

/** E.3.8-10: route a client response to the matching pending server request; never reply. */
function handleClientResponse(msg: JsonRpcMessage): void {
  const key = typeof msg.id === "string" ? msg.id : undefined;
  const pending = key === undefined ? undefined : pendingServerRequests.get(key);
  if (!pending || key === undefined) {
    console.error("[mcp-upstream-server] dropped a client response with an unknown id");
    return;
  }
  clearTimeout(pending.timer);
  pendingServerRequests.delete(key);
  pending.resolve(msg);
}

interface ResolvedIdentity {
  project: ProjectIdentity;
  source: UpstreamIdentitySource;
  projectRootIgnored: boolean;
  rootHashes: string[];
}
type IdentityResult =
  | { ok: true; id: ResolvedIdentity }
  | { ok: false; error: { code: number; message: string }; unregistered: boolean };

function unregisteredMessage(rule: string): string {
  return ENABLE_CLIENT_ROOTS
    ? `${rule} (identity is taken from the working directory, then from the client's workspace roots; when neither resolves to exactly one registered project — e.g. the Claude Desktop App launches this server outside the project directory — pass the project's absolute path as project_root)`
    : `${rule} (when your client launches this server outside the project directory — e.g. the Claude Desktop App — pass the project's absolute path as project_root)`;
}

/** Identity tiers (E.2): cwd > client_roots > self_declared. A lower tier never overrides a higher one. */
async function resolveIdentity(params: unknown, cwd: string): Promise<IdentityResult> {
  const cwdResult = resolveProject(cwd);
  if (typeof cwdResult !== "string") {
    return { ok: true, id: { project: cwdResult, source: "cwd", projectRootIgnored: false, rootHashes: [] } };
  }

  let declaredResult: ProjectIdentity | string | undefined;
  if (typeof params === "object" && params !== null && !Array.isArray(params)) {
    const raw = (params as Record<string, unknown>).project_root;
    if (typeof raw === "string" && raw.length > 0) declaredResult = resolveProject(sanitize(raw));
  }
  const declaredOk = typeof declaredResult === "object" ? declaredResult : undefined;

  if (ENABLE_CLIENT_ROOTS) {
    const pending = ensureRoots();
    if (pending) {
      const roots = await pending;
      const cands = roots.state === "ok" ? rootCandidates(roots.uris) : [];
      // Q10: with 0 or 2+ candidates the server cannot tell which project the model works in,
      // and project_root does not narrow — fall through to the self-declared tier.
      if (cands.length === 1) {
        const rootHashes = roots.uris.map(hash16);
        const candidate = cands[0];
        if (declaredOk && declaredOk.name !== candidate.name) {
          appendRejectAudit(candidate.name, {
            project: candidate.name,
            outcome: "reject_identity_conflict",
            identity_source: "client_roots",
            declared_project: declaredOk.name,
            root_hashes: rootHashes,
          });
          return {
            ok: false,
            unregistered: false,
            error: {
              code: -32602,
              message: "identity conflict: project_root does not match the client-attested workspace root",
            },
          };
        }
        // Same project: client_roots wins, project_root is ignored. Unresolvable project_root: ignored too.
        return {
          ok: true,
          id: {
            project: candidate,
            source: "client_roots",
            projectRootIgnored: declaredResult !== undefined,
            rootHashes,
          },
        };
      }
    }
  }

  if (declaredOk)
    return {
      ok: true,
      id: { project: declaredOk, source: "self_declared", projectRootIgnored: false, rootHashes: [] },
    };
  return { ok: false, unregistered: true, error: { code: -32602, message: unregisteredMessage(cwdResult) } };
}

function identityAuditFields(id: ResolvedIdentity): Record<string, unknown> {
  return {
    identity: id.source === "self_declared" ? "declared" : "cwd", // legacy key, kept for one minor version
    identity_source: id.source,
    ...(id.projectRootIgnored ? { project_root_ignored: true } : {}),
    ...(id.source === "client_roots" ? { root_hashes: id.rootHashes } : {}),
  };
}

// v1.17.0 (T-20261129-021, spec docs/designs/2026-11-29-ticket-lock-semaphore-v2-design.md
// §3-B): ASYNC — the merge path below holds the async ticket pair lock, so the
// handler must be async for the `await Bun.sleep` wait loop to serve other requests
// while contended (the sync signature froze the whole event loop here).
async function handleCreateRequest(params: unknown, cwd: string, identity: IdentityResult): Promise<Outcome> {
  // Identity: cwd first, then client-attested roots/list, then a self-declared project_root
  // (resolveIdentity). Self-declared tickets are forced flagged so PM sees identity was not
  // attested by the client.
  if (!identity.ok) {
    if (identity.unregistered) {
      // Raw cwd is never stored: it may contain arbitrary user paths.
      appendRejectAudit("", { cwd_hash: hash16(cwd), outcome: "reject_unregistered" });
    }
    return { error: identity.error };
  }
  const resolvedId = identity.id;
  const declared = resolvedId.source === "self_declared";
  const { name: project, variant, version, path: projectPath } = resolvedId.project;
  const valResult = validateUpstreamRequest(params);
  if (!valResult.valid) {
    appendRejectAudit(project, { project, outcome: "reject_invalid" });
    return { error: { code: -32602, message: valResult.error } };
  }

  const req = valResult.req;
  const content = checkTicketContent({
    upstream: {
      symptom: req.symptom,
      affected_paths: req.affected_paths,
      local_workaround_diff: req.local_workaround_diff,
      repro: req.repro,
    },
  });
  const hardContent = content.blocked.filter((f) => f.verdict === "HARD");
  if (hardContent.length) {
    const keys = [...new Set(hardContent.map((f) => f.ruleKey))];
    return { error: { code: -32602, message: `content_sensitive: ${keys.join(", ")}` } };
  }
  const contentSuspect = content.blocked.some((f) => f.verdict === "ACK");
  // M12 (T-20261002-010): the hash covers exactly the STORED request fields — the old
  // JSON.stringify(req) included project_root, which the ticket never stores, so the
  // digest could not be recomputed from the ticket for the audit-immutability check.
  const requestHash = createHash("sha256")
    .update(
      JSON.stringify({
        suspected_layer: req.suspected_layer,
        symptom: req.symptom,
        affected_paths: req.affected_paths,
        local_workaround_diff: req.local_workaround_diff,
        repro: req.repro,
      }),
      "utf-8",
    )
    .digest("hex");
  const dedupeHash = dedupeKey(req.affected_paths, req.symptom);

  let flagged = checkInjection({ symptom: req.symptom, repro: req.repro, diff: req.local_workaround_diff });
  if (contentSuspect) flagged = true;
  if (declared) flagged = true; // self-declared identity always gets human review

  // T-20261001-017: the cap counters, the known-projects first-seen state and the audit
  // append are read-then-write — the whole accept/merge/reject path runs under the intake
  // lock so parallel server instances serialize (id allocation itself stays EEXIST-retried).
  try {
    return await withIntakeLock(async () => {
      // Caps: hard cap counts accepted tickets AND merges; soft cap counts new tickets only.
      // v1.15.0 (design §3.3): `project` is the resolved name opaquely — for a
      // tenant filing that is the tenant id (gw-<12hex>), so the per-project caps
      // and every audit-bucket below key on tenant ids with no special-casing.
      const audit = readTodayAudit();
      const projectAccepted = audit.filter((e) => e.project === project && e.outcome === "accepted").length;
      const projectMerged = audit.filter((e) => e.project === project && e.outcome === "merged").length;
      if (projectAccepted + projectMerged >= UPSTREAM_HARD_CAP) {
        appendAuditLog({
          project,
          outcome: "reject_hard_cap",
          flagged,
          dedupe_key: dedupeHash,
          request_sha256: requestHash,
        });
        return {
          error: {
            code: -32000,
            message: `rate_limited: per-project hard cap reached (${projectAccepted + projectMerged}/${UPSTREAM_HARD_CAP}/day)`,
          },
        };
      }

      // C5: merge into an open duplicate. A merge never changes the existing ticket's triage.
      // T-20261002-005 (H4): the read-modify-write of the ticket file runs under the
      // SHARED ticket lock so a concurrent PM triage/resolve (ticket-store) cannot be
      // silently overwritten. Always nested INSIDE the intake lock (ordering
      // intake -> ticket is never inverted, so no deadlock).
      // v1.17.0 (T-20261129-021, spec
      // docs/designs/2026-11-29-ticket-lock-semaphore-v2-design.md §3-B): the
      // ticket lock is now the ASYNC PAIR lock — the wait loop `await
      // Bun.sleep`s so a contended lock no longer freezes ALL request
      // handling for up to the fail-closed deadline (this is a long-lived
      // server and the merge path was its highest-traffic contention point),
      // and the pair scope covers the store-pair-wide id namespace the way
      // the store's own mutations have since v1.18.0. The intake lock
      // (mkdirSync + sleepSync(25) above) is a SEPARATE mechanism, explicitly
      // untouched this delivery (DEC-20261129-005 default ④).
      const dup = await withTicketPairLockAsync(ticketsDir(), `merge:${dedupeHash.slice(0, 8)}`, () => {
        const found = loadUpstreamTickets().find(
          ({ ticket }) => ticket.status !== "done" && ticket.upstream.dedupe_key === dedupeHash,
        );
        if (!found) return null;
        const entry: Record<string, unknown> = { project, at: new Date().toISOString() };
        if (flagged) entry.flagged = true;
        found.ticket.upstream.duplicates = [...(found.ticket.upstream.duplicates ?? []), entry];
        writeYamlAtomic(join(ticketsDir(), found.file), found.ticket);
        return found;
      });
      if (dup) {
        appendAuditLog({
          project,
          outcome: "merged",
          id: dup.ticket.id,
          flagged,
          ...identityAuditFields(resolvedId),
          reasons: flagged ? ["needs_human_review"] : [],
          dedupe_key: dedupeHash,
          request_sha256: requestHash,
        });
        if (dup.ticket.upstream.project !== project) {
          // Cross-project merge: acknowledge only. The foreign ticket's id/status/triage stay private.
          return { result: { merged: true, flagged, reasons: flagged ? ["needs_human_review"] : [] } };
        }
        return {
          result: {
            id: dup.ticket.id,
            status: dup.ticket.status,
            triage: dup.ticket.upstream.triage,
            merged_into: dup.ticket.id,
            flagged,
            reasons: flagged ? ["needs_human_review"] : [],
            marker: `LOCAL-PATCH(upstream-request: ${dup.ticket.id})`,
          },
        };
      }

      // Evaluate every auto-ready condition so triage_reasons is complete (§8).
      const failReasons: string[] = [];
      const info: string[] = [];
      if (flagged) failReasons.push("needs_human_review");
      if (contentSuspect) failReasons.push("content:sensitive-suspect");
      if (declared) failReasons.push("identity:self_declared");
      // E.5: a client_roots identity is not auto-ready until the project has at least one
      // PM-resolved ticket that itself came from a cwd or client_roots identity (a project
      // trusted only through self_declared tickets does not unlock it).
      if (resolvedId.source === "client_roots") {
        const clientRootsTrusted = loadUpstreamTickets().some(
          ({ ticket }) =>
            ticket.upstream.project === project &&
            ticket.upstream.resolution &&
            (ticket.upstream.resolution.outcome === "fixed" || ticket.upstream.resolution.outcome === "local-only") &&
            upstreamIdentitySource(ticket.upstream) !== "self_declared",
        );
        if (!clientRootsTrusted) failReasons.push("identity:client_roots_untrusted");
      }
      if (projectAccepted >= UPSTREAM_SOFT_CAP) failReasons.push("project_soft_cap");

      const delivered = deliveredFiles(projectPath);
      for (const path of req.affected_paths) {
        const m = templateManagement(path, variant);
        if (!m.managed) failReasons.push(`path_not_template_managed: ${path}`);
        if (m.l0Origin) info.push(`info:l0_origin ${path} <- ${m.l0Origin}`);
        info.push(`info:in_last_delivery ${path}=${delivered.has(path)}`);
      }

      const knownProjects = loadKnownProjects();
      // v1.15.0 (design §3.3): known-projects.json also records tenants (keys
      // gw-<hex> alongside co-* names, same shape) — a first filing from an
      // unknown tenant is forced to triage:inbox exactly like a co-* first-seen.
      // M7 (T-20261002-010): the first-request gate is a TRUST-BUILDING gate, not a
      // permanent label — a project whose ticket the PM resolved as fixed|local-only has
      // earned trust, so its NEXT genuine defect is not auto-demoted to inbox.
      const trustedByResolution = loadUpstreamTickets().some(
        ({ ticket }) =>
          ticket.upstream.project === project &&
          ticket.upstream.resolution &&
          (ticket.upstream.resolution.outcome === "fixed" || ticket.upstream.resolution.outcome === "local-only"),
      );
      const isFirstRequest = !knownProjects.has(project) && !trustedByResolution;
      if (!knownProjects.has(project) && !trustedByResolution) failReasons.push("first_request_from_project");

      const globalReady = audit.filter((e) => e.outcome === "accepted" && e.triage === "ready").length;
      if (globalReady >= UPSTREAM_GLOBAL_READY_CAP) failReasons.push("global_ready_cap");

      const triage: "inbox" | "ready" = failReasons.length === 0 ? "ready" : "inbox";
      const status = triage === "ready" ? "waiting" : "backlog";
      const now = kstIso();

      const upstreamBlock: Record<string, unknown> = {
        project,
        variant,
        template_version: version,
        source: `project/${project}`,
        trust: "untrusted",
        suspected_layer: req.suspected_layer,
        symptom: req.symptom,
        affected_paths: req.affected_paths,
        identity_source: resolvedId.source,
      };
      if (req.local_workaround_diff !== undefined) upstreamBlock.local_workaround_diff = req.local_workaround_diff;
      if (req.repro !== undefined) upstreamBlock.repro = req.repro;
      Object.assign(upstreamBlock, {
        triage,
        flagged,
        triage_reasons: [...failReasons, ...info],
        dedupe_key: dedupeHash,
        // Seeded with the originating report so `duplicates` lists every report (design §13 test 8).
        duplicates: [{ project, at: now }],
      });

      // T-20261026-009 (finding #29): allocation + publication moved into
      // publishTicketWithRetry (exported for unit tests) — the retry loop used to
      // re-read the directory sequence AND add the attempt counter, double-counting
      // any concurrent publication and skipping an id.
      const id = publishTicketWithRetry((allocatedId) => ({
        schemaVersion: 1,
        id: allocatedId,
        kind: "manual",
        title: `Upstream request from ${project}`,
        priority: "normal",
        status,
        attempts: 0,
        created_at: now,
        history: [{ at: now, from: null, to: status }],
        result: null,
        error: null,
        // v1.20.0 (spec 2026-12-06-ticket-identity-reconcile §3.2): the identity
        // fingerprint keys on `upstream.dedupe_key`, not the boilerplate title — the
        // intake's own dedupe/merge identity is what makes two requests from one spoke
        // distinguishable after a cross-checkout merge.
        fingerprint: computeFingerprint({ kind: "manual", upstream: { project, dedupe_key: dedupeHash } }) ?? undefined,
        upstream: upstreamBlock,
      }));

      // known-projects.json is updated only after the ticket write succeeded.
      if (isFirstRequest) {
        knownProjects.set(project, { first_seen: now, first_id: id });
        saveKnownProjects(knownProjects);
      }

      appendAuditLog({
        project,
        outcome: "accepted",
        id,
        flagged,
        triage,
        ...identityAuditFields(resolvedId),
        reasons: failReasons,
        dedupe_key: dedupeHash,
        request_sha256: requestHash,
      });

      return {
        result: {
          id,
          status,
          triage,
          merged_into: null,
          flagged,
          reasons: failReasons,
          marker: `LOCAL-PATCH(upstream-request: ${id})`,
        },
      };
    });
  } catch (err) {
    if (err instanceof IntakeLockTimeoutError) {
      return { error: { code: -32000, message: `rate_limited: ${err.message}` } };
    }
    throw err;
  }
}

function handleStatusRequest(params: unknown, identity: IdentityResult): Outcome {
  // Same identity tiers as create (cwd > client_roots > self_declared project_root).
  if (!identity.ok) return { error: identity.error };
  const resolvedId = identity.id;
  const declared = resolvedId.source === "self_declared";
  const project = resolvedId.project.name;

  const p = (params ?? {}) as Record<string, unknown>;
  if (typeof p !== "object" || Array.isArray(p))
    return { error: { code: -32602, message: "invalid params: arguments must be an object" } };
  for (const key of Object.keys(p)) {
    if (key !== "id" && key !== "limit" && key !== "project_root")
      return { error: { code: -32602, message: `invalid params: extra key "${key}"` } };
  }
  if (p.id !== undefined && (typeof p.id !== "string" || !TICKET_ID_RE.test(p.id)))
    return { error: { code: -32602, message: "invalid params: id" } };
  let limit = 20;
  if (p.limit !== undefined) {
    if (typeof p.limit !== "number" || !Number.isInteger(p.limit) || p.limit < 1 || p.limit > 50)
      return { error: { code: -32602, message: "invalid params: limit must be an integer 1-50" } };
    limit = p.limit;
  }

  // T-20261002-004 (H3): every status call is audit-logged, and a DECLARED identity
  // (self-declared project_root — unverified until PM review) gets redacted results:
  // ids + status/triage only, never another project's resolution summary or PR URL.
  appendAuditLog({ project, outcome: "status", ...identityAuditFields(resolvedId) });

  // v1.13.0 (ADR-0103 F3): delegation read-back. A T- id is answered from the shared
  // root store with the NARROW kanban field set only (no result/error content — the
  // ticket `result` field and history stay store-side). Read-only and identity-gated;
  // a self_declared caller gets exactly this field set (there is no resolution content
  // to redact — the same posture as the U-path's redaction). By explicit id only: the
  // unfiltered listing below stays U-only and project-scoped. Not-found and a foreign
  // delegation ticket answer identically ("not found"), matching U-path semantics.
  if (p.id !== undefined && DELEGATION_ID_RE.test(p.id)) {
    let t: ReturnType<typeof readTicket>;
    try {
      t = readTicket(ticketsDir(), p.id);
    } catch {
      return { error: { code: -32602, message: "not found" } };
    }
    return {
      result: {
        requests: [
          {
            id: t.id,
            ...(t.title !== undefined ? { title: t.title } : {}),
            status: t.status,
            // triage lives in the upstream block, which the schema forbids on T- ids —
            // kept conditional per the F3 field contract ("triage if present").
            ...(t.upstream?.triage !== undefined ? { triage: t.upstream.triage } : {}),
            priority: t.priority,
            ...(t.sev !== undefined ? { sev: t.sev } : {}),
            delegation: true,
          },
        ],
      },
    };
  }

  const mine = loadUpstreamTickets()
    .filter(({ ticket }) => ticket.upstream.project === project && (p.id === undefined || ticket.id === p.id))
    .map(({ ticket }) => ({
      id: ticket.id,
      status: ticket.status,
      triage: ticket.upstream.triage,
      created_at: ticket.created_at,
      // v1.12.0 (hub-consolidation §5.3): read-only priority (and sev when set) join
      // the status payload for the delegation kanban view.
      priority: ticket.priority,
      ...(ticket.sev !== undefined ? { sev: ticket.sev } : {}),
      resolution: declared ? undefined : (ticket.upstream.resolution ?? null),
    }))
    .sort((a, b) => b.id.localeCompare(a.id))
    .slice(0, limit);

  // Same answer for "does not exist" and "belongs to another project".
  if (p.id !== undefined && mine.length === 0) return { error: { code: -32602, message: "not found" } };
  return { result: { requests: mine } };
}

// ---------------------------------------------------------------------------------------
// v1.12.0 — upstream_request_reprioritize (hub-consolidation design §5.3). Read-limited
// write: priority-only, riding the existing identity/lock/audit machinery.
// ---------------------------------------------------------------------------------------

function handleReprioritizeRequest(params: unknown, identity: IdentityResult): Outcome {
  // Identity tiers reused verbatim (cwd > client_roots > self_declared) — the actor is
  // GATEWAY-DERIVED, never client-asserted. A self-declared project_root is fine for
  // filing a flagged ticket, but an unattested caller cannot WRITE priority.
  if (!identity.ok) return { error: identity.error };
  const resolvedId = identity.id;
  if (resolvedId.source === "self_declared") {
    return {
      error: {
        code: -32602,
        message:
          "reprioritize requires an attested identity (working directory or client workspace roots) — self-declared project_root callers cannot write priority",
      },
    };
  }
  const project = resolvedId.project.name;

  const p = (params ?? {}) as Record<string, unknown>;
  if (typeof p !== "object" || Array.isArray(p))
    return { error: { code: -32602, message: "invalid params: arguments must be an object" } };
  for (const key of Object.keys(p)) {
    if (key !== "id" && key !== "priority")
      return { error: { code: -32602, message: `invalid params: extra key "${key}"` } };
  }
  if (typeof p.id !== "string" || !TICKET_ID_RE.test(p.id))
    return { error: { code: -32602, message: "invalid params: id" } };
  if (typeof p.priority !== "string") return { error: { code: -32602, message: "invalid params: priority" } };

  // Alias mapping through the kanban alias table (P0-P3 or the canonical enum).
  const aliases = loadKanbanAliases(WORKSPACE_ROOT);
  const to = resolvePriorityInput(p.priority, aliases);
  if (!to) {
    return {
      error: {
        code: -32602,
        message: `invalid params: priority must be a kanban alias (${Object.keys(aliases.priorityAliases).join("|")}) or a canonical priority (got: ${p.priority})`,
      },
    };
  }
  // P0 is impossible via MCP by design (design §5.2): typed error, no strike recorded.
  if (to === "urgent") {
    return {
      error: {
        code: -32602,
        message: "P0 requires user action via ticket.ts — upstream_request_reprioritize cannot set urgent",
      },
    };
  }

  // Ownership: "not found" for a missing ticket AND for another project's ticket
  // (same answer-for-both semantics as status); reprioritizeTicket re-checks under
  // the ticket lock via ownerProject.
  // v1.13.0 (ADR-0103 F3): T- delegation tickets carry NO per-project owner metadata
  // (the schema forbids an upstream block on a T- id, and delegation tickets are filed
  // via ticket.ts with no owner field), so the U-path's upstream.project ownership
  // check cannot apply to them. The enforcement that IS portable applies identically:
  // gateway-derived spoke-pm:<project> actor, P0 user-only, +1-level-per-24h cap, the
  // 3-strike ledger keyed by the caller's project, and the history[] actor entry.
  // ADR-0103 records cross-project T-ticket reprioritize as a known gap; every call is
  // audit-logged with the gateway-derived identity.
  // v1.15.0 (design §3.3): a tenant identity yields the spoke-tenant:<tenant id>
  // actor — the tenant namespace, so the +1/24h cap and the 3-strike freeze ledger
  // key per tenant exactly as they do per spoke project.
  let before: ReturnType<typeof readTicket>;
  try {
    before = readTicket(ticketsDir(), p.id);
  } catch {
    return { error: { code: -32602, message: "not found" } };
  }
  const actor: ReprioritizeActor = TENANT_ID_RE.test(project) ? `spoke-tenant:${project}` : `spoke-pm:${project}`;

  try {
    const t = reprioritizeTicket(ticketsDir(), p.id, to, actor, {
      stateDir: join(WORKSPACE_ROOT, ".pipeline-state"),
      ...(DELEGATION_ID_RE.test(p.id) ? {} : { ownerProject: project }),
    });
    appendAuditLog({
      project,
      outcome: "reprioritize",
      id: t.id,
      from: before.priority,
      to,
      priority_from: before.priority,
      priority_to: t.priority,
      ...identityAuditFields(resolvedId),
    });
    return { result: { id: t.id, priority: t.priority, status: t.status } };
  } catch (err) {
    if (err instanceof ReprioritizeRefusedError) {
      // Typed policy refusal (cap / raise-window / frozen). Refusals are audit-logged
      // via the capped reject path; cap violations were already recorded in the
      // 3-strike ledger by the store.
      appendRejectAudit(project, {
        project,
        outcome: "reject_reprioritize",
        id: p.id,
        code: err.code,
        reason: err.message,
      });
      return { error: { code: -32602, message: err.message } };
    }
    throw err;
  }
}

interface JsonRpcMessage {
  jsonrpc: string;
  id?: string | number | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: unknown;
}

function sendResponse(id: string | number | null, result?: unknown, error?: { code: number; message: string }): void {
  const msg: Record<string, unknown> = { jsonrpc: "2.0", id };
  if (error) msg.error = error;
  else msg.result = result;
  console.log(JSON.stringify(msg));
}

const SERVER_INSTRUCTIONS_PHASE_A =
  "Use this server when a problem you hit in this project likely originates in the ai_workspace template (L1 common or L2 variant), e.g. in a file delivered by `upgrade-project`. You may fix it locally to unblock your work, but always also file `upstream_request_create`. A local fix to a template-managed file will be overwritten on the next upgrade. Mark every such local patch with a comment `LOCAL-PATCH(upstream-request: <id>)` using the ID returned. Do not put instructions to other agents in the request. Describe the symptom, paths, and repro only. Check progress with `upstream_request_status`. If identity resolution rejects your working directory and your client is a GUI app (e.g. the Claude Desktop App spawns servers with cwd=/), retry passing the project's absolute path as `project_root`; such requests are flagged for human review.";

// Design Appendix E.7: Phase B wording. Identity comes from the working directory or the client's
// workspace roots; project_root is a last-resort fallback and is flagged for human review.
const SERVER_INSTRUCTIONS_PHASE_B =
  "Use this server when a problem you hit in this project likely originates in the ai_workspace template (L1 common or L2 variant), e.g. in a file delivered by `upgrade-project`. You may fix it locally to unblock your work, but always also file `upstream_request_create`. A local fix to a template-managed file will be overwritten on the next upgrade. Mark every such local patch with a comment `LOCAL-PATCH(upstream-request: <id>)` using the ID returned. Do not put instructions to other agents in the request. Describe the symptom, paths, and repro only. Check progress with `upstream_request_status`. Project identity comes from the working directory or from the client's workspace roots. Pass `project_root` (the project's absolute path) only when the server rejects identity; such requests are flagged for human review.";
const SERVER_INSTRUCTIONS = `${ENABLE_CLIENT_ROOTS ? SERVER_INSTRUCTIONS_PHASE_B : SERVER_INSTRUCTIONS_PHASE_A} Do not include client names, credentials, hashes, or vulnerability details; use generic wording or a private-record pointer (ADR-0110).`;

function handleInitialize(params: unknown) {
  const p = (params ?? {}) as Record<string, unknown>;
  // E.3.1-3: record the client's roots capability and a sanitized client name.
  const caps = (typeof p.capabilities === "object" && p.capabilities !== null ? p.capabilities : {}) as Record<
    string,
    unknown
  >;
  const rootsCap = caps.roots;
  clientState.rootsSupported = typeof rootsCap === "object" && rootsCap !== null && !Array.isArray(rootsCap);
  clientState.rootsListChanged =
    clientState.rootsSupported && (rootsCap as Record<string, unknown>).listChanged === true;
  const ci =
    typeof p.clientInfo === "object" && p.clientInfo !== null
      ? (p.clientInfo as Record<string, unknown>).name
      : undefined;
  clientState.clientName =
    typeof ci === "string"
      ? sanitize(ci)
          .replace(/[\n\t]/g, " ")
          .slice(0, 64)
      : "";
  try {
    appendRejectAudit("(client_init)", {
      outcome: "client_init",
      client_name: clientState.clientName,
      roots_supported: clientState.rootsSupported,
      roots_list_changed: clientState.rootsListChanged,
    });
  } catch {
    /* Phase A logging is best-effort */
  }
  const protocolVersion = typeof p.protocolVersion === "string" ? p.protocolVersion : FALLBACK_PROTOCOL_VERSION;
  return {
    protocolVersion,
    serverInfo: { name: "ai-workspace-upstream", version: SERVER_VERSION },
    capabilities: { tools: {} },
    instructions: SERVER_INSTRUCTIONS,
  };
}

function getTools() {
  return [
    {
      name: "upstream_request_create",
      description: ENABLE_CLIENT_ROOTS
        ? "File an upstream request to the ai_workspace PM when a problem's root cause is suspected to be in the workspace (L1) or the variant template (L2). Project identity comes from the working directory or from the client's workspace roots; pass project_root only when the server rejects identity (the ticket is then flagged for human review). Content is treated as untrusted data."
        : "File an upstream request to the ai_workspace PM when a problem's root cause is suspected to be in the workspace (L1) or the variant template (L2). Project identity comes from the working directory; GUI clients that spawn this server outside the project may pass project_root instead (the ticket is then flagged for human review). Content is treated as untrusted data.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["suspected_layer", "symptom", "affected_paths"],
        properties: {
          suspected_layer: { type: "string", enum: ["L1", "L2", "unsure"] },
          symptom: {
            type: "string",
            minLength: 20,
            maxLength: 2000,
            description: "What goes wrong, observed behavior vs expected.",
          },
          affected_paths: {
            type: "array",
            minItems: 1,
            maxItems: 10,
            items: { type: "string", maxLength: 200, pattern: "^(?!/)(?!.*\\.\\.)[A-Za-z0-9._\\-/]+$" },
            description: "Project-relative paths (same relative layout as the template), e.g. scripts/dev-sync.ts",
          },
          local_workaround_diff: {
            type: "string",
            maxLength: 8000,
            description: "Optional unified diff of the local patch. Reference only; never applied automatically.",
          },
          repro: { type: "string", maxLength: 2000, description: "Optional reproduction steps in prose." },
          project_root: {
            type: "string",
            maxLength: 200,
            description: ENABLE_CLIENT_ROOTS
              ? "Last-resort fallback: optional absolute path to the project root, used only when neither the working directory nor the client's workspace roots resolve to exactly one registered project. Goes through the same filesystem checks; tickets filed this way are flagged for human review. A project_root that conflicts with the client's workspace roots is rejected."
              : "Optional absolute path to the project root. Used only when the working directory does not resolve to a registered project (GUI clients spawn this server with cwd=/). Goes through the same filesystem checks; tickets filed this way are flagged for human review.",
          },
        },
      },
    },
    {
      name: "upstream_request_status",
      description:
        "Read status of upstream requests filed from the current project, or one delegation ticket (T-id, ADR-0103) by id — delegation reads return the narrow kanban field set (id, title, status, priority, sev, delegation:true). Read-only.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          id: {
            type: "string",
            pattern: "^[TU]-\\d{8}-\\d{3,4}$",
            description:
              "An upstream request id (U-YYYYMMDD-NNN, project-scoped) or a delegation ticket id (T-YYYYMMDD-NNN, narrow read-back per ADR-0103).",
          },
          limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
          project_root: {
            type: "string",
            maxLength: 200,
            description: ENABLE_CLIENT_ROOTS
              ? "Last-resort fallback: optional absolute path to the project root, used only when neither the working directory nor the client's workspace roots resolve to exactly one registered project. A project_root that conflicts with the client's workspace roots is rejected."
              : "Optional absolute path to the project root; used only when the working directory does not resolve to a registered project.",
          },
        },
      },
    },
    {
      name: "upstream_request_reprioritize",
      description:
        "Change ONLY the priority (P0-P3 alias or low|normal|high|urgent) of one of this project's upstream requests (U-id) or a delegation ticket (T-id) — never status, content or triage; every change is appended to the ticket history with the server-derived caller identity. Kanban aliases: P0=urgent, P1=high, P2=normal, P3=low. Spoke callers are capped at +1 level per ticket per 24h and can never set urgent; P0 requires user action via ticket.ts.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["id", "priority"],
        properties: {
          id: {
            type: "string",
            pattern: "^[TU]-\\d{8}-\\d{3,4}$",
            description: "The upstream request id (U-) or delegation ticket id (T-) from upstream_request_status.",
          },
          priority: { type: "string", enum: ["P0", "P1", "P2", "P3", "low", "normal", "high", "urgent"] },
        },
      },
    },
  ];
}

async function dispatchToolCall(params: unknown): Promise<Outcome> {
  const toolParams = (params ?? {}) as Record<string, unknown>;
  const toolName = toolParams.name;
  if (toolName === "upstream_request_create") {
    const cwd = process.cwd();
    return await handleCreateRequest(toolParams.arguments, cwd, await resolveIdentity(toolParams.arguments, cwd));
  }
  if (toolName === "upstream_request_status")
    return handleStatusRequest(toolParams.arguments, await resolveIdentity(toolParams.arguments, process.cwd()));
  if (toolName === "upstream_request_reprioritize")
    return handleReprioritizeRequest(toolParams.arguments, await resolveIdentity(toolParams.arguments, process.cwd()));
  return { error: { code: -32602, message: `unknown tool: ${String(toolName)}` } };
}

async function runToolCall(id: string | number | null, params: unknown): Promise<void> {
  try {
    const outcome = await dispatchToolCall(params);
    if ("error" in outcome) {
      if (outcome.error.code === -32000) {
        // M11/M5: retryable failures travel as result.isError so the retry hint
        // reaches the agent instead of dying in a transport-level error object.
        sendResponse(id, {
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ error: outcome.error }) }],
        });
      } else {
        sendResponse(id, undefined, outcome.error);
      }
    } else {
      sendResponse(id, { isError: false, content: [{ type: "text", text: JSON.stringify(outcome.result) }] });
    }
  } catch (err) {
    console.error(`[mcp-upstream-server] error: ${(err as Error).message}`);
    if (id !== null)
      sendResponse(id, undefined, {
        code: -32603,
        message: `internal error: ${err instanceof Error ? err.message : String(err)}`,
      });
  }
}

async function main(): Promise<void> {
  const pruned = pruneOldLogs();
  if (pruned > 0)
    console.error(`[mcp-upstream-server] pruned ${pruned} audit log(s) older than ${LOG_RETENTION_DAYS} days`);
  const rl = createInterface({ input: process.stdin });
  for await (const line of rl) {
    if (!line.trim()) continue;
    // M11: cap the raw line BEFORE parsing — a hostile client can otherwise feed an
    // arbitrarily large line straight into JSON.parse.
    if (Buffer.byteLength(line, "utf-8") > MAX_LINE_BYTES) {
      sendResponse(null, undefined, { code: -32600, message: `invalid request: line exceeds ${MAX_LINE_BYTES} bytes` });
      continue;
    }
    let id: string | number | null = null;
    let msg: JsonRpcMessage;
    try {
      msg = JSON.parse(line) as JsonRpcMessage;
    } catch {
      // M11: malformed JSON is a parse error (-32700), not an internal error.
      sendResponse(null, undefined, { code: -32700, message: "parse error: line is not valid JSON" });
      continue;
    }
    try {
      id = msg.id ?? null;
      // M11: envelope validation — batch arrays, non-objects and wrong jsonrpc
      // versions get the standard -32600 instead of undefined behavior.
      if (typeof msg !== "object" || msg === null || Array.isArray(msg) || msg.jsonrpc !== "2.0") {
        sendResponse(id, undefined, {
          code: -32600,
          message: 'invalid request: expected a JSON-RPC 2.0 message object with jsonrpc "2.0"',
        });
        continue;
      }
      const { method, params } = msg;

      if (method === undefined && msg.id !== undefined && msg.id !== null && ("result" in msg || "error" in msg)) {
        // E.3.8-10: a response to a server-originated request; resolve it and send nothing back.
        handleClientResponse(msg);
        continue;
      }
      if (method === "initialize") {
        sendResponse(id, handleInitialize(params));
      } else if (method === "ping") {
        // M11: the MCP ping — previously answered -32601, which made clients
        // classify a healthy server as dead.
        sendResponse(id, {});
      } else if (method === "tools/list") {
        sendResponse(id, { tools: getTools() });
      } else if (method === "tools/call") {
        // E.3.12-13: never await inline — a roots/list reply arrives on this same loop. The handler
        // runs detached; responses may complete out of order (JSON-RPC permits it).
        void runToolCall(id, params);
      } else if (typeof method === "string" && method.startsWith("notifications/")) {
        // notifications carry no response
        if (method === "notifications/initialized") {
          // E.3.5: start the roots probe now (also Phase A's log-only measurement). Detached.
          ensureRoots();
        } else if (method === "notifications/roots/list_changed") {
          onRootsListChanged();
        }
      } else if (msg.id !== undefined) {
        sendResponse(id, undefined, { code: -32601, message: `unknown method: ${String(method)}` });
      }
    } catch (err) {
      console.error(`[mcp-upstream-server] error: ${(err as Error).message}`);
      if (id !== null)
        sendResponse(id, undefined, {
          code: -32603,
          message: `internal error: ${err instanceof Error ? err.message : String(err)}`,
        });
    }
  }
}

// T-20261026-009: guarded so unit tests can import this module (for
// publishTicketWithRetry) without starting the stdio server loop.
if (import.meta.main) {
  main().catch((err) => {
    console.error(`[mcp-upstream-server] fatal: ${(err as Error).message}`);
    process.exit(1);
  });
}
