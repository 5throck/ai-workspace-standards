# Design: test-suites.json manifest-level per-file budget surface (`fileBudgets`)

- **Spec id**: 2026-11-29-test-runner-manifest-file-budgets
- **Date**: 2026-11-29
- **Ticket**: U-20261129-008 (upstream request from Projects/co-newbiz; Design Gate direction requested by the ticket)
- **Status**: implemented (owner standing instruction: process the 2026-11-29 co-newbiz wave tickets; landed 2026-11-30)
- **Affected**: `scripts/test-runner.ts` v1.25.0 → v1.26.0 (+ byte-identical twin `templates/common/scripts/test-runner.ts`), `tests/unit/test-runner-manifest.test.ts` (validation + composition cases), `tests/unit/test-runner-order.test.ts` (manifest-budget ordering case)
- **Supersession note**: Projects/co-newbiz carries a marker-registered LOCAL-PATCH (U-20261129-008) on its delivered `scripts/test-runner.ts` — a `FILE_TIME_BUDGETS` row `"axe-sweep.test.ts": { suite: 900000, test: 60000 }` restored verbatim from its pre-delivery fork (v1.10.0, CI run 41258720879) after the T-20261129-017 wave delivered the fleet runner without a project row (CI kill at 300092ms, run 46260732555). This design gives that declaration a durable, delivered home in the project-owned manifest; once the delivered runner reaches co-newbiz, the local row is evicted and the manifest carries the budget.

## 1. Problem

Per-file time budgets have exactly one delivered home: the runner's `FILE_TIME_BUDGETS` table, which is fleet-curated (template-managed, Design-Gate-reviewed with CI evidence). A PROJECT-authored test file that legitimately needs more than its suite's default wall has no delivered-wave-durable declaration surface:

- The project's pre-delivery fork carried the row in its own runner copy; every upgrade wave overwrites the runner with the fleet table and the project row is lost (exactly what T-20261129-017 did to co-newbiz's `tests/scenarios/axe-sweep.test.ts`: killed at 300092ms by the builtin `scenarios` suite's 300000ms wall in run 46260732555/job 141339642277).
- ADR-0106's `test-suites.json` manifest cannot express a per-file budget: `SUITE_KEYS = name/type/dirs/command/os/sequential/timeout` and the v1.24.0 `timeout` key is per-target for the WHOLE suite, not per file.
- The manifest workaround of re-declaring a suite with a larger wall does not exist for this case: suite names may not shadow builtins (`RESERVED_SUITE_NAMES` includes `scenarios`), and `axe-sweep.test.ts` runs inside the builtin `scenarios` suite via `include`.

## 2. Surface choice: top-level `fileBudgets`, keyed by test-file basename

```json
{
  "version": 1,
  "include": ["scenarios"],
  "suites": [],
  "quarantine": [],
  "fileBudgets": {
    "axe-sweep.test.ts": { "suite": 900000, "test": 60000 }
  }
}
```

New OPTIONAL top-level manifest key `fileBudgets: Record<basename, { suite?: number; test?: number }>`.

**Why top-level and not per-suite keys.** The concrete blocked case is a file inside a BUILTIN suite (`scenarios`), and builtin suite entries cannot carry per-suite keys — attaching config to builtins would require a manifest shape change (inline builtin overrides or name-keyed side table) that is strictly larger than a top-level map. A top-level basename-keyed map is also exactly the `FILE_TIME_BUDGETS` shape lifted to project data: one declaration covers the file wherever it runs (builtin, declared, or moved between suites), which matches how the fleet table already behaves. Per-suite scoping was considered and rejected for these reasons; if a future need demands per-suite granularity it can be added as a separate optional key without breaking this one.

## 2.1 Resolution precedence (per slot, independent)

`resolveFileBudgets(file, suiteTimeoutMs, cliTimeoutMs, budgets, manifestBudgets?)` gains the manifest map as its final (optional) input; per-slot resolution:

1. Explicit `--timeout` CLI flag → both slots (unchanged, wins over everything).
2. `FILE_TIME_BUDGETS[basename(file)]` row → per-slot override (unchanged, wins over the manifest).
3. Manifest `fileBudgets[basename(file)]` → per-slot override (NEW).
4. Suite wall (builtin `timeout` field / declared v1.24.0 `timeout` key) → suite slot only (unchanged).
5. Hardcoded defaults → suite 120000 (bun-test) / 300000 (command+workspace), test `DEFAULT_TEST_TIMEOUT_MS` (unchanged).

**Fleet row > manifest row**: fleet `FILE_TIME_BUDGETS` entries are template-managed and carry Design-Gate CI evidence; a manifest value must not silently undercut a reviewed fleet row. A project needing a different budget for a file the fleet table already budgets files an upstream request (the same channel this ticket used) rather than overriding locally. The bun per-test ceiling keeps `DEFAULT_TEST_TIMEOUT_MS` unless slot 2 or 3 sets it. Both slots resolve independently (v1.24.0 semantics preserved): `{ "test": 60000 }` alone raises only the per-test ceiling and leaves the suite wall at the suite default.

**Manifest budgets are kill ceilings, not wall extensions for quarantine/reporting**: they flow through the same `resolveBudgets` closure as every other slot, so TIMEOUT messages, BUDGET-HEADROOM warnings, and the parallel dispatch math all use the effective budget with no new reporting paths.

## 2.2 Dispatch ordering

`orderLongestFirst` (v1.15.0) sorts budgeted files ahead of the tail. Manifest-budgeted files join that ordering: `executeFileStep` passes a merged view `{ ...manifest.fileBudgets, ...FILE_TIME_BUDGETS }` (fleet rows win the ordering key whole-object; ordering is a heuristic, the kill budgets themselves resolve per-slot via §2.1). Files budgeted only in the manifest therefore no longer start at the alphabetical tail.

## 2.3 Validation rules (added to `validateTestSuitesManifest`)

`MANIFEST_KEYS` grows to `["version", "include", "suites", "quarantine", "optOut", "fileBudgets"]`. For the new key (errors keep the existing `test-suites.json: ...` shape):

- Present but not a plain object → `"fileBudgets" must be an object mapping test-file basenames to { suite, test } budgets (ms)`.
- Key is not a plain basename (empty, or containing `/` or `\`, or a `..` segment, or a drive-letter prefix) → `fileBudgets "<key>": key must be a test-file basename, not a path`. The runtime looks files up by `basename(file)`, so a path-shaped key can never match — rejected fail-closed instead of silently dead.
- Value not a plain object → `fileBudgets "<key>": value must be an object with optional "suite" and "test" budgets (ms)`.
- Value with zero slots or an unknown inner key → `fileBudgets "<key>": value must set at least one of "suite", "test"` / `fileBudgets "<key>": unknown budget slot "<k>" ("suite" and "test" only)`.
- Slot present but not an integer > 0 → `fileBudgets "<key>": "suite" must be a positive integer (milliseconds)` (same for `test`).

**Backward compatibility**: the key is optional; every pre-existing manifest parses and validates identically (golden compare in the unit tests).

## 2.4 Template/test-suites.json examples

Not updated. The root manifest has no file needing the surface, and the field is optional — shipping an empty `fileBudgets: {}` example in every template would invite cargo-cult keys. The surface is documented in the runner header changelog (v1.26.0) and validated loudly; projects adopt it deliberately (co-newbiz does, in its own manifest, as part of patch retirement).

## 3. Acceptance criteria

1. A manifest declaring `fileBudgets` for a basename extends that file's effective kill budget inside a BUILTIN suite exactly per §2.1, proven behaviorally with the spawn harness (fixture file sleeping past a raised-per-test-budget slot is killed at the DECLARED budget, and the TIMEOUT message cites the declared ms; a sibling without a declaration keeps the builtin wall).
2. Precedence pins: fleet row > manifest > suite timeout > default, both slots independently; CLI flag still wins over everything.
3. Validation pins per §2.3, plus the backward-compat golden (all pre-existing shapes validate identically).
4. Ordering: a manifest-only budgeted file sorts ahead of the un-budgeted tail in `orderLongestFirst`.
5. `bun test tests/unit` green, typecheck clean, audit green, L1 twin byte-identical after propagation, VERSION_MANIFEST regenerated by the pipeline.

## 4. Test plan

- `tests/unit/test-runner-manifest.test.ts`: validation cases (valid map, path-shaped key, empty-object value, unknown slot, zero/negative/float/string slot, non-object value, non-object map) in a new describe block; behavioral spawn case for the builtin-suite kill budget (fixture `include: ["scenarios"]` with a sleeping file + `fileBudgets` — the killed TIMEOUT message must cite the DECLARED ms, proving the surface reaches builtin suites).
- `tests/unit/test-runner-declared-flags.test.ts`: composition cases extend the existing `resolveFileBudgets` contract block (manifest slot fills between fleet row and suite wall, per-slot independence, CLI still wins, sibling without a declaration stays on the suite wall) + the backward-compat golden grows a `fileBudgets`-bearing manifest that parses to the pinned object.
- `tests/unit/test-runner-order.test.ts`: manifest-only budgeted file joins the longest-first head via the merged-map argument.

## 5. Implementation sketch

- `TestSuitesManifest` += `fileBudgets?: Record<string, { suite?: number; test?: number }>`.
- `MANIFEST_KEYS` += `"fileBudgets"`; `validateTestSuitesManifest` gains the §2.3 block.
- `resolveFileBudgets` signature += `manifestBudgets?: Record<string, { suite?: number; test?: number }>`; per-slot chain §2.1.
- `executeFileStep`: closure binds `ctx.manifest.fileBudgets`; dispatch-order call passes the merged map (§2.2).
- `@version` 1.25.0 → 1.26.0 + header changelog entry; L1 twin via propagation; CHANGELOG.md [Unreleased] entry.
