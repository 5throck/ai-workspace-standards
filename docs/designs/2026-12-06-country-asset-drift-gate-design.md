# Country-scoped asset / profile drift gate — design

- **Spec id**: 2026-12-06-country-asset-drift-gate-design
- **Status**: implemented
- **Date**: 2026-12-06
- **Version**: audit-country-assets.ts v1.0.0, audit.ts v2.77.0

## 1. Problem

`docs/workspace-schema.json` → `country_scoped_assets` registers every asset whose
function depends on one country's data systems (skills, scripts, env keys, directories,
agents). A project's jurisdiction is recorded in `docs/countries/ACTIVE.md`. The two
surfaces drifted apart in **both** directions and no gate detected either:

**Direction A — assets without a profile.** co-security, co-deck, co-design,
co-develop, co-game, co-learning and co-work are region-neutral (no `ACTIVE.md`) yet
carried the six KR env keys (`DART_API_KEY`, `LAW_API_OC`, `KOSIS_API_KEY`,
`DATA_GO_KR_API_KEY`, `ECOS_API_KEY`, `KRX_API_KEY`) in `.env` and `.env.sample`. They
arrived through a fleet-wide "env sample completeness" pass that pasted the country
block into the upgrade-preserved "Project-specific variables" zone. The scaffold-time
prune runs once at scaffold time; upgrade only prunes the template tree it delivers.
The preserved zone is exactly where the pruner never looks, so the assets survived
every later upgrade visit.

**Direction B — a profile that was never recorded.** co-safety is genuinely KR
(`regulations/KR/`, a registered KR directory, plus accepted ADRs adopting the `k-*`
skill family) but had no `ACTIVE.md`. A well-meaning cleanup read the absence of the
file as neutrality and removed legitimate assets. Absence of `ACTIVE.md` is therefore
**not** evidence of a neutral project; it is evidence of an unrecorded decision.

A one-day cleanup fixed the immediate damage by hand. Nothing prevented recurrence,
because the detection logic lived in one operator's head rather than in a gate.

## 2. Decision

### 2.1 Registry is the only asset list

The auditor reads `country_scoped_assets` from `docs/workspace-schema.json` at runtime.
No asset name is hardcoded. A registry entry added later is covered without touching
the auditor, and a wrongly registered asset can be corrected in one place. A missing
schema or missing `country_scoped_assets` block is an internal error (exit 2), not a
silent clean run — the registry is the SSOT, so the gate fails closed instead of
guessing.

Detected asset kinds match the registry keys:

| Registry key | Detection |
|--------------|-----------|
| `skills` | `<project>/{skills,.claude/skills,.gemini/skills,.agents/skills,.codex/skills,.hermes/skills}/<name>/` (first root wins, registry order) |
| `scripts` | `<project>/scripts/<name>*` — mirrors the scaffold pruner's glob |
| `env` | `<project>/.env` and `<project>/.env.sample` assignments for the registered keys, plus `# >>> country-scoped:<CC>` blocks in `.env.sample` |
| `dirs` | `<project>/<dir>` exists as a directory |
| `agents` | `<project>/agents/<name>.md` |

`docs/countries/<CC>.md` is jurisdiction **knowledge**, not an asset. It is never
flagged (ADR-0057 §4: profiles are carried by promotion, `ACTIVE.md` is not).

### 2.2 Profile resolution

`docs/countries/ACTIVE.md` is parsed tolerantly for the two formats in the fleet:

- one-line: `Active jurisdiction: KR — Republic of Korea.`
- bullet: `- **Active**: [KR](KR.md) — Republic of Korea, set 2026-12-06`

The result is one of four states: `country` (a code), `neutral` (an explicit
declaration such as `none`, `region-neutral`, `neutral`, `n/a`, `-`), `missing` (no
file), `unparsable` (file present, no declaration parsed). Explicit neutrality and a
missing file are deliberately distinct states — collapsing them is the Direction B
defect.

### 2.3 Findings

| Code | Severity | Fire condition |
|------|----------|----------------|
| `asset_country_mismatch` | error | profile country C, asset scoped to A ≠ C |
| `asset_without_profile` | error | neutral or missing profile, and a country-scoped asset is present |
| `profile_missing_with_assets` | error | no `ACTIVE.md` **and** country-scoped assets present — emitted once per project, plus `asset_without_profile` per asset |
| `profile_unparsable` | error | `ACTIVE.md` present but no declaration could be parsed |
| `missing_expected_asset` | warning | profile C, a registered C asset is absent |

`profile_missing_with_assets` carries the decision text: the gate tells the operator to
choose neutrality (remove the assets) or country scope (add `ACTIVE.md`). It does not
choose for them; the incident shows that both readings are plausible from the same
filesystem evidence.

`missing_expected_asset` is a warning on purpose: a country project may legitimately
opt out of one registered asset (for example a KR project with no `regulations/KR`
tree). Warnings never affect the exit code.

### 2.4 CLI surface

```
bun scripts/audit-country-assets.ts [--root <dir>] [--project <name>]...
                                    [--json] [--strict | --no-strict]
```

- `--root <dir>` — fleet root to scan (default `Projects`).
- `--project <name>` — repeatable filter; an unknown name is a usage error.
- `--json` — stable report object:
  `{version, generatedAt, root, projects:[{name, profile:{state,country,path,declared},
  findings:[{code,severity,asset,path,message}]}], summary:{projects,
  projectsWithFindings, cleanProjects, findings, errors, warnings, byCode}}`.
- `--strict` (default) — exit 1 when error-severity findings exist.
- `--no-strict` — print findings, always exit 0 (report mode).

Exit codes: `0` clean (or non-strict), `1` findings (strict), `2` usage/internal error.

Human output is the contract table `project | profile | finding | path`. Identical
`(project, code, path)` rows collapse to one line with an `xN` suffix (six KR env keys
in one `.env.sample` read as one row), while `--json` keeps one finding per asset.

Secret safety: env findings name the key and the file only. The auditor stops reading at
the assignment operator, and no value ever reaches stdout, stderr, or the JSON report.

## 3. Gate placement

`scripts/audit.ts` gains one auto-activating arm (v2.77.0), placed with the other
root-only gates after the upgrade-coverage gate:

- Activation discriminator: the fleet root `Projects/` exists **and**
  `scripts/audit-country-assets.ts` exists. A scaffolded project or L1 template
  context has no `Projects/`, so the arm self-skips cleanly and the delivered
  `audit.ts` stays byte-identical across tiers.
- The arm spawns the auditor with `--json --no-strict` and maps the report:
  exit 2 or unparsable output → one `Fail` (fail-closed); each error finding → one
  `Fail` row naming project, code, asset and path; warnings only → `Info` with the
  count; clean → `Pass`.
- Because it runs on every audit invocation, it gates both audit paths already in the
  pipeline: `dev-sync` step 3.9 (`audit.ts --spec-check --lifecycle-only`) and
  `qa-gate` step 1 (`audit.ts`).

The auditor is L0-only: it reads `Projects/` checkouts and has no L1 mirror. The wiring
block in `audit.ts` is delivery-safe (guarded by the fleet-root marker), which is why
the L1 mirror receives the identical block.

## 4. Non-goals

- **Fixing drift.** The auditor is read-only. It never edits a project, never removes an
  asset, and never writes `ACTIVE.md`. Cleanup is an operator or project-PM decision.
- **Deciding jurisdiction.** Direction B proves the gate cannot infer intent from the
  filesystem. `profile_missing_with_assets` forces the decision into the open.
- **Replacing the scaffold/upgrade pruners.** The pruners prevent new drift; this gate
  detects drift that entered through a path they do not cover (the preserved
  `Project-specific variables` zone, upgrade re-delivery of a registered agent).
- **Fleet membership policy.** Every immediate subdirectory of `--root` is scanned,
  including repositories excluded from script-parity membership (co-abap-plugin). A
  jurisdiction defect does not respect the parity exclusion list. The enumerator is
  therefore registered in `tests/unit/fleet-iteration-routing.test.ts`
  `ENUMERATOR_ALLOWLIST` as a non-membership scanner: its `Projects` token is only the
  CLI default for an arbitrary `--root`, and it reads no `co-` filter and no exclusion
  registry.

## 5. Verification

- `tests/unit/audit-country-assets.test.ts` — 25 tests over both directions, profile
  formats, opt-out warnings, env blocks, the profile-knowledge non-asset rule, the CLI
  exit codes, the JSON schema, the table contract, and secret non-leakage. Fixtures are
  built in a temp directory; the real `Projects/` tree is never used.
- Live run: `bun scripts/audit-country-assets.ts --root Projects`. The first run after
  the cleanup surfaced two residual drift sites (co-security `.env.sample` country
  block; co-work `agents/public-data-analyst.md` with no `ACTIVE.md`) that the manual
  pass had missed — evidence that the class recurs and needs a gate.
