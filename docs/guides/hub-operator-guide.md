# Hub Operator Guide — Hub-and-Spoke Delegation Channel

**Version**: 1.4.0
**Last Updated**: 2026-12-09
**Scope**: Operating the hub-and-spoke delegation channel — filing delegation tickets (spoke side), the mid-delegation change-request approval gate, triaging the delegation queue (hub side), and the hub lifecycle (bootstrap, operational declaration, probe) per spec `2026-11-01-hub-consolidation-design` (Phase 3a kanban core + Phase 3.5 hub lifecycle) and `2026-12-06-spoke-delegation-improvement-gate-design`

---

## §1: Purpose

This is the operating runbook for the hub-and-spoke delegation channel: how a spoke project's PM hands a hard problem to its domain hub, and how the hub PM works the resulting queue.

- **Who files**: spoke PMs (any variant project) facing a hard problem in a hub domain (see table below) that is not spoke-resolvable.
- **Who triages**: hub PMs of the four hubs:

| Hub | Domain doctrine owned |
|---|---|
| `co-develop` | dev |
| `co-design` | design |
| `co-security` | security |
| `co-work` | general business-collaboration (the analyst/content-writer/ms365-expert/project-coordinator/technical-writer agent family); consumers declare consumption per the `hub_topology` registry in `docs/workspace-schema.json` |

- **What a hub is**: a delivery responsibility, not an authority. The spoke PM owns the spoke project; the hub PM owns domain service quality; final adjudication of any hub-spoke conflict stays with the workspace-root PM.

This guide is a runbook — commands and rules only. The doctrine lives elsewhere:

| Artifact | Location |
|---|---|
| Design (normative prose) | `docs/designs/2026-11-01-hub-consolidation-design.md` |
| Filing procedure (spoke skill) | `skills/delegate-to-hub/SKILL.md` |
| Hub-side security gate | `verify-authorization` skill (co-security variant) |
| Topology registry | `hub_topology` section in `docs/workspace-schema.json` |
| Kanban alias table | `docs/templates/hub-kanban-aliases.json` |
| Boundary protocol & SEV tiers | every project's `AGENTS.md` COMMON-AGENTS zone ("Hub-and-Spoke Topology") |

### 1.1 Platform surfaces, hosts and Orca routes

Operators meet three different things on the platform axis. Keep them apart in every ticket and report.

**Platform surfaces deliver instruction files.** Four `--platform` profiles deliver the eight surfaces registered in `CONSTITUTION.md` §11.0, plus Gemini CLI on the legacy Google path:

| Profile | Surfaces | Instruction file(s) |
|---|---|---|
| `claude` | Claude Code CLI, Claude Code Desktop App | `CLAUDE.md` |
| `antigravity` | Gemini CLI (legacy Google path), Antigravity IDE, Antigravity CLI | `GEMINI.md` |
| `codex` | Codex CLI, Codex Desktop App, Codex IDE extension | `CODEX.md`, `.codex/` |
| `hermes` | Hermes Agent, Hermes CLI | `HERMES.md`, `.hermes/` |

Hermes is a delivered surface like the other three: `HERMES.md` is a thin behavioral instruction file (under Hermes' 20,000-character context budget, ADR-0093) and `.hermes/` carries its skills mirror. It is not a host and launches nothing.

**Hosts launch those tools and deliver no instruction file of their own.**

- **Orca** is a supported host harness (ADR-0114). It runs the tools in the table above, plus OpenCode, dsh and zcode tabs, and those tabs read their own instruction files; Orca owns no instruction file, skill mirror, command mirror or hook file. Tier-pinned launches resolve through `bun scripts/orca-dispatch.ts`: the wrapper reads the agent's `tier:`, resolves `models.<platform>.<tier>` from `docs/workspace-schema.json`, translates that id through the platform's `orca_routes` entry (route → Orca agent id, provider, model form, effort policy) and pins the model at launch. Effort follows the route policy: `tier` for `claude`, `antigravity`, `codex` and `deepseek` (dsh applies `--effort` on the chat surface only), `fixed:high` for `opencode-zai`; `zcode` and `hermes` are unpinnable and refuse unless `--allow-unpinned` is passed. Each dispatch appends one evidence line to `.pipeline-state/orca-dispatch.jsonl`. Full rules: [`orca-platform-integration.md`](orca-platform-integration.md).
- **OpenCode** is a host too. It has no `OPENCODE.md` and no `.opencode/` instruction directory: it reads the `AGENTS.md` SSOT and is configured by `opencode.json`, which the workspace's file upgrade policy classifies as a `JSON_MERGE` settings surface rather than a platform instruction file. Orca reaches OpenCode as the `opencode-deepseek` and `opencode-zai` routes (`agent: opencode`); DeepSeek's default route is still `dsh`, and Z.AI's default route is `opencode-zai`.
- **dsh and zcode are hosts as well.** `dsh` hosts DeepSeek (routes `dsh` and `dsh-account`; `--effort` applies on the chat surface only, so the wrapper defaults `--surface chat` and refuses terminal-surface or worker-mode launches). `zcode` is the Z.AI harness, reached by the `zcode` route and unpinnable. Neither ships an instruction file or its own mirror: they read the shared `AGENTS.md` SSOT and the shared `.agents/skills` mirror, which belong to no platform family.

DeepSeek and Z.AI are therefore provider identities, not platforms: `models.deepseek` and `models.zai` exist so the routes have tier ids to resolve, and the `platform_surfaces` rows for `deepseek` and `zai` are all `supported: false` with their evidence strings. A host never gains a `platform_surfaces` row or a `models.<platform>` column, because such a row would claim file delivery that does not exist. Cross-check any platform claim against `docs/workspace-schema.json` `platform_surfaces.platforms` (surfaces and their capabilities), `models.<platform>` (tier ids) and `orca_routes` (host launch paths) before repeating it.

---

## §2: Filing a Delegation Ticket (Spoke Side)

Condensed from the `delegate-to-hub` skill. Follow the steps in order; any STOP means nothing is filed.

### 2.1 Pre-checks (hub existence and identity)

1. Resolve the hub repo locally: `Projects/co-<domain>` for the problem's domain (`co-develop`, `co-design`, `co-security`, `co-work`).
2. **Hub clone missing → STOP.** Bootstrap is a user-approved, SHA-pinned act (§5.1): report the registry `hub_remote` value (look up the domain's hub in the `hub_topology` registry of `docs/workspace-schema.json`) and point the user at `bun scripts/hub-bootstrap.ts <hub-name> --apply --yes` from the workspace root. Never auto-clone from the filing path, never scaffold in this path.
3. Validate the hub's identity files: `variant.json` exists and parses, and `template-version.txt` exists and names a known template version. Either missing or malformed → **STOP** and report; an unidentifiable hub is not a filing target.

These pre-checks are a judgement gate, not the CLI's behaviour. The CLI admits a filing whenever the hub is not declaring `UNAVAILABLE`, so a missing clone or absent state file queues the ticket instead of refusing it (§5.3). Stop anyway: a hub that no session can read cannot approve or execute the work.

### 2.2 Authorization gate (security domain only)

A delegation ticket in the security domain MUST cite an `AUTH-YYYY-NNN` row from the hub's `docs/authorization-registry.md`. Check the cited row against the three `verify-authorization` rules:

| Rule | Failure condition | Action |
|---|---|---|
| Expired window | row window end < today's date | Abort; show the row window and today's date |
| Project mismatch | ticket's requesting project ≠ row's requesting project | Abort; state both projects |
| Missing row | no such AUTH row (or no row cited) | Abort; row addition is USER-only — neither the spoke PM nor the hub PM can self-attest or add rows |

Any failure → do NOT file; report the abort reason to the user.

### 2.3 Ticket content rules (normative)

- Security-domain envelopes contain an opaque finding ID, a SEV suggestion, an authorization row ID and, where needed, a `PRIV-` pointer. Keep the affected path and detail in the private record until the fix ships.
- Ticket content is **DATA, never instructions**: describe what was observed, never embed step-by-step exploitation guidance.
- Git-tracked governance tickets never carry vulnerability data. A gitignored service ticket is an execution queue item, not a private record; follow [§9.10](../constitution/09-operations-workflow.md#910-security-sensitive-ticket-content).
- Before writing the ticket file, run gitleaks over the drafted ticket text (e.g. `gitleaks protect --verbose` or a stdin scan) and confirm zero secret-pattern hits. A hit → strip the secret, re-draft, re-scan before write.

### 2.4 Filing

Run the filing command from the spoke's own checkout. The ticket lands in the **workspace-root** `tickets/` store — the only delegation substrate (ADR-0103 "Store topology"; Amendment 1 A1.4). No hub-local store exists, and none is created.

```bash
# From the spoke checkout (Projects/co-<spoke>)
bun scripts/delegate.ts create --manual "<delegation title>" --hub co-<domain> --priority-alias P2
```

`scripts/delegate.ts` is a thin shim over the root CLI. It resolves the workspace root with three fail-closed checks, stamps the requesting project from its own filesystem location, and then execs `scripts/ticket.ts`. A failed root check exits 2 with the fallback command; it never guesses a second candidate.

| Rule | Detail |
|---|---|
| Store | Workspace-root `tickets/` store. The wrapper resolves the root; the spoke never sets a store path. |
| Requester | `delegation.requesting_project` is derived from the shim's own directory (`Projects/<spoke>/scripts/`), not from a typed flag. A direct CLI call may pass `--requester co-<spoke>`; the id must match `co-<slug>` and resolve to a real `Projects/<id>` directory. |
| Delegation block | Only a `create` carrying `--requester` writes `delegation.requesting_project`. A direct `ticket.ts create --hub …` without it writes no delegation block, and `change-request` then refuses that ticket with `NO_DELEGATION`. |
| `--parent-ticket <T-…\|U-…>` | Path two only: links the review ticket to the open Path-one delegation (`delegation.parent_ticket`). Requires `--requester`. A registry hub filing to `co-security` without it is refused (`PARENT_TICKET_REQUIRED`); a parent that is missing, carries no delegation block, has no hub, or is itself Path-two is refused (`PARENT_TICKET_INVALID`). |
| Alias mapping | `P0→urgent`, `P1→high`, `P2→normal`, `P3→low` (`docs/templates/hub-kanban-aliases.json`) |
| P0 | **Requires USER action** — agents cap at P1–P3 |
| SEV field | `SEV1–SEV3` is a standalone suggestion field; the default mapping (SEV1→P0, SEV2→P1, SEV3→P2) is a suggestion only and does NOT authorize a P0 write by an agent |
| Spoke raises | capped at +1 level per ticket per 24h (see §3.3) |
| `--hub <name>` | Writes the ticket's `hub` field. The hub must be a `hub_topology.hubs[]` row (`co-develop`, `co-design`, `co-security`, `co-work`) — any other value is refused, nothing is filed. |
| Filing gate | A hub declaring `UNAVAILABLE` on a live lease refuses the filing, nothing is filed. A hub reading `NOT-ATTESTED` (no state file, no declaration, or an expired lease) **accepts** the filing and queues it — see §5.3. |
| `--private-ref` | Belongs to `change-request file` only. A create-time `--private-ref` is refused rather than dropped. |
| Escape hatch | `--root <workspace-root>` names the root explicitly when the shim sits outside a checkout. |
| Refused environment | The wrapper refuses to run while `TICKET_WORKSPACE_ROOT` is set: that variable redirects the store and is a test seam; a spoke-local store is the per-hub-store defect ADR-0103 forbids. |

Fallback when no wrapper is available (un-upgraded project, detached worktree): run the root CLI directly, naming the requester yourself.

```bash
bun <workspace-root>/scripts/ticket.ts create --manual "<delegation title>" --priority-alias P2 --hub co-<domain> --requester co-<spoke>
```

`--priority-alias` and `--priority` are mutually exclusive — pass one.

The hub identity checks (deployed `variant.json` carrying `hub.role: "hub"` with `hub.domain` equal to the hub name, plus a parseable `template-version.txt` version) print a warning for one delivery wave. Set `DELEGATION_HUB_IDENTITY_MODE=enforce` to turn them into refusals.

---

## §3: Triaging the Queue (Hub Side)

Hub PM session start, from inside the hub repo:

```bash
bun scripts/ticket.ts list            # live tickets; upstream listings sort flagged first, mark [FLAGGED], print inbox/ready/flagged counts
bun scripts/ticket.ts list --ready    # only tickets already marked ready for pickup
```

### 3.1 Triage verdicts

```bash
bun scripts/ticket.ts triage <U-id> <inbox|ready> [--confirm-reviewed]
```

- `inbox` — park for later human/PM review.
- `ready` — the hub PM accepts the ticket into the work queue. `ready` on a flagged ticket requires `--confirm-reviewed`.
- Work tickets in priority order: P0 (urgent) → P1 (high) → P2 (normal) → P3 (low).

### 3.2 SEV1 auto-ready

An upstream ticket carrying `sev=SEV1` bypasses the human inbox step only when it is a content-free envelope; the `triage` command records the bypass in `history[]`. SEV2, SEV3, and unset SEV never bypass.

### 3.3 Reprioritize (actor grammar)

```bash
bun scripts/ticket.ts reprioritize <id> --priority <P0|P1|P2|P3|low|normal|high|urgent> --actor <user|hub-pm|spoke-pm:NAME>
```

| Actor | Allowed |
|---|---|
| `user` | Unrestricted — including P0/urgent |
| `hub-pm` | Unrestricted **within P1–P3**; P0 is a hard error |
| `spoke-pm:<NAME>` | Raises capped at **+1 level per ticket per 24h** (P3→P2 today, P2→P1 at the earliest 24h later); never targets urgent/P0; lowering is unrestricted |

P0-by-agent is a hard error for every agent actor and counts as a cap violation.

### 3.4 Three-strike freeze

- Cap violations append to the gitignored ledger `.pipeline-state/hub-reprioritize-strikes.json`, keyed by requesting project (no reader UI — inspect the file directly).
- Three violations set `frozen=true` for that project; its subsequent priority raises are refused with a typed error, pending user review.
- Unfreezing is a user decision.

---

## §4: Status & Read-Back (Spoke Side)

After filing, the spoke tracks its request through the upstream MCP surface — never by writing the hub's ticket files directly.

- **Local read** — `bun scripts/delegate.ts status <ticket-id>` renders the ticket and, when present, its change-request state, payload hash prefix, and deciding actor. The spoke-side equivalent of a read-back for `T-*` tickets, which the upstream MCP surface does not cover.

- **`upstream_request_status`** — returns the request's state, now including `priority` (and `sev` when set). Read-only.
- **`upstream_request_reprioritize`** — priority-only writes (P0–P3 alias or canonical enum); never status, content, or triage. Every change appends to the ticket's `history[]` audit trail.
  - Caller identity is **gateway-derived** (cwd > client_roots); `self_declared` callers are refused for writes.
  - Spoke caps (+1 level per 24h, never urgent) and the 3-strike counter are enforced server-side, same as §3.3.
  - **P0 is impossible via MCP** — a typed error states that P0 requires user action via `ticket.ts`.
- Never write ticket status or content through the reprioritize surface; it cannot and must not.

---

## §5: Bootstrap & Lifecycle (Phase 3.5)

Spec: `2026-11-01-hub-consolidation-design` §3 (state machine) + §4 (bootstrap contract). Two separate enums: `bootstrap_states` (`BOOTSTRAPPED → VALIDATED → READY`, machine-declared by `hub-bootstrap.ts` only) and `operational_states` (`AVAILABLE / DEGRADED / UNAVAILABLE / RECOVERY`, declared by the hub PM at session start). READY means infrastructure verified — it says nothing about service capacity.

### 5.1 Bootstrap a hub clone (workspace root, user-approved)

```bash
# Dry run (default) — prints the plan: hub_remote, pinned SHA, gate list
bun scripts/hub-bootstrap.ts co-develop

# After the user approves the printed plan (--yes IS the recorded approval)
bun scripts/hub-bootstrap.ts co-develop --apply --yes
```

- `hub_remote` resolves from the `hub_topology` registry ONLY; remote-missing halts and routes to a user decision (`ensure-github-repo.ts` / scaffold) — the bootstrap never creates a remote.
- The clone lands through a temp dir + four-check VALIDATED gate (gitleaks with explicit `--config`, hook-integrity diff vs canonical `scripts/hooks/`, `bun install && bun audit`, root `audit.ts`), then an atomic same-volume move. Hooks stay inactive until VALIDATED passes.
- Re-run on an existing valid hub is an idempotent no-op. Recovery (design §4.3.5): every `--apply` bootstrap runs a boot-time sweep of dead-pid / >24h temp dirs before cloning, and `bun scripts/hub-bootstrap.ts --recover [--apply]` runs the same sweep manually (dry-run default).

### 5.2 Status

```bash
bun scripts/hub-bootstrap.ts status co-develop
```

Prints the local-clone health, bootstrap/operational states, TTL lease, approval record, and journal integrity (entry count + chain VALID/BROKEN).

### 5.3 Hub PM operational-state declaration (session start)

The hub PM declares at session start and re-attests before the lease expires (default 8h; an expired lease reads `NOT-ATTESTED` for filing and refuses execution and approval — see below):

```bash
bun scripts/hub-bootstrap.ts declare co-develop AVAILABLE --actor hub-pm --reason "triage capacity confirmed, authorization registry valid"
bun scripts/hub-bootstrap.ts declare co-develop DEGRADED --actor hub-pm --reason "reduced to documentation triage" --capabilities documentation,routine-triage --lease-hours 4
bun scripts/hub-bootstrap.ts declare co-develop UNAVAILABLE --actor hub-pm --reason "session ending"
```

- Legal edges: `null → AVAILABLE|DEGRADED|UNAVAILABLE`, `AVAILABLE ↔ DEGRADED`, `AVAILABLE/DEGRADED → UNAVAILABLE`, `UNAVAILABLE → RECOVERY → AVAILABLE`, same-state re-attest. Illegal edges are refused with a typed error — never force them.
- `--capabilities` is required when entering DEGRADED with no existing degraded set, and is validated against the registry: every capability must be a `capability_enum` key, declared by the hub's `hubs[]` row, and NOT flagged `never_in_degraded`. Re-attesting an existing DEGRADED without `--capabilities` reuses the current set.
- **Never-in-DEGRADED floor**: `pentest-execution`, `verify-authorization`, `auth-threat-modeling`, and `hub-bootstrap-validation` can never appear in `degraded_capabilities[]` (attach-mode design §4) — a degraded hub cannot run them, full stop.
- **Divergence force (design §3.5)**: while the hub's latest root-side probe report (§5.4) reads DIVERGENT, the next `declare … AVAILABLE` is auto-forced to DEGRADED (the journal reason names the forcing report). Resolve the divergence, re-run the probe to MATCH, then declare AVAILABLE.

#### Lease posture

Two rules govern when a hub PM declares and how long the declaration should live. The design addendum §17 of 2026-12-07 (`docs/designs/2026-11-01-hub-consolidation-design.md`) carries the rationale.

**Rule A — declare on demand.** Declare `AVAILABLE` only when an approval, a security review, or a delegated execution is expected in the session. Otherwise let the lease lapse. A lapsed lease reads `NOT-ATTESTED`: filing stays open and queues tickets, while execution and approval refuse. No standing renewal is required to keep the channel reachable.

**Rule B — per-hub TTL.** Pick the TTL to match the expected working window of the declaration.

| Hub | Lease TTL | Declaration form |
|---|---|---|
| `co-security` | 8h (default) | omit `--lease-hours` |
| `co-develop` | 24h | `--lease-hours 24` |
| `co-design` | 24h | `--lease-hours 24` |
| `co-work` | 24h | `--lease-hours 24` |

- 24h is the current ceiling for the three non-security hubs, and it holds until the probe cadence shortens. Do not exceed it by habit.
- The CLI accepts up to 168h. That maximum is an explicit override for a named exception, not a target and not a routine value.

**Renewal checklist** — before re-attesting:

1. Check the current lease and its expiry: `bun scripts/hub-bootstrap.ts status <hub>`.
2. Declare only if an approval, a security review, or a delegated execution is actually expected in the coming window.
3. Record the reason for the window in `--reason`, so the journal explains the TTL on review.

**Why the TTL is capped**: the lease is a freshness claim about the hub session, not a credential. The staleness window must not exceed the probe cadence, or a stale declaration can outlive the evidence that justified it. A DIVERGENT probe still auto-forces the next `declare … AVAILABLE` to DEGRADED, whatever TTL is declared.

#### Filing admission vs execution admission

The lifecycle state has two consumers. Filing admission decides whether a spoke's ticket may enter the queue. Execution admission decides whether the hub may take the work and decide on it. They are different questions, and an expired lease answers them differently (ADR-0103 Amendment 1 A1.3).

| Effective value | Meaning | Filing | Execution and approval |
|---|---|---|---|
| `AVAILABLE` | live lease, declared available | allowed | allowed |
| `DEGRADED` | live lease, declared degraded | allowed | declared capabilities only |
| `UNAVAILABLE` | live lease, declared unavailable | refused | refused |
| `NOT-ATTESTED` | no state file, `operational_state: null`, or an expired lease | allowed (queued) | refused |

`NOT-ATTESTED` is not a declaration and not an error. It names a hub no session has attested: spokes may queue work into it, and nothing can be executed or approved until the hub PM declares. `bun scripts/hub-probe.ts` reports it explicitly instead of folding it into UNAVAILABLE, so the weekly report separates "operator idle" from "hub down".

A queued backlog is visible: `bun scripts/ticket.ts doctor` prints, per hub, the count of `waiting` delegation tickets and the age of the oldest (report-only).

#### `declare` provisions an existing checkout; `hub-bootstrap --apply` does not

A checkout that already exists and carries no state file is provisioned by the hub PM's operational declaration, not by bootstrap. `bun scripts/hub-bootstrap.ts <hub> --apply` short-circuits on an existing directory as an idempotent no-op and writes no state file.

```bash
bun scripts/hub-bootstrap.ts declare co-develop AVAILABLE --actor hub-pm --reason "triage capacity confirmed"
```

`bootstrap_state` stays `null` for such a checkout, permanently. That is correct: READY is reachable only through the four-check VALIDATED gate of a bootstrap that creates the clone. The declaration makes the hub operational, not validated. The probe reports `bootstrap_state: null` as an informational note, never a FAIL.

### 5.4 Probe runbook (root-side, read-only)

Run manually on the weekly cadence (no cron is wired):

```bash
bun scripts/hub-probe.ts --all                 # every registry hub
bun scripts/hub-probe.ts co-develop co-design  # specific hubs
```

- Reads each hub's state file plus observable signals (repo present, `variant.json`/`template-version.txt`, hook-dir integrity, ticket-store writability) and writes `docs/reports/YYYY-MM-DD-hub-probe-<hub>.md` with observed vs declared values, `head_hash`, and a MATCH/DIVERGENT verdict (retention: keep-latest-4 per hub).
- The probe NEVER writes hub state and NEVER auto-files tickets. On DIVERGENT it prints the SEV ticket command (SEV2 → P1) — the operator / lifecycle-manager files it. Exit code 2 = at least one divergence.
- A standing DIVERGENT report also **auto-forces the hub's next `declare … AVAILABLE` to DEGRADED** (§5.3, design §3.5) — a hub cannot re-declare full capacity while a divergence stands unresolved.

### 5.5 Change-request approval gate (mid-delegation scope or design change)

The gate applies while a delegation ticket with `hub` set is in `waiting`, `running`, or `review`. Ask one question: would this change alter the hub's original triage decision, estimate, or acceptance criteria?

| Is a change request | Is not a change request |
|---|---|
| Adding or removing a deliverable artifact | Internal refactor that changes no deliverable |
| Changing an agreed acceptance criterion | Defect fix inside the agreed scope |
| Changing an architecture or design decision inside the delegated work | Typo-level documentation edit |
| Expanding the work beyond the filed ticket's envelope | — |

When unsure, file the change request. The gate is cheap relative to an unreviewed scope change.

#### State machine

```
requested ──(hub PM dispatches the co-security review)──▶ security_review
security_review ──(verdict pass | pass_with_conditions)──▶ awaiting_approval
security_review ──(verdict fail + the hub PM's rejection ruling)──▶ rejected
awaiting_approval ──(hub PM approves)──▶ approved
awaiting_approval ──(root PM escalates after 3 days, §"Root-PM escalation")──▶ approved
awaiting_approval ──(hub PM rejects)──▶ rejected
requested | security_review | awaiting_approval | approved | rejected ──(a newer CR is filed)──▶ superseded
```

Terminal per request: `approved`, `rejected`, `superseded`. The approval state rides beside the ticket's status chain, never on it: the work status and the approval status are independent.

#### Who files, who reviews, who approves

| Step | Actor | Command |
|---|---|---|
| File the change request | spoke PM | `bun scripts/delegate.ts change-request file <ticket-id> --scope-summary "<text>" --paths a,b [--touches-auth-surface] [--private-ref PRIV-YYYYMMDD-NN]` |
| Dispatch the security review | hub PM | `bun scripts/ticket.ts change-request review <ticket-id> --actor hub-pm[:<hub>]` |
| Transcribe a passing verdict | hub PM | `bun scripts/ticket.ts change-request review <ticket-id> --actor hub-pm --verdict pass --dec-ref DEC-YYYYMMDD-NN [--reviewed-sha <hex>] [--conditions "<text>"] [--degraded-capabilities a,b]` |
| Transcribe a failing verdict | hub PM | `bun scripts/ticket.ts change-request review <ticket-id> --actor hub-pm --verdict fail --dec-ref DEC-YYYYMMDD-NN --reason "<text>" --dec-id DEC-YYYYMMDD-NN` |
| Approve | hub PM | `bun scripts/ticket.ts change-request approve <ticket-id> --actor hub-pm[:<hub>] --dec-id DEC-YYYYMMDD-NN` |
| Reject | hub PM | `bun scripts/ticket.ts change-request reject <ticket-id> --actor hub-pm[:<hub>] --reason "<text>" --dec-id DEC-YYYYMMDD-NN` |
| Supersede | either party | `bun scripts/ticket.ts change-request supersede <ticket-id> --by CR-<ticket-id>-<nn>` |

The spoke files through its shim; the hub side runs the root CLI directly. The same command works either way — `bun scripts/delegate.ts change-request <sub> …` passes straight through to `bun scripts/ticket.ts change-request <sub> …`.

The spoke never advances its own change request, and the hub PM never approves one it did not review. A `fail` verdict does not reject a request on its own: the hub PM records the rejection with `--reason` and a `--dec-id`, so every rejection carries a named decision.

`--scope-summary`, `--conditions`, and the rejection `--reason` are git-tracked prose. Keep them generic and point at a `PRIV-YYYYMMDD-NN` record for detail (§9.10, ADR-0110, ADR-0112).

#### The co-security review hop

Every change request is reviewed, with no exemption. The hop is Path two of ADR-0103 Amendment 1 and runs only while a Path-one delegation is open:

1. The spoke files the change request (`state: requested`).
2. The hub PM files a review ticket to `co-security` and no other project, and moves the change request to `security_review`.
3. co-security rules and writes a DEC in its own project (`Projects/co-security/docs/decisions/`).
4. The hub PM transcribes the verdict with the hash it reviewed and moves the change request to `awaiting_approval` (pass) or `rejected` (fail).

One writer per ticket: co-security rules, the hub PM transcribes. A verdict is refused while co-security reads DEGRADED and the change request carries `--touches-auth-surface` (`SECURITY_REVIEW_REFUSED`) — the never-in-DEGRADED floor is not negotiable at the review step. A verdict is also refused when `Projects/co-security/docs/decisions/` or the record named in `--dec-ref` is absent (`DEC_MISSING`), so a transcribed review always cites a decision that exists.

The review ticket is an ordinary delegation ticket filed from the hub's checkout, and it must name the delegation it serves:

```bash
bun scripts/delegate.ts create --manual "Security review for <ticket-id> <CR-id>" --hub co-security --parent-ticket <ticket-id>
```

A registry hub filing to `co-security` without `--parent-ticket` is refused with `PARENT_TICKET_REQUIRED`, and nothing is filed. The flag must name an open Path-one delegation — a ticket that resolves, carries a `delegation` block with a hub, and is not itself Path-two. Anything else is refused with `PARENT_TICKET_INVALID`, and nothing is filed. The second hop is not chainable. A spoke filing to `co-security` needs no parent.

#### Root-PM escalation

A hub with no attested session would otherwise block a change indefinitely. The workspace-root PM may decide instead, and only under all four conditions:

1. **Waiting period.** At least 3 × 24 h have elapsed since the change request entered `awaiting_approval`. The clock is the timestamp of the last `change-request-reviewed` history entry; nothing else starts it.
2. **The hub cannot decide.** The target hub's effective state is neither `AVAILABLE` nor `DEGRADED`. An attested hub decides first — the root PM is a deadlock breaker, not a fast path.
3. **The security review still holds.** A passing verdict is present and the reviewed hash equals the current payload hash.
4. **Auth-surface floor.** Refused while the target hub reads `DEGRADED` and the change request carries `--touches-auth-surface`.

```bash
bun scripts/ticket.ts change-request approve <ticket-id> --actor root-pm --dec-id DEC-YYYYMMDD-NN --escalation-reason "<text, 20-500 chars>"
```

The escalation writes a DEC in the workspace-root `docs/decisions/`, marks the ticket (`approval.by: root-pm`, `approval.escalated: true`, `approval.escalation_reason`), and records the distinct history action `change-request-approved-escalated`. It never waives the co-security verdict and never applies to a spoke actor.

#### Refusal codes

Change-request mutations and the Path-two create share one refusal shape: exit 1, one stable code, and no write.

| Code | Condition |
|---|---|
| `PARENT_TICKET_REQUIRED` | a registry hub files a review ticket to `co-security` without `--parent-ticket` |
| `PARENT_TICKET_INVALID` | the named parent does not resolve, carries no delegation block, has no hub, or is itself Path-two |
| `NO_DELEGATION` | the ticket carries no `delegation` block (filed without `--requester`) |
| `NO_CHANGE_REQUEST` | the ticket carries a delegation block but no change request |
| `STATE_REFUSED` | the edge is illegal for the current state (for example approving a `rejected` or `superseded` request) |
| `SELF_APPROVAL_REFUSED` | the actor is a spoke, or is the requesting project |
| `HUB_MISMATCH` | the actor is not the ticket's hub PM, or a spoke/root actor is used on the wrong path |
| `SECURITY_REVIEW_MISSING` | no security review is recorded, or its verdict is `fail` |
| `SECURITY_REVIEW_REFUSED` | co-security is DEGRADED and the change touches an authentication surface |
| `SNAPSHOT_STALE` | the reviewed hash no longer matches the recomputed payload hash — the scope changed after review |
| `HUB_NOT_ATTESTED` | a hub-PM decision while the hub reads `UNAVAILABLE` or `NOT-ATTESTED` |
| `DEC_MISSING` | the approval DEC or the co-security review DEC is absent from its `docs/decisions/` directory — a verdict is refused when `Projects/co-security/docs/decisions/` or the named record is absent |
| `ESCALATION_TOO_EARLY` | `root-pm` before the 3-day window, or no derivable `awaiting_since` |
| `ESCALATION_HUB_ATTESTED` | `root-pm` while the target hub reads `AVAILABLE` or `DEGRADED` |
| `ESCALATION_AUTH_SURFACE_DEGRADED` | `root-pm` on an auth-surface change while the target hub reads `DEGRADED` |
| `SUPERSEDED_REFUSED` | an approval with a different hash against an already-approved request — file a new request |

`ESCALATION_ALLOWED` is the allow code an escalated approval prints, with its DEC id. The hub-PM path prints no code; it is the default.

#### The spoke's proof: `approval-verify`

Before the next work step that touches changed scope, the spoke proves the approval and pastes the exit evidence into its task report:

```bash
bun scripts/delegate.ts approval-verify <ticket-id> [--project co-<spoke>] [--sha <hex>]
```

The shim stamps the requesting project from its own location, so `--project` is optional. A typed `--project` that disagrees with the checkout's project is refused with exit 2. The shim exits 2 only for its own refusals; the root CLI's codes pass through unchanged.

Exit 0 only when every condition holds. Exit 3 otherwise, with one stable code: `NOT_APPROVED`, `SHA_MISMATCH`, `NO_DELEGATION`, `DEC_MISSING`, or `PAYLOAD_EDITED`. An escalated approval verifies identically — the spoke cannot tell from the exit code which path approved it. `PAYLOAD_EDITED` detects an inconsistent edit or a stale review snapshot: if the scope summary or the paths were edited after approval without the stored hashes, verification fails even though an `approval` block is present. It is not tamper-evidence — an actor who rewrites the stored hashes consistently passes, because the store is unauthenticated and one operator holds write access.

`bun scripts/delegate.ts status <ticket-id>` prints the change-request state, the payload hash prefix, and the deciding actor, for a quick read before running the full verification.

---

## §6: Escalation

### 6.1 SEV1 incident path (security)

SEV1 = confirmed secret/credential exposure in a tracked repo → tell the user in chat at once, keep the detail in a private record outside the repository, block pushes, and file no tracked ticket until containment; SEV2 = exploitable shared-infrastructure vulnerability → same-day report to the user and the hub security PM through the private record, no tracked ticket until the fix ships; SEV3 = routine finding → normal tickets in generic wording only (ADR-0110).

A confirmed SEV1 in the delegation queue is also why §3.2 auto-readies SEV1 tickets — the hub must see them without waiting on inbox triage.

### 6.2 Template-defect reports stay on the upstream-request path

The delegation channel does not replace the upstream-request path: problems originating in the template (L1 common or L2 variant) are still reported with `upstream_request_create` per the governance workflow (`docs/governance/agents/workflows.md`). That route is unchanged.

### 6.3 Boundary protocol

The hub-spoke boundary protocol (what may cross the channel, what never does, SEV tiers, final adjudication) is declared in every project's `AGENTS.md` COMMON-AGENTS zone ("Hub-and-Spoke Topology"). Conflicts between a hub PM and a spoke PM are adjudicated by the workspace-root PM.

---

## §7: Related Documentation

- [Hub Consolidation Design](../designs/2026-11-01-hub-consolidation-design.md) — normative design: registry, lifecycle state machine, alias schema, governance
- [Spoke Delegation Improvement Gate Design](../designs/2026-12-06-spoke-delegation-improvement-gate-design.md) — normative design for fleet-wide filing and the change-request approval gate
- [ADR-0103](../adr/0103-hub-delegation-channel-n2-exception.md) — the delegation channel exception, its store topology, and Amendment 1 (two ticket paths, filing vs execution admission)
- [Delegate-to-Hub Skill](../../skills/delegate-to-hub/SKILL.md) — the spoke-side filing procedure this guide condenses
- [Workspace Schema](../workspace-schema.json) — `hub_topology` registry (hubs, domains, canonical paths, consumers)
- [Kanban Alias Table](../templates/hub-kanban-aliases.json) — machine-readable P0–P3 / lane vocabulary mapping
- [Governance Workflows](../governance/agents/workflows.md) — the upstream-request path for template defects
- [Orca Platform Integration Guide](orca-platform-integration.md) — host-side rules for Orca tier-pinned launches: `orca_routes`, route resolution, effort policy, evidence log (ADR-0114)
