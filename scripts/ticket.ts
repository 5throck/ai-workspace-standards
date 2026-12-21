#!/usr/bin/env bun
// @version 1.33.0
// v1.33.0 (2026-12-21, T-20261214-004, spec docs/designs/2026-12-21-ticket-gate-enforce-flip-design.md):
//          default enforcement flip after the 14-day/10-transition soak gate
//          (DEC-20261214-01 and the ticket re-verification: 14.9-day soak, 103
//          governance post-gate done transitions all carrying evidence, 0
//          evidence-less, 0 blocking reconcile classes). TICKET_EVIDENCE_MODE now
//          defaults to enforce (unset/empty = enforce; explicit shadow remains
//          accepted for rollback) and TICKET_RECONCILE_MODE now defaults to enforce
//          (unset/empty = enforce; explicit report remains accepted for rollback).
//          No other behavior changed.
// v1.32.0 (2026-12-15, spec
//          docs/designs/2026-12-15-backport-delivery-parity-gate-design.md):
//          backport delivery parity gate. `resolve --outcome fixed` now refuses
//          (exit 1, before setUpstreamResolution — no ticket write or status
//          transition) when an in-scope affected path present under
//          Projects/<project>/<path> has an effective template copy
//          (templates/<variant>/<path> else templates/common/<path>) that is
//          missing (`not-delivered`), version-behind, or content-diverged
//          (< 0.85 normalized project-line coverage). Non-fixed outcomes skip;
//          project-absent and non-scope paths skip silently. `doctor` gains a
//          report-only "Backport delivery parity" arm re-checking live done
//          `fixed` upstream tickets against current workspace files; never
//          mutates, never changes the exit code. Shared pure derivation:
//          lib/delivery-parity.ts v1.0.0.
// v1.31.0 (2026-12-15, T-20261214-006 — spec
//          docs/designs/2026-12-15-ticket-create-manual-usage-design.md): create's usage
//          messages (no-arg, --manual missing title, unknown service id) now document both
//          forms side by side and name `--manual` as the default for non-executable work
//          (docs, skills, templates, governance) that has no runnable service in
//          services.yaml. No new ticket kind or store schema — the existing manual store is
//          the documented non-executable class.
// v1.30.0 (2026-12-07, T-20261207-014 — spec
//          docs/designs/2026-12-07-ticket-id-reservation-design.md): push-based id
//          reservation. `create` now claims its id on origin (refs/ticket-reservations/<ID>,
//          a content-free root commit) before writing, so two OPEN PRs can no longer mint
//          the same id — the residual T-20261207-013 recorded and the shape of all four
//          2026-12-07 renumbers. The store owns the allocation step
//          (helpers/ticket-store.ts v1.30.0 / helpers/ticket-id-reservation.ts v1.0.0);
//          this CLI gains the two surfaces it needs. (1) `reservation-prune [--apply]
//          [--id <T-id>]` — EXCLUSIVE, human-run cleanup: it deletes reservation refs
//          whose id is already on origin/main (redundant), and with --id one named ref
//          (an abandoned claim). Dry-run by default, the house idiom for a destructive
//          command. Nothing is ever pruned automatically during create. (2) `doctor` gains
//          the reservation arm — report-only: pending (reserved, not landed = an in-flight
//          PR claim), landed (a prune candidate), double-claimed (the id is held by a
//          ticket whose fingerprint differs from the reservation's — the collision seen
//          after the fact), unverified (a peer's commit object is not in this clone), and
//          duplicate ref names that decode to one sequence. The arm needs the network
//          (ls-remote) and says so instead of implying a clean state.
// v1.29.0 (2026-12-07, T-20261207-013 — spec
//          docs/designs/2026-12-07-ticket-id-allocation-design.md): doctor gains the
//          cross-checkout store arm — helpers/ticket-remote-store.ts v1.0.0
//          diffTicketStoreAgainstRemote() applied to origin/main. Report-only, like
//          every other arm: it never mutates and never changes the exit code. It
//          LISTS same-id identity divergences (same id, different fingerprint/kind/
//          title/service/created_at = a reissued id; one line per id naming both
//          paths), COUNTS same-identity content divergences (in-flight edits of the
//          ticket the branch carries — every landing edits its own ticket, so listing
//          them would bury the signal), and COUNTS ids present on origin/main but
//          absent locally (the lagging-checkout signal behind today's four
//          collisions). A view that is not readable is stated with its cause and the
//          fetch remedy instead of being silently skipped. `create` inherits the
//          store's typed refusals (REMOTE_ID_VIEW_UNAVAILABLE / REMOTE_ID_TAKEN).
// v1.28.0 (2026-12-07, merge of two deliveries — T-20261207-001 and T-20261206-003):
//          both note blocks follow, most recent first.
// v1.28.0 (2026-12-07, T-20261207-001 — spec
//          docs/designs/2026-12-07-citation-resolution-design.md): doctor's
//          referenced-id drift arm (helpers/ticket-drift.ts v1.3.2) prints the
//          new HISTORICAL arm — ids that resolve in no live store and no
//          archive but whose ticket file a HEAD-reachable commit added. Report
//          only, like the rest of the arm: never mutates, never changes the
//          exit code.
// v1.27.0 (2026-12-07, T-20261206-003): `show` renders the stored `result` on any
//          status (indented multi-line, matching the description/evidence
//          precedent) so a non-done record — a `waiting` deferral is the
//          motivating case — is readable without opening the YAML; `list` and
//          `board` stay one-line. Absence prints nothing. Store-side partner:
//          helpers/ticket-store.ts v1.28.0 persists a supplied result on any
//          transition.
// v1.26.0 (2026-12-06, merge of two deliveries): fleet-wide delegation filing,
//          the change-request approval gate, ticket identity reconcile, and
//          completion evidence now share one CLI. Note blocks for both sides
//          follow.
// v1.25.0 (2026-12-06, QA re-verification M-4): `--security-decisions-dir` is
//          honoured only under the TICKET_WORKSPACE_ROOT test seam; a production
//          call passing it is a usage error before any ticket read or write.
// v1.24.0 (2026-12-06, QA H-1 / M-1): `change-request review` derives the
//          co-security decisions directory (override --security-decisions-dir),
//          and maps co-security's operational state to a fail-closed tri-state
//          (unreadable/RECOVERY -> UNAVAILABLE, absent -> NOT-ATTESTED).
// v1.24.0 (2026-12-06, spec docs/designs/2026-12-06-ticket-identity-reconcile-design.md):
//          ticket identity reconcile. `reconcile [--check] [--apply] [--backfill]` —
//          dry-run by default (report + plan, nothing written); `--check` is read-only
//          and lock-free (the /sync pre-commit band contract) and its exit code follows
//          TICKET_RECONCILE_MODE (report|enforce, default report; an unrecognised value
//          fails loudly naming the two legal values); `--apply` executes the plan under
//          the store's existing lock; `--backfill` is a modifier on `--apply` (without
//          it the backfill is planned and nothing is written). `--check` also runs the
//          same-path precondition (git ls-files -u -- tickets/governance) — the only
//          moment a merge-side identity loss is visible. `doctor` gains a report-only
//          identity arm (counts only, never mutates, never changes the exit code).
//          Amendment §12: a settled pair prints as `acknowledged` (advisory), `doctor`
//          counts acknowledged pairs, and `--apply --backfill` surfaces a refused
//          backfill (a live unreadable record withholds the whole-corpus write).
// v1.23.0 (2026-12-06, spec docs/designs/2026-12-06-ticket-completion-evidence-design.md):
//          completion evidence. `move <id> done ... [--evidence "<text>"]...` — a
//          repeatable flag collecting one executed check plus its observed outcome per
//          entry (stored on the optional `evidence` field, ticket-schema v1.15.0, via
//          ticket-store v1.23.0, done transition only). `TICKET_EVIDENCE_MODE`
//          (`shadow`|`enforce`, default shadow; unrecognised values fail loudly) is the
//          process-scoped enforcement switch; it lives HERE beside the existing
//          --result gate because a per-invocation flag would be self-bypassable, and
//          shadow prints a one-line stderr advisory instead of blocking. `--force`
//          does not bypass enforce mode. Shape is validated in every mode (bare flag,
//          >20 entries, an entry over 500 chars after trim, or --evidence on a
//          non-done transition are usage errors). `show` renders an Evidence block
//          when the field is present; `doctor` gains a report-only arm listing done
//          tickets with no evidence (upstream tickets carrying upstream.resolution are
//          excluded — that block is their structured closeout evidence).
// v1.23.0 (2026-12-06, spec
//          docs/designs/2026-12-06-spoke-delegation-improvement-gate-design.md
//          §6.1 / ADR-0103 Amendment 1 A1.2): `create --parent-ticket <T-|U-id>`
//          writes delegation.parent_ticket for a Path-two review ticket and
//          passes the registry hub set to the store's write-time checks
//          (PARENT_TICKET_INVALID / PARENT_TICKET_REQUIRED). Shape is checked
//          here; existence and Path-one identity are the store's job.
// v1.22.0 (2026-12-06, spec
//          docs/designs/2026-12-06-spoke-delegation-improvement-gate-design.md):
//          fleet-wide delegation filing + the change-request approval gate.
//          (1) `create --requester <co-*> [--hub <hub>]` — the filing spoke,
//          validated as a real Projects/<id> inside this root and written as
//          delegation.requesting_project; create also switches the hub gate to
//          effectiveFilingState (§3.2: only a live UNAVAILABLE declaration
//          refuses; NOT-ATTESTED queues with an informational line). (2)
//          write-time hub identity: `--hub` on create and every change-request
//          subcommand must name a hub_topology.hubs[] hub (enforced); the
//          variant.json hub block and template-version.txt semver ship as WARN
//          for one delivery wave (DELEGATION_HUB_IDENTITY_MODE=enforce flips
//          them; absent registry skips check 1 for legacy checkouts). (3)
//          `change-request file|review|approve|reject|supersede <id>` with the
//          hub-pm / root-pm actor grammar and the typed refusal codes, plus
//          `approval-verify <id> --project <co-spoke> [--sha <hex>]` (exit 3
//          with a stable code when the proof fails §4.8). (4) `doctor` gains a
//          per-hub waiting-delegation queue-depth row (§3.3, report-only).
// v1.21.0 (2026-12-02): content acknowledgement and override receipt support.
// v1.20.0 (2026-11-29, T-20261129-028 — spec
//          docs/designs/2026-11-29-ticket-store-root-resolution-design.md):
//          `mirror-store --from <workspaceRoot> [--dry-run]` — the sanctioned
//          byte-identical store mirror for fresh-worktree landing trains
//          (helpers/ticket-store.ts v1.20.0 mirrorTicketStore): copies the
//          live store's four subtrees (service live + archive, governance
//          live + archive) from the source workspace into THIS tree, source
//          pair-locked, byte-identical, all-or-nothing on conflicting target
//          files, lock objects/tmp residue excluded, nothing staged. The
//          store-resolution companion to restore-file (v1.19.0): restore-file
//          repairs one named ticket file; mirror-store brings the whole store
//          present so the dev-sync 3.87/3.88 citation gates resolve in the
//          invoking tree. `--from` is required (explicitness — the operator
//          knows the main checkout; the command never guesses it). dev-sync
//          auto-mirror was ruled OFF (gates stay read-only/lock-free); the
//          3.87/3.88 fix strings name this subcommand instead. Apply-train
//          dogfood amendment (same day): `--absent-only` — copy only files
//          the target tree lacks, never overwrite, conflicts listed loudly —
//          the sanctioned form of the 2026-11-29 trains' selective remedy,
//          needed when the main checkout carries another branch's in-flight
//          tracked-ticket edits (wholesale mirror would graft them; the
//          default all-or-nothing refusal correctly blocks that but also
//          withholds the conflict-free gitignored/untracked payload a fresh
//          worktree actually lacks).
// v1.19.0 (2026-11-29, T-20261129-021 — spec
//          docs/designs/2026-11-29-ticket-lock-semaphore-v2-design.md §3-C/§3-D,
//          DEC-20261129-005): two surface additions. (1) `restore-file
//          <sourcePath> [storeDir]` — the sanctioned LOCKED byte-identical
//          restore (helpers/ticket-store.ts restoreTicketFile, pair-locked:
//          id-pattern guard, live-target exists-refusal, write-to-temp +
//          renameSync copy, schema-validate warn-only) so gate-repair flows
//          replace raw `cp` (dev-sync 3.88's guidance names this subcommand);
//          storeDir derives from the source path when omitted (a
//          governance/-segment path → governance store, else service store).
//          (2) `doctor` gains the Locks section — inspectTicketLocks per store
//          (held/free/stale, holder, mode) plus the resolved lock mode
//          (doctor-only ruling: no standalone locks subcommand until
//          demonstrated need; the dispatch's "status" arm — no status
//          subcommand exists, doctor is the diagnostic surface).
// v1.18.0 (2026-11-29, T-20261129-013 — spec
//          docs/designs/2026-11-29-ticket-manual-description-design.md, DEC-20261129-002):
//          `--description "<text>"` joins the manual-create branch (passed through to
//          createTicket; bare flag is a usage error) and `show` renders a Description
//          block when the field is present — show-only per the Q2 ruling, `list` stays
//          one-line. Service path untouched (its multi-paragraph surface remains
//          `--inputs '{"description": ...}'`).
// v1.17.0 (2026-11-27, T-20261127-001a — spec
//          docs/designs/2026-11-27-ticket-store-drift-and-nextid-design.md §3.2):
//          doctor's referenced-id drift arm gains the AMBIGUOUS block (report-only,
//          the diagnostic surface decision (ii)): cited ids resolving in MULTIPLE
//          stores/archives (helpers/ticket-drift.ts v1.1.0 ambiguous findings, typed
//          AmbiguousTicketError from helpers/ticket-store.ts v1.16.0) print with both
//          paths and the qualify-or-de-duplicate fix, separated from the unresolved
//          silent-loss block. No store/CLI semantics changed in this file.
// v1.16.0 (2026-11-08, spec docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md
//          §3.3, WP1): the reprioritize --actor grammar accepts
//          `spoke-tenant:gw-<12hex>` (gateway tenant agents). A tenant actor follows
//          the identical write rules as spoke-pm — P0/urgent stays user-only,
//          +1 level per ticket per 24h, violations feed the 3-strike counter keyed
//          on the tenant id — so only the usage/error strings and the grammar
//          delegation changed (policy itself lives in helpers/reprioritize.ts v1.1.0).
// v1.15.0 (2026-11-05, spec docs/designs/2026-11-04-project-loss-hardening-design.md
//          §5.3, T-20261104-004 item 3): two changes. (1) create gains
//          --allow-duplicate — the ONLY surface for the store-level duplicate
//          refusal (DuplicateTicketError on an exact normalized-title match
//          across both stores, DEC-20261104-02 ruling 5): the store refuses by
//          default so the MCP create path inherits it, and the override belongs
//          to the human-facing CLI for the legitimate re-file-after-archive case.
//          (2) doctor gains the referenced-id drift arm — cited ticket ids in
//          memory/*.md that resolve in NO store or archive are reported
//          (report-only here; the machine-enforced FATAL trigger is the dev-sync
//          step, design §5.3b decision (i)). This is the diagnostic surface the
//          runner closeout protocol already consults.
// v1.14.0 (2026-11-02, spec docs/designs/2026-11-01-hub-consolidation-design.md
//          §4.5, Phase 3.5): create gains --hub <name> — writes the optional
//          `hub` metadata field (ticket-schema v1.11.0) and gates delegated
//          ticket creation on the hub's lifecycle state: a hub whose state file
//          reads UNAVAILABLE (declared, or an expired TTL lease — design §3.3)
//          refuses with a typed error and NO write; an absent state file allows
//          (not yet bootstrapped through the Phase 3.5 flow). State file path:
//          <root>/Projects/<hub>/.pipeline-state/hub-<hub>.state.json.
// v1.13.0 (2026-11-02, spec docs/designs/2026-11-01-hub-consolidation-design.md §5,
//          Phase 3a kanban core): delegation kanban alias layer — create gains
//          --priority-alias P0|P1|P2|P3 (maps through docs/templates/
//          hub-kanban-aliases.json; mutually exclusive with --priority); new
//          `reprioritize <id> --priority <alias-or-enum> --actor <user|hub-pm|
//          spoke-pm:NAME>` command (P0 user-only hard error; spoke +1 level per
//          ticket per 24h; violations feed the 3-strike counter in the gitignored
//          .pipeline-state/hub-reprioritize-strikes.json — a frozen project's raises
//          are refused with a typed error); triage bypasses the human inbox step for
//          sev=SEV1 upstream tickets (auto-ready + history[] marker; SEV2/no-sev do
//          NOT bypass — negative-tested). Store: helpers/reprioritize.ts v1.0.0.
// v1.12.0 (2026-10-29, T-20261029-001): doctor arms the prose-fragment lint —
//          scans every ticket's result + upstream.resolution.summary with the
//          report-only corruptedProseFinding() detector (ticket-schema v1.9.0)
//          and lists corrupted records for the sanctioned re-render; doctor
//          never mutates, and validateTicket stays prose-blind so the store
//          keeps reading records that already carry the corruption.
// v1.11.0 (2026-10-26, T-20261026-015, finding #19): create input validation —
//           --priority must be in the canonical PRIORITIES enum and --not-before
//           must be a real ISO YYYY-MM-DD date; invalid input is a usage error
//           with exit 1 BEFORE any write (a bad --priority used to reach the
//           store's schema check only after the id file was wx-created, leaving
//           a zero-byte CORRUPT ticket behind).
// v1.10.0 (T-20261007-004): one-off legacy-history repair — `repair-history` subcommand (dry-run default) rewrites corrupt history[] chains into the canonical chronological shape; also documented in the usage text.
// v1.9.1 (2026-10-04): provenance comment path updated — docs/superpowers/specs moved under docs/archive/superpowers (docs consolidation).
// v1.9.0 (2026-10-04, spec docs/designs/2026-10-04-ticket-archive-design.md): `archive`
//           subcommand — a done ticket dwells >= 7 days (--days N) then moves into
//           <store>/archive (service: tickets/archive, governance: tickets/governance/archive).
//           Dry-run by default, --apply executes, --restore <id> reverses one move.
//           `list --archived` scans the archive directories; ids resolve through the store's
//           archive fallback so `show` keeps working after archiving; doctor reports the count.
// v1.8.0 (2026-10-02, T-20261002-010 M10): list — upstream listings sort flagged tickets first, mark them [FLAGGED], and print inbox/ready/flagged counts (design §9 L3).
// v1.7.0 (2026-10-01, T-20261001-017): `show` falls back to readTicketRaw when schema
//           validation fails — a corrupt/hand-edited ticket renders with a loud banner
//           instead of an opaque schema error (repair path for the upstream flow).
// v1.6.0 (2026-10-01, T-20261001-016): `triage` and `resolve` subcommands — PM writes
//           upstream.triage / upstream.resolution without hand-editing YAML (§3.12);
//           TICKET_WORKSPACE_ROOT env is a test seam (pattern: UPSTREAM_INSTALL_HOME).
// v1.5.2 (2026-10-01, security review): boundary escaping runs on an NFKC-folded copy and neutralizes
//           angle-bracket lookalikes that NFKC does not fold.
// v1.5.1 (2026-10-01): boundary-tag escaping is case-insensitive, whitespace-tolerant and
//           escapes every `<untrusted-upstream-request` variant; opening tag carries id/project/flagged
//           attributes (design §9 L3); non-upstream `title` guarded in show.
// @l2-propagate: false
// ticket.ts — CLI for the Phase A Service Ticket + Kanban system (workspace root only).
// Usage: bun scripts/ticket.ts <command> [args]
//   move <id>: <id> may be bare (resolved against both stores; ambiguous ids error)
//   or explicitly prefixed as service/<id> / governance/<id> (T-20261001-009).
//   move <id> done additionally accepts repeatable --evidence "<check> → <outcome>"
//   (v1.23.0); TICKET_EVIDENCE_MODE=shadow|enforce (default enforce since v1.33.0;
//   explicit shadow remains accepted for rollback) controls whether missing evidence
//   blocks the closure.
//   reconcile [--check] [--apply] [--backfill] reports and repairs ticket identity
//   collisions (v1.24.0); TICKET_RECONCILE_MODE=report|enforce (default enforce since
//   v1.33.0; explicit report remains accepted for rollback) controls whether /sync's
//   reconcile --check blocks on a blocking class.
//   show <id>: display full ticket with upstream request boundary tags when present.
// Design: docs/archive/superpowers/specs/2026-07-16-service-ticket-kanban-design.md,
//         docs/designs/2026-08-16-governance-backlog-design.md (not_before / --ready / --kind),
//         docs/designs/2026-10-01-upstream-request-mcp-design.md (§14.1)

import { resolve, join, dirname, relative, isAbsolute, sep } from "node:path";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { spawnSync } from "node:child_process";
import {
  createTicket,
  listTickets,
  moveTicket,
  nextServiceTicket,
  staleRunningTickets,
  loadCatalog,
  DEFAULT_ATTEMPTS_CAP,
  resolveTicketLocation,
  readTicket,
  readTicketRaw,
  setUpstreamTriage,
  setUpstreamResolution,
  archiveDirFor,
  archiveCandidates,
  archiveTickets,
  restoreTicket,
  restoreTicketFile,
  mirrorTicketStore,
  inspectTicketLocks,
  resolveTicketLockMode,
  DEFAULT_ARCHIVE_DAYS,
  repairTicketHistory,
  loadKanbanAliases,
  reprioritizeTicket,
  autoReadySev1Ticket,
  DuplicateTicketError,
  addTicketContentReceipts,
  fileChangeRequest,
  reviewChangeRequest,
  approveChangeRequest,
  approveChangeRequestEscalated,
  rejectChangeRequest,
  supersedeChangeRequest,
  verifyApproval,
  parseChangeRequestActor,
  ChangeRequestRefusedError,
  planTicketReconcile,
  applyTicketReconcile,
  type ReconcilePlan,
} from "./helpers/ticket-store.ts";
import { driftCheck } from "./helpers/ticket-drift.ts";
import { diffTicketStoreAgainstRemote, resolveRemoteTicketStoreView } from "./helpers/ticket-remote-store.ts";
import {
  RESERVATION_REF_PREFIX,
  applyReservationPrune,
  listReservations,
  planReservationPrune,
  readReservationState,
  reservationRef,
} from "./helpers/ticket-id-reservation.ts";
import { dump } from "js-yaml";
import type { Priority, Status, Kind, Ticket, SecurityVerdict } from "./helpers/ticket-schema.ts";
import {
  PRIORITIES,
  computeFingerprint,
  corruptedProseFinding,
  isActionEntry,
  resolvePriorityInput,
} from "./helpers/ticket-schema.ts";
import { parseActor, ReprioritizeRefusedError } from "./helpers/reprioritize.ts";
import { effectiveFilingState, effectiveOperationalState, readState, HubStateError } from "./helpers/hub-state.ts";
import { evaluateDeliveryParity, isParityScopePath, type DeliveryParityFinding } from "./lib/delivery-parity.ts";

// Test seam (T-20261001-016): TICKET_WORKSPACE_ROOT redirects the tickets/ root for
// subprocess CLI tests — same pattern as the installer's UPSTREAM_INSTALL_HOME.
// Never set it in normal operation; the default is always the script's own workspace.
const workspaceRoot = process.env.TICKET_WORKSPACE_ROOT
  ? resolve(process.env.TICKET_WORKSPACE_ROOT)
  : resolve(import.meta.dir, "..");
// Service tickets: ephemeral execution-queue instances (tickets/*.yaml is gitignored — Task 8).
const ticketsDir = join(workspaceRoot, "tickets");
// Manual (Governance Backlog) tickets: deliberately git-tracked so deferred decisions survive
// across sessions/machines. `tickets/*.yaml` only ignores direct children, not this subdirectory —
// see docs/designs/2026-08-16-governance-backlog-design.md.
const governanceDir = join(ticketsDir, "governance");
const catalogPath = join(workspaceRoot, "services.yaml");

/** kind: manual tickets live in governanceDir; kind: service tickets live in ticketsDir.
 * Used by commands (move) that take only an id, not a kind. Delegates to the
 * store-level resolver (T-20261001-009): a bare id present in BOTH stores is
 * ambiguous and errors; `service/<id>` / `governance/<id>` pick one explicitly. */
function resolveTicketDir(id: string): { dir: string; id: string } {
  const loc = resolveTicketLocation(ticketsDir, governanceDir, id);
  return { dir: loc.dir, id: loc.id };
}

// ── v1.22.0: hub identity + the change-request gate (design 2026-12-06 §2.4) ──

/** hub_topology.hubs[] names from docs/workspace-schema.json. An absent file or
 * section is a clean no (the legacy-checkout convention loadHubTopology uses) —
 * check 1 then skips instead of bricking every filing in a checkout with no
 * registry. A malformed schema refuses: fail closed on a broken registry. */
function registryHubNames(): string[] {
  const schemaPath = join(workspaceRoot, "docs", "workspace-schema.json");
  if (!existsSync(schemaPath)) return [];
  let schema: Record<string, unknown>;
  try {
    schema = JSON.parse(readFileSync(schemaPath, "utf-8")) as Record<string, unknown>;
  } catch (err) {
    fail(`docs/workspace-schema.json is not valid JSON: ${(err as Error).message}`);
  }
  const topology = schema["hub_topology"] as Record<string, unknown> | undefined;
  const hubs = topology?.["hubs"];
  if (!Array.isArray(hubs)) return [];
  return hubs
    .map((row) => (row && typeof row === "object" ? (row as Record<string, unknown>)["name"] : undefined))
    .filter((name): name is string => typeof name === "string");
}

/** One delivery wave of shadow for checks 2-3 (§2.4 "Shadow first"); step 6 of
 * the rollout flips this with DELEGATION_HUB_IDENTITY_MODE=enforce. */
function hubIdentityMode(): "warn" | "enforce" {
  return (process.env.DELEGATION_HUB_IDENTITY_MODE ?? "warn").trim().toLowerCase() === "enforce" ? "enforce" : "warn";
}

/** Checks 2-3 of §2.4: the deployed project copy must carry the hub identity
 * (`hub.role: "hub"`, `hub.domain: <hub>`) and a parseable template version. */
function hubIdentityViolations(hub: string): string[] {
  const violations: string[] = [];
  const hubDir = join(workspaceRoot, "Projects", hub);
  try {
    const variant = JSON.parse(readFileSync(join(hubDir, "variant.json"), "utf-8")) as Record<string, unknown>;
    const block = variant["hub"] as Record<string, unknown> | undefined;
    if (!block || block["role"] !== "hub") {
      violations.push(`Projects/${hub}/variant.json has no hub block with role "hub"`);
    } else if (block["domain"] !== hub) {
      violations.push(`Projects/${hub}/variant.json hub.domain is ${JSON.stringify(block["domain"])}, expected ${hub}`);
    }
  } catch {
    violations.push(`Projects/${hub}/variant.json is missing or unparseable`);
  }
  const versionPath = join(hubDir, "template-version.txt");
  if (!existsSync(versionPath)) {
    violations.push(`Projects/${hub}/template-version.txt is missing`);
  } else {
    const line = readFileSync(versionPath, "utf-8")
      .split("\n")
      .find((l) => l.startsWith("version="));
    const version = line?.slice("version=".length).trim() ?? "";
    if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
      violations.push(`Projects/${hub}/template-version.txt version= is not MAJOR.MINOR.PATCH`);
    }
  }
  return violations;
}

/** §2.4 write-time hub identity. Check 1 enforces now; checks 2-3 warn for one
 * wave. Never called from validateTicket — read paths must keep serving the
 * seven legacy governance tickets whose `hub` names a spoke. */
function assertHubIdentity(hub: string): void {
  const names = registryHubNames();
  if (names.length > 0 && !names.includes(hub)) {
    fail(
      `refused: '${hub}' is not a hub_topology.hubs[] hub (registry: ${names.join(", ")}) — delegation routes only to a hub`,
    );
  }
  const violations = hubIdentityViolations(hub);
  if (violations.length === 0) return;
  if (hubIdentityMode() === "enforce") {
    fail(`refused: hub identity check failed for '${hub}': ${violations.join("; ")}`);
  }
  for (const v of violations) {
    console.warn(
      `⚠️  hub identity (shadow, one delivery wave — set DELEGATION_HUB_IDENTITY_MODE=enforce to refuse): ${v}`,
    );
  }
}

/** §2.4 requester stamping: shape, real Projects/<id> child of this root, and
 * never the target hub itself. Identity is attested, not authenticated. */
function validateRequester(requester: string, hub: string | undefined): void {
  if (!/^co-[a-z0-9-]{1,40}$/.test(requester)) {
    fail(`--requester must match co-<slug> (got: ${requester})`);
  }
  if (hub !== undefined && requester === hub) {
    fail(`--requester must not name the target hub '${hub}' — a spoke never delegates to itself`);
  }
  const projectDir = join(workspaceRoot, "Projects", requester);
  if (!existsSync(projectDir)) {
    fail(`--requester '${requester}' has no Projects/${requester} directory in this workspace root`);
  }
  const projectsRoot = realpathSync(join(workspaceRoot, "Projects"));
  const real = realpathSync(projectDir);
  const rel = relative(projectsRoot, real);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) {
    fail(`--requester '${requester}' does not resolve to a real path inside Projects/`);
  }
}

function failRefusal(err: ChangeRequestRefusedError): never {
  console.error(`❌ change-request refused [${err.code}]: ${err.message}`);
  process.exit(1);
}

const [, , cmd, ...rest] = process.argv;

const BOOLEAN_FLAGS = new Set([
  "manual",
  "force",
  "json",
  "html",
  "ready",
  "confirm-reviewed",
  "archived",
  "apply",
  "allow-duplicate",
  "dry-run",
  "absent-only",
  "touches-auth-surface",
]);

function parseFlags(args: string[]): { positional: string[]; flags: Record<string, string | boolean> } {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith("--")) {
      const key = args[i].slice(2);
      const next = args[i + 1];
      if (!BOOLEAN_FLAGS.has(key) && next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else flags[key] = true;
    } else positional.push(args[i]);
  }
  return { positional, flags };
}

function contentReceipts(args: string[]): { acknowledgements: string[]; overrides: string[] } {
  const result = { acknowledgements: [] as string[], overrides: [] as string[] };
  for (let i = 0; i < args.length; i++) {
    if (args[i] !== "--content-ack" && args[i] !== "--content-override") continue;
    const value = args[++i];
    if (!value || value.startsWith("--")) fail("content receipt requires a rule@field#occurrence=value argument");
    (args[i - 1] === "--content-ack" ? result.acknowledgements : result.overrides).push(value);
  }
  return result;
}

/** v1.23.0 (spec 2026-12-06-ticket-completion-evidence §3.2): repeatable
 * `--evidence "<text>"` collection from raw argv. `parseFlags` keeps only the LAST
 * duplicate, so the list is read the way contentReceipts() reads its flags. A bare
 * flag, or a value beginning with `--`, is a usage error — this is the same parser
 * limitation `--result` documents, and silently dropping an explicitly supplied
 * completion artifact would be worse than a loud refusal. */
function evidenceValues(args: string[]): string[] {
  const values: string[] = [];
  // An inline `--evidence=<text>` form is refused loudly rather than dropped:
  // parseFlags would treat it as an unrelated boolean, the transition would
  // succeed, and the operator's record would vanish with only the generic
  // absence advisory — a silent drop, which the design forbids.
  for (const arg of args) {
    if (arg.startsWith("--evidence=")) {
      fail('--evidence does not take an inline value: use --evidence "<text>" (repeat the flag for multiple entries)');
    }
  }
  for (let i = 0; i < args.length; i++) {
    if (args[i] !== "--evidence") continue;
    const value = args[++i];
    if (!value || value.startsWith("--")) {
      fail('--evidence requires a value: --evidence "<check> → <outcome>"');
    }
    values.push(value);
  }
  return values;
}

/** v1.23.0 (spec 2026-12-06-ticket-completion-evidence §3.3): completion-evidence
 * enforcement switch. `enforce` (default since v1.33.0, T-20261214-004; unset or
 * empty) refuses a done transition with no evidence; an explicit `shadow` accepts and
 * stores evidence but never blocks absence (rollback override). An unrecognised value
 * fails loudly — a typo'd env must not silently pick a mode (same posture as
 * TICKET_LOCK_MODE in the store). An env var rather than a flag because a per-invocation
 * flag is chosen by the same caller the gate constrains. */
function resolveEvidenceMode(): "shadow" | "enforce" {
  const raw = (process.env.TICKET_EVIDENCE_MODE ?? "").trim().toLowerCase();
  if (raw === "" || raw === "enforce") return "enforce";
  if (raw === "shadow") return "shadow";
  fail(`TICKET_EVIDENCE_MODE must be shadow|enforce (got: ${JSON.stringify(process.env.TICKET_EVIDENCE_MODE)})`);
}

const EVIDENCE_MAX_ENTRIES = 20;
const EVIDENCE_MAX_ENTRY_CHARS = 500;

/** v1.24.0 (spec 2026-12-06-ticket-identity-reconcile §3.7): reconcile gate mode.
 * `enforce` (default since v1.33.0, T-20261214-004; unset or empty) exits 1 when any
 * blocking finding exists; an explicit `report` prints every finding and always exits 0
 * (rollback override). Any other value fails loudly — a typo'd env must not silently
 * choose a mode (same posture as TICKET_LOCK_MODE and TICKET_EVIDENCE_MODE). Read here,
 * inside `reconcile`, so a manual run and the /sync step obey one definition. */
function resolveReconcileMode(): "report" | "enforce" {
  const raw = (process.env.TICKET_RECONCILE_MODE ?? "").trim().toLowerCase();
  if (raw === "" || raw === "enforce") return "enforce";
  if (raw === "report") return "report";
  fail(`TICKET_RECONCILE_MODE must be report|enforce (got: ${JSON.stringify(process.env.TICKET_RECONCILE_MODE)})`);
}

/** The same-path precondition (design §3.7): an unmerged path under
 * tickets/governance is a blocking `unmerged` finding — the only moment a merge-side
 * identity loss is still visible. Skipped outside a git work tree. */
function unmergedGovernancePaths(root: string): string[] {
  if (!existsSync(join(root, ".git"))) return [];
  const res = spawnSync("git", ["-C", root, "ls-files", "-u", "--", "tickets/governance"], {
    encoding: "utf-8",
  });
  if (res.error !== undefined || res.status !== 0) return [];
  const paths = new Set<string>();
  for (const line of String(res.stdout ?? "").split("\n")) {
    if (line.trim() === "") continue;
    // "<mode> <sha> <stage>\t<path>"
    const path = line.slice(line.indexOf("\t") + 1).trim();
    if (path !== "") paths.add(path);
  }
  return [...paths].sort();
}

/** Renders one reconcile report (design §3.4 output shape). Print-only — a dry run
 * names exactly what `--apply` would do. */
function printReconcileReport(
  plan: ReconcilePlan,
  opts: { unmerged: string[]; check: boolean; mode: "report" | "enforce" },
): void {
  const findings = plan.findings;
  const unmergedFindings = opts.unmerged.map((path) => ({ path }));
  const total = findings.length + unmergedFindings.length;
  console.log(`Ticket identity reconcile — ${total} finding(s) across ${plan.scannedFiles} scanned file(s)`);
  if (total === 0) console.log("No ticket identity findings.");

  for (const f of findings) {
    if (f.verdict === "unfingerprinted") {
      console.log(
        `📝 unfingerprinted  ${f.ids.length} live governance ticket(s) — run 'reconcile --apply --backfill' (own change)`,
      );
      continue;
    }
    if (f.verdict === "duplicate-file") {
      console.log(`🗂  duplicate-file   ${f.detail}`);
      continue;
    }
    if (f.verdict === "title-similar") {
      console.log(`⚠️  title-similar    ${f.detail}`);
      continue;
    }
    if (f.verdict === "unparseable") {
      // Amendment §12.3: only a LIVE unparseable record blocks. An archived one is
      // immutable history and is labelled advisory rather than reading as a failure.
      console.log(
        `${f.blocking ? "❌" : "⚠️ "} unparseable      ${f.detail}${f.blocking ? "" : " (advisory — archived history)"}`,
      );
      continue;
    }
    if (f.verdict === "reallocation-incomplete") {
      console.log(`❌ reallocation-incomplete  ${f.detail}`);
      continue;
    }
    if (f.verdict === "duplicate") {
      console.log(`🔁 duplicate        ${f.detail}`);
      continue;
    }
    if (f.verdict === "duplicate-acknowledged") {
      console.log(`✅ acknowledged     ${f.detail}`);
      continue;
    }
    console.log(`💥 id-collision     ${f.detail}`);
  }
  for (const u of unmergedFindings) {
    console.log(
      `❌ unmerged         ${u.path} — resolve the merge, keep both identities where they differ, then run 'reconcile --apply'`,
    );
  }
  for (const action of plan.reallocations) {
    console.log(`                    reallocate ${action.fromId} → ${action.toId}`);
  }
  for (const completion of plan.completions) {
    console.log(
      `                    complete interrupted reallocation ${completion.fromId} → ${completion.toId} (remove ${completion.removePath})`,
    );
  }
  const blocking = findings.filter((f) => f.blocking).length + unmergedFindings.length;
  if (opts.check && blocking > 0) {
    console.log(
      opts.mode === "report"
        ? `BLOCKING (would fail under enforce): ${blocking} finding(s).`
        : `BLOCKING: ${blocking} finding(s) — exit 1 (TICKET_RECONCILE_MODE=enforce).`,
    );
  } else if (!opts.check) {
    console.log(
      `Plan: ${plan.reallocations.length} reallocation(s), ${plan.backfills.length} backfill(s), ${plan.completions.length} completion(s). Re-run with --apply to execute.`,
    );
  }
}

function fail(msg: string): never {
  console.error(`❌ ${msg}`);
  process.exit(1);
}

// ── v1.32.0: backport delivery parity (design 2026-12-15) ──

/** Single path-segment guard for ticket-supplied project/variant names. */
function isSafePathSegment(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value) && !value.includes("..");
}

/** Effective template copy for a project path: variant template first, then
 *  templates/common. `project` is carried for call-site symmetry with the
 *  project source path. Returns null when neither copy exists. */
function resolveEffectiveTemplatePath(
  root: string,
  variant: string | null | undefined,
  _project: string,
  rel: string,
): string | null {
  if (variant && isSafePathSegment(variant)) {
    const variantPath = join(root, "templates", variant, rel);
    if (existsSync(variantPath)) return variantPath;
  }
  const commonPath = join(root, "templates", "common", rel);
  if (existsSync(commonPath)) return commonPath;
  return null;
}

/** Live comparison for one upstream ticket's affected in-scope paths. Paths
 *  absent under Projects/<project>/ are skipped; non-scope paths stay silent.
 *  Shared by the resolve closure gate and the doctor report-only arm. */
function collectLiveDeliveryParityFindings(
  root: string,
  upstream: NonNullable<Ticket["upstream"]>,
): DeliveryParityFinding[] {
  const findings: DeliveryParityFinding[] = [];
  const project = upstream.project;
  if (!project || !isSafePathSegment(project)) return findings;
  const variant = upstream.variant ?? null;
  for (const rel of upstream.affected_paths ?? []) {
    if (!isParityScopePath(rel)) continue;
    const projectPath = join(root, "Projects", project, rel);
    if (!existsSync(projectPath)) continue;
    let projectText: string;
    try {
      projectText = readFileSync(projectPath, "utf-8");
    } catch {
      continue;
    }
    const templatePath = resolveEffectiveTemplatePath(root, variant, project, rel);
    let templateText: string | null = null;
    if (templatePath !== null) {
      try {
        templateText = readFileSync(templatePath, "utf-8");
      } catch {
        templateText = null;
      }
    }
    findings.push(...evaluateDeliveryParity({ path: rel, projectText, templateText }));
  }
  return findings;
}

const CREATE_USAGE = [
  'usage: ticket.ts create --manual "<title>" [--priority low|normal|high|urgent] [--priority-alias P0|P1|P2|P3] [--not-before YYYY-MM-DD] [--description "<text>"] [--hub co-<slug> [--requester co-<slug> [--parent-ticket T-YYYYMMDD-NNN]]] [--allow-duplicate]',
  "         (non-executable work: docs, skills, templates, governance — no runnable service is needed)",
  '       ticket.ts create <service-id> [--priority ...] [--priority-alias P0|P1|P2|P3] [--inputs \'{"k":"v"}\'] [--hub co-<slug> [--requester co-<slug> [--parent-ticket T-YYYYMMDD-NNN]]]',
  "         (runnable service declared in services.yaml — currently: audit)",
].join("\n");

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Angle-bracket lookalikes that NFKC leaves untouched (NFKC itself folds U+FF1C/FF1E, U+FE64/FE65). */
const OPEN_LOOKALIKES = /[\u2039\u27E8\u27EA\u276E\u2329\u3008\u300A\u276C\u29FC\u02C2\u1438\u2770\uFF1C\uFE64]/g;
const CLOSE_LOOKALIKES = /[\u203A\u27E9\u27EB\u276F\u232A\u3009\u300B\u276D\u29FD\u02C3\u1433\u2771\uFF1E\uFE65]/g;

function escapeBoundaryTags(s: string): string {
  // Display-only fold: compatibility forms (fullwidth etc.) become ASCII so they cannot dodge the
  // tag match; lookalike brackets are neutralized outright. Then any boundary tag variant is escaped.
  const folded = s.normalize("NFKC").replace(OPEN_LOOKALIKES, "&lt;").replace(CLOSE_LOOKALIKES, "&gt;");
  return folded.replace(/<(\s*\/?\s*untrusted-upstream-request)/gi, "&lt;$1");
}

function formatUpstreamBlock(ticket: Ticket): string {
  if (!ticket.upstream) return "";
  const u = ticket.upstream;
  const lines: string[] = [];

  if (u.flagged) lines.push("🚩 FLAGGED - needs human review");

  lines.push(`<untrusted-upstream-request id="${ticket.id}" project="${u.project}" flagged="${u.flagged}">`);
  lines.push(`Project: ${u.project || "unknown"}`);
  lines.push(`Layer: ${u.suspected_layer}`);
  lines.push(`Triage: ${u.triage}`);
  if (u.triage_reasons && u.triage_reasons.length > 0) {
    lines.push(`Reasons: ${u.triage_reasons.join(", ")}`);
  }
  lines.push("");
  lines.push("Symptom:");
  lines.push(escapeBoundaryTags(u.symptom));
  lines.push("");
  if (u.affected_paths && u.affected_paths.length > 0) {
    lines.push(`Affected paths: ${u.affected_paths.join(", ")}`);
    lines.push("");
  }
  if (u.repro) {
    lines.push("Repro:");
    lines.push(escapeBoundaryTags(u.repro));
    lines.push("");
  }
  if (u.local_workaround_diff) {
    lines.push("Local workaround:");
    lines.push(escapeBoundaryTags(u.local_workaround_diff));
    lines.push("");
  }
  lines.push(`</untrusted-upstream-request>`);

  return lines.join("\n");
}

try {
  switch (cmd) {
    case "create": {
      const { positional, flags } = parseFlags(rest);
      // T-20261026-015 (finding #19): validate create inputs BEFORE any write.
      // A bad --priority used to reach createTicket, whose schema check throws
      // only after the id file was wx-created — leaving a zero-byte ticket that
      // reads back as CORRUPT — and a shape-passing but impossible --not-before
      // (2026-13-45) was written verbatim. Both are refused here: usage error,
      // exit 1, nothing written.
      const priorityFlag = flags.priority;
      if (priorityFlag !== undefined && !(PRIORITIES as readonly string[]).includes(String(priorityFlag))) {
        fail(`--priority must be one of ${PRIORITIES.join("|")} (got: ${priorityFlag})`);
      }
      // v1.13.0 (hub-consolidation §5.1): delegation kanban alias on create —
      // P0|P1|P2|P3 maps through docs/templates/hub-kanban-aliases.json onto the
      // canonical enum. Mutually exclusive with --priority (one input, one surface).
      // The CLI is the user's surface, so P0 is allowed here (agent actors must use
      // reprioritize, where P0 is a hard error).
      const aliasFlag = flags["priority-alias"];
      let aliasPriority: Priority | undefined;
      if (aliasFlag !== undefined) {
        if (priorityFlag !== undefined) fail("--priority and --priority-alias are mutually exclusive — pass one");
        const aliases = loadKanbanAliases(workspaceRoot);
        const mapped = aliases.priorityAliases[String(aliasFlag)];
        if (mapped === undefined) {
          fail(`--priority-alias must be one of ${Object.keys(aliases.priorityAliases).join("|")} (got: ${aliasFlag})`);
        }
        aliasPriority = mapped;
      }
      const priority = aliasPriority ?? (priorityFlag as Priority | undefined) ?? "normal";
      // v1.14.0 (hub-consolidation §4.5): delegation target hub. The flag
      // writes the `hub` metadata field AND gates the write on the hub's
      // lifecycle state: UNAVAILABLE (declared, or an expired TTL lease) is a
      // typed refusal with no write (design §3.4: UNAVAILABLE blocks new
      // tickets); an absent state file allows (never bootstrapped). A corrupt
      // state file fails closed — a silently-accepted corrupt state is exactly
      // what the hash chain exists to catch.
      const hubFlag = flags.hub;
      let hubName: string | undefined;
      let hubState: ReturnType<typeof readState> = null;
      if (hubFlag !== undefined) {
        hubName = String(hubFlag);
        if (!/^co-[a-z0-9-]{1,40}$/.test(hubName)) {
          fail(`--hub must match co-<slug> (got: ${hubFlag})`);
        }
        // v1.22.0 (§2.4): write-time hub identity — registry membership now,
        // variant.json/template-version as WARN for one delivery wave.
        assertHubIdentity(hubName);
        hubState = (() => {
          try {
            return readState(join(workspaceRoot, "Projects", hubName), hubName);
          } catch (err) {
            if (err instanceof HubStateError) fail(`cannot verify hub '${hubName}' state: ${err.message}`);
            throw err;
          }
        })();
        // v1.22.0 (§3.2): filing admission is not execution admission. Only a
        // live UNAVAILABLE declaration refuses; an expired lease, a null
        // operational_state or an absent file are NOT-ATTESTED — the ticket
        // queues and execution/approval stay refused by their own consumers.
        if (hubState !== null && effectiveFilingState(hubState) === "refused") {
          const expired =
            hubState.operational_state !== "UNAVAILABLE"
              ? ` (declared ${hubState.operational_state} on an EXPIRED TTL lease until ${hubState.ttl_lease?.expires_at ?? "?"})`
              : "";
          fail(
            `refused: hub '${hubName}' is UNAVAILABLE${expired} — delegated ticket creation is blocked (design §3.4). Next declaration or probe re-opens the channel`,
          );
        }
        if (hubState !== null) {
          const effective = effectiveOperationalState(hubState);
          if (effective !== "AVAILABLE" && effective !== "DEGRADED") {
            console.error(
              `ℹ️  hub '${hubName}' is NOT-ATTESTED — the ticket is queued; execution and approval stay refused until a declaration`,
            );
          }
        } else {
          console.error(
            `ℹ️  hub '${hubName}' has no state file (NOT-ATTESTED) — the ticket is queued; execution and approval stay refused until a declaration`,
          );
        }
      }
      // v1.22.0 (§2.4): --requester stamps delegation.requesting_project and is
      // the only signal that this ticket carries an approval gate. A create-time
      // --private-ref has no change_request block to live in — refuse it loudly
      // rather than silently dropping the operator's prose.
      if (flags["private-ref"] !== undefined) {
        fail(
          "refused: --private-ref belongs to `change-request file` (a create-time delegation has no change_request block)",
        );
      }
      const requesterFlag = flags.requester;
      let requester: string | undefined;
      if (requesterFlag !== undefined) {
        if (typeof requesterFlag !== "string") fail("--requester requires a project id: --requester co-<slug>");
        if (hubName === undefined) fail("--requester requires --hub <hub> — a delegation ticket names its target hub");
        validateRequester(requesterFlag, hubName);
        requester = requesterFlag;
      }
      // v1.23.0 (§6.1 / ADR-0103 Amendment 1 A1.2): --parent-ticket links a
      // Path-two review ticket to the open Path-one delegation. Shape here;
      // existence + Path-one identity are the store's write-time checks.
      const parentFlag = flags["parent-ticket"];
      let parentTicket: string | undefined;
      if (parentFlag !== undefined) {
        if (typeof parentFlag !== "string")
          fail("--parent-ticket requires a ticket id: --parent-ticket T-YYYYMMDD-NNN");
        if (!/^[TU]-\d{8}-\d{3,4}$/.test(parentFlag)) {
          fail(`--parent-ticket must be a ticket id (T-/U-YYYYMMDD-NNN), got: ${parentFlag}`);
        }
        if (requester === undefined) {
          fail("--parent-ticket requires --requester — parent_ticket lives in the delegation block");
        }
        parentTicket = parentFlag;
      }
      const notBeforeFlag = flags["not-before"];
      if (notBeforeFlag !== undefined) {
        const v = String(notBeforeFlag);
        // Shape check + real-calendar round trip: Date.parse alone is not enough
        // (JSC rolls 2026-02-30 over to March instead of returning NaN), so the
        // components must survive an exact UTC reconstruction.
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
        const dt = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
        const realDate =
          m !== null &&
          dt !== null &&
          dt.getUTCFullYear() === Number(m[1]) &&
          dt.getUTCMonth() === Number(m[2]) - 1 &&
          dt.getUTCDate() === Number(m[3]);
        if (!realDate) fail(`--not-before must be a valid ISO date (YYYY-MM-DD), got: ${notBeforeFlag}`);
      }
      const notBefore = notBeforeFlag as string | undefined;
      if (flags.manual) {
        const title = positional[0];
        if (!title) fail(CREATE_USAGE);
        // v1.18.0 (T-20261129-013): --description carries the multi-paragraph
        // manual-ticket context as one quoted argv element (literal newlines are
        // fine — parseFlags binds any next token not starting with `--`). Shape
        // (non-empty, ≤3500 chars) is enforced by validateTicket at the store.
        // Same parser limitation as --result/--error: text whose first characters
        // are `--` cannot be passed (accepted, consistent with existing flags).
        // A bare --description (no value token) is a usage error, not a silent drop
        // — the operator's prose would otherwise vanish without a trace.
        const descriptionFlag = flags.description;
        let description: string | undefined;
        if (descriptionFlag !== undefined) {
          if (descriptionFlag === true) fail('--description requires a quoted value: --description "<text>"');
          description = String(descriptionFlag);
        }
        // v1.15.0 (DEC-20261104-02 ruling 5): the store refuses an exact
        // normalized-title duplicate by default (DuplicateTicketError naming the
        // existing id); --allow-duplicate is the reviewed escape for the
        // legitimate re-file-after-archive case.
        const t = createTicket(
          governanceDir,
          {
            kind: "manual",
            title,
            priority,
            not_before: notBefore,
            hub: hubName,
            requester,
            parentTicket,
            description,
          },
          {
            allowDuplicate: flags["allow-duplicate"] === true,
            contentReceipts: contentReceipts(rest),
            registryHubs: registryHubNames(),
          },
        );
        console.log(
          `✅ Created manual ticket ${t.id}: ${title}${notBefore ? ` (not before ${notBefore})` : ""}${hubName ? ` (hub ${hubName})` : ""}${requester ? ` (requester ${requester})` : ""}`,
        );
      } else {
        const serviceId = positional[0];
        if (!serviceId) fail(CREATE_USAGE);
        const catalog = loadCatalog(catalogPath);
        if (!catalog.services.some((s) => s.id === serviceId))
          fail(
            `unknown service id: ${serviceId} (see services.yaml) — for work with no runnable service, use --manual: ticket.ts create --manual "<title>"`,
          );
        let inputs: Record<string, string> | undefined;
        if (flags.inputs) {
          try {
            inputs = JSON.parse(flags.inputs as string);
          } catch {
            fail(`--inputs is not valid JSON: ${flags.inputs}`);
          }
        }
        const t = createTicket(
          ticketsDir,
          { kind: "service", service: serviceId, priority, inputs, hub: hubName, requester, parentTicket },
          {
            allowDuplicate: flags["allow-duplicate"] === true,
            contentReceipts: contentReceipts(rest),
            registryHubs: registryHubNames(),
          },
        );
        console.log(`✅ Created service ticket ${t.id} for '${serviceId}'${hubName ? ` (hub ${hubName})` : ""}`);
      }
      break;
    }
    case "list": {
      const { flags } = parseFlags(rest);
      // --kind and --ready are independent, composable filters (not a bundled mode) — see
      // docs/designs/2026-08-16-governance-backlog-design.md. Service and manual tickets live
      // in separate directories (ephemeral vs. git-tracked); merge both unless --kind narrows it.
      const listFilter = { status: flags.status as Status | undefined, ready: flags.ready === true ? true : undefined };
      const kindFilter = flags.kind as Kind | undefined;
      const upstreamOnly = flags.upstream === true;
      // --archived swaps the scan sources from the live stores to their archive
      // directories (design 2026-10-04-ticket-archive-design.md); the default
      // listing is unchanged and shows only live tickets.
      const archivedMode = flags.archived === true;
      let tickets = archivedMode
        ? [
            ...(kindFilter === "manual" ? [] : listTickets(archiveDirFor(ticketsDir))),
            ...(kindFilter === "service" ? [] : listTickets(archiveDirFor(governanceDir))),
          ]
        : [
            ...(kindFilter === "manual" ? [] : listTickets(ticketsDir, { ...listFilter, kind: "service" })),
            ...(kindFilter === "service" ? [] : listTickets(governanceDir, { ...listFilter, kind: "manual" })),
          ];
      if (upstreamOnly) {
        tickets = tickets.filter((t) => t.upstream !== undefined);
      }
      if (flags.json) console.log(JSON.stringify(tickets, null, 2));
      else {
        // M10 (design §9 L3): flagged tickets sort first and carry a [FLAGGED] prefix;
        // upstream listings end with triage counts.
        const upstream = tickets.filter((t) => t.upstream !== undefined);
        if (upstreamOnly && upstream.length > 0) {
          tickets = [...tickets].sort(
            (a, b) =>
              Number(b.upstream?.flagged ?? false) - Number(a.upstream?.flagged ?? false) || a.id.localeCompare(b.id),
          );
        }
        for (const t of tickets) {
          const flaggedMarker = t.upstream?.flagged ? " [FLAGGED]" : "";
          console.log(
            `${t.id}  [${t.status}]  ${t.kind === "service" ? t.service : t.title}  (${t.priority})${t.not_before ? `  not-before:${t.not_before}` : ""}${flaggedMarker}${archivedMode ? "  [ARCHIVED]" : ""}`,
          );
        }
        if (upstreamOnly && upstream.length > 0) {
          const inbox = upstream.filter((t) => t.upstream!.triage === "inbox").length;
          const ready = upstream.filter((t) => t.upstream!.triage === "ready").length;
          console.log(
            `\n${upstream.length} upstream ticket(s): ${inbox} inbox, ${ready} ready, ${upstream.filter((t) => t.upstream!.flagged).length} flagged`,
          );
        }
      }
      break;
    }
    case "next": {
      const picked = nextServiceTicket(ticketsDir);
      if (!picked) {
        console.log("No waiting service tickets.");
        break;
      }
      console.log(JSON.stringify(picked, null, 2));
      break;
    }
    case "move": {
      const { positional, flags } = parseFlags(rest);
      const [id, status] = positional;
      if (!id || !status)
        fail(
          'usage: ticket.ts move <id> <status> [--force] [--error "<text>"] [--result "<text>"] [--evidence "<text>"]...',
        );
      // v1.23.0 (spec 2026-12-06-ticket-completion-evidence): completion evidence.
      // Shape is validated in EVERY mode — supplied garbage is refused even in shadow;
      // shadow only means "absence is not a failure". The mode resolver runs before any
      // gate so a typo'd TICKET_EVIDENCE_MODE fails loudly instead of defaulting.
      const evidence = evidenceValues(rest);
      const evidenceMode = resolveEvidenceMode();
      if (evidence.length > EVIDENCE_MAX_ENTRIES) {
        fail(`--evidence accepts at most ${EVIDENCE_MAX_ENTRIES} entries (got: ${evidence.length})`);
      }
      for (const [i, entry] of evidence.entries()) {
        const trimmed = entry.trim();
        if (trimmed === "") fail(`--evidence[${i + 1}] must be a non-empty string`);
        if (trimmed.length > EVIDENCE_MAX_ENTRY_CHARS) {
          fail(
            `--evidence[${i + 1}] must be at most ${EVIDENCE_MAX_ENTRY_CHARS} chars after trim (got: ${trimmed.length})`,
          );
        }
      }
      // An explicitly supplied completion artifact on a non-done transition is
      // refused in every mode — silently dropping it would lose the operator's record.
      if (evidence.length > 0 && status !== "done") {
        fail(
          `--evidence is only valid on a done transition (got status '${status}') — completion evidence records a closure`,
        );
      }
      // T-20260912-023: closing a ticket requires a non-empty outcome summary.
      // Deliberately NOT bypassable by --force — a forced done without a result
      // would defeat the audit trail the requirement exists to guarantee.
      let missingEvidenceAdvisory = false;
      if (status === "done") {
        const result = flags.result;
        if (typeof result !== "string" || result.trim() === "") {
          fail(
            'usage: ticket.ts move <id> done --result "<text>" — moving to done requires a non-empty --result outcome summary (--force does not bypass this)',
          );
        }
        // Same posture as the --result gate above: not bypassable by --force. Under
        // shadow the closure proceeds with one advisory line (printed only once the
        // transition actually succeeds); under enforce it stops here.
        if (evidence.length === 0) {
          if (evidenceMode === "enforce") {
            fail(
              'usage: ticket.ts move <id> done --evidence "<check> → <outcome>" — TICKET_EVIDENCE_MODE=enforce refuses a done transition without completion evidence (--force does not bypass this)',
            );
          }
          missingEvidenceAdvisory = true;
        }
      }
      const { dir, id: bareId } = resolveTicketDir(id);
      const moved = moveTicket(dir, bareId, status as Status, {
        force: Boolean(flags.force),
        error: flags.error as string | undefined,
        result: flags.result as string | undefined,
        evidence: evidence.length > 0 ? evidence : undefined,
        contentReceipts: contentReceipts(rest),
      });
      console.log(`✅ ${id} -> ${moved.status}`);
      if (missingEvidenceAdvisory) {
        console.error(`[ticket] done without evidence: ${id} — would be refused under TICKET_EVIDENCE_MODE=enforce`);
      }
      break;
    }
    case "content-ack": {
      const { positional } = parseFlags(rest);
      if (!positional[0])
        fail(
          "usage: ticket.ts content-ack <id> --content-ack rule@field#occurrence=reason [--content-override rule@field#occurrence=decision]",
        );
      const receipts = contentReceipts(rest);
      if (!receipts.acknowledgements.length && !receipts.overrides.length)
        fail("at least one content receipt is required");
      const { dir, id } = resolveTicketDir(positional[0]);
      addTicketContentReceipts(dir, id, receipts);
      console.log(`✅ ${id}: content receipt recorded`);
      break;
    }
    case "approval-verify": {
      // v1.22.0 (§4.8): the read-only proof a spoke runs before the next work
      // step. Exit 0 only when every condition holds; exit 3 with one stable
      // code otherwise. An escalated approval verifies identically — the spoke
      // must not be able to tell which path approved it.
      const { positional, flags } = parseFlags(rest);
      const id = positional[0];
      const project = flags.project;
      if (!id || typeof project !== "string") {
        fail("usage: ticket.ts approval-verify <ticket-id> --project <co-spoke> [--sha <hex>]");
      }
      const { dir, id: bareId } = resolveTicketDir(id);
      const ticket = readTicket(dir, bareId);
      const result = verifyApproval(dir, bareId, {
        project,
        sha: typeof flags.sha === "string" ? flags.sha : undefined,
        hubProjectDir: join(workspaceRoot, "Projects", ticket.hub ?? ""),
        rootDecisionsDir: join(workspaceRoot, "docs", "decisions"),
        securityDecisionsDir: join(workspaceRoot, "Projects", "co-security", "docs", "decisions"),
        registryHubs: registryHubNames(),
      });
      if (!result.ok) {
        console.error(`❌ approval-verify refused [${result.code}]: ${result.detail}`);
        process.exit(3);
      }
      const cr = ticket.delegation!.change_request!;
      console.log(
        `✅ ${bareId}: change request ${cr.id} approved by ${cr.approval!.by} (DEC ${cr.approval!.dec_id}, payload ${cr.payload_sha256.slice(0, 12)}…)`,
      );
      break;
    }
    case "change-request": {
      // v1.22.0 (design 2026-12-06 §4): the approval gate's write surface. The
      // hub PM decides; the workspace-root PM only through the 3-day escalation;
      // never the spoke. Every mutation runs in the store under the shared lock.
      const [sub, ...args] = rest;
      const { positional, flags } = parseFlags(args);
      const id = positional[0];
      if (!sub || !id) {
        fail(
          "usage: ticket.ts change-request <file|review|approve|reject|supersede> <ticket-id> [flags] — design 2026-12-06 §4",
        );
      }
      // QA M-4: --security-decisions-dir is a TEST SEAM only. Honoured solely
      // when the documented store-root seam (TICKET_WORKSPACE_ROOT) is set;
      // production derives <workspaceRoot>/Projects/co-security/docs/decisions
      // and no operator may redirect the co-security DEC lookup.
      if (flags["security-decisions-dir"] !== undefined) {
        if (process.env.TICKET_WORKSPACE_ROOT === undefined) {
          fail(
            "--security-decisions-dir is a test seam (honoured only when TICKET_WORKSPACE_ROOT is set) — production derives the directory from <workspaceRoot>/Projects/co-security/docs/decisions",
          );
        }
        if (typeof flags["security-decisions-dir"] !== "string") {
          fail("--security-decisions-dir requires a directory path");
        }
      }
      const { dir, id: bareId } = resolveTicketDir(id);
      const ticket = readTicket(dir, bareId);
      if (!ticket.hub) fail(`refused: ${bareId} carries no hub — a change request needs a delegation ticket`);
      // Hub identity applies to every ticket that can actually carry a CR. A
      // legacy ticket with a non-hub `hub:` value (the seven P4 tickets) has no
      // delegation block, so the store's NO_DELEGATION refusal below is the
      // precise answer rather than a hub-registry error.
      if (ticket.delegation !== undefined) assertHubIdentity(ticket.hub);
      const hubProjectDir = join(workspaceRoot, "Projects", ticket.hub);
      const rootDecisionsDir = join(workspaceRoot, "docs", "decisions");
      try {
        switch (sub) {
          case "file": {
            const summary = flags["scope-summary"];
            const paths = flags.paths;
            if (typeof summary !== "string" || typeof paths !== "string") {
              fail(
                'usage: ticket.ts change-request file <id> --scope-summary "<text>" --paths a,b [--touches-auth-surface] [--private-ref PRIV-YYYYMMDD-NN]',
              );
            }
            const t = fileChangeRequest(dir, bareId, {
              scopeSummary: summary,
              affectedPaths: paths
                .split(",")
                .map((p) => p.trim())
                .filter((p) => p.length > 0),
              touchesAuthSurface: flags["touches-auth-surface"] === true,
              privateRef: typeof flags["private-ref"] === "string" ? flags["private-ref"] : undefined,
            });
            const cr = t.delegation!.change_request!;
            console.log(
              `✅ ${bareId}: change request ${cr.id} filed (state ${cr.state}, payload ${cr.payload_sha256.slice(0, 12)}…)`,
            );
            break;
          }
          case "review": {
            const actor = flags.actor;
            if (typeof actor !== "string") {
              fail(
                "usage: ticket.ts change-request review <id> --actor hub-pm[:<hub>] [--verdict pass|pass_with_conditions|fail --dec-ref DEC-YYYYMMDD-NN [--degraded-capabilities a,b] [--security-decisions-dir <dir>]]",
              );
            }
            const verdict = flags.verdict;
            if (
              verdict !== undefined &&
              verdict !== "pass" &&
              verdict !== "pass_with_conditions" &&
              verdict !== "fail"
            ) {
              fail(`--verdict must be pass | pass_with_conditions | fail (got: ${verdict})`);
            }
            // QA M-1 (§5.4): co-security's own state gates the review and the
            // read FAILS CLOSED — an unreadable or RECOVERY state maps to
            // UNAVAILABLE, an absent file to NOT-ATTESTED (null). Neither can
            // clear an authentication-surface review.
            const securityHubEffective: "AVAILABLE" | "DEGRADED" | "UNAVAILABLE" | null = (() => {
              let state: ReturnType<typeof readState>;
              try {
                state = readState(join(workspaceRoot, "Projects", "co-security"), "co-security");
              } catch {
                return "UNAVAILABLE";
              }
              if (state === null) return null;
              const effective = effectiveOperationalState(state);
              return effective === "AVAILABLE" || effective === "DEGRADED" ? effective : "UNAVAILABLE";
            })();
            // QA H-1 (§4.7): the cited co-security DEC must exist. The
            // --security-decisions-dir override is a test seam only (guarded at
            // the top of this case); production uses the derived path.
            const securityDecisionsDir =
              typeof flags["security-decisions-dir"] === "string"
                ? resolve(flags["security-decisions-dir"])
                : join(workspaceRoot, "Projects", "co-security", "docs", "decisions");
            const t = reviewChangeRequest(dir, bareId, {
              actor,
              verdict: verdict as SecurityVerdict | undefined,
              decRef: typeof flags["dec-ref"] === "string" ? flags["dec-ref"] : undefined,
              reviewedSha: typeof flags["reviewed-sha"] === "string" ? flags["reviewed-sha"] : undefined,
              conditions: typeof flags.conditions === "string" ? flags.conditions : undefined,
              degradedCapabilities:
                typeof flags["degraded-capabilities"] === "string"
                  ? flags["degraded-capabilities"]
                      .split(",")
                      .map((c) => c.trim())
                      .filter((c) => c.length > 0)
                  : undefined,
              rejectionReason: typeof flags.reason === "string" ? flags.reason : undefined,
              rejectionDecId: typeof flags["dec-id"] === "string" ? flags["dec-id"] : undefined,
              securityHubEffective,
              securityDecisionsDir,
            });
            const cr = t.delegation!.change_request!;
            console.log(
              `✅ ${bareId}: change request ${cr.id} -> ${cr.state}${cr.security_review ? ` (verdict ${cr.security_review.verdict}, ${cr.security_review.ref})` : ""}`,
            );
            break;
          }
          case "approve": {
            const actor = flags.actor;
            const decId = flags["dec-id"];
            if (typeof actor !== "string" || typeof decId !== "string") {
              fail(
                'usage: ticket.ts change-request approve <id> --actor <hub-pm[:<hub>]|root-pm> --dec-id DEC-YYYYMMDD-NN [--escalation-reason "<text>"]',
              );
            }
            const parsedActor = parseChangeRequestActor(actor);
            if (parsedActor === null) fail(`--actor must be hub-pm[:<hub>] | root-pm (got: ${actor})`);
            const escalated = parsedActor.kind === "root-pm";
            const escalationReason =
              typeof flags["escalation-reason"] === "string" ? flags["escalation-reason"] : undefined;
            if (escalated && escalationReason === undefined) {
              fail('--escalation-reason "<text>" is required for a root-pm escalation (20-500 chars)');
            }
            const input = { actor, decId, hubProjectDir, rootDecisionsDir, escalationReason };
            const result = escalated
              ? approveChangeRequestEscalated(dir, bareId, input)
              : approveChangeRequest(dir, bareId, input);
            const cr = result.ticket.delegation!.change_request!;
            if (result.noop) {
              console.log(
                `✅ ${bareId}: change request ${cr.id} already approved (no-op, payload ${cr.payload_sha256.slice(0, 12)}…)`,
              );
            } else if (escalated) {
              console.log(
                `✅ ${bareId}: ESCALATION_ALLOWED — change request ${cr.id} approved by root-pm (DEC ${decId})`,
              );
            } else {
              console.log(`✅ ${bareId}: change request ${cr.id} approved by hub-pm (DEC ${decId})`);
            }
            break;
          }
          case "reject": {
            const actor = flags.actor;
            const reason = flags.reason;
            const decId = flags["dec-id"];
            if (typeof actor !== "string" || typeof reason !== "string" || typeof decId !== "string") {
              fail(
                'usage: ticket.ts change-request reject <id> --actor hub-pm[:<hub>] --reason "<text>" --dec-id DEC-YYYYMMDD-NN',
              );
            }
            const t = rejectChangeRequest(dir, bareId, { actor, reason, decId, hubProjectDir });
            const cr = t.delegation!.change_request!;
            console.log(`✅ ${bareId}: change request ${cr.id} rejected (DEC ${decId})`);
            break;
          }
          case "supersede": {
            const by = flags.by;
            if (typeof by !== "string") {
              fail("usage: ticket.ts change-request supersede <id> --by CR-<ticket-id>-<nn>");
            }
            const t = supersedeChangeRequest(dir, bareId, {
              by,
              actor: typeof flags.actor === "string" ? flags.actor : undefined,
            });
            const cr = t.delegation!.change_request!;
            console.log(`✅ ${bareId}: change request ${cr.id} superseded by ${cr.superseded_by}`);
            break;
          }
          default:
            fail(`unknown change-request subcommand: ${sub} (expected file|review|approve|reject|supersede)`);
        }
      } catch (err) {
        if (err instanceof ChangeRequestRefusedError) failRefusal(err);
        throw err;
      }
      break;
    }
    case "show": {
      const { positional } = parseFlags(rest);
      const id = positional[0];
      if (!id) fail("usage: ticket.ts show <id>");
      const { dir, id: bareId } = resolveTicketDir(id);
      let ticket: Ticket;
      try {
        ticket = readTicket(dir, bareId);
      } catch (err) {
        // T-20261001-017: a corrupt/hand-edited ticket must be visible for repair,
        // not just a schema error. Raw YAML is PM- or requester-authored content —
        // boundary-tag escaped. `doctor` still reports it once repaired fields validate.
        const raw = readTicketRaw(dir, bareId);
        console.log(`\n🚨 CORRUPT TICKET — failed schema validation: ${(err as Error).message}`);
        console.log(
          "   Raw YAML below (NOT validated — repair by hand, then re-check with `bun scripts/ticket.ts show`):",
        );
        console.log(escapeBoundaryTags(dump(raw)));
        break;
      }
      console.log(`\n📋 Ticket: ${ticket.id}`);
      console.log(`   Status: ${ticket.status}`);
      console.log(`   Kind: ${ticket.kind}`);
      console.log(`   Priority: ${ticket.priority}`);
      if (ticket.sev) console.log(`   Sev: ${ticket.sev}`);
      if (ticket.blocked_reason) console.log(`   Blocked: ${ticket.blocked_reason}`);
      if (ticket.hub) console.log(`   Hub: ${ticket.hub}`);
      // v1.22.0: the delegation / change-request state, so a drill or a human
      // reads the gate without opening the YAML.
      if (ticket.delegation) {
        console.log(
          `   Delegation: ${ticket.delegation.requesting_project}${ticket.delegation.parent_ticket ? ` (parent ${ticket.delegation.parent_ticket})` : ""}`,
        );
        const cr = ticket.delegation.change_request;
        if (cr) {
          const tail = cr.approval
            ? ` — approved by ${cr.approval.by} (${cr.approval.dec_id})`
            : cr.rejection
              ? ` — rejected (${cr.rejection.dec_id})`
              : cr.superseded_by
                ? ` — superseded by ${cr.superseded_by}`
                : "";
          console.log(`   Change request: ${cr.id} [${cr.state}] payload ${cr.payload_sha256.slice(0, 12)}…${tail}`);
          if (cr.security_review) {
            console.log(`   Security review: ${cr.security_review.verdict} (${cr.security_review.ref})`);
          }
        }
      }
      if (ticket.kind === "service") {
        console.log(`   Service: ${ticket.service}`);
      } else {
        console.log(`   Title: ${ticket.title}`);
      }
      // v1.18.0 (T-20261129-013): render the multi-paragraph description when
      // present (show-only per DEC-20261129-002 Q2 — `list` stays one-line).
      if (ticket.description) {
        console.log("   Description:");
        for (const line of ticket.description.split("\n")) console.log(`     ${line}`);
      }
      // v1.23.0 (spec 2026-12-06-ticket-completion-evidence §3.5): the declared checks
      // behind a done closure, in stored order. Show-only (`list`/`board` stay
      // one-line). No boundary-tag escaping: evidence is tool/agent-authored, unlike
      // the requester-controlled upstream block. Absence prints nothing.
      if (ticket.evidence && ticket.evidence.length > 0) {
        console.log("   Evidence:");
        for (const entry of ticket.evidence) {
          const [first, ...restLines] = entry.split("\n");
          console.log(`     - ${first}`);
          for (const line of restLines) console.log(`       ${line}`);
        }
      }
      // v1.27.0 (T-20261206-003): render the stored `result` on any status so a
      // non-done record (a `waiting` deferral, the motivating case) is readable
      // without opening the YAML. Absence prints nothing; `list`/`board` stay
      // one-line, matching the description/evidence precedent above.
      if (typeof ticket.result === "string" && ticket.result.trim() !== "") {
        console.log("   Result:");
        for (const line of ticket.result.split("\n")) console.log(`     ${line}`);
      }
      console.log(`   Created: ${ticket.created_at}`);
      if (ticket.not_before) console.log(`   Not before: ${ticket.not_before}`);
      if (ticket.upstream) {
        console.log("\n--- Upstream Request ---");
        console.log(formatUpstreamBlock(ticket));
      }
      console.log("");
      break;
    }
    case "triage": {
      // T-20261001-016 — PM triage of an upstream request (§3.12 steps 3/5).
      const { positional, flags } = parseFlags(rest);
      const [id, verdict] = positional;
      if (!id || (verdict !== "inbox" && verdict !== "ready")) {
        fail(
          "usage: ticket.ts triage <U-id> <inbox|ready> [--confirm-reviewed] — ready on a flagged ticket requires --confirm-reviewed",
        );
      }
      const { dir, id: bareId } = resolveTicketDir(id);
      // v1.13.0 (hub-consolidation §5.1): SEV1 bypass-triage — an SEV1 upstream ticket
      // is auto-ready, skipping the human inbox step (history[] marker records the
      // bypass). NEGATIVE rule: sev=SEV2/SEV3 or no sev never bypasses — the normal
      // human triage path below is the only route to ready for those.
      const peek = readTicket(dir, bareId);
      if (peek.sev === "SEV1") {
        const t = autoReadySev1Ticket(dir, bareId);
        console.log(`✅ ${id}: sev=SEV1 bypass-triage — upstream.triage=ready (auto), status=${t.status}`);
        break;
      }
      const t = setUpstreamTriage(dir, bareId, verdict, { confirmReviewed: flags["confirm-reviewed"] === true });
      console.log(`✅ ${id}: upstream.triage=${verdict}, status=${t.status}`);
      break;
    }
    case "reprioritize": {
      // v1.13.0 (hub-consolidation §5.2) — priority-only change with governance:
      // P0/urgent is user-only (hard error for agents); spoke actors (spoke-pm,
      // and spoke-tenant since v1.16.0, design 2026-11-08 §3.3) are capped at
      // +1 level per ticket per 24h; cap violations feed the 3-strike counter
      // (.pipeline-state/hub-reprioritize-strikes.json, gitignored) and a frozen
      // project's raises are refused with a typed error pending user review.
      const { positional, flags } = parseFlags(rest);
      const id = positional[0];
      const priorityArg = flags.priority;
      const actorArg = flags.actor;
      if (!id || priorityArg === undefined || actorArg === undefined) {
        fail(
          "usage: ticket.ts reprioritize <id> --priority <P0|P1|P2|P3|low|normal|high|urgent> --actor <user|hub-pm|spoke-pm:NAME|spoke-tenant:gw-<12hex>>",
        );
      }
      const actor = parseActor(String(actorArg));
      if (!actor) fail(`--actor must be user | hub-pm | spoke-pm:NAME | spoke-tenant:gw-<12hex> (got: ${actorArg})`);
      const aliases = loadKanbanAliases(workspaceRoot);
      const to = resolvePriorityInput(String(priorityArg), aliases);
      if (!to) {
        fail(
          `--priority must be a kanban alias (${Object.keys(aliases.priorityAliases).join("|")}) or a canonical priority (${PRIORITIES.join("|")}) (got: ${priorityArg})`,
        );
      }
      const { dir, id: bareId } = resolveTicketDir(id);
      try {
        const t = reprioritizeTicket(dir, bareId, to, actor, { stateDir: join(workspaceRoot, ".pipeline-state") });
        console.log(`✅ ${id}: priority ${t.priority} (actor ${actor})`);
      } catch (err) {
        if (err instanceof ReprioritizeRefusedError) {
          fail(`reprioritize refused [${err.code}]: ${err.message}`);
        }
        throw err;
      }
      break;
    }
    case "resolve": {
      // T-20261001-016 — record the PM resolution and close (§3.12 step 8).
      const { positional, flags } = parseFlags(rest);
      const id = positional[0];
      const outcome = flags.outcome as string | undefined;
      const summary = flags.summary as string | undefined;
      const prUrl = flags["pr-url"] as string | undefined;
      const templateVersion = flags["template-version"] as string | undefined;
      if (!id || !outcome || typeof summary !== "string" || summary.trim() === "") {
        fail(
          'usage: ticket.ts resolve <U-id> --outcome <fixed|rejected|local-only|duplicate> --summary "<text>" [--pr-url <url>] [--template-version <ver>|unreleased]',
        );
      }
      if (!["fixed", "rejected", "local-only", "duplicate"].includes(outcome)) {
        fail(`--outcome must be fixed | rejected | local-only | duplicate (got: ${outcome})`);
      }
      if (prUrl !== undefined && !/^https:\/\/\S+$/.test(prUrl)) {
        fail(`--pr-url must be an https URL (got: ${prUrl})`);
      }
      const { dir, id: bareId } = resolveTicketDir(id);
      // v1.32.0 (spec 2026-12-15-backport-delivery-parity-gate-design.md §Integration 1):
      // a `fixed` closure claims delivery into the template copy — verify live content
      // parity for in-scope affected paths BEFORE setUpstreamResolution writes anything.
      if (outcome === "fixed") {
        const ticket = readTicket(dir, bareId);
        if (ticket.upstream) {
          const parityFindings = collectLiveDeliveryParityFindings(workspaceRoot, ticket.upstream);
          if (parityFindings.length > 0) {
            const lines = parityFindings.map((f) => `  - ${f.path} [${f.code}] ${f.detail}`);
            fail(
              [
                `${id}: backport delivery parity failed — the template copy is not at parity with the project source:`,
                ...lines,
                "Remedy: carry the project source text into the template copy with only canonical section adaptations (or bump template version ≥ project source version), then re-run resolve.",
              ].join("\n"),
            );
          }
        }
      }
      const t = setUpstreamResolution(
        dir,
        bareId,
        {
          outcome: outcome as "fixed" | "rejected" | "local-only" | "duplicate",
          pr_url: prUrl,
          template_version: templateVersion,
          summary,
        },
        summary,
        contentReceipts(rest),
      );
      console.log(`✅ ${id}: outcome=${outcome}, status=${t.status}, resolution recorded`);
      break;
    }
    case "reconcile": {
      // v1.24.0 (spec 2026-12-06-ticket-identity-reconcile §3.4-§3.7): ticket identity
      // reconcile. Dry-run by default; --check is read-only/lock-free; --apply executes
      // under the store's existing lock; --backfill is a modifier on --apply.
      const { flags } = parseFlags(rest);
      const check = flags.check === true;
      const apply = flags.apply === true;
      const backfill = flags.backfill === true;
      if (check && apply) fail("--check and --apply are mutually exclusive");
      const mode = resolveReconcileMode();
      if (check) {
        const plan = planTicketReconcile(governanceDir, { backfill: false });
        const unmerged = unmergedGovernancePaths(workspaceRoot);
        printReconcileReport(plan, { unmerged, check: true, mode });
        const blocking = plan.findings.filter((f) => f.blocking).length + unmerged.length;
        if (blocking > 0 && mode === "enforce") process.exit(1);
        break;
      }
      if (apply) {
        const result = applyTicketReconcile(governanceDir, { backfill });
        for (const r of result.reallocated) {
          console.log(`✅ reallocated ${r.fromId} → ${r.toId} (${r.toPath})`);
        }
        for (const c of result.completed) {
          console.log(`✅ completed interrupted reallocation ${c.fromId} → ${c.toId} (removed ${c.removePath})`);
        }
        for (const b of result.backfilled) {
          if (b.status === "written") console.log(`✅ backfilled ${b.id} (${b.fingerprint})`);
          else if (b.status === "refused") console.log(`⚠️  backfill-refused ${b.id} — ${b.reason}`);
        }
        if (result.backfillRefusal !== undefined) {
          console.warn(`⚠️  backfill refused: ${result.backfillRefusal}`);
        }
        console.log(
          `reconcile --apply: ${result.reallocated.length} reallocation(s), ${result.completed.length} completion(s), ${result.backfilled.filter((b) => b.status === "written").length} backfill(s)`,
        );
        if (result.refused.length > 0) {
          for (const f of result.refused) console.log(`❌ ${f.verdict}: ${f.detail}`);
          fail(`${result.refused.length} blocking finding(s) could not be applied — resolve them by hand, then re-run`);
        }
        break;
      }
      const plan = planTicketReconcile(governanceDir, { backfill });
      printReconcileReport(plan, { unmerged: [], check: false, mode });
      break;
    }
    case "doctor": {
      const { flags } = parseFlags(rest);
      let thresholdMinutes = 30;
      if (flags.minutes !== undefined) {
        if (typeof flags.minutes !== "string" || flags.minutes.trim() === "" || Number.isNaN(Number(flags.minutes))) {
          fail(`--minutes must be a number, got: ${flags.minutes}`);
        }
        thresholdMinutes = Number(flags.minutes);
      }
      // Scan BOTH ticket populations: the service dir and the manual
      // governance dir — a stuck manual `running` ticket was previously
      // invisible to the staleness check (T-20260926-020e).
      const stale = [
        ...staleRunningTickets(ticketsDir, thresholdMinutes),
        ...staleRunningTickets(governanceDir, thresholdMinutes),
      ];
      if (stale.length === 0) {
        console.log("No stale running tickets.");
      }
      for (const t of stale) console.log(`⚠️  ${t.id} has been running > ${thresholdMinutes}m`);
      // Retry-budget visibility (T-20260926-021): tickets at/over the
      // attempts cap are escalation candidates — the store refuses to
      // re-queue them past the cap, so they need a human decision.
      const capped = [...listTickets(ticketsDir), ...listTickets(governanceDir)].filter(
        (t) => t.status !== "done" && t.attempts >= DEFAULT_ATTEMPTS_CAP,
      );
      if (capped.length === 0) {
        if (stale.length === 0) console.log(`No tickets at/over the retry cap (${DEFAULT_ATTEMPTS_CAP}).`);
      } else {
        console.log(`\nTickets at/over the retry cap (${DEFAULT_ATTEMPTS_CAP}) — escalate or dispose:`);
        for (const t of capped)
          console.log(
            `🚧  ${t.id} attempts=${t.attempts} [${t.status}] ${t.kind === "service" ? t.service : (t.title ?? "").slice(0, 80)}`,
          );
      }
      // Prose-fragment lint (T-20261029-001): report-only — the 2026-10-29
      // adjudication writer embedded shell conditionals verbatim into
      // resolution/result prose. Repair needs a sanctioned re-render path;
      // doctor only names the corrupted records.
      const proseCorrupt = [...listTickets(ticketsDir), ...listTickets(governanceDir)]
        .map((t) => {
          const fields: string[] = [];
          const resSummary = (t.upstream as { resolution?: { summary?: unknown } } | undefined)?.resolution?.summary;
          for (const [label, value] of [
            ["result", t.result],
            ["upstream.resolution.summary", resSummary],
          ] as const) {
            const f = corruptedProseFinding(value);
            if (f) fields.push(`${label} — ${f}`);
          }
          return fields.length ? { id: t.id, fields } : null;
        })
        .filter((x): x is { id: string; fields: string[] } => x !== null);
      if (proseCorrupt.length === 0) {
        console.log("No corrupted prose fragments detected.");
      } else {
        console.log(`\nCorrupted prose fragments (T-20261029-001 writer class) — repair needs a sanctioned re-render:`);
        for (const c of proseCorrupt) console.log(`\u{1F9F9}  ${c.id}: ${c.fields.join("; ")}`);
      }
      // Referenced-id drift arm (v1.15.0, project-loss-hardening design §5.3b):
      // a ticket id cited in memory/*.md must resolve in a live store or an
      // archive — the vanish vector that ate the original T-20261104-004 filing.
      // Report-only here (the diagnostic surface the runner closeout protocol
      // consults); the machine-enforced FATAL trigger is the dev-sync step.
      const drift = await driftCheck({
        memoryDir: join(workspaceRoot, "memory"),
        serviceDir: ticketsDir,
        governanceDir,
      });
      if (drift.unresolved.length === 0) {
        console.log(`No unresolved ticket-id citations in memory/ (${drift.cited} distinct id(s) cited, all resolve).`);
      } else {
        console.log(
          `\nUnresolved ticket-id citations in memory/ (${drift.unresolved.length} of ${drift.cited} cited) — silent-loss candidates, triage each:`,
        );
        for (const f of drift.unresolved)
          console.log(`🔎  ${f.id} cited at ${f.file}:${f.line} — resolves in NO store or archive`);
      }
      // v1.17.0 (T-20261127-001a, spec
      // docs/designs/2026-11-27-ticket-store-drift-and-nextid-design.md §3.2): the
      // AMBIGUOUS arm — cited ids resolving in MULTIPLE stores/archives are provenance
      // problems (the ticket exists, twice), not losses; reported separately from the
      // unresolved (silent-loss) block above, same findings the dev-sync step warns on.
      if (drift.ambiguous.length > 0) {
        console.log(
          `\nAmbiguous ticket-id citations in memory/ (${drift.ambiguous.length} of ${drift.cited} cited) — resolve in MULTIPLE stores (provenance problem, NOT a loss):`,
        );
        for (const f of drift.ambiguous) {
          const where = f.locations.length > 0 ? f.locations.join(" and ") : "multiple stores";
          console.log(`⚠️  ${f.id} cited at ${f.file}:${f.line} — exists in BOTH ${f.scope}: ${where}`);
        }
        console.log(`    Fix: qualify with 'governance/<id>' / 'service/<id>' or de-duplicate the store.`);
      }
      // v1.3.0 (T-20261207-001, spec docs/designs/2026-12-07-citation-resolution-design.md):
      // the HISTORY arm — an id that resolves in no live store and no archive but whose
      // ticket file a HEAD-reachable commit added. Non-fatal for the same reason the
      // dev-sync step is: the ticket provably existed, the citation is a historical
      // record, and rewriting it would re-arm the memory union-verify gate.
      if (drift.historical.length > 0) {
        console.log(
          `\nHistorically-resolved ticket-id citations in memory/ (${drift.historical.length} of ${drift.cited} cited) — recorded before a rename/removal, NOT a loss:`,
        );
        for (const f of drift.historical)
          console.log(`🕘  ${f.id} cited at ${f.file}:${f.line} — added at ${f.commit.slice(0, 12)} as ${f.path}`);
      }
      // v1.24.0 (spec 2026-12-06-ticket-identity-reconcile §3.8): ticket identity arm —
      // report-only, count-always, never mutates, never changes the exit code. This is
      // the soak-data surface for TICKET_RECONCILE_MODE=report and the detection
      // backstop for a raw `git commit` that bypassed the /sync reconcile step.
      {
        const identityPlan = planTicketReconcile(governanceDir);
        const countOf = (verdict: string): number => identityPlan.findings.filter((f) => f.verdict === verdict).length;
        const duplicate = countOf("duplicate");
        const acknowledged = countOf("duplicate-acknowledged");
        const collision = countOf("id-collision");
        const unparseable = countOf("unparseable");
        const unfingerprinted = identityPlan.findings
          .filter((f) => f.verdict === "unfingerprinted")
          .reduce((n, f) => n + f.ids.length, 0);
        // Amendment §12.1: an acknowledged pair is never silent. It is advisory, so it
        // never changes the exit code, but it stays visible here for the life of the pair.
        if (duplicate + acknowledged + collision + unparseable + unfingerprinted === 0) {
          console.log("No ticket identity findings.");
        } else {
          console.log(
            `Ticket identity: ${duplicate} duplicate, ${collision} id-collision, ${unparseable} unparseable, ${unfingerprinted} unfingerprinted, ${acknowledged} acknowledged (run 'ticket.ts reconcile --check').`,
          );
        }
      }
      // v1.25.0 (2026-12-07, T-20261207-013 — spec
      // docs/designs/2026-12-07-ticket-id-allocation-design.md §D5): cross-checkout arm.
      // Report-only, like every other arm: it never mutates and never changes the exit
      // code. Splits two classes so the signal stays readable — an IDENTITY divergence
      // (same id, different fingerprint/kind/title/service/created_at) is a reissued id
      // and is listed per id with both paths; a CONTENT divergence (same identity,
      // different bytes) is an in-flight edit of the ticket being closed in the current
      // PR — every landing touches ticket files, so it is counted, not listed. Lagging
      // ids (on origin/main, absent here) name the lagging-checkout shape directly.
      console.log("\nCross-checkout store view (origin/main, report-only):");
      {
        const cross = diffTicketStoreAgainstRemote(workspaceRoot);
        if (cross.status !== "available") {
          const why =
            cross.status === "unreadable"
              ? `unreadable — ${cross.detail ?? "no detail"} (create refuses to mint ids in this state; fix: git fetch origin main)`
              : `not applicable — ${cross.detail ?? cross.status} (create keeps the local-only allocation path)`;
          console.log(`  ${cross.ref}: ${why}`);
        } else {
          console.log(
            `  ${cross.ref} @ ${(cross.commit ?? "").slice(0, 12)}: ${cross.laggingIds.length} id(s) absent locally, ${cross.identity.length} identity divergence(s), ${cross.contentCount} content divergence(s)${cross.unclassified > 0 ? `, ${cross.unclassified} unclassified` : ""}`,
          );
          if (cross.identity.length > 0) {
            console.log(
              `\nSame-id identity divergence vs ${cross.ref} (${cross.identity.length}) — two different tickets share one id, renumber one:`,
            );
            for (const d of cross.identity)
              console.log(`🔀  ${d.id}: local ${d.localPath} vs ${cross.ref}:${d.remotePath}`);
            console.log(`    Fix: 'bun scripts/ticket.ts reconcile --check' plans the renumber.`);
          }
          if (cross.contentCount > 0) {
            console.log(
              `    ${cross.contentCount} same-id content divergence(s) — in-flight edits of the ticket(s) this branch carries (expected during a landing).`,
            );
          }
        }
      }
      // v1.30.0 (2026-12-07, T-20261207-014 — spec
      // docs/designs/2026-12-07-ticket-id-reservation-design.md §D5): reservation arm.
      // Report-only like every other arm: it never mutates (local or remote) and never
      // changes the exit code. PENDING is an in-flight claim from an OPEN PR — the
      // expected healthy state, not a fault. LANDED is redundant and names the prune
      // candidate. DOUBLE-CLAIMED is the harmful class: the id is held by a ticket whose
      // fingerprint differs from the one the reservation recorded. UNVERIFIED is honest:
      // a peer's reservation commit object is not in this clone (the namespace is not
      // fetched), so its identity cannot be compared here.
      console.log("\nTicket id reservations (refs/ticket-reservations/* on origin, report-only):");
      {
        const view = resolveRemoteTicketStoreView(workspaceRoot);
        if (view.status !== "available") {
          console.log(
            `  ${view.ref}: not readable (${view.detail ?? view.status}) — reservation identities cannot be compared here`,
          );
        }
        const localFingerprint = (id: string): string | null => {
          for (const storeDir of [governanceDir, ticketsDir]) {
            if (!existsSync(join(storeDir, `${id}.yaml`))) continue;
            try {
              return computeFingerprint(readTicketRaw(storeDir, id));
            } catch {
              return null;
            }
          }
          return null;
        };
        const state = readReservationState({ repoRoot: workspaceRoot, view, localFingerprint });
        if (state.status !== "available") {
          console.log(
            `  reservation state unavailable — ${state.detail ?? "git ls-remote failed"} ` +
              `(create REFUSES to mint ids in strict mode while origin is unreachable; restore push access or set TICKET_ID_ALLOCATION_MODE=local)`,
          );
        } else {
          const summary = [
            `${state.pending.length} pending (not landed)`,
            `${state.landed.length} landed (prune candidate${state.landed.length === 1 ? "" : "s"})`,
            `${state.doubleClaimed.length} double-claimed`,
            `${state.unverified} unverified`,
          ];
          if (state.duplicateRefs.length > 0) summary.push(`${state.duplicateRefs.length} duplicate ref name(s)`);
          console.log(`  ${summary.join(", ")}`);
          for (const r of state.pending) {
            const identity = r.fingerprint === null ? "identity not readable in this clone" : r.fingerprint;
            console.log(`⏳  ${r.id} reserved (${r.ref}) — ${identity}`);
          }
          if (state.doubleClaimed.length > 0) {
            console.log(
              `\nDouble-claimed reservations (${state.doubleClaimed.length}) — the id was reserved for one ticket and is held by another, renumber one:`,
            );
            for (const d of state.doubleClaimed)
              console.log(`🔀  ${d.id}: reserved as ${d.reserved} vs held as ${d.holder} (${d.source}) — ${d.ref}`);
            console.log(`    Fix: 'bun scripts/ticket.ts reconcile --check' plans the renumber; prune the ref after.`);
          }
          for (const d of state.duplicateRefs) {
            console.log(`⚠️  ${d.sequence} is reserved under ${d.refs.length} ref names: ${d.refs.join(", ")}`);
          }
          if (state.landed.length > 0) {
            console.log(
              `    ${state.landed.length} landed reservation(s) are redundant — 'bun scripts/ticket.ts reservation-prune' plans the cleanup.`,
            );
          }
        }
      }
      // Archive visibility (design 2026-10-04-ticket-archive-design.md): archived
      // tickets leave the live stores, so state them here instead of staying silent.
      const archivedCount =
        listTickets(archiveDirFor(ticketsDir)).length + listTickets(archiveDirFor(governanceDir)).length;
      if (archivedCount > 0) {
        console.log(
          `\n${archivedCount} archived ticket(s) in tickets/archive and tickets/governance/archive — list with 'list --archived'.`,
        );
      }
      // v1.22.0 (design 2026-12-06 §3.3): delegation queue depth — report-only.
      // A dead hub accumulates a visible backlog instead of a silent one; the
      // age is measured from the ticket's last transition into waiting.
      const delegationTickets = [...listTickets(ticketsDir), ...listTickets(governanceDir)].filter(
        (t) => t.hub !== undefined,
      );
      const waitingByHub = new Map<string, Ticket[]>();
      for (const t of delegationTickets) {
        if (t.status !== "waiting") continue;
        const rows = waitingByHub.get(t.hub!) ?? [];
        rows.push(t);
        waitingByHub.set(t.hub!, rows);
      }
      const queueHubs = [...new Set([...registryHubNames(), ...waitingByHub.keys()])].sort();
      console.log("\nDelegation queue depth (status waiting, report-only):");
      if (queueHubs.length === 0) console.log("  (no registry hubs and no waiting delegation ticket)");
      for (const hub of queueHubs) {
        const rows = waitingByHub.get(hub) ?? [];
        if (rows.length === 0) {
          console.log(`  ${hub}: 0 waiting`);
          continue;
        }
        const oldestAt = rows
          .map((t) => [...t.history].reverse().find((h) => !isActionEntry(h) && h.to === "waiting")?.at ?? t.created_at)
          .sort()[0];
        const ageHours = Math.floor((Date.now() - Date.parse(oldestAt)) / 3_600_000);
        console.log(`  ${hub}: ${rows.length} waiting (oldest ${ageHours}h)`);
      }
      // v1.23.0 (spec 2026-12-06-ticket-completion-evidence §3.6): completion-evidence
      // visibility — report-only, never mutates, never changes the exit code. A done
      // ticket with no evidence was closed by a non-gated path (a direct moveTicket
      // caller, or before the field existed) — the detection backstop behind the
      // CLI-level gate. Upstream done tickets carrying upstream.resolution are
      // EXCLUDED: that block (outcome + non-empty summary + https pr_url) is the
      // upstream closeout's own structured evidence and is schema-required, so listing
      // those tickets would be permanent noise. Archived tickets are out of scope, as
      // in every other doctor arm; `show` still renders their evidence.
      const liveTickets = [...listTickets(ticketsDir), ...listTickets(governanceDir)];
      const doneTickets = liveTickets.filter((t) => t.status === "done");
      const noEvidence = doneTickets.filter(
        (t) => (t.evidence === undefined || t.evidence.length === 0) && t.upstream?.resolution === undefined,
      );
      if (noEvidence.length === 0) {
        console.log("No done tickets without completion evidence.");
      } else {
        console.log(
          `\nDone tickets without completion evidence (${noEvidence.length} of ${doneTickets.length} done) — closed by a non-gated path or before evidence recording:`,
        );
        for (const t of noEvidence) {
          const closing = [...t.history].reverse().find((h) => !isActionEntry(h) && h.to === "done");
          const doneAt = (closing && !isActionEntry(closing) ? closing.at : undefined) ?? t.created_at;
          console.log(`📝  ${t.id} [${t.kind}] done ${doneAt.slice(0, 10)}`);
        }
        console.log(`    Fix: close with 'move <id> done --result "<summary>" --evidence "<check> → <outcome>"'.`);
      }
      // v1.32.0 (spec 2026-12-15-backport-delivery-parity-gate-design.md §Integration 2):
      // backport delivery parity arm — report-only like every other arm (never mutates,
      // never changes the exit code). Re-runs the same live comparison as the resolve
      // gate over live done tickets whose upstream resolution outcome is `fixed`;
      // archived tickets are out of scope.
      {
        const fixedUpstreamDone = liveTickets.filter(
          (t) => t.status === "done" && t.upstream?.resolution?.outcome === "fixed",
        );
        const parityRows: Array<{ id: string; findings: DeliveryParityFinding[] }> = [];
        for (const t of fixedUpstreamDone) {
          if (!t.upstream) continue;
          const findings = collectLiveDeliveryParityFindings(workspaceRoot, t.upstream);
          if (findings.length > 0) parityRows.push({ id: t.id, findings });
        }
        if (parityRows.length === 0) {
          console.log("No backport delivery parity findings.");
        } else {
          console.log(
            `\nBackport delivery parity findings (${parityRows.length} of ${fixedUpstreamDone.length} done fixed upstream ticket(s); report-only):`,
          );
          for (const row of parityRows) {
            for (const f of row.findings) {
              console.log(`📐  ${row.id}: ${f.path} [${f.code}] ${f.detail}`);
            }
          }
          console.log(
            "    Fix: carry the project source text into the template copy with only canonical section adaptations (or bump template version ≥ project source version).",
          );
        }
      }
      // v1.19.0 (T-20261129-021, spec
      // docs/designs/2026-11-29-ticket-lock-semaphore-v2-design.md §3-D,
      // DEC-20261129-005 default ③): Locks section — the lock observability
      // surface lands HERE (doctor is the store-status diagnostic surface;
      // the dispatch's "status" arm; no standalone locks subcommand until
      // demonstrated need). Report-only: held/free/stale per store, holder,
      // mode. A flock `free + STALE` row is a crashed holder's leftover owner
      // file — informational (the kernel holds no lock; no takeover needed).
      console.log(`\nLocks (mode=${resolveTicketLockMode()}):`);
      for (const dir of [ticketsDir, governanceDir]) {
        for (const r of inspectTicketLocks(dir)) {
          const statePart = r.held
            ? `HELD by ${r.holder ?? "unknown"}${r.pid !== undefined ? ` (pid ${r.pid})` : ""}${r.at ? ` since ${r.at}` : ""}`
            : "free";
          const stalePart = r.stale ? " STALE" : "";
          const agePart = r.ageMs !== undefined ? ` age=${Math.round(r.ageMs)}ms` : "";
          const modePart = r.mode ? ` mode=${r.mode}` : "";
          const kindPart = r.kind === "free" ? "" : ` ${r.kind}`;
          console.log(`  ${dir}:${kindPart} ${statePart}${stalePart}${agePart}${modePart}`);
        }
      }
      break;
    }
    case "reservation-prune": {
      // v1.30.0 (T-20261207-014, spec §D4): the EXCLUSIVE cleanup for reservation refs.
      // Dry-run by default — it deletes remote refs, so the operator reviews the plan
      // first (the `archive` idiom). Deliberately never automatic: `create` must not be
      // able to delete a peer's fresh claim for an id that is about to land.
      const { flags } = parseFlags(rest);
      const apply = flags.apply === true;
      const idFlag = flags.id;
      if (idFlag !== undefined && (typeof idFlag !== "string" || idFlag.trim() === "")) {
        fail("--id requires a ticket id: --id T-YYYYMMDD-NNN");
      }
      const onlyId = idFlag as string | undefined;
      if (onlyId !== undefined) {
        // Grammar check before any remote call. A targeted delete exists for the one
        // class the landed-id intersection can never reach: an ABANDONED claim whose
        // ticket will never land (a create that died after the reservation push).
        const targetRef = reservationRef(onlyId);
        const listed = listReservations(workspaceRoot);
        if (listed.status !== "available") {
          fail(`cannot list reservation refs: ${listed.detail ?? "git ls-remote failed"}`);
        }
        const target = listed.refs.find((r) => r.id === onlyId);
        if (target === undefined) fail(`no reservation ref exists for ${onlyId} (${targetRef})`);
        if (!apply) {
          console.log(`[dry-run]  ${target.ref} would be deleted (targeted by --id — an abandoned claim)`);
          console.log("\nRe-run with --apply to delete it.");
          break;
        }
        const deleted = applyReservationPrune(workspaceRoot, [target]);
        if (deleted.failed.length > 0) fail(`could not delete ${target.ref}: ${deleted.failed[0].detail}`);
        console.log(`✅ deleted ${target.ref}`);
        break;
      }
      const pruneView = resolveRemoteTicketStoreView(workspaceRoot);
      if (pruneView.status !== "available") {
        fail(
          `cannot determine which reservations are redundant: the ${pruneView.ref} store view is not readable ` +
            `(${pruneView.detail ?? pruneView.status}) — run 'git fetch origin main' first. Nothing was deleted.`,
        );
      }
      const plan = planReservationPrune(workspaceRoot, pruneView);
      if (plan.status !== "available") fail(`cannot list reservation refs: ${plan.detail ?? "git ls-remote failed"}`);
      if (plan.remove.length === 0) {
        console.log(
          `No redundant reservations: ${plan.keep.length} held ref(s), none of their ids is on ${pruneView.ref}.`,
        );
        break;
      }
      for (const r of plan.remove) {
        console.log(`${apply ? "🧹" : "[dry-run]"}  ${r.ref}  (id landed on ${pruneView.ref})`);
      }
      if (!apply) {
        console.log(
          `\n${plan.remove.length} redundant reservation(s); ${plan.keep.length} live claim(s) kept. ` +
            `Re-run with --apply to delete the redundant refs.`,
        );
        break;
      }
      const applied = applyReservationPrune(workspaceRoot, plan.remove);
      for (const f of applied.failed) console.error(`⚠️  ${f.ref}: ${f.detail}`);
      console.log(
        `\n✅ deleted ${applied.removed.length} redundant reservation ref(s)` +
          `${applied.failed.length > 0 ? `, ${applied.failed.length} failed` : ""}; ${plan.keep.length} live claim(s) kept.`,
      );
      break;
    }
    case "board": {
      const { flags } = parseFlags(rest);
      const tickets = [...listTickets(ticketsDir), ...listTickets(governanceDir)];
      const lanes: Status[] = ["backlog", "waiting", "running", "review", "done", "failed"];
      if (flags.html) {
        const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Ticket Board</title>
<style>body{font-family:sans-serif}.lane{display:inline-block;vertical-align:top;width:180px;margin:8px;padding:8px;border:1px solid #ccc}.card{border:1px solid #999;margin:4px 0;padding:4px;font-size:12px}</style>
</head><body>
${lanes
  .map(
    (lane) =>
      `<div class="lane"><h3>${escapeHtml(lane)}</h3>${tickets
        .filter((t) => t.status === lane)
        .map(
          (t) =>
            `<div class="card">${escapeHtml(t.id)}<br>${escapeHtml(t.kind === "service" ? (t.service ?? "") : (t.title ?? ""))}</div>`,
        )
        .join("")}</div>`,
  )
  .join("")}
</body></html>`;
        console.log(html);
      } else {
        for (const lane of lanes) {
          console.log(`\n## ${lane}`);
          for (const t of tickets.filter((t) => t.status === lane))
            console.log(`  ${t.id}  ${t.kind === "service" ? t.service : t.title}`);
        }
      }
      break;
    }
    case "repair-history": {
      // v1.10.0 (T-20261007-004): one-off legacy-history repair — drop
      // non-chaining duplicate edges (the doubled backlog→waiting from the
      // 2026-10-06 upstream import), sort entries chronologically, and
      // reconcile created_at with the earliest recorded event. Dry-run by
      // default; --apply writes (the mutated ticket is schema-validated before
      // the atomic write, so an unrepairable shape refuses loudly).
      const { positional, flags } = parseFlags(rest);
      const id = positional[0];
      if (!id) {
        console.error("usage: ticket.ts repair-history <id> [--apply] — dry-run plan by default");
        process.exit(1);
      }
      const { dir, id: resolvedId } = resolveTicketDir(id);
      const { plan, changed } = repairTicketHistory(dir, resolvedId, { apply: flags.apply === true });
      if (!changed) {
        console.log(`✅ ${resolvedId}: history already schema-clean — nothing to repair`);
      } else {
        console.log(
          `${flags.apply === true ? "🛠  repaired" : "📋 plan (dry run — add --apply to write)"} ${resolvedId}:`,
        );
        for (const d of plan.dropped)
          console.log(`   drop ${d.at} ${d.from ?? "null"} → ${d.to} (non-chaining duplicate edge)`);
        if (plan.createdAtTo !== plan.createdAtFrom)
          console.log(`   created_at ${plan.createdAtFrom} → ${plan.createdAtTo} (reconciled with the earliest event)`);
      }
      break;
    }
    case "archive": {
      // v1.9.0 (design 2026-10-04-ticket-archive-design.md): done tickets leave the
      // live stores after a dwell of DEFAULT_ARCHIVE_DAYS. Dry-run by default —
      // governance tickets are git-tracked, so the operator reviews the plan first.
      const { flags } = parseFlags(rest);
      if (flags.restore !== undefined) {
        const id = String(flags.restore);
        const loc = resolveTicketLocation(ticketsDir, governanceDir, id);
        if (!loc.archived)
          fail(
            `${loc.id} is not archived — it is live in ${loc.dir === governanceDir ? "tickets/governance" : "tickets"}`,
          );
        // Archived ids resolve to the archive dir (review C1); the live store is its parent.
        const storeDir = dirname(loc.dir);
        restoreTicket(storeDir, loc.id);
        console.log(
          `✅ ${loc.id} restored: ${loc.dir} -> ${storeDir === governanceDir ? "tickets/governance" : "tickets"}`,
        );
        break;
      }
      let days = DEFAULT_ARCHIVE_DAYS;
      if (flags.days !== undefined) {
        if (typeof flags.days !== "string" || !/^\d+$/.test(flags.days)) {
          fail(`--days must be a non-negative integer, got: ${flags.days}`);
        }
        days = Number(flags.days);
      }
      const stores = [
        { label: "tickets/governance", dir: governanceDir },
        { label: "tickets", dir: ticketsDir },
      ];
      const plans = stores.map((s) => ({ ...s, list: archiveCandidates(s.dir, days) }));
      const total = plans.reduce((n, p) => n + p.list.length, 0);
      // Single scan shared by plan and apply (review M3): the summary reports
      // exactly the candidates this invocation scanned.
      const candidatesByDir = new Map(plans.map((p) => [p.dir, p.list]));
      if (total === 0) {
        console.log(`No tickets done >= ${days}d to archive.`);
        break;
      }
      const apply = flags.apply === true;
      for (const p of plans) {
        for (const c of p.list) {
          const label = c.ticket.kind === "service" ? (c.ticket.service ?? "") : (c.ticket.title ?? "");
          console.log(
            `${apply ? "📦" : "[dry-run]"}  ${p.label}/${c.ticket.id}  done ${Math.floor(c.ageDays)}d ago  ${label.slice(0, 80)}`,
          );
        }
      }
      if (!apply) {
        console.log(`\n${total} ticket(s) eligible (done >= ${days}d). Re-run with --apply to archive.`);
        break;
      }
      let moved = 0;
      for (const p of plans) moved += archiveTickets(p.dir, days, { candidates: candidatesByDir.get(p.dir) }).length;
      console.log(
        `\n✅ archived ${moved} ticket(s) (done >= ${days}d). tickets/governance/archive is git-tracked — commit the renames.`,
      );
      break;
    }
    case "restore-file": {
      // v1.19.0 (T-20261129-021, spec
      // docs/designs/2026-11-29-ticket-lock-semaphore-v2-design.md §3-C): the
      // sanctioned LOCKED byte-identical restore for gate-repair flows —
      // replaces raw `cp` in dev-sync 3.88's verbatim-restore guidance. The
      // pair lock makes the exists-refusal → atomic-rename window
      // before-the-fact mutual exclusion instead of the bump guard's
      // after-the-fact defense. storeDir derivation when omitted: a source
      // path under a governance/ segment restores into the governance store,
      // otherwise the service store (explicit storeDir always wins).
      const [sourceArg, storeArg] = rest;
      if (!sourceArg) {
        fail(
          "usage: ticket.ts restore-file <sourcePath> [storeDir] — sourcePath basename must match ^(T|U)-\\d{8}-\\d{3,4}\\.yaml$",
        );
      }
      const sourcePath = resolve(sourceArg);
      if (!existsSync(sourcePath)) fail(`source not found: ${sourcePath}`);
      let targetStoreDir: string;
      if (storeArg) {
        targetStoreDir = resolve(storeArg);
      } else {
        targetStoreDir = sourcePath.includes(`${sep}governance${sep}`) ? governanceDir : ticketsDir;
      }
      const restored = restoreTicketFile(targetStoreDir, sourcePath);
      console.log(
        `✅ ${restored.id} restored into ${targetStoreDir === governanceDir ? "tickets/governance" : "tickets"} (pair-locked, byte-identical)`,
      );
      break;
    }
    case "mirror-store": {
      // v1.20.0 (T-20261129-028, spec
      // docs/designs/2026-11-29-ticket-store-root-resolution-design.md): the
      // sanctioned byte-identical store mirror for fresh-worktree trains.
      // The TARGET is always THIS workspace (workspaceRoot — TICKET_WORKSPACE_ROOT
      // redirects it for tests); the SOURCE comes from the required --from flag.
      // --absent-only (T-20261129-028 dogfood amendment): copy only files the
      // target tree lacks; differing existing files are reported loudly, never
      // overwritten — the sanctioned form of the 2026-11-29 trains' selective
      // remedy when the main checkout carries in-flight tracked-ticket edits.
      const { flags } = parseFlags(rest);
      const fromFlag = flags["from"];
      const dryRun = flags["dry-run"] === true;
      const absentOnly = flags["absent-only"] === true;
      if (typeof fromFlag !== "string" || fromFlag === "") {
        fail(
          "usage: ticket.ts mirror-store --from <workspaceRoot> [--dry-run] [--absent-only] — --from is the source workspace whose live store is mirrored into this tree (usually the main checkout; required, never guessed); --absent-only copies only files the target lacks and never overwrites",
        );
      }
      const sourceRoot = resolve(fromFlag);
      if (!existsSync(join(sourceRoot, "tickets"))) {
        fail(
          `source store not found: ${join(sourceRoot, "tickets")} — pass the source WORKSPACE root, not the tickets dir`,
        );
      }
      const plan = mirrorTicketStore(sourceRoot, workspaceRoot, { apply: !dryRun, absentOnly });
      if (dryRun) {
        console.log(
          `mirror-store (dry run — nothing written): ${plan.copyCount} would be copied, ${plan.skipCount} identical (skipped), ${plan.conflicts.length} conflict(s)`,
        );
        for (const e of plan.entries) {
          const detail = e.action === "copy" ? "" : ` (${e.sourceBytes} -> ${e.targetBytes} bytes)`;
          console.log(`  [${e.action}] ${e.relPath}${detail}`);
        }
        for (const p of plan.skippedIrregular) console.log(`  [irregular-skipped] ${p}`);
        if (plan.conflicts.length > 0) {
          console.error(
            "  Conflicts block the apply (all-or-nothing): inspect each divergence, then align or remove the target file consciously — or pass --absent-only when the conflicts are the source side's in-flight tracked edits the target does not take.",
          );
        }
        break;
      }
      console.log(
        `✅ mirror-store: ${plan.copyCount} copied, ${plan.skipCount} skipped (identical), ${plan.conflicts.length} conflicts${absentOnly ? " (--absent-only: conflicts NOT applied, listed below)" : ""} — source ${sourceRoot} pair-locked, byte-identical, nothing staged`,
      );
      if (absentOnly && plan.conflicts.length > 0) {
        for (const c of plan.conflicts) {
          console.warn(
            `  ⚠️  [conflict-skipped] ${c.relPath} (source ${c.sourceBytes} vs target ${c.targetBytes} bytes — target kept)`,
          );
        }
      }
      break;
    }
    default:
      console.log(
        "usage: bun scripts/ticket.ts <create|list|show|next|move|content-ack|triage|resolve|reprioritize|change-request|approval-verify|board|reconcile|doctor|archive|restore-file|mirror-store|repair-history|reservation-prune> ...",
      );
      process.exit(cmd ? 1 : 0);
  }
} catch (err) {
  console.error(`❌ ${(err as Error).message}`);
  process.exit(1);
}
