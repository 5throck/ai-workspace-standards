---
status: Accepted
date: 2026-12-09
author: architect
owner: PM
implements:
  - scripts/validate-variant-readiness.ts
verified_by:
  - tests/unit/validate-variant-readiness.test.ts
approval: owner-approved design 2026-12-09 (design 2026-12-09-adr-implementation-readiness-gate-design)
---

# ADR-0117: A Stable Template's Accepted ADRs Must Carry Resolvable Implementation Evidence

## Context

`status: "stable"` is the workspace's strongest template claim. ADR-0099 Amendment 1 gave it an operational
definition (R1–R11, plus a conditional service section S1–S8 over the same report), and `validate-templates.ts`
RDG-01 gates a stable transition on that recorded report.

That definition never reads the template's decision records. `verify-adr-governance.ts` validates that an Accepted
ADR is *linked* from a governance doc, that its status is in the legal vocabulary, and that a Superseded ADR names a
resolvable successor — it never asks whether the decision exists in code. The result is a gap of the worst kind for a
governance claim: a beta template can promote to stable carrying an Accepted ADR whose implementation never shipped,
or shipped and later disappeared, and every gate stays green.

This is not hypothetical. On the landing tree, `templates/co-architect/docs/adr` holds 22 ADRs, twelve of which name
no path that resolves inside the template, and `templates/co-price/docs/adr/0003` records a decision with no
implementation reference at all. Neither template is stable today, so the gap is visible rather than load-bearing —
but nothing would have stopped either promotion.

## Decision

1. **Readiness includes implementation.** A stable template's accepted ADRs must carry resolvable implementation
   evidence. Readiness (`validate-variant-readiness.ts`) gains criterion **R12 `adr-implementation`**, evaluated in
   the same report as R1–R11 and therefore in the same RDG-01 gate. No second checker is introduced.

2. **Scope is the accepted corpus.** R12 reads `templates/<variant>/docs/adr/*.md` and, where present,
   `docs/_meta/adr/*.md`. An ADR in a status that asserts a decision is in force (Accepted, Decided, Adopted,
   Approved, Implemented, Ratified, Active) is in scope. Proposed, Draft, Superseded, Deprecated, Withdrawn,
   Rejected and Retired are skipped, as is any status this gate does not own — with the skipped statuses named in
   the evidence so the omission is never silent.

3. **Evidence is declarative and resolved.** An in-scope ADR is implemented when a path it declares resolves —
   frontmatter `implements:` / `verified_by:`, or paths inside a non-empty `## Implementation` / `## Verification`
   section — or, failing that, when at least one backticked repo-relative path in its body resolves. Paths are
   resolved against the variant template root first and the workspace root second, so an ADR may point at delivered
   template code or at the shared scripts it relies on. Zero resolvable references is a FAIL; declared references
   that do not resolve is a WARN.

4. **The gate is dated, not retroactive.** `ADR_IMPLEMENTATION_AMENDMENT_DATE` (2026-12-09) bounds the FAIL posture,
   exactly as `READINESS_AMENDMENT_DATE` does: a stable transition on/after that date must pass R12, while a template
   already stable before it soaks at WARN. A new fourth readiness status `WARN` carries the soak — printed and
   counted, never entering `counts.fail`, so it can never gate a template it was not meant to gate.

5. **The convention is published where ADRs are written.** `docs/adr/README.md` documents `implements:` /
   `verified_by:` and the Implementation/Verification sections; the template seed
   `templates/common/docs/_examples/adr/0001-example-decision.md` demonstrates them, so every scaffolded project
   inherits a checkable ADR shape; `skills/promote-variant` names R12 in the beta → stable checklist.

## Consequences

- A green stable-transition gate now means the template's decisions are implemented, not only documented. The
  invariant is stated once (`evaluateReadinessGate` + R12) and consumed by both the readiness command and
  `validate-templates` RDG-01.
- Authors of an accepted ADR gain a small obligation: name the implementation. The fallback heuristic means an ADR
  that links one real file still passes without frontmatter, so the obligation is not a formatting tax.
- The two beta templates that fail R12 today are reported, not broken: beta never gates, and `--require-ready` now
  surfaces their gap at promotion time instead of after it.
- Existing stable templates do not regress: the six recorded readiness reports predate R12, and RDG-01 keeps gating
  them on their recorded counts. Their next re-record will include R12 honestly.
- An implementation that is deleted later breaks R12 at the next readiness record — the freshness rule already
  forces a re-record after any transition, so the claim cannot silently rot behind a stale report.

## Platform Impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | None — validator, docs and skill prose only; no Claude-specific surface | N/A |
| Antigravity (GEMINI.md) | None — no Gemini-specific surface reads ADRs or the readiness report; the promotion skill text is shared | N/A |
| templates/common | Changed — R12 lives in the L0+L1 `validate-variant-readiness.ts`, and the ADR seed gains the convention | 1 L1 script, 1 L1 doc seed |
