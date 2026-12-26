# Project Upgrade Guide

**Version**: 1.2.0
**Last Updated**: 2026-12-26
**Scope**: Upgrading existing L2/L3 projects created from variant templates when templates are updated

---

## §1: Overview

When the workspace root (L0) or common template (L1) is updated — new scripts, bug fixes, security improvements, agent behavior changes — existing projects created from variant templates need to be upgraded to receive these improvements.

This guide documents the `upgrade-project.ts` tool that automates this process.

### Who Is This For?

- **Project owners** managing live L2/L3 projects created from `co-*` variants
- **PM agents** orchestrating workspace maintenance

### Prerequisites

- The project must have been created from a workspace variant template (co-*)
- The project must be a git repository
- `bun` must be installed

---

## §2: Upgrade Tool

**Script**: `scripts/upgrade-project.ts` (v1.39.0)
**Location**: Workspace root only (`L0` per ADR-0073 Amendment 1). Projects do **not** carry a copy — the script resolves the template tree relative to its own location, so a project-local copy could never source templates; inert legacy copies are pruned by `--prune-removed`. From inside a project, invoke the workspace script: `bun ../../scripts/upgrade-project.ts .`

### Usage

```bash
# From the workspace root (recommended — uses the newest workspace-side copy)
bun scripts/upgrade-project.ts <project-path> [--variant <name>] [--platform <profile>[,<profile>...]|all] [--dry-run] [--prune-removed] [--rollback] [--yes] [--skip-context-commonization]
```

| Argument | Required | Description |
|----------|----------|-------------|
| `<project-path>` | Yes | Path to the target project directory (can be relative or absolute) |
| `--variant <name>` | No | Template variant to upgrade from (e.g., `co-design`). Auto-detected from `.claude/template-version.txt` if omitted |
| `--platform <val>` | No | `all` (default), one profile (`claude`, `antigravity`, `codex`, `hermes`), or a comma list such as `claude,codex`. Controls which platform config files are merged. Legacy `both` = `all` with a warning. A single `codex` no longer keeps `CLAUDE.md`/`GEMINI.md`; use `codex,claude,antigravity` for that (ADR-0100) |
| `--dry-run` | No | Analyze without making changes. All actions logged with `[DRY RUN]` prefix |
| `--prune-removed` | No | Also remove project files that no longer exist in the template (scripts/, agents/, skills/) |
| `--rollback` | No | Restore the pre-upgrade git stash snapshot |
| `--yes` / `-y` | No | Non-interactive confirmation |
| `--skip-context-commonization` | No | Opt out of the CONTEXT_COMMONIZATION boilerplate-prune pass |

---

## §3: How the Upgrade Works

### 3.1 File Categories

Since v1.21.0 the tool is **policy-driven** (ADR-0073): every template path is classified by
`scripts/lib/upgrade-policy.ts` (`resolveClaim()`), and the fallback policy is *deliver by
default* — a template file with no dedicated pass still reaches existing projects. The
categories below are the ones project owners interact with:

#### 🔒 LOCKED Files (Unconditional Overwrite)

These security-critical files are ALWAYS overwritten, regardless of local modifications:

| File | Purpose |
|------|---------|
| `.githooks/pre-commit` | Pre-commit hook |
| `.githooks/pre-push` | Pre-push hook |
| `.githooks/commit-msg` | Commit message hook |
| `.githooks/post-checkout` | Post-checkout hook |
| `.githooks/pre-rebase` | Pre-rebase hook |
| `.gitattributes` | Git attributes (line endings, etc.) |
| `.gitleaks.toml` | Secret detection configuration |

#### 🔀 MERGE Files (Section-Based Merge)

These files use HTML-comment marker pairs for safe section replacement — everything between a
`START`/`END` pair is treated as workspace-managed and resynced from the template; content
outside marker pairs (e.g. a project's own `## <Variant> Context` tail section) is left alone:

| File | Marker | Status |
|------|--------|--------|
| CLAUDE.md | `<!-- COMMON-CLAUDE:START --> ... <!-- COMMON-CLAUDE:END -->` | ✅ Active (since v1.3.0) |
| GEMINI.md | `<!-- COMMON-GEMINI:START --> ... <!-- COMMON-GEMINI:END -->` | ✅ Active (since v1.3.0) |
| CODEX.md | `<!-- COMMON-CODEX:START --> ... <!-- COMMON-CODEX:END -->` | ✅ Active (managed-block-merge v1.2.0, ADR-0077 family) |
| HERMES.md | `<!-- COMMON-HERMES:START --> ... <!-- COMMON-HERMES:END -->` | ✅ Active (managed-block-merge v1.3.0, ADR-0093 Amendment 1) |
| .gitignore | `<!-- WORKSPACE-MANAGED -->` | ✅ Active (markers shipped in `templates/common/.gitignore`) |
| agents/pm.md | Extends pattern (`extends:` frontmatter, not markers) | ✅ Active (ADR-0033) |

> ⚠️ **Failure mode**: if a project's instruction-family file (CLAUDE.md, GEMINI.md, CODEX.md,
> HERMES.md) is ever hand-rewritten and its `COMMON-*` marker comments are not preserved around
> the copied sections, `upgrade-project.ts` loses its merge point for that file — the MERGE step
> silently no-ops for it on every future upgrade, and the file drifts out of sync permanently.
> The 2026-09-27 HERMES.md case showed a second form of the same loss: when the merge engine's
> pattern table lacks the marker (`MANAGED_PATTERNS`), a newly shipped family file can never
> reach EXISTING projects even though the template carries it — first delivery then requires a
> marker-table fix plus a re-upgrade (ADR-0093 Amendment 1). This happened to
> `Projects/co-price` and `Projects/co-abap` in 2026-08 (CLAUDE.md rewritten with 0-1 of 9
> expected markers, GEMINI.md with 0-1 of 4). See §6 and §7 below.

#### 🔄 SYNC_IF_NEWER Files (Version-Based Update)

Scripts, agents, and skills are updated only when the template version is newer:

- **Scripts** (`.ts` files): Compared via `// @version X.Y.Z` header comment
- **Agents** (`.md` files): Compared via YAML frontmatter `version:` field
- **Skills** (`SKILL.md`): Compared via YAML frontmatter `version:` or MD5 hash

##### Project Asset Allowlist Gate (v1.16.0)

Brand-**new** common assets are only injected when the project's own
`variant.json` registers them — the project registry is the SSOT for what the
project wants:

| Asset | Registry consulted | Behavior when unregistered |
|-------|--------------------|----------------------------|
| Common skill (`templates/common/skills/`) | `skill_manifest.allowlist` | `SKIP (not in variant.json skill allowlist)` |
| Common agent (`templates/common/agents/`) | `agents[].file` | `SKIP (not in variant.json agent registry)` |

- Updates to **already-present** assets are never gated; registration is
  consulted only for brand-new additions.
- The variant-skills pass (`templates/<variant>/skills/` → `skills/`) is exempt —
  the variant template is the authority for variant-owned skills.
- Projects without a `variant.json` keep the ungated behavior.

To adopt a new common asset, add its slug to `variant.json`
(`skill_manifest.allowlist`) or the agent file to `agents[]`, then re-run the
upgrade. Rationale: without this gate the 0.6.0 i18n wave injected
`i18n-specialist` / `i18n-audit` into projects whose rosters never registered
them, tripping `audit-variant.ts` allowlist/parity checks. See
`docs/designs/2026-08-29-upgrade-asset-allowlist-gate-design.md`.

##### Identity-Separated Forks (Common-Only Sync Mode)

A project may self-declare a variant identity that has no template directory —
e.g. `Projects/co-architect` was scaffolded from `templates/co-work/` but is
managed as its own `co-architect` variant. When `template-version.txt`'s
`variant=` names a variant that (a) has no `templates/<variant>/` directory and
(b) matches the project's own `variant.json` `name`, the upgrade accepts it in
**common-only sync mode**: it syncs from `templates/common` plus the project's
own files; variant-template passes (variant skills, `scripts/<variant>/`,
readiness gate) no-op. This keeps the project from silently re-inheriting the
origin template's variant-specific assets after the identities diverged.
Record the split with a `derivedFrom` field in the project's `variant.json`.

#### 🌳 TEMPLATE TREE SYNC (Default-Policy Delivery, since v1.21.0)

Every template file not claimed by a dedicated pass is delivered by this pass — this is what
closed the historical silent-gap class (the variant `docs/` tree such as `user-guide`,
`handoff-spec`, domain docs, `countries/KR.md`, plus `.github/`, `.editorconfig`,
platform `skills.json`, `SECURITY.md`). Three sub-policies:

| Sub-policy | Applies to | Behavior |
|-----------|-----------|----------|
| `SYNC` (default) | Reference docs, `.github/`, root dotfiles, `skills.json` | Add if missing; update on inline `*<file> version: X.Y` bump or content hash change; **⚠️ CONFLICT warning** when the project copy has uncommitted local modifications (template still wins — commit or stash first) |
| `WORKSPACE` | `docs/{designs,drafts,reports,research,findings,threat-models,lifecycle}/` | Seed add-if-missing only — project artifacts there are never overwritten and never pruned |
| `JSON_MERGE` | `.claude/settings.json`, `.gemini/settings.json` | Deep merge: template wins conflicts, **arrays are unioned** so project-only entries (e.g. `permissions.allow` grants) survive |

Formerly-separate passes folded here: `VARIANT_DOCS_SYNC` (v1.22.0 — `docs/context.md` and the
shared docs pairs keep their inline-version semantics under the default `SYNC` policy;
`docs/context.md`'s SSOT stays `templates/common` per WS-07) and the former GOVERNANCE-era docs
gaps. The former `docs/_common/security.md` overwrite and the add-if-missing governance pair
(`LICENSE`, `SECURITY.md`) remain dedicated passes.

##### docs/context.md Project-Only Preservation (since v1.25.0)

A plain overwrite is wrong for `docs/context.md` when the project copy carries content the
template does not: before overwriting, the pass compares the project copy against the
incoming template (top-level `##` sections, managed COMMON-* / VARIANT-INJECT zones excluded)
and:

- **Project-only sections detected** (headings absent from the template, or the copy has no
  version footer at all — a fully restructured file): the copy is **PRESERVED** — the update
  is skipped with a `⚠️ CONTEXT PRESERVE` log listing each preserved section, and a hint to
  re-run with `--force-context-sync` or merge manually. Dry-run shows the identical verdict.
- **No project-only content** (all project headings exist in the template): the ordinary
  `UPDATE` / `⚠️ CONFLICT` behavior above applies unchanged.
- **`--force-context-sync`**: takes the template version regardless, logging how many
  project-only sections were discarded — use it after merging the project content back into
  the template (or when the sections are genuinely obsolete).

The gate is scoped to exactly `docs/context.md`; `docs/<variant>.context.md` keeps its
managed-block merge semantics.

#### 🔑 ENV_SAMPLE SYNC (Country-Aware, since v1.23.0)

`.env.sample` has its own pass rather than the default tree-sync policy, because
scaffold-time country pruning (`prune-country-scoped-assets.ts`) strips
`# >>> country-scoped:<CC>` blocks from the project copy — a wholesale re-copy
would re-inject them. The pass delivers the template content through the shared
`lib/env-sample-blocks.ts` prune with the project's detected country applied:

| Project country | Delivered `.env.sample` |
|----------------|------------------------|
| `KR` (or any detected code) | Template content with that country's block kept, all others pruned |
| `none` (region-neutral) | Template content with ALL country blocks pruned — the scaffold posture |

Behavior matches the tree-sync contract otherwise: add if missing, update on
content change, **⚠️ CONFLICT warning** when the project copy has uncommitted
local modifications (template still wins — commit or stash first; the
pre-upgrade git stash is the rollback path).

**Delivery is a merge, not an overwrite** (the `mergeGitleaksToml` lesson,
v1.10.0): the template body is delivered, keys the template also defines are
superseded by the template line (placeholder normalization — template wins
conflicts), and **project-only keys survive** verbatim — including their
section dividers, inline notes, and commented-out documentation keys — under a
`# --- Project-specific variables (preserved by upgrade; not overwritten by
template sync) ---` section appended at the end. A fully customized
`.env.sample` (e.g. co-price's 16 `PRICE_*`/`NEXTAUTH_*` keys) therefore needs
no pre-upgrade choreography: the merge is idempotent, and the pass logs
`Preserved project-only keys: …` and `Template-superseded keys: …` so both
directions of the merge are visible in the output.

#### 🛡️ PRESERVE Files (Never Touched)

These files are always preserved — local modifications are safe:

| File/Directory | Reason |
|---------------|--------|
| `README.md`, `README_ko.md` | Project-specific root documentation (one exception: the disclaimer block below) |
| `CHANGELOG.md` | The project's own history |
| `docs/README.md`, `docs/README_ko.md` | Project-owned docs index (delivered at scaffold only) |
| `memory/` | Project session logs |
| `package.json`, `bun.lock`, `variant.json` | Project runtime/generated state (dependency drift is handled by `sync-template-deps.ts` / the `update-bun-packages` skill, not the upgrade) |
| `src/` | Project source code |
| Project-only agents/skills | Not in template (prune manifests protect intentional forks) |

> Note: `docs/context.md` is **not** preserve-classified — it is version-synced through
> TEMPLATE TREE SYNC (see the variant context section in
> [skills/upgrade-project/SKILL.md](../../skills/upgrade-project/SKILL.md)).

#### Variant Delivery Classes (co-newbiz)

A variant can limit what an upgrade delivers. `scripts/lib/variant-delivery.ts` is the SSOT for these classes. It currently declares classes for `co-newbiz` only, the variant that ships a runnable application.

| Class | Upgrade behavior | co-newbiz paths (summary) |
|-------|------------------|---------------------------|
| `scaffold-only` | Never delivered. The project receives the path once, at creation | Application code (`app/`, `db/`, `mcp/`, `packages/`, `python/`, `docker/`, `tests/` and others), company content (`policies/`, `checklists/`, `templates/`, `legal-signoff/`), application documents (`docs/manuals/`, `docs/runbooks/` and others) |
| `add-if-missing` | Seeds an absent file. Never overwrites one | `industry-profiles/` |
| `upgrade-managed` | The categories above apply | `docs/governance/agents/`, `process/_template/`, and every path with no entry |

Port an application fix by hand. An upgrade that changes `agents/` prints the refresh commands for the generated files. Run those commands after the upgrade.

#### Disclaimer block in the README pair

The upgrade writes one marked block, `COMMON-DISCLAIMER`, into `README.md`
(English) and `README_ko.md` (Korean). The text comes from the same block in
`templates/common`. A new block goes to the end of the file; an existing one is
updated where it is, so you may move it. Nothing else in the README changes,
except the `Last Updated:` date of `README.md` and hash fields that were valid
before the write. The upgrade creates no README file.

Both files are left alone when either one has an edited block, its own
disclaimer or limitation-of-liability heading, or a broken marker pair (the last
is logged as a warning).

- **Opt out**: edit or empty the text between the markers and keep the markers.
  If you delete the markers too, the next upgrade adds the block again.
- **Commit on a later day**: the commit hook changes `Last Updated:` again, so
  the README hash check fails. Run `bun scripts/verify-readme-sync.ts --update-hashes`
  and copy the new hash into `translated_from_hash` in `README_ko.md`.

#### 📋 OVERWRITE Files (Governance)

Specific governance files unconditionally overwritten:

| File | Reason |
|------|--------|
| `docs/_common/security.md` | Security policy must match template |

### 3.2 Safety Mechanisms

1. **Pre-upgrade git stash**: Creates `pre-upgrade-snapshot-YYYYMMDD` stash entry before any changes
2. **`--dry-run` mode**: Full analysis with zero file modifications
3. **Security bootstrap verification**: Post-upgrade check of critical security files
4. **Recovery**: Run `git stash pop` to restore pre-upgrade state

---

## §4: Step-by-Step Upgrade Procedure

### Step 1: Check Current Template Version

```bash
cat <project>/.claude/template-version.txt
```

This shows the variant, version, and last upgrade date.

### Step 2: Preview Changes (Dry Run)

```bash
bun scripts/upgrade-project.ts <project-path> --dry-run
```

Review the output carefully:
- Files that will be LOCKED (overwritten)
- Files that will be MERGED (managed sections resynced)
- Docs that will be synced via TEMPLATE TREE SYNC (`NEW` / `UPDATE` / `⚠️ CONFLICT`), plus settings JSON merges
- Scripts/agents/skills that will be SYNC'd (version comparison results)
- Files that will be PRESERVED

### Step 3: Commit Local Changes

Before upgrading, commit any uncommitted work:

```bash
cd <project-path>
git add -A
git commit -m "chore: pre-upgrade commit"
```

### Step 4: Run Upgrade

```bash
bun scripts/upgrade-project.ts <project-path>
```

The tool will:
1. Create a pre-upgrade stash
2. Process LOCKED files (unconditional overwrite)
3. Process MERGE files (managed sections resynced)
4. Sync scripts, agents, skills (version-based) and the uncovered template tree (TEMPLATE TREE SYNC)
5. Update template-version.txt
6. Regenerate the skill graph and distribute platform skills
7. Verify security bootstrap

### Step 5: Verify Results

```bash
cd <project-path>
git status
git diff --cached
```

Review all changes. Verify that:
- Security hooks are intact (`.githooks/pre-commit` exists)
- `.gitleaks.toml` is present
- `.gitattributes` contains `eol=lf`

### Step 6: Commit Upgrade

```bash
git add -A
git commit -m "chore: upgrade template to vX.Y.Z"
```

### Rollback (If Needed)

```bash
git stash list          # Find the pre-upgrade stash
git stash pop stash@{0} # Restore pre-upgrade state
```

---

## §5: Decision Tree — When to Upgrade

```
Was the workspace template updated?
├── No → No upgrade needed
└── Yes
    ├── Is your project actively maintained?
    │   ├── Yes → Proceed with upgrade
    │   └── No → Defer; upgrade when resuming work
    │
    ├── Does the update include security fixes?
    │   ├── Yes → UPGRADE IMMEDIATELY (LOCKED files handle security)
    │   └── No → Schedule at convenience
    │
    └── Have you modified template-managed files?
        ├── Yes → Review dry-run carefully; stash local changes first
        └── No → Safe to upgrade directly
```

---

## §6: Known Limitations

| Limitation | Impact | Workaround |
|-----------|--------|-----------|
| No 3-way merge for SYNC files | Local modifications to scripts/agents/reference docs are overwritten (⚠️ CONFLICT is warned, template still wins) | Commit local changes before upgrade; manually merge after; pre-upgrade stash is the safety net |
| CLAUDE.md/GEMINI.md MERGE requires markers | If a project's file was ever hand-rewritten without preserving `COMMON-CLAUDE`/`COMMON-GEMINI` markers, the merge point is silently lost and the file drifts permanently (2026-08 co-price/co-abap incident) | `bun scripts/audit.ts` at the workspace root WARNs on marker-count drift for any `Projects/co-*` checked out locally; re-add the missing marker pairs manually (compare against `templates/common/CLAUDE.md`/`GEMINI.md`) |
| WORKSPACE seeds are delivered once | Template updates to seed files under `docs/designs/` etc. never propagate after first delivery (intentional — the directories are project-owned) | Hand-pick wanted changes from the template |
| Settings JSON merge can duplicate hook entries | When the template rewrites a hook that a project had also modified, the union merge keeps both copies | Visible and safe; delete the stale entry manually |

---

## §7: Troubleshooting

### CLAUDE.md/GEMINI.md not picking up template changes after upgrade

Check whether the project's file still has its `COMMON-CLAUDE:START`/`COMMON-GEMINI:START` marker comments intact: `grep -c "COMMON-CLAUDE:START" CLAUDE.md` (expect it to roughly match `templates/common/CLAUDE.md`'s count). If the count is 0 or noticeably lower, the file was likely hand-rewritten at some point without preserving the markers — `upgrade-project.ts` has had nothing to merge into ever since. Fix by manually re-wrapping the corresponding sections with `<!-- COMMON-CLAUDE:START -->` / `<!-- COMMON-CLAUDE:END -->` (or `COMMON-GEMINI`) to match `templates/common/CLAUDE.md`/`GEMINI.md`, then re-run the upgrade. `bun scripts/audit.ts` at the workspace root flags this automatically (WARN-only) for any `Projects/co-*` present on the local machine.

### "SKIP (no template)" for agent files

Some agent files in the MERGE list (automation-engineer, docs-writer, scaffolding-expert, security-expert) don't exist in templates. These are stale references that will be removed in a future version.

### Security bootstrap check fails

The tool auto-fixes `core.hooksPath`. For other failures:
- Verify `.gitleaks.toml` exists and is valid
- Verify `.gitattributes` contains `eol=lf`
- Verify `.gitignore` contains `.env`

### Unversioned project (no template-version.txt)

The tool will prompt for confirmation before proceeding. This is expected for projects created before version tracking was added.

---

## §8: Related Documentation

- [Upgrade Coverage Policy (ADR-0073)](../adr/0073-upgrade-coverage-policy.md) — the deliver-by-default coverage model and its audit gate
- [Upgrade Policy Coverage Design](../designs/2026-09-11-upgrade-policy-coverage-design.md) — gap inventory, decisions D1–D8, Phase C addendum
- [Upgrade Project Skill](../../skills/upgrade-project/SKILL.md) — pass table, managed-block markers, post-upgrade verification
- [Coverage Validator](../../scripts/check-upgrade-coverage.ts) — `bun scripts/check-upgrade-coverage.ts [--variant <name>] [--strict] [--json]`
- [Variant Creation Guide](../../skills/create-variant/SKILL.md) — Phase A: Creating new variants
- [Variant Promotion Guide](../../skills/promote-variant/SKILL.md) — Phase B: Promoting variants
- [New Project Scaffolding](../constitution/07-new-project.md) — Creating new L3 projects
- [Fork Model (ADR-0031)](../adr/0031-l1-l2-fork-model.md) — L1/L2 propagation philosophy
- [Variant Review Report (2026-07-14)](../reports/variant-review-report-2026-07-14.md) — Infrastructure audit results
