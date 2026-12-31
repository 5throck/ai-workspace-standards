# Memory Index

## Sessions

> Link-free rows are tombstones: their session logs were archived to `memory/archive/`, which is deliberately git-ignored (local preservation only — see docs/constitution/02-memory-system.md §2.3), so archive links would be dead on fresh clones. Non-date index rows broken by archival are rewritten to `*(archived — local only)*` by archive-memory.ts.

| Date | Summary |
|------|---------|
| [2026-12-31](2026-12-31.md) | chore(tickets): renumber dependency follow-up tickets |
| [2026-12-30](2026-12-30.md) | chore(tickets): schedule dependency major-upgrade follow-ups |
| [2026-12-31](2026-12-31.md) | fix(co-workspace): isolate file status announcements from chat recovery |
| [2026-12-29](2026-12-29.md) | chore(templates): auto-release v0.38.0 |
| [2026-12-29](2026-12-29.md) | chore(runner): 2026-12-29 daily reports, tickets, and memory block |
| [2026-12-29](2026-12-29.md) | test(skill-graph): derive dashboard fixture date from local today |
| [2026-12-27](2026-12-27.md) | fix(tickets): reopen four tickets closed before their acceptance was met |
| [2026-12-27](2026-12-27.md) | chore: merge main into the co-workspace removal branch |
| [2026-12-26](2026-12-26.md) | fix(templates): keep variant HERMES.md only for variant content |
| [2026-12-25](2026-12-25.md) | feat(co-workspace): add the LibreChat stage 1 base and replay the newest turns |
| [2026-12-24](2026-12-24.md) | fix(templates): enforce the protections the templates declare |
| [2026-12-24](2026-12-24.md) | feat(tooling): pinned secret-scan exceptions for the variant export |
| [2026-12-23](2026-12-23.md) | chore(runner): land 2026-12-23 daily reports and memory block |
| [2026-12-22](2026-12-22.md) | fix(scaffold): retain variant.json, add common-agent context rows, align QA limit to 2 |
| [2026-12-22](2026-12-22.md) | chore(runner): land 2026-12-22 daily reports and memory block |
| [2026-12-21](2026-12-21.md) | fix(co-workspace): improve account settings dialog |
| [2026-12-21](2026-12-21.md) | fix(co-workspace): style team deletion button |
| [2026-12-20](2026-12-20.md) | docs: preserve co-workspace UI demos and session decisions |
| [2026-12-20](2026-12-20.md) | fix(co-workspace): address stage 6 review findings |
| [2026-12-20](2026-12-20.md) | test(tests): workspace sync (93 files) |
| [2026-12-19](2026-12-19.md) | fix(co-security): template ARTEX starter accepts the real v0.7.1 health shape ({"ok":true}) |
| [2026-12-19](2026-12-19.md) | chore(runner): land 2026-12-19 daily reports and memory block |
| [2026-12-18](2026-12-18.md) | docs(k-krx): document stock daily-trading basDd param and empty-200 trap |
| [2026-12-17](2026-12-17.md) | fix(templates): resolve remaining hook script commands through project dir |
| [2026-12-16](2026-12-16.md) | docs(context): backport fleet context principles and clean task-history residue |
| [2026-12-16](2026-12-16.md) | docs(context): state billing-wall --admin merge step |
| [2026-12-15](2026-12-15.md) | feat(orca): make the 03:00 runner executable — hold lock mode, production prompt v10, enable |
| [2026-12-14](2026-12-14.md) | chore(tickets): file three upstream requests from co-newbiz |
| [2026-12-13](2026-12-13.md) | chore: track handbook link checker upstream issue |
| [2026-12-12](2026-12-12.md) | chore(tickets): workspace sync (5 files) |
| [2026-12-12](2026-12-12.md) | fix(co-workspace): refresh baked CLI pins |
| [2026-12-11](2026-12-11.md) | test(handbook): verify scaffolded sidebar assets |
| [2026-12-10](2026-12-10.md) | fix(tests): disable git auto-maintenance in upgrade-project keep-disposition fixtures |
| [2026-12-09](2026-12-09.md) | fix(upgrade/fleet): fleet delivery integrity — seed honesty, common-dir delivery, phantom fleet member |
| [2026-12-08](2026-12-08.md) | docs(templates): reconcile lifecycle records, template indexes and context docs with disk |
| [2026-12-08](2026-12-08.md) | docs: reconcile governance records with enforcing code |
| [2026-12-08](2026-12-08.md) | chore(readiness): merge origin/main (pre-merge sync) |
| [2026-12-07](2026-12-07.md) | chore: merge origin/main and renumber the adopted battery ticket to T-20261206-008 |
| [2026-12-06](2026-12-06.md) | fix(co-work): bump ppt-master-adapter to 1.0.2 and align VERSION const |
| [2026-12-06](2026-12-06.md) | feat: deliver Trail MCP and fleet backports |
| [2026-12-06](2026-12-06.md) | docs(governance): extend sensitive-content rule to all tracked artifacts (ADR-0112) |
| [2026-12-05](2026-12-05.md) | fix(skills): trim project-review related_skills to the delivered set (T-20261204-006) |
| [2026-12-05](2026-12-05.md) | chore(automation): one-time skip guard for the 2026-12-05 03:00 run (self-expiring 2026-12-06; manifest sha256 same change set) |
| [2026-12-05](2026-12-05.md) | chore(tickets): workspace sync (22 files) |
| 2026-12-04 | docs(design): tier-based model selection for Orca-hosted agents |
| 2026-12-03 | docs(security): consolidate security docs into one home (PR-R) |
| 2026-12-02 | fix(audit): accept hub-consumed skill scopes in skill-lifecycle-audit (U-20261201-001) |
| 2026-12-01 | docs(docs): workspace sync (1 file) |
| 2026-12-01 | chore(templates): workspace sync (36 files) |
| 2026-11-30 | feat(ticket-store): sanctioned mirror-store for fresh-worktree trains (T-20261129-028) |
| 2026-11-30 | fix(ticket-infra): EBUSY-resilient test teardown + .flock gitignore (T-20261129-026/029) |
| 2026-11-29 | chore(governance): land U-20261128 upstream request batch (001-006) + skill-graph refresh |
| 2026-11-29 | docs: approve external-LLM config design (2026-11-29 owner ruling, implementation deferred to T-20261129-001) |
| 2026-11-28 | fix(lifecycle): fresh-scaffold staleness attribution — agent-lifecycle-audit v1.9.2 → v1.10.0 (spec 2026-11-27-fresh-scaffold-staleness-attribution-design) |
| 2026-11-27 | nightly(unified-2026-11-27 continuation): S1 fleet-wide common-skills 1.1.1 delivery — 14 PRs merged (orders 10–23), convergence end-state |
| 2026-11-26 | chore(runner): 2026-11-26 nightly closeout — daily reports, orphan-sweep artifacts, memory block |
| 2026-11-25 | chore(runner): 2026-11-25 nightly — 0.30.0 wave to 4 more projects (co-abap merged CLEAN on real CI), 3 staged+held, 8 skipped with reasons |
| 2026-11-25 | chore(runner): land the 2026-11-24 interactive session records (DEC-20261124-02, tickets T-20261124-014 to 017, fleet test baseline design proposed) |
| 2026-11-24 | chore(runner): interactive follow-up — 12 of 13 fleet PRs merged, unlanded work landed, branches cleaned, fleet test baseline design proposed (awaiting approval) |
| 2026-11-24 | fix(skill-graph): key root-backfill invalidation on the graph commit, not HEAD (loop fix) |
| 2026-11-24 | chore(runner): 2026-11-24 nightly batch — 7 deliveries staged, 6 mirror fixes, 13 tickets, no merges (all PRs held for human merge) |
| 2026-11-23 | chore(tickets): land U-20261122-006/008/010 resolves + T-20261122-003/004 done moves (PR #2153 batch) |
| 2026-11-22 | fix(gates): make drift-gate comparisons EOL-insensitive |
| 2026-11-21 | chore(templates): workspace sync (15 files) |
| 2026-11-20 | fix(validate-decisions): memory/archive resolves DEC memory references (U-20261119-001) |
| 2026-11-19 | chore(templates): move seed pins quickdl v1.0.1 + im-not-ai v2.4.7 (compat-gated, issue #2096) |
| 2026-11-18 | docs(trail): record co-deck bgpool PNG leak learning |
| 2026-11-18 | feat(design): sync-embedded detection — opt-in backport marking and upstream filing (DEC-20261117-06, batch PR-A) |
| 2026-11-17 | chore(housekeeping): land memory archival, README regens, governance tickets T-20261117-001..005 |
| 2026-11-16 | docs(docs): workspace sync (21 files) |
| 2026-11-16 | chore(templates): workspace sync (61 files) |
| 2026-11-15 | feat(co-deck): backport project script improvements into templates/co-deck (U-20261114-006/-008/-009, T-20261109-003 batch) |
| 2026-11-14 | feat(upgrade): country-scoped agents registry relocation (schema pair) + pre-delivery country guard (v1.105.0) — T-20261112-004/-005; orphan mirror removal (T-20261112-006) + SLR fix-text refresh (T-20261112-007); spec 2026-11-14-country-scoped-agents-registry-and-prune-design |
| 2026-11-13 | chore: workspace sync (0 files) |
| 2026-11-13 | fix(governance): E2E scaffold validation alignment for upstream triage batch (PR #1991 CI) |
| 2026-11-12 | test(ci): budget the upgrade-overwrite-protection re-stale loop test - windows 15.03s vs 15s ceiling |
| 2026-11-11 | fix(hardening): biome compliance for fleet-script-parity v1.2.0 |
| 2026-11-10 | docs(skills): meeting-facilitation v1.5.0 — committee-form alignment |
| 2026-11-10 | feat(scripts): strict biome/tsconfig profile for delivered scripts — Option A compliance sweep |
| 2026-11-09 | fix: git-env sanitizer for hook-injected GIT_DIR in hygiene gate and tenant tests |
| 2026-11-08 | docs(designs): trail fleet standard — Row 0 design (T-20261108-001) |
| 2026-11-08 | chore(tickets): U-20261107-004 triage + T-20261108-001 intake record |
| 2026-11-07 | feat: deck emitter rebase onto ppt-master v6.8.0 - adapter boundary, phase 1 |
| 2026-11-06 | fix(governance): memory-union gate repaired-at-head semantics + propagate inline-code stripping (T-20261105-002) |
| 2026-11-05 | docs(governance): project-loss hardening design approval + ticket hygiene (T-20261104-004 re-filed; -002/-008/-009 closed) |
| 2026-11-04 | chore(templates): workspace sync (26 files) |
| 2026-11-03 | fix(hub-spoke): Phase 4 remediation - lock leak fix, test fixture exclusion, hook integrity lib |
| 2026-11-02 | feat(hub-spoke): Phase 1 batch E5 - co-architect variant template creation with consumer declaration |
| 2026-11-01 | chore(parity): drop concurrent-session changelog entry from PR surface |
| 2026-10-31 | docs(review): daily fleet review 2026-10-31 |
| 2026-10-31 | fix(templates): correct co-safety promotion checklist numeric claims to manifest truth (T-20261031-001) |
| 2026-10-30 | docs(review): daily fleet review 2026-10-30 |
| 2026-10-29 | fix(agents): templates-root discovery for stub resolution in project context (canary finding) |
| 2026-10-28 | docs(governance): promote co-design design-system suite assets + bilingual user-guide parity to variant template (T-20261027-011, T-20261027-012) |
| 2026-10-27 | feat(governance): tier normalization — scalar agent tier, models SSOT resolution, agent_tiers removal (T-20261026-018, ADR-0102) |
| 2026-10-26 | feat(governance): upstream hardening — agent stub detector, variant-context gate, citation fix (U-20261026-001..003) |
| 2026-10-25 | docs(memory): follow-up completion — visual gate active, getDb migration analysis |
| 2026-10-24 | fix(pipeline): dev-sync flag-leak guard + copy-safe landing emission (T-20261024-001); land backlog tickets T-20261022-034..051, T-20261024-001 |
| 2026-10-23 | feat(design-lint): schema designLint wiring, app token discovery, list-table check (T-20261022-045/046/047) |
| 2026-10-23 | chore(deps): js-yaml ^5.5.0 — root/template SSOT parity |
| 2026-10-22 | tickets: re-land 21 co-newbiz S1-S12 track review tickets on updated main (supersedes #1578) |
| 2026-10-21 | docs(memory): 2026-10-21 daily log — 01:30 skip note + 03:00 empty ticket run |
| 2026-10-20 | docs(memory): 2026-10-20 03:00 ticket run summary re-landed from conflicting #1575 |
| 2026-10-19 | docs(review): daily fleet review 2026-10-19 — baseline-only, three green PRs merged |
| 2026-10-18 | chore(templates): workspace sync (52 files) — archived (7-day retention) |
| 2026-10-17 | fix(scaffold): registry-append v1.2.0 bound the append-index scan at the next section heading (T-20261017-001) |
| 2026-10-15 | docs(review): daily fleet review 2026-10-15 — baseline-only, adopted #1543 spec entry |
| 2026-10-14 | fix(ci): test-runner v1.5.0 windows CI timing budgets (bun per-test ceiling + per-file overrides) |
| 2026-10-13 | fix(templates): deliver upgrade-project helper imports to L1 (U-20261012-001 co-newbiz scaffold typecheck) |
| 2026-10-12 | docs(docs): workspace sync (6 files) |
| 2026-10-10 | feat(platform): comma-separated --platform and 8-tool coverage docs |
| 2026-10-11 | docs(review): daily fleet review 2026-10-11 |
| 2026-10-09 | docs(review): daily fleet review 2026-10-09 |
| 2026-10-08 | docs(review): daily fleet review 2026-10-08 |
| 2026-10-07 | chore(memory): land stranded session-closeout blocks to unblock nightly guard |
| 2026-10-06 | chore: update |
| 2026-10-05 | chore: update |
| 2026-10-04 | chore: update |
| 2026-10-03 | fix(installer): detect Hermes home on Windows |
| 2026-10-03 | fix(templates): pin bun-version to 1.4.x in common CI template (U-20261002-002) |
| 2026-10-03 | fix(installer): detect Hermes home on Windows |
| 2026-10-03 | fix(templates): pin bun-version to 1.4.x in common CI template (U-20261002-002) |
| 2026-10-02 | feat(governance): process backlog T-20261001-015..021 — soak exit, triage commands, intake hardening, surface validator |
| 2026-10-01 | docs(review): daily fleet review 2026-10-01 |
| 2026-09-30 | fix(services): stop docker-mode turn containers on cancel and reap orphans on restart |
| 2026-09-29 | docs(review): daily fleet review 2026-09-29 |
| 2026-09-28 | chore: update |
| 2026-09-27 | docs(review): daily fleet review 2026-09-27 |
| 2026-09-26 | docs(analysis): AGENTS.md duplication audit + §6 gap remediation |
| 2026-09-25 | fix(platform): fix six P1 platform-parity bugs (codex omission/overwrite class) |
| 2026-09-24 | feat(audit): add template artifact hygiene check (spec 2026-09-24-template-hygiene-audit-design) |
| 2026-09-23 | fix(templates): port Language Policy section into CODEX.md platform twin (ADR-0077) |
| 2026-09-22 | fix(upgrade-policy): claim codex mirrors before the blanket rule and update unit fixtures |
| 2026-09-21 | chore: update |
| 2026-09-20 | feat(governance): implement ADR-0084 actor model and graph delta log |
| 2026-09-12 | docs(consistency): resolve stale claims across upgrade-policy doc fleet (audit comment, non-goals, gitignore merge) |
| 2026-09-11 | fix(review): project-review 2026-09-10 remediations — dead variant audit hook, rollback crash, PAT-in-URL, governance doc contradictions |
| 2026-09-10 | docs(governance): Schema Governance ADR baseline + marker engine remediation |
| 2026-09-09 | docs(governance): Schema Governance ADR baseline (design + implementation; pre-sync working tree) |
| 2026-09-08 | fix(governance): template/lifecycle drift fixes from project review + co-price backport |
| 2026-09-07 | docs: fix stale statuses, broken links, and governance gaps from project review |
| 2026-09-06 | feat(skills): session-evidence skill review loop (SkillHone-inspired) |
| 2026-09-05 | feat(skills): meeting-facilitation v1.4.1 governance rules + template skill drift sync |
| 2026-09-03 | feat: propagate k-opendata skill and DATA_GO_KR_API_KEY to templates/common |
| 2026-09-01 | docs(governance): add ADR-0065 accessibility standard for software feature development |
| 2026-08-30 | feat(skills): promote handbook and handbook-sync-audit skills from co-deck to common |
| 2026-08-29 | feat(skills+templates): co-safety glossary back-port, project README backlog, scripts/co-safety layout (F1-F3) |
| 2026-08-28 | fix(audit): skip untracked template variants in variant-scanning checks |
| 2026-08-27 | feat(workspace): language validator 1.7.0 variant-aware exemption + co-safety variant regen |
| 2026-08-11 | feat(scripts): make README generation reusable for Phase A variant scaffolds — generate-l2-readme.ts (new, v1.0.0), create-l2-scaffold v1.9.0, helpers/generate-variant v1.10.0, l2-to-variant-pipeline v1.10.2, create-variant skill v1.2.0 |
| 2026-06-25 | fix(co-deck): unify CSS variable names across styles, fix glass panel contrast, improve TOC visibility, add preview backgroundImage support |
| 2026-06-11 | GEMINI.md Claude-specific 콘텐츠 수정, L1 pm.md 중복 섹션 제거, generate-variant.ts Windows 경로 구분자 버그 수정, VARIANT-* 플레이스홀더 주입 정상화 |
| 2026-06-10 | chore: update |
| 2026-06-09 | fix: resolve Agent Roster table rendering bug in merge-frontmatter.ts |
| 2026-06-08 | Fix variant scaffolding validation failure |
| 2026-06-05 | Tier governance violation analysis |
| 2026-06-04 | feat: add tag-template.ts, template version mismatch warning, and audit tag check |
| 2026-06-03 | chore: update |
| 2026-06-02 | fix: Limit changes to workspace root and templates to fix L0/L1 and phase definitions |
| 2026-06-01 | fix: create tests/.temp scratchpad and cleanup root stray files |
| 2026-05-31 | Comprehensive workspace improvement plan — 28 Critical, 43 High, 46 Moderate issues identified across 3 phases |
| 2026-05-29 | fix: UTF-8 BOM for ps1 emoji scripts, validate-templates workspace guard, register new ts scripts in SCRIPTS.md |
| 2026-05-28 | PM-led 3-tier parallel agent execution: platform parity, upgrade-project, docs-writer promotion, Security Bootstrap, CONSTITUTION §10 Terminology |
| 2026-05-23 | feat: align markdown files with CONSTITUTION.md standards |
| 2026-05-24 | feat: Refactor PM to 3-tier agent strategy and repair Windows terminal CP949 encoding corruptions |
| 2026-05-25 | feat: align template with hybrid scripting standards |
| 2026-05-26 | feat: implement agent lifecycle management and sync template agent references |
| 2026-05-27 | feat: script lifecycle management + context.md two-layer structure |

## Meetings

| Date | Topic | File |
|------|-------|------|
| 2026-05-31 | Model name SSOT dispersion problem resolution — agents/*.md as SSOT, workspace-schema.json models block planned | *(archived — local only)* |
| 2026-05-30 | Command Documentation Inconsistency | *(archived — local only)* |
| 2026-05-30 | C-SK-02 Resolution Plan — Variant PM Migration | *(archived — local only)* |
| 2026-05-30 | Common PM Skeleton Design — Baseline Methodology | *(archived — local only)* |
| 2026-05-30 | Common Lifecycle Governance Deep Dive v2 | *(archived — local only)* |
| 2026-05-30 | Common Skills and Agents Central Management Governance | *(archived — local only)* |
| 2026-05-30 | Project Review Skill Design v2 — Naming and Scaffolding | *(archived — local only)* |
| 2026-05-30 | Workspace Review Skill Design | *(archived — local only)* |
| 2026-05-30 | SSOT Design for Phase Numbering Schema | *(archived — local only)* |
| 2026-05-30 | Phase 1/2/3 Root Cause Analysis and Prevention Measures | *(archived — local only)* |
| 2026-05-30 | Inline Roleplay Adoption | *(archived — local only)* |
| 2026-05-30 | Meeting Skill Improvements | *(archived — local only)* |
| 2026-05-30 | Scaffolding TypeScript Migration | *(archived — local only)* |
| 2026-05-29 | Review of PM Agent Facilitator Transition Implementation | *(archived — local only)* |
| 2026-05-29 | 7-item system improvement plan — PM workflow, 3-tier todo, lifecycle docs, skill audit, file structure | *(archived — local only)* |
| 2026-05-29 | lifecycle-manager scope reduction — secretary role, L0+L1 dual deployment | *(archived — local only)* |
| 2026-05-29 | Lifecycle manager agent — new dedicated agent proposal unanimously agreed | *(archived — local only)* |
| 2026-05-29 | Lifecycle governance audit review — 7 issues, C-01~C-07 remediation plan | *(archived — local only)* |
| 2026-05-29 | Open items resolution — audit.sh thin wrapper sequence, agents/README policy | *(archived — local only)* |
| 2026-05-29 | Comprehensive review — co-security, lifecycle governance, 2-Tier script strategy | *(archived — local only)* |
| 2026-05-29 | Antigravity migration and PM hook | *(archived — local only)* |
| 2026-05-29 | Docs folder restructure | *(archived — local only)* |
| 2026-05-29 | Gemini transcript and PM plan display | *(archived — local only)* |
| 2026-05-29 | New project test sync | *(archived — local only)* |
| 2026-05-29 | NTRC execution conflict analysis | *(archived — local only)* |
| 2026-05-29 | PM mandatory gateway policy | *(archived — local only)* |
| 2026-05-29 | Script conversion strategy | *(archived — local only)* |
| 2026-05-29 | Script policy violation and template cleanup | *(archived — local only)* |
| 2026-05-29 | .sh/.ps1 parity enforcement | *(archived — local only)* |
| 2026-05-29 | Templates common contamination | *(archived — local only)* |
| 2026-05-29 | Variant docs migration and scripts tier | *(archived — local only)* |
| 2026-05-28 | Script pair sync gap — intentional drift policy flaw in .sh/.ps1 horizontal sync | *(archived — local only)* |
| 2026-05-28 | Cross-platform parity gap in /meeting skill — root .gemini/commands missing | *(archived — local only)* |
| 2026-05-28 | Unified lifecycle governance structure across workspace root and templates | *(archived — local only)* |
| 2026-05-28 | Template lifecycle ↔ Script lifecycle integration review | *(archived — local only)* |
| 2026-05-28 | Variant structural gaps improvement plan meeting | *(archived — local only)* |
| 2026-05-28 | Kanban process and system design for current and new projects — **SUPERSEDED 2026-07-16** by the Service Ticket + Kanban design (meeting notes removed in the 7c8a2f8d memory cleanup) | *(archived — local only)* |
| 2026-05-28 | Encoding and README sync review | *(archived — local only)* |
| 2026-05-28 | Implementation direction for platform parity, upgrade-project, and team role changes | *(archived — local only)* |
| 2026-05-28 | Team composition review and project improvement roadmap meeting | *(archived — local only)* |
| 2026-05-28 | Co-security rebuild | *(archived — local only)* |
| 2026-05-28 | Script lifecycle integration | *(archived — local only)* |
| 2026-05-28 | Variant plan review (2nd round) | *(archived — local only)* |
| 2026-05-28 | Variant plan review | *(archived — local only)* |
| 2026-05-28 | Script migration strategy | *(archived — local only)* |
| 2026-05-27 | CONSTITUTION.md hub-and-spoke restructure proposal | *(archived — local only)* |
| 2026-05-27 | Doc format best practices | *(archived — local only)* |
| 2026-05-27 | Template lifecycle review | *(archived — local only)* |
| 2026-05-27 | Script lifecycle + context.md structure | *(archived — local only)* |
| 2026-05-27 | Workspace root and template lifecycle management review | *(archived — local only)* |
| 2026-05-27 | Antigravity support | *(archived — local only)* |
| 2026-05-27 | Architectural refinements | *(archived — local only)* |
| 2026-05-27 | Compliance improvements | *(archived — local only)* |
| 2026-05-27 | README sync | *(archived — local only)* |
| 2026-05-27 | PS1 parse error | *(archived — local only)* |
| 2026-05-27 | chmod fix | *(archived — local only)* |
| 2026-06-05 | Tier governance violation analysis — automation-engineer High tier breach, architect Phase 1-2 bypass | *(archived — local only)* |
| 2026-06-05 | Tier governance L0→L1→L2 propagation strategy — principles vs specialist-list separation | *(archived — local only)* |
| 2026-06-05 | Antigravity parity gap root cause — PM execution plan table missing Platform column | *(archived — local only)* |
| 2026-06-05 | Action item completeness review — C-01 L0→L1→L2 scope, A-00 and D-01 added | *(archived — local only)* |
| 2026-06-21 | Pluggable variant audit hooks and pipeline integrity validation | meeting notes removed in the 7c8a2f8d memory cleanup |
| 2026-06-21 | html-themes per-theme style restructure design — artifact ownership, target structure, 3-layer PDF merge | meeting notes removed in the 7c8a2f8d memory cleanup |
| 2026-05-24 | Multi-agent analysis: 96 improvement opportunities identified | *(archived — file not preserved)* |
| 2026-10-31 | Hub-and-Spoke consolidation plan review — gaps, red-team challenge, 12-item synthesis | [meeting-2026-10-31-hub-spoke-consolidation-review.md](meeting-2026-10-31-hub-spoke-consolidation-review.md) |
| 2026-11-01 | v6 baseline review — registry/state split, attach-mode contract, kanban alias, adoption metric; v7 approved | [meeting-2026-11-01-v6-baseline-review.md](meeting-2026-11-01-v6-baseline-review.md) |

## ADRs

| ID | Title | Status | File |
|----|-------|--------|------|
| ADR-0001 | Document Format Single Source of Truth | Accepted | *(archived — local only)* |
| ADR-0044 | Pluggable Variant Audit Hooks and Pipeline Integrity Validation | Accepted | [0044-variant-specific-audit-hooks.md](../docs/adr/0044-variant-specific-audit-hooks.md) |
