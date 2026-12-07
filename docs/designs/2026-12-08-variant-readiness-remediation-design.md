# Variant readiness remediation — design

- **Date**: 2026-12-08
- **Status**: implemented
- **Ticket**: T-20261207-006 (delivery follow-up); readiness gate design `docs/designs/2026-12-07-stable-operational-readiness-design.md`
- **Source**: `bun scripts/validate-variant-readiness.ts --all` (v2.0.3, PR #2478) reported all 12 stable variants NOT-READY.
- **Related**: ADR-0099 (template migration admission policy, Amendment 1), ADR-0105 (protected paths), ADR-0074 (design gate)

## Problem

The stable-readiness gate introduced by ADR-0099 Amendment 1 evaluates eleven criteria per template. The first
full run over the fleet produced four distinct failure classes, only some of which are mechanical:

1. **R5 — delivery completeness (12/12 stable).** `scripts/lib/spec-record-gates.ts` (v1.0.0, T-20261207-006) is an
   L0+L1 pure module imported by the newer `scripts/audit.ts` (v2.78.0, spec-check Checks 7/8) and
   `scripts/spec-register.ts`. It exists at the workspace root and in `templates/common/scripts/lib/` but reached none
   of the 16 fleet projects, so every project has a latent import break the moment the newer audit ships.
2. **R6 — skill lifecycle record (co-work).** `skills/i18n-layout` in `templates/co-work` declares `scope: co-work`
   (a variant override of the common L1 skill). The readiness rule requires a lifecycle record for any non-`common`
   skill, but the record was missing from both the variant tree and the workspace lifecycle root.
3. **R11 — admission attestation (co-deck).** The promotion checklist waives criteria 6/8/10 under ADR-0099, and ADR-0099
   Decision 2(c) requires a Review History ratification row in the *lifecycle record*. The record carried the phase
   history but no ADR-0099 ratification row, and checklist row 8 said "not claimed as met" — the word "met" trips the
   waived-but-claimed detector even in a negation.
4. **R4 — upgrade readiness conflicts (7 variants).** `upgrade-project --dry-run` reports protected keeps, tombstones,
   and delivered-file conflicts that need owner dispositions. These are decisions, not mechanical fixes.

## Decision

1. **Deliver `scripts/lib/spec-record-gates.ts` to all 16 fleet projects** as byte-identical copies with the canonical
   `SCRIPTS.md` registry row, each through its own `/sync` PR from the project's `origin/main` (dirty checkouts via
   isolated worktrees), gated by real CI on public repositories and by `scripts/merge-gate.ts` on private ones.
   The delivery PRs deliberately exclude the `/sync` memory index refresh and 7-day log archival: those paths are
   protected (`memory/MEMORY.md`, archive deletions) and belong to a human-held sync, not a machine-merged delivery.
2. **Add the co-work variant lifecycle record** at `templates/co-work/docs/lifecycle/skills/i18n-layout.md`, in the
   generated-record shape used by the other three co-work variant skills. It is hand-owned because the generator
   deliberately skips skills whose name exists in the common set; the record states the one-line HWP delegation
   difference from the common copy rather than inventing capabilities.
3. **Add the ADR-0099 ratification row to the co-deck lifecycle record** and correct the checklist: the basis is the
   ADR-0099 §1 extension (2026-10-07, T-20261006-005) — a **beta-window shortfall waiver**, not migration fast-track —
   and the waived criteria are stated as waived, never as achieved. No new admission basis is introduced.
4. **Do not resolve R4 now.** The conflict rows are reported per variant so the PM can rule on each disposition.

## Files changed

| File | Action | Description |
|------|--------|-------------|
| `templates/co-work/docs/lifecycle/skills/i18n-layout.md` | create | Variant-scope lifecycle record for the co-work `i18n-layout` override |
| `docs/lifecycle/templates/co-deck.md` | modify | Phase History + Review History rows recording the ADR-0099 §1 ratification |
| `templates/co-deck/PROMOTION_CHECKLIST.md` | modify | Marker vocabulary corrected to "ratified admission"; waived criteria no longer read as claimed |
| `docs/designs/2026-12-08-variant-readiness-remediation-design.md` | create | This record |

The fleet delivery (decision 1) lands as separate project PRs, not in this root PR.

## Platform impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | None — documentation/record content only | N/A |
| Antigravity (GEMINI.md) | None — no agent, skill body, or command changes | N/A |
| templates/common | None — the common `i18n-layout` record and the delivered module are unchanged | N/A |

## Trade-offs

| Option | Pro | Con | Decision |
|--------|-----|-----|----------|
| Add a root `docs/lifecycle/skills/i18n-layout.md` | One file, passes R6 via the lifecycle-root fallback | The root has no `i18n-layout` skill (it is L1-only); an L0 record would misattribute the skill | Rejected |
| Add `i18n-layout` to `skill_manifest.variant_specific` | Generator owns the record | Changes the variant's mirror/scaffold obligations for a documentation gap | Rejected |
| Hand-owned variant record | Matches the other three co-work variant records; no manifest change | One more hand-maintained record | **Chosen** |

## Consequences

- R5 clears for all 12 stable variants once the 16 deliveries land.
- R6 clears for co-work; R11 clears for co-deck.
- R4 remains the only outstanding class on the conflicted variants until the PM records dispositions.
- The machine enforcement path (readiness report → `docs/lifecycle/readiness/<variant>.json`) is unaffected: this design
  repairs the operational findings, it does not weaken the gate.
