# Toolchain version SSOT — one `.tool-versions` per repo, CI reads it, exact pins only — design

- **Spec ID**: 2026-11-30-toolchain-version-ssot-design
- **Status**: Implemented (2026-11-30 — landed with ADR-0109 in the same PR)
- **Date**: 2026-11-30
- **Owner**: automation-engineer (owner directive: unified management of language runtime versions — bun first, python convention included, node documented — across workspace root, templates, and the 16-repo fleet)
- **ADR**: docs/adr/0109-toolchain-version-ssot.md
- **Tiers**: L0 (root) · L1 (templates/common) · L2 (templates/co-abap) · L3 (delivered fleet projects, 13 in this train)

## 0. Problem — the incident

Three simultaneous facts on 2026-11-30, none visible from any single file:

1. **No version pin file existed anywhere.** Root had no `.tool-versions`; nothing stated which bun version the workspace actually runs. Local bun was 1.4.5; root CI pinned 1.4.4 (test.yml, two spots) while three other root workflows pinned 1.4.0 — root CI was internally inconsistent against itself and against the local toolchain.
2. **Templates and all 16 fleet repos pinned `"1.4.x"`** (templates/common/ci.yml ×4, templates/co-abap/ci.yml ×4, every fleet ci.yml ×4–5). The range is the root cause of recurring lockfile drift: a GitHub-hosted minor bump inside the range made CI re-resolve a bun NEWER than the one that wrote the template-delivered `bun.lock`, and `bun install --frozen-lockfile` failed on repos whose locks were delivered under an older minor.
3. **No structural guard existed.** A new workflow could hardcode any bun version (or `latest`) and no check would fire.

## 1. Decision (summary)

1. **SSOT file `toolchain.json` at every repo root** — the single HAND-MAINTAINED machine SSOT. Minimal typed shape (validated in the check script; no separate schema file):
   ```json
   { "bun": "1.4.5", "node": "26", "python": "3.14" }
   ```
   Key rules per repo: root `{ "bun": "1.4.5", "node": "18" }` (node 18 until the held PR flips root to 26 — §3); `templates/common` + `templates/co-abap` + each in-scope fleet repo `{ "bun": "1.4.5", "node": "26" }` (fleet aligns to newest-viable LTS, §3); `python` key ONLY in co-architect (value per the newest-viable result — held `"3.14"`, §4); bun-only repos omit python.
2. **`.tool-versions` becomes a GENERATED artifact** (mise/asdf interop shim for local-dev auto-pinning): committed, never hand-edited, canonical content regenerated from the JSON by `bun scripts/toolchain-check.ts --sync`. Layering rationale: JSON = one hand-maintained SSOT that CI reads structurally; `.tool-versions` = derived ecosystem shim so mise/asdf users get auto-pinning for free; drift between the two is a check failure, so they cannot diverge silently.
3. **CI reads the JSON via PREINSTALLED node** — structural guarantee that the file equals the runtime. Every `oven-sh/setup-bun` use is preceded by a read-step and consumes its output:
   ```yaml
   - name: Read pinned toolchain
     id: toolchain
     shell: bash
     run: echo "bun=$(node -p "require('./toolchain.json').bun")" >> "$GITHUB_OUTPUT"
   - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0
     with:
       bun-version: ${{ steps.toolchain.outputs.bun }}
   ```
   Reading via `node -p` solves the chicken-and-egg problem (bun is NOT yet installed at read time) and avoids jq (root test.yml documents jq is not preinstalled on all runners). The same pattern reads the node line (`require('./toolchain.json').node`) for the setup-node step. The setup-bun SHA is unchanged (already SHA-pinned everywhere). `shell: bash` is mandatory: Windows runners default to pwsh and command substitution is bash.
4. **Exact-pin-only policy**: JSON values must match strict patterns (`bun` `X.Y.Z`, `node` `N`, `python` `X.Y[.Z]`); ranges (`1.4.x`) and `latest` are forbidden and fail the guard.
5. **Guard `scripts/toolchain-check.ts`** (root + templates/common byte-identical; delivered to scaffolds), v2.0.0: reads `Bun.file("toolchain.json").json()` with a typed + validated shape — hand-rolled validation instead of the house zod convention, recorded deviation: the script is DELIVERED to every scaffold and several fleet repos do not carry zod as a dependency, so a zod import would crash delivered CI. Checks: (a) JSON exists/parses/typed, exact versions only; (b) every workflow bun setup uses the JSON-output form + read-step per setup (no hardcoded `bun-version:` anywhere), and every CI node reference matches the repo's own JSON node key (SSOT-output expression via setup-node, or the literal `<major>.x` matrix mapping bound to branch-protection required check names); (c) the generated `.tool-versions` is byte-equal to the canonical `--sync` output from the JSON; (d) local `bun --version` drift is **warn-only**. `--sync` mode regenerates `.tool-versions` from the JSON (the only sanctioned writer).## 2. Converted inventory (this train)

| Tree | Files |
|---|---|
| Root | `toolchain.json` (hand SSOT) + `.tool-versions` (generated shim); 7 workflows converted (test.yml ×2 spots + check step, external-deps-drift, nightly-tickets, weekly-health-check, nightly-scaffold-e2e, edu-sync); `scripts/toolchain-check.ts` |
| templates/common | `toolchain.json` + `.tool-versions` (generated); ci.yml ×4 spots + check step; `scripts/toolchain-check.ts` (byte-identical to root) |
| templates/co-abap | `toolchain.json` + `.tool-versions` (generated); ci.yml ×4 spots + check step (co-abap projects receive the guard script from the common tree) |
| Fleet (13) | per repo: `toolchain.json` + generated `.tool-versions` (`bun`+`node 26`; co-architect + held `python 3.14`), ci.yml SSOT conversion, check step in first job, `scripts/toolchain-check.ts` copy; co-deck additionally gains node read+setup steps (the only confirmed fleet node user, §3) |
| Deferred (3) | co-abap, co-safety, co-export — defect train in flight on their PR branches; follow-up PR after those merge |

The directive enumerated 5 root workflows; 7 exist with bun pins — all 7 converted (the design text "replace every hardcoded bun-version" is read literally; converting only 5 would leave the exact inconsistency this train exists to remove).

## 3. Node — tiered reality, one coordinated root upgrade path

- **Root** documents CURRENT pinned reality: `.tool-versions` `node 18` ↔ test.yml matrix `node-version: [18.x]`, a consistent pair the guard cross-checks. The matrix value is a branch-protection **required check name** (`test (ubuntu-latest, 18.x)`); changing it silently blocks all PR merges (docs/designs/2026-08-30-project-review-remediation-design.md). Node 18.x passed EOL (Apr 2025) but the required-check coupling freezes it until a coordinated move. Root CI installs no node — runners' preinstalled node satisfies the `scripts/contained-run.ts` spawn; the SSOT line is documentation/consistency, never an install source (no setup-node at root).
- **Templates + fleet standardize on node 26 "Lithium"** (latest LTS as of 2026-11-30, v26.13.1): `.tool-versions` `node 26` at templates/common, templates/co-abap, and all in-scope fleet repos.
  - **Real node users get determinism**: their ci.yml test jobs gain a `Read pinned node toolchain` step + SHA-pinned `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0` consuming `node-version: ${{ steps.node-toolchain.outputs.node }}`. Fleet verification (grep of scripts/tests/package.json/test-suites.json, excluding `node:` stdlib imports, comments, and `@types/node`): **co-deck CONFIRMED** (`test:smoke` runs `node scripts/co-deck/tests/theme-browser-smoke.browser.mjs`; theme-visual-regression spawns node) — pilots with the setup step; **co-learning, co-newbiz FALSE** (only `node:child_process` imports run under bun, hook-command comments, `@types/node` types); **co-abap FALSE** (tsconfig `types: ["node"]`); all remaining repos FALSE (`typeof node` variables). Only co-deck gains a setup step.
  - templates/common/ci.yml (and its co-abap mirror) gain the same node steps in `unit-tests` + `unit-tests-os`, so future scaffolds are node-deterministic from day one.
- **Transient divergence is documented, not hidden**: root pins 18 while fleet/templates pin 26 until the held root PR merges. Resolution path: the stacked branch `chore/node-26-lts-upgrade` (root only; SSOT line → `node 26`, matrix → `[26.x]`) holds an OPEN PR that is merge-blocked BY DESIGN until the owner performs the coordinated step — update GitHub branch-protection required check names in lockstep (`test (ubuntu-latest, 18.x)` → `... 26.x ...`), verify the required checks re-register, then merge. Root then matches fleet at 26. No branch-protection change is attempted by this train.

## 4. Python — newest-viable with recorded evidence (co-architect)

Python joins the SSOT only where a repo actually uses python; today exactly one fleet repo: co-architect (`pyproject.toml` `cad-intelligence`, `requires-python = ">=3.11"` floor with heavy native deps; local `.venv` ran Python 3.14.7; no CI python steps — the ci.yml placeholder comment marks the intended slot, so co-architect's python is local-dev/SSOT-managed until a CI pytest job is added).

**Adoption procedure (the owner's A-train newest-viable rule), executed 2026-11-30**:
1. Tried `python 3.15`: `uv venv --python 3.15` + `uv sync --all-extras` on CPython 3.15.2 (homebrew). **FAILED — recorded wheel evidence**: `Distribution torch==2.14.0 @ registry+https://pypi.org/simple can't be installed because it doesn't have a source distribution or wheel for the current platform` — torch 2.14.0 ships cp311/cp312/cp313/cp314/cp314t wheels only, no cp315, no sdist. Source-build = failure per the newest-viable rule; the A-train's validation (lxml/pydantic/pyobjc) did not cover this dep class.
2. **HELD at `python 3.14`** — matching the working 3.14.7 venv (restored and verified intact: torch 2.14.0, pandas 3.0.6 import clean). `.python-version` created with `3.14`; `.tool-versions` carries `python 3.14`. `requires-python` floor stays `>=3.11` (floor semantics; no pyproject edit).
3. The A-train repos (`/Users/techcross/git/project`: html2ppt, base-mcp, apfel-mcp, QuickDL) carry `.python-version: 3.15` — 3.15 IS adopted where viable; holds carry evidence.

## 4. Python convention

`python` joins the SSOT where a repo actually uses python. Today that is exactly one fleet repo: co-architect (`pyproject.toml`, no `.python-version` prior). The value mirrors the owner's A-train (`/Users/techcross/git/project`), which has adopted a newest-viable python: all four A-train repos carry `.python-version: 3.15` (html2ppt, base-mcp, apfel-mcp, QuickDL) — co-architect's line is `python 3.15`. Future python-using repos follow the same rule: mirror the A-train value at adoption time.

## 5. Guard wiring decisions

- Root: one step `bun scripts/toolchain-check.ts` in test.yml's test job (after Setup Bun, before Install dependencies — no deps needed).
- templates/common: the check step rides the delivered ci.yml first job; `templates/co-abap/ci.yml` gets the same step and resolves the script from the common tree at scaffold time.
- Fleet: the toolchain-check step is wired in all 13 repos — the fleet ci.yml shape is uniform (checkout → setup-bun → install → audit), so a one-line step is low-risk; the pilot proves it with real CI before propagation. Deliberate deviation from "optional" in the dispatch brief: the marginal cost is one file + one step per repo and it gives every project the same fail-closed guard; recorded here per the brief's "document this choice" instruction. co-deck additionally gains the node read+setup steps in its test jobs (the only confirmed fleet node user, §3).
- Legacy project-local validators (`Projects/co-design/scripts/validate-ci-bun-pins.ts`, `Projects/co-develop` sibling + their tests): treat an unparseable `bun-version:` value as WARN, not FAIL — the `${{ }}` expression prints one WARN and exits 0, so fleet CI stays green with no edits to those local audit scripts. A future train may teach them the SSOT form; not in scope here.

## 6. Delivery mechanism (verified, no contract change)

`docs/templates/common-contract.json` enumerates agents/skills only; template file delivery is tree-copy based (`scripts/new-project.ts` archives `templates/common/` + `templates/<variant>/` and copies both; skip lists `NEW_PROJECT_COPY_SKIP_ENTRIES` / `NEW_PROJECT_WORKSPACE_ONLY_FILES` verified — `.tool-versions` and `.github/workflows/ci.yml` are not skipped). So `templates/common/.tool-versions` lands in every NEW scaffold automatically; EXISTING projects receive it through upgrade-project delivery and (this train) direct fleet PRs. No new-project.ts, contract, or skip-list edits required.

## 7. Bump mechanics (the whole point)

To upgrade bun fleet-wide: edit the `bun` value in root `toolchain.json`, `templates/common/toolchain.json`, and each fleet `toolchain.json` (or let upgrade-project deliver the template copy); run `bun scripts/toolchain-check.ts --sync` per repo to regenerate the `.tool-versions` shim; CI picks the new version up automatically because every workflow reads the JSON; lockfiles regenerate on the next `bun install` (expected settle: repos whose locks were delivered under 1.4.0/1.4.4 re-resolve once under the exact pin and commit the settled lock in the same PR). Same mechanics for node: JSON node value + test.yml matrix in ONE PR at root (branch-protection coordination per §3). Never hand-edit `.tool-versions` (the guard fails on shim drift) and never hand-edit a lockfile.

## 8. Consequences

- Root CI internal inconsistency (1.4.0 vs 1.4.4) is gone: all 7 root workflows now consume one number.
- Floating minors are structurally impossible: a `"1.4.x"` pin fails toolchain-check, and CI can no longer resolve a bun outside the SSOT.
- Upgrade = one-file change per repo, propagated by upgrade-project delivery; the guard makes drift loud at CI time.
- Known follow-ups (not this train): the deferred trio (co-abap/co-safety/co-export) receives the identical changeset after the defect train's PRs merge; the node-26 stacked PR waits on owner branch-protection sync; the A-train python tracking stays manual (convention, not machinery).

## 9. Non-goals

- **shell**: POSIX-compat + shellcheck conventions only; no SSOT line (runners own their shell).
- **PowerShell**: 5.1/pwsh 7 dual-compat syntax convention only (see root workflow Windows steps); no version management.
- **Rust**: vendored third-party hermes-agent inside the services/co-workspace docker runtime — managed by the vendored project at docker-build level.
- **perl/lua**: false positives — email/data files, not runtime dependencies.
- **setup-node steps**: never added; node stays spawn-only (§3).
