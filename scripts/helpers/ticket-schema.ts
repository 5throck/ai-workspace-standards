#!/usr/bin/env bun
// @version 1.18.0
// v1.18.0 (2026-12-06, spec docs/designs/2026-12-06-spoke-delegation-improvement-gate-design.md
//          §4.1/§4.4): optional `delegation` block — the requesting project of a
//          delegation ticket plus its `change_request` sub-block, the
//          independent approval state machine (CR_STATES, riding BESIDE the
//          ticket status chain like an action entry), its `security_review` /
//          `approval` / `rejection` records, and the payload hash that binds
//          the approved words and paths. Additive-optional (the v1.10.0 sev /
//          v1.11.0 hub / v1.13.0 description tolerance precedent): absent on
//          every pre-existing ticket, validated when present, no migration, so
//          CURRENT_SCHEMA_VERSION stays 1. Hub-identity validation is NOT
//          here — it is write-time only (seven live governance tickets carry
//          non-hub `hub:` values and must keep reading). QA M-2 / L-1:
//          payloadSha256() binds requesting_project as well as the scope words
//          and paths (a re-pointed requester re-hashes and forces a new
//          review), and validateDelegation refuses requesting_project === hub
//          (a spoke never delegates to itself; the CLI already refused it at
//          create).
// v1.17.0 (2026-12-06, DEC-20261206-03): the ticket.description cap is raised
//           from 2000 to 3500 chars (multi-paragraph design/decision records
//           exceed the upstream prose caps; archived T-20261113-002 is 3,271
//           chars). upstream.symptom/repro caps stay 2000.
// v1.16.0 (2026-12-06, spec docs/designs/2026-12-06-ticket-identity-reconcile-design.md
//          §3.2/§3.9): optional `fingerprint?: string` — the immutable identity
//          projection `sha256:<64 lowercase hex>` over `JSON.stringify([kind,
//          project, subject])`. Identity, not presentation: `id`, `created_at`,
//          `history[]` and every mutable lifecycle/metadata field are excluded, so
//          the value survives a year of transitions and is comparable across
//          checkouts through git. `subject` = normalized title for a plain manual
//          ticket (`normalizeIdentityText`: NFKC → lowercase → whitespace-fold), or
//          `upstream.dedupe_key` for an upstream ticket (boilerplate upstream titles
//          would otherwise collapse every request from one spoke into one identity);
//          `project` = `upstream?.project ?? "-"`. Minted for `kind: manual` only —
//          service tickets are gitignored instance records that never cross a
//          machine boundary. Validated-when-present (`^sha256:[0-9a-f]{64}$`), so
//          absence stays valid on every existing and archived ticket and
//          CURRENT_SCHEMA_VERSION stays 1 (no migration). Never recomputed by move,
//          evidence, reprioritize, archive, restore or reconcile.
// v1.15.0 (2026-12-06, spec docs/designs/2026-12-06-ticket-completion-evidence-design.md
//          §3.1): optional `evidence?: string[]` on Ticket — one entry = one executed
//          check plus its observed outcome ("<check> → <outcome>"), the declared
//          provenance behind a `done` closure. Validated-when-present on any status and
//          kind: array of 1-20 entries, each trimmed non-empty and at most 500 chars
//          (the blocked_reason cap — one entry is one line, not a paragraph). Additive-
//          optional, so CURRENT_SCHEMA_VERSION stays 1 and no pre-existing or archived
//          ticket gains a restriction. There is no evidence↔status invariant: a forced
//          reopen keeps the historical record.
// v1.14.0 (2026-12-02): optional content acknowledgement and override metadata.
// v1.13.0 (2026-11-29, T-20261129-013 — spec
//          docs/designs/2026-11-29-ticket-manual-description-design.md, DEC-20261129-002):
//          optional `description?: string` ticket field — multi-paragraph context for
//          manual tickets, written by `ticket.ts create --manual <title> --description
//          "<text>"` and rendered by `ticket.ts show`. Additive-optional (the v1.10.0
//          sev / v1.11.0 hub tolerance precedent): validated when present as a
//          non-empty trimmed string of at most 3500 chars (raised 2026-12-06, DEC-20261206-03; was 2000, aligned with the
//          upstream prose fields (upstream.symptom 20-2000, upstream.repro <=2000),
//          not blocked_reason's 500, because a description is multi-paragraph by
//          intent (Q1 ruling); present-on-any-kind with no description-vs-upstream
//          invariant (Q3 ruling); absence stays valid on every pre-existing ticket,
//          so CURRENT_SCHEMA_VERSION stays 1 — no migration.
// v1.12.0 (2026-11-08, spec docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md
//          §3.3, WP1): upstream.project accepts the gateway tenant namespace
//          (^gw-[0-9a-f]{12}$) alongside ^co-[a-z0-9-]{1,40}$ — a tenant-resolved
//          filing carries the tenant id as its project key (caps, known-projects
//          first-seen and ownership all key on it opaquely), and without this the
//          intake write could never pass validation. A DIFFERENT namespace: a
//          tenant id is never a co-* project name and vice versa. duplicates[]
//          entries already accept any non-empty project string, so merged tenant
//          reports need no further change; the relational source check
//          (project/<project>) follows automatically.
// v1.11.0 (2026-11-02, spec docs/designs/2026-11-01-hub-consolidation-design.md
//          §4.5, Phase 3.5): optional `hub` ticket field — the delegation target
//          hub written by `ticket.ts create --hub <name>`. Pure metadata (the
//          store and enums are unchanged); validated as a co-<slug> name so a
//          malformed hub reference can never enter a ticket. Absent on every
//          pre-existing ticket (tolerance-compatible, no migration).
// v1.10.0 (2026-11-02, spec docs/designs/2026-11-01-hub-consolidation-design.md §5,
//          Phase 3a kanban core): delegation kanban alias layer — optional `sev`
//          (SEV1|SEV2|SEV3) and `blocked_reason` ticket fields (no enum/shape break:
//          both optional, existing tickets parse unchanged); history[] gains ACTION
//          entries ({action, actor, from, to, at}) — reprioritize audits and the SEV1
//          bypass-triage marker live beside status transitions and are TRANSPARENT to
//          the chaining/creation invariants (an action entry never starts a history,
//          must carry a non-empty actor, and the next status entry still chains from
//          the last status entry's `to`); validateKanbanAliases + DEFAULT_KANBAN_ALIASES
//          + resolvePriorityInput pin the docs/templates/hub-kanban-aliases.json shape
//          (P0-P3 -> urgent/high/normal/low, queued/in-progress/accepted/blocked lanes,
//          SEV1-3 -> P0-P2 suggestion). Ticket store enums stay low|normal|high|urgent
//          x backlog|waiting|running|review|done|failed — no migration.
// v1.9.0 (2026-10-29, T-20261029-001): YAML prose-fragment lint — the
//          2026-10-29 upstream-adjudication batch's writer embedded broken
//          shell conditionals verbatim into resolution/result prose
//          ("re-injected.((((((( [ 008 = 020 ] && echo ...") self-referencing
//          each ticket number. corruptedProseFinding() is the report-only
//          pure detector (parenthesis runs >= 5, or a bracketed comparison
//          followed by && echo/printf); validateTicket stays prose-blind so
//          the store never refuses to read an already-corrupted record —
//          repair needs a sanctioned re-render path, not a read gate.
// v1.8.0 (2026-10-26, T-20261026-015): PRIORITIES exported as the canonical
//          priority enum — ticket.ts create validates --priority against the
//          same list the schema validates with, closing the create → corrupt
//          round trip on a bad priority. No behavior change to validateTicket.
// v1.7.0 (2026-10-08, T-20261007-004): history shape validation — entries
//          chronologically non-decreasing, first entry is the null→backlog
//          creation, consecutive entries chain, and created_at does not
//          postdate the earliest event; repair via ticket.ts repair-history.
// v1.6.0 (2026-10-07, U-20261006 runner batch): `running` joins the ready
// v1.6.0 (2026-10-07, U-20261006 runner batch): `running` joins the ready
//          branch of the triage↔status invariant — claiming a triaged-ready
//          upstream ticket (move → running) is store-mediated, not a hand-edit.
// v1.5.1 (2026-10-04): provenance comment path updated — docs/superpowers/specs moved under docs/archive/superpowers (docs consolidation).
// v1.5.0 (2026-10-03, T-20261003-003): optional upstream.identity_source (cwd | client_roots |
//           self_declared) plus upstreamIdentitySource() legacy defaulting (design Appendix E.5).
// v1.4.0 (2026-10-02, T-20261002-007): upstream cross-field invariants — project
//           format ^co-[a-z0-9-]{1,40}$, template_version/variant string|null,
//           triage↔status consistency (inbox ⇒ backlog|done; ready ⇒ waiting|review|done),
//           done ⇒ resolution present, resolution summary required + https pr_url +
//           string template_version (review M2).
// v1.3.1 (2026-10-01): upstream tickets must use a U-YYYYMMDD-NNN id and carry no inputs.
// v1.3.0 (2026-10-01): add upstream request block (kind: manual only, design
//           docs/designs/2026-10-01-upstream-request-mcp-design.md §5).
// v1.2.0 (T-20260917-003): attempts is validated against history — it must
//           equal the count of failed → waiting transitions, so the field can
//           no longer sit at an unmaintained value.
// @l2-propagate: false
// ticket-schema.ts — Pure schema types, state machine, and validation for the
// Phase A Service Ticket + Kanban system. No file I/O here (see ticket-store.ts).
// Design: docs/archive/superpowers/specs/2026-07-16-service-ticket-kanban-design.md

import { createHash } from "node:crypto";

export const CURRENT_SCHEMA_VERSION = 1;

export type Status = "backlog" | "waiting" | "running" | "review" | "done" | "failed";
export type Kind = "service" | "manual";
export type Priority = "low" | "normal" | "high" | "urgent";
/** Canonical priority enum (T-20261026-015): single source for schema validation
 * AND ticket.ts create input validation, so the CLI can never mint a priority
 * the schema would reject at read time. */
export const PRIORITIES: readonly Priority[] = ["low", "normal", "high", "urgent"];
/** Incident severity (hub-consolidation design §5.1): a standalone ticket field, NOT a
 * priority alias. SEV1 tickets additionally bypass triage (auto-ready with a history[]
 * marker); sevDefaultPriority in the alias JSON is an initial-suggestion mapping only. */
export type Sev = "SEV1" | "SEV2" | "SEV3";
export const SEVS: readonly Sev[] = ["SEV1", "SEV2", "SEV3"];
export type RunType = "skill" | "script";
export type UpstreamLayer = "L1" | "L2" | "unsure";
export type UpstreamTriage = "inbox" | "ready";
export type UpstreamIdentitySource = "cwd" | "client_roots" | "self_declared";
export const UPSTREAM_IDENTITY_SOURCES: readonly UpstreamIdentitySource[] = ["cwd", "client_roots", "self_declared"];

/** Design Appendix E.5.3: a legacy ticket without the field reads as self_declared when its
 * triage_reasons carry identity:self_declared, otherwise as cwd. */
export function upstreamIdentitySource(u: {
  identity_source?: unknown;
  triage_reasons?: unknown;
}): UpstreamIdentitySource {
  if (
    typeof u.identity_source === "string" &&
    (UPSTREAM_IDENTITY_SOURCES as readonly string[]).includes(u.identity_source)
  ) {
    return u.identity_source as UpstreamIdentitySource;
  }
  return Array.isArray(u.triage_reasons) && u.triage_reasons.includes("identity:self_declared")
    ? "self_declared"
    : "cwd";
}

export interface RunDef {
  type: RunType;
  ref: string;
}

export interface ServiceDef {
  id: string;
  name: string;
  description?: string;
  run: RunDef;
  inputs?: string[];
}

export interface ScheduleEntry {
  service: string;
  cron: string;
}

export interface Catalog {
  schemaVersion: number;
  services: ServiceDef[];
  schedule?: ScheduleEntry[];
}

export interface HistoryEntry {
  at: string;
  from: Status | null;
  to: Status;
}

/** v1.10.0 action record — a non-transition audit entry appended BESIDE the status
 * chain (reprioritize changes, the SEV1 bypass-triage marker). Transparent to the
 * history invariants: never history[0], must carry a non-empty actor, and the next
 * STATUS entry still chains from the last status entry's `to`. `from`/`to` hold the
 * values the action moved between (priorities for reprioritize, triage values for
 * the auto-ready marker) — they are never status transitions. */
export interface ActionHistoryEntry {
  at: string;
  action: string;
  actor: string;
  from: string;
  to: string;
  rule?: string;
  field?: string;
  occurrence?: number;
  span_len?: number;
  reason?: string;
  decision?: string;
}

export type HistoryRecord = HistoryEntry | ActionHistoryEntry;

export function isActionEntry(e: HistoryRecord): e is ActionHistoryEntry {
  return typeof (e as ActionHistoryEntry).action === "string";
}

// ── v1.16.0: identity fingerprint (spec 2026-12-06-ticket-identity-reconcile §3.2) ──
// The identity that must survive a git merge between two checkouts. Deliberately
// NOT a full-file hash (every transition rewrites the file) and NOT title-only
// (two spokes could file the same sentence). `JSON.stringify` over a fixed
// 3-element array is the canonical form: element order is fixed and JSON escaping
// means a title containing `|`, quotes or control characters cannot forge a tuple
// boundary — no slot is concatenated with a delimiter.

/** Stored form: 71 chars, self-describing, exact to validate. Lowercase hex only, so
 * two writers can never produce two spellings of one hash. The prefix is the
 * algorithm version — a changed projection uses a new prefix and a migration spec,
 * never a silent recompute. */
export const FINGERPRINT_PATTERN = /^sha256:[0-9a-f]{64}$/;

/** Abbreviated display form, `sha256:5f1d…c9a2` — the ONLY form that may appear in
 * prose (a history `reason`, a report line). The stored `fingerprint` field keeps the
 * full value; prose must not, because a bare 64-hex run is exactly the shape the
 * ADR-0110 content classifier flags as `P:long-hex` (amendment §12.6). */
export function shortFingerprint(fingerprint: string): string {
  return fingerprint.length > 20 ? `${fingerprint.slice(0, 12)}…${fingerprint.slice(-4)}` : fingerprint;
}

/** The identity text normalization, applied in this order (§3.2):
 * 1. non-string or empty-after-step-4 → null (`unfingerprintable`).
 * 2. NFKC — fold compatibility forms (fullwidth ASCII, ligatures) so visually
 *    equivalent text hashes equally across input methods.
 * 3. `toLowerCase()` — full Unicode simple lowercase, deliberately NOT
 *    `toLocaleLowerCase()`: locale-sensitive casing (the Turkish dotted/dotless `i`)
 *    would make a stored identity depend on the machine's locale.
 * 4. collapse every Unicode whitespace run (space, tab, newline, NBSP, U+3000) to one
 *    ASCII space, then trim — a YAML `>-` folded scalar and its re-rendered form must
 *    agree. Punctuation, accents, emoji and length are NOT normalized: each would
 *    silently widen the duplicate class. */
export function normalizeIdentityText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
  return normalized === "" ? null : normalized;
}

/** The identity-bearing subset of a ticket the fingerprint is computed from. */
export interface FingerprintInput {
  kind: Kind;
  title?: string;
  upstream?: { project?: string; dedupe_key?: string };
}

/** The `subject` slot (§3.2): an upstream ticket is keyed on `upstream.dedupe_key`
 * — the identity its intake already trusts — because upstream titles are generated
 * boilerplate (`"Upstream request from co-deck"`), and hashing the title would
 * declare every request from one spoke a duplicate of every other. A plain manual
 * ticket is keyed on its normalized title. null = unfingerprintable. */
export function identitySubject(t: FingerprintInput): string | null {
  if (t.upstream !== undefined) {
    const key = t.upstream.dedupe_key;
    return typeof key === "string" && key.trim() !== "" ? key.trim() : null;
  }
  return normalizeIdentityText(t.title);
}

/** `"sha256:" + lowercase_hex(sha256(JSON.stringify([kind, project, subject])))`.
 * The `project` slot uses `"-"` for a plain manual ticket: the sentinel cannot match
 * either legal project namespace, so a plain ticket can never collide with a
 * project-scoped one. Returns null when no usable subject exists (unfingerprintable
 * — never a hash of an empty string). */
export function computeFingerprint(t: FingerprintInput): string | null {
  const subject = identitySubject(t);
  if (subject === null) return null;
  const project = typeof t.upstream?.project === "string" && t.upstream.project !== "" ? t.upstream.project : "-";
  return `sha256:${createHash("sha256")
    .update(JSON.stringify([t.kind, project, subject]), "utf-8")
    .digest("hex")}`;
}

export interface UpstreamBlock {
  project: string; // e.g. "co-work" — server-derived
  variant: string | null; // from project's template-version.txt (root; legacy .claude/ accepted)
  template_version: string | null; // at intake time
  source: string; // "project/<name>" — server-set
  trust: "untrusted"; // constant
  suspected_layer: UpstreamLayer;
  symptom: string;
  affected_paths: string[];
  local_workaround_diff?: string;
  repro?: string;
  identity_source?: UpstreamIdentitySource; // who attested the project identity (absent on legacy tickets)
  triage: UpstreamTriage;
  flagged: boolean;
  triage_reasons: string[]; // failed auto-ready conditions
  dedupe_key: string; // sha256 hash, hex
  duplicates: Array<{ project: string; at: string }>; // merged reports
  resolution?: {
    outcome: "fixed" | "rejected" | "local-only" | "duplicate";
    pr_url?: string;
    template_version?: string; // template release containing the fix
    summary?: string; // PM-written, trusted
  };
}

// ── v1.15.0: delegation block + change-request approval gate ────────────────
// Design docs/designs/2026-12-06-spoke-delegation-improvement-gate-design.md §4.
// The approval state machine is independent of the ticket `status` chain (a
// `done` ticket has no outgoing edge, so "approved, then the scope changes
// again" needs a lifecycle of its own). Every CR transition is an action entry
// in history[] — transparent to the status-chain invariants (v1.10.0).

export const CR_STATES = [
  "requested",
  "security_review",
  "awaiting_approval",
  "approved",
  "rejected",
  "superseded",
] as const;
export type ChangeRequestState = (typeof CR_STATES)[number];

export const SECURITY_VERDICTS = ["pass", "pass_with_conditions", "fail"] as const;
export type SecurityVerdict = (typeof SECURITY_VERDICTS)[number];

/** `approval.by` vocabulary (§4.3): the hub PM decides; the workspace-root PM
 * only through the §4.9 escalation. Never the spoke. */
export const APPROVAL_BY = ["hub-pm", "root-pm"] as const;
export type ApprovalBy = (typeof APPROVAL_BY)[number];

export interface SecurityReviewBlock {
  verdict: SecurityVerdict;
  reviewer: "co-security";
  /** DEC-YYYYMMDD-NN stem in Projects/co-security/docs/decisions/. */
  ref: string;
  at: string;
  /** Must equal payload_sha256 at approval time (§4.4: the reviewer saw this scope). */
  reviewed_sha256: string;
  conditions?: string;
  /** The reviewer's degradation record when the verdict was issued from DEGRADED (§5.4). */
  degraded_capabilities?: string[];
}

export interface ChangeRequestApproval {
  by: ApprovalBy;
  at: string;
  approved_sha256: string;
  /** Projects/<hub>/docs/decisions/ for hub-pm, docs/decisions/ for a root-pm escalation. */
  dec_id: string;
  escalated?: boolean;
  escalation_reason?: string;
}

export interface ChangeRequestRejection {
  by: "hub-pm";
  at: string;
  reason: string;
  dec_id: string;
}

export interface ChangeRequestBlock {
  /** CR-<ticket-id>-<nn> */
  id: string;
  state: ChangeRequestState;
  requested_at: string;
  /** Must equal delegation.requesting_project — the spoke files its own request. */
  requested_by: string;
  /** 20-2000 chars, generic wording only (ADR-0110/ADR-0112). */
  scope_summary: string;
  /** Opaque PRIV-YYYYMMDD-NN pointer; never vulnerability detail (§5.5). */
  private_ref?: string;
  affected_paths: string[];
  touches_auth_surface: boolean;
  payload_sha256: string;
  security_review?: SecurityReviewBlock;
  approval?: ChangeRequestApproval;
  rejection?: ChangeRequestRejection;
  superseded_by?: string;
}

export interface DelegationBlock {
  /** The filing spoke, attested by the wrapper's own location (not authenticated). */
  requesting_project: string;
  /** Path-two hop link (§6.1): the open Path-one delegation this review serves. */
  parent_ticket?: string;
  change_request?: ChangeRequestBlock;
}

/** Recursive key-sort canonicalization — the same discipline as the hub state
 * journal (scripts/helpers/hub-state.ts), restated here so this module stays
 * import-free of the state helper (pure schema, no I/O). */
function canonicalJsonValue(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJsonValue).join(",")}]`;
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${canonicalJsonValue((value as Record<string, unknown>)[k])}`)
    .join(",")}}`;
}

/** §4.4: payload_sha256 = sha256(canonicalJson({id, requesting_project,
 * scope_summary, affected_paths_sorted, touches_auth_surface})). Binds the
 * filing spoke, the approved words and the paths — never the timestamps — so a
 * re-stamped requested_at cannot launder a changed scope or a re-pointed
 * requester; either change re-hashes and forces a new review (QA M-2). */
export function payloadSha256(
  cr: Pick<ChangeRequestBlock, "id" | "scope_summary" | "affected_paths" | "touches_auth_surface"> & {
    requesting_project: string;
  },
): string {
  return createHash("sha256")
    .update(
      canonicalJsonValue({
        id: cr.id,
        requesting_project: cr.requesting_project,
        scope_summary: cr.scope_summary,
        affected_paths_sorted: [...cr.affected_paths].sort(),
        touches_auth_surface: cr.touches_auth_surface,
      }),
    )
    .digest("hex");
}

export interface Ticket {
  schemaVersion: number;
  id: string;
  kind: Kind;
  service?: string;
  title?: string;
  inputs?: Record<string, string>;
  priority: Priority;
  status: Status;
  /** v1.10.0 (hub-consolidation §5.1): incident severity, optional — a ticket without
   * the field parses exactly as before. */
  sev?: Sev;
  /** v1.10.0 (hub-consolidation §5.1): `blocked` is a waiting-substate in the
   * delegation kanban alias layer, not a new status — the reason lives here. */
  blocked_reason?: string;
  /** v1.11.0 (hub-consolidation §4.5, Phase 3.5): delegation target hub —
   * written by `ticket.ts create --hub <name>`; the create path refuses the
   * write when the hub's state file reads UNAVAILABLE. Pure metadata. */
  hub?: string;
  /** v1.15.0 (spec 2026-12-06-spoke-delegation-improvement-gate-design §4.1):
   * the requesting project and, when present, the open change request. Requires
   * `hub`. Absent on every pre-existing ticket. */
  delegation?: DelegationBlock;
  /** v1.13.0 (T-20261129-013, spec 2026-11-29-ticket-manual-description):
   * multi-paragraph context for a manual ticket, written by
   * `ticket.ts create --manual <title> --description "<text>"`. Optional and
   * additive — a ticket without the field parses exactly as before. Only the
   * manual CLI path writes it; the service path keeps `inputs.description`;
   * `upstream.symptom` remains the canonical symptom surface (Q3, DEC-20261129-002). */
  description?: string;
  /** v1.15.0 (spec 2026-12-06-ticket-completion-evidence §3.1): declared checks
   * behind a `done` closure, written by `ticket.ts move <id> done
   * --evidence "<check> → <outcome>"` (repeatable). One entry per executed check,
   * up to 20 entries of ≤500 chars. Additive-optional — a ticket without the
   * field parses exactly as before (`CURRENT_SCHEMA_VERSION` stays 1). Records
   * claimed checks; it does not verify them (design §3.4). */
  evidence?: string[];
  /** v1.16.0 (spec 2026-12-06-ticket-identity-reconcile §3.2): the immutable
   * identity projection `sha256:<64 lowercase hex>` — written once at create/intake
   * (manual tickets only) and never recomputed by move, evidence, reprioritize,
   * archive, restore or reconcile. Optional: absence stays valid on every existing
   * and archived ticket (`CURRENT_SCHEMA_VERSION` stays 1). See computeFingerprint. */
  fingerprint?: string;
  /** Failure-retry count — derivable from history: every failed → waiting
   *  transition is one retry. validateTicket enforces the equality so the
   *  field cannot drift into unmaintained state (T-20260917-003). */
  attempts: number;
  created_at: string;
  /** ISO YYYY-MM-DD. Governance Backlog eligibility gate, orthogonal to `status` —
   * absent means always eligible. See docs/designs/2026-08-16-governance-backlog-design.md. */
  not_before?: string;
  history: HistoryRecord[];
  result: string | null;
  error: string | null;
  upstream?: UpstreamBlock; // optional, allowed only on kind: manual
}

/** Adjacency-only state machine. `--force` in the CLI bypasses this; every other
 * caller (schema validation, `next`, `ticket-run`) must go through canTransition. */
export const TRANSITIONS: Record<Status, Status[]> = {
  backlog: ["waiting"],
  waiting: ["running", "review"], // running: pulled by `next` (service). review: manual ticket picked up directly by a human.
  running: ["review", "failed"],
  review: ["done"],
  failed: ["waiting"],
  done: [],
};

export function canTransition(from: Status, to: Status): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

const ID_PATTERN = /^[a-z0-9-]+$/;
// Allowlist for run.ref — must match one of these depending on run.type.
const SCRIPT_REF_PATTERN = /^scripts\/[a-z0-9-]+\.ts$/;
const SKILL_REF_PATTERN = /^[a-z0-9-]+$/;
const INPUT_NAME_PATTERN = /^[a-z0-9_-]+$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function fail(msg: string): never {
  throw new Error(`[ticket-schema] ${msg}`);
}

export function validateCatalog(obj: unknown): asserts obj is Catalog {
  if (typeof obj !== "object" || obj === null) fail("catalog must be an object");
  const c = obj as Record<string, unknown>;
  if (c.schemaVersion !== CURRENT_SCHEMA_VERSION) {
    fail(`catalog schemaVersion must be ${CURRENT_SCHEMA_VERSION} (got: ${JSON.stringify(c.schemaVersion)})`);
  }
  if (!Array.isArray(c.services)) fail("catalog.services must be an array");
  const seenIds = new Set<string>();
  for (const [i, svc] of (c.services as unknown[]).entries()) {
    if (typeof svc !== "object" || svc === null) fail(`services[${i}] must be an object`);
    const s = svc as Record<string, unknown>;
    if (typeof s.id !== "string" || !ID_PATTERN.test(s.id)) fail(`services[${i}].id invalid: ${JSON.stringify(s.id)}`);
    if (seenIds.has(s.id as string)) fail(`duplicate service id: ${s.id}`);
    seenIds.add(s.id as string);
    if (typeof s.name !== "string" || s.name.length === 0) fail(`services[${i}].name must be a non-empty string`);
    if (typeof s.run !== "object" || s.run === null) fail(`services[${i}].run must be an object`);
    const run = s.run as Record<string, unknown>;
    if (run.type !== "skill" && run.type !== "script") fail(`services[${i}].run.type must be 'skill' or 'script'`);
    if (typeof run.ref !== "string") fail(`services[${i}].run.ref must be a string`);
    const refPattern = run.type === "script" ? SCRIPT_REF_PATTERN : SKILL_REF_PATTERN;
    if (!refPattern.test(run.ref as string))
      fail(`services[${i}].run.ref fails allowlist for type '${run.type}': ${JSON.stringify(run.ref)}`);
    if (s.inputs !== undefined) {
      if (
        !Array.isArray(s.inputs) ||
        !(s.inputs as unknown[]).every((x) => typeof x === "string" && INPUT_NAME_PATTERN.test(x))
      ) {
        fail(`services[${i}].inputs must be an array of ^[a-z0-9_-]+$ strings`);
      }
    }
  }
}

/** Paren-run length that distinguishes interpolation debris from prose. */
export const SHELL_FRAGMENT_PAREN_RUN = 5;

/**
 * Report-only prose-integrity detector (T-20261029-001). Returns a finding
 * string when the text carries writer-class corruption — a long
 * parenthesis run, or a shell conditional fragment ("[ x = y ] && echo").
 * null on clean/absent text. NOT wired into validateTicket: a hard gate here
 * would brick ticket.ts on records already carrying the corruption.
 */
export function corruptedProseFinding(text: unknown): string | null {
  if (typeof text !== "string" || text.length === 0) return null;
  const parenRun = text.match(new RegExp(String.raw`\({${SHELL_FRAGMENT_PAREN_RUN},}`));
  if (parenRun) {
    return `parenthesis run of ${parenRun[0].length} — shell interpolation debris (T-20261029-001 writer-class corruption)`;
  }
  const bracketCmp = /\[\s*\S+\s*[=!<>]=?\s*\S+\s*\]/.test(text);
  const conditionalEcho = /\]\s*&&\s*(echo|printf)\b/.test(text);
  if (bracketCmp && conditionalEcho) {
    return "shell conditional fragment ([ x = y ] && echo) inside prose — interpolation debris (T-20261029-001 writer-class corruption)";
  }
  return null;
}

// ── v1.10.0: delegation kanban alias layer (hub-consolidation design §5) ──────

export interface KanbanAliases {
  version: number;
  priorityAliases: Record<string, Priority>;
  statusAliases: Record<string, Status>;
  blockedSubstate: { alias: string; canonicalStatus: Status; reasonField: string };
  sevDefaultPriority: Record<string, string>;
}

export const KANBAN_PRIORITY_ALIAS_KEYS = ["P0", "P1", "P2", "P3"] as const;
export const KANBAN_STATUS_ALIAS_KEYS = ["queued", "in-progress", "accepted", "blocked"] as const;

/** Built-in shape used when docs/templates/hub-kanban-aliases.json is absent (unit-test
 * temp workspaces). Production always reads the real file; the loader validates it
 * against the same rules, so drift between the shipped file and this default fails loudly. */
export const DEFAULT_KANBAN_ALIASES: KanbanAliases = {
  version: 1,
  priorityAliases: { P0: "urgent", P1: "high", P2: "normal", P3: "low" },
  statusAliases: { queued: "waiting", "in-progress": "running", accepted: "review", blocked: "waiting" },
  blockedSubstate: { alias: "blocked", canonicalStatus: "waiting", reasonField: "blocked_reason" },
  sevDefaultPriority: { SEV1: "P0", SEV2: "P1", SEV3: "P2" },
};

/** v1.10.0: shape validation for docs/templates/hub-kanban-aliases.json. Strict on the
 * keys the governance rules depend on (exact P0-P3 / lane / SEV sets, distinct priority
 * targets, blocked -> waiting); tolerant on free-text note fields. */
export function validateKanbanAliases(obj: unknown): asserts obj is KanbanAliases {
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) fail("kanban aliases must be an object");
  const a = obj as Record<string, unknown>;
  if (a.version !== 1) fail(`kanban aliases version must be 1 (got: ${JSON.stringify(a.version)})`);
  if (typeof a.priorityAliases !== "object" || a.priorityAliases === null)
    fail("kanban aliases.priorityAliases must be an object");
  const pa = a.priorityAliases as Record<string, unknown>;
  const expectedPriorityKeys = [...KANBAN_PRIORITY_ALIAS_KEYS].sort().join(",");
  if (Object.keys(pa).sort().join(",") !== expectedPriorityKeys) {
    fail(`kanban aliases.priorityAliases must map exactly ${expectedPriorityKeys}`);
  }
  const targets = new Set<string>();
  for (const k of KANBAN_PRIORITY_ALIAS_KEYS) {
    const v = pa[k];
    if (!(PRIORITIES as readonly string[]).includes(v as string))
      fail(`kanban aliases.priorityAliases[${k}] invalid: ${JSON.stringify(v)}`);
    targets.add(v as string);
  }
  if (targets.size !== KANBAN_PRIORITY_ALIAS_KEYS.length)
    fail("kanban aliases.priorityAliases targets must be distinct");
  if (typeof a.statusAliases !== "object" || a.statusAliases === null)
    fail("kanban aliases.statusAliases must be an object");
  const sa = a.statusAliases as Record<string, unknown>;
  const expectedStatusKeys = [...KANBAN_STATUS_ALIAS_KEYS].sort().join(",");
  if (Object.keys(sa).sort().join(",") !== expectedStatusKeys) {
    fail(`kanban aliases.statusAliases must map exactly ${expectedStatusKeys}`);
  }
  const STATUSES: readonly string[] = ["backlog", "waiting", "running", "review", "done", "failed"];
  for (const k of KANBAN_STATUS_ALIAS_KEYS) {
    if (!STATUSES.includes(sa[k] as string))
      fail(`kanban aliases.statusAliases[${k}] invalid: ${JSON.stringify(sa[k])}`);
  }
  if (sa.blocked !== "waiting")
    fail("kanban aliases.statusAliases.blocked must map to waiting (blocked is a waiting-substate, not a status)");
  if (typeof a.blockedSubstate !== "object" || a.blockedSubstate === null)
    fail("kanban aliases.blockedSubstate must be an object");
  const bs = a.blockedSubstate as Record<string, unknown>;
  if (bs.alias !== "blocked" || bs.canonicalStatus !== "waiting")
    fail('kanban aliases.blockedSubstate must be { alias: "blocked", canonicalStatus: "waiting", ... }');
  if (typeof bs.reasonField !== "string" || bs.reasonField.length === 0)
    fail("kanban aliases.blockedSubstate.reasonField must be a non-empty string");
  if (typeof a.sevDefaultPriority !== "object" || a.sevDefaultPriority === null)
    fail("kanban aliases.sevDefaultPriority must be an object");
  const sp = a.sevDefaultPriority as Record<string, unknown>;
  const expectedSevKeys = [...SEVS].sort().join(",");
  if (Object.keys(sp).sort().join(",") !== expectedSevKeys)
    fail(`kanban aliases.sevDefaultPriority must map exactly ${expectedSevKeys}`);
  for (const k of SEVS) {
    if (!(KANBAN_PRIORITY_ALIAS_KEYS as readonly string[]).includes(sp[k] as string)) {
      fail(`kanban aliases.sevDefaultPriority[${k}] must be a P0-P3 alias (got: ${JSON.stringify(sp[k])})`);
    }
  }
}

/** v1.10.0: maps a caller-supplied priority token — a kanban alias (P0-P3) or a
 * canonical enum value — onto the canonical Priority. null when unrecognized. */
export function resolvePriorityInput(value: string, aliases: KanbanAliases): Priority | null {
  if ((PRIORITIES as readonly string[]).includes(value)) return value as Priority;
  const mapped = aliases.priorityAliases[value];
  return (PRIORITIES as readonly string[]).includes(mapped) ? (mapped as Priority) : null;
}

/** v1.15.0: the delegation block's own validation arms (§4.1). Safe inside
 * validateTicket because the block is new — no existing ticket carries it.
 * Deliberately NO hub-registry rule here: validateTicket runs on the read paths,
 * and seven live governance tickets carry non-hub `hub:` values; hub identity
 * is write-time only (§2.4). */
const REQUESTING_PROJECT_PATTERN = /^co-[a-z0-9-]{1,40}$/;
const DEC_ID_PATTERN = /^DEC-\d{8}-\d{2}$/;
const PRIVATE_REF_PATTERN = /^PRIV-\d{8}-\d{2}$/;
const PAYLOAD_HASH_PATTERN = /^[0-9a-f]{64}$/;
const AFFECTED_PATH_PATTERN = /^(?!\/)(?!.*\.\.)[A-Za-z0-9._\-\/]+$/;
const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

function requireIsoTimestamp(value: unknown, label: string): void {
  if (typeof value !== "string" || !ISO_TIMESTAMP_PATTERN.test(value)) {
    fail(`${label} must be an ISO timestamp: ${JSON.stringify(value)}`);
  }
}

function requireProse(value: unknown, min: number, max: number, label: string): void {
  if (typeof value !== "string" || value.trim().length < min || value.length > max) {
    fail(`${label} must be ${min}-${max} chars: ${JSON.stringify(value)}`);
  }
}

function validateDelegation(t: Record<string, unknown>): void {
  const d = t.delegation as Record<string, unknown>;
  if (typeof d !== "object" || d === null || Array.isArray(d)) fail("ticket.delegation must be an object");
  if (t.hub === undefined) fail("ticket.delegation requires ticket.hub — a delegation ticket names its target hub");
  if (typeof d.requesting_project !== "string" || !REQUESTING_PROJECT_PATTERN.test(d.requesting_project)) {
    fail(
      `ticket.delegation.requesting_project must match ^co-[a-z0-9-]{1,40}$: ${JSON.stringify(d.requesting_project)}`,
    );
  }
  // QA L-1 (design §2.4): a spoke never delegates to itself. The CLI refuses
  // this at create; the schema catches a hand-edited pairing on every read.
  if (d.requesting_project === t.hub) {
    fail("ticket.delegation.requesting_project must not equal ticket.hub — a spoke never delegates to itself");
  }
  if (
    d.parent_ticket !== undefined &&
    (typeof d.parent_ticket !== "string" || !/^[TU]-\d{8}-\d{3,4}$/.test(d.parent_ticket))
  ) {
    fail(`ticket.delegation.parent_ticket must be a ticket id (T-/U-YYYYMMDD-NNN): ${JSON.stringify(d.parent_ticket)}`);
  }
  const cr = d.change_request;
  if (cr === undefined) return;
  if (typeof cr !== "object" || cr === null || Array.isArray(cr)) {
    fail("ticket.delegation.change_request must be an object");
  }
  const c = cr as Record<string, unknown>;
  const crIdPattern = new RegExp(`^CR-${String(t.id).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-\\d{2,}$`);
  if (typeof c.id !== "string" || !crIdPattern.test(c.id)) {
    fail(`ticket.delegation.change_request.id must be CR-<ticket-id>-<nn>: ${JSON.stringify(c.id)}`);
  }
  if (!(CR_STATES as readonly unknown[]).includes(c.state)) {
    fail(`ticket.delegation.change_request.state must be one of: ${CR_STATES.join(", ")}`);
  }
  const state = c.state as ChangeRequestState;
  requireIsoTimestamp(c.requested_at, "ticket.delegation.change_request.requested_at");
  if (c.requested_by !== d.requesting_project) {
    fail("ticket.delegation.change_request.requested_by must equal delegation.requesting_project");
  }
  requireProse(c.scope_summary, 20, 2000, "ticket.delegation.change_request.scope_summary");
  if (c.private_ref !== undefined && (typeof c.private_ref !== "string" || !PRIVATE_REF_PATTERN.test(c.private_ref))) {
    fail(
      `ticket.delegation.change_request.private_ref must match ^PRIV-\\d{8}-\\d{2}$: ${JSON.stringify(c.private_ref)}`,
    );
  }
  if (!Array.isArray(c.affected_paths) || c.affected_paths.length === 0 || c.affected_paths.length > 10) {
    fail("ticket.delegation.change_request.affected_paths must have 1-10 items");
  }
  for (const p of c.affected_paths as unknown[]) {
    if (typeof p !== "string" || p.length > 200 || !AFFECTED_PATH_PATTERN.test(p)) {
      fail(`ticket.delegation.change_request.affected_paths entry fails pattern: ${JSON.stringify(p)}`);
    }
  }
  if (typeof c.touches_auth_surface !== "boolean") {
    fail("ticket.delegation.change_request.touches_auth_surface must be a boolean");
  }
  if (typeof c.payload_sha256 !== "string" || !PAYLOAD_HASH_PATTERN.test(c.payload_sha256)) {
    fail("ticket.delegation.change_request.payload_sha256 must be 64 lowercase hex chars");
  }
  // ── security_review ────────────────────────────────────────────────────────
  if (c.security_review !== undefined) {
    const s = c.security_review as Record<string, unknown>;
    if (typeof s !== "object" || s === null || Array.isArray(s)) {
      fail("ticket.delegation.change_request.security_review must be an object");
    }
    if (!(SECURITY_VERDICTS as readonly unknown[]).includes(s.verdict)) {
      fail(`security_review.verdict must be one of: ${SECURITY_VERDICTS.join(", ")}`);
    }
    if (s.reviewer !== "co-security") fail('security_review.reviewer must be "co-security"');
    if (typeof s.ref !== "string" || !DEC_ID_PATTERN.test(s.ref)) {
      fail(`security_review.ref must be a DEC-YYYYMMDD-NN id: ${JSON.stringify(s.ref)}`);
    }
    requireIsoTimestamp(s.at, "ticket.delegation.change_request.security_review.at");
    if (typeof s.reviewed_sha256 !== "string" || !PAYLOAD_HASH_PATTERN.test(s.reviewed_sha256)) {
      fail("security_review.reviewed_sha256 must be 64 lowercase hex chars");
    }
    if (s.conditions !== undefined) {
      if (typeof s.conditions !== "string" || s.conditions.trim() === "" || s.conditions.length > 500) {
        fail("security_review.conditions must be a non-empty string of at most 500 chars");
      }
    }
    if (s.degraded_capabilities !== undefined) {
      if (
        !Array.isArray(s.degraded_capabilities) ||
        !(s.degraded_capabilities as unknown[]).every((x) => typeof x === "string" && x.length > 0)
      ) {
        fail("security_review.degraded_capabilities must be an array of non-empty strings");
      }
    }
  }
  // ── approval ──────────────────────────────────────────────────────────────
  if (c.approval !== undefined) {
    const a = c.approval as Record<string, unknown>;
    if (typeof a !== "object" || a === null || Array.isArray(a)) {
      fail("ticket.delegation.change_request.approval must be an object");
    }
    if (!(APPROVAL_BY as readonly unknown[]).includes(a.by)) {
      fail(`approval.by must be hub-pm | root-pm: ${JSON.stringify(a.by)}`);
    }
    requireIsoTimestamp(a.at, "ticket.delegation.change_request.approval.at");
    if (typeof a.approved_sha256 !== "string" || !PAYLOAD_HASH_PATTERN.test(a.approved_sha256)) {
      fail("approval.approved_sha256 must be 64 lowercase hex chars");
    }
    if (typeof a.dec_id !== "string" || !DEC_ID_PATTERN.test(a.dec_id)) {
      fail(`approval.dec_id must be a DEC-YYYYMMDD-NN id: ${JSON.stringify(a.dec_id)}`);
    }
    if (a.by === "root-pm") {
      if (a.escalated !== true) fail('approval.by "root-pm" requires approval.escalated === true');
      requireProse(a.escalation_reason, 20, 500, "approval.escalation_reason");
    } else if (a.escalated !== undefined && a.escalated !== false) {
      fail('approval.by "hub-pm" must not set approval.escalated');
    }
  }
  // ── rejection ─────────────────────────────────────────────────────────────
  if (c.rejection !== undefined) {
    const r = c.rejection as Record<string, unknown>;
    if (typeof r !== "object" || r === null || Array.isArray(r)) {
      fail("ticket.delegation.change_request.rejection must be an object");
    }
    if (r.by !== "hub-pm") fail('rejection.by must be "hub-pm"');
    requireIsoTimestamp(r.at, "ticket.delegation.change_request.rejection.at");
    requireProse(r.reason, 20, 500, "rejection.reason");
    if (typeof r.dec_id !== "string" || !DEC_ID_PATTERN.test(r.dec_id)) {
      fail(`rejection.dec_id must be a DEC-YYYYMMDD-NN id: ${JSON.stringify(r.dec_id)}`);
    }
  }
  // ── state ⇔ record cross-field rules (§4.1) ───────────────────────────────
  const passingVerdict =
    c.security_review !== undefined &&
    ((c.security_review as Record<string, unknown>).verdict === "pass" ||
      (c.security_review as Record<string, unknown>).verdict === "pass_with_conditions");
  if (state === "approved") {
    if (c.approval === undefined) fail("change_request.state approved requires an approval block");
    if (!passingVerdict) fail("change_request.state approved requires a passing security_review verdict");
  }
  if (state === "awaiting_approval") {
    if (c.security_review === undefined) {
      fail("change_request.state awaiting_approval requires a security_review block");
    }
    if (!passingVerdict) fail("change_request.state awaiting_approval requires a passing security_review verdict");
  }
  if ((state === "requested" || state === "security_review") && c.security_review !== undefined) {
    fail(`change_request.state ${state} must not carry security_review — no verdict has landed yet`);
  }
  if (state === "rejected" && c.rejection === undefined) {
    fail("change_request.state rejected requires a rejection block (a review fail verdict alone is not a rejection)");
  }
  if (state === "superseded") {
    if (typeof c.superseded_by !== "string" || !/^CR-[TU]-\d{8}-\d{3,4}-\d{2,}$/.test(c.superseded_by)) {
      fail(`change_request.state superseded requires superseded_by as a CR id: ${JSON.stringify(c.superseded_by)}`);
    }
  }
  if (c.approval !== undefined) {
    const a = c.approval as Record<string, unknown>;
    const sr = c.security_review as Record<string, unknown> | undefined;
    if (a.approved_sha256 !== c.payload_sha256 || (sr && sr.reviewed_sha256 !== c.payload_sha256)) {
      fail(
        "change_request hashes disagree (payload_sha256 / reviewed_sha256 / approved_sha256) — a stored block that disagrees with itself is corruption, not a decision",
      );
    }
  }
}

export function validateTicket(obj: unknown): asserts obj is Ticket {
  if (typeof obj !== "object" || obj === null) fail("ticket must be an object");
  const t = obj as Record<string, unknown>;
  if (t.schemaVersion !== CURRENT_SCHEMA_VERSION) {
    fail(`ticket schemaVersion must be ${CURRENT_SCHEMA_VERSION} (got: ${JSON.stringify(t.schemaVersion)})`);
  }
  if (typeof t.id !== "string" || t.id.length === 0) fail("ticket.id must be a non-empty string");
  if (t.kind !== "service" && t.kind !== "manual") fail(`ticket.kind must be 'service' or 'manual'`);
  if (t.kind === "manual" && t.service !== undefined) {
    fail("manual tickets must not carry a service field — a manual ticket is never executable");
  }
  if (t.kind === "service" && (typeof t.service !== "string" || t.service.length === 0)) {
    fail("service tickets must declare a non-empty service field referencing the catalog");
  }
  if (!PRIORITIES.includes(t.priority as Priority)) fail(`ticket.priority invalid: ${JSON.stringify(t.priority)}`);
  const validStatuses: Status[] = ["backlog", "waiting", "running", "review", "done", "failed"];
  if (!validStatuses.includes(t.status as Status)) fail(`ticket.status invalid: ${JSON.stringify(t.status)}`);
  // v1.10.0 (hub-consolidation §5.1): optional sev / blocked_reason — absent on every
  // pre-existing ticket, so the schema stays tolerance-compatible (no migration).
  if (t.sev !== undefined && !(SEVS as readonly unknown[]).includes(t.sev)) {
    fail(`ticket.sev must be one of: ${SEVS.join(", ")} (got: ${JSON.stringify(t.sev)})`);
  }
  if (
    t.blocked_reason !== undefined &&
    (typeof t.blocked_reason !== "string" || t.blocked_reason.trim() === "" || t.blocked_reason.length > 500)
  ) {
    fail("ticket.blocked_reason must be a non-empty string of at most 500 chars");
  }
  // v1.11.0 (hub-consolidation §4.5): optional delegation-target hub metadata.
  if (t.hub !== undefined && (typeof t.hub !== "string" || !/^co-[a-z0-9-]{1,40}$/.test(t.hub))) {
    fail(`ticket.hub must match co-<slug>: ${JSON.stringify(t.hub)}`);
  }
  // v1.13.0 (T-20261129-013, DEC-20261129-002): optional manual-ticket description,
  // validated when present on any kind (Q3: upstream tickets are kind manual, so the
  // rule reaches them too — no separate description-vs-upstream invariant). The cap
  // v1.17.0 (2026-12-06, DEC-20261206-03): cap raised 2000 -> 3500. The upstream
  // prose caps (symptom 20-2000, repro ≤2000) stay at 2000; a description is
  // multi-paragraph design context and legitimately exceeds them.
  if (
    t.description !== undefined &&
    (typeof t.description !== "string" || t.description.trim() === "" || t.description.length > 3500)
  ) {
    fail("ticket.description must be a non-empty string of at most 3500 chars");
  }
  // v1.15.0 (spec 2026-12-06-ticket-completion-evidence §3.1): optional completion
  // evidence — validated whenever present, any status/kind (a forced reopen keeps the
  // historical record). The 500-char cap follows blocked_reason: one entry is one
  // line, not a paragraph; the 20-entry cap bounds YAML size and doctor output.
  if (t.evidence !== undefined) {
    if (!Array.isArray(t.evidence)) fail("ticket.evidence must be an array of 1-20 strings");
    if (t.evidence.length < 1 || t.evidence.length > 20) {
      fail(`ticket.evidence must have 1-20 entries (got: ${t.evidence.length})`);
    }
    for (let i = 0; i < t.evidence.length; i++) {
      const entry = t.evidence[i];
      if (typeof entry !== "string") fail(`ticket.evidence[${i}] must be a string`);
      const trimmed = entry.trim();
      if (trimmed === "") fail(`ticket.evidence[${i}] must be a non-empty string`);
      if (trimmed.length > 500) {
        fail(`ticket.evidence[${i}] must be at most 500 chars after trim (got: ${trimmed.length})`);
      }
    }
  }
  // v1.16.0 (spec 2026-12-06-ticket-identity-reconcile §3.2/§3.9): optional identity
  // fingerprint — validated whenever present so a hand-written or mis-spelled value
  // can never enter the store; absence stays valid on every existing and archived
  // ticket (no migration, CURRENT_SCHEMA_VERSION stays 1).
  if (t.fingerprint !== undefined) {
    if (typeof t.fingerprint !== "string" || !FINGERPRINT_PATTERN.test(t.fingerprint)) {
      fail(`ticket.fingerprint must match ^sha256:[0-9a-f]{64}$ (got: ${JSON.stringify(t.fingerprint)})`);
    }
  }
  // v1.15.0: optional delegation block (§4.1) — validated when present, absent
  // on every pre-existing ticket (tolerance-compatible, no migration).
  if (t.delegation !== undefined) validateDelegation(t);
  if (typeof t.attempts !== "number" || t.attempts < 0) fail("ticket.attempts must be a non-negative number");
  if (t.not_before !== undefined && (typeof t.not_before !== "string" || !ISO_DATE_PATTERN.test(t.not_before))) {
    fail(`ticket.not_before must be an ISO YYYY-MM-DD string: ${JSON.stringify(t.not_before)}`);
  }
  if (!Array.isArray(t.history)) fail("ticket.history must be an array");
  // T-20261007-004: history shape — entries are chronologically non-decreasing,
  // the first entry is the creation (from: null), consecutive entries chain
  // (each `from` equals the previous `to`), and created_at does not postdate
  // the earliest recorded event. The legacy upstream imports violated all of
  // these (doubled backlog→waiting edges, retroactive created_at stamps);
  // `ticket.ts repair-history <id>` rewrites them into this shape.
  {
    const hist = t.history as Array<{ at: unknown; from: unknown; to: unknown }>;
    let prevAt: string | null = null;
    let prevTo: Status | null = null;
    for (let i = 0; i < hist.length; i++) {
      const e = hist[i];
      if (typeof e.at !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(e.at)) {
        fail(`history[${i}].at must be an ISO timestamp: ${JSON.stringify(e.at)}`);
      }
      if (prevAt !== null && e.at < prevAt) {
        fail(
          `history[${i}].at (${e.at}) predates the previous entry (${prevAt}) — non-monotonic history (repair with: ticket.ts repair-history)`,
        );
      }
      // v1.10.0 (hub-consolidation §5): ACTION entries (reprioritize audits, the SEV1
      // bypass-triage marker) are transparent to the chain — they never start a
      // history, must carry a non-empty actor, and the next status entry still
      // chains from the last status entry's `to`.
      if (isActionEntry(e as HistoryRecord)) {
        if (i === 0) fail("history[0] must be the creation transition — action entries follow the status chain");
        const act = e as unknown as Record<string, unknown>;
        if (typeof act.actor !== "string" || act.actor.trim() === "") {
          fail(`history[${i}].actor must be a non-empty string on an action entry`);
        }
        if (typeof act.from !== "string" || typeof act.to !== "string") {
          fail(`history[${i}] action entry must carry string from/to (got: ${JSON.stringify(e)})`);
        }
        prevAt = e.at as string;
        continue;
      }
      if (i === 0 && t.status !== "done") {
        // A done ticket may carry a TRIMMED history (archived/legacy shapes
        // keep only the closing review→done edge) — the creation rules bind
        // only to tickets still in flight.
        if (e.from !== null) fail("history[0].from must be null (the creation transition)");
        if (e.to !== "backlog" && e.to !== "waiting")
          fail("history[0].to must be backlog (or waiting for a directly-triaged import)");
      } else if (i > 0 && prevTo !== null && e.from !== prevTo) {
        fail(
          `history[${i}].from (${JSON.stringify(e.from)}) does not chain from history[${i - 1}].to (${JSON.stringify(prevTo)}) — duplicated or divergent edge (repair with: ticket.ts repair-history)`,
        );
      }
      prevAt = e.at as string;
      prevTo = e.to as Status;
    }
    if (hist.length > 0 && typeof t.created_at === "string" && (hist[0].at as string) >= t.created_at) {
      const minAt = hist.reduce((m: string, e) => ((e.at as string) < m ? (e.at as string) : m), hist[0].at as string);
      if (minAt < t.created_at) {
        fail(
          `ticket.created_at (${t.created_at}) postdates the earliest history entry (${minAt}) — reconcile with: ticket.ts repair-history`,
        );
      }
    }
  }
  // attempts must equal the number of failed → waiting transitions in history —
  // the field is a derived retry count, not independent state (T-20260917-003).
  // Action entries (v1.10.0) never count: their from/to are priorities or triage
  // values, not status hops.
  const expectedAttempts = (t.history as HistoryRecord[]).filter(
    (h) => !isActionEntry(h) && h.from === "failed" && h.to === "waiting",
  ).length;
  if (t.attempts !== expectedAttempts) {
    fail(
      `ticket.attempts (${t.attempts}) must equal the number of failed → waiting history transitions (${expectedAttempts})`,
    );
  }
  if (t.inputs !== undefined) {
    if (typeof t.inputs !== "object" || t.inputs === null) fail("ticket.inputs must be an object");
    for (const key of Object.keys(t.inputs as Record<string, unknown>)) {
      if (!INPUT_NAME_PATTERN.test(key)) fail(`ticket.inputs key fails allowlist: ${JSON.stringify(key)}`);
    }
  }
  // Upstream block validation (design 2026-10-01-upstream-request-mcp-design.md §5)
  if (t.upstream !== undefined) {
    if (t.kind !== "manual") fail("upstream block is allowed only on kind: manual");
    if (t.service !== undefined) fail("upstream tickets must not carry a service field");
    if (t.inputs !== undefined) fail("upstream tickets must not carry inputs");
    if (!/^U-\d{8}-\d{3,4}$/.test(t.id as string))
      fail(`upstream ticket id must match U-YYYYMMDD-NNN: ${JSON.stringify(t.id)}`);
    const u = t.upstream as Record<string, unknown>;
    // T-20261002-007 (M2): format checks — project identity, intake version/variant types.
    // v1.12.0 (tenant-loop design §3.3): the gateway tenant namespace joins —
    // a tenant filing carries its tenant id (gw-<12hex>) as the project key.
    if (
      typeof u.project !== "string" ||
      !(/^co-[a-z0-9-]{1,40}$/.test(u.project) || /^gw-[0-9a-f]{12}$/.test(u.project))
    ) {
      fail(
        `upstream.project must match ^co-[a-z0-9-]{1,40}$ or ^gw-[0-9a-f]{12}$ (tenant namespace, design 2026-11-08-gw-tenant-loop-and-hardening-design §3.3): ${JSON.stringify(u.project)}`,
      );
    }
    if (u.template_version !== undefined && u.template_version !== null && typeof u.template_version !== "string")
      fail("upstream.template_version must be a string or null");
    if (u.variant !== undefined && u.variant !== null && typeof u.variant !== "string")
      fail("upstream.variant must be a string or null");
    if (u.trust !== "untrusted") fail('upstream.trust must be "untrusted"');
    if (typeof u.source !== "string" || !/^project\/[a-z0-9-]+$/.test(u.source))
      fail(`upstream.source must match ^project/[a-z0-9-]+$: ${JSON.stringify(u.source)}`);
    if (u.source !== `project/${u.project}`)
      fail(`upstream.source must equal "project/${u.project}", got "${u.source}"`);
    if (u.suspected_layer !== "L1" && u.suspected_layer !== "L2" && u.suspected_layer !== "unsure")
      fail(`upstream.suspected_layer must be L1 | L2 | unsure`);
    if (typeof u.symptom !== "string" || u.symptom.length < 20 || u.symptom.length > 2000)
      fail("upstream.symptom must be 20-2000 chars");
    if (!Array.isArray(u.affected_paths)) fail("upstream.affected_paths must be an array");
    if (u.affected_paths.length === 0 || u.affected_paths.length > 10)
      fail("upstream.affected_paths must have 1-10 items");
    for (const p of u.affected_paths as unknown[]) {
      if (typeof p !== "string" || p.length > 200 || !/^(?!\/)(?!.*\.\.)[A-Za-z0-9._\-\/]+$/.test(p)) {
        fail(`upstream.affected_paths entry fails pattern: ${JSON.stringify(p)}`);
      }
    }
    if (u.local_workaround_diff !== undefined) {
      if (typeof u.local_workaround_diff !== "string" || u.local_workaround_diff.length > 8000)
        fail("upstream.local_workaround_diff must be ≤8000 chars");
    }
    if (u.repro !== undefined) {
      if (typeof u.repro !== "string" || u.repro.length > 2000) fail("upstream.repro must be ≤2000 chars");
    }
    if (
      u.identity_source !== undefined &&
      !(UPSTREAM_IDENTITY_SOURCES as readonly unknown[]).includes(u.identity_source)
    ) {
      fail(`upstream.identity_source must be one of: ${UPSTREAM_IDENTITY_SOURCES.join(", ")}`);
    }
    if (u.triage !== "inbox" && u.triage !== "ready") fail("upstream.triage must be inbox | ready");
    // T-20261002-007 (M2): triage↔status consistency — the store writes them in
    // step, so a file where they disagree is hand-editing or a crashed write.
    // v1.6.0 (U-20261006 runner batch): `running` joins the ready branch — a
    // triaged-ready upstream ticket claimed via `ticket.ts move <id> running`
    // is a legitimate tool-mediated state (the store wrote it), not a
    // hand-edit; the old rule made every claim of an upstream ticket wedge the
    // file into a state no ticket.ts command could touch.
    const triageStatusConsistent =
      u.triage === "inbox"
        ? t.status === "backlog" || t.status === "done"
        : t.status === "waiting" || t.status === "running" || t.status === "review" || t.status === "done";
    if (!triageStatusConsistent) {
      fail(
        `upstream.triage ${JSON.stringify(u.triage)} is inconsistent with status ${JSON.stringify(t.status)} (inbox ⇒ backlog|done; ready ⇒ waiting|running|review|done)`,
      );
    }
    if (typeof u.flagged !== "boolean") fail("upstream.flagged must be a boolean");
    if (!Array.isArray(u.triage_reasons)) fail("upstream.triage_reasons must be an array");
    if (typeof u.dedupe_key !== "string" || u.dedupe_key.length === 0)
      fail("upstream.dedupe_key must be a non-empty string");
    if (!Array.isArray(u.duplicates)) fail("upstream.duplicates must be an array");
    for (const dup of u.duplicates as unknown[]) {
      if (typeof dup !== "object" || dup === null) fail("upstream.duplicates entry must be an object");
      const d = dup as Record<string, unknown>;
      if (typeof d.project !== "string" || d.project.length === 0)
        fail("upstream.duplicates[].project must be a non-empty string");
      if (typeof d.at !== "string" || d.at.length === 0) fail("upstream.duplicates[].at must be a non-empty string");
    }
    if (t.status === "done" && u.resolution === undefined)
      fail("upstream ticket at status done requires upstream.resolution (T-20261002-007)");
    if (u.resolution !== undefined) {
      if (typeof u.resolution !== "object" || u.resolution === null) fail("upstream.resolution must be an object");
      const res = u.resolution as Record<string, unknown>;
      const validOutcomes = ["fixed", "rejected", "local-only", "duplicate"];
      if (!validOutcomes.includes(res.outcome as string))
        fail(`upstream.resolution.outcome must be one of: ${validOutcomes.join(", ")}`);
      // T-20261002-007 (M2): resolution shape — summary required, https pr_url, string template_version.
      if (typeof res.summary !== "string" || (res.summary as string).trim() === "")
        fail("upstream.resolution.summary must be a non-empty string");
      if (res.pr_url !== undefined && (typeof res.pr_url !== "string" || !/^https:\/\/\S+$/.test(res.pr_url))) {
        fail("upstream.resolution.pr_url must be an https URL");
      }
      if (
        res.template_version !== undefined &&
        (typeof res.template_version !== "string" || (res.template_version as string).trim() === "")
      ) {
        fail("upstream.resolution.template_version must be a non-empty string");
      }
    }
  }
}
