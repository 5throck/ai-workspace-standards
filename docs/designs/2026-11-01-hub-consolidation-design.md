# Design: Hub-and-spoke consolidation — hub topology registry, hub lifecycle state machine, hub-bootstrap contract, delegation kanban alias layer, and promotion-pipeline conformance

- **Spec ID**: 2026-11-01-hub-consolidation-design
- **Date**: 2026-11-01
- **Status**: Implemented (v7 execution baseline, user-approved 2026-11-01; final phase 1.5 — pipeline conformance — landed 2026-11-02)
- **Registry status**: `implemented` (docs/specs/registry.json) — Phases 0–1.5 and 3a landed (PR #1814 and predecessors); Phase 3b remains demand-gated per ADR-0092 Addendum 17 (ticket T-20261102-003)
- **Owner**: architect (PM Gateway dispatch, after user approval of the v7 baseline)
- **Source evidence**: memory/meeting-2026-10-31-hub-spoke-consolidation-review.md (12-item synthesis + user decisions), memory/meeting-2026-11-01-v6-baseline-review.md (verified code anchors, all synthesis items 1–11, preserved red-team dissent)
- **Sibling design**: docs/designs/2026-11-01-coworkspace-attach-mode-design.md (attach-mode service change, ADR-0092 Addendum 17 — designed in the same Phase 0)
- **Precedent**: docs/designs/2026-10-27-co-design-suite-promotion-design.md (the ratified per-suite promotion frame adopted for Phase 1 PRs); docs/designs/2026-10-31-variant-generators-design.md (same-day design — see §11.4 de-confliction note)
- **Tier**: L0 (registry schema + validator legs + pipeline scripts) with L2 delivery conventions (hub variants) and L1 reconciliation (hand-maintained schema pair)
- **Addendum (2026-11-03)**: §15 — variant-identity sanction in the hub-doctrine duplication preflight + co-architect reconciliation (T-20261103-002, DEC-20261103-02); nightly E2E fail-soft + upgrade-project hub-consumption preflight legs (T-20261103-003)
- **Addendum (2026-12-07)**: §17 — operational lease posture: declare on demand (Rule A) and per-hub TTL (Rule B: co-security 8h; co-develop/co-design/co-work 24h); no code or gate change

## 0. Accessibility exemption statement

This design is backend/governance work: a registry schema section, validator legs, a bootstrap script contract, an alias-configuration file, and pipeline conformance rules. It produces no user-facing UI. The ADR-0065 accessibility sections and the ADR-0070 preview-verification sections are **exempt** for every artifact in this design. The only human-facing artifact in later phases (docs/guides/hub-operator-guide.md, a Phase 3 common item) carries its own accessibility treatment at that phase.

## 1. Context and goal

The workspace is a service-oriented AI operations platform: a root repository (L0) publishes templates (L1) that instantiate variant projects (L2), each running its own PM-led agent team. The Template/Hub/Variant concept model extends this:

- **Template** — L0/L1 delivery SSOT; what scaffold and upgrade ship.
- **Hub** — a variant project that carries the canonical, richest copies of domain assets shared by other projects, and is responsible for their delivery quality. **A hub is a delivery responsibility, NOT an authority**: the Spoke PM owns the spoke project; the Hub PM owns domain service quality (keeping canonical assets correct, current, and promotable); final adjudication of any spoke-PM vs hub-PM disagreement stays with the workspace-root PM. This principle was the explicit resolution of the 2026-10-31 red-team objection that hub tiers "quietly reintroduce a hierarchy the L3 architecture deliberately flattened" (transcript §Round 2, concession 7).
- **Spoke** — a variant project that consumes hub canonical assets through the normal template/promotion machinery and contributes improvements back through promotion PRs, not through direct cross-repo writes.

**Roster (pinned, 2026-11-01)**: 16 projects = **3 hubs** (co-develop, co-design, co-security) + **13 spokes**. Two template-less projects are dispositioned: **co-architect** — template creation proceeds (Phase 1.5 validation case, §6.3); **co-newbiz** — excluded from the hub program (manual-sync ticket; it remains the first adopter of the unrelated generators.json convention, see §11.4).

Hub selection is **provisional on data** (§9), not a permanent institutional fact: co-safety and co-consult hold the largest asset rosters but are not hubs under the fan-in rule unless measured data shows cross-suite consumption.

Goal: make hub ownership **machine-readable and validator-enforced** (ending the class of silent drift exemplified by the co-develop/co-security security-suite fork), give hubs a declared lifecycle so consumers can distinguish "repo exists" from "service ready", provide a safe auto-bootstrap path for new hub clones, and give spoke→hub delegation a priority vocabulary that rides existing ticket machinery unchanged.

## 2. Hub topology registry (`hub_topology` in docs/workspace-schema.json)

### 2.1 Placement and scope

A new top-level `hub_topology` section in `docs/workspace-schema.json` (currently v1.8.0). It is **static-only**: identity, classification, canonical paths, versions, consumers, and pointers. Per-hub operational state NEVER lives here (§3.6).

The L1 copy `templates/common/docs/workspace-schema.json` is reconciled **in the same commit** — the pair is hand-maintained (ADR-0069; DEC-20261028-05) and the hash-parity gate fails on divergence.

### 2.2 Why dynamic state can never live here — the hash-parity gate

`scripts/validate-templates.ts:1240-1257` (T-20261026-017) requires the root and L1 schema copies to be identical after normalizing exactly ONE sanctioned delta (the L1 copy drops the CONSTITUTION.md rootAllowlist entry and carries `_notes.root_allowlist_divergence`; the comparison is `canonicalWsSchemaForParity`, `scripts/validate-templates.ts:3117`). Any per-session state churn (state_history appends, timestamps) would permanently fail parity and force a full template audit on every session-start write. This is the structural reason the registry carries only static data.

### 2.3 Entry schema

Each `hub_topology.entries[]` row:

| Field | Type | Meaning |
|---|---|---|
| `asset` | string | Asset identifier (skill/agent/script name or path) that the hub owns canonically |
| `domain` | enum | Owning domain: `co-develop` \| `co-design` \| `co-security` |
| `hub_variant` | string | The variant project acting as hub for this domain |
| `category` | enum | `variant-identity` \| `hub-doctrine` \| `hub-escalation` \| `incident-escalation` (definitions in §10) |
| `verticals[]` | string[] | Consumer variant names (the fan-in set) |
| `origin` | string | Where the asset originated (hub project, L1 common, template) |
| `canonical_path` | string | Hub-side canonical path of the asset |
| `version` | semver string | Current canonical version (semantics in §7.1) |
| `consumers[]` | array of `{variant, minimum_version}` | Who consumes it and the oldest acceptable version (enforced by the audit.ts hub-resolve checker, §2.4) |
| `hub_remote` | string | Git remote URL for hub-bootstrap clone (§4.1) |
| `state_ref` | string | Pointer to the hub-local state file (§3.6). **`state_ref` is hub-local and unresolvable from the root by design** — the root repo cannot read another project's local `.pipeline-state/` directory, and this is intentional: dynamic state is write-owned by the hub, and the root observes it via the probe only (§3.5). The field exists so root-side tooling can *name* the expected state location and so the probe can report which file it read; a dangling `state_ref` at the root is normal operation, not an error. |

A `hub_topology.hubs[]` array carries per-hub static facts (name, `hub_remote`, declared capabilities enum, `minimum_version` policy).

### 2.4 Validator legs (all FAIL-closed)

1. **Unregistered cross-variant duplication** — FAIL: the duplicate-detection legs of `scripts/validate-templates.ts` plus the audit legs report cross-variant asset copies that have no `hub_topology` row. Undeclared forks are exactly the failure mode this design exists to end (the co-develop/co-security security-suite fork went unnoticed until the 2026-10-31 audit).
2. **Variant-identity unauthorized promotion** — FAIL: an asset categorized `variant-identity` may only change canonical ownership through the explicit promotion flow (§6); a template wave that would overwrite a registered variant-identity asset with a thinner copy fails validation (the PR #61 clobber class).
3. **Consumer minimum_version** — FAIL: the **audit.ts hub-resolve checker** resolves each `consumers[]` row against the consuming project's actual installed version (from its variant.json / delivered skill headers) and fails when a consumer sits below `minimum_version`.
4. **Scheduled drift detector** — `scripts/validators/duplicate-validator.ts` (duplicate agent definitions at filesystem + manifest level) is designated as the scheduled drift detector: run on the weekly cadence, it re-checks that on-disk copies still match the registry's declared topology, catching silent divergence between scheduled registry edits.

### 2.5 Machine-readable vs prose split

Schema enums (categories, states, capability keys) and the alias table (§5.1) are machine-readable; the state-machine narrative (§3) and this document's normative prose carry the semantics. The registry is the declared expected state that every skew check compares against — this was the red-team's own concession in the 2026-10-31 meeting ("the red-team's skew-check proposal requires a declared expected state, which IS the registry").

## 3. Hub lifecycle state machine

Two separate enums, so the machine distinguishes who may write which (docs-writer proposal, 2026-11-01 meeting). State names are SCREAMING_SNAKE to keep them visually distinct from the lowercase ticket/spec/variant vocabularies.

### 3.1 bootstrap_states (machine-declared, linear)

```
BOOTSTRAPPED → VALIDATED → READY
```

Declared by `hub-bootstrap.ts` infra verification only (§4) — a hub PM cannot self-declare these. BOOTSTRAPPED = cloned at the pinned SHA; VALIDATED = the four security checks passed (§4.4); READY = infra verified end-to-end.

### 3.2 operational_states (hub-PM-declared at session start)

```
AVAILABLE / DEGRADED / UNAVAILABLE / RECOVERY
```

Declared by the hub PM at session start. Declaration authority and judgment criteria are split explicitly:

- **READY** (bootstrap) = infrastructure verified: clone integrity, hook integrity, audit green. It says nothing about service capacity.
- **AVAILABLE** (operational) = the hub PM judges triage capacity exists (the hub PM can process delegation tickets this session) AND the authorization registry is valid (verify-authorization accepts it: window-current, project-matched, non-empty user rows).

### 3.3 Journaling and lease

Every transition appends `{from, to, actor, timestamp, reason}` to the state file's `state_history`. Declarations are **TTL leases**: an operational declaration carries an expiry (default: the session length); a hub that does not re-attest before expiry is treated as UNAVAILABLE by consumers until the next declaration or probe.

### 3.4 DEGRADED semantics

DEGRADED carries `degraded_capabilities[]`: hub-authored, but constrained by a **root-schema capability enum** (declared in `hub_topology.hubs[].capabilities`) and validated as a subset of the hub's declared capabilities. A hub cannot degrade into a capability it never declared, and cannot invent capability names the schema does not know. The never-in-DEGRADED floor is defined once in docs/designs/2026-11-01-coworkspace-attach-mode-design.md §4 and cited normatively by this registry's capability enum.

### 3.5 Integrity: hash chain + root-side probe

- **Hub-local hash chain**: each `state_history` entry carries `prev_hash` (hash of the previous entry). History rewriting on a lifecycle chain is forbidden (the repair-history precedent on service tickets must NOT extend here).
- **ROOT-SIDE PROBE** (not root-side writes): the weekly health check / audit schedule gains a hub-probe step, operated by **lifecycle-manager**, which READS each hub's state file and records the observed state values + observed head hash into `docs/reports/YYYY-MM-DD-hub-probe-<hub>.md`. The root is read-only with respect to hub state — this resolves the red-team objection "root head-anchor: who writes it, under what authority?" (nobody writes to the root; the root only records what it observed).
- Probe reports follow the `docs/reports/` convention with **keep-latest-N retention per hub** (N=4) to bound accumulation.
- **Declared-vs-probed divergence** (probed state disagrees with the last declared state beyond TTL, or the observed head hash does not chain from the last probed head) **auto-forces DEGRADED** on the next declaration opportunity and files a SEV ticket. This is the named consumer action wiring the state machine to the kill criteria (§8): repeated divergence events are "new silent drift" evidence.

### 3.6 State file

`.pipeline-state/hub-<name>.state.json` in the hub repo, following the gitignored local-state convention (`.pipeline-state/` is local-only; service tickets are gitignored by the same design family). Written atomically (tmp + rename). The file holds: current bootstrap_state, current operational_state, `degraded_capabilities[]`, TTL lease expiry, `state_history[]` (hash-chained).

### 3.7 State-name collision check (ADR-0083 procedure — result recorded)

Per the ADR-0083 naming rule (vocabulary must not collide with live terminology — the "DOM vs Document Object Model" precedent, docs/adr/0083-domain-execution-graph-and-stage-axis.md:24-25), the seven new state names were checked against every live status vocabulary:

| Vocabulary | Values | Collision with the 7 new names |
|---|---|---|
| Ticket statuses (scripts/helpers/ticket-schema.ts:45) | backlog, waiting, running, review, done, failed | none |
| Ticket priorities (scripts/helpers/ticket-schema.ts:47) | low, normal, high, urgent | none |
| Variant status (scripts/validate-templates.ts:500) | stable, planned, deprecated, draft, beta | none |
| Spec statuses (scripts/spec-register.ts, SPEC_STATUSES) | draft, proposed, approved, planned, implemented, superseded, drifted, archived | none |
| variant_lifecycle current_status (docs/workspace-schema.json) | green, yellow, red | none |

**Result: PASS — no collisions.** The SCREAMING_SNAKE casing further distinguishes lifecycle states from the lowercase vocabularies. `RECOVERY` vs ticket `review` is the closest pair and is textually distinct.

## 4. hub-bootstrap contract

A new `scripts/hub-bootstrap.ts` (L0) creates a local working clone of a hub. It is **two cases, one entry point** (the red-team objection that the cases were "collapsed into one name" is resolved by making the split explicit):

### 4.1 Case split

- **remote-exists** (the body of auto-creation): the registry `hub_remote` exists → `git clone` from `hub_remote` ONLY. No auto-creation of remotes, no scaffolding in this path.
- **remote-missing** (separate explicit flow): halts and routes to a user decision + `scripts/ensure-github-repo.ts` / scaffold — the same machinery a human would drive. Never silently creates a remote from the bootstrap path.

### 4.2 Pinned approval

The user-approval prompt displays the **target hub name and the resolved commit SHA**. The SHA is pinned: the clone is verified against it after fetch (supply-chain posture per the security-expert finding that "user approves a prompt, not a pinned commit" — git had no digest-pinning precedent, unlike the docker side).

### 4.3 Mechanics

1. **Temp directory**: `Projects/.bootstrap-<name>-<pid>-<ts>`. The `gw-` namespace is FORBIDDEN for bootstrap temp dirs: `sweepOrphanedScaffolds` (services/co-workspace/src/lifecycle.ts:87-97) deletes any `gw-<12hex>` directory under Projects/ lacking a registry row at gateway boot — a bootstrap temp dir in that namespace would be destroyed mid-run.
2. **Lock**: reuses `scripts/automation-lock.ts` verbatim with key `bootstrap-<hub>`.
3. **Atomicity**: same-volume rename check (temp dir and target must share a device) then atomic move into place.
4. **Concurrency**: `ENOTEMPTY` on the rename = a concurrent claim won; the loser cleans its temp dir and exits with a pointer to the winner. This is the concurrent-claim resolution, not an error.
5. **Recovery**: a `bootstrap-state.json` recovery marker inside the temp dir records progress; a boot-time sweep removes temp dirs whose recorded PID is dead (crash recovery).
6. **Hooks stay inactive until VALIDATED** — the cloned repo's git hooks are not armed until the validation gate (§4.4) passes, so a compromised clone cannot execute hook code pre-validation.

### 4.4 VALIDATED gate (all four required)

1. gitleaks scan with explicit `--config` (workspace-owned rules);
2. hook-integrity diff vs canonical `scripts/hooks/`;
3. `bun audit` — no high/critical;
4. `bun scripts/audit.ts` green.

### 4.5 Five guarantees

| Guarantee | Mechanism |
|---|---|
| **Idempotency** | Target-exists check up front: an existing, healthy hub clone short-circuits to a no-op reporting the existing state |
| **Lock** | `automation-lock.ts` `bootstrap-<hub>` — one bootstrap per hub at a time; concurrent invocations queue or exit cleanly |
| **Atomicity** | Temp dir + same-volume rename check + atomic move; the target path never holds a partial clone |
| **Recovery** | `bootstrap-state.json` marker + boot-time sweep of dead-PID temp dirs; a crashed bootstrap leaves no residue and is re-runnable |
| **Audit** | Every phase transition (clone→verify→validate→activate) appends to the hub state file's `state_history` (hash-chained), so the audit trail survives in the same integrity domain as lifecycle state |

## 5. Delegation kanban alias schema

### 5.1 Machine-readable alias table

A separate file `docs/templates/hub-kanban-aliases.json` (referenced from this design; delivered with the common tree like other L1 docs assets) maps the delegation kanban's lane vocabulary onto the EXISTING ticket store enums — **no schema-version bump, no migration** (a migration would ripple into qa-gate, doctor, upstream-server, and ticket-run; `scripts/ticket.ts` is `@l2-propagate: false`, so the alias layer is the cross-repo substrate):

| Delegation kanban | Ticket store (canonical) | Note |
|---|---|---|
| P0 | urgent | P0 settable by USER only (§5.2) |
| P1 | high | |
| P2 | normal | |
| P3 | low | |
| queued | waiting | |
| in-progress | running | |
| accepted | review | |
| blocked | waiting (+ `blocked_reason` field) | blocked is a waiting-substate, not a new status |

SEV (incident severity, SEV1–SEV3) is a **separate ticket field**, not a priority alias, with a default P0–P3 mapping (SEV1→P0, SEV2→P1, SEV3→P2) used only for initial suggestion; the field stands alone so incident routing does not fight the priority model. The ticket store enums stay `low|normal|high|urgent` × `backlog|waiting|running|review|done|failed` (scripts/helpers/ticket-schema.ts:45,47) unchanged.

### 5.2 Priority governance

- **P0 is settable by USER only.** Agents (spoke PMs, hub PMs) can set P1–P3.
- **Spoke-initiated raises are capped at 1 level per ticket per 24h** (P3→P2 today, P2→P1 tomorrow at the earliest).
- **Violations feed the 3-strike counter** (the 2026-10-31 trust-model rule): three cap violations freeze the offending spoke's priority-raising for the hub (auto-P3 submissions) pending user review.
- **Implementation pointer (Phase 3a)**: the machine-readable alias table lives at `docs/templates/hub-kanban-aliases.json` (shape-validated by `validateKanbanAliases` in `scripts/helpers/ticket-schema.ts`); the 3-strike counter is the gitignored `.pipeline-state/hub-reprioritize-strikes.json`, keyed by requesting project and written by `scripts/helpers/reprioritize.ts` (no reader UI — inspect the file directly).

### 5.3 Upstream MCP extension (minimal)

- `upstream_request_status` gains `priority` in its output (read-only).
- New **read-limited** `upstream_request_reprioritize`: priority-only writes, never status/content; every change appends to the ticket's `history[]` (the existing audit trail). It cannot move tickets between stores or edit fields — the narrow surface the alias layer needs, riding the existing per-directory mkdir lock with owner token.

## 6. Variant-ization/promotion pipeline conformance (Phase 1.5)

### 6.1 Classification rules (`l3-to-variant-pipeline.ts` arm)

When the promotion pipeline classifies assets for a hub promotion wave:

| Classification | Rule |
|---|---|
| **hub-doctrine** asset | NOT copied into other variants or the template; consumers get a **consume declaration** (variant.json `consumes` entry) and read the canonical from the hub |
| **variant-identity** asset | Kept in the variant AND registered in `hub_topology` (it is identity, not doctrine — promotion must never overwrite it with a thinner copy) |
| **Generic duplicate** (same asset in ≥3 variants, no domain semantics) | **L1 commonization** per the ≥3-convergence rule (fleet report classification; WARN-soak → blocking) |
| **Unregistered asset** | Never silently dropped: a classification report goes to the PM agenda for disposition |

Phase 1 ships this as preflight/FAIL-only; the full classification transform is Phase 1.5 (the 2026-11-01 meeting's accepted change #8, protecting the Phase 1 promotion PRs from 1,712-line pipeline churn).

### 6.2 promote/create-variant preflight

`promote-variant` and `create-variant` gain a preflight gate: `consumes`/`minimum_version` declarations are mandatory for any variant declaring hub consumption, and an unregistered hub-doctrine duplication FAILs the preflight.

### 6.3 Validation case: co-architect template creation

co-architect template creation is the first exercised consumer of the pipeline conformance rules: its template starts with explicit `consumes` declarations for the design-domain assets it adopts from the co-design hub, demonstrating the declare-first pattern without inheriting any stale copies.

## 7. Versioning and operations

### 7.1 Hub asset semver

- **major** = requires consumer action (breaking change; the hub-resolve checker will fail consumers below it until they act)
- **minor** = additive, backward-compatible
- **patch** = silent sync (consumers pick it up at the next wave with no action)

### 7.2 Security-domain out-of-band SLA

Security-domain **patch** versions ship out-of-band (not waiting for the wave), with an SLA of same-week propagation to consuming spokes — a security patch sitting on a wave calendar is the SEV2 class from the 2026-10-31 incident-tier discussion.

### 7.3 Consumer pinning

Each consuming variant's `variant.json` carries `consumes[]` with `minimum_version` per hub asset; the audit.ts hub-resolve checker (§2.4 leg 3) enforces it.

### 7.4 Write discipline

- **2-writer rule**: only the hub PM adopts changes INTO the hub canonical assets. Spokes contribute via promotion PRs; a spoke PM editing hub canonicals directly is the violation class the 2-writer rule names.
- **Stale-read allowed**: a spoke may proceed on its last-synced canonical copy (availability over freshness) — the skew check reports divergence, it does not block work.
- **Pre-plan adoption amnesty-and-absorb**: when a promotion wave finds a spoke has independently improved an asset beyond the canonical (the PR #61 inverse), the wave absorbs the improvement into the canonical first (amnesty: no blame, no reversion) rather than clobbering it. Absorption is judged by the same both-directions measure as the 2026-10-27 promotion frame.

## 8. Rollback (3 axes) and kill criteria

### 8.1 Rollback axes

| Axis | Scope | Default? |
|---|---|---|
| **Topology Rollback** | Remove the `hub_topology` registry block (1 file, root + L1 pair in the same commit); validator legs stop firing; spokes keep working as today. The skew check keeps reporting as a passive report. | **DEFAULT** — the escape hatch is always available |
| **Asset Rollback** | Revert promoted asset content (per-suite, using the 2026-10-27 frame in reverse). Separate procedure, EXPLICIT decision only — never bundled with a topology rollback, because assets may be load-bearing beyond the hub program. | Explicit only |
| **Service PR Rollback** | The attach-mode change (sibling design) is a deployed co-workspace service PR: rollback = container image rollback + ADR-0092 addendum supersession (a superseding addendum, not a silent edit). | Explicit only |

### 8.2 Kill criteria (any one triggers the review; mapped actions differ)

1. **Pilot failure** — Phase 3a pilot (1 hub + 2 spokes, ticket+kanban path) misses its pre-declared success metric at Checkpoint B.
2. **≥1 new silent drift post-registry** — the scheduled drift detector (§2.4) or a probe divergence (§3.5) finds a cross-variant fork that the registry should have prevented.
3. **≥2 re-promotions of the same suite within 6 months** — the promotion frame keeps needing to fix the same suite (measures the pipeline, per the red-team's point — hence it is one criterion among four, not the only one).
4. **Adoption metric: < N delegation tickets/month after 90 days** — the channel is the finding (nobody uses it). N is set at Checkpoint B from pilot data; **proposed N=3**.

### 8.3 Kill → action mapping

| Kill scope | Action |
|---|---|
| **Session-path kill** (attach-mode demanded but pilot says self-service sessions fail security/usability bars) | Supersede Addendum 17; keep the delegation kanban + registry (they are independent); attach API image rolled back per §8.1 axis 3 |
| **Kanban kill** (adoption metric fails: nobody files delegation tickets) | Retire the alias layer + upstream MCP extension; registry and topology rollback remain available separately; the hub program's promotion value is judged on its own criteria |
| **Full sunset** (pilot failure + drift + re-promotion evidence agree the topology adds no value) | Topology Rollback (default, 1 file) + return to per-suite promotion PRs as the standing mechanism (the red-team minimal path, which remains documented in the transcripts as the fallback) |

**Non-negotiable under ANY kill**: technical-identity assets and existing project functionality are unharmed — kill actions remove declarations, alias tables, and optionally one service PR; they never revert project working trees to thinner copies (the PR #61 guarantee, learned the hard way).

## 9. Hub selection rule (fan-in, provisional)

Hubs are selected by measured **fan-in**: an asset is fan-in-qualifying when it is consumed by **≥2 other variants** (not counting its own). Measurement substrate: the skill-graph fleet report (`scripts/skill-graph-fleet-report.ts`) gains a **fanIn2 classification row** (capabilities consumed by ≥2 projects) — skills/agents fan-in IS derivable from the graph; **script fan-in is NOT** (scripts are not graph nodes — automation-engineer's verified finding), so script consumption is tracked via the registry's `consumers[]` as it is declared, not measured, in Phase 0.

- Hubs are **provisional on data**: the Phase 0 fan-in report is the evidence; if it contradicts the pinned roster, the roster is re-pinned before Phase 1 lands (the registry is data-driven, not name-driven).
- **Suite-internal depth never qualifies**: many assets within one suite consumed by variants of the same suite chain does not make a hub — only cross-suite, cross-variant consumption counts.
- co-safety and co-consult are excluded under the rule today (their asset counts are large but consumption is suite-internal); they enter only if future fleet reports show cross-suite consumption.

## 10. Glossary (the registry ADR-0098 §2.5 references)

This table is the terminology registry that ADR-0098 §2.5 ("One term, one meaning, per the workspace registries (AGENTS.md glossary roles, …)") points at. The §2.5 text currently dangles — "AGENTS.md glossary roles" does not exist as a registry. **Fixing the pointer is part of this landing** (§11.5): the follow-up task below edits the standard to cite this design's glossary; this document does not edit `docs/standards/llm-interaction-standard.md` itself.

| Term | Definition | Declared by | Normative home |
|---|---|---|---|
| Template | L0/L1 delivery SSOT instantiated into projects by scaffold/upgrade | ADR-0039 | CONSTITUTION.md layer model |
| Hub | Variant project carrying canonical shared domain assets; a delivery responsibility, not an authority | This design | §1; `hub_topology` registry |
| Spoke | Variant project consuming hub canonical assets via promotion machinery; never writes cross-repo | This design | §1 |
| Variant | A project instance of a template with its own PM, repo, and lifecycle | ADR-0039/ADR-0048 | variant.json schema |
| hub-doctrine | Asset category: canonical content owned by the hub; consumers declare consumption, never hold copies | This design | §2.3, §6.1 |
| variant-identity | Asset category: variant-specific identity asset; kept locally AND registered; promotion may not overwrite | This design | §2.3, §6.1 |
| hub-escalation | Asset category: cross-project escalation procedure content owned by the hub domain | This design | §2.3 |
| incident-escalation | Asset category: incident tiers (SEV1–3) triggerable locally without pre-authorization | This design | §2.3; 2026-10-31 synthesis item 8 |
| BOOTSTRAPPED | bootstrap_states[0]: hub cloned at pinned SHA, pre-validation | This design | §3.1 |
| VALIDATED | bootstrap_states[1]: four security checks passed, hooks may arm | This design | §3.1, §4.4 |
| READY | bootstrap_states[2]: infra verified end-to-end (says nothing about service capacity) | This design | §3.1, §3.2 |
| AVAILABLE | operational state: hub PM declares triage capacity + valid authorization registry | This design | §3.2 |
| DEGRADED | operational state: reduced capability set, governed by `degraded_capabilities[]` | This design | §3.4 |
| UNAVAILABLE | operational state: blocks new tickets + session spawns; cancels in-flight sessions | This design | §3.4; 2026-11-01 synthesis item 10 |
| RECOVERY | operational state: post-unavailability; returning to AVAILABLE requires probe re-verification | This design | §3.4 |
| state_ref | Registry pointer to hub-local state file; unresolvable from root by design | This design | §2.3 |
| TTL lease | Expiry-bounded operational declaration; stale declarations read as UNAVAILABLE | This design | §3.3 |
| attach-mode | co-workspace capability: run a session inside an existing hub repo instead of a fresh scaffold | Sibling design | docs/designs/2026-11-01-coworkspace-attach-mode-design.md §2 |
| stack-profile | Per-hub declared technology/capability profile constraining `degraded_capabilities[]` | This design | §3.4 |
| SEV | Incident severity field (SEV1–SEV3), separate from ticket priority | This design | §5.1; 2026-10-31 synthesis item 8 |
| fan-in | Count of OTHER variants consuming an asset; ≥2 qualifies for hub candidacy | This design | §9 |

**Follow-up task (owned by docs-writer, NOT executed in this design's change set)**: amend `docs/standards/llm-interaction-standard.md` §2.5 to replace the dangling "AGENTS.md glossary roles" phrase with a citation of this glossary ("the hub-consolidation design glossary, docs/designs/2026-11-01-hub-consolidation-design.md §10, plus the skill/script name registries"), keeping the sentence's original intent. One-sentence amendment; lands with this design's implementation PR.

## 11. ADR compatibility and precedent

### 11.1 ADR compatibility

| ADR | Relationship |
|---|---|
| **ADR-0039** (L0→L1→L2 hierarchy and extends) | L0 specialists and assets do not propagate into variants; hub promotion is **L2→L2 asset promotion** — the registry records it, the 2026-10-27 frame executes it; no new propagation domain is created |
| **ADR-0040** (L0→L1 deployment strategy) | The L1 workspace-schema copy is hand-maintained (existing DEC-20261028-05 posture); this design adds a section to that pair, reconciled same-commit |
| **ADR-0048** (variant PM architecture; AGENTS.md as workflow SSOT) | Hub/spoke workflow duties are declared in the affected variants' AGENTS.md via pointer-style additions only |
| **ADR-0090** (thin dispatcher) | AGENTS.md additions are pointer-style ONLY — the size budget already overflows; no normative body text lands in any AGENTS.md from this design |
| **ADR-0097** (supported-surface registry) | New hub surfaces (probe reports, the alias JSON, the hub-resolve checker output) are registered in the supported-surfaces registry at implementation time |

### 11.2 Precedent citations

- **2026-05-27 CONSTITUTION.md hub-and-spoke restructure proposal** — ⚠️ Unverified: local archive only (memory/MEMORY.md:139, marked "archived — local only"). Cited as prior art for the topology idea; no claim in this design depends on its content.
- **2026-08-29 hub↔spoke checker obligation** (docs/designs/2026-08-29-relation-graph-evolution-and-decision-chain-design.md:166-168, "future") — **DEFERRED, not fulfilled**: the CONSTITUTION hub↔spoke heading-summary checker was never implemented (audit.ts checks one direction only). This design's validator legs (§2.4) do not fulfill it either; it remains a separate deferred item, unaffected.
- **2026-10-27 co-design suite promotion design** (status: implemented) — **adopted** as the per-suite promotion mechanism for Phase 1's three promotion PRs and as the both-directions measure reused by the amnesty-and-absorb procedure (§7.4).

### 11.3 Forward pointer — N2-exception ADR

The N2-exception ADR (ratifying the hub-program exception under the ≥3-convergence rule with pre-declared success metric and 90-day auto-expiry) is written **only after pilot success** (2026-10-31 synthesis item 5). It does not exist yet; when written it must carry an "Amends" header relationship to this design's registry section. This design creates no exception; it creates the registry that makes the exception measurable.

### 11.4 De-confliction note vs docs/designs/2026-10-31-variant-generators-design.md

Same-day design; surfaces are disjoint and the interaction points are declared:

1. **Different concern**: the generators design covers project-authored regeneration of derived projections inside ONE project's `/sync` (scripts/<variant>/generators.json, dev-sync step). This design covers CROSS-variant asset ownership (registry, promotion, lifecycle). Nothing in this design adds or modifies a dev-sync step.
2. **Both add validate-templates.ts arms — independent**: the generators design's arm fires only when a variant template's generators.json exists; this design's arms fire only on `hub_topology` content. No shared code paths, no ordering dependency.
3. **hub-promotion.ts is a new script**, not part of the generator-manifest loader family; it consumes registry entries, not generators.json.
4. **co-newbiz appears in both, on different planes**: excluded from the hub roster here (§1) while remaining the first generators.json adopter there — roster membership and pipeline capability are orthogonal; no reconciliation needed.

### 11.5 Landing note

The §2.5 pointer fix (§10 follow-up) and the AGENTS.md pointer-style additions (§11.1) are **specified here, executed by docs-writer in the implementation change set** — this design's own change set contains only this document (plus its registry entry).

## 12. Phasing summary (v7 execution model)

This document and docs/designs/2026-11-01-coworkspace-attach-mode-design.md are the **Phase 0 deliverables**.

| Phase | Content | Gate |
|---|---|---|
| **0** (now) | Meeting minutes; this design + attach-mode design (spec-registered); ADR-0092 Addendum 17 draft; fan-in measurement (fleet report fanIn2 row data); sync-variant-settings VARIANTS hardcode fix | ADR-0074 Design Gate satisfied for Phase 1 landings |
| **1** | `hub_topology` registry (root + L1 same-commit) + validator legs; hub-promotion.ts (suite-atomic); bootstrap skeleton; **3 per-suite promotion PRs** using the 2026-10-27 frame | Preflight/FAIL-only pipeline classification |
| **1.5** | Pipeline classification transform; reconciliation wave (security-suite semantic merge with parameterization BEFORE promotion); co-architect template creation (§6.3 validation case); script fan-in graphs | Convergence WARN-soak → blocking |
| **Checkpoint A** | User review of registry + promotion PR outcomes before Phase 2 | user |
| **2** | project-resync wave with per-repo dry-run gates (Phase 2 rides existing fleet tooling; never a batched push) | per-repo dry-run green |
| **Checkpoint B** | Adoption evidence review; sets N (§8.2); go/no-go for 3b | user |
| **3a** | Delegation pilot: ticket+kanban alias layer live, 1 hub + 2 spokes | pilot success metric |
| **3b** | co-workspace attach-mode implementation (sibling design) + Addendum 17 landing | behind Checkpoint B |
| **3 (common)** | Delegation runtime common items: docs/guides/hub-operator-guide.md; probe report cadence steady-state | — |
| **3.5** | **Hub auto-creation** (delegate-to-hub target absent): delegate-to-hub pre-checks (hub existence / `.git` / variant.json / template-version); user-approved clone from registry `hub_remote` with SHA pinning — remote-exists = the body case, remote-missing = separate user-decision flow (§4.1); `scripts/hub-bootstrap.ts` five guarantees (§4.5); VALIDATED 4-check gate with hooks inactive (§4.4); state transitions BOOTSTRAPPED→VALIDATED→READY (§3.1) | bootstrap VALIDATED gate green |
| **4** | N2-exception ADR (post-pilot only, §11.3); full formalization review | user |

## 13. Accessibility and Preview exemption statement

All artifacts specified by this design (registry section, validator legs, bootstrap script, alias JSON, MCP extension, pipeline rules) are non-UI backend/governance work: **exempt** from ADR-0065 accessibility sections and ADR-0070 preview-verification sections. The Phase 3 operator guide carries its own accessibility review at that phase (it is a docs surface, and verify-readme-sync bilingual parity applies if a KO edition is cut).

## 14. Verification — what proves this design

1. **Fan-in report exists and is data-bearing**: the skill-graph fleet report fanIn2 classification produces the consumption table that justifies ( or re-pins) the 3-hub roster before Phase 1.
2. **Registry validator legs green**: after the Phase 1 registry lands, `bun scripts/validate-templates.ts` passes with the hub_topology legs active, and a deliberately seeded unregistered duplication + a below-minimum consumer each FAIL (negative tests).
3. **State-name collision check recorded** — done in this document (§3.7, PASS) per the ADR-0083 procedure; re-run if any new status vocabulary joins the workspace.
4. **Spec entries registered**: both this design and the attach-mode design appear in docs/specs/registry.json with status `planned` and matching docs/specs/entries/ files, in canonical id order.
5. **Bootstrap five guarantees** each have a test at implementation time (idempotent re-run, lock contention, atomic-move failure injection, dead-PID sweep, state_history audit rows).

## 15. Addendum (2026-11-03) — preflight variant-identity sanction, co-architect reconciliation, E2E fail-soft, upgrade-project hub legs

**Provenance**: tickets `tickets/governance/T-20261103-002.yaml` (validator-hardening A1+A2) and `tickets/governance/T-20261103-003.yaml` (test-harness A3+C2). The nightly scaffold E2E (workflow `.github/workflows/nightly-scaffold-e2e.yml`, run 41409778763) has been red since 2026-11-02: fresh scaffolds of 3 of 15 variants fail hard on `unregistered hub-doctrine duplication`. This addendum is design-only; implementation belongs to automation-engineer under a separate dispatch. All file:line anchors below were verified against the working tree on 2026-11-03.

### 15.1 T-20261103-002a — `checkHubDoctrineDuplication` honors variant-identity rows as a sanction

**Evidence of the defect.** The preflight leg `checkHubDoctrineDuplication` (`scripts/helpers/hub-topology.ts:566-600`) FAILs any local copy of a foreign hub-doctrine asset unless the copy is sanctioned as a declared consumer (`hub-topology.ts:585-587`) or as common-contract stock (`hub-topology.ts:588`). It has no variant-identity path. The registry carries same-named security-monitor assets registered `category: variant-identity` (batch E4): `co-abap/security-monitor` (`templates/co-abap/agents/security-monitor.md`) and `co-price/security-monitor` (`templates/co-price/agents/security-monitor.md`), while the hub-doctrine row `co-develop/security-monitor` declares consumers `[co-game]` only. When scaffolding co-abap or co-price, the checker resolves the hub-doctrine row to rel-path `agents/security-monitor.md`, finds the local copy, finds neither sanction → FAIL (`hub-topology.ts:590-592`) → `scripts/new-project.ts:616-622` aborts the scaffold.

**Exact predicate.** For each hub-doctrine entry `e` with `hub_variant !== ctx.variantName` and `rel = entryTemplateRelPath(e.canonical_path, e.hub_variant)` (non-null; `hub-topology.ts:539-546`), the local copy at `join(ctx.templateDir, rel)` is sanctioned when **any** of:

1. **declaredConsumer** (existing, `hub-topology.ts:585-587`): `e.consumers[]` contains `{variant: ctx.variantName}`;
2. **isCommonStock** (existing, `hub-topology.ts:588`): `ctx.commonNames.has(asset)`;
3. **variantIdentitySanction** (NEW): there exists a row `v` in `topology.entries` such that
   - `v.category === 'variant-identity'`, AND
   - `String(v.hub_variant) === ctx.variantName`, AND
   - `entryTemplateRelPath(String(v.canonical_path), String(v.hub_variant)) === rel`.

The join key is **canonical rel-path equality, not asset-name equality**. Same asset name at a different path sanctions nothing, and a variant-identity row for a *different* variant sanctions nothing — this is deliberate: same-named assets across variants are exactly the identity scenario (the registry already holds same-name identity pairs: `designer` in co-develop/co-game, `devops-admin` in co-abap/co-price, `storyteller` in co-design/co-work), so only "this variant's own registered identity file at this exact location" proves the copy is identity, not a fork.

**Dual-sanction failure mode (both rows collide).** If for the same rel-path BOTH a variant-identity row (case 3) and a declared-consumer sanction (case 1) resolve for `(ctx.variantName, rel)`, the registry is ambiguous about what the local file *is* (identity vs §7.4 stale-read copy). Specified behavior: the leg **skips the FAIL** (identity wins — the file is registered, promotion may not overwrite it) and pushes a **WARN** onto `LegResult.warns`: `dual sanction for <rel> in <variantName> (variant-identity row + declared hub-doctrine consumer) — registry ambiguity; reconcile to a single category`. Rationale: failing the scaffold gate on registry bookkeeping ambiguity recreates the exact outage class this ticket records; the weekly drift detector (§2.4 leg 4, `scripts/validators/duplicate-validator.ts`) and registry reconciliation own the cleanup. Everything else stays fail-closed: malformed rows (null rel) are skipped exactly as today (`hub-topology.ts:579`), and any sanction mismatch still FAILs.

**Blast radius of the shared helper.** Both call sites inherit the sanction with zero call-site changes: `scripts/new-project.ts:609-614` (scaffold preflight) and `scripts/l3-to-variant-pipeline.ts:1758-1764` (Phase 4.8 promotion preflight — co-architect promotion waves stop failing there too). Bump the helper header version (currently v1.1.0 per the `hub-topology.ts:532` banner).

**Unit fixture requirements.** `tests/unit/hub-topology-legs.test.ts` currently has describes for legs 0-3 and the drift derivation but **no direct describe for `checkHubDoctrineDuplication`** — add `describe('checkHubDoctrineDuplication (§6.2 preflight + variant-identity sanction)')` with tmp-dir fixtures. Fixture canonical paths MUST use the full `templates/<variant>/...` form (the existing leg fixtures at `hub-topology-legs.test.ts:78,178` use bare rel-paths, which `entryTemplateRelPath` correctly returns null for — the duplication tests need resolvable paths). Case matrix:

1. hub-doctrine row + local copy + no identity row → 1 fail containing `unregistered hub-doctrine duplication` (pins the negative);
2. + variant-identity row, same rel-path → 0 fails, passes mention the sanction;
3. variant-identity row with the SAME asset name but a DIFFERENT rel-path → still 1 fail (rel-path is the key, not the name);
4. variant-identity row with `hub_variant` = another variant → still 1 fail;
5. dual sanction (identity row + declared consumer) → 0 fails + exactly 1 warn naming the ambiguity;
6. real-workspace pins: for `variantName` in `co-architect`, `co-abap`, `co-price` with `templateDir = templates/<variant>` and `commonNames = loadCommonContractNames(cwd())` → `fails === []` (live regression pins for 002a + 002b; the co-abap/co-price pins guard the E4 rows, the co-architect pin guards the 15.2 row once landed).

### 15.2 T-20261103-002b — co-architect `architect.md` reconciliation (decision: variant-identity registration)

**Evidence.** The registry's hub-doctrine row `co-develop/architect` (`templates/co-develop/agents/architect.md`, version 1.2.0, consumers `[co-game, co-learning]`) collides at scaffold time with `templates/co-architect/agents/architect.md` — which exists, is not common-contract stock (no `architect` row in `docs/templates/common-contract.json`), and co-architect is not a declared consumer. But the file is NOT a copy of co-develop doctrine: its frontmatter scopes a distinct role — "Technical architecture and implementation-plan specialist for co-architect's software/platform layer (MCP servers, ZWCAD COM automation, Python backend, cross-cutting technical specs) — distinct from design-lead's visual/design-system architecture". Batch E5/E6 (co-architect promotion) missed the hub-doctrine reconciliation step.

**Decision** — recorded as the gate-moment record `docs/decisions/DEC-20261103-02.md` (ADR-0061 format, ADR-0080 authority): **ADOPT the ticket's preferred option — register the co-architect architect agent as a variant-identity row.** Registry row shape (mirrors the sanctioned batch-E4 precedent rows — own-variant domain, empty consumers):

```json
{
  "asset": "architect",
  "domain": "co-architect",
  "hub_variant": "co-architect",
  "category": "variant-identity",
  "verticals": [],
  "origin": "Projects/co-architect (identity; distinct architecture-firm technical-architecture role for co-architect's software/platform layer — MCP servers, ZWCAD COM automation; not a copy of, or consumer of, co-develop's software-architect doctrine; T-20261103-002b / DEC-20261103-02)",
  "canonical_path": "templates/co-architect/agents/architect.md",
  "version": "1.0.0",
  "consumers": []
}
```

The row lands in BOTH schema copies in the same commit — `docs/workspace-schema.json` and `templates/common/docs/workspace-schema.json` (hand-maintained pair; the hash-parity gate `scripts/validate-templates.ts:1240-1257` fails on divergence, §2.1-§2.2).

**`variant.json` hub.consumes: NO CHANGE.** `templates/co-architect/variant.json` keeps `role: consumer`, `consumes: [{domain: co-design, minimum_version: 1.0.0}, {domain: co-work, minimum_version: 1.1.1}]` — no `co-develop` entry is added. **Rejected alternative** (add `hub.consumes` co-develop): co-architect does not read co-develop's architect doctrine, so declaring consumption would (a) misstate the dependency graph the audit.ts hub-resolve checker (§2.4 leg 3) polices, (b) create a `minimum_version` maintenance obligation against content co-architect never consumes, and (c) license a future promotion wave to treat the local file as a §7.4 stale-read consumer copy and reconcile it toward the co-develop canonical — the exact overwrite class §2.4 leg 2 (variant-identity unauthorized promotion, the PR #61 clobber class) exists to prevent. This also matches the liaison-model ruling of DEC-20261102-01: co-architect's roster keeps "tech-specific specialists that are genuine variant identity" as class 3 — this row is that class made machine-readable.

### 15.3 T-20261103-003-1 — nightly scaffold E2E: per-variant legs become fail-soft

**Evidence.** `scripts/test-new-project.ts` (the harness `.github/workflows/nightly-scaffold-e2e.yml:37` drives with `nightly-all-variants --all-variants --yes`) has two hard aborts that end a variant's whole leg before downstream assertions run:

- the syntax gate (`scripts/test-new-project.ts:279-284`): `"Syntax errors found — remaining tests skipped."` + `process.exit(1)`;
- the scaffold-presence gate (`scripts/test-new-project.ts:297-302`): `"Project directory not found — remaining tests skipped."` + `process.exit(1)`.

In `--all-variants` mode (`test-new-project.ts:125-147`) each variant is a child process, so a hub-preflight scaffold failure (15.1's defect) surfaces as ONE abort line for that variant while Tests 0e-post through 30 never execute — "directory not found — remaining tests skipped" masks every downstream assertion, and the nightly summary shows a bare variant failure instead of per-assertion evidence.

**Specified change** (harness only; `scripts/new-project.ts` behavior untouched):

1. Add `let scaffoldMissing = false;` beside the counters (`test-new-project.ts:166`) and a guard helper:
   ```ts
   function requireScaffold(label: string): boolean {
     if (!scaffoldMissing) return true;
     fail(label, 'not executed — scaffold missing (Test 1 failed)');
     return false;
   }
   ```
2. Syntax gate (`:279-284`): keep the banner, **drop the `process.exit`** — Tests 0a-0c already recorded the failures and Test 1 will record the scaffold outcome; the run continues.
3. Scaffold gate (`:297-302`): reword the banner to `"Project directory not found — recording remaining tests as not-executed failures (run continues)."`, set `scaffoldMissing = true`, **drop the `process.exit`**.
4. Wrap every post-scaffold test body (from the scaffolded-output check at `:304` through Test 30 at `:1011`) as `if (requireScaffold('<label>')) { …existing body… }`. Each masked test records an explicit FAILED row ("not executed — scaffold missing") so per-variant counts stay honest. The existing `skip()` helper (`:171`) counts as PASSED and must NOT be used here — a not-executed assertion is a failure, not a skip.
5. The all-variants loop (`:125-147`) and the final summary/exit (`:1013-1026`) are unchanged: a variant whose scaffold failed now reports FAILED with per-test not-executed rows, and the leg's exit code stays 1.

**Acceptance**: with a deliberately broken template (Test 1 fails), the leg prints every Test 2-30 row as a not-executed failure and exits 1; with a healthy template, pass-row output is identical to today.

### 15.4 T-20261103-003-2 — upgrade-project gains the two hub-consumption preflight legs

**Evidence.** `new-project` runs both legs (`scripts/new-project.ts:586-627`: leg 3 `checkConsumerMinimumVersions` against the template's variant.json hub block at `:594-606`, plus `checkHubDoctrineDuplication` over `templatesDir` at `:609-614`). `upgrade-project` runs only the Variant Readiness Gate (`scripts/upgrade-project.ts:1444-1456`) and the `--preflight` apply-blockers block (`:1478+`) — never the hub legs — so an existing project can be upgraded against a template carrying unsanctioned hub-doctrine duplication with no gate at all.

**Specified change** (`scripts/upgrade-project.ts`): insert a hub-consumption preflight block **immediately after the templatesDir invariants** (`:1458-1471`) and **before** the `--preflight` apply-blockers block (`:1478`), guarded by `!commonOnlySync` (the same condition as the readiness gate at `:1445` — a common-only sync delivers no variant assets, so the legs are vacuous there):

- **Leg A — consumer minimum_version**: parse `templates/<variant>/variant.json`; when a `hub` block exists, run `checkConsumerMinimumVersions(topology, [{variant, hubBlock}])` — the identical derivation new-project runs (`new-project.ts:594-606`).
- **Leg B — unregistered duplication**: `checkHubDoctrineDuplication(topology, {variantName: variant, templateDir: templatesDir, commonNames: loadCommonContractNames(workspaceRoot)})` — identical to `new-project.ts:609-614`.
- Import via the same dynamic import of `./helpers/hub-topology.ts` new-project uses — one derivation, no copied logic.
- **Mode coverage**: the block runs unconditionally in BOTH `--dry-run` and apply mode. It is read-only over the template tree and the registry and writes nothing to the project, so there is no dry-run/apply divergence (mirrors the Variant Readiness Gate, which is also mode-independent). A FAIL prints each violation and `process.exit(1)` before any delivery-plan computation, in both modes.
- **Registry-absent posture**: guard on `topoResult.ok` exactly as new-project does (`new-project.ts:589`) — a workspace without a valid `hub_topology` section skips the legs (vacuously clean) rather than blocking upgrades.

**Landing order matters**: 15.1 + 15.2 must land BEFORE 15.4, otherwise the new upgrade legs would re-create the current scaffold outage on the upgrade path (3 templates red) the moment they activate. With the sanction landed, all 15 templates are green under both legs.

### 15.5 Files to change (implementation change set — automation-engineer, NOT this addendum)

| File | Action | Description |
|------|--------|-------------|
| `scripts/helpers/hub-topology.ts` | modify | 15.1 — variantIdentitySanction predicate + dual-sanction WARN; version bump |
| `tests/unit/hub-topology-legs.test.ts` | modify | 15.1 — new describe block, 6-case matrix, 3 real-workspace pins |
| `docs/workspace-schema.json` + `templates/common/docs/workspace-schema.json` | modify | 15.2 — co-architect variant-identity row, same commit (hash-parity pair, §2.2) |
| `scripts/test-new-project.ts` | modify | 15.3 — fail-soft guards, two aborts removed |
| `scripts/upgrade-project.ts` | modify | 15.4 — two hub-consumption preflight legs |
| `templates/co-architect/variant.json` | **no change** | 15.2 — hub.consumes stays as-is (explicit no-change) |
| `scripts/new-project.ts`, `scripts/l3-to-variant-pipeline.ts` | **no change** | 15.1 — inherit the sanction via the shared helper |

### 15.6 Platform Impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | None — registry + scripts + harness only; no agent-file content changes | N/A |
| Antigravity (GEMINI.md) | None — no agent definition or instruction-file changes; the co-architect architect.md file itself is untouched (only its registry row is added) | N/A |
| templates/common | Propagation required for exactly ONE file: `templates/common/docs/workspace-schema.json` gains the same `hub_topology.entries` row as the root copy, same commit (hash-parity gate §2.2) | `templates/common/docs/workspace-schema.json` |

### 15.7 Acceptance criteria

- [ ] `checkHubDoctrineDuplication` skips when a variant-identity entry exists for (hub_variant == variantName, same canonical rel-path); dual sanction → skip + WARN; all other mismatches still FAIL (unit matrix 15.1.1-15.1.5 green).
- [ ] Real-workspace pins: co-architect, co-abap, co-price scaffold preflight legs report `fails === []`.
- [ ] Registry carries the co-architect `architect` variant-identity row in BOTH schema copies, same commit; hash-parity gate green.
- [ ] `templates/co-architect/variant.json` unchanged.
- [ ] With a scaffold-failing template, the nightly E2E leg records per-test not-executed failures and exits 1 — no `process.exit` before the summary; healthy-template output unchanged.
- [ ] `upgrade-project --dry-run` and apply mode both run the two hub-consumption legs after the templatesDir invariants and fail closed on violations; `--common-only-sync` skips them.
- [ ] `docs/decisions/DEC-20261103-02.md` exists (ADR-0061 format) recording the 15.2 decision.

## 16. Addendum (2026-12-06) — filing admission is not execution admission

This addendum records a distinction the body folds together. §3.3 says a lease that expires is "treated as UNAVAILABLE by consumers". That sentence names one property with two consumers, and they ask different questions.

- **Filing admission** decides whether a spoke's ticket may enter the queue. It is refused only by a live `UNAVAILABLE` declaration. An expired lease, an absent state file, and `operational_state: null` are `NOT-ATTESTED`: the ticket is accepted and queues.
- **Execution admission and approval admission** decide whether the hub may take the work or decide on it. Both stay gated on an attested hub (`AVAILABLE` or `DEGRADED`).

The asymmetry is deliberate. A queued ticket is not work in progress, and the attach-mode design (§3.7) already keeps in-flight delegation tickets queued when a hub goes down, so queue admission was never the gate §3.3 describes. A ticket filed during `NOT-ATTESTED` is indistinguishable, from the hub's side, from one filed an hour before the lease expired; refusing the second while keeping the first was the anomaly.

Nothing in §3, §4, or §5 changes for the consumers that hold compute: execution and approval still refuse on an unattested hub. `scripts/helpers/hub-state.ts` keeps `effectiveOperationalState()` as it was and adds a separate filing-admission consumer. Normative record: `docs/adr/0103-hub-delegation-channel-n2-exception.md` Amendment 1 (A1.3); full design: `docs/designs/2026-12-06-spoke-delegation-improvement-gate-design.md` §3.

## 17. Addendum (2026-12-07) — operational lease posture: declare on demand, per-hub TTL

**Provenance**: owner-approved operational posture for the four registry hubs (`docs/workspace-schema.json` `hub_topology.hubs[]`: co-security, co-develop, co-design, co-work). This addendum is design-only: it changes no code, no gate, no schema, and no validator. `scripts/helpers/hub-state.ts` (`DEFAULT_LEASE_MS`, 8h) and `scripts/hub-bootstrap.ts` (`--lease-hours`, max 168) are unmodified; the operator-guide prose that restates this posture is `docs/guides/hub-operator-guide.md` §5.3, owned by docs-writer under a separate dispatch.

The body assumes a resident hub PM that re-attests at session start (§3.2, §3.3). There is no resident hub PM session: the workspace-root PM declares on the hub's behalf, and manual re-declaration every 8h was the cost this posture removes. Two rules replace it.

1. **Rule A — declare on demand.** Declare `AVAILABLE` only when an approval, a security review, or delegated execution is expected within the lease. Otherwise leave the hub `NOT-ATTESTED`. That state is already the correct resting state, not a failure: filing admission accepts and queues (§16, ADR-0103 Amendment 1 A1.3), while execution and approval refuse until a declaration exists. Letting a lease lapse therefore costs no queue capability and no filing capability — only the two admissions that require a live session anyway. Nothing in `hub-state.ts` changes: expiry already computes to `NOT-ATTESTED` for filing and refuses execution/approval, so Rule A is an operating convention over the existing behaviour, not a new gate.

2. **Rule B — per-hub TTL when declaring.** A standing declaration uses a TTL sized to the hub's decision surface:

   | Hub | Declaration TTL | Rationale |
   |---|---|---|
   | `co-security` | 8h (unchanged default) | see item 3 |
   | `co-develop` | 24h | execution-only surface; the work, not the verdict, is what a stale lease exposes |
   | `co-design` | 24h | same |
   | `co-work` | 24h | same |

   The lease is a **freshness claim**, not a liveness proof, so its staleness window must stay shorter than the cadence at which an independent observer checks it — otherwise a stale `AVAILABLE` survives a full probe cycle unexamined. The root-side probe (§3.5) runs weekly (§5.4 of the operator guide, manual, no cron), so 24h sits an order of magnitude inside the observation window while 8h sat far under it and bought precision nobody consumed. **24h is the ceiling** for a standing declaration until the probe cadence shortens; a tighter probe interval requires this ceiling to come down with it, and any value above 24h is an explicit, per-event override — `--lease-hours` keeps its 168h maximum and its ad-hoc semantics unchanged.

3. **Why 8h for co-security.** `co-security` is the one hub whose declarations back approval and security-review decisions, not only execution. Its never-in-DEGRADED floor (`pentest-execution`, `verify-authorization`, `auth-threat-modeling`, `hub-bootstrap-validation` — attach-mode design §4) and its review verdicts should be attached to a session that is plausibly still alive to stand behind them. A 24h `AVAILABLE` on `co-security` would let a verdict be issued against a hub whose last attestation predates the reviewer's working day, which is the exact property the floor exists to prevent. The shorter TTL also keeps §3.5's DIVERGENT auto-force close to the declaration it forces.

4. **Guardrails preserved.** None of the following is relaxed: a DIVERGENT probe report newer than the last journal entry still auto-forces the next `declare … AVAILABLE` to DEGRADED, naming the forcing report in the journal reason; `state_history` still records actor, timestamp and reason on every transition, hash-chained; the probe stays strictly read-only against hub state; and 8h remains the default for any declaration that does not name a TTL. Rule B adds a per-hub habit on top of `--lease-hours`; it does not introduce a per-hub constant in code.

5. **Accepted cost.** Three hubs carry a stale-`AVAILABLE` window of up to 24h. The failure mode it permits: a hub declares `AVAILABLE`, its session ends, and for up to a day the hub reads attested when no process can approve, review, or execute — a delegated ticket is admitted, dispatched, and then sits in `running` with no progress, and an approval path appears open to a spoke that no hub PM will service. This is acceptable at current traffic because the queue makes the stall visible rather than silent (`bun scripts/ticket.ts doctor` prints per-hub waiting counts and oldest-ticket age), because the affected admissions were never granted by the lease alone but by a session actually acting on the ticket, and because the alternative — 8h leases re-declared by hand from a session that is not the hub — produced a *false* freshness claim far more often than a 24h one can. Any divergence observed by the probe escalates through the existing path rather than waiting for expiry.

6. **Verification.** The operator guide's §5.3 table and prose must match this addendum (docs-writer dispatch); no script, test, or schema change accompanies it; `bun scripts/audit.ts --spec-check` passes with this document registered.

## References

- memory/meeting-2026-10-31-hub-spoke-consolidation-review.md — first meeting: 12-item synthesis, user decisions, hub=delivery-responsibility principle, fan-in rule
- memory/meeting-2026-11-01-v6-baseline-review.md — second meeting: verified code anchors, synthesis items 1–11, preserved red-team dissent
- docs/designs/2026-10-27-co-design-suite-promotion-design.md — ratified per-suite promotion frame
- docs/designs/2026-10-31-variant-generators-design.md — same-day design (§11.4 de-confliction)
- docs/designs/2026-11-01-coworkspace-attach-mode-design.md — sibling design (attach-mode)
- scripts/validate-templates.ts:1240-1257, :3117 — hash-parity gate + canonicalization
- scripts/helpers/ticket-schema.ts:45,47 — ticket status/priority enums (unchanged)
- scripts/validators/duplicate-validator.ts — designated scheduled drift detector
- scripts/automation-lock.ts, scripts/ensure-github-repo.ts — bootstrap lock + remote-missing flow
- scripts/skill-graph-fleet-report.ts — fan-in measurement substrate
- services/co-workspace/src/lifecycle.ts:87-97 — sweepOrphanedScaffolds (gw- namespace constraint)
- docs/adr/0039, 0040, 0048, 0090, 0092, 0097 — compatibility set (§11.1)
- docs/adr/0083-domain-execution-graph-and-stage-axis.md:24-25 — naming-rule precedent for the collision check
- docs/standards/llm-interaction-standard.md:97-99 — §2.5 dangling pointer this glossary resolves (amendment owned by docs-writer)
- tickets/governance/T-20261103-002.yaml, tickets/governance/T-20261103-003.yaml — addendum §15 source tickets
- docs/decisions/DEC-20261103-02.md — co-architect variant-identity registration decision (§15.2)
- scripts/helpers/hub-state.ts:57-59 — `DEFAULT_LEASE_MS` (8h default, unchanged by §17)
- docs/guides/hub-operator-guide.md §5.3 — declaration runbook that must restate §17 (docs-writer owner)
- scripts/helpers/hub-topology.ts:539-600, scripts/new-project.ts:586-627, scripts/l3-to-variant-pipeline.ts:1758-1764, scripts/upgrade-project.ts:1444-1478, scripts/test-new-project.ts:125-147,279-302 — §15 code anchors (verified 2026-11-03)
