# lifecycle-sync-audit.ts Script Lifecycle

## Metadata

- **Script**: lifecycle-sync-audit
- **Status**: active
- **Version**: 1.27.2
- **Owner**: automation-engineer
- **Last Updated**: 2026-12-18
- **Note**: per-script records are optional (SCRIPTS.md is the script lifecycle SSOT per docs/constitution/06.5-script-lifecycle.md); this record is maintained best-effort — created 2026-10-26 with the current entry; full version detail lives in the SCRIPTS.md registry row.

## Created

2026-05-31

## Description

Cross-surface lifecycle sync audit (Checks A–J): script @version vs SCRIPTS.md (A), SCRIPTS.md mirror parity (B), skills/ vs templates/common/skills/ content (C), intentional-duplicate registry (D), skill lifecycle records vs SKILL.md frontmatter (E), agent tier cross-surface parity anchored on frontmatter (F), .githooks mirror parity (G), script lifecycle record versions (H), and .claude/settings.json hook drift (I), template version-advance bump discipline (J: J1 per-file bump-first ERROR + J2 release-marker WARN, worktree-vs-HEAD delta, L0-only arm). SSOT: `scripts/SCRIPTS.md` registry row.

## Phase History

- **1.27.2** (2026-12-18, T-20261218-003): Check V resolves nested `script_manifest.local` paths by their scripts/-stripped relative path before basename, matching co-work hwp/office registry keys.
- **1.27.1** (2026-12-14, T-20261214-002): Check X's INTENTIONAL_CROSS_REFS gains `dev-sync:sync-skills-to-l2` — dev-sync's new 3.89c/4.62b shadow-heal steps invoke the L0-only L1→L2 healer behind existsSync guards on both `templates/` and the script, so a delivered copy in an L1 template or L3 project skips cleanly (same guarded class as dev-sync:sync-skill-registries). Data-only allowlist addition; detection semantics unchanged.
- **1.25.0** (2026-12-06, design docs/designs/2026-12-06-country-asset-drift-gate-design.md): Check X's INTENTIONAL_CROSS_REFS gains `audit:audit-country-assets` — the country-scoped asset / profile drift gate in audit.ts is existsSync-guarded on both the L0-only auditor and the fleet root `Projects/`, so L1/L3 delivered copies never execute it. Detection semantics unchanged.
- **1.24.2** (2026-12-05, CodeQL js/incomplete-sanitization): the registry-row version regex now escapes all regex metacharacters in `registryVersion`, not just dots.
- **1.24.0** (2026-11-29, T-20261129-028 — spec docs/designs/2026-11-29-ticket-store-root-resolution-design.md): Check X's INTENTIONAL_CROSS_REFS gains `dev-sync:ticket` + `ticket-drift:ticket` — the 3.87/3.88 gate fix strings legitimately instruct the operator to run the L0-only workspace-root ticket CLI (`bun scripts/ticket.ts mirror-store --from <main-checkout-root>`) from L1-delivered copies; same string-mention class as audit:validate-ticket-doc-commands. No scan semantics changed; version bump is registry consistency for the allowlist edit.
- **1.23.0** (2026-11-27, T-20261127-006 — spec docs/designs/2026-11-27-version-advance-lane-coverage-design.md §4.2): new Check J — template version-advance bump discipline (J1 content-without-bump ERROR; J2 release-pending WARN; stamp-only/first-time/deleted/versionless exempt; L0-only arm; pure core unit-pinned).
- **1.22.0** (2026-11-16, T-20261114-009 item 4): Check I consumes the governance-hook presence arm (missing + matcher-mismatch at ERROR level).

| Date | From | To | Change | Actor |
|------|------|----|--------|-------|
| 2026-12-18 | production | production | v1.27.1 → v1.27.2 (T-20261218-003): Check V nested script_manifest.local path lookup tries the scripts/-stripped relative path before basename. | automation-engineer |
| 2026-12-07 | production | production | v1.25.0 → v1.26.0 (design docs/designs/2026-12-07-orca-multi-tool-tier-routing-design.md §17.3 / §20 row 20): Check X's INTENTIONAL_CROSS_REFS gains `orca-dispatch:upgrade-project` — the L1-delivered orca-dispatch.ts carries the design-mandated exit-2 refusal string naming the workspace-root upgrade engine for a checkout without an `orca_routes` block (string mention only; the hint never executes the L0-only script). Detection semantics unchanged. | automation-engineer |
| 2026-10-31 | production | production | v1.20.0 → v1.20.1 (design docs/designs/2026-10-31-graft-trail-migration-design.md R2.5/R2.6 annotation, U-20261031-009): Check I docstring annotation only — arm-(b) findings whose excess commands reference graft-era helpers are EXPECTED standing WARNs on pre-migration roots (the L0 surface flip is deferred to each root's own `trail init` visit, design R2.5); no check behavior change. | automation-engineer |
| 2026-10-31 | production | production | v1.19.0 → v1.20.0 (spec docs/designs/2026-10-31-template-security-hardening-design.md R2.6 arm 2, U-20261031-008): new Check I — .claude/settings.json hook drift: WARNs when an event carries an exact-duplicate (matcher, command) pair or an entry count exceeding templates/common/.claude/settings.json (arm (b) skipped where the template is absent — L1 context); runs in both L0 and L1 contexts, WARN-first per ADR-0055; drift semantics shared with the upgrade JSON_MERGE dedupe via lib/hook-dedupe.ts (analyzeClaudeHookDrift); dedup is within-event only (cross-event repeats are intentional). | automation-engineer |
| 2026-10-26 | production | production | v1.18.1 → v1.19.0 (ADR-0102 / T-20261026-018, design docs/designs/2026-10-26-model-registry-platform-coverage-design.md §7 row 2 + user ruling 2): Check F re-anchored — the agents/<name>.md frontmatter tier declaration is the source (schema agent_tiers REMOVED); scalar form + legacy uniform block (WARN + compare) accepted, mixed block WARNs with parity skipped; (b) L1 stubs now compare to their L0 counterpart; "5 platforms"/"Declare all N platforms" completeness arm and wording retired; all other checks untouched. | automation-engineer |
