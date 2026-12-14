# Fleet Visibility Policy

**Status**: Active (Policy of Record) — the rule is in force and the drift check it describes is implemented (`scripts/fleet-visibility-check.ts`, `T-20261207-002`), running nightly as STEP 0b of the 03:00 batch runner
**Effective Date**: 2026-12-01
**Authority**: Owner directive finalized 2026-12-01
**Scope**: L0-only — applies to the 16 template-fleet repositories (`5throck/co-*`) defined by `docs/fleet-membership.json`
**Decision Record**: [ADR-0113](../adr/0113-fleet-repository-visibility-never-public-by-default.md) (Accepted); design [`2026-12-07-fleet-visibility-policy-design`](../designs/2026-12-07-fleet-visibility-policy-design.md)

## Overview

This document is the authoritative visibility policy for the 16 template-fleet repositories. It establishes the 8-repository public whitelist and the 8-repository private set following the 2026-12-01 fleet exposure sweep and post-public audit, and defines the governance rules for visibility transitions, remediation prerequisites, and the visibility drift rule. The drift check that verifies the tables nightly is implemented and named in [Enforcement & Drift Detection](#enforcement--drift-detection).

> **Relationship to `docs/fleet-membership.json`**: `docs/fleet-membership.json` uses an exclusion-only schema (`{ version, excluded[] }`) consumed by `scripts/lib/fleet.ts` to derive the 16 active fleet members from `Projects/co-*`. Derivation is structural on two levels: a directory whose `.git` is a FILE is a linked git worktree (or a submodule checkout) of another repository, never an independent project, so it is skipped and reported by `fleet-list.ts` instead of counted (design `2026-12-07-fleet-worktree-exclusion-design`, `T-20261207-020`). Per-repository visibility classifications live here rather than in `docs/fleet-membership.json`.

---

## Policy Table (Baseline: 2026-12-01)

### Public Whitelist (8 Repositories)

Template-variant repositories verified clean in the 2026-12-01 fleet exposure sweep, carrying zero keys, databases, or client artifacts.

| Repository | Visibility | Evidence / Basis (2026-12-01) |
|------------|------------|-------------------------------|
| `co-abap` | **Public** | Clean template-variant repository in 2026-12-01 sweep; zero keys, databases, or client artifacts. |
| `co-export` | **Public** | Clean template-variant repository in 2026-12-01 sweep; zero keys, databases, or client artifacts. |
| `co-game` | **Public** | Clean template-variant repository in 2026-12-01 sweep; zero keys, databases, or client artifacts. |
| `co-hr` | **Public** | Clean template-variant repository in 2026-12-01 sweep; zero keys, databases, or client artifacts. |
| `co-newbiz` | **Public** | Owner-approved transition 2026-12-09; content remediation verified (no database or sensitive paths reachable from any ref) and provider-side purge confirmed. |
| `co-news` | **Public** | Clean template-variant repository in 2026-12-01 sweep; zero keys, databases, or client artifacts. |
| `co-price` | **Public** | Owner-approved transition 2026-12-14; content remediation verified (no database or sensitive paths reachable from any ref) and provider-side purge confirmed. |
| `co-safety` | **Public** | Clean template-variant repository in 2026-12-01 sweep; zero keys, databases, or client artifacts. |

### Private Repositories (8 Repositories)

Repositories designated private by the 2026-12-01 owner directive due to client deliverables, sensitive operational catalogs, production key paths, or historical sensitive-data remediation.

| Repository | Visibility | Evidence / Basis (2026-12-01) |
|------------|------------|-------------------------------|
| `co-architect` | **Private** | Owner-designated private scope; basis held in the private record (`PRIV-20261206-01`). |
| `co-consult` | **Private** | Owner-designated private scope; basis held in the private record (`PRIV-20261206-01`). |
| `co-deck` | **Private** | Owner-designated private scope; basis held in the private record (`PRIV-20261206-01`). |
| `co-design` | **Private** | Owner-designated private scope; basis held in the private record (`PRIV-20261206-01`). |
| `co-develop` | **Private** | Owner-designated private scope; basis held in the private record (`PRIV-20261206-01`). |
| `co-learning` | **Private** | Owner-designated private scope; basis held in the private record (`PRIV-20261206-01`). |
| `co-security` | **Private** | Owner-designated private scope; basis held in the private record (`PRIV-20261206-01`). |
| `co-work` | **Private** | Owner-designated private scope; basis held in the private record (`PRIV-20261206-01`). |

---

## Governance Rules

1. **Explicit owner decision for every public transition**: Transitioning any repository to public requires an explicit per-repository owner decision recorded in the private record with a `PRIV-YYYYMMDD-NN` pointer ([ADR-0112](../adr/0112-security-sensitive-work-off-repository.md)), reflected by updating this policy document in the same pull request, and summarised generically in the nightly run log (`.pipeline-state/logs/unified-YYYY-MM-DD.log`). The private record is the audit trail; the run log is a secondary, local record.
2. **Never-public default for the 8 private repositories**: The 8 repositories listed under Private Repositories above MUST remain private unless explicit owner approval is granted. Automated tooling, sweeps, and specialist agents MUST NOT change repository visibility to public.
3. **Prior content remediation required before re-publishing remediated repositories**: Any repository that underwent content remediation must pass a clean exposure audit against HEAD, full history, and cached refs before an owner-approved public transition. Where a server-side purge of unreachable objects is outstanding, the repository stays private until the provider confirms the purge. Repository-specific steps are held in the private record (`PRIV-20261206-01`); this policy does not restate them.
4. **New client work lands only in private repositories**: All client deliverables, client datasets, engagement reports, and production credentials/key paths MUST be stored exclusively in private repositories. Public whitelist repositories are strictly restricted to sanitized template-variant content.

---

## Pending Public Transitions (Security Hold)

One fleet repository is under an owner-approved remediation that is paused for security
reasons. This policy records no repository names, findings, or evidence for that work. The
decision and its verification are held in the owner's private record (`PRIV-20261206-01`) and in
the local nightly run log. Update this section only when a transition actually completes, and
then record at most the generic outcome.

---

## Enforcement & Drift Detection

**Automation status: implemented 2026-12-07.** `scripts/fleet-visibility-check.ts` (`T-20261207-002`) runs as **STEP 0b of the daily 03:00 batch runner** ([ADR-0105](../adr/0105-unified-batch-runner.md)), before the merge sweeps, and on demand from the workspace root (`bun scripts/fleet-visibility-check.ts`, `--json` for the runner). A non-zero exit stops the run. The check is read-only: it never changes a repository's visibility and never edits this document.

- **Drift rule (in force, machine-checked nightly)**: Visibility drift is any mismatch between a repository's live GitHub visibility setting (`public` vs `private`) and its classification in this file:
  - A repository listed as **Private** observed as `public` is an immediate security incident (SEV1): flip it to private, notify the owner, and record the exposure off-repository per [ADR-0112](../adr/0112-security-sensitive-work-off-repository.md). [ADR-0113](../adr/0113-fleet-repository-visibility-never-public-by-default.md) fixes the order of those steps — containment first, record alongside it, a tracked artifact carrying only the classification and an opaque pointer. The nightly check reports the SEV1 with the repository id and observation time and stops the run; containment stays a human decision.
  - A repository listed as **Public** observed as `private` is a policy drift finding to be reconciled against the latest owner directive. It is never flipped back to public on a check's own authority.
- **What runs nightly**: a read-only L0 check that joins three inputs — the derived fleet member set (`scripts/lib/fleet.ts`, the sole derivation path), the classification tables in this file (parsed, never duplicated in code), and each member's live visibility (`gh api repos/<owner>/<repo> --jq .visibility`) — and reports one of four outcomes:
  - **CLEAN** (exit 0): every member matches its classification; the summary states `N members, P public / Q private`.
  - **DRIFT** (exit 1): a mismatch. A Private-classified repository observed public is labelled SEV1 with the repository id and observation time; a Public-classified repository observed private is labelled policy drift.
  - **ENUMERATION SHORTFALL** (exit 2): the comparison is incomplete — a classified id that is not a derived member (for example a member not cloned under `Projects/`), a derived member with no classification row, a duplicate or unparsed row, an unreadable or unparseable document, or a probe/API error reported as `unknown`. This is never a clean result.
  - Both classes together exit 3.
- **How it fails closed**: an unprobeable member, a missing or unparsed classification row, a row naming a non-member, an unparseable document, or an enumeration shortfall is an error, never a clean result. The two non-zero classes are reported distinctly so the runner can tell "policy and reality disagree" from "the check could not finish".
- **Cadence and record**: nightly from the 03:00 runner (step in `docs/governance/automation-prompts/runner-v8.snapshot.txt`), plus on demand. The nightly verdict line appears in the daily report; a SEV1 is an owner notification, not a report entry alone. Specification and acceptance criteria: design [`2026-12-07-fleet-visibility-policy-design`](../designs/2026-12-07-fleet-visibility-policy-design.md) §4–§5; implementation: `scripts/fleet-visibility-check.ts`; ticket `T-20261207-002`.
- **CI operational implication**: Public whitelist repositories run real GitHub Actions CI unconditionally (private-minute billing-wall exceptions never apply to public repositories).

---

## Evidence Pointers

- **Decision record**: [ADR-0113](../adr/0113-fleet-repository-visibility-never-public-by-default.md) (the rule) and design [`2026-12-07-fleet-visibility-policy-design`](../designs/2026-12-07-fleet-visibility-policy-design.md) (measured baseline and the drift-check specification). Implementation of the check: `scripts/fleet-visibility-check.ts` (`T-20261207-002`), wired as STEP 0b of `docs/governance/automation-prompts/runner-v8.snapshot.txt`.
- **2026-12-01 Fleet Exposure Sweep & Owner Directive**: `.pipeline-state/logs/unified-2026-12-01.log` (local gitignored run log — sections `VISIBILITY SURVEY` and `VISIBILITY POLICY FINALIZED`; remediation specifics stay in the private record).
- **Post-public audit & remediation recipes**: held in the private record (`PRIV-20261206-01`).
- **Fleet Membership SSOT**: `docs/fleet-membership.json` and `docs/designs/2026-11-07-fleet-membership-ssot-design.md`.
