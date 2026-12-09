# co-security Docs Phantom-Claim Port — One Patch Artifact Layout Across Every Delivered Doc

- **Spec ID:** `2026-12-09-co-security-docs-phantom-port`
- **Status:** implemented
- **Date:** 2026-12-09
- **Owner:** architect (adjudication and design) + automation-engineer (execution)
- **Scope:** `templates/co-security/README.md`, `README_ko.md`, `docs/user-guide.md`, `docs/user-guide_ko.md`, `agents/patch-engineer.md` and `docs/co-security.context.md`. No `Projects/co-security` change lands in this task, and no other project or variant is touched.
- **Related:** `U-20261208-004` (phantom Phase-4 patch layout across the doc surface), `U-20261208-005` (context-doc quick reference and its `ansible/` claims), `U-20261208-009` (already closed by #2509/#267), `docs/designs/2026-10-27-sync-overwrite-policy-design.md` §6 (adjudicated-port procedure), `docs/designs/2026-12-09-co-security-template-adjudicated-port-design.md` (the first slice: `docs/phase-definitions.md` and `decisions/gates.yaml`).

## 1. Summary

`U-20261208-004` was only partly closed. #2509 ported `docs/phase-definitions.md`; the same phantom claim stayed live in six other delivered documents: a root `PATCH_LOG.md`, five `bash scripts/patch-apply.sh …` forms, `bash scripts/inventory-check.sh`, an `ansible/` tree that the variant does not ship, and the matching `scripts/*.sh` / `scripts/*.ps1` "Key Files" rows in the context doc. `U-20261208-005` reported the same content inside `### Patch Deployment Quick Reference` in `docs/co-security.context.md`, where it also read as a corrupted section.

This design records the adjudication: the project side is canonical, the corrections are ported template-side, and the template keeps one stated artifact layout — `playbooks/PATCH-NNNN.yml` per finding plus `docs/patches/PATCH_LOG.md`, both created at engagement time — matching `agents/patch-engineer.md`, which is the executing authority. No `.sh` entry point, no `ansible/` tree and no repository-root `PATCH_LOG.md` is claimed anywhere in the template.

`U-20261208-005`'s fence splice was already absent at the start of this task: the ```` ```bash ```` block closed before `## Computational Integrity`, and the policy rendered as prose (the D3 fence-aware parser fix in #2508 prevents a recurrence at upgrade). The residual defect named in that ticket — phantom commands plus `ansible/` claims inside the section — is removed here, so U-20261208-005 is fully resolved by this port. U-20261208-004 is fully resolved as well: every site it listed is now aligned.

## 2. Context — what the template claimed versus what it ships

Verified by diffing each file against `Projects/co-security` (the corrected copy) and by grepping the whole `templates/co-security` tree:

| Claim in the template before this port | Reality in the template |
|---|---|
| `bash scripts/inventory-check.sh` (Phase 0 connectivity) | No such file. All tooling is TypeScript via Bun (ADR-0036). |
| `bash scripts/patch-apply.sh [--check] [--group …]` (Phase 4) | No such file — five forms across three documents. |
| `scripts/patch-apply.ps1`, `scripts/inventory-check.ps1` | Never existed in the variant. |
| `ansible/inventory.yml`, `ansible/patch-all.yml`, `ansible/patch-{linux,macos,windows}.yml` | No `ansible/` directory is delivered. |
| `PATCH_LOG.md` at the repository root (README, user guide, context doc) | The agent definition has always said `docs/patches/PATCH_LOG.md`. |
| `Ansible (playbooks in ansible/)` in the Tool Stack table | Contradicts `agents/patch-engineer.md` (`playbooks/PATCH-NNNN.yml`). |

The engine classifies the affected paths differently, which sets the expected outcome per file:

| Path | Claim | Effect of this port |
|---|---|---|
| `README.md`, `README_ko.md` | `PRESERVE` (project-owned) | Reaches new scaffolds; the project keeps its own README. |
| `docs/user-guide.md`, `docs/user-guide_ko.md` | `SYNC` (template tree) | Delivered on the next wave; the project copy is otherwise identical, so it converges to `IN_SYNC`. |
| `agents/patch-engineer.md` | `SYNC_IF_NEWER` (agents/) | Version 1.1.3 → 1.1.4. The project already carries 1.1.4, so no version-gt overwrite is forced over its marker; the row resolves when the project removes that marker (§5). |
| `docs/co-security.context.md` | `MERGE_MANAGED` (DOCS_MERGE) | Template base region corrected; the project's managed zone and project-authored content are untouched. |

## 3. Inventory — every project-only delta classified (§6 steps 2–3)

Baseline: `templates/co-security` at `templates/VERSION` 0.33.1; `Projects/co-security` at its working tree of 2026-12-08/09.

### 3.1 `README.md`

| Project-only delta | Classification | Disposition |
|---|---|---|
| `PATCH_LOG.md` → `docs/patches/PATCH_LOG.md` with the "engagement log, created at engagement time" wording | Correction — removes a phantom root artifact | **ACCEPT (ported, extended)** — the ported form also names `playbooks/PATCH-NNNN.yml` and states that neither path ships |
| Agent roster table: formal display names, PM tier `high`, platform-agent rows, `I18N Specialist` row | Project roster shape; the template roster is lowercase and consumed by `validate-variant-claims` check n | **REJECT** — a template roster rewrite is a separate decision, not a phantom-claim fix |
| Skills section reordering plus `security-audit` and the machine-enforced `verify-authorization` entry | Project skill state | **REJECT** — the template `skills/` registry is the SSOT |
| `## Assessment Service` section | Project-owned service (web UI, REST, MCP, ARTEX) | **REJECT** — not delivered by the variant |
| `scripts/verify-authorization-gate.ts` highlight | Project-owned L3 script | **REJECT** |
| Two-workflow CI table, docs map rows, `## What's New (2026-11)` | Project CI/docs/release history | **REJECT** |
| `*Last Updated: 2026-12-09*` | Project cadence | **REJECT** — the template keeps its own date (bumped to 2026-12-09 for this change) |

### 3.2 `README_ko.md`

Mirror of §3.1. The `PATCH_LOG.md` correction is ported with the same two bullets; the roster, skills, assessment-service, docs-map, `새 소식` and the `검토 → 리뷰` wording change are **REJECTED** for the same reasons. `translated_from_hash` is refreshed to the new `README.md` body hash.

### 3.3 `docs/user-guide.md`

| Project-only delta | Classification | Disposition |
|---|---|---|
| Phase 4 output line → `playbooks/PATCH-NNNN.yml` + `docs/patches/PATCH_LOG.md` | Correction — matches the agent definition | **ACCEPT (ported)** |
| `**Commands used along the pipeline:**` + the `bash` block (1 + 5 phantom commands) → "this variant ships no patch scripts" prose with Phase 0 / Phase 4 bullets | Correction — the commands cannot run | **ACCEPT (ported)** |
| Deliverable rows: root `PATCH_LOG.md`, `ansible/inventory.yml`, `ansible/patch-*.yml` → `playbooks/PATCH-NNNN.yml`, `docs/patches/PATCH_LOG.md` | Correction — one artifact layout, no unshipped tree | **ACCEPT (ported)** |
| "Patch targets are the hosts named in the signed authorization scope (`docs/scope.md`). No host inventory is committed." | Correction — replaces the phantom inventory reference | **ACCEPT (ported)** |
| Disclaimer: `docs/scope.md` / `ansible/inventory.yml` → `docs/scope.md` | Correction — same phantom | **ACCEPT (ported)** |

### 3.4 `docs/user-guide_ko.md`

Mirror of §3.3, all four hunks **ACCEPTED (ported)** in Korean. `translated_from_hash` refreshed.

### 3.5 `agents/patch-engineer.md`

| Project-only delta | Classification | Disposition |
|---|---|---|
| Frontmatter example: `updating PATCH_LOG.md` → `updating docs/patches/PATCH_LOG.md` | Correction — the body already names the canonical path; only the example disagreed | **ACCEPT (ported)** |
| `version: 1.1.3 → 1.1.4`, `last_updated: 2026-11-25 → 2026-12-09` | Delivery mechanics for a changed agent file | **ACCEPT** — template-side bump to the same 1.1.4 (no version-gt overwrite over the project's marker; §2 table) |
| `lifecycle.last_updated: 2026-05-30 → 2026-12-09` | Frontmatter follow-through | **ACCEPT** — the `lifecycle:` block is preserved by delivery, so the value only affects new scaffolds |
| `<!-- LOCAL-PATCH(upstream-request: U-20261208-004) … -->` comment line | Transitional project-side registration | **REJECT for the template** — the template is the port destination; markers do not travel (ADR-0097, first-port design §5) |
| Platform mirror of `patch-engineer` | The delivery task named "+platform mirror" | **N/A** — the variant template carries no platform agent mirror for this agent (only `agents/patch-engineer.md` and its governance record), so nothing to port |

### 3.6 `docs/co-security.context.md`

| Project-only delta | Classification | Disposition |
|---|---|---|
| Tool Stack `Patch Automation` row: `Ansible (playbooks in ansible/)` → engagement-time `playbooks/PATCH-NNNN.yml`, "not shipped; no `ansible/` or `playbooks/` tree" | Correction — U-20261208-004's Tool Stack complaint | **ACCEPT (ported)** |
| Engagement Workflow row 4 → playbooks + `docs/patches/PATCH_LOG.md` | Correction | **ACCEPT (ported)** |
| Session checklist: authorization line (drops `ansible/inventory.yml`), `inventory-check.sh` line → "patch targets confirmed from the signed scope", `PATCH_LOG.md` → `docs/patches/PATCH_LOG.md` | Correction — the executable lines did not resolve | **ACCEPT (ported, one adaptation)** — the project's replacement row checks its assessment-service health, which is project-specific; the template row states the scope-derived target rule instead |
| `### Patch Deployment Quick Reference` bash block → prose that points at `agents/patch-engineer.md`, states there is no `scripts/patch-apply.sh` / `scripts/inventory-check.sh`, and names Domain Rule 3 | Correction — U-20261208-005's residual defect | **ACCEPT (ported)** |
| Domain Rules 3–4 → `--check` on every playbook, traceability into `docs/patches/PATCH_LOG.md` | Correction — same artifact layout | **ACCEPT (ported)** |
| Key Files table: `ansible/*` (5 rows), root `PATCH_LOG.md`, four `scripts/*.sh`/`*.ps1` rows → two playbook/log rows | Correction — every removed row named a path the variant does not deliver | **ACCEPT (ported)** |
| Title `[Project Name]` → `co-security` | Project name render — the template keeps the token | **REJECT** (§6 step 6: port the template form, not rendered bytes) |
| Agent table additions (`I18N Specialist`, `Automation Engineer`, `Contract Gate Engineer`, `Design System Lead`) | Project roster | **REJECT** |
| `_Intentionally empty — curated skill index…_` line | Project skill-index ruling | **REJECT** |
| Recommended Folder Structure `docs/adr/` row | Project docs tree | **REJECT** |
| `### Service Operations and Data Governance` block, project Key Files rows (assessment service, backup/restore/retention scripts, guides) | Project-owned service | **REJECT** — these would advertise endpoints and scripts no variant ships |
| Template Provenance footer + `version: 1.1` footer rewind | Project-side footer state | **REJECT** — the template footer is at 1.4 and is bumped to 1.5 here instead |

## 4. Decision — what lands template-side

1. One artifact layout in every delivered document: the `patch-engineer` agent authors one Ansible playbook per finding at `playbooks/PATCH-NNNN.yml` and logs each action in `docs/patches/PATCH_LOG.md`. Both are engagement-time artifacts; the repository ships neither.
2. No phantom command remains. Where a document previously showed a command block, it now states the truth (no `.sh` entry point; TypeScript via Bun) and routes the reader to `agents/patch-engineer.md`.
3. No `ansible/` tree, no repository-root `PATCH_LOG.md`, and no `scripts/patch-apply.*` / `scripts/inventory-check.*` claim survives — including the context doc's Key Files table.
4. No project-internal string is introduced: no assessment-service path, no project DEC name, no project script, no rendered project name.
5. No `LOCAL-PATCH` marker is introduced template-side. The template count stays at 1, and that one hit is the ADR-0097 policy prose in `AGENTS.md`, not a marker.
6. `templates/VERSION` is **not** bumped. The affected paths deliver through the `PRESERVE`, `SYNC`, `SYNC_IF_NEWER` (agents, version-gated) and `DOCS_MERGE` passes, so the change rides `templates/CHANGELOG.md` `[Unreleased]` per the release-cut rule (`T-20261129-010`).
7. No project file changes in this task.

## 5. Follow-up — what the project side still owns

This port makes the template the carrier of the correction. `Projects/co-security` keeps its `LOCAL-PATCH` markers until it removes them, exactly as the first port's §5/§7 sequence states (146 markers remain project-side; 13 of them cite `U-20261208-004` / `U-20261208-005`). The sequence for the affected paths:

1. Delete the `LOCAL-PATCH` comment lines this task promoted (`README.md`, `README_ko.md`, `docs/user-guide.md`, `docs/user-guide_ko.md`, `agents/patch-engineer.md`, `docs/co-security.context.md`).
2. `bun scripts/upgrade-project.ts Projects/co-security --dry-run --yes` — expect no row for `docs/user-guide.md` (content converges), `CONTENT_EQUIVALENT` for `agents/patch-engineer.md`, and `DOCS_MERGE` on the context doc.
3. `README.md` / `README_ko.md` are `PRESERVE`, so the project intentionally keeps its own roster and sections; no action is required there beyond marker removal.

## 6. Platform impact

| Surface | Impact |
|---|---|
| Claude Code | None — no agent, skill, hook or settings change. |
| Antigravity / Gemini | None — no mirror exists for `patch-engineer` in this variant, so no regenerated copy is involved. |
| `templates/common` | None — all six files are variant-owned L2 overlays. |
| Projects | `Projects/co-security` is intentionally untouched; its follow-up is §5. |

Accessibility (ADR-0065): not applicable — documentation only, no UI surface. Preview verification (ADR-0070): not applicable — no rendered UI.

## 7. Acceptance criteria

- [x] §6 inventory recorded with every project-only delta accepted or rejected with a reason (§3).
- [x] One artifact layout across the six ported files; every claim matches `agents/patch-engineer.md`.
- [x] Grep proof: no `inventory-check`, no `patch-apply` and no `ansible/` claim survives outside explicit negation prose; no root-`PATCH_LOG.md` bullet survives.
- [x] `bun scripts/validate-templates.ts` exits 0 (0 errors, 50 warnings — unchanged baseline).
- [x] `bun scripts/validate-variant-claims.ts --template co-security` reports PASS.
- [x] `bun scripts/verify-readme-sync.ts` passes (README pair and user-guide pair hashes refreshed).
- [x] `Projects/co-security` and every other project are unchanged; the project `LOCAL-PATCH` count is unaffected (146).

## 8. Risks

- **`docs/co-security.context.md` is `DOCS_MERGE`, not a wholesale copy.** The project's base region may keep its own corrected text; the template fix is authoritative for new scaffolds and for the managed zone only. This is intended: the project already carries the correction.
- **`agents/patch-engineer.md` equal-version drift.** Both sides sit at 1.1.4 with bodies that differ only by the project's marker line. The engine escalates that row loudly (`CONFLICT`/`ERROR`, default `SKIP`) rather than overwriting silently, which is the U-005 genus guard doing its job. The row clears when the project removes its marker (§5 step 2).
- **`U-20261208-005` closure depends on this port being the last phantom site.** Verified by a whole-tree grep, not only by the six named files: the remaining hits are negation prose and the canonical `docs/patches/PATCH_LOG.md` path.
