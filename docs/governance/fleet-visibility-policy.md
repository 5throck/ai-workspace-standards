# Fleet Visibility Policy

**Status**: Active (Policy of Record)
**Effective Date**: 2026-12-01
**Authority**: Owner directive finalized 2026-12-01
**Scope**: L0-only — applies to the 16 template-fleet repositories (`5throck/co-*`) defined by `docs/fleet-membership.json`

## Overview

This document is the authoritative visibility policy for the 16 template-fleet repositories. It establishes the 6-repository public whitelist and the 10-repository private set following the 2026-12-01 fleet exposure sweep and post-public audit, and defines the governance rules for visibility transitions, remediation prerequisites, and nightly drift verification.

> **Relationship to `docs/fleet-membership.json`**: `docs/fleet-membership.json` uses an exclusion-only schema (`{ version, excluded[] }`) consumed by `scripts/lib/fleet.ts` to derive the 16 active fleet members from `Projects/co-*`. Per-repository visibility classifications live here rather than in `docs/fleet-membership.json`.

---

## Policy Table (Baseline: 2026-12-01)

### Public Whitelist (6 Repositories)

Template-variant repositories verified clean in the 2026-12-01 fleet exposure sweep, carrying zero keys, databases, or client artifacts.

| Repository | Visibility | Evidence / Basis (2026-12-01) |
|------------|------------|-------------------------------|
| `co-abap` | **Public** | Clean template-variant repository in 2026-12-01 sweep; zero keys, databases, or client artifacts. |
| `co-export` | **Public** | Clean template-variant repository in 2026-12-01 sweep; zero keys, databases, or client artifacts. |
| `co-game` | **Public** | Clean template-variant repository in 2026-12-01 sweep; zero keys, databases, or client artifacts. |
| `co-hr` | **Public** | Clean template-variant repository in 2026-12-01 sweep; zero keys, databases, or client artifacts. |
| `co-news` | **Public** | Clean template-variant repository in 2026-12-01 sweep; zero keys, databases, or client artifacts. |
| `co-safety` | **Public** | Clean template-variant repository in 2026-12-01 sweep; zero keys, databases, or client artifacts. |

### Private Repositories (10 Repositories)

Repositories designated private by the 2026-12-01 owner directive due to client deliverables, sensitive operational catalogs, production key paths, or historical database/PII remediation.

| Repository | Visibility | Evidence / Basis (2026-12-01) |
|------------|------------|-------------------------------|
| `co-architect` | **Private** | Real client CAD files and architectural elevations. |
| `co-consult` | **Private** | Real client market-research deliverables. |
| `co-deck` | **Private** | Real client presentation decks across three client engagements (names withheld — private-repo scope). |
| `co-design` | **Private** | Transitioned to private on 2026-12-01 per owner directive. |
| `co-develop` | **Private** | Historical SQLite DB with PII purged via `git-filter-repo` on 2026-12-01; stays private per owner directive. |
| `co-learning` | **Private** | Production application and key paths. |
| `co-newbiz` | **Private** | Client-data SQLite DB purged via `git-filter-repo` on 2026-12-01; held private until GitHub Support object/PR-ref purge completes. |
| `co-price` | **Private** | Historical `prisma/dev.db` purged via `git-filter-repo` on 2026-12-01; stays private per owner directive. |
| `co-security` | **Private** | Fleet vulnerability catalogs and client engagement materials; flipped private on 2026-12-01. |
| `co-work` | **Private** | Client deliverables tracked by owner directive in private repository (deliverables purged from reachable history on 2026-12-01). |

---

## Governance Rules

1. **Explicit owner decision for every public transition**: Transitioning any repository to public requires an explicit per-repository owner decision recorded in the nightly run log (`.pipeline-state/logs/unified-YYYY-MM-DD.log`) and reflected by updating this policy document in the workspace root.
2. **Never-public default for the 10 private repositories**: The 10 repositories listed under Private Repositories above MUST remain private unless explicit owner approval is granted. Automated tooling, sweeps, and specialist agents MUST NOT change repository visibility to public.
3. **Prior content remediation required before re-publishing remediated repositories**: Any future owner-approved transition of `co-security`, `co-develop`, or `co-price` back to public requires prior content remediation verification:
   - `co-security`: Must retain the 5-file HIGH-exposure document removal recipe established in `5throck/co-security` PR #161 and pass a clean exposure audit against HEAD and history.
   - `co-develop` and `co-price`: Rewritten git history must remain purged of database/PII blobs, and GitHub Support server-side garbage collection of unreachable objects and cached `refs/pull/*` refs must be completed before public exposure.
   - `co-newbiz`: Mandatory private hold until GitHub Support server-side purge of unreachable DB objects and `refs/pull/*` completes, in addition to explicit owner approval.
4. **New client work lands only in private repositories**: All client deliverables, client datasets, engagement reports, and production credentials/key paths MUST be stored exclusively in private repositories. Public whitelist repositories are strictly restricted to sanitized template-variant content.

---

## Enforcement & Drift Detection

- **Nightly verification**: Fleet repository visibility is verified during the nightly exposure sweep. The 2026-12-01 table in this document serves as the authoritative baseline.
- **Drift check**: Visibility drift is defined as any mismatch between a repository's live GitHub visibility setting (`public` vs `private`) and its classification in this file:
  - A repository listed as **Private** observed as `public` on GitHub is an immediate security incident (SEV1) requiring immediate private flip and exposure triage.
  - A repository listed as **Public** observed as `private` is a policy drift finding to be reconciled in the nightly log against the latest owner directive.
- **CI operational implication**: Public whitelist repositories run real GitHub Actions CI unconditionally (private-minute billing-wall exceptions never apply to public repositories).

---

## Evidence Pointers

- **2026-12-01 Fleet Exposure Sweep & Owner Directive**: `.pipeline-state/logs/unified-2026-12-01.log` (local gitignored run log — sections `VISIBILITY SURVEY`, `VISIBILITY POLICY FINALIZED`, and `[2026-12-01 history-scrub]` entries for `co-work`, `co-newbiz`, `co-develop`, and `co-price`).
- **Post-Public Audit & `co-security` Audit-2 Remediation Recipe**: `5throck/co-security` PR #161 (`chore(security): remove 5 HIGH-exposure documents from HEAD (owner directive)`).
- **Fleet Membership SSOT**: `docs/fleet-membership.json` and `docs/designs/2026-11-07-fleet-membership-ssot-design.md`.
