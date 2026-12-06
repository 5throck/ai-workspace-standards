# Design: Fleet-wide spoke delegation access and the improvement approval gate

- **Spec ID**: `2026-12-06-spoke-delegation-improvement-gate-design`
- **Date**: 2026-12-06
- **Author**: architect (PM Gateway dispatch, owner directive 2026-12-06)
- **Status**: approved (owner-approved 2026-12-06; the five rulings above are authoritative)
- **Registry status**: `approved` (`docs/specs/registry.json`)
- **Tier**: L0 (schema, store, CLI, helpers, ADR, guide, skill) + L1 (common script and skill delivery) + L2 (variant templates and deployed projects)
- **Governance**: amends ADR-0103 (Amendment 1); opens under ADR-0074 (design doc + registry entry); gate rulings land as ADR-0061 `DEC-` records
- **Evidence baseline**: verified on branch `pr/20261206-183441-docs-governance-extend-sensitive-content` at `5ee73eaf5` on 2026-12-06
- **Owner request (translated)**: (1) every fleet spoke must be able to file a delegation request; (2) while a delegation is in progress, a change to the spoke's own deliverable scope or design requires the hub PM's approval before the next work step, with a co-security review inside that gate
- **Owner decisions locked before design** (not re-litigated here): improvement subject = the spoke's own deliverable scope/design, not hub doctrine; security review performed by co-security; approval flow is asynchronous and ticket-state based; governance is an ADR-0103 amendment, not a new standalone ADR
- **Owner decisions after design review** (2026-12-06, authoritative): see §"Owner decisions (2026-12-06)" — expired-lease reclassification approved; the three declares approved; root-PM escalation approved with N = 3 days; adoption metric unchanged and the 90-day clock not reset; Phase 1 enforcement only

---

## 1. Problem, goal, non-goals

### 1.1 What is broken today (verified)

**P1 — spokes have no command to run.** `scripts/ticket.ts` exists only at the workspace root: it is marked `@l2-propagate: false` and describes itself as "workspace root only" (`scripts/ticket.ts:128-129`). A search of the fleet finds zero copies of `ticket.ts` and zero `tickets/` directories:

```
$ find Projects -maxdepth 3 -name ticket.ts        # no output
$ find Projects -maxdepth 2 -type d -name tickets  # no output
```

The two documents a spoke PM actually reads still instruct the spoke to do the impossible. `skills/delegate-to-hub/SKILL.md:29` says the spoke "files a DELEGATION TICKET in the hub repo's `tickets/` store", and step 4 prints `bun scripts/ticket.ts create …` (`skills/delegate-to-hub/SKILL.md:66`). The operator guide repeats both claims (`docs/guides/hub-operator-guide.md:69`, and the code block comment "From inside the hub repo (Projects/co-<domain>)" at `docs/guides/hub-operator-guide.md:72`). Both contradict ADR-0103, which fixes the workspace-root `tickets/` store as the only delegation substrate and calls a per-hub store a defect (`docs/adr/0103-hub-delegation-channel-n2-exception.md:69-84`).

**P2 — security-domain filing is mechanically refused today.** The single hub state file in the fleet is `Projects/co-security/.pipeline-state/hub-co-security.state.json`. It declares `operational_state: AVAILABLE` (line 4) on a lease that expired at `2026-11-03T00:38:09.349Z` (lines 6-9). `effectiveOperationalState()` maps a live declaration on an expired lease to `UNAVAILABLE` (`scripts/helpers/hub-state.ts:246-253`), and the create path refuses on that value (`scripts/ticket.ts:358-366`). Reproduced on 2026-12-06 against a temp store carrying a copy of the real state file:

```
$ TICKET_WORKSPACE_ROOT=<tmp> bun scripts/ticket.ts create --manual "probe expired lease" --hub co-security
❌ refused: hub 'co-security' is UNAVAILABLE (declared AVAILABLE on an EXPIRED TTL lease until 2026-11-03T00:38:09.349Z)
   — delegated ticket creation is blocked (design §3.4). Next declaration or probe re-opens the channel
# 0 ticket files written
```

`bun scripts/hub-bootstrap.ts status co-security` states the same fact: "TTL lease: EXPIRED … consumers read UNAVAILABLE". So the hub that must perform the owner's new security review is the one hub no spoke can file to.

**P3 — three hubs have no state file at all.** `bun scripts/hub-bootstrap.ts status` reports for `co-develop`, `co-design`, and `co-work`: "State file: absent (never bootstrapped through the Phase 3.5 flow)". Absent state currently means *allowed* (`scripts/helpers/hub-state.ts:140-145`: "the ticket gate allows"; the create path's `if (hubState)` guard at `scripts/ticket.ts:356`), so those hubs accept filings by accident of non-provisioning, not by decision.

**P4 — "hub" in a ticket is not validated against the hub registry.** The `hub` field is documented as the "delegation target hub" (`scripts/helpers/ticket-schema.ts:218-221`) but its only validation is a `co-<slug>` shape check (`scripts/helpers/ticket-schema.ts:443-446`), and the create path checks only the state file (`scripts/ticket.ts:342-372`). Seven live governance tickets carry a `hub:` value and **none** names a hub (`hub_topology.hubs[]` holds co-develop, co-design, co-security, co-work):

```
$ grep -h "^hub:" tickets/governance/*.yaml | sort | uniq -c
   1 hub: co-architect
   3 hub: co-game
   1 hub: co-learning
   2 hub: co-newbiz
```

The `delegate-to-hub` skill's hub-identity check ("`variant.json` exists and parses, `template-version.txt` exists" — `skills/delegate-to-hub/SKILL.md:45`) is prose only. Nothing enforces it.

**P5 — no approval concept exists.** The status enum is `backlog|waiting|running|review|done|failed` (`scripts/helpers/ticket-schema.ts:87`) with `done` terminal (`scripts/helpers/ticket-schema.ts:245-252`). Nothing can express "a change is proposed, security-reviewed, and awaiting the hub PM". A second change after approval could not reuse the status chain even if the enum were stretched, because `done` has no outgoing edge.

**P6 — the improvement approval gate the owner wants does not exist at any tier.** No skill, script, schema field, ADR clause, or guide section covers "a spoke changes its own deliverable scope while a delegation is open".

### 1.2 Goal

1. Every one of the 12 spokes files a delegation ticket through one documented command that works from its own checkout, into the workspace-root store, with the requesting project and target hub recorded as validated data.
2. A spoke that needs to change its own deliverable scope or design during a delegation cannot proceed to the next work step without a hub-PM approval that follows a co-security review.

### 1.3 Non-goals (explicit)

- **Attach-mode and interactive sessions.** Out of scope by owner decision (`docs/adr/0103-hub-delegation-channel-n2-exception.md:58-63`); this design does not reopen ADR-0092 Addendum 17 or `docs/designs/2026-11-01-coworkspace-attach-mode-design.md`.
- **Hub doctrine promotion.** The gate covers the spoke's own deliverable scope. Changes to hub-owned canonical assets stay on the existing promotion path (`docs/designs/2026-11-01-hub-consolidation-design.md:224-244`).
- **Per-hub ticket stores.** The root store stays the only substrate (`docs/adr/0103-hub-delegation-channel-n2-exception.md:69-84`).
- **General cross-project messaging.** The only new edge is the star-shaped hub→co-security review hop in §6. No spoke→spoke, no hub→hub peer messaging.
- **A new MCP server capability.** ADR-0103 characterizes the exception as "not a new service capability" (`docs/adr/0103-hub-delegation-channel-n2-exception.md:64-67`); §2 keeps it that way.
- **Delivering `docs/templates/hub-kanban-aliases.json` to the fleet.** Deliberate — see §8.3.

---

## 2. (A) Spoke delegation access — options and ruling

### 2.1 What the spoke actually needs

The spoke needs to reach **one** thing: the workspace-root `tickets/` store, through the root `scripts/ticket.ts`. Today `ticket.ts` resolves its store from its own location (`resolve(import.meta.dir, "..")`, `scripts/ticket.ts:176-183`), so running the root file *is* the correct behavior — no store configuration is required or wanted. The only open questions are how the spoke names that file and how the requesting project is recorded.

### 2.2 Options

| # | Option | Trust boundary | Delivery cost across 12 spokes | ADR-0103 scope | Failure modes |
|---|---|---|---|---|---|
| **a** | Documented explicit root-path invocation (`bun <root>/scripts/ticket.ts …`) plus a root-resolution helper living at L0 | Spoke executes root-owned code; no spoke-side artifact. Requester is whatever the operator types | Zero after documentation | Unchanged (root store, root CLI) | Absolute path is environment-specific and gets hand-copied wrong; requester is self-declared; a spoke outside `<root>/Projects/` has no discoverable root; ENOENT reads as a broken workspace rather than a refusal |
| **b** | Thin delivered wrapper `scripts/delegate.ts` in every project; it resolves the root, stamps the requester, and execs the root CLI | Same root-owned store code, plus a ~110-line shim that derives the requester from its own filesystem location. Refuses on a failed three-way root check | One small file to L1 + 16 projects, one `SCRIPTS.md` row, one mirror + one parity test | Unchanged — a path resolver, not a capability | A stale delivered copy can lag the root CLI's flags (the L0/L1 drift class); the shim needs its own version header |
| **c** | New MCP tool `delegation_request_create` on `scripts/mcp-upstream-server.ts` | Strongest identity story — the server derives project identity rather than trusting the caller (the `upstream.project` precedent, `scripts/helpers/ticket-schema.ts:179`) | Server delivery to every project + tool registry + install manifest + tests; the server currently exposes exactly three tools (`scripts/mcp-upstream-server.ts:1905`, `:1945`, `:1970`) | **Grows the exception.** ADR-0103 explicitly holds the carve-out to "one ticket file convention on an already-gated store, not a new service capability" (`:64-67`); ADR-0103 F3 also records that no `T-*` read-back surface exists (`:138-142`), so a create tool without read-back would be half a surface | Trust-boundary review cycles for a channel with zero recorded adoption; write path would still need the root store path; largest blast radius of the three |

### 2.3 Ruling: option (b)

Deliver `scripts/delegate.ts` to every fleet member and make it the single documented filing command.

Why (b) over (a): the wrapper is the only option that removes the P1 failure mode instead of documenting around it. A spoke PM that types `bun <absolute-root-path>/scripts/ticket.ts` must already know the root, and every wrong guess becomes an ENOENT that reads like a broken workspace. `delegate.ts` fails with a named refusal. It also removes the self-declared-requester weakness: the requester comes from the wrapper's own location (the script's parent directory under `<root>/Projects/<spoke>/`, `scripts/delegate.ts`), not from an operator-typed flag.

Why (b) over (c): (c) buys an identity guarantee this threat model does not need (one human operator, local filesystem, no network surface) and pays for it with a scope expansion that ADR-0103 was written to prevent. If remote or multi-tenant delegation ever arrives, (c) is the right shape and this section is the place to revisit it.

Why option (a) still ships: an un-upgraded project, a detached worktree, or a broken wrapper must not lose the channel. The guide documents the direct invocation as the fallback, and the wrapper prints that exact fallback on a failed root check.

### 2.4 Normative mechanics of `scripts/delegate.ts`

**Command shape**

```
# filing (new --requester and --private-ref; the rest pass through to ticket.ts create)
bun scripts/delegate.ts create --manual "<title>" --hub <hub> --priority-alias P2 [--private-ref PRIV-YYYYMMDD-NN]

# the approval gate
bun scripts/delegate.ts change-request file|review|approve|reject|supersede <ticket-id> …
bun scripts/delegate.ts status <ticket-id>
```

`sev` is not a create flag today — the upstream intake path writes it (`scripts/ticket.ts:591-612`), and this design does not add one. A delegation ticket's severity stays whatever its title and priority say.

**A delegation block is written only by the wrapper path.** `delegate.ts create` passes `--requester`, and the CLI then writes `delegation.requesting_project` beside `hub`. A direct `ticket.ts create --hub …` (the option-(a) fallback, and every legacy ticket) writes `hub` alone with no `delegation` block; `change-request file` refuses such a ticket with `NO_DELEGATION`. This keeps the seven legacy tickets in P4 exactly as they are and makes "this ticket has an approval gate" an explicit, recorded property rather than an inference from the presence of `hub`.

**Root resolution (three checks, all required, fail closed)**

1. `candidate = resolve(import.meta.dir, "..", "..", "..")` — three levels from `<project>/scripts/` reaches the workspace root (`scripts/delegate.ts`; the earlier `"..", ".."` sketch in this document was off by one).
2. `candidate/scripts/ticket.ts` exists **and** `candidate/docs/workspace-schema.json` exists.
3. `realpath(candidate/Projects/<basename(ownDir)>) === realpath(ownDir)` — the caller's project is physically a child of the candidate root.

All paths are compared after `realpath`, matching the attach-mode constraint precedent (`docs/designs/2026-11-01-coworkspace-attach-mode-design.md:32-33`). Any failed check → exit 2 with `delegate: not inside a workspace root (checked <candidate>); run bun <workspace-root>/scripts/ticket.ts directly`. `--root <path>` is an explicit operator escape; the wrapper never guesses a second candidate.

**Amendment (2026-12-06, Windows CI): check 3 compares canonical paths.** Raw `realpath` strings are not comparable on win32: `realpathSync` can return an 8.3 short name (a mkdtemp/`TemporaryDirectory` fixture spells the root that way) and the drive-letter casing of `import.meta.dir` need not match the operator's `--root`. `delegate.ts` v1.2.0 therefore resolves both sides through `canonicalPath()` — `realpathSync.native` first (the OS resolver expands short names), `realpathSync` as fallback, case-folding on win32 only — the same repair precedent as `retract-delivery-tombstone.ts` (PR #2398). Semantics are unchanged: the resolved paths must be equal, so a parent or a child directory is still refused. Pinned by `tests/unit/delegate-root-resolution.test.ts` (`--root escape`), which is what caught the refusal on the windows-latest leg.

**Never set `TICKET_WORKSPACE_ROOT`.** That variable is documented as a test seam only (`scripts/ticket.ts:178-180`). If the wrapper set it to the spoke directory, `createTicket` would write a spoke-local store — exactly the per-hub-store defect ADR-0103 forbids. The wrapper must also refuse to run when the variable is already set, naming the hazard.

**Requester stamping.** `delegate.ts` computes `requesting_project = basename(ownDir)` and passes `--requester <id>` to the root CLI. The CLI validates the id against `^co-[a-z0-9-]{1,40}$`, requires `Projects/<id>` to exist as a real path inside the root, and refuses when `--requester` names the ticket's own `hub`.

**Hub identity validation (write time, not read time).** On `create --hub` and on every change-request subcommand, the CLI requires all of:

1. `<hub>` ∈ `hub_topology.hubs[]` in `docs/workspace-schema.json` (four rows today, command-verified);
2. `Projects/<hub>/variant.json` parses and carries `hub.role === "hub"` with `hub.domain === <hub>`;
3. `Projects/<hub>/template-version.txt` exists and its `version=` line parses as `MAJOR.MINOR.PATCH`.

This check runs **only in the create/mutation path**, never inside `validateTicket`. `validateTicket` runs on the read paths (`scripts/helpers/ticket-store.ts:834`, `:843`; the raw parse at `:820` is the deliberate repair-path exception), so a read-time rule would brick the seven legacy tickets in P4 whose `hub` names a spoke. Write-time gating preserves them while making every *new* delegation ticket honest.

**Shadow first.** Checks 2 and 3 ship as WARN for one delivery wave, because three of the four hubs carry no `hub` block in their deployed `Projects/*/variant.json` today (§8.1). Check 1 enforces immediately — it is already true for every hub in the registry.

### 2.5 What the ticket records

- `hub` — the existing optional field (`scripts/helpers/ticket-schema.ts:218-221`), unchanged shape, now write-time validated per §2.4. This is the routing key.
- `delegation.requesting_project` — new additive-optional field (§4.1). The root CLI cannot authenticate a local caller; it can only validate shape and existence. Record that limitation here: identity is **attested, not authenticated**. The wrapper derives it from process location; a determined local operator could still lie. The repository has one human operator and no remote write path, so the gate defends against accident and drift, not against a hostile local user. Any future multi-tenant use must move to the MCP-derived identity of option (c).

---

## 3. Hub availability semantics

### 3.1 The defect in the current collapse

`effectiveOperationalState()` returns exactly three outcomes: `null` (never declared), `"UNAVAILABLE"` (declared-unavailable **or** expired lease), or the declared value (`scripts/helpers/hub-state.ts:246-253`). The create path treats `UNAVAILABLE` as one refusal (`scripts/ticket.ts:358-366`). That collapse forces two different situations through one gate:

- a hub that **declared** it is down (an intentional stop), and
- a hub that simply has no live operator session right now.

The owner's requirement ("all spokes can file") cannot hold while the second case refuses.

### 3.2 Ruling: split filing admission from execution admission

Introduce a fourth effective value that `effectiveOperationalState()` does not produce, and gate filing on it:

| Effective value | Meaning | Filing | Work execution | Approval |
|---|---|---|---|---|
| `AVAILABLE` | live lease, declared available | allowed | allowed | allowed |
| `DEGRADED` | live lease, declared degraded | allowed | declared capabilities only | allowed, subject to the §5 floor and §3.4 |
| `UNAVAILABLE` | live lease, declared unavailable | **refused** (unchanged) | refused | refused |
| `NOT-ATTESTED` | state file absent, `operational_state: null`, or expired lease | **allowed** (queued) | refused | refused |

Implementation: a new pure helper `effectiveFilingState(state, nowMs)` in `scripts/helpers/hub-state.ts` returning `"open" | "refused"`; the create path uses it instead of `effectiveOperationalState()`. `effectiveOperationalState()` itself does not change — every other consumer keeps the §3.4 semantics it has today.

### 3.3 Why this does not weaken design §3.4

§3.4's purpose is "do not put work on a hub that cannot take it" (`docs/designs/2026-11-01-hub-consolidation-design.md:102-105`; `docs/designs/2026-11-01-coworkspace-attach-mode-design.md:85-87`). A queued ticket is not work in progress. The design already keeps delegation tickets queued when a hub goes down — attach-mode §3.7 says "In-flight delegation tickets are not auto-cancelled — they queue" (`docs/designs/2026-11-01-coworkspace-attach-mode-design.md:87`). A ticket filed during `NOT-ATTESTED` is indistinguishable, from the hub's side, from one filed an hour before the lease expired. Refusing the second while retaining the first is the anomaly; this ruling removes it and leaves execution admission exactly as §3.4 states.

Two guards keep the queue honest:

- **Queue depth is visible.** `ticket.ts doctor` gains a per-hub count of `waiting` delegation tickets and the age of the oldest (report-only). A dead hub accumulates a visible backlog instead of a silent one.
- **The probe names the state.** `scripts/hub-probe.ts` reports `NOT-ATTESTED` explicitly rather than folding it into "UNAVAILABLE", so the weekly report distinguishes "operator idle" from "hub down".

### 3.4 What an expired lease means for approval

Nothing changes: an expired lease refuses approval. Approval is a decision made *by* the hub, so it requires an attested hub. This is the deliberate asymmetry — the spoke may push work into the queue at any time; the hub may only decide while it is attestably in service. A spoke whose change request waits because the hub PM has no session is seeing the design work as intended (§4.8 records the open escalation question).

### 3.5 What "never declared" means, and the runbook step

Never declared is `NOT-ATTESTED`: filing open, approval closed. A **declare runbook step is required** before any hub can approve anything, and the three hubs in P3 must complete it.

`declare` is the provisioning action for a checkout that already exists. `hub-bootstrap.ts --apply` is a **no-op** on an existing hub directory: `bootstrap()` short-circuits at `scripts/hub-bootstrap.ts:566-584` with "already present … nothing to do (idempotent no-op)" (`:579`) and writes no state file. Bootstrap provisions a *new clone*; it cannot provision a clone that is already there.

`declare` is different in exactly the way that matters. It calls `applyTransition` with `kind: "operational"` (`scripts/hub-bootstrap.ts:923`), which accepts `null → AVAILABLE|DEGRADED|UNAVAILABLE` (`scripts/helpers/hub-state.ts:70-72`) and materializes a fresh state object with `bootstrap_state: null` (`scripts/helpers/hub-state.ts:417-426`). The operator guide's legal-edge table already lists that edge (`docs/guides/hub-operator-guide.md:182`). So:

```
bun scripts/hub-bootstrap.ts declare <hub> AVAILABLE --actor hub-pm --reason "triage capacity confirmed"
```

is what turns each of the three existing checkouts from `NOT-ATTESTED` into `AVAILABLE`, renewed before the 8-hour lease expires (`scripts/helpers/hub-state.ts:44`).

**Consequence: `bootstrap_state` stays `null` for those three hubs permanently.** This is correct, not a gap. The script's own note says READY "is only ever reached via the VALIDATED gate (§4.4) run by the bootstrap that created the clone" (`scripts/hub-bootstrap.ts:571-573`, `:581`), and hub-bootstrap never deletes or overwrites an existing target. So `declare` makes those hubs **operational, not validated** — they never passed the four-check gate (gitleaks, hook-integrity, `bun install`/`audit`, root `audit.ts`) that a fresh bootstrap would have run.

**Probe WARN predicate: "no state file", not "no READY".** A READY-demanding WARN would be permanently unsatisfiable for these three hubs — a standing false positive of the class the audit gates have had to retire before. The probe instead reports `bootstrap_state: null` as an informational note naming that the clone predates the Phase 3.5 flow. WARN, never FAIL: a hard gate here would demand deleting and re-cloning a working hub, which is a user decision no script may take (`scripts/hub-bootstrap.ts:575-576`).

### 3.6 Code, policy, or both

**Both.** Code: `effectiveFilingState()` plus the create-path switch, the `doctor` queue-depth row, the probe WARN. Policy: an addendum clause on `docs/designs/2026-11-01-hub-consolidation-design.md` §3.3 recording that filing admission and execution admission are distinct consumers of the lifecycle state, and an operator-guide clarification in §5.3.

---

## 4. (B) The improvement approval gate

### 4.1 Data model (additive-optional; `CURRENT_SCHEMA_VERSION` stays 1)

The schema has an established additive-optional precedent — `sev`/`blocked_reason` at v1.10, `hub` at v1.11, `description` at v1.13 — each validated when present, absent on every older ticket, no migration (`scripts/helpers/ticket-schema.ts:3-44`, `:85`). This design follows it exactly.

```yaml
delegation:                       # optional; requires `hub`
  requesting_project: string      # ^co-[a-z0-9-]{1,40}$ — required when delegation is present; inside payload_sha256 (§4.4)
  change_request:                 # optional block
    id: string                    # CR-<ticket-id>-<nn>
    state: requested | security_review | awaiting_approval | approved | rejected | superseded
    requested_at: string          # ISO-8601
    requested_by: string          # ^co-[a-z0-9-]{1,40}$ — must equal delegation.requesting_project
    scope_summary: string         # 20-2000 chars, generic wording only (ADR-0110/0112)
    private_ref: string           # optional, ^PRIV-\d{8}-\d{2}$ — outside payload_sha256 (§4.4)
    affected_paths: string[]      # 1-10 entries, same regex as upstream.affected_paths
    touches_auth_surface: boolean
    payload_sha256: string        # 64 hex — see §4.4
    security_review:              # present once co-security has ruled
      verdict: pass | pass_with_conditions | fail
      reviewer: "co-security"
      ref: string                 # DEC-YYYYMMDD-NN in Projects/co-security/docs/decisions/
      at: string
      reviewed_sha256: string     # must equal payload_sha256 at approval time
      conditions: string          # optional, <=500 chars
      degraded_capabilities: string[]   # optional; the reviewer's degradation record (§5.4)
    approval:                     # present on approved
      by: "hub-pm" | "root-pm"    # root-pm only through the §4.9 escalation
      at: string
      approved_sha256: string     # must equal payload_sha256 at verify time
      dec_id: string              # DEC-YYYYMMDD-NN — Projects/<hub>/docs/decisions/ for hub-pm, docs/decisions/ for a root-pm escalation
      escalated: boolean          # optional; true only on a root-pm escalation
      escalation_reason: string   # required when escalated is true, 20-500 chars, generic wording only
    rejection:                    # present on rejected
      by: "hub-pm"
      at: string
      reason: string              # 20-500 chars, generic wording only
      dec_id: string
    superseded_by: string         # CR id of the replacement, on superseded
```

Validation rules (in `validateTicket`, which is safe here because the block is new — no existing ticket carries it):

- `delegation` present ⇒ `hub` present.
- `delegation.change_request` present ⇒ `delegation.requesting_project` present.
- `state: approved` ⇒ `approval` present **and** `security_review.verdict ∈ {pass, pass_with_conditions}`.
- `state: awaiting_approval` ⇒ `security_review` present with `verdict ∈ {pass, pass_with_conditions}`.
- `state ∈ {requested, security_review}` ⇒ `security_review` absent (no verdict has landed yet).
- `state: rejected` ⇒ `rejection` present (a review `fail` verdict alone is not a rejection — the hub PM records the ruling).
- `state: superseded` ⇒ `superseded_by` present.
- `approval.approved_sha256 === reviewed_sha256 === payload_sha256` (a stored block that disagrees with itself is corruption, not a decision).
- `approval.by: "root-pm"` ⇒ `approval.escalated === true` **and** `approval.escalation_reason` present. `approval.by: "hub-pm"` ⇒ `escalated` absent or `false`.
- The 3-day waiting period is **derived**, never stored: `awaiting_since` is the `at` of the last `change-request-reviewed` action entry in `history[]`. A stored copy would be a second source of truth for the clock.

### 4.2 State machine (independent of ticket `status`)

```
requested ──(hub PM files the co-security review)──▶ security_review
security_review ──(verdict pass | pass_with_conditions)──▶ awaiting_approval
security_review ──(verdict fail)──▶ rejected
awaiting_approval ──(hub PM approves)──▶ approved
awaiting_approval ──(root PM escalates, after 3 days of no attested hub)──▶ approved   [§4.9]
awaiting_approval ──(hub PM rejects)──▶ rejected
requested | security_review | awaiting_approval | approved | rejected ──(a newer CR is filed)──▶ superseded
```

Terminal per request: `approved`, `rejected`, `superseded`.

Every edge is executed by the hub PM — a `fail` verdict does not reject a request on its own. The hub PM records `rejection` and cites the verdict in the ruling, so every rejection carries a named decision and a DEC (§4.7). The single exception is the escalation edge in §4.9, executed by the workspace-root PM under the conditions recorded there.

Why not reuse the ticket status chain: `done` has no outgoing edge (`scripts/helpers/ticket-schema.ts:245-252`), so "approved, then the scope changes again" has no legal status path; and the delegation ticket's own work lifecycle would collide with the approval lifecycle. The approval state therefore rides *beside* the status chain exactly as reprioritize does — `ActionHistoryEntry` already models "a non-transition audit entry appended BESIDE the status chain" and is transparent to the chain invariants (`scripts/helpers/ticket-schema.ts:152-172`).

Reuse `blocked_reason` (`scripts/helpers/ticket-schema.ts:216`) when the hub is waiting on co-security. No new field.

### 4.3 Who may approve, and what the CLI checks

**The hub PM decides. The workspace-root PM may decide only through the §4.9 escalation. Never the spoke.** The approval actor vocabulary is `hub-pm | root-pm` — a new `--actor` vocabulary for this subcommand, deliberately separate from `reprioritize.ts`'s grammar (`scripts/helpers/reprioritize.ts:30-51`), which stays untouched.

Approval refusals, all typed, all with no write:

| Code | Condition |
|---|---|
| `SELF_APPROVAL_REFUSED` | actor is `spoke-pm:*` or `spoke-tenant:*`, or the actor's project equals `delegation.requesting_project` |
| `HUB_MISMATCH` | a `hub-pm` actor whose project name ≠ the ticket's `hub` |
| `SECURITY_REVIEW_MISSING` | `security_review` absent, or verdict is `fail` |
| `SNAPSHOT_STALE` | `reviewed_sha256` ≠ recomputed `payload_sha256` — the scope changed after review |
| `STATE_REFUSED` | `change_request.state` is not `awaiting_approval` |
| `HUB_NOT_ATTESTED` | the hub's `effectiveOperationalState()` is `UNAVAILABLE` or `NOT-ATTESTED` (§3.2) — for a `hub-pm` actor |
| `DEC_MISSING` | the named `dec_id` has no file in `Projects/<hub>/docs/decisions/` (`hub-pm`) or `docs/decisions/` (`root-pm`); it also covers the co-security review DEC (`security_review.ref`), whose absence from `Projects/co-security/docs/decisions/` refuses the verdict itself |
| `ESCALATION_TOO_EARLY` | actor `root-pm`, and the derived `awaiting_since` is less than 3 × 24 h before `now` |
| `ESCALATION_HUB_ATTESTED` | actor `root-pm` while the target hub reads `AVAILABLE` or `DEGRADED` — the hub PM must decide first |
| `ESCALATION_AUTH_SURFACE_DEGRADED` | actor `root-pm` with `touches_auth_surface: true` while the target hub reads `DEGRADED` |

Allow code: an escalated approval prints `ESCALATION_ALLOWED` with the DEC id. The hub-PM path prints no code; it is the default.

`DEC_MISSING` covers both decision records this gate stores: the hub's approval DEC and the co-security review DEC in `security_review.ref`. A verdict is refused when `Projects/co-security/docs/decisions/` or the named record is absent, so no reviewed scope ever carries an unverified review citation.

`SECURITY_REVIEW_MISSING` and `SNAPSHOT_STALE` are the fail-closed core: no approval ever lands on an unreviewed or post-review-mutated scope, on either path. This is the propose-then-confirm snapshot discipline the `decision-write-integrity` skill defines — a server-recomputed snapshot hash and a stale refusal (`skills/decision-write-integrity/SKILL.md:106-135`) — applied to a ticket instead of an HTTP endpoint. Here "server" means "the store, at write time".

### 4.4 The payload hash

`payload_sha256 = sha256(canonicalJson({ id, requesting_project, scope_summary, affected_paths_sorted, touches_auth_surface }))`, using the same recursive key-sort canonicalization as the hub state journal (`scripts/helpers/hub-state.ts:174-181`). The hash binds the approved words, the requesting project and the paths, not the timestamps, so a re-stamp of `requested_at` cannot launder a changed scope — changing scope changes the hash and forces a new review. `private_ref` stays outside the hash by design: it is an opaque pointer to an off-repo record, and the hash binds the words and paths the reviewer rules on.

The hash is a consistency and accident guard, not a signature. It detects an **inconsistent** edit (scope changed without the stored hashes) and a stale review snapshot. It is **not** tamper-evidence against an actor who rewrites the stored hashes consistently, because the store is unauthenticated and one operator holds write access.

### 4.5 Idempotency and concurrency

Every change-request mutation is an existing-ticket mutation, so it runs under the shared per-store lock every other mutation uses (`scripts/helpers/ticket-store.ts:307-330`); creates additionally run under the pair lock because id allocation scans both stores (`scripts/helpers/ticket-store.ts:106-128`).

- Re-submitting an approval with the same `approved_sha256` while state is already `approved` is a **no-op success** (exit 0, no second history entry).
- Submitting a *different* sha against an `approved` CR refuses with `SUPERSEDED_REFUSED`; the spoke must file a new CR.
- Two concurrent approvals: the second sees `state: approved` inside the lock and takes the no-op path.

### 4.6 Audit trail

Every transition appends one `ActionHistoryEntry` (`scripts/helpers/ticket-schema.ts:158-172`), with `action` ∈ `change-request-filed | change-request-reviewed | change-request-approved | change-request-approved-escalated | change-request-rejected | change-request-superseded`, `actor` = `spoke-pm:<project>` / `hub-pm` / `root-pm`, `from`/`to` = the CR state pair, `field: "change_request"`, and `decision` = the DEC id where one applies. No schema change: action entries already tolerate these fields and are transparent to the status chain. The escalated action is distinct on purpose — a reader scanning `history[]` sees that a root PM overrode an absent hub session without opening the `approval` block.

### 4.7 Decision-record linkage (ADR-0061)

`security_review.ref` and `approval.dec_id` / `rejection.dec_id` are the file stem of a `docs/decisions/DEC-YYYYMMDD-NN.md` record in the deciding project (`docs/adr/0061-decision-record-standard.md:26`). ADR-0061 §4 makes a record mandatory at every gate moment (`docs/adr/0061-decision-record-standard.md:54-58`); this gate is such a moment, and the CLI enforces the linkage by refusing an approval whose DEC file is absent. The DEC is the human-readable ruling; the ticket is the machine-readable state. Neither is optional. The deciding project follows the actor: `Projects/<hub>/docs/decisions/` for a `hub-pm` approval or rejection, and the workspace-root `docs/decisions/` for a `root-pm` escalation (§4.9).

### 4.8 How the spoke proves approval before the next work step

New read-only subcommand, run by the spoke from its own checkout:

```
bun scripts/delegate.ts approval-verify <ticket-id> [--project <co-spoke>] [--sha <hex>]
```

The shim stamps the requester from its own location, refuses with exit 2 when a typed `--project` disagrees with that value, and delegates to the root CLI; the root-CLI form (`bun scripts/ticket.ts approval-verify …`) stays available as the documented fallback.

Exit 0 only when **all** hold: the ticket carries `delegation`; `requesting_project == --project`; `state == approved`; recomputed `payload_sha256 == approved_sha256`; `--sha` (when given) equals that value; the `dec_id` file exists in the location its `approval.by` names (`Projects/<hub>/docs/decisions/` for `hub-pm`, root `docs/decisions/` for `root-pm`); the ticket's `hub` is inside `hub_topology.hubs[]`. Otherwise exit 3 with one stable code on stderr (`NOT_APPROVED`, `SHA_MISMATCH`, `NO_DELEGATION`, `DEC_MISSING`, `PAYLOAD_EDITED`). An escalated approval verifies identically — the spoke does not need to know which path approved it, and must not be able to tell from the exit code.

The gate is procedural at the harness layer and mechanical at the CLI layer:

- `skills/delegate-to-hub/SKILL.md` gains a step 6: before implementing any scope or design change to the delegated deliverable, run `approval-verify` and paste its exit evidence into the task report.
- The spoke PM's execution plan carries the verification line for any work step that touches changed scope.
- `PAYLOAD_EDITED` detects an *inconsistent* edit and a stale review snapshot — if the scope summary or paths were edited after approval without the stored hashes, verification fails even though the `approval` block is present. It is not tamper-evidence: an actor who rewrites the stored hashes consistently passes, because the store is unauthenticated and one operator holds write access.

Enforcement is **Phase 1 only**: procedural at the harness layer plus the mechanical `approval-verify` command. Pre-commit and hook-level enforcement are **explicitly out of scope** for this design and deferred until kill criterion K2 fires (§10.3) — the owner's ruling, recorded in §"Owner decisions (2026-12-06)" item 5.

### 4.9 Root-PM escalation (owner-approved 2026-12-06, N = 3 days)

A hub with no attested session blocks every change indefinitely, and that deadlock is not acceptable when the hub itself is the bottleneck. The workspace-root PM may therefore approve a CR that no hub PM has decided — under the following conditions, all enforced by the CLI:

1. **Waiting period.** At least **3 × 24 h** must have elapsed since the CR entered `awaiting_approval`. The clock is the `at` of the last `change-request-reviewed` history entry; nothing else can start it. `ESCALATION_TOO_EARLY` otherwise.
2. **The hub must be unable to decide.** The target hub's `effectiveOperationalState()` must not be `AVAILABLE` or `DEGRADED`. An attested hub decides first — the root PM is a deadlock breaker, not a fast path. `ESCALATION_HUB_ATTESTED` otherwise.
3. **Security review still holds.** A passing `security_review` verdict and `reviewed_sha256 === payload_sha256` are required exactly as on the hub path. `SECURITY_REVIEW_MISSING` / `SNAPSHOT_STALE` refuse.
4. **Auth-surface floor.** When the target hub reads `DEGRADED` and `touches_auth_surface` is `true`, the escalation is refused (`ESCALATION_AUTH_SURFACE_DEGRADED`) — the never-in-DEGRADED floor (`docs/designs/2026-11-01-coworkspace-attach-mode-design.md:89-98`) is not bypassed by moving the decider one level up.
5. **Root DEC.** The escalation records a `DEC-YYYYMMDD-NN` in the workspace-root `docs/decisions/`, named in `approval.dec_id`. `DEC_MISSING` otherwise.
6. **Visible in the ticket.** `approval.by: "root-pm"`, `approval.escalated: true`, and `approval.escalation_reason` (20-500 chars, generic wording only) are written together. A reader never has to infer the override from the actor alone.
7. **Distinct audit action.** The history entry uses `change-request-approved-escalated` (§4.6), not `change-request-approved`.

The escalation never applies to a spoke actor, never waives the co-security verdict, and never bypasses the auth-surface floor. It moves exactly one decision one level up, and it leaves a root DEC behind.

### 4.10 Rejection path

`rejected` stores `rejection.{by, at, reason, dec_id}`. The spoke may file a revised CR; the old one becomes `superseded` with `superseded_by`. A rejected CR is never reopened — `awaiting_approval` is unreachable from `rejected` by the state machine, and the CLI enforces it (`STATE_REFUSED`).

### 4.11 The "changed again after approval" path

An approved CR is immutable. A new change request sets the old one to `superseded` (`superseded_by: <new id>`) and starts at `requested`. The new request goes through co-security review again, even when the paths are identical, because `payload_sha256` differs and the reviewer must see the new words. Re-review on every change is the deliberate cost of a fail-closed gate; the alternative (carry the old verdict forward) lets a spoke mutate scope under a stale blessing.

### 4.12 What counts as a change (the boundary test)

The gate applies while a delegation ticket with `hub` set is in `waiting | running | review`. The spoke PM asks one question: **would this change the hub's original triage decision, estimate, or acceptance criteria?** If yes, file a CR. Concretely: adding or removing a deliverable artifact; changing an agreed acceptance criterion; changing an architecture or design decision inside the delegated work; expanding the work beyond the filed ticket's envelope. Not a CR: internal refactors that change no deliverable, defect fixes inside the agreed scope, typo-level documentation edits. When the spoke PM is unsure, file the CR — the gate is cheap relative to an unreviewed scope change.

---

## 5. (C) The co-security review

### 5.1 When the review is mandatory

**Every change request, without exemption.** The owner's stated reason is that scope changes can create security problems; a path- or category-based exemption list is a thing a spoke can argue itself into. Mandatory-always is also the only rule that cannot be gamed by a spoke that does not realise its change is security-relevant. The cost is review latency on benign changes; §10 accepts it explicitly.

### 5.2 Who triggers it

The **hub PM**, never the spoke. The sequence:

1. The spoke files the CR (`state: requested`).
2. The hub PM files a co-security review ticket through the §6 hop and sets the CR to `security_review`.
3. co-security rules and writes a DEC in its own project.
4. The hub PM transcribes the verdict into `security_review` (with `reviewed_sha256`) and moves the CR to `awaiting_approval` or `rejected`.

The spoke cannot skip the review because it cannot advance its own CR state. The hub PM transcribes rather than co-security writing the spoke's ticket: one writer per ticket preserves the write discipline the hub design already states (`docs/designs/2026-11-01-hub-consolidation-design.md:240-244`), and it keeps co-security out of other projects' stores.

### 5.3 Verdict artifact: reuse the co-security decision-gate mechanism

**Ruling: reuse `Projects/co-security/decisions/gates.yaml` plus a `DEC-` record. Do not invent a second artifact.**

The existing gate row shape already carries everything a review verdict needs — `id`, `title`, `stage`, `decider_agent`, `inputs`, `criteria`, `outcomes`, `record_kind: DEC` (`Projects/co-security/decisions/gates.yaml:4-15`, and `:30-45` for a gate whose inputs include the authorization registry). A new row:

```yaml
- id: DG-DELEGATION-CHANGE-01
  title: "A delegated change request receives a security verdict before the hub PM approves it."
  stage: S1
  decider_agent: pm
  inputs:
    - change_request_payload
  criteria:
    - "The payload hash the reviewer saw equals the payload hash the hub will approve."
    - "The verdict names pass, pass_with_conditions, or fail, and cites a DEC record."
    - "A fail verdict, or a missing record, blocks approval."
  outcomes:
    - proceed
    - rework
  record_kind: DEC
```

Justification: a separate artifact would create a second decision vocabulary inside one hub — the vocabulary-collision class the hub design itself invoked when it checked its new state names (ADR-0083 procedure, `docs/designs/2026-11-01-hub-consolidation-design.md:117-121`). The DG row is also a shape the skill-graph generator already reads as a decision gate (`deriveDecisionGatesFromYaml`, `scripts/generate-skill-graph.ts:1366`, `:2381`). One vocabulary, one reader, one graph edge.

⚠️ Unverified: `S1`'s `owner_agent` in `Projects/co-security/process/stages.yaml` — this design does not read that file, so it asserts no value. The graph generator requires a gate's `decider_agent` to equal its stage's `owner_agent`, a defect class already recorded once (`CHANGELOG.md:659`, DEG-D-04). The implementing wave must confirm `S1`'s `owner_agent` before this row lands and set `decider_agent` to match.

### 5.4 Fail-closed when co-security is DEGRADED or UNAVAILABLE

- **UNAVAILABLE** — the hub cannot file the review ticket (§3.2 refuses filing only in this declared case). The CR sits in `requested`; the gate blocks.
- **`NOT-ATTESTED`** — filing is open, so the review ticket queues. The CR sits in `security_review`; the gate blocks.
- **DEGRADED with `touches_auth_surface: true`** — refused. Reviewing an authentication-surface change is threat modeling on an authentication surface, which the never-in-DEGRADED floor names (`docs/designs/2026-11-01-coworkspace-attach-mode-design.md:89-98`, item 3). The floor is defined once there and is cited here, not restated.
- **DEGRADED with `touches_auth_surface: false`** — permitted, and the verdict records `degraded_capabilities` so a reader can see the reduced surface the verdict was issued from.

`touches_auth_surface` is set by the spoke and **verified by the reviewer**, who may flip it. A false `false` is a review failure, and the DEC records the reviewer's determination — that is what an audited review is for.

The §4.9 escalation does not relax any of this. A root-PM approval is refused when the target hub is `DEGRADED` and the CR touches an authentication surface (`ESCALATION_AUTH_SURFACE_DEGRADED`), for the same floor reason.

### 5.5 Keeping vulnerability data out of tracked tickets

Every artifact in §4 and §5 is git-tracked. The rules are absolute and already in force:

- Tracked governance tickets carry generic wording plus an opaque `PRIV-YYYYMMDD-NN` pointer; they never carry vulnerability detail (`docs/adr/0110-no-security-sensitive-tickets.md:24-29`; `docs/constitution/09-operations-workflow.md:251-259`).
- The rule extends to every tracked artifact — ADRs, designs, memory logs, PR text, reports, code comments — and the private record lives outside every repository (`docs/adr/0112-security-sensitive-work-off-repository.md:43-61`).
- Gitleaks does not cover this surface: `.gitleaks.toml` exempts `tickets/governance/*.yaml` (`docs/adr/0110-no-security-sensitive-tickets.md:35-40`). So the enforcement is the content guard, not the secret scanner.

The content guard evaluates the whole ticket object and reports a `fieldPath` per finding (`scripts/lib/ticket-content-runtime.ts:12-38`), and every atomic store write already routes through `guardTicketWrite` (`scripts/helpers/ticket-store.ts:298-299`). The new fields therefore inherit the guard, provided the evaluator walks string leaves — a property this design pins with an explicit test (§9.2) rather than assumes. `scope_summary`, `conditions`, and `rejection.reason` are the three new prose surfaces, and all three carry a `PRIV-` escape hatch instead of detail.

---

## 6. Hub→hub routing (the second hop)

ADR-0103 authorizes exactly one path: a spoke PM files, a hub PM triages (`docs/adr/0103-hub-delegation-channel-n2-exception.md:53-57`). The co-security review is `hub → co-security`, which is not that path.

### 6.1 The defined second hop

- **Shape**: a *star into co-security*, not a mesh. A hub may file a review ticket to `co-security` and to no other project. co-security files none — it is the terminus.
- **Ticket form**: a normal delegation ticket in the root store with `hub: co-security`, `delegation.requesting_project: <target hub>`, and a `delegation.parent_ticket: <spoke ticket id>` link. No new ticket kind, no new store.
- **Why it stays narrow**: the hop carries a review request, not work. co-security executes the review itself; the target hub never delegates its deliverable to co-security. The exception therefore covers "a hub asks the security hub to rule", which is the minimum edge that makes the owner's gate possible.

### 6.2 Exact ADR-0103 amendment wording that authorizes it

> **Scope clause (replacing the single-path reading of Decision 1).** The exception covers two ticket paths and no others. Path one: a spoke PM files a delegation ticket and a hub PM triages and executes it. Path two: a hub PM files a *change-review request* to `co-security`, and the co-security PM rules on it. Path two exists only while a Path-one delegation is open, carries a `delegation.parent_ticket` reference to that delegation, and targets `co-security` only. No hub files a Path-two request to any other project. No spoke files a Path-two request. co-security files no Path-two request.

---

## 7. ADR-0103 amendment (concrete text)

### 7.1 Shape

**A new `## Amendment 1 (2026-12-06) — …` block appended at the end of the file**, matching the ADR's own house style: amendments are appended after the body (ADR-0021 Amendment 1-3, ADR-0032 Amendment 1-2, ADR-0044 Amendment 1 all follow this). ADR-0103 has no amendment or addendum block today, so `Amendment 1` is the correct next label. The body stays untouched except for one pointer line in `## Decision` item 1: "amended 2026-12-06, see Amendment 1".

### 7.2 Amendment text (for `docs/adr/0103-hub-delegation-channel-n2-exception.md`)

```markdown
## Amendment 1 (2026-12-06) — Fleet-wide filing, the improvement approval gate, and the co-security review hop

### A1.1 Why this amendment exists

The original exception assumed that a spoke could file. It cannot. The fleet ships no
`scripts/ticket.ts` and no `tickets/` store (F1 resolution, Store topology above), the two
operator documents still instruct a spoke to file "in the hub repo's ticket store"
(`skills/delegate-to-hub/SKILL.md:29`, `docs/guides/hub-operator-guide.md:69`), and the one
securitised hub refuses filings because its TTL lease expired on 2026-11-03
(`Projects/co-security/.pipeline-state/hub-co-security.state.json:6-9`;
`scripts/helpers/hub-state.ts:246-253`). A channel the fleet cannot enter is not a channel.

### A1.2 Scope: two ticket paths

The exception covers exactly two ticket paths. Path one (unchanged): a spoke PM files a
delegation ticket and a hub PM triages and executes it. Path two (new): a hub PM files a
change-review request to `co-security`, and the co-security PM rules on it. Path two runs
only while a Path-one delegation is open, carries `delegation.parent_ticket`, and targets
`co-security` only. No spoke files a Path-two request. No hub files a Path-two request to
any other project. co-security files no Path-two request. Nothing else in N2 moves.

### A1.3 Filing admission is not execution admission

An expired lease or an absent state file reads as NOT-ATTESTED, not as UNAVAILABLE, for
the purpose of admitting a ticket into the queue. Execution and approval stay gated on an
attested hub. Design §3.4's rule stands unchanged for the consumers that hold compute;
attach-mode §3.7 already keeps in-flight tickets queued when a hub goes down, so queue
admission was never the gate §3.4 describes.

### A1.4 Store topology is unchanged

The workspace-root `tickets/` store remains the only substrate. No per-hub store is
created. The kanban alias layer remains a store-internal feature and is not delivered to
the fleet. `docs/templates/hub-kanban-aliases.json` stays root-only.

### A1.5 Success metric and expiry (unchanged by this amendment)

This amendment does not alter the success metric and does not reset the expiry clock. The
metric remains "at least 3 delegation tickets per month, averaged over the first 90 days
after this ADR lands on `main`", exactly as the body fixes it. The 90-day clock is not
restarted by this amendment: it runs from the merge of the PR that carried the original ADR,
and the body's expiry date of 2027-01-31 stands unchanged. On 2027-01-31 the amended
channel expires — both paths together — unless (a) the metric is met, or (b) the user
explicitly renews. On expiry without renewal, delegation tickets route back through the
standard upstream-request path, and queued tickets are not migrated. The counting
convention, the counter-example list, and the review ownership are unchanged from the body.

### A1.6 What this amendment does not do

It does not authorize attach-mode, interactive sessions, per-hub stores, general
cross-project messaging, or any new service capability. It does not change the priority
caps, the strike counter, the SEV tiers, or the authorization-registry rules. It does not
change the success metric and does not reset the expiry clock (A1.5).

### A1.7 Root-PM escalation (new decision authority, bounded)

The workspace-root PM may approve a change request when the target hub PM cannot decide
because no attested hub session exists. The escalation is available only after 3 x 24 hours
from the request entering `awaiting_approval`; only while the target hub is NOT-ATTESTED or
UNAVAILABLE; only with a passing co-security verdict and a matching payload hash; and never
for a change that touches an authentication surface while the target hub is DEGRADED. It is
recorded as a workspace-root DEC, marked in the ticket (`approval.by = root-pm`,
`approval.escalated = true`, `approval.escalation_reason`), and audited with the distinct
history action `change-request-approved-escalated`.

This is the only decision authority this exception adds to the root PM, it is bounded to one
change request at a time, and it is a deadlock breaker rather than a fast path: an attested
hub decides first. It does not authorize the root PM to file, triage, or execute delegation
work, and it does not relax the priority caps, the strike counter, or the
authorization-registry rules.
```

### 7.3 Expiry disposition, stated plainly

**Ruling (owner, 2026-12-06): the metric and the clock are unchanged.** The counting unit stays "≥3 delegation tickets per month"; the 90-day clock is **not** reset; the amended channel **expires on 2027-01-31** (`docs/adr/0103-hub-delegation-channel-n2-exception.md:123`) unless the metric is met or the owner renews. Consequence stated plainly: this design's gate has only the remainder of that original window — roughly eight weeks from approval — to demonstrate adoption, and it lapses with the rest of the channel if the metric misses. A reset of the clock and a change of counting unit were both considered and rejected by the owner (§"Owner decisions (2026-12-06)" item 4); re-proposing either needs a new amendment with fresh evidence.

### 7.4 What remains untouched

Attach-mode exclusion (`:58-63`); "not a new service capability" (`:64-67`); root-store topology (`:69-84`); the F2 authorization-registry delivery gap and F3 read-back gap (`:129-142`); the gates and anti-abuse rules (`:144-152`); the errata about the operator guide's store wording (`:86-93`).

---

## 8. Fleet rollout

### 8.1 `hub` block placement — template vs project-local

The two copies are different artifacts with different readers, and this design keeps both:

| Copy | Reader | Current state |
|---|---|---|
| `templates/<variant>/variant.json` | `loadConsumingVariants()` — the audit leg reads `templates/` only (`scripts/helpers/hub-topology.ts:543-570`); `audit.ts` hub-resolve (`scripts/audit.ts:2934-2962`) and `validate-templates.ts` hub legs (`scripts/validate-templates.ts:5123-5178`) both consume it | 4 hub templates carry `hub.role: hub` with `domain` and `hub_remote`; `templates/co-architect` carries `role: consumer` (command-verified) |
| `Projects/<variant>/variant.json` | the runtime §2.4 identity check | only `Projects/co-develop` carries a `hub` block; `co-design`, `co-security`, `co-work` do not |

Ruling: the template copy is the audit SSOT; the project copy is the runtime SSOT; the `hub` object must be **equal** in both, pinned by a parity test. Delivery is add-if-missing for the project copy — never a wholesale overwrite, because the deployed `variant.json` is project-owned and diverges by design (compare `Projects/co-develop/variant.json` with `templates/co-develop/variant.json`: the project copy is a thinned subset with different description, version, and manifests).

One spoke has no template: `Projects/co-newbiz/variant.json` exists and `templates/co-newbiz/` does not. co-newbiz is excluded from the hub program (`docs/designs/2026-11-01-hub-consolidation-design.md:26-30`), so its `hub` block is project-local only and the audit leg — which reads `templates/` (`scripts/helpers/hub-topology.ts:543-570`) — cannot see it. The runtime check still applies to it. The rollout must therefore treat co-newbiz as a project-local-only target and must not assume the 12 spokes and the 11 spoke templates are the same set.

### 8.2 `hub.consumes` — an explicit no-change

**Do not add `hub.consumes` to the 12 spokes.** `consumes` declares *asset consumption*, and the hub design already rejected using it as a general dependency declaration, with a recorded rationale: adding a domain a project does not read "(a) misstates the dependency graph the audit checker polices, (b) creates a `minimum_version` maintenance obligation against content it never consumes, and (c) licenses a future promotion wave to treat the local file as a stale-read consumer copy" (`docs/designs/2026-11-01-hub-consolidation-design.md:430`, reinforced by the explicit no-change row at `:481`).

Delegation routing is not asset consumption. A spoke may need to escalate to a hub in a domain it consumes nothing from. The routing allowlist for this design is therefore `hub_topology.hubs[]` membership plus the observed hub identity (§2.4) — a registry fact, not a per-spoke declaration. G4's "no spoke declares `hub.consumes`" is reclassified: correct-by-design for spokes with no hub asset dependency, and a per-spoke measurement task for the rest, not a blocker for this design.

### 8.3 `hub-kanban-aliases.json` — do not deliver

The file is root-only today (no copy exists under `templates/`) and the loader falls back to a schema-validated built-in when the file is absent (`scripts/helpers/ticket-store.ts:1382-1388`; `scripts/helpers/ticket-schema.ts:342-348`). Delivering it would create 16 copies of a file whose only reader is the root store. ADR-0103 already classifies the alias layer as a store-internal feature that survives the channel's expiry (`:116-121`). No change.

### 8.4 `delegate.ts` delivery

`scripts/delegate.ts` is a common script with Layer `L0+L1+L2`: it must exist in a deployed project, so `L0+L1` would stop one layer short. Registration is one row in `scripts/SCRIPTS.md` — the contract names that file as the script SSOT via its Layer column (`docs/templates/common-contract.json:577-586`), so no separate contract entry is needed. L0→L1 propagation is pattern-driven (`include_pattern: "*.ts"` in `scripts/propagation-map.json`), and L2 delivery rides the normal `upgrade-project` wave. The common contract's `anti_swelling_threshold` governance (`docs/templates/common-contract.json:5-12`) is not at risk: this is one script, not an agent or skill override.

### 8.5 Per-project sequencing

| Step | Scope | Command / artifact | Gate |
|---|---|---|---|
| 1 | L0 | Schema, store, CLI, helpers, `delegate.ts`, probe legs, ADR amendment, guide, skill | `bun scripts/audit.ts`, unit tests, spec-check |
| 2 | L0→L1 | `propagate:apply`; common-contract entry; SCRIPTS.md rows | `validate-templates.ts`, mirror-parity |
| 3 | L2 templates | `hub` blocks already present in 4 hub templates; `delegate.ts` in `templates/common/scripts/` | hub-consumer-min-version leg |
| 4 | L2 deployed hubs | `declare AVAILABLE` on `co-develop`, `co-design`, `co-work` — a hub-PM-attributed operational declaration, which is the only action that provisions an existing checkout (`hub-bootstrap --apply` is a no-op here) | `hub-bootstrap.ts status` reports a state file with an operational declaration |
| 5 | L2 deployed projects | one `upgrade-project` wave across the 16 fleet members; add-if-missing `hub` block in project `variant.json` | `upgrade-project` hub-consumption preflight (`scripts/upgrade-project.ts:2816-2870`) |
| 6 | Cutover | flip the §2.4 identity checks 2-3 from WARN to enforce | one clean wave with zero WARNs |

Step 4 is the only step that needs an owner decision, and it is the step that unblocks the owner's actual complaint. The owner approved it on 2026-12-06 (§"Owner decisions (2026-12-06)" item 2), so the rollout runs the three declarations. It should not wait for steps 1-3 in principle — `bun scripts/hub-bootstrap.ts declare co-security AVAILABLE --actor hub-pm --reason "…"` works with today's code on every one of the four hubs. It is sequenced after step 1 only because the operator guide is being edited in the same PR. **Recommended immediate unblock: run the declares today.**

### 8.6 The three hubs with no state file

`co-develop`, `co-design`, `co-work` are valid local clones with absent state files (P3). Bootstrap cannot provision them: `hub-bootstrap.ts --apply` short-circuits on an existing directory to an idempotent no-op and writes no state file (`scripts/hub-bootstrap.ts:566-584`). The provisioning action is the hub PM's operational declaration:

```
bun scripts/hub-bootstrap.ts declare <hub> AVAILABLE --actor hub-pm --reason "triage capacity confirmed"
```

`declare` calls `applyTransition` with `kind: "operational"` (`scripts/hub-bootstrap.ts:923`), which accepts `null → AVAILABLE` (`scripts/helpers/hub-state.ts:70-72`) and writes a fresh state file with `bootstrap_state: null` (`scripts/helpers/hub-state.ts:417-426`). Until each declaration lands, the hub is `NOT-ATTESTED`: spokes may file, and nothing can be approved. `bootstrap_state: null` is permanent for these three checkouts — READY is reachable only through the VALIDATED gate of a bootstrap that creates the clone (`scripts/hub-bootstrap.ts:571-573`, `:581`) — so the probe WARN keys on an absent state file, not on a missing READY (§3.5). Requirement (2) therefore depends on step 4's declarations, not on a bootstrap.

---

## 9. Verification

### 9.1 Unit tests (new)

| File | Covers |
|---|---|
| `tests/unit/delegation-block-schema.test.ts` | `delegation`/`change_request` shape; absent on every pre-existing ticket parses; each cross-field rule in §4.1; `CURRENT_SCHEMA_VERSION` still 1 |
| `tests/unit/delegate-root-resolution.test.ts` | three-check root resolution; each failed check's message; `TICKET_WORKSPACE_ROOT` set → refuse; standalone clone → refuse |
| `tests/unit/delegation-filing-gate.test.ts` | `hub_topology.hubs[]` membership; `variant.json` identity; `template-version.txt` semver; self-delegation refusal; shadow vs enforce |
| `tests/unit/hub-filing-state.test.ts` | the §3.2 matrix: 4 effective values × filing/execution/approval; `effectiveOperationalState` unchanged for existing consumers |
| `tests/unit/change-request-state-machine.test.ts` | every legal edge; every illegal edge `STATE_REFUSED`; supersede on all five predecessors |
| `tests/unit/change-request-approval.test.ts` | approve/reject happy paths, history action shape, DEC linkage, idempotent re-approval, `SUPERSEDED_REFUSED` |
| `tests/unit/change-request-escalation.test.ts` | the §4.9 conditions: 3-day boundary (just under / just over), attested-hub refusal, auth-surface-degraded refusal, root DEC resolution, `escalated: true` + reason written together, the `change-request-approved-escalated` history action, and that `approval-verify` accepts the escalated result identically |
| `tests/unit/approval-verify.test.ts` | exit 0 and each exit-3 code |
| `tests/unit/delegation-content-guard.test.ts` | `guardTicketWrite` flags text inside `scope_summary`, `conditions`, `rejection.reason`; a `PRIV-` pointer passes; pinned field-walk property (§5.5) |

### 9.2 E2E fixture

One `mkdtempSync` workspace containing `Projects/co-alpha` (spoke), `Projects/co-beta` (hub), `Projects/co-security`, a `docs/workspace-schema.json` with a two-hub `hub_topology`, real `variant.json` + `template-version.txt` files, and state files created through `initStateFile` + `applyTransition` (`scripts/helpers/hub-state.ts:392-504`). Local bare repositories stand in for `hub_remote` (the attach-mode fixture precedent, `docs/designs/2026-11-01-coworkspace-attach-mode-design.md:115`). The flow: `delegate.ts create` → `change-request file` → `change-request review` → `change-request approve` → `approval-verify` exit 0.

### 9.3 Negative tests (minimum set, all required)

| # | Test | Expected |
|---|---|---|
| N1 | `spoke-pm:co-alpha` approves its own CR | `SELF_APPROVAL_REFUSED`, zero writes |
| N2 | `hub-pm` approves with `security_review` absent | `SECURITY_REVIEW_MISSING`, zero writes |
| N3 | `hub-pm` approves a CR in `rejected` state | `STATE_REFUSED`, zero writes |
| N4 | filing while the hub is declared `UNAVAILABLE` | refused, zero writes (unchanged §3.4) |
| N5 | filing while the lease is expired | **allowed**, ticket queued; approval refused with `HUB_NOT_ATTESTED` |
| N6 | approval after the scope was edited post-review | `SNAPSHOT_STALE`, zero writes |
| N7 | `approval-verify --sha` with a stale hash | exit 3 `SHA_MISMATCH` |
| N8 | `hub-pm` approves a CR citing a non-existent `dec_id` | `DEC_MISSING`, zero writes |
| N9 | co-security `DEGRADED` + `touches_auth_surface: true` | review refused; CR cannot reach `awaiting_approval` |
| N10 | a ticket whose `scope_summary` carries a client-identifying string | `guardTicketWrite` blocks the write; audit trail records `would_block:` in shadow |
| N11 | the seven legacy tickets in `tickets/governance/*.yaml` with non-hub `hub:` values | all still read, list, and show cleanly (no read-time rule) |
| N12 | a spoke files to a `co-*` project that is not in `hub_topology.hubs[]` | refused at create time |
| N13 | `root-pm` approves 71 h after `awaiting_approval` (one hour short of 3 days) | `ESCALATION_TOO_EARLY`, zero writes |
| N14 | `root-pm` approves while the target hub is attested `AVAILABLE` | `ESCALATION_HUB_ATTESTED`, zero writes — the hub PM must decide |
| N15 | `root-pm` approves a `touches_auth_surface: true` CR while the target hub is `DEGRADED` | `ESCALATION_AUTH_SURFACE_DEGRADED`, zero writes |
| N16 | `root-pm` approves with no passing co-security verdict, or after the payload was edited | `SECURITY_REVIEW_MISSING` / `SNAPSHOT_STALE`, zero writes — the escalation waives neither |
| N17 | `root-pm` approves citing a DEC absent from root `docs/decisions/` | `DEC_MISSING`, zero writes |
| N18 | `root-pm` approves a CR whose `history[]` lacks `change-request-reviewed` (no derivable `awaiting_since`) | `ESCALATION_TOO_EARLY`, zero writes |

### 9.4 What proves the design works end to end

A live drill mirroring ADR-0103's own pilot discipline (`docs/adr/0103-hub-delegation-channel-n2-exception.md:26-34`): one spoke files a delegation, files a change request, the hub routes it to co-security, co-security records a DEC, the hub approves, `approval-verify` returns 0, and the governance tickets stay generic. Record the drill ticket ids in the PR body. The drill does not count toward the adoption metric — the same rule the ADR applies to the original pilot (`:106-110`).

---

## 10. Rollback and kill criteria

### 10.1 Rollback removes

- the `delegation` block validation arms and the `change-request` / `approval-verify` subcommands;
- the §4.9 escalation surface — the `root-pm` approval actor, `approval.escalated` / `approval.escalation_reason`, the three escalation refusal codes, and the `change-request-approved-escalated` history action (the root DECs it wrote stay — §10.2);
- `scripts/delegate.ts`, its `SCRIPTS.md` row, and its mirror copies;
- the §2.4 hub-identity checks and the `doctor` queue-depth row;
- the `hub-probe.ts` WARN rows;
- `DG-DELEGATION-CHANGE-01` and the skill step 6.

### 10.2 Rollback must never revert

- **Filed delegation tickets and their `history[]`.** The history is the audit trail (§3.7.5 governance-ticket doctrine); deleting it to "roll back a feature" destroys evidence.
- **`DEC-` records** written under the gate (`docs/adr/0061-decision-record-standard.md`), including every workspace-root DEC written by a §4.9 escalation. A rollback that deletes them erases the record of who approved what.
- **The ADR-0103 store topology.** Rollback of this design must not introduce a per-hub store.
- **The caps, strike counter, SEV tiers, and content rules** (`docs/adr/0103-hub-delegation-channel-n2-exception.md:144-152`).
- **Existing tickets' readability.** The rollback is safe because `validateTicket` validates known fields arm-by-arm and has no unknown-key rejection (`scripts/helpers/ticket-schema.ts:415-644`), so tickets carrying `delegation` keep parsing under the pre-change schema. This property must be re-verified before any rollback ships.

### 10.3 Kill criteria

| # | Trigger | Action |
|---|---|---|
| K1 | Zero change requests filed in 60 days after cutover | The gate is unused; fold the flow into the delegation ticket's own review and supersede this design |
| K2 | `approval-verify` misses (a work step ships a scope change with no approved CR) on two occasions | Escalate to HARD BLOCK: add the pre-commit check. This is the sole trigger that reopens hook enforcement — the owner deferred it to K2 (§"Owner decisions (2026-12-06)" item 5) |
| K3 | A scope change ships with no co-security review | Hard stop. Fix the enforcement before any further approval lands |
| K4 | ADR-0103 Amendment 1 expires without renewal | Both paths lapse together to the upstream-request path; the approval gate lapses with them |
| K5 | Review latency blocks a spoke for more than one full session on a benign change | Re-scope the mandatory-always rule to a security-surface set, with the reduction recorded as an ADR amendment |

---

## 11. Accessibility and Preview exemption statement

This design is backend and governance work: a ticket-schema block, a store mutation path, a CLI, a helper module, an ADR amendment, a guide, and a skill. It produces no user-facing UI. The ADR-0065 accessibility sections (`docs/adr/0065-accessibility-standard.md:24`) and the ADR-0070 preview-verification sections (`docs/adr/0070-ui-preview-verification.md:24`) are **exempt** for every artifact in this design. CLI output stays plain text.

---

## 12. File-by-file change set

Legend — tier: **L0** workspace root, **L1** common template, **L2T** variant template, **L2P** deployed project. Owner: **AE** automation-engineer, **DW** docs-writer, **SE** security-expert, **LM** lifecycle-manager.

| # | Tier | File | Owner | Change | Est. |
|---|---|---|---|---|---|
| 1 | L0 | `scripts/helpers/ticket-schema.ts` | AE | `delegation` / `change_request` types + validation arms; `CR_STATES` enum; `payloadSha256` helper; `approval.by: hub-pm\|root-pm`, `escalated`, `escalation_reason` arms | ~200 lines |
| 2 | L0 | `scripts/helpers/ticket-store.ts` | AE | `fileChangeRequest`, `reviewChangeRequest`, `approveChangeRequest` (hub path), `approveChangeRequestEscalated` (root path), `rejectChangeRequest`, `supersedeChangeRequest`, `verifyApproval` — all under the shared per-store lock; 6 history actions | ~300 lines |
| 3 | L0 | `scripts/ticket.ts` | AE | `--requester` on create; hub-identity checks (shadow→enforce); `change-request` subcommand group incl. `--actor root-pm` and the 3 escalation refusal codes + `ESCALATION_ALLOWED`; `approval-verify` with per-actor DEC resolution; `doctor` queue-depth row; version bump | ~280 lines |
| 4 | L0 | `scripts/helpers/hub-state.ts` | AE | `effectiveFilingState()`; doc comment separating filing from execution admission | ~35 lines |
| 5 | L0 | `scripts/delegate.ts` (new) | AE | root resolution, requester stamping, hub validation, `TICKET_WORKSPACE_ROOT` refusal, `create` / `change-request` / `status` passthroughs (Layer `L0+L1+L2`) | ~110 lines |
| 6 | L0 | `scripts/hub-probe.ts` | AE | `NOT-ATTESTED` reporting; WARN per registry hub with **no state file**; INFO note when `bootstrap_state` is `null` (pre-existing clone) | ~40 lines |
| 7 | L0 | `scripts/SCRIPTS.md` | LM | `delegate.ts` row with Layer `L0+L1+L2`; version rows for `ticket.ts`, `ticket-schema.ts`, `ticket-store.ts`, `hub-state.ts`, `hub-probe.ts` | ~6 lines |
| 8 | L0 | `docs/adr/0103-hub-delegation-channel-n2-exception.md` | DW | `Amendment 1` block (§7.2); one pointer line in `## Decision` | ~75 lines |
| 9 | L0 | `docs/designs/2026-11-01-hub-consolidation-design.md` | DW | §3.3 addendum: filing vs execution admission | ~25 lines |
| 10 | L0 | `docs/guides/hub-operator-guide.md` | DW | v1.2.0: §2 filing rewritten to `delegate.ts` + root store; §5.3 clarification; new §5.5 approval-gate runbook; new §5.6 root-PM escalation runbook (3-day wait, attested-hub refusal, root DEC, auth-surface floor) | ~130 lines |
| 11 | L0 | `skills/delegate-to-hub/SKILL.md` | DW | v1.2.0: store wording corrected to ADR-0103; root-path/`delegate.ts` filing; new step 6 approval verification | ~65 lines |
| 12 | L0 | `docs/constitution/09-operations-workflow.md` | DW | one sentence in §9.10: change-request and review artifacts are tracked artifacts (ADR-0112 scope) | ~4 lines |
| 13 | L0 | `docs/VERSION_MANIFEST.md` | LM | `delegate-to-hub` 1.1.0 → 1.2.0 (line 48 today); regenerate the skill graph (`scripts/generate-skill-graph.ts`) | ~2 lines + generated files |
| 14 | L0 | `docs/specs/registry.json` | AE | this spec, via `spec-register` | tool-written |
| 15 | L1 | `templates/common/scripts/delegate.ts` | LM | mirror of #5 | mirror |
| 16 | L1 | `templates/common/skills/delegate-to-hub/SKILL.md` | LM | mirror of #11 | mirror |
| 17 | L1 | `templates/common/scripts/SCRIPTS.md` | LM | mirror of #7 | mirror |
| 18 | L2T | `templates/co-security/decisions/gates.yaml` | DW | `DG-DELEGATION-CHANGE-01` row | ~16 lines |
| 19 | L2T | `templates/co-design/variant.json`, `templates/co-security/variant.json`, `templates/co-work/variant.json` | LM | **no change** — `hub` block already present (explicit no-change row) | 0 |
| 20 | L2T | `templates/<spoke>/variant.json` × 11 | LM | **no change** to `hub.consumes` (§8.2, explicit no-change) | 0 |
| 21 | L2P | `Projects/co-design/variant.json`, `Projects/co-security/variant.json`, `Projects/co-work/variant.json` | LM | add the `hub` block, byte-equal to the template copy | ~10 lines each |
| 22 | L2P | `Projects/co-develop/.pipeline-state/…`, `co-design/…`, `co-work/…` | LM | `declare AVAILABLE` on three existing checkouts (hub-PM-attributed; `hub-bootstrap --apply` is a no-op here) | state files (gitignored) |
| 23 | L2P | `Projects/co-security/decisions/gates.yaml` | DW | mirror of #18 | ~16 lines |
| 24 | L2P | 16 fleet members | LM | one `upgrade-project` wave delivering #5, #16, #17 | delivery wave |
| 25 | L0 | `tests/unit/*` (9 new files in §9.1) + 18 negative cases | AE | unit + E2E + negative coverage, including the six escalation cases | ~880 lines |

**Deliberate no-change items**, stated so a reviewer can check them: no `docs/workspace-schema.json` edit (the hand-maintained root/L1 schema pair carries a hash-parity gate — `docs/designs/2026-11-01-hub-consolidation-design.md:40-42` — and nothing here needs registry vocabulary); no `docs/templates/hub-kanban-aliases.json` delivery (§8.3); no `hub.consumes` fleet change (§8.2); no `scripts/mcp-upstream-server.ts` change (§2.3); no `CURRENT_SCHEMA_VERSION` bump (§4.1).

---

## Owner decisions (2026-12-06)

The owner answered all five open questions on 2026-12-06. The quoted ruling is authoritative; the "Effect" line records where this design changed to match it.

**1. Expired-lease reclassification — APPROVED.**

> Keep §3.2 exactly as designed (filing queued; execution and approval refused).

Effect: no change to §3.2. Filing stays open in `NOT-ATTESTED`; execution and approval stay refused (`ESCALATION_HUB_ATTESTED` / `HUB_NOT_ATTESTED`). Recorded in ADR-0103 Amendment 1 A1.3.

**2. The three existing checkouts — APPROVED.**

> `declare AVAILABLE` runs for `co-develop`, `co-design`, and `co-work` as part of the rollout. Keep the corrected §3.5/§8.6 semantics (declare initializes state; bootstrap is a no-op on an existing hub).

Effect: §8.5 step 4 and §8.6 now instruct the rollout to run the declares. `bootstrap_state` stays `null` for those three hubs; the probe WARN keys on an absent state file, not on a missing READY (§3.5).

**3. Deadlock — ROOT-PM ESCALATION APPROVED.** Waiting period **N = 3 days**, measured from the CR entering `awaiting_approval`. The escalation must:

> be recorded as a DEC in the workspace root (`docs/decisions/`), be visible in the ticket (`approval.by` = `root-pm`, plus an `approval.escalated: true` and the reason), still require a passing co-security verdict and a matching `payload_sha256`, be refused while the target hub is attested AVAILABLE/DEGRADED (the hub PM must decide first), preserve a `history[]` action `change-request-approved-escalated`, and never apply to change requests whose `touches_auth_surface` is true while the target hub is DEGRADED.

Effect: new §4.9 (conditions and codes), §4.1 (`approval.by` widened, `escalated` / `escalation_reason` added, `awaiting_since` derived from history), §4.2 (the escalation edge), §4.3 (`ESCALATION_TOO_EARLY`, `ESCALATION_HUB_ATTESTED`, `ESCALATION_AUTH_SURFACE_DEGRADED`, `ESCALATION_ALLOWED`), §4.6 (sixth action), §4.7 (root DEC location), §4.8 (per-actor DEC resolution on verify), §5.4 (floor not bypassed), ADR-0103 A1.7, §9.1 and §9.3 (N13-N18), §12 (rows 1-3, 10, 25).

**4. Adoption metric — KEPT AS IS.**

> Do not change the counting unit and do not reset the 90-day clock. Amendment 1 must say explicitly that it does not alter the metric, does not reset the clock, and that the original 2027-01-31 expiry stands unchanged.

Effect: A1.5 rewritten as an explicit no-change clause; §7.3 rewritten to state the consequence — the amended channel expires on 2027-01-31 unless the ≥3-tickets/month metric is met or the owner renews.

**5. Enforcement — PHASE 1 ONLY.**

> Keep approval verification procedural (skill step + `approval-verify` CLI). State that pre-commit/hook enforcement is explicitly out of scope and deferred until kill criterion K2 fires.

Effect: §4.8 states Phase 1 only and names K2 as the sole trigger that reopens hook enforcement; §10.3 K2 carries the same wording. No hook, pre-commit, or gate wiring appears in the §12 change set.
