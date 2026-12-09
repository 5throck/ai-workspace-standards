# ADR implementation readiness — design

- **Date**: 2026-12-09
- **Status**: implemented
- **Source**: the 2026-12-07 operational-readiness layer (ADR-0099 Amendment 1) defined what a stable template
  *can do*, but never read the template's own decision records. `verify-adr-governance.ts` checks that an Accepted
  ADR is *linked* and that its status vocabulary is legal; nothing checked that the decision was **implemented**.
- **Related**: ADR-0099 (template migration admission policy, Amendment 1), ADR-0117 (this invariant),
  ADR-0074 (design gate), ADR-0026 (template version policy),
  `docs/designs/2026-12-07-stable-operational-readiness-design.md`, `skills/promote-variant/SKILL.md`,
  `scripts/verify-adr-governance.ts`, `scripts/validate-variant-readiness.ts`

## Problem

`status: "stable"` is the workspace's strongest template claim. Since ADR-0099 Amendment 1 it means operational
readiness: R1–R11 plus the conditional service section S1–S8 measure whether a template can be instantiated and
operated today.

None of those rows reads the template's ADRs. A beta template can promote to stable while carrying an Accepted ADR
whose decision has no code — or whose code was deleted two refactors ago — and every gate stays green. The two
questions "is the decision recorded?" (`verify-adr-governance.ts` linkage/status) and "is the decision real?" were
conflated, and only the first is machine-checked.

Measured on the landing tree before this change: `templates/co-architect/docs/adr` holds 22 ADRs,
`templates/co-price/docs/adr` 5, `templates/co-deck/docs/adr` 2, `templates/co-safety/docs/_meta/adr` 1. No gate reads
any of them.

## Decision

Add a readiness criterion **R12 `adr-implementation`** to `scripts/validate-variant-readiness.ts` and make it part of
the stable-transition gate. Do not create a second checker: R12 rides the existing report, the existing
`evaluateReadinessGate`, and the existing RDG-01 consumer.

### Scope — which ADRs are checked

Enumerate `templates/<variant>/docs/adr/*.md` and, when present, `templates/<variant>/docs/_meta/adr/*.md`
(the co-safety layout). Skip `README.md` and `.gitkeep`.

Extract the ADR's status in this order: YAML frontmatter `status:`, then an inline `**Status**:` / `**Status:**` line,
then a `## Status` heading whose first non-empty line is the value. Classify:

| Status text (normalized) | R12 scope | Rationale |
|---|---|---|
| Accepted, Decided, Adopted, Approved, Implemented, Ratified, Active, Frozen, "Design approved", "M1–M5 implemented", "Phase A–C implemented" | **in scope** | the ADR asserts a decision is in force, so its evidence must resolve |
| Proposed, Draft, Superseded, Deprecated, Withdrawn, Rejected, Retired, Obsolete, Pending, "Design proposed", "Not started" | **out of scope (SKIP)** | nothing was decided, or the decision was replaced/withdrawn |
| anything else, or no status at all | **out of scope (SKIP), reported** | never fail an ADR for a status this gate does not own; the skipped statuses are printed in the evidence so the omission is visible |

The vocabulary is tolerant because the real corpus is: five variants write five different status forms
(`status: "Accepted"`, `**Status**: Accepted — Implemented`, `## Status` + `Accepted`, `**Status:** Accepted`,
`> **Status**: Phase A–C implemented; …`). A strict enum would silently skip most ADRs.

### Evidence model — what counts as implementation

Per in-scope ADR, in priority order:

1. **Declared** — frontmatter `implements:` and/or `verified_by:` (single value, inline list, or `- item` block).
   Each entry is a repo-relative path resolved against the variant template root first, then the workspace root.
   - every declared path resolves → **PASS**
   - some resolve, some do not → **WARN** ("declared but missing")
   - none resolve → **FAIL** (the ADR declares implementation that does not exist)
2. **Section** — a non-empty `## Implementation` or `## Verification` section. Counts as declaration of record. If the
   section names backticked paths and none of them resolve, the ADR is **WARN** (section present, references broken).
3. **Fallback heuristic** — backticked repo-relative paths anywhere in the body. At least one resolves → **PASS**
   ("heuristic"); none resolve → **FAIL**.

A path token is only considered when it looks like a path (contains a separator, or carries a file extension) and is
not a URL, a placeholder (`<…>`, `{{…}}`), a glob, or prose with a dot (`dataclasses.replace`, `graph.add_node(`).
Line suffixes (`file.ts:42`) are stripped. Directories are valid targets (an ADR may point at `evidence-models/domains/`).

The heuristic does not WARN on unresolved backticks in prose: an accepted ADR that names one real file and five
informal type names is implemented, and failing it would be a false negative. Only **declared** paths
(`implements:` / `verified_by:`) and paths inside an Implementation/Verification section carry the "declared but
missing" WARN.

### Posture — fail-gating only at the transition

New constant `ADR_IMPLEMENTATION_AMENDMENT_DATE = "2026-12-09"`, mirroring `READINESS_AMENDMENT_DATE`.

| Variant state at evaluation time | R12 FAIL becomes | Why |
|---|---|---|
| `status: stable` and `lifecycle.statusSince` on/after 2026-12-09 | **FAIL** | a new stable claim must be implemented |
| `status: stable` and `statusSince` before 2026-12-09, or absent | **WARN** (soak) | never retroactively redden an already-stable template |
| any other status (beta/draft/planned/deprecated) | **FAIL**, reported only | beta never gates — except under `--require-ready` (promotion intent), where it blocks the flip |
| adoption-only | not evaluated | the whole readiness layer is SKIP by design |

WARN is a new fourth `CriterionStatus`. It is neither a pass nor a fail: it never enters `counts.fail`, so it cannot
gate RDG-01 or `--require-ready`, but it is printed in yellow and counted, so a soak is never silent. The alternative —
reporting a soak as SKIP — would read as "not applicable", and reporting it as PASS would claim evidence that does not
exist.

### Gate wiring

- `--readiness` includes R12 in the criteria list; `--json` carries the row; `--all` prints it per template with a
  WARN column.
- `counts.fail` flows into `evaluateReadinessGate` unchanged. The gate gains an optional `criteria` input so its
  reason names the failing ids (`R8, R12`) instead of only a count; `validate-templates.ts` RDG-01 passes the
  recorded report's criteria through, so a stable template's failure message names R12 by name.
- No recorded report is rewritten by this change. The six existing `docs/lifecycle/readiness/*.json` predate R12;
  RDG-01 keeps gating them on their recorded `counts.fail`, and the next re-record (any new transition forces one via
  the freshness rule) picks R12 up. That is the intended soak for already-stable variants.

### The ADR convention this establishes

For an ADR to be machine-checkable, its author must point at the implementation. Documented in
`docs/adr/README.md` (new, root) and the template seed `templates/common/docs/_examples/adr/0001-example-decision.md`:

```yaml
---
status: Accepted
implements:
  - scripts/validate-variant-readiness.ts
verified_by:
  - tests/unit/validate-variant-readiness.test.ts
---
```

or, in the body, `## Implementation` / `## Verification` sections naming the paths. An Accepted ADR with none of these
and no resolvable body reference FAILs R12 at the next stable transition.

`skills/promote-variant/SKILL.md` Step 7.5 names R12 in the beta → stable checklist.

## Trade-offs considered

| Option | Pro | Con | Decision |
|---|---|---|---|
| Add R12 to the existing readiness script | one gate, one report, RDG-01 needs no new consumer | larger file | **Chosen** |
| New `validate-adr-implementation.ts` | clean separation | second "is this template ready?" checker; new wiring in RDG-01 | Rejected |
| Require frontmatter `implements:` only | unambiguous, zero false passes | every existing ADR FAILs on day one (none carry it) | Rejected — heuristic fallback keeps the corpus gradeable |
| Fail-gate every stable variant immediately | strongest | retroactively reddens co-deck/co-safety-class templates on their next record | Rejected — dated amendment + WARN soak |
| Reuse SKIP for the soak | no schema change | reads as "not applicable"; hides the gap | Rejected — new WARN status |
| Scan `docs/adr` only | matches the stated convention | co-safety's records live in `docs/_meta/adr` and would be invisible | **Chosen with both dirs** |

## Measured result on this tree (2026-12-09)

| Template | Status | In-scope ADRs | R12 |
|---|---|---|---|
| co-architect | beta | 22 | FAIL (report-only) — 12 ADRs name no resolvable path in the template |
| co-price | beta | 5 | FAIL (report-only) — 1 ADR (0003) names no path at all |
| co-deck | stable (2026-08-30) | 2 | PASS — both ADRs carry a resolving reference |
| co-safety | stable (pre-amendment) | 1 | PASS — `evidence-models/` references resolve |
| co-learning | beta | 0 | SKIP — `docs/adr` holds only `.gitkeep` |
| co-security | stable | 0 | SKIP — no ADR directory |
| co-utility | beta (adoption-only) | — | not evaluated (readiness layer SKIP by design) |

No stable template regresses. The two beta templates surface real gaps: co-architect's ADRs point at CAD application
code (`server.py`, `src/cad_intelligence/**`) that the template does not ship, and co-price's ADR-0003 records a
decision with no implementation reference at all.

## Files changed

| File | Action | Description |
|------|--------|-------------|
| `scripts/validate-variant-readiness.ts` | modify (2.1.0) | R12, `WARN` status, `ADR_IMPLEMENTATION_AMENDMENT_DATE`, exported pure helpers, `criteria` passthrough on `evaluateReadinessGate` |
| `templates/common/scripts/validate-variant-readiness.ts` | modify | L1 mirror |
| `scripts/validate-templates.ts` | modify (1.94.0) | RDG-01 passes the report's criteria to the gate so the failure names R12 |
| `templates/common/scripts/validate-templates.ts` | modify | L1 mirror |
| `tests/unit/validate-variant-readiness.test.ts` | modify | R12 fixture pins, parser pins, gate-names-R12 pin, counts pins |
| `tests/unit/validate-templates-sync-detection.test.ts` | modify | the `validate-templates.ts` SCRIPTS.md row pin advances 1.93.0 → 1.94.0 (established validator-bump pattern) |
| `tests/fixtures/readiness/adr-*` | create | implemented, unimplemented (post-date FAIL), unimplemented-soak (pre-date WARN), broken-declared, proposed-only, verification-section, none |
| `docs/adr/README.md` | create | the machine-checkable ADR convention |
| `docs/adr/0117-adr-implementation-readiness-invariant.md` | create | records the invariant |
| `CONSTITUTION.md` | modify | the Template Variant glossary entry states that `stable` now includes R12 |
| `templates/common/docs/_examples/adr/0001-example-decision.md` | modify | the seed demonstrates `implements:` / `verified_by:` |
| `skills/promote-variant/SKILL.md` | modify | Step 7.5 names R12 |
| `docs/lifecycle/skills/promote-variant.md`, `docs/lifecycle/scripts/validate-templates.md` | modify | lifecycle records advanced to 1.6.0 / 1.94.0 with Phase History rows |
| `scripts/SCRIPTS.md` (+ L1) | modify | version headers |
| `docs/designs/2026-12-09-adr-implementation-readiness-gate-design.md` | create | this document |

## Platform Impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | None — validator and docs only; the ADR convention is platform-neutral prose | N/A |
| Antigravity (GEMINI.md) | None — no Gemini-specific surface reads ADRs or the readiness report; the skill text change is shared | N/A |
| templates/common | Changed — both scripts are L0+L1 delivered; the ADR seed gains the convention it will scaffold into every project | 2 L1 scripts + 1 L1 doc seed |

## Acceptance criteria

- [x] R12 enumerates Accepted/Decided ADRs, skips Proposed/Draft/Superseded, and reports the skipped statuses
- [x] Frontmatter `implements:` / `verified_by:` resolve against the variant template root and the workspace root
- [x] A non-empty `## Implementation` / `## Verification` section counts as evidence
- [x] Backticked body paths are the fallback; prose and placeholders are not mistaken for paths
- [x] Accepted ADR with zero resolvable reference FAILs on/after 2026-12-09 and WARNs (soak) before it
- [x] A declared path that does not exist is WARN, not FAIL
- [x] R12 is in `--readiness`, `--json`, `--all` and `--require-ready`, and the gate names it when it fails
- [x] No recorded readiness report is rewritten; stable templates do not regress
- [x] The ADR convention is documented for authors (root README + template seed) and in the promotion checklist
- [x] Fixtures prove PASS / FAIL / WARN / SKIP and the gate row, including a removed reference turning PASS → FAIL
