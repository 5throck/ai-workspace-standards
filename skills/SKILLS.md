# SKILLS.md — Skill Lifecycle Registry

> Human-readable registry view of the skills in `skills/`. The SSOT for skill versions, status, and lifecycle metadata is `docs/VERSION_MANIFEST.md`.  
> Propagation control is via SKILL.md frontmatter (`l2_propagate`/`scope`) — not this file.  
> Platform skills (`.claude/skills/`, `.gemini/skills/`) are tracked by `verify-platform-lifecycle.ts` — not here.  
> Machine parsing: `layer-filter.ts` reads each skill's `SKILL.md` frontmatter directly.  
> **Variant-exclusive skills (L0+L2)** live only in their owning variant's `templates/co-*/skills/` directory — never in the workspace root or `templates/common/skills/` (DEC-20260829-02).  
> **Inter-skill relations** are NOT tracked here — see `docs/skill-graph.json` / `docs/skill-graph.md` (ADR-0060).

---

## Registry

### Workspace Skills

Skills with a `skills/<name>/` directory in the workspace root. These are the primary skills available across all platforms.

| skill | version | status | owner | last_reviewed | removal-date | notes |
|-------|---------|--------|-------|---------------|--------------|-------|
| `agent-lifecycle-manager` | 1.4.0 | active | pm | 2026-11-06 | — | PM-led hiring/firing workflows + skill attach/detach rules |
| `create-variant` | 1.4.4 | active | pm | 2026-12-23 | — | Workspace operator only — not deployed to L2 |
| `decision-write-integrity` | 1.0.0 | active | pm | 2026-10-28 | — | Fleet process skill distilled from co-newbiz ADR-0186 gate-integrity: HARD BLOCK/ACK/DISPLAY taxonomy, off/shadow/enforce rollout, snapshot-hash propose-then-confirm, rationale substance, maker/checker, AI-divergence recording. L0-only (T-20261028-008) |
| `finishing-a-development-branch` | 1.1.1 | active | pm | 2026-11-27 | — | Workspace override — redirects branch completion to /sync (mirrored 2026-09-04 from .claude/skills) |
| `meeting-facilitation` | 1.6.0 | active | pm | 2026-11-21 | — | Canonical meeting skill; `meeting` is a trigger alias, not a separate skill directory |
| `project-review` | 1.3.5 | active | pm | 2026-12-05 | — | — |
| `promote-variant` | 1.8.0 | active | pm | 2026-12-23 | — | Workspace operator only — not deployed to L2 |
| `platform-command-lifecycle-manager` | 1.1.1 | active | pm | 2026-11-27 | — | Mirrored 2026-09-04 from .claude/skills |
| `platform-skill-lifecycle-manager` | 1.1.1 | active | pm | 2026-11-27 | — | Mirrored 2026-09-04 from .claude/skills |
| `script-lifecycle-manager` | 1.2.3 | active | pm | 2026-11-26 | — | — |
| `security-scan` | 1.3.0 | active | pm | 2026-11-04 | — | Reassigned from security-expert — not defined in templates/common/agents/ or any variant, caused orphan on every propagated variant |
| `source-command-commit-push-pr` | 1.0.3 | active | pm | — | — | Redirects commit+push+PR requests to /sync (mirrored 2026-09-04 from .claude/skills) |
| `simulate-pipeline` | 1.0.2 | active | automation-engineer | 2026-09-21 | — | Merged smoke-test skill for project creation and L3→variant promotion modes |
| `skill-lifecycle-manager` | 1.5.2 | active | pm | 2026-11-27 | — | Skill Request Workflow (agent-initiated, PM-approved) + Deprecation & Removal |
| `sync` | 1.13.2 | active | automation-engineer | 2026-12-14 | — | Full project sync pipeline — lifecycle, audit, publish, commit, push, PR. Reassigned from lifecycle-manager — same orphan cause as security-scan. 1.13.1: step 3.8 memory archival retired — archival is the weekly maintenance action (`bun scripts/archive-memory.ts`, `--dry-run` reports; design 2026-12-12-memory-archive-weekly-maintenance-design). 1.12.0: green/billing arms call scripts/merge-gate.ts (ADR-0105 Decision 3 re-authorized 2026-12-06). 1.10.0: conditional opt-in detection steps (gate check, detect-backport filing, §5.8 warning, §5.6 auto-merge close-out; design 2026-11-17-sync-auto-detection) |
| `team-builder` | 1.2.0 | active | pm | 2026-11-08 | — | — |
| `translate` | 1.0.3 | active | pm | 2026-11-08 | — | — |
| `project-to-variant` | 1.4.0 | active | scaffolding-expert | 2026-12-23 | — | Convert existing standalone project into official variant template |
| `adopt-project` | 1.1.3 | active | scaffolding-expert | 2026-11-27 | — | Convert an existing external project into a workspace-standard project in place (preserves content + git history); automates variant-conversion-guide §3 Scenario B |
| `upgrade-project` | 1.7.0 | active | pm | 2026-12-23 | — | Upgrade existing L2/L3 project to current template version |
| `migrate-project` | 1.0.0 | active | scaffolding-expert | 2026-09-23 | — | End-to-end external-project migration: GitHub baseline → adopt-project → machine-verified result (artifacts, platform twins, provenance, hooksPath, audit smoke) |
| `variant-feature` | 1.0.0 | active | scaffolding-expert | 2026-11-08 | — | Add features (agents, skills, scripts, docs) to existing variant |
| `new-project` | 1.0.1 | active | scaffolding-expert | 2026-11-08 | — | Scaffold a fresh project instance from `templates/<variant>` (non-interactive `new-project.ts` dispatch: variant pick, platform profile, identity flags, post-scaffold verification); L0 operator only — not deployed to L2 |
| `ticket-run` | 1.0.0 | active | automation-engineer | 2026-11-08 | — | Pulls next waiting service ticket from Phase A queue |
| `explain-me` | 1.0.1 | experimental | pm | 2026-08-03 | — | Single-file interactive HTML report generation. Inspired by beret21/reportme (MIT). Korean loanword data in references/loanword-refinements.json |
| `design-foundation` | 1.2.0 | active | design-system-lead | 2026-12-16 | — | Style-neutral design system derivation framework: principles, decision record, 3-layer token architecture ([data-theme] theming); v1.2.0 backports governed-suite §4b shapes and canonical skill sections from co-design. Spec: templates/common/docs/design-foundation.md |
| `zod-contract-gate` | 1.0.3 | active | contract-gate-engineer | 2026-11-12 | — | Defines Zod runtime schema validation patterns and contract safety rules |
| `standup-synthesizer` | 1.1.0 | active | pm | 2026-11-06 | — | Daily standup digest synthesizer aggregating commits, issues, PRs, and blockers |
| `api-documentation` | 1.0.2 | active | pm | 2026-11-08 | — | Promoted from co-work/co-safety duplicate copies — generic REST/GraphQL/SDK documentation generation, not domain-specific |
| `documentation-writing` | 1.0.3 | active | pm | 2026-11-08 | — | Promoted from co-work/co-safety duplicate copies — generic guide/manual/tutorial writing, not domain-specific |
| `project-resync` | 1.11.3 | active | pm | 2026-12-09 | — | Whole-fleet bidirectional carrier cycle: provenance audit (resync-audit.ts) → project GitHub sync → selective backport (LOCAL-WORK + merged-window landings) → per-project review cadence → root sync → upgrades. Operator skill; distinct from `sync`. v1.11.0 (spec docs/designs/2026-11-23-skill-graph-observability-design.md §5.4): Step 2e-6 also consumes the fleet-report agent/edge diffs and ≥3-project rollup — three new candidate classes (new fleet-side agent↔skill relationships absent from root; agents newly referencing root skills; divergent relationship splits) filed as `learning:`-prefixed tickets whose title body MUST contain the token `skill-graph`; report-only/no-silence unchanged; step numbers untouched (runner live-numbering needs zero runner change). v1.10.0 (runner-hardening PR-5): Step-0 verdict legend aligned to resync-audit.ts 1.11.0 — adds RETENTION-PRUNE (auto-discard-safe memory-retention prune), TOMBSTONE-UNCONFIRMED, TOMBSTONE-VIOLATION rows; the merge-delivered PRESUME-STALE routing (T-20261117-010) was already present. v1.8.0 (DEC-20261107-01): the project set derives ONLY via `bun scripts/fleet-list.ts --json` — the fleet membership SSOT (`Projects/co-*` minus `docs/fleet-membership.json` exclusions); raw-glob fallback banned |
| `release-template` | 1.0.0 | active | pm | 2026-09-09 | — | Workspace operator only — atomically bumps templates/VERSION, cuts templates/CHANGELOG.md, and creates template tag |
| `accessibility-audit` | 1.1.2 | active | pm | 2026-11-27 | — | Promoted from co-design (L2-as-basis per ADR-0068 plan): automated WCAG 2.1 AA audits via axe-core |
| `token-usage-lint` | 1.1.0 | active | pm | 2026-09-06 | — | Promoted from co-design: token SSOT compliance lint; delegates to scripts/design-lint.ts (L0+L1) |
| `ui-ux-design-intelligence` | 1.0.1 | active | pm | 2026-09-06 | — | Promoted from co-design: component design, visual hierarchy, WCAG checklist; enabled by design-foundation |
| `service-design` | 1.1.0 | active | pm | 2026-09-27 | — | Promoted from co-design (upgrade-path propagation per PM ruling 2026-09-27): customer journeys, service blueprints, touchpoint design; ADR-0068 diversity-profile review included |
| `research-analysis` | 1.0.2 | active | pm | 2026-11-08 | — | Promoted from co-work/co-safety duplicate copies — generic research synthesis and evidence gathering, not domain-specific |
| `context-commonization-review` | 1.1.0 | active | architect | 2026-11-08 | — | Cross-variant docs/<variant>.context.md duplication review — promotes shared content into common docs/context.md (ADR-0050 Part 3) |
| `gateguard` | 1.0.2 | active | pm | 2026-11-08 | — | Pre-edit fact-forcing quality gate — investigate importers, schemas, scope constraints before editing (Hook-Prompt-Skill 3-layer enforcement) |
| `update-bun-packages` | 1.3.1 | active | pm | 2026-09-09 | — | Owns Bun dependency updates and root/common/variant alignment via sync-template-deps.ts --apply |
| `ci-triage` | 0.2.2 | active | pm | 2026-12-06 | — | CI failure triage and owner routing for scheduled health-check issues; merge-time CI healing loop |
| `skill-graph-analytics` | 1.5.0 | active | pm | 2026-11-23 | — | Weekly fleet analytics over per-project skill-graph projections (skill-graph-fleet-report.ts): presence matrix, convergence/delivery-gap triage, dated snapshots under memory/skill-graph-metrics/; triage only — tickets, no auto-modification. v1.5.0 (spec 2026-11-23-skill-graph-history-report-design §5.4): When-to-Run cadence refreshed — the weekly consolidation + daily orphan sweep run under the unified 03:00 batch runner's SECTION R1 (01:30 runner merged 2026-11-12, hardened 2026-11-20; as-deployed record runner-v5.snapshot.txt:58); manual-standby phrasing dropped. v1.4.0 (DEC-20261107-01): the report's project set comes from lib/fleet.ts (the fleet membership SSOT — `Projects/co-*` minus `docs/fleet-membership.json` exclusions); convergence denominators count members only |
| `model-migration` | 1.0.0 | active | lifecycle-manager | 2026-10-11 | — | Registry model-ID migrations: edit docs/workspace-schema.json models.*, sweep sanctioned prose surfaces via sync-model-registry.ts, verify — skills carry registry pointers only (Check MM ban on literal IDs) |
| `trail` | 1.2.0 | active | pm | 2026-11-08 | — | Renamed from `graft` (vendor rename 0.28, @trailhq/trail-code): trail-era doctrine with a graft-era alias note — design 2026-10-31-graft-trail-migration, U-20261031-009. Prior: v1.2.0 learnings doctrine traceable only via the memory addendum (memory/2026-11-05.md trail-migration records) — no separate version row exists for it (T-20261108-005 item 2) |
| `design-token-adoption` | 1.0.0 | active | pm | 2026-10-31 | — | Staged brownfield token-retrofit playbook distilled from co-price token adoption (PRs #164-#167): Stage 0 foundation SSOT + bridge, per-layer codemods, machine-verified allowlist residue (158→131). Detection half = token-usage-lint; greenfield prerequisite = design-foundation. First fleet target: co-architect (122-entry allowlist). L0-only, l2_propagate false (T-20261030-003) |
| `fleet-backport-commonization` | 1.1.0 | active | pm | 2026-12-16 | — | Workspace operator procedure for fleet docs/agents/skills/scripts backport and commonization: inventory, verdicts, ADR-0050 context commonization, layer lockstep, validation, canary-first propagation, and mandatory gap questions. L0-only, l2_propagate false |
| `delegate-to-hub` | 1.2.0 | active | pm | 2026-12-06 | — | Files a hub delegation ticket from a spoke project (hub pre-checks, lifecycle filing gate, security-domain authorization, safe ticket content, kanban priority governance) and gates a mid-delegation change to the spoke's own deliverable scope behind a co-security review and hub-PM approval, verifying approval at filing time (ADR-0110) |

### Variant-Exclusive Skills

Skills registered in the catalog but without a `skills/<name>/` directory in the workspace root. These live exclusively inside variant templates (`templates/co-*/skills/`) and are only available when that variant is active.

| skill | version | status | owner | last_reviewed | removal-date | variant |
|-------|---------|--------|-------|---------------|--------------|---------|
| `change-impact-assessment` | 1.0.0 | active | change-management-partner | 2026-06-13 | — | co-consult only |
| `industry-research-pack` | 1.1.1 | active | pm | 2026-12-18 | — | co-consult only |
| `design` | 1.2.4 | active | design | 2026-11-28 | — | co-deck only |
| `design-review` | 1.1.1 | active | pm | 2026-12-23 | — | co-design only |
| `financial-modeling` | 1.0.1 | active | strategy-analyst | 2026-08-26 | — | co-consult only |
| `html-build` | 1.8.3 | active | html-build | 2026-12-23 | — | co-deck only |
| `narrative-framework` | 1.0.0 | active | communications-lead | 2026-06-13 | — | co-consult only |
| `project-delivery` | 1.0.0 | active | delivery-manager | 2026-06-13 | — | co-consult only |
| `research` | 1.2.4 | active | research | 2026-11-28 | — | co-deck only |
| `solution-design` | 1.0.0 | active | solutions-architect | 2026-06-13 | — | co-consult only |
| `stakeholder-review-management` | 1.0.0 | active | delivery-manager | 2026-06-13 | — | co-consult only |
| `storyline` | 1.7.1 | active | storyline | 2026-11-28 | — | co-deck only |
| `technical-feasibility` | 1.0.0 | active | solutions-architect | 2026-06-13 | — | co-consult only |
| `theme-authoring` | 1.0.2 | active | pm | 2026-11-28 | — | co-deck only |
| `verify-authorization` | 1.2.0 | active | pm | 2026-12-09 | — | co-security only |
| `version` | 1.3.3 | active | version | 2026-11-28 | — | co-deck only |
| `swe-solve` | 1.1.1 | active | pm | 2026-08-25 | — | co-develop only |
| `exam-bank-operations` | 1.2.0 | active | exam-bank-steward | 2026-10-07 | — | co-learning only |
| `sound-synth` | 1.0.0 | active | sound-designer | 2026-08-06 | — | co-game only |
| `mece-logic-auditor` | 1.0.0 | active | strategy-analyst | 2026-08-06 | — | co-consult only |
| `sarif-exporter` | 1.1.0 | active | security-expert | 2026-11-01 | — | co-security only |
| `presenter-mode` | 1.0.3 | active | html-build | 2026-11-15 | — | co-deck only |
| `stride-threat-matrix` | 1.1.0 | active | security-expert | 2026-11-01 | — | co-security only |
| `abap-code-review` | 1.0.2 | active | code-writer | 2026-10-12 | — | co-abap only |
| `abap-dev` | 1.3.0 | active | code-writer | 2026-10-12 | — | co-abap only |
| `ai-tell-reduction` | 1.0.0 | active | style-editor | 2026-08-10 | — | co-news only |
| `arc-flash-analyzer` | 1.0.0 | active | powergen-agent | — | — | co-safety only |
| `arcade-physics` | 1.0.0 | active | pm | 2026-08-25 | — | co-game only |
| `pptx-export` | 2.0.2 | active | pm | 2026-11-07 | — | co-work only |
| `svg-quality-gate` | 1.3.0 | active | pm | 2026-11-07 | — | co-work only |
| `svg-slide-authoring` | 1.5.1 | active | pm | 2026-11-07 | — | co-work only |
| `hwp-document-processing` | 1.1.2 | active | pm | 2026-12-24 | — | co-work only |
| `office-document-processing` | 1.1.2 | active | pm | 2026-12-24 | — | co-work only |
| `asset-integrity-check` | 1.0.0 | active | asset-integrity-agent | — | — | co-safety only |
| `audit-preparation` | 1.0.0 | active | audit-agent | — | — | co-safety only |
| `benefit-risk-assessor` | 1.0.0 | active | gvp-agent | — | — | co-safety only |
| `bsl-lab-aerosol-control-planner` | 1.0.0 | active | biotech-agent | — | — | co-safety only |
| `career-path-succession-planning` | 1.0.0 | active | career-succession-consultant | 2026-08-23 | — | co-hr only |
| `chemical-risk-assessment` | 1.1.0 | active | msds-agent | — | — | co-safety only |
| `code-review` | 1.1.0 | active | pm | 2026-11-02 | — | co-develop, co-game |
| `coke-oven-pah-heat-stress-planner` | 1.0.1 | active | steelmaking-agent | — | — | co-safety only |
| `compensation-benchmarking` | 1.0.0 | active | compensation-benefits-analyst | 2026-08-23 | — | co-hr only |
| `competency-modeling` | 1.0.0 | active | learning-development-specialist | 2026-08-25 | — | co-hr only |
| `completion-inspection` | 1.0.0 | active | gasterm-agent | — | — | co-safety only |
| `compliance-gap` | 1.0.0 | active | compliance-agent | — | — | co-safety only |
| `construction-permit-overview` | 1.0.0 | active | gasterm-agent | — | — | co-safety only |
| `contractor-onboarding` | 1.0.0 | active | contractor-safety-agent | — | — | co-safety only |
| `cosmetics-solvent-exposure-monitor` | 1.0.0 | active | cosmetics-agent | — | — | co-safety only |
| `cost-shock-analysis` | 1.0.0 | active | cost-asset-mgmt | 2026-08-25 | — | co-price only |
| `customs-duty-drawback-workflow` | 1.0.0 | active | customs-duty-drawback-specialist | 2026-08-08 | — | co-export only |
| `dangerous-cargo-handling-planner` | 1.0.0 | active | logistics-agent | — | — | co-safety only |
| `desktop-app-fallback` | 1.0.1 | active | test-runner | 2026-10-10 | — | co-abap only |
| `double-entry-reconciliation` | 2.0.0 | active | cpa-auditor | 2026-08-25 | — | co-price only |
| `dts-verification` | 1.0.0 | active | gdp-agent | — | — | co-safety only |
| `dump-monitor` | 1.0.1 | active | devops-admin | 2026-10-10 | — | co-abap only |
| `emergency-response` | 1.0.1 | active | emergency-agent | — | — | co-safety only |
| `environmental-compliance-checker` | 1.0.0 | active | ehschem-agent | — | — | co-safety only |
| `ess-fire-risk-assessor` | 1.0.0 | active | powergen-agent | — | — | co-safety only |
| `excel-export` | 2.0.0 | active | core-engine-dev | 2026-08-25 | — | co-price only |
| `export-control-screening` | 1.0.0 | active | export-control-compliance-specialist | 2026-08-08 | — | co-export only |
| `fall-hazard-assessor` | 1.0.0 | active | ehsconst-agent | — | — | co-safety only |
| `financial-infographic-svg` | 1.0.1 | active | visual-editor | 2026-08-24 | — | co-news only |
| `financial-journalism-style` | 1.0.0 | active | style-editor | 2026-08-10 | — | co-news only |
| `financial-narrative-brief` | 1.0.1 | active | financial-analyst | 2026-08-26 | — | co-news only |
| `financial-statement-prep` | 2.0.0 | active | finance-strategy-lead | 2026-08-25 | — | co-price only |
| `finding-reconciliation` | 1.1.0 | active | security-expert | 2026-11-01 | — | co-security only |
| `foreign-regulation-monitoring` | 1.0.0 | active | foreign-regulatory-intelligence-analyst | 2026-08-08 | — | co-export only |
| `fta-origin-determination` | 1.0.0 | active | fta-origin-analyst | 2026-08-08 | — | co-export only |
| `gabor-granger` | 1.0.0 | active | market-intelligence-analyst | 2026-08-25 | — | co-price only |
| `gas-dispersion-analyzer` | 1.0.0 | active | gasterm-agent | — | — | co-safety only |
| `ghs-classifier` | 1.0.0 | active | msds-agent | — | — | co-safety only |
| `glp-data-integrity-checker` | 1.0.0 | active | glp-agent | — | — | co-safety only |
| `glp-study-protocol-validator` | 1.0.0 | active | glp-agent | — | — | co-safety only |
| `gmp-change-control` | 1.0.0 | active | gmp-agent | — | — | co-safety only |
| `gmp-deviation-capa` | 1.0.0 | active | gmp-agent | — | — | co-safety only |
| `gmp-qrm` | 1.0.0 | active | gmp-agent | — | — | co-safety only |
| `halal-certification-workflow` | 1.0.0 | active | halal-certification-specialist | 2026-08-16 | — | co-export only |
| `harness-verification` | 2.1.0 | active | cpa-auditor | 2026-08-25 | — | co-price only |
| `hazop-analysis` | 1.1.0 | active | psm-agent | — | — | co-safety only |
| `hr-metrics-analysis` | 1.0.1 | active | data-analyst | 2026-08-25 | — | co-hr only |
| `hs-classification-workflow` | 1.0.1 | active | hs-classification-specialist | 2026-08-25 | — | co-export only |
| `hv-cell-formation-electrical-safety-planner` | 1.0.0 | active | battery-agent | — | — | co-safety only |
| `i18n-audit` | 2.1.0 | active | l10n-auditor | 2026-08-29 | — | co-price only |
| `iso14971-risk-scorer` | 1.1.0 | active | meddevice-agent | — | — | co-safety only |
| `labor-compliance-audit` | 1.0.0 | active | labor-compliance-analyst | 2026-08-25 | — | co-hr only |
| `landed-cost-calculation` | 1.0.0 | active | logistics-coordinator | 2026-08-25 | — | co-export only |
| `landfill-methane-anaerobic-explosion-planner` | 1.0.0 | active | waste-agent | — | — | co-safety only |
| `learning-curriculum-design` | 1.0.0 | active | learning-development-specialist | 2026-08-23 | — | co-hr only |
| `logistics-coordination` | 1.1.0 | active | logistics-coordinator | 2026-08-16 | — | co-export only |
| `map-channel-enforcement` | 1.0.0 | active | pricing-strategist | 2026-08-25 | — | co-price only |
| `market-entry-strategy` | 1.0.0 | active | market-entry-strategist | 2026-08-08 | — | co-export only |
| `math-function-plotter` | 2.0.0 | active | core-engine-dev | 2026-08-25 | — | co-price only |
| `mid-construction-inspection` | 1.0.0 | active | gasterm-agent | — | — | co-safety only |
| `msds-parser` | 1.0.0 | active | msds-agent | — | — | co-safety only |
| `munitions-magazine-storage-safety-planner` | 1.0.0 | active | defense-agent | — | — | co-safety only |
| `org-design-framework` | 1.0.0 | active | org-design-consultant | 2026-08-23 | — | co-hr only |
| `painting-coating-fire-toxic-planner` | 1.0.1 | active | shipbuilding-agent | — | — | co-safety only |
| `performance-system-design` | 1.0.0 | active | performance-management-consultant | 2026-08-23 | — | co-hr only |
| `performance-tuning` | 1.0.1 | active | dba | 2026-10-10 | — | co-abap only |
| `permit-to-work` | 1.0.1 | active | safety-workflow-manager | — | — | co-safety only |
| `post-write-chain` | 1.3.2 | active | test-runner | 2026-10-10 | — | co-abap only |
| `pre-construction-technical-review` | 1.0.0 | active | gasterm-agent | — | — | co-safety only |
| `prep-pdf` | 2.0.4 | active | pdf-export | 2026-12-24 | — | co-deck only |
| `price-waterfall-analysis` | 1.0.0 | active | finance-strategy-lead | 2026-08-25 | — | co-price only |
| `pricing-governance` | 1.0.0 | active | pricing-strategist | 2026-08-25 | — | co-price only |
| `pricing-playbook` | 1.0.0 | active | pricing-strategist | 2026-08-25 | — | co-price only |
| `prisma-7` | 2.0.0 | active | lead-architect | 2026-08-25 | — | co-price only |
| `process-hazard-screening` | 1.0.0 | active | ehschem-agent | — | — | co-safety only |
| `protocol-deviation-analyzer` | 1.0.0 | active | gcp-agent | — | — | co-safety only |
| `psm-loto` | 1.0.0 | active | psm-agent | — | — | co-safety only |
| `psm-moc` | 1.0.0 | active | psm-agent | — | — | co-safety only |
| `pyrophoric-gas-emergency-responder` | 1.0.0 | active | semicon-agent | — | — | co-safety only |
| `rack-fall-protection-planner` | 1.0.0 | active | datacenter-agent | — | — | co-safety only |
| `refactoring` | 1.2.0 | active | pm | 2026-11-06 | — | co-develop, co-game |
| `risk-assessment` | 1.0.0 | active | risk-assessment-agent | — | — | co-safety only |
| `rolling-stock-maintenance-loto-planner` | 1.0.1 | active | railway-agent | — | — | co-safety only |
| `roo-qualification-worksheet` | 1.0.0 | active | fta-origin-analyst | 2026-08-25 | — | co-export only |
| `root-cause-analysis` | 1.0.0 | active | incident-investigation-agent | — | — | co-safety only |
| `sae-causality-assessor` | 1.0.0 | active | gcp-agent | — | — | co-safety only |
| `safety-inspection-validator` | 1.0.0 | active | ehsconst-agent | — | — | co-safety only |
| `samm-maturity` | 1.1.0 | active | pm | 2026-11-01 | — | co-security only |
| `sap-co` | 1.0.0 | active | co-analyst | 2026-08-15 | — | co-abap only |
| `sap-fi` | 1.0.0 | active | fi-analyst | 2026-08-15 | — | co-abap only |
| `sap-le` | 1.0.0 | active | le-analyst | 2026-08-15 | — | co-abap only |
| `sap-mm` | 1.0.0 | active | mm-analyst | 2026-08-15 | — | co-abap only |
| `sap-pp` | 1.0.0 | active | pp-analyst | 2026-08-15 | — | co-abap only |
| `sap-sd` | 1.0.0 | active | sd-analyst | 2026-08-15 | — | co-abap only |
| `scenario-comparison` | 1.0.0 | active | engagement-director | 2026-08-25 | — | co-price only |
| `sheet-model` | 2.0.0 | active | cpa-auditor | 2026-08-25 | — | co-price only |
| `signal-detector` | 1.0.0 | active | gvp-agent | — | — | co-safety only |
| `slide-layout-gate` | 1.0.4 | active | pdf-export | 2026-11-28 | — | co-deck only |
| `source-command-celebrate` | 1.0.0 | active | pm | 2026-08-15 | — | co-abap only |
| `source-verification-ledger` | 1.0.1 | active | fact-checker | 2026-08-24 | — | co-news only |
| `spdx-sbom` | 1.1.0 | active | pm | 2026-11-01 | — | co-security only |
| `style-lint-checklist` | 1.0.1 | active | style-editor | 2026-08-26 | — | co-news only |
| `talent-acquisition-strategy` | 1.0.0 | active | talent-acquisition-specialist | 2026-08-23 | — | co-hr only |
| `tank-integrity-validator` | 1.0.0 | active | gasterm-agent | — | — | co-safety only |
| `tar-planning` | 1.1.0 | active | ehschem-agent | — | — | co-safety only |
| `temperature-excursion-analyzer` | 1.0.0 | active | gdp-agent | — | — | co-safety only |
| `test-driven-development` | 1.2.0 | active | pm | 2026-11-06 | — | co-develop, co-game |
| `thermal-burn-prevention-planner` | 1.0.0 | active | food-agent | — | — | co-safety only |
| `tool-box-meeting` | 1.0.0 | active | safety-workflow-manager | — | — | co-safety only |
| `trade-documentation-checklist` | 1.0.0 | active | trade-documentation-specialist | 2026-08-08 | — | co-export only |
| `trade-promotion-roi` | 1.0.0 | active | market-intelligence-analyst | 2026-08-25 | — | co-price only |
| `ui-component-design` | 2.0.0 | active | ux-specialist | 2026-08-25 | — | co-price only |
| `van-westendorp-psm` | 1.0.0 | active | market-intelligence-analyst | 2026-08-25 | — | co-price only |
| `evidence-collection-hot-work-permit` | 1.0.0 | active | safety-workflow-manager | 2026-10-30 | — | co-safety only |
| `cad-server-manager` | 1.2.0 | active | pm | 2026-09-09 | — | co-architect only |
| `cad-space-recognition` | 1.6.1 | active | zwcad-drafter | 2026-12-23 | — | co-architect only |
| `cad-svg-preview` | 1.1.0 | active | zwcad-drafter | 2026-09-25 | — | co-architect only |
| `generate-room-elevation` | 1.2.1 | active | pm | 2026-12-23 | — | co-architect only |
| `zwcad-ai-drawing` | 1.3.0 | active | zwcad-drafter | 2026-09-09 | — | co-architect only |
| `security-audit` | 1.2.0 | active | security-expert | 2026-12-09 | — | co-security only |
| `i18n-layout` | 1.1.2 | active | i18n-specialist | 2026-11-13 | — | co-work only |
| `post-write-check` | 1.0.0 | active | qa | 2026-11-19 | — | co-utility only |
| `investment-feasibility-review` | 2.3.0 | active | strategy-analyst | 2026-12-17 | — | co-consult only |
| `cms-operations` | 1.0.0 | active | content-steward | 2026-10-07 | — | co-learning only |
| `education-planning` | 1.0.0 | active | education-planner | 2026-10-07 | — | co-learning only |
| `fiori-rap-dev` | 1.0.0 | active | fiori-developer | 2026-10-10 | — | co-abap only |
| `lms-operations` | 1.0.0 | active | program-operations | 2026-10-07 | — | co-learning only |
| `gtm-strategy` | 1.0.0 | active | strategy-analyst | 2026-12-17 | — | co-consult only |
| `site-selection` | 1.0.0 | active | strategy-analyst | 2026-12-17 | — | co-consult only |
| `antitrust-screening` | 1.1.0 | active | antitrust-agent | 2026-08-23 | — | co-newbiz only |
| `assumption-audit` | 1.3.1 | experimental | risk-officer | 2026-12-24 | — | co-newbiz only |
| `brownfield-feasibility` | 1.2.1 | active | brownfield-agent | 2026-10-28 | — | co-newbiz only |
| `certification-roadmap` | 1.0.0 | active | certification-agent | 2026-08-20 | — | co-newbiz only |
| `certification-transferability` | 1.2.0 | active | legal-counsel | 2026-08-23 | — | co-newbiz only |
| `commercial-due-diligence` | 1.2.1 | active | commercial-dd-agent | 2026-10-28 | — | co-newbiz only |
| `community-partnership-planning` | 1.1.0 | active | greenfield-agent | 2026-08-23 | — | co-newbiz only |
| `comparable-case-research` | 1.0.1 | active | market-intelligence-agent | 2026-12-24 | — | co-newbiz only |
| `compensation-harmonization-analysis` | 1.1.0 | active | hr-integration-agent | 2026-12-13 | — | co-newbiz only |
| `compliance-monitoring` | 1.1.1 | active | compliance-officer | 2026-10-27 | — | co-newbiz only |
| `customer-attrition-risk` | 1.2.0 | active | customer-retention-agent | 2026-10-01 | — | co-newbiz only |
| `dd-to-valuation-bridge` | 1.2.0 | active | valuation-agent | 2026-10-01 | — | co-newbiz only |
| `deal-execution-playbook` | 1.2.2 | active | brownfield-agent | 2026-12-24 | — | co-newbiz only |
| `debt-and-contingent-liability-simulation` | 1.1.0 | active | risk-officer | 2026-08-23 | — | co-newbiz only |
| `financing-plan-review` | 1.3.0 | active | valuation-agent | 2026-10-28 | — | co-newbiz only |
| `forward-industry-research` | 1.2.1 | active | market-intelligence-agent | 2026-12-24 | — | co-newbiz only |
| `greenfield-feasibility` | 1.2.0 | active | greenfield-agent | 2026-10-01 | — | co-newbiz only |
| `group-level-review` | 1.1.2 | active | group-review-agent | 2026-12-24 | — | co-newbiz only |
| `growth-projection-modeling` | 1.2.0 | active | financial-analyst | 2026-10-28 | — | co-newbiz only |
| `historical-financial-analysis` | 1.0.1 | active | financial-analyst | 2026-10-28 | — | co-newbiz only |
| `humanize-polish` | 1.1.1 | active | docs-writer | 2026-12-24 | — | co-newbiz only |
| `incentive-clawback-assessment` | 1.1.0 | active | incentive-agent | 2026-08-23 | — | co-newbiz only |
| `intra-group-transaction-compliance` | 1.1.1 | active | group-review-agent | 2026-12-24 | — | co-newbiz only |
| `investment-feasibility-modeling` | 1.6.0 | active | valuation-agent | 2026-12-17 | — | co-newbiz only |
| `investment-vehicle-structuring` | 1.3.1 | active | brownfield-agent | 2026-12-24 | — | co-newbiz only |
| `ip-fto-review` | 1.0.2 | experimental | ip-agent | 2026-12-24 | — | co-newbiz only |
| `jv-structuring` | 1.2.1 | active | partnership-agent | 2026-12-24 | — | co-newbiz only |
| `legal-due-diligence` | 1.1.2 | active | legal-counsel | 2026-12-24 | — | co-newbiz only |
| `legal-risk-register` | 1.1.2 | active | risk-officer | 2026-12-24 | — | co-newbiz only |
| `management-incentive-review` | 1.1.0 | active | hr-integration-agent | 2026-08-23 | — | co-newbiz only |
| `market-data-pipeline` | 1.2.1 | active | market-intelligence-agent | 2026-12-24 | — | co-newbiz only |
| `monte-carlo-simulation` | 1.2.1 | active | risk-officer | 2026-12-17 | — | co-newbiz only |
| `partner-due-diligence` | 1.1.0 | active | partnership-agent | 2026-08-20 | — | co-newbiz only |
| `partner-sourcing-strategy` | 1.1.0 | active | partnership-agent | 2026-08-20 | — | co-newbiz only |
| `partnership-health-scorecard` | 1.0.1 | experimental | partnership-agent | 2026-12-24 | — | co-newbiz only |
| `peer-benchmarking` | 1.0.0 | active | financial-analyst | 2026-08-20 | — | co-newbiz only |
| `permit-pathway-mapping` | 1.1.0 | active | legal-counsel | 2026-08-23 | — | co-newbiz only |
| `pmi-planning` | 1.1.0 | active | pmi-agent | 2026-08-23 | — | co-newbiz only |
| `policy-and-procedure-governance` | 1.1.2 | active | process-governance-manager | 2026-12-24 | — | co-newbiz only |
| `portfolio-fit-assessment` | 1.3.0 | active | group-review-agent | 2026-08-23 | — | co-newbiz only |
| `proxy-industry-chain` | 1.2.0 | active | quant-methodologist | 2026-12-18 | — | co-newbiz only |
| `quality-of-earnings` | 1.2.1 | active | financial-analyst | 2026-10-28 | — | co-newbiz only |
| `rag-scoring-framework` | 1.1.0 | active | process-governance-manager | 2026-08-23 | — | co-newbiz only |
| `regional-incentive-sourcing` | 1.1.0 | active | greenfield-agent | 2026-08-23 | — | co-newbiz only |
| `regulatory-screening` | 1.1.3 | active | legal-counsel | 2026-12-24 | — | co-newbiz only |
| `scenario-planning` | 1.2.1 | active | risk-officer | 2026-12-17 | — | co-newbiz only |
| `site-infrastructure-assessment` | 1.1.0 | active | greenfield-agent | 2026-08-23 | — | co-newbiz only |
| `site-visit-protocol` | 1.1.0 | active | technical-dd-agent | 2026-08-23 | — | co-newbiz only |
| `stage-gate-governance` | 1.5.1 | active | process-governance-manager | 2026-12-17 | — | co-newbiz only |
| `strategic-fit-screening` | 1.2.0 | active | process-governance-manager | 2026-11-22 | — | co-newbiz only |
| `systematic-market-sizing` | 1.9.3 | active | market-intelligence-agent | 2026-12-24 | — | co-newbiz only |
| `talent-pipeline-planning` | 1.1.3 | active | hr-integration-agent | 2026-12-17 | — | co-newbiz only |
| `target-costing-analysis` | 1.1.2 | active | quant-methodologist | 2026-12-24 | — | co-newbiz only |
| `technical-due-diligence` | 1.1.0 | active | technical-dd-agent | 2026-08-23 | — | co-newbiz only |
| `two-tier-approval-chain` | 1.1.1 | active | process-governance-manager | 2026-10-27 | — | co-newbiz only |
| `unit-conversion-calibration` | 1.0.0 | active | quant-methodologist | 2026-08-20 | — | co-newbiz only |
| `value-chain-driver-identification` | 1.1.2 | active | quant-methodologist | 2026-12-24 | — | co-newbiz only |
| `value-chain-linkage-analysis` | 1.2.0 | active | market-intelligence-agent | 2026-10-28 | — | co-newbiz only |
| `value-chain-stage-financials` | 1.1.2 | active | financial-analyst | 2026-12-24 | — | co-newbiz only |
| `wacc-input-session` | 1.3.6 | active | valuation-agent | 2026-12-17 | — | co-newbiz only |
| `waiver-management` | 1.1.3 | experimental | compliance-officer | 2026-12-24 | — | co-newbiz only |
