# Architecture Decision Records (ADRs)

An ADR records a decision and the evidence that it was implemented. This directory holds the workspace-root
decisions (`NNNN-slug.md`, status in frontmatter); variant templates keep their own corpus under
`templates/<variant>/docs/adr/`.

## Format

Every ADR carries Context → Decision → Consequences and a `## Platform Impact` table. The status is read from
frontmatter `status:` or a `**Status**:` line:

- **Accepted** / **Decided** — the decision is in force.
- **Proposed** / **Draft** — not decided yet.
- **Superseded** / **Deprecated** / **Retired** / **Rejected** — no longer in force.

## Machine-checkable implementation evidence (required for Accepted ADRs)

Template readiness criterion **R12 `adr-implementation`** (`scripts/validate-variant-readiness.ts`, ADR-0117) reads
every Accepted ADR under `templates/<variant>/docs/adr/` and `templates/<variant>/docs/_meta/adr/` and requires at
least one reference that resolves to a real file. Declare it with frontmatter:

```yaml
---
status: Accepted
implements:
  - scripts/validate-variant-readiness.ts
  - templates/common/docs/_examples/adr/0001-example-decision.md
verified_by:
  - tests/unit/validate-variant-readiness.test.ts
---
```

- `implements:` — repo-relative paths to the code, docs or configuration that carry the decision.
- `verified_by:` — repo-relative paths to the tests or evidence that verify it.

Paths resolve against the variant template root first, then the workspace root. A single value, an inline list
(`[a.ts, b.ts]`) and a `- item` block are all accepted.

The body is the fallback. A non-empty `## Implementation` or `## Verification` section counts as evidence, as does
any backticked repo-relative path that exists (e.g. `` `src/impl.ts` ``). Glob patterns, placeholders (`<name>`),
URLs and dotted prose (`dataclasses.replace`) are not treated as paths.

## What the check does with the result

| Situation | R12 |
|---|---|
| Every accepted ADR has a resolving reference | PASS |
| An accepted ADR declares paths and some do not exist | WARN |
| An accepted ADR has zero resolvable reference | FAIL (stable transitions on/after 2026-12-09) / WARN soak (already stable) |
| Only Proposed/Draft/Superseded ADRs | SKIP |
| No ADR files | SKIP |

A stable template cannot promote without passing R12 — see `skills/promote-variant` Step 7.5 and ADR-0117.

## Related

- `docs/adr/0117-adr-implementation-readiness-invariant.md` — the invariant this convention serves.
- `docs/designs/2026-12-09-adr-implementation-readiness-gate-design.md` — the R12 design.
- `docs/designs/2026-12-07-stable-operational-readiness-design.md` — the readiness layer R12 joins.
- `scripts/verify-adr-governance.ts` — linkage, status-vocabulary and supersession checks (a different question).
- `docs/adr/templates/variant-creation-template.md` — the variant-creation ADR template.
