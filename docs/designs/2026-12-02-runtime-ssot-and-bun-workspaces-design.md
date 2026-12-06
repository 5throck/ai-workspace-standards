# Design: Runtime SSOT Coverage and Bun Workspaces Review for Multi-Manifest Projects

- **Date**: 2026-12-02
- **Status**: approved (partly implemented). Shipped: **A0** (`dependency-audit.ts` v1.4.0 audits every manifest directory with an auditable lockfile) and **B1** (ADR-0109 Amendment 1: Dockerfile base images, `setup-python`, `.python-version` and `engines` surfaces, enforced from `toolchain-check.ts` v2.3.0). Open: **A1** Dependabot manifest coverage, **A2** bun workspaces (gated per project by §5.3 — do not convert co-security), **B2** per-project remediation and the **B3** enforce flip.
- **Scope note (2026-12-07)**: this title no longer claims to be an ADR-0109 amendment. Part B produced that amendment (ADR-0109 Amendment 1, decisions 9-13). Part A is a script-and-gate decision recorded here, not an ADR amendment — commit `72e49d801`'s "ADR-0109 A0" label names this document's Phase A0, not an amendment to ADR-0109.
- **Author role**: template-architect
- **Baseline**: workspace `origin/main` at `915fe487e`. Fleet repositories, read with `git show origin/main:<path>` after `git fetch`: co-security `66ede98`, co-game `8c6e9e6`, co-newbiz `90f84952`, co-price `f04eeb7`, co-learning `1360010`, co-work `65160a5`, co-architect `7ad8427`, co-consult `f32e04d`, co-abap `1cef493`, co-design `cc0b959`. Every `file:line` citation below is against these commits.
- **Related**: ADR-0109 (`docs/adr/0109-toolchain-version-ssot.md`), `docs/designs/2026-11-30-toolchain-version-ssot-design.md`, `docs/designs/2026-12-01-toolchain-upgrade-and-browser-consolidation-design.md`, `templates/common/scripts/dependency-audit.ts` (v1.3.0), `scripts/lib/upgrade-policy.ts` (v1.59.0)
- **Method**: static reading only. No `bun install`, no image build, no CI run. Vendor claims are cited by URL in §14. Anything not confirmed by a file or a vendor page is marked **UNVERIFIED**.

---

## 0. Conclusion

**Part A (one bun install per repository?)**

1. The real defect is not that a repo has two installs. The defect is that **the second manifest's runtime dependencies are never vulnerability-audited**, and the CI check named "Dependency Audit" still passes. The same defect exists in co-security, co-game, co-newbiz, co-design, co-architect, co-abap-plugin, and the workspace root itself (`services/co-workspace`). Dependabot does not raise security updates for bun ([GitHub docs](https://docs.github.com/en/code-security/dependabot/ecosystems-supported-by-dependabot/supported-ecosystems-and-repositories), §3.1), so the audit gate is the only transitive-vulnerability control.
2. **Phase A0 (now, low risk):** teach `dependency-audit.ts` to audit every manifest directory that carries an auditable lockfile, using the same discovery rule the delivered `unit-tests` job already uses for installs. This is one L1 script change plus one ci.yml install-step change. It closes the gap fleet-wide on the next upgrade. A project-local stopgap job for co-security works today with zero script changes (§5.1).
3. **Phase A1:** bring Dependabot coverage up to the manifest set. co-newbiz's 15-dependency `app/web-next` has no Dependabot entry. co-game's duplicated bump PRs are a Dependabot grouping problem before they are a workspaces problem.
4. **Phase A2 (gated, per project):** move to bun workspaces only where a project passes the decision gate in §5.3. **Do not convert co-security now.** It has one service, the service image is the shipped artifact, and workspaces would add a repo-root Docker context, make the template-seeded root `overrides` apply to the service, and switch the default linker to isolated (its lockfiles carry `configVersion: 1`). It would buy only one fewer install step. co-game is the only plausible candidate, and its sub-app manifests are **template-owned** (SYNC), so its conversion is an L2 template decision, not a project edit.

**Part B (runtime SSOT)**

5. ADR-0109 covers `toolchain.json`, `.tool-versions`, `setup-bun`, `setup-node`, and the node matrix. It does not cover Dockerfile base images (5 Dockerfiles, all floating: `oven/bun:1`, `oven/bun:1.4`, `oven/bun:1-alpine`, `node:22-slim` against SSOT node 26), `setup-python` (2 literal pins in repos with no `python` key), `.python-version`, `engines` ranges (co-abap restates bun as exact `1.4.5`), or prose that restates versions (root README still says CI pins bun `1.4.4`).
6. **Phase B0:** fix the stale docs and ADR text. No machinery.
7. **Phase B1:** amend ADR-0109 (no new SSOT) and extend `toolchain-check.ts` to v2.2.0 with four **warn-only** checks:
   - Dockerfile base-image tags (`ARG BUN_VERSION=<pin>` before `FROM`, mirrored by `--sync`)
   - `setup-python` read-step form
   - `.python-version` parity
   - an `engines` / `requires-python` "admits the pin" check
8. **Phase B2:** per-project remediation PRs. **Phase B3:** flip the new checks to enforce in v2.3.0 once the fleet reports zero WARN.
9. Leave alone: lockfile versions, `requires-python` floors, the vendored `HERMES_TAG`, distro `python3` from apt, GitHub Action version pins, and skill-bundled helper `.py` files.

---

## PART A: Multi-manifest bun projects

## 1. Current state, verified

### 1.1 co-security

| Fact | Evidence |
|---|---|
| Root manifest: deps `js-yaml`; devDeps `@types/node ^26.6.11`, `typescript ^7.0.2`; `engines.bun ">=1.4 <1.5"`; `overrides` `hono >=4.12.25`, `esbuild >=0.28.1`; no `workspaces` key | `package.json:36-50` |
| Root overrides are template-seeded, not a co-security decision | `templates/common/package.json:48-51` (L0) carries the identical block |
| Service manifest: deps `drizzle-orm`, `hono ^4.12.25`, `nodemailer`, `pdfkit`, `postgres`, `zod`; devDeps `@types/bun`, `@types/nodemailer`, `@types/pdfkit`, `typescript`; `engines.bun ">=1.1.0"` | `services/assessment-service/package.json:7-32` |
| Both lockfiles: `lockfileVersion: 2`, `configVersion: 1` | `bun.lock:2-3`, `services/assessment-service/bun.lock:2-3` |
| Root tsconfig has `jsxImportSource: hono/jsx` and **no `include`**, so a root `tsc` would compile `services/**` too. Service tsconfig includes only `src/` and `test/` | `tsconfig.json:1-14`, `services/assessment-service/tsconfig.json:15` |
| Service CI installs and runs inside the service directory: `fetch:font`, `design:lint`, `typecheck`, `bun test`. It is path-filtered to the service directory and its own workflow file. It reads the root `toolchain.json` | `.github/workflows/assessment-service.yml:7-17, 23, 31-52` |
| Image build context is the service directory, with GHA cache | `.github/workflows/assessment-service.yml:117-125` |
| Dockerfile: `FROM oven/bun:1.4` / `oven/bun:1.4-slim`; `COPY package.json bun.lock`; `bun install --frozen-lockfile --production` | `services/assessment-service/Dockerfile:3-8` |
| Compose builds with `build: .` from the service directory | `services/assessment-service/docker-compose.yml:14` |
| Dependabot: two `bun` entries (`/` and `/services/assessment-service`) plus `github-actions` | `.github/dependabot.yml:3-14` |
| Root ci.yml `dependency-audit` job installs the root only, then runs the gate | `.github/workflows/ci.yml:77-79, 93` |
| Root ci.yml `unit-tests` already installs **every** nested `bun.lock` directory (find, depth 2 to 4) | `.github/workflows/ci.yml:170-172` |
| The service test suite is declared to the fleet runner, so service tests run twice: in ci.yml through `test-runner.ts`, and again in `assessment-service.yml` | `test-suites.json` (suite `assessment-service`, dirs `services/assessment-service/test`) |
| No `.github/dependency-waivers.toml` | `git show` fails with "does not exist" |

### 1.2 The audit gate resolves exactly one manifest directory

`templates/common/scripts/dependency-audit.ts` (byte-identical root copy `scripts/dependency-audit.ts`):

- `resolveManifestDir` returns the root if `package.json` exists there, otherwise `scripts/`, otherwise null (`:360-365`).
- `main` audits only that directory (`:465`, `:484`, `:493`).
- If the winning directory has no lockfile, the gate reports NOT-APPLICABLE and passes (`:484-490`). **It never falls through to another directory.**
- The waiver file path is cwd-relative: `.github/dependency-waivers.toml` (`:82`).
- Waiver version pinning reads `node_modules/<pkg>/package.json` under the manifest directory. A missing package downgrades to a WARN, not a failure (`installedVersion` `:259-268`, `matchWaivers` `:287-291`).

The delivered ci.yml `dependency-audit` job installs only when a root `bun.lock` exists (`templates/common/.github/workflows/ci.yml:77-79`). The `unit-tests` job in the same file loops over nested lockfiles (`:167-180`). **The fleet already decided that nested lockfiles are normal (U-20261002-001). Only the audit job never caught up.**

### 1.3 The same pattern across the fleet and L0

| Repo | Manifests (package.json, lockfile) | Audited today | Dependabot dirs |
|---|---|---|---|
| L0 workspace root | `/` (lock v1), `services/co-workspace` (lock v2) | `/` only (inline `bun audit` grep, `.github/workflows/test.yml:78-93`; `services/co-workspace` is installed only for typecheck, `:165-175`) | `/` only (`.github/dependabot.yml`) |
| co-security | `/`, `services/assessment-service` | `/` only | `/`, `/services/assessment-service` |
| co-game | `/`, `projects/{bubble-bobble,donkey-kong,pacman,portal}` (each has a lock) | `/` only | all 5 |
| co-newbiz | `/`, `app/web-next` (15 deps / 8 devDeps), `mcp/co-newbiz` (2 deps), `packages/core-scoring` | `/` only | **`/` only**, so `app/web-next` gets neither audit nor version updates |
| co-design | `/`, `playground` | `/` only | `/`, `/playground` |
| co-architect | `/` (0 deps, **no lock**), `scripts/` (1 dep, lock) | **nothing**: root wins `resolveManifestDir`, has no lock, so NOT-APPLICABLE; `scripts/` is never reached | n/a (not checked) |
| co-abap-plugin | `/`, `scripts/` | `/` only (fleet non-member, no `toolchain.json`) | n/a (not checked) |
| co-deck | `/` lock; `scripts/package.json` without lock | `/` | n/a |

Concrete proof that the gap is live: co-game Dependabot PR #112 (created 2026-12-02) changes only `projects/pacman/bun.lock` and `projects/pacman/package.json` (typescript 5.9.3 to 7.0.2). Its "Dependency Audit" check is **SUCCESS**, but that job audited the root lock, which the PR did not touch. co-game has 15 open Dependabot PRs: 14 bun bumps duplicated across `projects/*` for vite, vitest, `@vitest/coverage-v8`, and typescript, plus 1 github-actions bump (`gh pr list`, 2026-12-02).

### 1.4 How upgrade-project classifies these files

Verified by calling `resolveClaim()` from `scripts/lib/upgrade-policy.ts` at the baseline:

| Path | Policy |
|---|---|
| `package.json` (root) | `PROJECT_STATE`: never written by upgrade (`:734`, `:845`) |
| `services/assessment-service/package.json`, any nested `bun.lock` | `SYNC`, VARIANT ASSET DIRS (`:967`). Inert for co-security because `templates/co-security/` carries no `services/` tree |
| `projects/pacman/package.json`, `projects/pacman/bun.lock` (co-game) | `SYNC`, VARIANT ASSET DIRS. **Template-delivered**: `templates/co-game/projects/*/{package.json,bun.lock,tsconfig.json}` exist at L0 |
| `toolchain.json` | `JSON_MERGE` (`:593-600`) |
| `.github/workflows/ci.yml` | `MERGE_MANAGED`: template jobs authoritative, `PROJECT-JOBS` region preserved (`:786-795`) |
| `.github/dependabot.yml`, `Dockerfile`, extra workflow files | `SYNC` by **default fallback**. Today this is inert only because no template ships these files |

Two consequences follow:

- **co-game:** Dependabot bumps applied in the fleet repo to `projects/*/package.json` compete with the template copy on the next upgrade. The SYNC conflict handling decides which side wins; that path is not traced here (**UNVERIFIED**).
- **Any future template-shipped `dependabot.yml`** would hit the SYNC fallback and overwrite project-specific directory lists. Reclassify it before a template ever ships one (§5.2).

## 2. What workspaces would change: mechanics verified from vendor docs

- Bun reads overrides **only from the root `package.json`**, not from workspace packages ([bun overrides](https://bun.com/docs/install/overrides)).
- Isolated installs are the default for **workspace projects whose lockfile has `configVersion = 1`**. Existing projects with `configVersion = 0` stay hoisted. Non-workspace projects are hoisted either way ([bun isolated installs](https://bun.com/docs/install/isolated)). Both co-security lockfiles are `configVersion: 1`, so adding a `workspaces` key would switch the default linker to isolated unless `--linker hoisted` or bunfig pins it.
- `bun install --filter <pkg>` installs a subset. The docs do **not** describe how `--filter` combines with `--production` or `--frozen-lockfile` (**UNVERIFIED**). The docs do state that `--frozen-lockfile` works on a pruned monorepo checkout: a workspace whose `package.json` is missing is skipped with a note ([bun install](https://bun.com/docs/pm/cli/install)). Whether 1.4.5 specifically has that behavior is **UNVERIFIED**; the docs track latest.
- A workspace can be `selfContained` (a hoisting barrier), but only under the hoisted linker ([bun workspaces](https://bun.com/docs/install/workspaces)).
- Lockfiles with nested or version-scoped override rules are written as `lockfileVersion 3` ([bun overrides](https://bun.com/docs/install/overrides)).

## 3. Dependabot facts

### 3.1 Bun lockfile support

- Bun is supported for version updates. **Security updates: Not supported.** Supported versions `>=v1.1.39`. Only the text `bun.lock` is supported, not `bun.lockb` ([supported ecosystems](https://docs.github.com/en/code-security/dependabot/ecosystems-supported-by-dependabot/supported-ecosystems-and-repositories)).
- Lockfile v2/v3 support landed in dependabot-core PR #16485, "Support Bun 1.4 and lockfile versions 2 and 3", merged 2026-10-06; it bumps the updater to bun 1.4.2 ([PR #16485](https://github.com/dependabot/dependabot-core/pull/16485)).
- Empirically, co-game PR #112 updated a `lockfileVersion: 2` lock on 2026-12-02. v2 locks work in practice.

### 3.2 Workspaces

The GitHub docs page has **no bun workspace statement**. Community reports say a single `directory: "/"` entry covers a bun workspace monorepo with one root `bun.lock` ([dependabot-core #6528](https://github.com/dependabot/dependabot-core/issues/6528)). Related issues report lockfile-update gaps in workspace setups ([#14223](https://github.com/dependabot/dependabot-core/issues/14223)), and catalog support was a separate PR whose merge state is unknown ([#14418](https://github.com/dependabot/dependabot-core/pull/14418)). **Treat bun workspace support in Dependabot as UNVERIFIED.** It must be proven in a spike repository before any conversion.

### 3.3 Grouping across directories

The options reference says `directories` supports globs, and that `group-by: dependency-name` creates one PR per dependency across the listed directories (version updates only; all directories must share one ecosystem) ([options reference](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference)). The page does not say whether `group-by` covers the `bun` ecosystem (**UNVERIFIED**).

### 3.4 Alerts

A third-party post reports that the dependency graph does not read `bun.lock`, so alerts see only `package.json` ([charpeni.com](https://charpeni.com/blog/the-bun-dependabot-gap-dependabot-alerts-dont-see-bun-lock)). This source is not first-party (**UNVERIFIED**). If it is true, the audit gate matters even more.

## 4. Options evaluated

**Option 1: Keep installs separate and close the audit gap.** Variant 1a extends the gate to multiple manifest directories (L1). Variant 1b adds an audit job per project.
**Option 2: Bun workspaces.** A root `workspaces` entry and one root `bun.lock`.
**Option 3: Hybrid.** Separate installs and lockfiles, but shared governance: multi-manifest audit, the toolchain SSOT, and Dependabot entries plus grouping per manifest. Workspaces only where §5.3 says so.

### Bun `overrides`
- **Option 1:** Root overrides stay dead for the root; the root has no hono or esbuild. The service has no overrides at all, because the service is its own install root.
- **Option 2:** Root overrides become **live for the service**. `hono >=4.12.25` has no upper bound, so a future hono 5 would satisfy it on the next lock regeneration. That is a silent major bump risk; it would need `^4.12.25`. Service-specific overrides must move to root.
- **Option 3:** Same as Option 1.

### Hoisting and linker
- **Option 1:** No change.
- **Option 2:** `configVersion: 1` plus workspaces means the **isolated** linker by default. Transitive packages are not at `node_modules/<pkg>`, so waiver version pinning (`installedVersion`) degrades to WARN for transitive waivers (`dependency-audit.ts:287-291`). Pinning `linker = "hoisted"` avoids this but brings hoisting surprises across members.
- **Option 3:** No change.

### Type conflicts (`@types/bun` vs `@types/node`)
- **Option 1:** Latent today: TS auto-includes every `@types/*` visible walking up directories, and the root `node_modules/@types` is above the service.
- **Option 2:** Under hoisted, root `node_modules/@types` holds bun, node, nodemailer, and pdfkit, so any root-level `tsc` sees bun globals. `@types/node` collapses to one version (service lock has 26.6.2 transitively; root wants `^26.6.11`; compatible). Mitigation: `"types": ["bun"]` in the service tsconfig, and `include`/`exclude` in the root tsconfig.
- **Option 3:** Same as Option 1. The mitigation is still worth doing.

### tsconfig
- **Option 1:** Unchanged. Root tsconfig already over-includes (`tsconfig.json` has no `include`), but nothing in CI runs a root `tsc` (template ci.yml has no typecheck job).
- **Option 2:** The root tsconfig needs `exclude: ["services"]`, or project references.
- **Option 3:** Unchanged.

### Test discovery (`scripts/test-runner.ts`)
- **Option 1:** Unchanged. The runner spawns `bun test <file>` with **no `cwd`**, so it runs from the repo root (`templates/common/scripts/test-runner.ts:624-631`); module resolution walks up from the test file.
- **Option 2:** Resolution still works. Under isolated, the member's `node_modules` holds symlinks into root `node_modules/.bun` (**UNVERIFIED** by run). The nested-lock install loop finds nothing and becomes a no-op.
- **Option 3:** Unchanged.

### Docker build context and caching
- **Option 1:** Unchanged: context is the service directory, deps layer keyed on the service lock only.
- **Option 2:** Context must become the **repo root**, with `file: services/assessment-service/Dockerfile`. Compose `build: .` must become `{context: ../.., dockerfile: ...}`. A root `.dockerignore` is needed, because the root holds agents, skills, docs, and memory. The deps layer is then keyed on the **root** lock, so every root devDep bump (`@types/node`, typescript) invalidates the service image cache. Install options: `--filter assessment-service --production` (interaction with frozen-lockfile undocumented), or a pruned context (copy root `package.json`, `bun.lock`, and the service `package.json` only; documented behavior). Either way the root's own `js-yaml` probably lands in the image (the root is always a workspace).
- **Option 3:** Unchanged.

### CI jobs
- **Option 1a:** The template `dependency-audit` job gains the nested-install loop it already has in `unit-tests`. **Option 1b:** one extra job per project.
- **Option 2:** The service workflow's `paths` filter must add root `package.json` and `bun.lock`, so service CI (and image publish on push) runs on every root dependency bump. Install steps move to the root.
- **Option 3:** Same as 1a.

### Dependabot
- **Option 1:** One entry per manifest. Duplicated PRs (co-game); grouping can collapse them (**UNVERIFIED** for bun).
- **Option 2:** One root entry. Workspace support is **UNVERIFIED** (§3).
- **Option 3:** Same as Option 1, plus grouping.

### `toolchain.json` and ADR-0109
- **All options:** One bun per repo either way. The service CI already reads the root `toolchain.json`.
- The Docker tag is outside the SSOT in every option; Part B fixes that.

### Template delivery and upgrade
- **Option 1a:** Delivered by SYNC of `scripts/` plus ci.yml MERGE_MANAGED. Reaches every fleet repo on upgrade.
- **Option 2:** The root `package.json` is `PROJECT_STATE`, so upgrade **cannot** add a `workspaces` key. It is a manual one-time edit per project. For co-game, `projects/*` manifests and locks are template SYNC, so the change is L2. Removing nested locks from the template does **not** delete fleet copies (no deletion arm without `--prune-removed`).
- **Option 3:** Same as 1a.

### Windows CI
- **Option 1:** No change. OS legs run only for declared OS-specific tests (template ci.yml `unit-tests-os`). The nested loop already runs under `shell: bash`.
- **Option 2:** The isolated linker on Windows relies on symlink or junction behavior (**UNVERIFIED**). It is only relevant if a project declares win32 tests.
- **Option 3:** No change.

### Rollback
- **Option 1:** Revert one script and one workflow, or delete the project job.
- **Option 2:** Revert restores both locks, Dockerfile, compose, workflow, and Dependabot. That is clean per repo. Fleet (template) rollback must also re-deliver nested locks and fight residue: no deletion arm, and project edits to the PROJECT_STATE root manifest.
- **Option 3:** Same as Option 1.

**Assessment.** Option 2's only clear benefits are one install command, one Dependabot entry, and audit coverage. Phase A0 delivers the third without workspaces. Its costs land on the shipped artifact (Docker context, cache keys, publish triggers) and on dependency resolution (live overrides, linker flip). For co-security the trade is negative. **Option 3 is the fleet default.**

## 5. Recommended path

### 5.1 Phase A0: close the audit gap

**A0-L1 (primary, template, separate PR from any L0 root change per CLAUDE.md §9).**

1. **`dependency-audit.ts` v1.4.0 discovery.** Manifest directories = the existing primary (root, else `scripts/`) **plus** every directory, at depth 2 to 4, that contains `package.json` and an auditable lockfile.
   - Skip `node_modules/`, `external/`, `.sandbox/`, and `tests/.temp/`.
   - This is the same predicate as the delivered install loop (`ci.yml:178`), so audit coverage equals install coverage by construction.
   - A primary directory with no lockfile no longer ends the run; it reports NOT-APPLICABLE **and continues**. That fixes co-architect.
2. **Aggregate before matching.** Run `bun audit --json` per directory, then merge findings keyed by `(dir, pkg)`.
   - Match waivers against the union, so a waiver is stale only if absent everywhere.
   - Add an optional waiver field `manifest = "<dir>"` to scope a waiver. Absent means any directory; backward-compatible with existing waiver files.
   - Run `scopeContradictions` per directory against that directory's `package.json`.
   - Fail if any directory fails. Print a per-directory summary line so a green job states what it covered.
3. **ci.yml `dependency-audit` install step** becomes the same root-plus-nested loop already used by `unit-tests` (`ci.yml:176-180`). This keeps `installedVersion` meaningful.
4. **Unit tests** for discovery, union waiver matching, and the co-architect shape (root without lock, `scripts/` with lock).
5. **Ship as a template release.** Fleet repos receive it on upgrade. Expect first-run findings in co-newbiz `app/web-next` and co-game `projects/*`, which have never been audited. **Owner decision:** run one WARN-only cycle (`--warn-nested` for v1.4.0), then enforce in v1.5.0.

**A0-L0 (separate root PR).** The root test.yml audit is an inline grep (`.github/workflows/test.yml:78-93`), not the script, so `services/co-workspace` is unaudited. Switch the root to `bun scripts/dependency-audit.ts` (v1.4.0). Exclude `templates/` from discovery at L0: template fixtures carry their own locks, for example `templates/co-game/projects/*/bun.lock`. Add a `/services/co-workspace` Dependabot entry.

**A0-P (decided stopgap, co-security only).** The owner chose to add this project job while A0-L1 is delivered. It works with v1.3.0 unchanged, because `resolveManifestDir(process.cwd())` returns the service directory. Add a job in the ci.yml `PROJECT-JOBS` region (project-owned, preserved by upgrade):

```yaml
  service-dependency-audit:
    name: Dependency Audit (assessment-service)
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - name: Read pinned toolchain
        id: toolchain
        shell: bash
        run: echo "bun=$(node -p "require('./toolchain.json').bun")" >> "$GITHUB_OUTPUT"
      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0
        with:
          bun-version: ${{ steps.toolchain.outputs.bun }}
      - run: bun install --frozen-lockfile
        working-directory: services/assessment-service
      - run: bun ../../scripts/dependency-audit.ts --waiver-file ../../.github/dependency-waivers.toml
        working-directory: services/assessment-service
```

The job uses the SSOT read-step form, so `toolchain-check.ts` stays green. Put it in ci.yml, not in the path-filtered `assessment-service.yml`, so it runs on every PR. Delete it once v1.4.0 lands; otherwise the service audit runs twice.

**Known limit (not changed by this design):** neither the template ci.yml nor the root runs the audit on a schedule. A new advisory against an unchanged lock surfaces only on the next PR. A weekly `schedule:` trigger on the template dependency-audit job is a cheap follow-up; owner question Q3.

### 5.2 Phase A1: Dependabot parity (project-owned files)

- **co-newbiz:** add entries for `/app/web-next` and `/mcp/co-newbiz`. `packages/core-scoring` has no dependencies; skip it.
- **co-game:** try `directories: ["/projects/*"]` with a group using `group-by: dependency-name` to collapse the 4-way duplicate PRs. Bun support for `group-by` is **UNVERIFIED**; if it is unsupported, Dependabot ignores the option or errors on the config, so test it on one repo first. Also settle §6 Q-game-1 first. If `projects/*` stays template-owned, bumps belong in `templates/co-game/` and the fleet Dependabot entries for `projects/*` should be removed rather than grouped.
- **Upgrade policy:** **owner decision:** reclassify `.github/dependabot.yml` safely before any template ships one. The companion Dependabot design selects `ADD_IF_MISSING`, which preserves present project files while seeding only missing files (§1.4 hazard).

### 5.3 Phase A2: workspaces decision gate, per project

Convert a project only if **all** of these hold:

1. Two or more members share most of their dependency set. co-game's four apps share vite, vitest, typescript, and coverage; co-security's root and service share only typescript.
2. No member is shipped as a Docker image built from its own directory, **or** the project accepts a repo-root build context.
3. A spike repository proves the remaining unknowns on bun 1.4.5:
   - (a) Dependabot updates the single root `bun.lock` for a member bump.
   - (b) `bun install --frozen-lockfile --production` on a pruned context, or with `--filter`, installs exactly the member's production tree.
   - (c) `bun audit` at the root reports advisories inside members.
   - (d) the chosen linker passes `test-runner.ts` and the member typecheck on ubuntu, and on windows if the project declares win32 tests.
4. The root overrides are reviewed for open upper bounds (`>=` to `^`).
5. For template-owned members (co-game), the owner approves an L2 template change, and the migration plan removes fleet nested locks explicitly (`--prune-removed` run or a scripted step), because tree sync will not.

### 5.4 Phase A3: pilot

Pilot only if the gate passes. The only candidate is co-game, via `templates/co-game`: add a root `workspaces: ["projects/*"]` to the **project's** root manifest by hand (PROJECT_STATE), remove the per-app locks in template and fleet, and pin the linker explicitly in bunfig so the `configVersion` default cannot change behavior later. co-security stays on Option 3.

## 6. Fleet generalization: per-project decisions

| Project | Recommended state | Must decide |
|---|---|---|
| co-security | Option 3 (A0 plus existing Dependabot) | A0-P is approved until v1.4.0 lands; separately decide whether to tighten `engines.bun` in the service to match root. |
| co-game | Option 3 now; A2 candidate | **Q-game-1:** are `projects/*` template-owned sample apps (fix bumps upstream, drop fleet Dependabot dirs) or project-owned products (reclassify out of SYNC, then group or convert)? |
| co-newbiz | Option 3; add Dependabot dirs | Its Dockerfile already builds from the repo root with two installs (`docker/Dockerfile:16-27`), so it is the cheapest A2 candidate if ever wanted. Its `web-next` lock is v1 while `mcp`/`core-scoring` are v2 |
| co-design | Option 3 | none |
| co-architect | Option 3; fixed by the A0 fall-through | Should the empty root `package.json` exist at all? |
| co-abap-plugin | Out of fleet machinery (non-member) | Adopt A0 manually or not |
| L0 root | Option 3; A0-L0 | `services/co-workspace` Dependabot entry |

Generalize the **audit and Dependabot parity** fleet-wide (A0, A1). Do **not** generalize workspaces. They are a per-project decision under §5.3.

---

## PART B: Runtime and language versions as SSOT (ADR-0109 amendment)

## 7. What the guard covers today

`scripts/toolchain-check.ts` v2.1.0 (L1 copy byte-identical):

- `toolchain.json` shape with exact patterns for bun, node, and python, and no unknown keys (`:75-120`)
- `.tool-versions` parity (`:148-163`)
- every `oven-sh/setup-bun` paired with a read-step and the SSOT-output `bun-version` form, with no hardcoded `bun-version:` (`:170-215`)
- every `actions/setup-node` and every `node-version:` value is either the SSOT-output form or the `<major>.x` matrix mapping (`:217-266`)
- local bun drift, warn-only (`:271-286`)

The only inputs are `toolchain.json`, `.tool-versions`, and `.github/workflows/*.yml` (`:71-72`, `:166`). **The `python` key is parsed but never cross-checked against anything** (`:78`, `:126`).

## 8. Gap audit

### Dockerfile base images

| Location | Value |
|---|---|
| L0 `services/co-workspace/docker/Dockerfile:15` | `oven/bun:1.4` (floating minor) |
| L0 `services/co-workspace/docker/Dockerfile:20` | `node:22-slim` (SSOT node 26) |
| L0 `services/co-workspace/docker/Dockerfile:13,22` | `ARG HERMES_TAG=latest` |
| co-security `services/assessment-service/Dockerfile:3,8` | `oven/bun:1.4`, `1.4-slim` |
| co-newbiz `docker/Dockerfile:13,54` | `oven/bun:1` (floating major) |
| co-price `Dockerfile:4` | `oven/bun:1` |
| co-price `Dockerfile:19,44` | `node:22-slim` (runtime node; SSOT node 26) |
| co-learning `deliverables/harness-assessment/Dockerfile:4` | `oven/bun:1-alpine` |

- **Risk:** the same failure class ADR-0109 exists to prevent (range pin, so the image bun can differ from the bun that wrote `bun.lock`). The co-security Dockerfile comment itself says "pin 1.4.x ... for CI parity". The node 22 vs 26 gap is a real runtime divergence in co-price and co-workspace.
- **Recommendation:** amend and guard (§9.1). `HERMES_TAG` is vendored; leave it to its own process.

### `setup-python` / `python-version`

| Location | Value |
|---|---|
| co-work `.github/workflows/ci.yml:267-269` | `"3.11"` literal; `toolchain.json` has no python key |
| co-newbiz `.github/workflows/quality.yml:116-118` | `"3.12"` literal; no python key |

- **Risk:** ADR-0109 §1 says python appears "today: co-architect" only. That is incomplete: two repos install python in CI with literal, unguarded pins.
- **Recommendation:** amend and guard (§9.2).

### `.python-version`

- **Location:** co-architect `.python-version:1` = `3.14` (matches `toolchain.json` python `3.14`).
- **Risk:** a second hand-maintained python pin (uv and pyenv read it). Equal today, unguarded.
- **Recommendation:** guard parity; `--sync` rewrites it **only if the file already exists** (§9.2).

### `requires-python`

- **Location:** co-architect `pyproject.toml:4` = `>=3.11`.
- **Assessment:** floor semantics, explicitly kept by ADR-0109 §7.
- **Recommendation:** leave the value. Optional warn-only "admits pin" check.

### `engines.bun`

| Location | Value |
|---|---|
| L0 `package.json:55` | `>=1.0.0` |
| `templates/common/package.json:45`, `templates/co-work/package.json:16`, `templates/co-consult/package.json:20`, `templates/co-architect/package.json:27`, `templates/co-deck/package.json:28` | `>=1.0.0` |
| `templates/co-design/playground/package.json:19`; co-design `package.json:44`, `playground/package.json:19`; co-newbiz `mcp/co-newbiz/package.json:23` | `>=1.4` |
| co-security `package.json:44` | `>=1.4 <1.5` |
| co-security service `package.json:8` | `>=1.1.0` |
| co-abap `package.json:27` | `1.4.5` (exact) |

- **Risk:** ranges are floors and harmless while they admit the pin. Two will **reject** the next bump: co-abap's exact restatement, and co-security's `<1.5` at a 1.5 bump. Whether bun enforces `engines.bun` at install is **UNVERIFIED**.
- **Recommendation:** add an "admits pin" check (§9.3). No rewriting, no mirroring.

### CI matrix values

- **Location:** L0 `.github/workflows/test.yml:34` `[26.x]`.
- **Assessment:** already guarded (`<major>.x` mapping). No gap.

### `setup-bun` / `setup-node`

- **Location:** all workflows read.
- **Assessment:** covered. No gap.

### Lockfile versions

- **Locations:** v1: L0 root, templates/common, co-abap, co-architect `scripts/`, co-consult, co-deck, co-newbiz root and `web-next`, co-price, co-safety `scripts/`. v2: L0 `services/co-workspace`, co-security (both), co-game (all 5), co-design, co-develop, co-export, co-hr, co-learning, co-news, co-work, co-newbiz `mcp/` and `packages/`.
- **Assessment:** bun 1.4 reads both. Dependabot handles v1 to v3 (§3). Locks settle on the next real install (ADR-0109 §8).
- **Recommendation:** leave alone. No guard; churn without value.

### Docs restating versions

| Location | Content |
|---|---|
| L0 `README.md:87`, `README_ko.md:88` | "CI pins `bun-version: 1.4.4`" (stale) |
| `templates/co-price/docs/architecture.md:131,146`, `templates/co-price/agents/devops-admin.md:34` | `node:22-alpine` (the co-price project actually uses `node:22-slim`) |
| ADR-0109 Decision 1 and 6 | describe the root as `node: "18"` pending a flip; the root `toolchain.json` is already `node: "26"` with matrix `[26.x]` |

- **Recommendation:** B0 one-time fix plus a "point, do not restate" rule. No machine guard: prose matching is false-positive-prone.

### Docker ARG for python images

- **Location:** none found.
- **Assessment:** n/a. The rule in §9.1 covers it when one appears.

### Python usage inventory, verified

| Repo | Python use | Notes |
|---|---|---|
| co-architect | real: `src/cad_intelligence` (309 `.py`), `pyproject.toml`, `uv.lock` | Key present. No CI python job (`ci.yml:247` placeholder comment) |
| co-newbiz | real: `python/sim_engine`, `python/report`, `requirements*.txt` | Spawned by bun tests; CI setup-python 3.12. Docker installs **Debian apt `python3`** (`docker/Dockerfile`, SIM_GPU layer), so its version is tied to the base image |
| co-work | real: `scripts/deck/*.py` | CI setup-python 3.11 (`pip install python-pptx`) |
| co-consult | real: `python/{normalize,validate,kpi,driver_tree}.py`, `python/requirements.txt` | Spawned by `scripts/co-consult/financial-*.ts`. No CI python. Template `templates/co-consult/python/` ships it |
| co-price | **not a python user** | Only the skill-bundled `explain-me` helper. `python3` appears in the Dockerfile solely as a node-gyp build dependency |
| co-learning, co-deck | helper or deliverable scripts (`tests/*.py`, `deliverables/**`) | Not runtime or CI |
| every repo | `skills/explain-me` plus platform mirrors (6 `.py`) | Agent-host helper; not a repo runtime |

## 9. Proposed ADR-0109 amendment (one ADR, new Decisions 9 to 13; Decisions 1, 6, 7 text refreshed)

### 9.1 Decision 9: Dockerfile base images follow the SSOT through a mirrored ARG

The guard reads tracked `Dockerfile`, `Dockerfile.*`, and `*.Dockerfile` files (excluding `node_modules/`, `external/`, and at L0 `templates/`) and checks every `FROM` whose image is `oven/bun`, `node`, or `python`:

- **bun:** the tag must be `${BUN_VERSION}` with an optional variant suffix (`-slim` and `-alpine` verified to exist for 1.4.5; other suffixes allowed if published), and a **global** `ARG BUN_VERSION=<x>` (declared before the first `FROM`) must equal `toolchain.json.bun`. Alternatively the tag is the literal `<bun>[-suffix]`. `1`, `1.4`, and `latest` fail.
- **node:** tag `${NODE_VERSION}[-suffix]` with `ARG NODE_VERSION=<major>` equal to `toolchain.json.node`, or the literal `<major>[-suffix]`. The node key is a major by design (ADR-0109 §2), so `26-slim` is the faithful form.
- **python:** the same, against `toolchain.json.python`. If the key is absent, the check fails with "add the python key".
- **Recorded exception:** a `FROM` line may carry `# toolchain-exempt: <reason> (revisit YYYY-MM-DD)`. It downgrades that line to WARN, and an expired revisit date fails. This exists for co-price's runtime `node:22-slim` (native modules `better-sqlite3`/Prisma need a rebuild check on 26) and co-workspace's `node:22-slim` (third-party CLI install), until each project verifies 26.
- **Ignored:** other images (`nousresearch/hermes-agent`, `docker:cli`, `pgvector/...`) and `FROM <stage>`.

**Why an ARG and not JSON at build time.** The SSOT value cannot be read during `docker build` without a wrapper or BuildKit frontend tricks. A global `ARG` default keeps plain `docker build` and `docker compose build` working. The guard makes the default provably equal to the JSON. Extend `toolchain-check.ts --sync` to rewrite the default of exactly these three global ARG names in tracked Dockerfiles, so a bun bump stays "edit JSON, run `--sync`" (ADR-0109 §8). Optionally, CI builds pass `build-args: BUN_VERSION=${{ steps.toolchain.outputs.bun }}` after the standard read-step, which makes the CI image equal the SSOT even if a default drifted between pushes. Recommended but not guarded.

**Precedent and evidence.**
- The global-ARG-before-FROM pattern is already used at L0 (`services/co-workspace/docker/Dockerfile:11-13,22`).
- Exact tags exist on Docker Hub: `oven/bun:1.4.5`, `1.4.5-slim`, `1.4.5-alpine`, `node:26-slim` all returned HTTP 200 from the Hub tags API on 2026-12-02.
- No repo checked has a Dependabot `docker` ecosystem entry, so ARG-templated tags cannot conflict with Dependabot docker bumps.

### 9.2 Decision 10: python key rule and python surfaces

- The `python` key is **required** when the repo's CI installs python (`actions/setup-python`, `astral-sh/setup-uv`) or a Dockerfile uses a `python` image.
  - It is **recommended** when the repo ships python code that its own scripts spawn (co-consult).
  - It is **not** triggered by skill-bundled helpers, by `python3` installed from a distro package manager as a build or runtime dependency (co-price node-gyp, co-newbiz apt layer; that version is governed by the base image tag, which §9.1 pins), or by deliverable or one-off scripts.
- `actions/setup-python` must be preceded by a `Read pinned python toolchain` step (`id: py-toolchain`, `shell: bash`, `node -p "require('./toolchain.json').python"`). It must consume `python-version: ${{ steps.py-toolchain.outputs.python }}`. Literal `python-version:` values fail. The counting rules mirror the existing node logic (`toolchain-check.ts:217-266`).
- `.python-version`, **if present**, must equal the python key. `--sync` rewrites it only when it already exists, so no new generated file is introduced fleet-wide.
- Adoption is zero-behavior-change first: co-work gets `"python": "3.11"` and co-newbiz gets `"python": "3.12"` (current literals). Newest-viable re-evaluation then follows ADR-0109 §7 with recorded evidence.
- `requires-python` floors stay untouched (ADR-0109 §7). An optional WARN fires if a simple `>=X.Y` floor does not admit the pin; complex specifiers are skipped.

### 9.3 Decision 11: `engines` must admit the pin, never restate it

- For each tracked `package.json` with `engines.bun` (or `engines.node`), `Bun.semver.satisfies(<pin>, <range>)` must be true.
- The check flags co-abap's exact `1.4.5` and co-security's `<1.5` at the moment a bump would break them, without making `engines` a third mirror.
- Exact restatement is discouraged by the amendment text. `>=1.0.0` floors in templates are harmless; leave them. Raising them is cosmetic and out of scope.

### 9.4 Decision 12: docs point to `toolchain.json`; they do not restate versions

No machine guard. B0 fixes:

- the README pair
- the co-price template docs (point to the project Dockerfile)
- the ADR-0109 root-node text, now executed

### 9.5 Decision 13: explicit non-goals (additions)

- lockfile version uniformity
- GitHub Action version pins (Dependabot `github-actions` domain, e.g. co-game PR #99 `setup-node` 4.4.0 to 7.1.0)
- vendored image tags (`HERMES_TAG`)
- digest pinning of base images (a supply-chain hardening topic, not version SSOT)
- distro-packaged interpreters

## 10. Delivery: templates, variants, existing projects

- **The guard:** `templates/common/scripts/toolchain-check.ts` is delivered by `scripts/` SYNC (SYNC_IF_NEWER), so a version bump reaches every fleet repo on its next upgrade. The root copy must stay byte-identical.
- **Templates and variants:**
  - No template ships a Dockerfile, and no template workflow uses `setup-python`. The only python mention is a placeholder comment (`templates/common/.github/workflows/ci.yml:247`, `templates/co-abap/.github/workflows/ci.yml:242`). Templates need **no** Docker or python changes.
  - Optional: add `"python"` to a `templates/co-consult/toolchain.json` if the owner wants Decision 10's "recommended" tier seeded. `toolchain.json` is `JSON_MERGE`, so the key reaches projects without clobbering project keys.
  - Removing a key later is not automatic (merge has no deletion arm), so add a key only when it is meant to stay.
- **Existing projects:** Dockerfiles, `quality.yml`, project jobs, and the `package.json` engines are project-owned (`PROJECT_STATE` or not template-shipped), so remediation is one small PR per project:
  - **co-security:** Dockerfile ARG; service `engines` optional
  - **co-newbiz:** Dockerfile ARG; python key and read-step
  - **co-price:** Dockerfile ARG for bun; node 22 exemption or move to 26
  - **co-learning:** Dockerfile ARG
  - **co-work:** python key and read-step
  - **co-abap:** engines range
  - **L0 root (separate PR):** co-workspace Dockerfile ARG for bun; node 22 exemption or move to 26
- **No deletion arm.** The design deliberately introduces **no new generated files**: the ARG lives inside existing Dockerfiles, and `.python-version` is synced only where it exists. Nothing needs retiring later, and a revert of the guard version leaves no residue. The one hazard to fix up front is the default-SYNC classification of `.github/dependabot.yml` (§5.2).

## 11. Rollout

- **B0 (docs, now):** README pair, co-price template docs (template PR, separate from root per CLAUDE.md §9), ADR-0109 text refresh with the amendment.
- **B1 (`toolchain-check.ts` v2.2.0, soak):**
  - Decisions 9 to 11 run as **WARN** lines tagged `[surface:docker|python|engines]`, so the existing CI stays green on every repo.
  - L0 opts into strict mode immediately with `--strict-surfaces` (one Dockerfile to fix).
  - `--sync` gains the ARG and `.python-version` writers.
  - Tests cover each form, exemptions with expiry, ARG scoping (global vs stage), and CRLF tolerance (existing v2.0.1 precedent).
- **B2 (remediation):** the per-project PRs in §10. Track with one ticket per repo (no security detail in tickets; public repo).
- **B3 (v2.3.0, enforce):** make strict the default once a fleet-wide `toolchain-check` run reports zero `[surface:*]` WARN, or only unexpired exemptions. Same soak-then-enforce precedent as the off/shadow/enforce gates elsewhere.
- **Rollback:** revert the guard version. The new checks are additive and self-contained.

## 12. What to leave alone (proportionality)

- Lockfile versions; `requires-python` floors; template `engines` floors; base-image digests; `HERMES_TAG`; Action SHAs; apt-installed `python3`; skill helper `.py` files.
- Do not mirror versions into more files. Mirroring happens only where a build tool cannot read JSON (Dockerfile ARG), and only with a guard and a `--sync` writer.
- Do not convert co-security to workspaces (Part A §5.4).

## 13. Owner decisions and open questions

**Decided on 2026-12-02**

1. **Q1 (A0 enforcement):** allow one WARN-only cycle before enforcement because co-newbiz `web-next` and co-game `projects/*` are first-time audit surfaces.
2. **Q2 (co-security stopgap):** add the A0-P project job now, then remove it when the v1.4.0 template delivery reaches co-security.
3. **Q7 (Dependabot delivery):** reclassify `.github/dependabot.yml` safely before a template seed. The companion Dependabot design selects `ADD_IF_MISSING`, not an overwrite policy.

**Still open**

1. **Q3:** add a weekly `schedule:` trigger to the template dependency-audit job, so new advisories surface without a PR?
2. **Q-game-1:** are co-game `projects/*` template-owned samples (bump upstream, remove fleet Dependabot dirs) or project-owned products (reclassify, then group or consider workspaces)?
3. **Q4 (node 22 vs 26 in images):** for co-price runtime and co-workspace, move to node 26 after a native-module and CLI check, or carry a dated `toolchain-exempt`?
4. **Q5 (python tier):** should repos that only spawn python locally (co-consult) carry the key ("recommended"), or only CI and Docker users ("required")?
5. **Q6:** add a `templates/co-consult/toolchain.json` with a python key?

## 14. Verification log and what is UNVERIFIED

**Verified from files:** all `file:line` citations above; `resolveClaim()` outputs (§1.4, run against the baseline worktree); fleet manifest, lockfile, and engines inventory; Dependabot PR list and PR #112 files and checks (`gh`, 2026-12-02); Docker Hub tag existence (HTTP 200, 2026-12-02).

**Verified from vendor docs:**
- Dependabot bun support table and `bun.lock` text-only: <https://docs.github.com/en/code-security/dependabot/ecosystems-supported-by-dependabot/supported-ecosystems-and-repositories>
- Dependabot `directories` globs and `group-by: dependency-name`: <https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference>
- dependabot-core lockfile v2/v3 support merged 2026-10-06: <https://github.com/dependabot/dependabot-core/pull/16485> (superseding <https://github.com/dependabot/dependabot-core/pull/16071>)
- Bun overrides root-only, and v3 lock on nested overrides: <https://bun.com/docs/install/overrides>
- Bun isolated-by-default for `configVersion = 1` workspaces: <https://bun.com/docs/install/isolated>
- Bun workspaces, `--filter`, catalogs, `selfContained`: <https://bun.com/docs/install/workspaces>
- Bun frozen-lockfile on pruned monorepo checkouts; `--production` implies frozen: <https://bun.com/docs/pm/cli/install>

**UNVERIFIED (spike or further evidence required):**
- Dependabot bun **workspace** support (community reports only: <https://github.com/dependabot/dependabot-core/issues/6528>, <https://github.com/dependabot/dependabot-core/issues/14223>, <https://github.com/dependabot/dependabot-core/pull/14418>)
- Whether `group-by: dependency-name` works for the `bun` ecosystem
- How `--filter` combines with `--production` and `--frozen-lockfile`
- Whether bun 1.4.5 (vs latest docs) has the pruned-checkout behavior
- Whether root `bun audit` covers workspace members
- Isolated-linker behavior on Windows runners
- Bun's handling of `engines.bun` at install
- The dependency-graph `bun.lock` alerts gap (third-party: <https://charpeni.com/blog/the-bun-dependabot-gap-dependabot-alerts-dont-see-bun-lock>)
- The exact SYNC conflict outcome when a fleet Dependabot bump meets a template copy (co-game)
- The per-file `tsconfig` selection bun uses for `jsxImportSource` when tests run from the repo root (inferred harmless because both co-security tsconfigs set `hono/jsx`)
- Fleet repositories not present locally were not inspected; the inventory covers the local `Projects/` clones listed in the header
