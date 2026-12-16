# Fleet Backport Tooling Follow-ups Design

- **Spec ID**: `2026-12-16-fleet-backport-tooling-followups-design`
- **Status**: implemented
- **Date**: 2026-12-16
- **Owner**: automation-engineer
- **Related**: `docs/designs/2026-12-16-fleet-backport-commonization-skill-design.md`,
  `docs/designs/2026-12-15-backport-delivery-parity-gate-design.md`,
  `docs/designs/2026-08-28-project-template-backport-design.md`,
  `docs/designs/2026-10-28-instruction-ownership-backport-hardening-design.md`,
  `docs/decisions/DEC-20261106-02.md`, ADR-0031, ADR-0074.

## Problem

The 2026-12-16 fleet-backport-commonization pass closed the skill/doc/skill
backport gaps but left three concrete follow-ups:

1. `scripts/backport-diff.ts` had no non-context docs surface — `docs/**`
   changes fell into `other` (engagement/stays-project), hiding docs backport
   candidates. Its default `--base HEAD~1` also required manual base selection
   when local work spanned several commits or followed a template-upgrade wave.
2. No single validator compared project copies against template copies across
   all four backport asset classes. `scripts/lib/delivery-parity.ts` was scoped
   to ticket-resolution closure (`skills/**/*.md`, `agents/**/*.md`), and
   `scripts/fleet-script-parity.ts` covered scripts only.
3. co-consult's `python/requirements.txt` was project-ahead of its template
   (`pandas>=3.1.2,<4.0` vs `>=2.0,<3.0`). The operating question was whether
   co-consult needs Python at all and whether a uv-managed project could drop
   `requirements.txt`.

## Decision

### 1. `backport-diff.ts` v1.4.0 — docs surface + auto base

- Add surface `docs` for non-context `docs/**` files. Context docs
  (`docs/context.md`, `docs/<variant>.context.md`) and the five instruction
  files remain `context`; `skills`/`scripts`/`helpers`/`agents`/`other`
  semantics are unchanged.
- Make `--base auto` the default (explicit `--base <rev>` unchanged). Per
  project, auto resolves the latest commit whose diff changed
  `template-version.txt`'s `version=`/`variant=` lines
  (`git log -1 --format=%H -G '^(version|variant)=' -- template-version.txt`),
  so `upgraded=<timestamp>` workspace-sync commits are not mistaken for the
  upgrade boundary. Fallbacks: `HEAD~1`, then `HEAD` for single-commit repos.
  The resolved base and `baseSource` (`explicit` / `template-version` /
  `head-parent` / `head`) are emitted in the report header and JSON.
- Remember: a project whose HEAD *is* the last upgrade commit yields an empty
  `..HEAD` range (no post-upgrade local work) rather than showing the
  mechanical upgrade as project work.

### 2. `scripts/backport-parity.ts` v1.0.0 — cross-asset parity validator

Read-only, L0-only, fleet-membership via `listFleetProjects()`:

- Scope: `docs/**/*.md` (non-context, excluding `docs/lifecycle/**` project
  evaluation snapshots), `agents/**/*.md`, `skills/**/*.md` (excluding
  `SKILLS.md`), and `scripts/**/*` code/data extensions
  (`.ts/.mts/.cts/.mjs/.cjs/.js/.json`).
- Effective counterpart: variant L2 (`templates/<variant>/...`) then common L1
  (`templates/common/...`); project-only paths are counted as `unpaired` and
  skipped (backport-diff reports them as `project-only`).
- Markdown: reuses `evaluateDeliveryParity()` (`version-behind` →
  `project-ahead`; `< 0.85` project-line containment → `diverged`); adds
  `template-ahead` when template frontmatter version is newer or reverse
  line containment (`template lines in project`) is `< 0.85`. Small canonical
  template additions stay `in-sync`.
- Scripts: byte equality first; otherwise `@version` (or JSON `"version"`)
  classifies `project-ahead` / `template-ahead` / `diverged` (equal @version
  with different bytes = diverged), matching the hash-primary /
  version-classifier convention of `fleet-script-parity.ts`.
- Labels: `local-patch (id)` from canonical `LOCAL-PATCH` markers and
  `declared-fork` from `docs/templates/variant-shadow-allowlist.json`.
- WARN-soak default exit 0; `--strict` exits 1 when an unexplained
  `project-ahead` or `diverged` row exists. `--json` emits `schemaVersion`,
  `assets`, `totals`, and per-project `summary`/`rows`.
- Live baseline on 2026-12-16: 16 fleet projects, ~5,200 in-sync rows, fast
  (<2s). co-consult had 5 rows (2 template-ahead, 1 declared-fork
  i18n-specialist, 1 local-patch pm, 1 minor agents README_ko divergence).

### 3. co-consult Python necessity and uv assessment

**Python is required.** The variant's financial-statement-analysis pipeline is
`Bun TS orchestrators → python3` (`scripts/co-consult/financial-{pipeline,validate,normalize,kpi,driver-tree}.ts`
spawn `python/{validate,normalize,kpi,driver_tree}.py`), and all four Python
scripts import `pandas` for Class A Computational Integrity financial
calculations. There is no TypeScript replacement; deleting Python would break
the variant's stated architecture and compliance rule.

**uv mode determines whether `requirements.txt` can be removed:**

- **Current workspace integration expects `python/requirements.txt`.** Common
  CI gates Python setup on `hashFiles('python/requirements.txt')` and runs
  `pip install -r python/requirements.txt`; common `docs/context.md` and
  `variant.context.template.md` instruct installing that file; the co-consult
  dependabot config targets `/python` pip; the Python orchestrators spawn bare
  `python3` from PATH (not `.venv/bin/python`), so dependency visibility
  depends on the active/system interpreter.
- **uv pip-compatible mode (`uv venv` + `uv pip install -r python/requirements.txt`)**
  still requires `requirements.txt`; uv only replaces the installer.
- **uv project mode (`pyproject.toml` + `uv.lock` + `uv sync`)** would make
  `requirements.txt` redundant, but is a cross-cutting migration: CI must stop
  keying on `requirements.txt` and install/use the uv environment; docs and
  dependabot must move; orchestrators/CI must invoke `.venv` or `uv run`;
  `co-abap`'s standalone `setup.ts` assumes root `requirements.txt` or
  `pyproject.toml`, not `python/`. Defer until a shared L1 Python/uv provisioning
  design exists.

**Applied now:** align the template pin with the project's newer bound
(`pandas>=3.1.2,<4.0`) and update `templates/co-consult/python/README.md` with
the current pin plus the uv pip-compatible install command. Keep
`python/requirements.txt` as the dependency declaration. The co-consult
project's legacy HWP scripts are project-owned and were explicitly removed from
templates by `DEC-20261106-02`; their `olefile`/`python-hwpx` imports are not
template obligations and were not re-added.

## Files Changed

- `scripts/backport-diff.ts` (1.3.0 → 1.4.0), `scripts/SCRIPTS.md`,
  `scripts/README.md`, `templates/common/scripts/README.md`
- `scripts/backport-parity.ts` (new 1.0.0) + `tests/unit/backport-parity.test.ts`
- `tests/unit/backport-diff.test.ts`, `tests/unit/backport-port-candidates.test.ts`,
  `tests/unit/fleet-iteration-routing.test.ts`
- `skills/fleet-backport-commonization/SKILL.md` (1.0.0 → 1.1.0), lifecycle
  record, `skills/SKILLS.md`, platform mirrors, skill graph, VERSION_MANIFEST
- `templates/co-consult/python/requirements.txt` and `README.md`;
  `templates/CHANGELOG.md` `[Unreleased]` entry; `CHANGELOG.md` entry
- `docs/specs/registry.json` / `docs/specs/entries/` registration (spec
  `2026-12-16-fleet-backport-tooling-followups-design`)

## Verification

- `bun test tests/unit/backport-diff.test.ts tests/unit/backport-port-candidates.test.ts tests/unit/backport-parity.test.ts`
- `bun scripts/backport-parity.ts --project co-consult --assets docs,agents,skills,scripts`
- `bun scripts/backport-diff.ts --project co-consult --base auto --surfaces docs --json`
- `bun scripts/verify-scripts.ts --verify`, `bun scripts/validate-templates.ts`,
  `bun scripts/audit.ts`, `bun scripts/lifecycle-sync-audit.ts`,
  `bun scripts/validate-skills.ts`, `bun scripts/validate-md-language.ts`,
  `bun scripts/validate-docs-links.ts --all`, `bun scripts/sync-skill-registries.ts --check`,
  `bun scripts/verify-skill-graph.ts`, `bun scripts/check-upgrade-coverage.ts --strict`
- Root `/sync` PR and CI green.
