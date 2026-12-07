---
title: Fleet Visibility Policy — Design
spec: 2026-12-07-fleet-visibility-policy-design
status: implemented
date: 2026-12-07
author: architect
owner: PM
---

# Design: Fleet Visibility Policy (record of decision, measured baseline, and the missing drift check)

- **Spec ID**: `2026-12-07-fleet-visibility-policy-design`
- **Status**: implemented (the policy is in force by owner directive 2026-12-01; the drift check this design specifies — `T-20261207-002` — shipped 2026-12-07 as `scripts/fleet-visibility-check.ts` and is wired as STEP 0b of the 03:00 runner)
- **Date**: 2026-12-07
- **ADR**: `docs/adr/0113-fleet-repository-visibility-never-public-by-default.md` (Accepted)
- **Related**: ADR-0110 (tracked governance tickets carry generic wording only); ADR-0112 (security-sensitive work is recorded off-repository); ADR-0105 (unified 03:00 batch runner); `docs/governance/fleet-visibility-policy.md` (policy of record); `docs/designs/2026-11-07-fleet-membership-ssot-design.md` (fleet membership derivation)
- **Ticket**: `T-20261207-002` — implement the drift check
- **UI exemption**: documentation, governance, and a read-only check. No UI surface. Exempt per ADR-0065 and ADR-0070.
- **Secrecy rule for this document**: this design is written under ADR-0112. It names repositories, their classifications, and the visibility setting each one carries — all of which the policy of record already publishes. It carries no client identity, no credential detail, no vulnerability detail, and no incident specifics.

## 1. Current state

The workspace root publishes a template fleet of 16 repositories under the
`5throck` organisation. Which repositories the public may read is decided by the
owner, and the decision is written in one document:
`docs/governance/fleet-visibility-policy.md`. That document was created on
2026-12-01 (b6431d290), redacted of client identifiers on 2026-12-02
(f0e0cfa0e), and rewired to an off-repository pointer under ADR-0112 on
2026-12-06. It is referenced from `docs/index.md` §5 Governance Frameworks.

Three properties of the current state matter here.

**The decision has no decision record.** There is no ADR, no registered design,
and no spec registry entry for the visibility split. The policy document is the
only artifact. An audit that walks `docs/adr/` and `docs/specs/registry.json`
does not find it, and nothing tells a reader whether the split was decided or
observed.

**The document claimed an enforcement that did not run at design time.** Its
"Enforcement & Drift Detection" section states that fleet visibility "is verified
during the nightly exposure sweep" and defines a drift check. Verified on
2026-12-07:

| Claimed control | What existed on 2026-12-07 (design time) | Verdict then |
|---|---|---|
| Nightly sweep verifies repository visibility | The ratified runner prompt `docs/governance/automation-prompts/runner-v7.snapshot.txt` contained no visibility step (no match for "visibility") | Did not exist |
| Drift check compares live visibility with the classification | No script in `scripts/` read a repository's visibility for policy comparison. `scripts/ensure-github-repo.ts` checks visibility only for a repository it creates; `scripts/lib/remote-collision.ts` probes existence, not policy | Did not exist |
| Drift produces an incident or a finding | No producer. The definition existed only as prose | Did not exist |

> **Implementation note (2026-12-07, same day):** all three rows are closed by
> `T-20261207-002`. `scripts/fleet-visibility-check.ts` performs the comparison and
> emits the SEV1 / policy-drift / enumeration-shortfall verdicts, and STEP 0b of
> the runner (`runner-v8.snapshot.txt` + `prompts.manifest.json`) invokes it
> before the merge sweeps. The table above is kept as the measured pre-landing
> state the design was written against.

**The split itself is in force.** Measured on 2026-12-07 with
`gh repo view <owner>/<repo> --json visibility` for all 16 members: the live
organisation matches the policy table exactly, six public and ten private. The
policy is a real, applied decision that lost its paper trail, not a proposal.

## 2. The whitelist as measured today (2026-12-07)

Membership is derived through `scripts/lib/fleet.ts`: every `Projects/co-*`
directory minus the entries in `docs/fleet-membership.json` `excluded[]`, and minus
any directory whose `.git` is a FILE — a linked git worktree or submodule checkout
is never an independent project (`2026-12-07-fleet-worktree-exclusion-design`,
`T-20261207-020`; the skip is reported, not silent). On
2026-12-07 the workspace holds 17 `co-*` directories; `co-abap-plugin` is the
excluded one, which leaves 16 members. The other three exclusions
(`co-deck-worktrees`, `co-newbiz-worktrees`, `co-utility`) name directories that
are absent, so they change nothing today and protect against a later recreation.

### Public whitelist (6)

| Repository | Classification | Live visibility 2026-12-07 |
|---|---|---|
| `co-abap` | Public | public |
| `co-export` | Public | public |
| `co-game` | Public | public |
| `co-hr` | Public | public |
| `co-news` | Public | public |
| `co-safety` | Public | public |

### Private set (10)

| Repository | Classification | Live visibility 2026-12-07 |
|---|---|---|
| `co-architect` | Private | private |
| `co-consult` | Private | private |
| `co-deck` | Private | private |
| `co-design` | Private | private |
| `co-develop` | Private | private |
| `co-learning` | Private | private |
| `co-newbiz` | Private | private |
| `co-price` | Private | private |
| `co-security` | Private | private |
| `co-work` | Private | private |

Mismatches between the two columns: **0**. The baseline is clean. What is missing
is the mechanism that would say so tomorrow.

## 3. The gap (state at design time; closed by §4)

The policy defined the comparison but nothing performed it. Four consequences
followed.

1. **Drift is unbounded in time.** A repository flipped to public by accident, by
   a provider-side default, or by a person who did not read the policy stays
   public until someone happens to look. The document's claim of a nightly check
   actively suppresses looking.
2. **The table rots silently.** A classification table with no verifier reads as
   current. After the first undetected change, the document is a historical
   snapshot wearing the label "authoritative baseline".
3. **The SEV1 rule has no trigger.** The policy calls a private-listed repository
   observed public an immediate SEV1 incident. Nothing observes, so nothing
   triggers.
4. **A new member has no default.** The policy enumerates 16 repositories. When a
   17th joins the fleet, nothing forces a classification, and nothing notices
   that the new repository is unclassified.

The contrast with the rest of the governance surface is stark. Ticket content has
a guard (ADR-0110), tracked artifacts have a content rule (ADR-0112), the skill
graph has a drift gate, and the template mirror has a parity gate. Repository
visibility — the decision with the largest blast radius of the four — has a
paragraph.

## 4. The check (implemented 2026-12-07)

This section specified a check that did not exist when the design was written.
It is now implemented as `scripts/fleet-visibility-check.ts` (`T-20261207-002`);
the subsections below describe the shipped behaviour and name any implementation
detail the specification left open.

### 4.1 What it compares

Three inputs, each with a single owner:

| Input | Source | Owner |
|---|---|---|
| Member set | `listFleetProjects()` in `scripts/lib/fleet.ts` (sole derivation path) | `docs/fleet-membership.json` |
| Expected classification | the markdown tables in `docs/governance/fleet-visibility-policy.md` | the policy document |
| Observed visibility | `gh repo view <owner>/<name> --json visibility` per member | the provider |

The check is a three-way join, not a two-way one. Comparing policy with reality
misses a member that is absent from the policy; comparing policy with membership
misses a repository that changed visibility. All three must agree.

The policy document is parsed, not duplicated. A second copy of the whitelist in
code would drift from the document it claims to enforce, and the check would
then verify itself.

### 4.2 Where it runs

- **Nightly (implemented)**: STEP 0b of the unified 03:00 batch runner
  (ADR-0105), placed before the merge sweeps so a drifted repository is reported
  before the runner does anything else. The step runs
  `bun scripts/fleet-visibility-check.ts --json`; its definition lives in the
  runner prompt, and the prompt snapshot (`runner-v8.snapshot.txt`) plus
  `prompts.manifest.json` were updated in the same change set (ADR-0105's
  prompt-integrity invariant). `scripts/fleet-visibility-check.ts` was added to
  `docs/runner-exec-allowlist.json` in the same change set, as the exec-closure
  check requires.
- **On demand (implemented)**: from the workspace root, as a plain script
  invocation, for the owner or any agent to run before a publication decision.
  `--root <path>` points the check at another checkout; `--json` is the runner
  contract.
- **Never in CI for variant projects.** The check is L0-only: a variant project
  has no fleet to classify, and `docs/fleet-membership.json` is never propagated.

The check reads and reports. It does not change visibility. Containment is an
owner decision with an incident record (ADR-0113 clause 3); a check that flips
repositories would erase the evidence that a flip was needed.

### 4.3 What it does on drift

| Condition | Verdict | Action |
|---|---|---|
| Classified Private, observed public | **SEV1** | Stop the run. Print the repository id and the observation time. Notify the owner in chat. Hold for the owner's containment decision. |
| Classified Public, observed private | **Policy drift** | Report the repository id. Reconcile against the latest owner directive. Never flip to public. |
| Classified set and member set agree, all probes agree | **Clean** | Report `N public / M private`, exit 0. |

Silence is not a verdict. A run that reports nothing has not run.

Exit-code mapping shipped: `0` clean, `1` DRIFT (SEV1 or policy drift), `2`
ENUMERATION SHORTFALL only, `3` both classes, `4` usage error. The two non-zero
classes stay distinct in the output and the summary line.

### 4.4 How it fails closed

Everything below is an error with a non-zero exit, never a clean result:

| Failure | Why it must fail closed |
|---|---|
| A probe fails, times out, or returns a value outside `public`/`private` | "Unknown" reported as "clean" is the exact bug the policy's false claim already produced |
| A classification row is missing, unparsed, or duplicated | An unreadable row could hide a private repository from the comparison |
| A classification row names an id that is not a fleet member | A stale row silently reduces coverage |
| A fleet member has no classification row | A new member would default to nothing |
| The member set differs from the expected enumeration (for example, a project is not cloned locally) | `scripts/lib/fleet.ts` derives membership from local directories. A member missing from disk would be skipped silently, which is how a coverage hole looks identical to a clean run |
| The policy document cannot be read or its tables do not parse | A parse failure must not degrade to "no rows, no mismatches" |

Implementation note: because the derived member set cannot see a directory that
does not exist, a member missing from disk is detected through the policy side —
a classified id with no derived member is reported as `row-without-member`
(enumeration shortfall), which is the design's AC-6 shape. A malformed
`docs/fleet-membership.json` is likewise an enumeration shortfall.

Verdict mapping, exit codes, and the enumeration shortfall rule are pinned by
unit tests (`tests/unit/fleet-visibility-check.test.ts`) with an injected probe,
so the suite needs no network access.

### 4.5 Design decisions and their reasons

1. **Parse the policy document rather than generate a machine-readable copy.**
   Rejected alternative: a `docs/fleet-visibility.json` SSOT with the markdown
   generated from it. It would be cleaner mechanically, but it moves the policy
   of record out of the document a human reads and reviews, and it adds a second
   artifact that can drift from the first. The tables are small and stable; a
   strict parser over two fixed headings is enough.
2. **Derive membership from `fleet.ts`.** A raw `Projects/co-*` glob in the check
   would be the second derivation of fleet membership, which
   `tests/unit/fleet-iteration-routing.test.ts` forbids and which the exclusion
   list exists to prevent.
3. **Read-only, with a separate containment decision.** See §4.2.
4. **L0-only, not delivered to templates.** The same reasoning as
   `docs/fleet-membership.json`: a variant project has no fleet to classify.

## 5. Acceptance criteria — all met (2026-12-07)

- **AC-1** A live run on 2026-12-07 state reports 6 public / 10 private across 16
  members and exits 0. **Met** — live run: `fleet-visibility: CLEAN — 16 members,
  6 public / 10 private, 0 drift (0 SEV1), 0 enumeration shortfall (exit 0)`.
- **AC-2** A fixture in which one Private-classified id is observed public exits
  non-zero, prints the SEV1 verdict with the repository id and observation time,
  and takes no other action. **Met** — `VC-T2`.
- **AC-3** A fixture in which one Public-classified id is observed private exits
  non-zero with the policy-drift verdict and performs no flip. **Met** — `VC-T3`.
- **AC-4** A fixture with an unprobeable member exits non-zero and reports
  `unknown` for that member; it does not report the run as clean. **Met** —
  `VC-T4`, `CLI-T2`.
- **AC-5** A fixture with a classification row for a non-member, and a fixture
  with a member that has no row, each exit non-zero with a distinct message.
  **Met** — `VC-T5`, `VC-T6`.
- **AC-6** A fixture with a member present in the classification but absent from
  the derived member set (enumeration shortfall, not a mismatch) exits non-zero.
  **Met** — `VC-T6`.
- **AC-7** Unit tests cover the comparison and verdict mapping with an injected
  probe and no network access. **Met** — `tests/unit/fleet-visibility-check.test.ts`.
- **AC-8** The script is registered in `scripts/SCRIPTS.md` with its L0/L1
  delivery scope declared, and `bun scripts/verify-scripts.ts --verify` passes.
  **Met** — registered L0-only.
- **AC-9** The runner prompt, its snapshot, and `prompts.manifest.json` are
  updated in the same change set that wires the step; the prompt-integrity
  verifier reports a match. **Met in the repository** — `runner-v8.snapshot.txt`
  and the manifest sha256 landed together. The LIVE store text is updated to v8
  by the PM after the merge, so the verifier reports `unratified-live-edit`
  between this landing and that update, as at every prior version bump.
- **AC-10** The policy document's "Enforcement & Drift Detection" section is
  updated from "not implemented" to "implemented" in the same change set, with
  the script path named. **Met.**

## 6. Registration status

The policy half of this design is in force. The owner directive of 2026-12-01 is
recorded, the policy document exists, and the live organisation matches it on all
16 repositories.

The enforcement half shipped on 2026-12-07 (`T-20261207-002`):
`scripts/fleet-visibility-check.ts` implements §4, the runner carries STEP 0b in
`runner-v8.snapshot.txt`, and the policy document's enforcement section names
what now runs and on what cadence. The design is registered `implemented`, and
both halves are now true statements about running code.

## 7. Out of scope

- ~~Implementing the check. That is `T-20261207-002`.~~ Closed — the check landed
  2026-12-07 (`scripts/fleet-visibility-check.ts`). Changes to the check are
  ordinary script maintenance under the same design.
- Any change to the six/ten split. The split is an owner decision, taken
  2026-12-01, and is not reopened here.
- Remediation specifics for any repository. They live in the private record under
  ADR-0112 and are not restated in this design.
- Git history rewrites or provider-side purges. Owner decisions, tracked
  elsewhere.

## 8. Platform Impact

| Platform | Impact | Files Affected |
|---|---|---|
| Claude Code | None — the ADR, the design, and the corrected policy are read by every platform through the governance documents; no CLAUDE.md surface describes repository visibility | N/A |
| Antigravity (GEMINI.md) | None — same reasoning; the rule binds agents through `docs/governance/`, not through a platform file | N/A |
| templates/common | None — L0-only. Fleet membership and classification are workspace-root concerns, and `docs/fleet-membership.json` is never propagated | N/A |

Justification for the three "None" verdicts: this design adds a decision record,
corrects a false enforcement claim, and is implemented by one L0 script. It
creates no agent instruction, no template content, and no scaffolded behavior.
The check specified in §4 is L0-only by design, because no variant project has a
fleet to classify.

## 9. References

- ADR: `docs/adr/0113-fleet-repository-visibility-never-public-by-default.md`
- Policy of record: `docs/governance/fleet-visibility-policy.md`
- Ticket: `T-20261207-002`
- Fleet membership: `docs/fleet-membership.json`,
  `docs/designs/2026-11-07-fleet-membership-ssot-design.md`,
  `scripts/lib/fleet.ts`
- Owner directive: `.pipeline-state/logs/unified-2026-12-01.log`
  (`VISIBILITY POLICY FINALIZED`); policy document commit b6431d290
- Same family: ADR-0110, ADR-0112,
  `docs/constitution/09-operations-workflow.md` §9.10
- Runner integration: ADR-0105, `prompts.manifest.json`,
  `scripts/verify-prompt-integrity.ts`
