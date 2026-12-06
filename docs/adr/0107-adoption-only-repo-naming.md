---
status: Accepted
date: 2026-11-30
author: automation-engineer
lang: ko
lang_reason: source-material
---

# ADR-0107: Adoption-Only Repositories Keep Their Product Repo Names — `co-*` Ids Are Template-ization-Internal

## Context

The workspace's variant ids (`co-*`) serve two opposite naming roles, and on 2026-11-29/30
they collided for the first time.

**Incident (2026-11-29/30).** `Projects/co-utility` is an adoption-only variant (design
`2026-11-21-co-utility-dedup-and-adoption-role-design`; `variant.json` declares
`consumption: "adoption-only"`) excluded from fleet membership per DEC-20261107-01
(`docs/fleet-membership.json`, entry decided 2026-11-25). Its project side is the
out-of-tree QuickDL adoption site with GitHub origin `5throck/QuickDL`. On 2026-11-29 the
repository was renamed `5throck/QuickDL` → `5throck/co-utility`; on 2026-11-30 the owner
reverted it to `QuickDL` with the ruling:
<!-- validate-md-language:allowlist-begin reason="verbatim quoted owner ruling (source material) recorded as evidence — the Korean is the quotation, not document prose; the rest of this document is validated as English" -->
*"co-utility는 범용으로 variant화하는데에만
사용되는 명칭이라 개별 프로젝트의 repo명을 변경하면 안됨"*
<!-- validate-md-language:allowlist-end -->
— the co-utility name exists
only to variant-ize general-purpose projects and must never change an individual project's
repository name. QuickDL remains the product name the repository carries; the `co-utility`
id lives in `template-version.txt`, `variant.json`, and fleet tooling only.

**The two roles.** Fleet template-derived members — the 16 non-excluded projects behind
`docs/fleet-membership.json` (membership SSOT design
`2026-11-07-fleet-membership-ssot-design`) — are named *after* their variant: a repository
such as `5throck/co-develop` carries the `co-develop` id as its identity. Adoption-only
projects are the opposite: they are variant-ized (brought under the workspace
template/tooling harness) for general-purpose purposes only, and their `co-*` id is a
workspace-internal handle. Nothing in the workspace recorded this distinction before this
ADR, so humans and tooling could reasonably derive a repository name from the id — which is
exactly what happened.

## Decision

1. **Adoption-only projects keep their existing GitHub repository names.** A `co-*` id
   acquired through adoption (`consumption: "adoption-only"`) must never become a public
   repository name, product branding, or any external-facing label of the adopted project.
   The product name stays.
2. **`co-*` is template-ization-internal for adoption-only projects.** It lives in
   `template-version.txt`, `variant.json`, and fleet tooling (`docs/fleet-membership.json`,
   `scripts/lib/fleet.ts`) — nowhere user- or public-facing.
3. **Fleet members are unaffected.** Template-derived members keep `co-*` as their
   repository identity; this decision changes nothing for the 16.
4. **Tooling consequence.** Fleet-membership tooling and any repository-name derivation
   must not map excluded (adoption-only) projects' co-ids onto repository names.
   `docs/fleet-membership.json` carries the naming rule in its `_comment` and in the
   `co-utility` exclusion reason.
5. **CONSTITUTION.md** records the rule under the variant-identity terminology (§10,
   "Adoption-Only Projects and Repository Naming") so every surface reads the same rule.

The 2026-11-29/30 rename-and-revert is the recorded incident of record for this decision.

## Consequences

- **Positive.** Product identity (QuickDL) survives adoption; the internal id can no longer
  be confused with an external name; the two naming roles are written down where humans and
  agents look first (CONSTITUTION terminology, ADR, membership SSOT).
- **Costs / limits.** One more naming rule to honor when wiring adoption flows
  (`adopt-project`, `project-to-variant`) — neither script renames repositories today, so
  this ADR ships documentation and registry text only; enforcement is textual until a
  renaming surface exists.
- **Follow-ups.** Any future script that derives or prints repository URLs from co-ids must
  consult membership status and keep excluded projects on their product names — failing
  that is a ticketable defect. The incident timeline and verification live in design
  `2026-11-30-adoption-only-repo-naming`.

## Amendment 1 (2026-11-30): Multi-Repo Adoption Model

Owner clarification (2026-11-30): an adoption-only template variant is not bound to a
single adopting repository — one variant (e.g. `co-utility`) can be adopted by MULTIPLE
product repositories. QuickDL (`5throck/QuickDL`) is the first and current adopter; this
amendment codifies that model. The Accepted content above is unchanged — the points below
extend it.

1. **Multi-repo adoption.** The template variant lives in `templates/<variant>/` as a
   workspace-internal asset. Each adopting product repository keeps its own product repo
   name (Decision 1 above) and carries its own adopted harness at its own pace —
   adoption state is per-repo, not per-variant.
2. **Fleet tooling keys on the variant; adopters key on their own names.** Fleet tooling
   (`fleet-list`, membership, promotion) keys on the `co-*` id for the TEMPLATE. Adopting
   product repositories are identified by their own names and tracked per-repo — e.g.
   QuickDL's adoption state is recorded in the QuickDL repo, not in a per-variant fleet
   slot (Decision 2's "fleet tooling only" scoping of the `co-*` id is unchanged).
3. **Adopter independence.** Deleting an adopter's local clone does not affect the
   template or any other adopter; re-cloning restores it from the product repo remote.
   The template and each adopter's harness evolve independently.
