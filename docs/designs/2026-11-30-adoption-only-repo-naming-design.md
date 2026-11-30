---
lang: ko
lang_reason: source-material
---

# Adoption-Only Repo Naming — Design

- **Spec id**: `2026-11-30-adoption-only-repo-naming`
- **Date**: 2026-11-30
- **Status**: implemented (registered in-train: draft → approved → implemented)
- **Lang note**: ko exception is source-material — §1.3 quotes the owner ruling verbatim; body otherwise English
- **Author**: automation-engineer + architect (PM-dispatched, Design Gate Row 0)
- **Related**: ADR-0107 (`docs/adr/0107-adoption-only-repo-naming.md`), DEC-20261107-01
  (adoption-only projects excluded from fleet identity), design
  `2026-11-07-fleet-membership-ssot-design` (membership SSOT — referenced, not restated),
  design `2026-11-21-co-utility-dedup-and-adoption-role-design` (adoption-only role; §2.2
  `consumption` flag, §5.7 worktree-mirror)

## 1. Incident timeline (2026-11-29/30)

1. **Baseline.** `Projects/co-utility` is an adoption-only variant
   (`variant.json` → `consumption: "adoption-only"`), excluded from the fleet per
   DEC-20261107-01 (`docs/fleet-membership.json`, entry decided 2026-11-25). Its project
   side is the out-of-tree QuickDL adoption site with GitHub origin `5throck/QuickDL`.
2. **2026-11-29 — the rename.** The GitHub repository was renamed
   `5throck/QuickDL` → `5throck/co-utility`, treating the workspace-internal variant id as
   a public repository name.
3. **2026-11-30 — the revert and the ruling.** The owner reverted the repository to
   `QuickDL` and ruled: "co-utility는 범용으로 variant화하는데에만 사용되는 명칭이라 개별
   프로젝트의 repo명을 변경하면 안됨" — the co-utility name exists only to variant-ize
   general-purpose projects and must never change an individual project's repository name.
   QuickDL remains the product name the repo carries; the co-utility id lives in
   `template-version.txt`, `variant.json`, and fleet tooling only.

## 2. Ruling (owner decision, 2026-11-29/30)

- **Adoption-only projects** — ones variant-ized (brought under the workspace
  template/tooling harness) for general-purpose purposes only — **keep their existing
  GitHub repository names**.
- The **`co-*` id is a workspace-INTERNAL template-ization identifier**: it must never
  become a public repository name, product branding, or any external-facing label.
- **Fleet template-derived members** (the 16 non-excluded entries behind
  `docs/fleet-membership.json`) are the opposite: their repositories carry their `co-*` id
  as identity.

## 3. Surfaces codified

| Surface | Change |
|---|---|
| `docs/adr/0107-adoption-only-repo-naming.md` | Context (the QuickDL rename/revert incident), decision (adoption-only repos keep product names; `co-*` never external), consequences (fleet tooling must not derive repo names from co-ids for excluded projects; the incident is the record of record). |
| `CONSTITUTION.md` §10 | New subsection **"Adoption-Only Projects and Repository Naming"** directly after the `Template Variant` definition — one paragraph stating both naming roles. |
| `docs/fleet-membership.json` | `_comment` gains one sentence codifying the naming rule; the `co-utility` exclusion reason is **extended, not replaced** (the existing adjudication note stays) with: "repo keeps its product name (QuickDL) — co-\* id is template-ization-internal only (ADR-0107)". |

**Non-goals**: no script changes — `adopt-project` / `project-to-variant` never rename
repositories today, so enforcement is textual (ADR-0107 §Consequences); the
fleet-membership SSOT design is referenced, not restated; no propagation — CONSTITUTION.md
is L0 non-propagated and `docs/fleet-membership.json` is L0-only by its own `_comment`.

## 4. Verification

- Spec registered and status walked draft → approved → implemented via
  `bun scripts/spec-register.ts` (`docs/specs/registry.json` + `docs/specs/entries/`).
- Root battery `bun scripts/audit.ts` green (tracked governance files changed).
- `bun scripts/verify-readme-sync.ts` and `bun scripts/validate-templates.ts` green.
- `docs/fleet-membership.json` stays valid JSON; `bun scripts/fleet-list.ts --json` still
  reports 4 exclusions (fleet count derives from the live `Projects/` tree, unaffected).
- PR rides the dev-sync full pipeline; merged only after real CI passes 4/4.

## 5. Amendment record (2026-11-30)

ADR-0107 Amendment 1 (same day, "Multi-Repo Adoption Model") codifies the owner's
follow-up clarification: an adoption-only variant may be adopted by MULTIPLE product
repositories — QuickDL (`5throck/QuickDL`) is the first adopter. Adopters keep their
product repo names and are tracked per-repo (QuickDL's adoption state lives in the
QuickDL repo, not in a per-variant fleet slot); deleting an adopter's local clone affects
only that adopter, and re-cloning restores it from the product repo remote. See the
"Multi-Repo Adoption Model" section of the ADR.
