#!/usr/bin/env bun
// @version 1.21.0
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
//   show <id>: display full ticket with upstream request boundary tags when present.
// Design: docs/archive/superpowers/specs/2026-07-16-service-ticket-kanban-design.md,
//         docs/designs/2026-08-16-governance-backlog-design.md (not_before / --ready / --kind),
//         docs/designs/2026-10-01-upstream-request-mcp-design.md (§14.1)

import { resolve, join, dirname, sep } from "node:path";
import { existsSync } from "node:fs";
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
} from "./helpers/ticket-store.ts";
import { driftCheck } from "./helpers/ticket-drift.ts";
import { dump } from "js-yaml";
import type { Priority, Status, Kind, Ticket } from "./helpers/ticket-schema.ts";
import { PRIORITIES, corruptedProseFinding, resolvePriorityInput } from "./helpers/ticket-schema.ts";
import { parseActor, ReprioritizeRefusedError } from "./helpers/reprioritize.ts";
import { effectiveOperationalState, readState, HubStateError } from "./helpers/hub-state.ts";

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

function fail(msg: string): never {
  console.error(`❌ ${msg}`);
  process.exit(1);
}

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
      if (hubFlag !== undefined) {
        hubName = String(hubFlag);
        if (!/^co-[a-z0-9-]{1,40}$/.test(hubName)) {
          fail(`--hub must match co-<slug> (got: ${hubFlag})`);
        }
        const hubState = (() => {
          try {
            return readState(join(workspaceRoot, "Projects", hubName), hubName);
          } catch (err) {
            if (err instanceof HubStateError) fail(`cannot verify hub '${hubName}' state: ${err.message}`);
            throw err;
          }
        })();
        if (hubState) {
          const effective = effectiveOperationalState(hubState);
          if (effective === "UNAVAILABLE") {
            const expired =
              hubState.operational_state !== "UNAVAILABLE"
                ? ` (declared ${hubState.operational_state} on an EXPIRED TTL lease until ${hubState.ttl_lease?.expires_at ?? "?"})`
                : "";
            fail(
              `refused: hub '${hubName}' is UNAVAILABLE${expired} — delegated ticket creation is blocked (design §3.4). Next declaration or probe re-opens the channel`,
            );
          }
        }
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
        if (!title)
          fail(
            'usage: ticket.ts create --manual "<title>" [--priority low|normal|high|urgent] [--priority-alias P0|P1|P2|P3] [--not-before YYYY-MM-DD] [--hub co-<slug>] [--description "<text>"] [--allow-duplicate]',
          );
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
          { kind: "manual", title, priority, not_before: notBefore, hub: hubName, description },
          { allowDuplicate: flags["allow-duplicate"] === true, contentReceipts: contentReceipts(rest) },
        );
        console.log(
          `✅ Created manual ticket ${t.id}: ${title}${notBefore ? ` (not before ${notBefore})` : ""}${hubName ? ` (hub ${hubName})` : ""}`,
        );
      } else {
        const serviceId = positional[0];
        if (!serviceId)
          fail(
            'usage: ticket.ts create <service-id> [--priority ...] [--priority-alias P0|P1|P2|P3] [--inputs \'{"k":"v"}\'] [--hub co-<slug>]',
          );
        const catalog = loadCatalog(catalogPath);
        if (!catalog.services.some((s) => s.id === serviceId))
          fail(`unknown service id: ${serviceId} (see services.yaml)`);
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
          { kind: "service", service: serviceId, priority, inputs, hub: hubName },
          { allowDuplicate: flags["allow-duplicate"] === true, contentReceipts: contentReceipts(rest) },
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
      if (!id || !status) fail('usage: ticket.ts move <id> <status> [--force] [--error "<text>"] [--result "<text>"]');
      // T-20260912-023: closing a ticket requires a non-empty outcome summary.
      // Deliberately NOT bypassable by --force — a forced done without a result
      // would defeat the audit trail the requirement exists to guarantee.
      if (status === "done") {
        const result = flags.result;
        if (typeof result !== "string" || result.trim() === "") {
          fail(
            'usage: ticket.ts move <id> done --result "<text>" — moving to done requires a non-empty --result outcome summary (--force does not bypass this)',
          );
        }
      }
      const { dir, id: bareId } = resolveTicketDir(id);
      const moved = moveTicket(dir, bareId, status as Status, {
        force: Boolean(flags.force),
        error: flags.error as string | undefined,
        result: flags.result as string | undefined,
        contentReceipts: contentReceipts(rest),
      });
      console.log(`✅ ${id} -> ${moved.status}`);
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
      // Archive visibility (design 2026-10-04-ticket-archive-design.md): archived
      // tickets leave the live stores, so state them here instead of staying silent.
      const archivedCount =
        listTickets(archiveDirFor(ticketsDir)).length + listTickets(archiveDirFor(governanceDir)).length;
      if (archivedCount > 0) {
        console.log(
          `\n${archivedCount} archived ticket(s) in tickets/archive and tickets/governance/archive — list with 'list --archived'.`,
        );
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
        "usage: bun scripts/ticket.ts <create|list|show|next|move|content-ack|triage|resolve|reprioritize|board|doctor|archive|restore-file|mirror-store|repair-history> ...",
      );
      process.exit(cmd ? 1 : 0);
  }
} catch (err) {
  console.error(`❌ ${(err as Error).message}`);
  process.exit(1);
}
