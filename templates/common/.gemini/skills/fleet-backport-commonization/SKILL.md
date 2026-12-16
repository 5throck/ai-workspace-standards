---
name: fleet-backport-commonization
version: 1.1.0
description: >
  Workspace-operator procedure for reviewing the Projects/co-* fleet and promoting,
  commonizing, or rejecting reusable content across docs, agents, skills, and
  scripts. Covers inventory, eligibility adjudication, cross-variant context
  commonization, layer-correct promotion, registries/lifecycle/mirror lockstep,
  validation, canary project propagation, and evidence recording. Use when:
  the user asks for fleet backport, fleet context backport, fleet commonization,
  cross-project promotion, common docs consolidation, or a review of project-ahead
  assets for template delivery.
status: active
scope: workspace
l2_propagate: false
owner: pm
last_updated: 2026-12-16
last_reviewed: 2026-12-16
prerequisites: workspace-root CWD; git and gh CLI; bun; fleet membership via scripts/fleet-list.ts
relates_to:
  - skill: project-resync
    type: composes_with
  - skill: context-commonization-review
    type: composes_with
  - skill: upgrade-project
    type: follows
  - skill: sync
    type: follows
metadata:
  type: orchestration
  triggers:
    - fleet backport
    - fleet context backport
    - fleet commonization
    - backport commonization
    - fleet asset backport
    - cross-project promotion
---

# Fleet Backport & Commonization

## Context

Fleet projects under `Projects/co-*` accumulate reusable improvements — docs,
agents, skills, scripts, and supporting assets — while the workspace root (L0)
and templates (`templates/common` L1 and `templates/co-*` L2) remain the delivery
sources. This skill turns those project-side improvements into reviewed,
layer-correct promotions and commonizes shared rules without flattening
variant-specific knowledge.

This skill is the operator-level umbrella that composes existing tools:

- `project-resync` — fleet-wide audit, sync, backport, review, and upgrade cycle.
- `context-commonization-review` — cross-variant `docs/*.context.md` duplication review.
- `upgrade-project` — dry-run and apply delivery to projects (canary first).
- `sync` — root commit/PR pipeline with all gates.

Supporting scripts (all report-only unless stated):

- `bun scripts/fleet-list.ts --json` — fleet membership SSOT.
- `bun scripts/resync-audit.ts` — uncommitted-content provenance audit.
- `bun scripts/backport-diff.ts --project <p> --base auto --surfaces all --json`
  — committed-diff candidate inventory (docs/agents/skills/scripts/helpers/
  context surfaces; `--base auto` resolves the last template-upgrade boundary).
- `bun scripts/backport-parity.ts [--project <p>] [--assets docs,agents,skills,scripts] [--json]`
  — report-only cross-asset current-state parity validator (markdown delivery
  parity for docs/agents/skills + hash/version parity for scripts; labels
  LOCAL-PATCH and declared variant forks; `--strict` gates unexplained
  project-ahead/diverged rows).
- `bun scripts/evidence-backport-scan.ts` — evidence-model backport candidates.
- `bun scripts/detect-backport.ts --json` — project-side sync detection report.
- `bun scripts/audit.ts` — context commonization candidates, current-state rule,
  registries, mirrors, and design gates.
- `bun scripts/promote-context-section.ts` — context section promotion helper.

## When to Use

- The user asks to backport fleet work into templates or common layers.
- The user asks to commonize or deduplicate docs/context, agents, skills, or scripts.
- A project upgrade dry-run reports `PENDING BACKPORT`, `PRESERVED`, or
  `PROJECT_AHEAD` items that need an adjudication verdict.
- A template/common asset is missing or lagging behind a variant or project copy.
- A fleet upgrade canary needs conflict adjudication before a wider wave.

## Non-Negotiable Guardrails

1. **Fleet membership SSOT**: derive targets only through `bun scripts/fleet-list.ts --json`.
   Never hardcode a fleet count or fall back to a raw `Projects/co-*` glob. Honor explicit
   user exclusions (for example co-work/co-newbiz in a given wave) on top of registry exclusions.
2. **Report first, write later**: run read-only inventory/audit tools before editing templates.
   Do not modify `Projects/co-*` during the backport-review phase; projects receive the result
   only through the separate upgrade/propagation step.
3. **Layer discipline**: L0 = workspace root (`skills/`, `scripts/`, `agents/`, `docs/`);
   L1 = `templates/common/`; L2 = `templates/co-*/`; L3 = `Projects/co-*`. Promote to the
   highest layer where the content is genuinely generic; leave domain or engagement content
   in its variant/project.
4. **Backport gate**: promote only template-grade, reusable content. Never promote
   deprecated skills (`status: deprecated`/retired), engagement outputs, secrets, project
   identity, rejected items, or copies that belong to another variant. Respect
   `docs/templates/variant-shadow-allowlist.json` for deliberate variant forks.
5. **No silent deletion**: `--prune-removed` must never delete project-owned files or
   same-basename scripts that belong to another variant. Verify dry-run `PRUNE`/`KEEP`
   lines before apply.
6. **No gate bypass**: never use `--no-verify`, never bypass audit/secret/spec gates.
   Protected-path results are hold-for-human-merge; billing-wall merges only when
   `merge-gate.ts` permits. Preserve dirty project WIP with a named stash before any
   upgrade preflight requires a clean tree; never discard user work silently.
7. **Generated outputs are never hand-edited**: run the generator and commit its output
   (`generate-skill-graph.ts`, `sync-skill-registries.ts`, `generate-version-manifest.ts`,
   `sync-skills.ts`, `propagate-to-templates.ts`, `generate-skill-lifecycle-records.ts`).

## Procedure

### 1. Define scope and inventory candidates

1. Resolve fleet membership and explicit exclusions:
   ```bash
   bun scripts/fleet-list.ts --json
   ```
2. Collect candidates per project from three sources:
   - uncommitted/local work: `bun scripts/resync-audit.ts --snapshot-dir /tmp/resync-snapshots`
   - committed work window: `bun scripts/backport-diff.ts --project <co-x> --base auto --surfaces all --json`
     (default `--base auto` picks the last `template-version.txt` version/variant
     change, falling back to `HEAD~1` / `HEAD`; explicit `--base <rev>` still works)
   - upgrade dry-run output: run `bun scripts/upgrade-project.ts Projects/<p> --variant <v> --dry-run --prune-removed --yes 2>&1 | tee /tmp/dry-<p>.out`
     and collect `PENDING BACKPORT`, `PRESERVED`, `PROJECT_AHEAD`, `EVOLVED_PRESERVE`,
     `CONFLICT`, `MARKER_LOSS`, `PRUNE`, and `KEEP` rows.
   - optional evidence assets: `bun scripts/evidence-backport-scan.ts`.
3. Build an inventory table with one row per candidate:
   `source project | path | asset class (docs/agents/skills/scripts/other) | target layer |
   evidence (commit/diff/ticket) | proposed verdict`.
4. Inspect actual content, not just version numbers. A higher project version can be a
   stale identity-scoped fork of a newer common asset; compare both directions and check
   the project/template git history before deciding.

### 2. Adjudicate eligibility

Classify every candidate with one verdict:

| Verdict | When | Action |
|---|---|---|
| **Promote to common (L1)** | Generic across variants; no domain/engagement specifics; improves root/common asset | Edit L0 source, publish to `templates/common/` |
| **Promote to variant (L2)** | Domain- or variant-specific but reusable for that variant | Add/update `templates/co-<x>/` assets and registries |
| **Commonize docs** | Shared rule appears in multiple variant contexts but not common `docs/context.md` | Promote carefully per `context-commonization-review` |
| **Keep in project** | Engagement content, project identity, declared fork, or variant-owned asset | Record reason; no template edit |
| **Rejected / deprecated** | Superseded, rejected by ticket, or deprecated skill | Do not promote; cite ticket/decision |
| **Deferred** | Needs design judgement, missing script support, or unresolved conflict | Record follow-up; optionally file ticket |

Also record `already-in-sync` and `stale/older` separately so reviewers see that all
listed candidates were triaged. Never present pending items as done.

### 3. Run the context/commonization pass (docs)

1. Run `bun scripts/audit.ts` and collect `Context commonization candidate` rows. These
   are INFO heuristics, not automatic promotion orders.
2. Cross-check every `templates/co-*/docs/co-*.context.md` against
   `templates/common/docs/context.md` and each other for:
   - missing shared rules that belong in common,
   - duplicated sections that can be replaced by a common pointer,
   - stale task-history residue (dated implementation logs, session notes, PR-history
     narrative, old version footers) that violates the current-state rule,
   - variant-only rosters, tech-stack tables, domain rules, and placeholders that must
     stay variant-local.
3. Promote only content shared by essentially all variants or explicitly generic.
   Use `bun scripts/promote-context-section.ts --dry-run` first where applicable, inspect
   the line-level diff, and adjudicate per `context-commonization-review` (ADR-0050 Part 3).
   Do not blanket-promote every similarity hit.
4. Keep `docs/<variant>.context.md` structure conformant to WS-09 and use the common
   `docs/context.md` pointer for shared rules. Run `bun scripts/audit.ts` again; remaining
   INFO candidates should have a recorded verdict (promoted / leave-alone / extraction).

### 4. Promote per asset class

Use the target-layer matrix below; update every lockstep artifact in the same change.

| Asset class | Source → target | Required lockstep |
|---|---|---|
| **Docs** | project `docs/**`, decisions, guides → `docs/**`, `templates/common/docs/**`, `templates/co-<v>/docs/**` | Current-state check, language policy, docs links, spec registry for new design docs; no dated task logs; preserve template placeholders/scaffold syntax |
| **Agents** | project `agents/*.md`, `AGENTS.md` role lines → `agents/`, `templates/common/agents/`, `templates/co-<v>/agents/` | Frontmatter/schema, lifecycle record if applicable, `variant.json` agents[], platform mirrors, `validate-agents.ts`, `validate-templates.ts` sections |
| **Skills** | project `skills/<name>/` → `skills/` (L0/common) or `templates/co-<v>/skills/` (L2) | SKILL.md frontmatter/sections, `relates_to`, `skills/SKILLS.md`, `templates/common/skills/SKILLS.md`, variant `skills/SKILLS.md` + `variant.json` skills/skill_manifest, `docs/lifecycle/skills/<name>.md`, platform mirrors via `sync-skills.ts`, `common-contract.json` version/exclusion, `docs/VERSION_MANIFEST.md`, skill graph |
| **Scripts** | project `scripts/**` → `scripts/` (L0+L1) or `templates/co-<v>/scripts/<v>/`/top-level variant script | `@version` header + Check J bump when content changes, root `scripts/SCRIPTS.md` row, `templates/common/scripts/SCRIPTS.md` if L1, variant `templates/co-<v>/scripts/<v>/SCRIPTS.md`, `variant.json` `script_manifest`, `package.json`/deps, `external-deps.json` + `external-deps.ts verify`, tests/fixtures, `verify-scripts.ts --verify`, `lifecycle-sync-audit.ts` |
| **Other assets** | fixtures, templates, config schemas, data | Add registry/delivery claim if delivered; keep external clones out of templates (never vendor `external/`); validate with matching domain gate |

Script-registry caution: for variant-only scripts that are delivered to project
`scripts/` under a generic basename, register them in the variant sub-registry
(`templates/co-<v>/scripts/<v>/SCRIPTS.md`) rather than an unscoped L0 row that
`upgrade-project`'s `--prune-removed` may mistake for a retired delivery in another
variant's project. Always dry-run upgrades to verify no same-basename script is pruned.

### 5. Validate before landing

Run the applicable gates (all must exit 0):

```bash
bun scripts/validate-skills.ts
bun scripts/verify-scripts.ts --verify
bun scripts/validate-templates.ts
bun scripts/audit.ts
bun scripts/lifecycle-sync-audit.ts
bun scripts/check-upgrade-coverage.ts --strict
bun scripts/sync-skill-registries.ts --check
bun scripts/verify-skill-graph.ts
bun scripts/validate-docs-links.ts --all
bun scripts/validate-md-language.ts
bun scripts/backport-parity.ts --json   # report-only; non-blocking WARN-soak
```

Regenerate generated artifacts through their scripts, then rerun the gates. If a new
skill or template asset was added, run `sync-skills.ts` and `propagate-to-templates.ts`
(or let root `/sync` do it) and verify the common platform mirrors / contract exclusions.
For command changes, run `bun scripts/render-commands.ts --check` in root and template
common; fix by regenerating, never by hand-editing `.gemini/commands/*.toml`.

### 6. Land the root change

- Register the design doc/spec when required: `bun scripts/spec-register.ts --file docs/designs/<id>.md --source manual --status implemented --review-notes "<evidence>"`.
- Add a root `CHANGELOG.md` entry (and any `docs/README` / manifest updates required by gates).
- Stage only task files and run `/sync` from the workspace root:
  `bun scripts/dev-sync.ts --body-file <git-dir>/sync-pr-body.md "<english conventional message>"`.
- Check PR checks/gates. Treat protected-path refusals as hold-for-human-merge; under a
  billing wall use `merge-gate.ts` and merge only when the gate permits.

### 7. Propagate with canary verification

After the root change lands (or in a stacked branch when explicitly necessary):

1. Choose two canaries (normally `co-consult` and `co-deck` unless the user names others);
   exclude `co-work`/`co-newbiz` only when requested or membership-registry exclusions apply.
2. For each target project:
   - preserve dirty pre-existing WIP with a named stash if needed; fetch and fast-forward
     default branch to `origin/main`;
   - run `bun scripts/upgrade-project.ts Projects/<p> --variant <v> --dry-run --prune-removed --yes`;
   - resolve conflicts only by policy: `--disposition adopt-template=...` after verifying
     the template carries the fix; `--tombstone <path>` for intentional deletions;
     `--keep-review` only for current tuple; never delete project-owned scripts blindly;
   - apply with `--prune-removed --changelog-entry --yes` and any reviewed dispositions;
   - stage all and create the project PR via its own `dev-sync.ts`, then verify
     `render-commands.ts --check`, project `audit.ts`, battery/merge-gate evidence.
3. Run the canaries first. If a canary exposes a template defect (conflict, false prune,
   stale generated file, test failure), stop the wave, fix the root/template issue, land
   it, and re-run the canary before upgrading the remaining projects.
4. Complete the remaining targets, record per-project PR URLs and verdicts, and report
   protected-path PRs as open for human merge.

### 8. Record decisions and follow-ups

Write a concise report (and session memory log via `/sync`) with:
- candidate inventory and verdict for every reviewed project/asset,
- files changed at L0/L1/L2 and backported source project/commit,
- validation command results,
- project PRs/branches and merge-gate/billing-wall status,
- deferred items or tooling gaps with suggested next owner/ticket.

## Additional Questions to Answer Every Run

Before finishing, explicitly check and report:

1. **Lagging common assets**: is any common `skills/`/`agents/`/`docs/` asset older or
   less complete than a variant/project copy (for example common `design-foundation`
   lagging a governed-suite update already present in co-design)? Backport or file a
   follow-up verdict.
2. **Project-ahead inventory**: list every `PENDING BACKPORT`/`PROJECT_AHEAD`/`PRESERVED`
   path from dry-run logs and give each a verdict (promote, identity fork/stay,
   rejected, or deferred).
3. **Context commonization candidates**: triage every `Context commonization candidate`
   from `audit.ts`; distinguish genuinely shared rules from per-variant rosters, domain
   rules, tech-stack tables, and template placeholders.
4. **Generated-surface drift**: check for stale `.gemini/commands/*.toml`,
   `common-contract.json` mirror/exclusion mismatches, missing platform mirrors,
   or stale lifecycle records / skill graph / VERSION_MANIFEST.
5. **Upgrade hazards**: run a dry-run canary scan for `MARKER_LOSS`, stale
   `projectKeeps`, `PRUNE` of project-owned files, uncommitted trail-config conflicts,
   and missing renderer output before launching the wave.
6. **Tooling gaps**: note whether the existing report-only tools (`backport-diff.ts`
   with its v1.4.0 docs surface + auto base, `backport-parity.ts` cross-asset
   current-state parity, `resync-audit.ts`, `detect-backport.ts`,
   `evidence-backport-scan.ts`) cover the discovered asset classes and, if not,
   record a follow-up rather than silently manual-only coverage.

## Output Format

Return a markdown report with:

```markdown
## Fleet Backport & Commonization Report — YYYY-MM-DD

### Scope
- Members scanned: <N>; excluded: <list>; canaries: <list>

### Decisions
| Project | Asset | Class | Verdict | Target / Reason |
|---|---|---|---|---|

### Changes Landed
- L0/L1/L2 files and registries/lifecycle/mirrors updated
- root PR / commit

### Validation
- command → exit code / summary

### Upgrade Wave
- canary results and fixes
- project PRs and gate verdicts (protected-path holds called out)

### Additional Gaps / Follow-ups
- listed with owner or proposed ticket
```

## Related Skills

- `project-resync` — full bidirectional fleet cycle; this skill specializes Step 2.
- `context-commonization-review` — ADR-0050 Part 3 context duplication procedure.
- `upgrade-project` — dry-run/apply project upgrades and conflict dispositions.
- `sync` — root commit, PR, and gate pipeline.
- `skill-lifecycle-manager` / `script-lifecycle-manager` — asset lifecycle rules.
- `gateguard` — pre-edit fact-forcing checks for modifying existing files.

## References

- ADR-0031 (L1/L2 fork model; no automated sibling sync)
- ADR-0050 Part 3 (context commonization review)
- ADR-0074 (Universal Design Gate), ADR-0078, ADR-0105 (protected paths / billing wall)
- `docs/designs/2026-12-16-fleet-assets-backport-design.md`
- `docs/designs/2026-12-16-fleet-backport-commonization-skill-design.md`
- `skills/context-commonization-review/SKILL.md`
- `skills/project-resync/SKILL.md`
