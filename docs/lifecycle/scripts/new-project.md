# new-project.ts Script Lifecycle

## Metadata

- **Current Phase**: production
- **Version**: 1.55.0
- **Owner**: automation-engineer
- **Last Updated**: 2026-12-26 (v1.54.0)
- **Last Reviewer**: automation-engineer
- **Note**: per-script records are optional (SCRIPTS.md is the script lifecycle SSOT per docs/constitution/06.5-script-lifecycle.md); this record is maintained best-effort. The duplicate Metadata section (a v1.10.0-era leftover) was merged into this single section on 2026-09-16.

## Created

2026-06-01

## Phase History

- **2026-12-24**: v1.53.0 — runs the install and generator steps a variant declares before the first audit (design 2026-12-23-co-newbiz-variant-template-design §8.4).
- **2026-12-23**: v1.52.0 — §2.6b removes only TEMPLATE_ONLY files, so a file a variant declares with a delivery class survives (design 2026-12-23-co-newbiz-variant-template-design).
- **2026-12-22**: v1.50.0 — retains delivered `variant.json` (removed from the workspace-only/cleanup lists via helpers/scaffold-markers v1.12.0) and fails closed if the manifest is absent after final cleanup; design `docs/designs/2026-12-22-scaffold-variant-context-invariants-design.md`.
- **2026-12-19**: v1.49.0 — §5.2b seeds `docs/ai-governance/assessment.json` from `templates/common/docs/ai-governance/assessment.template.json` (subject=project name, scope=project) and removes the raw template copy; design `docs/designs/2026-12-19-ai-governance-and-audit-design.md`.
- **2026-12-06**: v1.48.0 — preserve Trail MCP registration for selected platforms after variant overlay, including an existing ZCode override.

- **2026-09-21**: v1.24.0 — git init runs with cwd: projectDir (T-20260921-003: parent-repo reinit inherited the workspace origin); README content_hash + README_ko translated_from_hash refreshed post-substitution (T-20260921-002).
- **2026-09-23**: v1.25.0 — §2.3b extends-stub resolution and §2.5 L1-B strip extracted verbatim to scripts/helpers/resolve-pm-stub.ts (adopt-project engine prerequisites; behavior unchanged).
- **2026-09-24**: v1.26.0 — §5.2 renders docs/project.md from the identity seed template (templates/common/docs/project.template.md) and removes the raw copy; additive --description/--type flags fill the identity fields, absent flags keep the audit-visible TODO(project-overview) fallback. Spec: docs/designs/2026-09-24-scaffold-identity-overview-design.md
- **2026-09-24**: v1.29.0 — §2.3b generalizes extends-stub resolution to every agents/*.md carrying `extends:` frontmatter (13 variant i18n-specialist stubs now resolve against templates/common bodies). Spec: docs/designs/2026-09-25-inventory-decisions-batch-design.md
- **2026-09-25**: v1.30.0 — `--platform hermes` profile joins (ADR-0088 W2): hermes-primary keeps `.hermes/` and drops CLAUDE.md/GEMINI.md; all other profiles are hermes-opt-out.
- **2026-11-17**: v1.45.0 — lifecycle governance pre-check runs in-process via helpers/validate-output.ts runGovernancePrecheck (design docs/designs/2026-11-17-new-project-precheck-argv-design.md, T-20261117-009, DEC-20261117-08): no validator JSON through argv (Windows 32K limit), spawn failures report error code/signal + stderr tail, unparsable validator output blocks the scaffold (fail-closed, no bypass), blocking errors scoped to the target variant + common.
- **2026-11-21**: v1.47.0 — remote-collision guard (spec docs/designs/2026-11-21-new-project-remote-collision-guard-design.md, T-20261121-004): a pre-flight guard right after the fleet-membership exclusion guard HARD REFUSES the 2026-11-20 co-work incident shape (same-name remote exists, target has no origin pointing at it) — no override flag (B1 refusal precedent); remote exists + conforming origin → WARN + proceed; probe/owner-derivation failure → WARN/INFO + proceed. Owner derives from the workspace origin URL. Primitives in lib/remote-collision.ts v1.0.0.
- **2026-11-21**: v1.46.0 — adoption-only consumption filter (spec docs/designs/2026-11-21-co-utility-dedup-and-adoption-role-design.md §2.2): getValidVariants() excludes variants whose variant.json declares `consumption: "adoption-only"` (filesystem + pinned-tag scans — the tag path reads each candidate's variant.json via `git show`); an explicit `--variant` naming one fails fast with the adopt-project/project-to-variant pointer; absent key = scaffoldable default. simulate-pipeline inherits the filter (drives this enumeration).

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-12-26 | production | production | v1.55.0: seed lists delegated obligations | automation-engineer |
| 2026-12-26 | production | production | v1.54.0: ensures the common disclaimer block in the README pair (design docs/designs/2026-12-26-project-disclaimer-delivery-design.md). | automation-engineer |
| 2026-06-01 | - | production | Initial project scaffolding script | automation-engineer |
| 2026-06-23 | production | production | v1.1.8: Fixed scaffolding leak — added `docs/variant.context.template.md` to cleanupFiles array. Template file was copied but never cleaned up after `applyContextTemplate()` consumed it. | lifecycle-manager |
| 2026-09-08 | production | production | v1.10.0 catch-up (record backfilled at 2026-09-08 review; versions 1.2.0–1.9.0 landed without record updates): pm.md extends-stub resolution against L1 body (v1.10.0, PR #822), L1-B metadata stripping, lifecycle regeneration, overlay skip list, rollback safety. Registry SSOT: scripts/SCRIPTS.md | pm |
| 2026-09-16 | production | production | Version sync gate landed (lifecycle-sync-audit Check H); record caught up to SCRIPTS.md SSOT v1.18.0 | pm |
| 2026-09-16 | production | production | v1.19.0 (T-20260916-010): §7.8 generates the project's full docs/VERSION_MANIFEST.md post-delivery (variant stub class retired); record synced to SCRIPTS.md SSOT | automation-engineer |
| 2026-09-16 | production | production | v1.20.0 (T-20260916-002): scaffold provenance fallback is fail-loud via the templates/VERSION SSOT (resolveProvenanceVersion, pre-flight) — the silent "unknown" tail is removed; explicit --version still wins as-is. Spec: docs/designs/2026-09-16-new-project-provenance-alignment-design.md | automation-engineer |
| 2026-09-17 | production | production | v1.21.0 (T-20260917-009): VARIANT_OVERLAY_SKIP derives from the upgrade-policy SCAFFOLD_COMMON_OWNED_FILES classification (hand list removed). Spec: docs/designs/2026-09-17-governance-backlog-batch-design.md | automation-engineer |
| 2026-09-20 | production | production | v1.22.0: `--platform both` renamed to `all` and expanded to cover all three platforms (claude+antigravity+codex); `all` now keeps CLAUDE.md/GEMINI.md/CODEX.md/.codex/ together instead of just the first two | automation-engineer |
| 2026-09-20 | production | production | v1.23.0: §7.7 graft build tries the global `graft` binary before bunx (a bunx native postinstall failure leaves a partial temp cache that breaks every later bunx call). Spec: docs/designs/2026-09-20-graft-scaffold-resilience-design.md | automation-engineer |
| 2026-09-24 | production | production | v1.26.0 (scaffold identity overview): docs/project.md identity seed rendered at scaffold time (§5.2), raw .template.md copy removed; additive --description/--type flags. Spec: docs/designs/2026-09-24-scaffold-identity-overview-design.md | automation-engineer |
| 2026-09-24 | production | production | v1.27.0 (T-20260924-008): overlay walk skips skills/SKILLS.md (common seed registry survives) + §6.4 post-settle reconcile — prune undelivered rows, update version/last_reviewed from delivered SKILL.md frontmatter, append variant-exclusive rows; idempotent, non-fatal. Spec: docs/designs/2026-09-24-skills-registry-overlay-reconcile-design.md | automation-engineer |
| 2026-09-24 | production | production | v1.28.0 (scaffold hygiene bundle): parse-loop catch-all — any unknown or valueless `--` flag is a hard error (exit 1) before any write, naming the offending token and listing the six valid flags; `--yes` exempt (consumed by the auto-confirm argv scan). Spec: docs/designs/2026-09-24-scaffold-hygiene-bundle-design.md | automation-engineer |
| 2026-09-25 | production | production | v1.29.0 (T-20260924-003): §2.3b generalizes extends-stub resolution from pm.md-only to EVERY agents/*.md carrying `extends:` frontmatter — the 13 variant i18n-specialist.md stubs resolve against templates/common bodies at scaffold time; pm.md keeps the H12 canonical-prose check. Spec: docs/designs/2026-09-25-inventory-decisions-batch-design.md | automation-engineer |
| 2026-09-24 | production | production | v1.28.1 (platform-SSOT constant, spec docs/designs/2026-09-24-platform-ssot-constant-design.md): behavior-neutral — the two canonical 5-element skill-base literals become PLATFORM_SKILL_BASES (lib/platforms.ts v1.0.0); NO behavior change | automation-engineer |
| 2026-09-24 | production | production | v1.29.0 catch-up (record synced to SCRIPTS.md SSOT): §2.3b extends-stub resolution generalized to all agents/*.md stubs | automation-engineer |
| 2026-09-25 | production | production | v1.30.0 (ADR-0088 W2): `--platform hermes` profile — hermes-primary keeps `.hermes/`, drops legacy twins; other profiles hermes-opt-out | automation-engineer |
| 2026-09-27 | production | production | v1.31.0 (ADR-0093): hermes profile delivers HERMES.md (Hermes-specific behavioral instruction file, common-owned) — `hermes`/`all` keep it, other profiles prune it alongside `.hermes/`. Spec: docs/designs/2026-09-27-hermes-md-instruction-file-design.md | automation-engineer |
| 2026-09-27 | production | production | v1.32.0 (T-20260927-019): pinned variant detection repaired — getValidVariants used `git archive <tag> --list` (invalid syntax; every --version scaffold failed); replaced with `git ls-tree -r --name-only <tag> -- templates/`. Live-verified via pinned gateway scaffold (template-v0.7.0). | automation-engineer |
| 2026-10-08 | production | production | v1.34.0 (T-20261007-024): WARN + post-scaffold checklist item when --description/--type are omitted — the co-hr/co-news class shipped TODO(project-overview) placeholders on day one; the scaffold says so itself. | automation-engineer |
| 2026-09-29 | production | production | v1.33.0 (T-20260929-002): §9.5 seeds the initial scaffold commit (`chore: initial scaffold (new-project)`) — zero-commit scaffolds abort upgrade-project (T-20260921-001 class); the seed commit satisfies the scaffolded pre-commit sync-context contract with a single-use nonce. §5a hashes README via verify-readme-sync's own computeContentHash (local strip kept the frontmatter's trailing newline — stale-by-construction hashes) and stamps the Last Updated date so the hook auto-date is a no-op. E2E Test 4 asserts HEAD exists (test-new-project 1.9.0). | automation-engineer |
| 2026-10-09 | production | production | v1.35.0 (T-20261009-002): §2 overlay merges a variant package.json over the §2.5c-generated one (scalar keys variant-wins, object keys per-key via helpers/package-merge.ts 1.0.0) instead of clobbering it — ends the #1432/#1433 Tier-2-loss class that kept the nightly scaffold E2E red 2026-10-06..08. Spec: docs/designs/2026-10-09-scaffold-package-merge-and-baseline-surfacing-design.md | automation-engineer |
| 2026-10-10 | production | production | v1.36.0 (eight-platform coverage): comma-separated `--platform` list with union pruning (lib/platform-prune.ts); single `codex` now drops CLAUDE.md/GEMINI.md. Spec: docs/designs/2026-10-10-eight-platform-coverage-design.md | docs-writer |
| 2026-11-01 | production | production | v1.39.0 (spec docs/designs/2026-10-31-graft-trail-migration-design.md R2.5 addendum — trigger met: L0 trail init complete, PR #1783): §7.7 index build flips graft-first/bunx-fallback → plain `trail build` (trail 0.28.1); MANAGED_TOP_LEVEL_DIRS gains `.trail`, keeps `graft` (0.28.1 build still defaults its graph dir to `<repo>/graft` until the project's own `trail init` migrates it to `.trail/cache`) | automation-engineer |
| 2026-11-02 | production | production | v1.40.0 (spec docs/designs/2026-11-01-hub-consolidation-design.md §6.2 — Phase 1.5 preflight): hub consumption preflight after the Variant Readiness Gate — the template's variant.json hub.consumes rows resolve against the hub_topology registry via the shared leg-3 logic (helpers/hub-topology.ts v1.1.0 checkConsumerMinimumVersions), and an unregistered hub-doctrine duplication in the template FAILs (checkHubDoctrineDuplication — sanctioned only as own-hub, common-contract stock, or a declared consumer's stale-read copy per §7.4). Registry absent → vacuous skip. Additive. | automation-engineer |
| 2026-11-07 | production | production | v1.42.0 (spec docs/designs/2026-11-07-external-deps-machinery-design.md — implements the upstream external-dependency machinery): §7.9 EXTERNAL DEPS FETCH after project materialization (§7.8) — installs each pinned external git dependency from the scaffolded project's external-deps.json into its gitignored install_dir (D2 WARN posture; `--strict-external-deps` hard-fails; documented retry is `upgrade-project <project> --external-deps-only`); appends .gitignore coverage (D5) and writes the resolved commit back (D1 advisory). Core in scripts/lib/external-deps.ts v1.0.0 fetchProjectExternalDeps. Additive: variants without external-deps.json seeds are unaffected. | automation-engineer |
| 2026-11-05 | production | production | v1.41.0 (spec docs/designs/2026-11-05-cowork-deliverables-structure-design.md): §2.6a-2 new co-work branch — scaffold creates deliverables/{reports,drafts,research,references,presentations}/ with per-dir READMEs referencing docs/co-work.context.md Output Destination Mapping and the {topic}-YYYY-MM-DD[_ko] naming convention (Korean-default deliverable language carve-out); co-consult block (§2.6a) byte-identical. Additive: other variants unaffected. | automation-engineer |
| 2026-11-07 | production | production | v1.44.0 (spec docs/designs/2026-11-07-external-deps-standard-design.md §5.3/§5.4 E5, T-20261107-005): §7.9 reports pre-install-gate refusals (lib/external-deps.ts v1.1.0 — license policy + R3 external/<id> convention; a deny-class dependency is never cloned) as distinct SKIPPED rows (--strict-external-deps hard-fails on them); the documented retry is the project-local CLI `bun scripts/external-deps.ts install` (root --external-deps-only stays valid). | automation-engineer |
| 2026-11-21 | production | production | v1.47.0 (spec docs/designs/2026-11-21-new-project-remote-collision-guard-design.md, T-20261121-004): remote-collision guard — same-name remote exists + no conforming origin → HARD REFUSE pre-flight, no override flag (B1 refusal precedent); remote exists + origin already points at it → WARN + proceed; probe/derivation failure → WARN/INFO + proceed (offline scaffolds never blocked). Primitives in lib/remote-collision.ts v1.0.0 | automation-engineer |
| 2026-11-21 | production | production | v1.46.0 (spec docs/designs/2026-11-21-co-utility-dedup-and-adoption-role-design.md §2.2): adoption-only consumption filter — getValidVariants() excludes adoption-only variants (filesystem + pinned-tag scans); explicit --variant fails fast with the adopt-project/project-to-variant pointer; absent key = scaffoldable default | automation-engineer |
| 2026-12-23 | production | production | v1.50.0 → v1.51.0 (design docs/designs/2026-12-23-variant-upgrade-tool-defects-design.md): template secrets, databases, logs and local settings are never copied | automation-engineer |
| 2026-12-24 | production | production | v1.52.0 → v1.53.0 (design docs/designs/2026-12-23-co-newbiz-variant-template-design.md §8.4): variant-declared scaffold steps run before the first audit | automation-engineer |

## Acceptance Criteria

### Production Phase

- [x] Scaffolds new projects from variant templates
- [x] Cross-platform compatible (Windows, macOS, Linux)
- [x] Idempotent execution
- [x] Cleans up scaffolding-only artifacts after generation
- [x] Cleans up `docs/variant.context.template.md` (v1.1.8)

## Dependencies

- `templates/common/` (template source)
- `docs/variant.context.template.md` (consumed and cleaned up)

## Domain

**Project Scaffolding** — Creates new projects from variant templates with cross-platform support.

**Key Responsibilities**:
- Copy variant template to new project directory
- Apply context template for variant-specific documentation
- Clean up scaffolding-only artifacts (templates, examples, `variant.context.template.md`)
- Cross-platform path handling and encoding enforcement

## Adoption note

`adopt-project.ts` PHASE 5 delegates delivery to `upgrade-project.ts`, so adoption inherits the `docs/ai-governance/assessment.json` AI GOVERNANCE SEED behavior (rendered from `assessment.template.json`, add-if-missing, project-owned; template-scope assessment remains TEMPLATE_ONLY/never delivered).
