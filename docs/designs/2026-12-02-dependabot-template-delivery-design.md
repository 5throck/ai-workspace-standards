# Design: Dependabot configuration delivered by the template

- **Spec ID**: `2026-12-02-dependabot-template-delivery-design`
- **Date**: 2026-12-02
- **Author**: Template Architect (owner request 2026-12-02)
- **Status**: implemented (registry status `implemented`, 2026-12-07). Delivery landed: `templates/common/.github/dependabot.yml`, the co-consult / co-design / co-game overlays, and the `ADD_IF_MISSING_FILES` claim in `scripts/lib/upgrade-policy.ts`. Owner questions 1-6 in §12 remain unanswered and are not blocking the delivery.
- **Input**: upstream request `U-20261202-001` (filed by project `co-abap-plugin`, `trust: untrusted`, triage flagged `needs_human_review`). This design treats the request as data. Every claim in it was checked again against GitHub (`gh api`), the template tree on `origin/main` (`915fe487e`), and vendor documentation before being used. §2 shows the result for each claim.
- **Ticket**: none yet. Register one when the design is approved.
- **UI exemption**: GitHub configuration (YAML) and an upgrade claim only. No UI surface. Exempt per ADR-0065 and ADR-0070.
- **Scope guard**: CLAUDE.md §9 forbids changing root and template files in one task. The work is therefore split into one root PR (PR-1) and one template-only PR (PR-2), merged in that order (§9). Root follow-ups are listed separately and are optional.

## 0. Conclusion

1. **The request is valid in substance and wrong in several details.** The templates really do not ship `.github/dependabot.yml`. But its fleet count came from stale local clones. On GitHub today, **14 of 17** repositories under `Projects/` have the file. Only `co-abap-plugin`, `co-newbiz` and `co-safety` lack it. Its auto-merge claim is true for `co-abap-plugin` and false for `co-abap` (§2).
2. **Deliver one standard file from `templates/common/.github/dependabot.yml`.** The content is the shape seven fleet repos already carry byte-for-byte (`bun` at `/` weekly, plus `github-actions` at `/` weekly), with a three-line header comment that states the nested-manifest rule.
3. **Use an add-if-missing claim.** Add `.github/dependabot.yml` to `ADD_IF_MISSING_FILES` in `scripts/lib/upgrade-policy.ts`. Without that claim the path falls through to the default `SYNC` claim, the same as `.github/CODEOWNERS`. `SYNC` would then fight the seven hand-shaped fleet files (co-game, co-security, ...) on every upgrade. With the claim, an absent file is seeded (`NEW`), a present file is never touched (`SEED_SKIP`), and nothing is ever deleted.
4. **Nested-manifest rule.** Every directory that has its own package manifest gets one entry. A variant whose **template** ships a manifest outside the root ships its own overlay file: `co-consult` (pip `/python`), `co-design` (`/playground`) and `co-game` (four `/projects/*` dirs). Each overlay is a byte copy of what the matching fleet project already runs, plus the header. When a **project** adds a manifest, the project adds the entry itself. The file is project-owned after seeding.
5. **Dependabot does not protect bun dependencies against vulnerabilities.** The vendor docs list Bun security updates as "Not supported" (§2, V1). So the CI `dependency-audit` gate is the only bun vulnerability gate. That gate audits exactly one manifest directory. Seven repositories have nested lockfiles it never sees. In `co-architect`, the one lockfile that exists (`scripts/bun.lock`) is never audited at all. I recommend extending the gate to every tracked lockfile directory, as a separate root follow-up (§5).
6. **Auto-merge is decided and handled outside this change** (§6). The templates do not ship `auto-merge.yml`.
7. **The SAP integrity claim is confirmed** for the co-abap code: root `package.json` is in the signed per-machine manifest, but `bun.lock` and `scripts/package.json` are not (§7). This needs an operational note only. No change to the template.
8. **The three repos without the file needed manual handling.** A plain seed would be wrong for all three. `co-safety` has no root `package.json`. `co-newbiz` has three nested bun manifests. `co-abap-plugin` is fleet-excluded and has a nested `scripts/` lockfile. Those hand-shaped files have now landed: co-safety #256, co-newbiz #1022, and co-abap-plugin #116. The add-if-missing rule remains necessary for future scaffolds and upgrades (§4.4).

## 1. Problem

- `templates/common/.github/` ships `CODEOWNERS`, `gitleaks-full.toml`, `pull_request_template.md`, `workflows/ci.yml` and `workflows/delete-merged-branches.yml`. It has no `dependabot.yml`. `templates/co-abap/.github/` ships only `workflows/ci.yml`. No other variant ships a `.github/` file. (Verified with `find templates/*/.github -type f` on `origin/main`.)
- So every fleet `dependabot.yml` was added by hand. A new scaffold gets none, and nothing records which directories each project should cover.
- The upstream triage correctly reported `path_not_template_managed: .github/dependabot.yml` and `info:in_last_delivery .github/dependabot.yml=false`.

## 2. Verified facts and claim adjudication

### 2.1 Fleet state on GitHub (default branch `main`, 2026-12-02)

Command: `gh api repos/5throck/<repo>/contents/.github/dependabot.yml` (blob sha), plus `gh api repos/5throck/<repo>/git/trees/main?recursive=1` for manifests.

| Repo | dependabot.yml blob | Entries (ecosystem:dir) | Package manifests on `main` |
|---|---|---|---|
| co-abap | `907bfbb` | bun:/ actions:/ | `/` |
| co-develop | `907bfbb` | same | `/` |
| co-export | `907bfbb` | same | `/` |
| co-hr | `907bfbb` | same | `/` |
| co-learning | `907bfbb` | same | `/` (plus an uncovered `deliverables/harness-assessment/Dockerfile`) |
| co-news | `907bfbb` | same | `/` |
| co-work | `907bfbb` | same | `/` |
| co-architect | `09ac9f4` | bun:/scripts pip:/ actions:/ | root `package.json` with **no lockfile** (dependency-free since 2026-11-16); `scripts/package.json` + `scripts/bun.lock`; root `pyproject.toml` |
| co-consult | `1f84e45` | bun:/ pip:/python actions:/ | `/`, `python/requirements.txt` |
| co-deck | `255cb5d` | bun:/ bun:/scripts actions:/ | `/`; `scripts/package.json` with **no lockfile** |
| co-design | `a947777` | bun:/ bun:/playground actions:/ | `/`, `playground/` |
| co-game | `306c7ae` | bun:/ + bun at 4 `/projects/*` dirs + actions:/ | `/`, `projects/{bubble-bobble,donkey-kong,pacman,portal}` |
| co-price | `ce9d7f2` | bun:/ docker:/ actions:/ | `/`, root `Dockerfile` |
| co-security | `f2f0b36` | bun:/ bun:/services/assessment-service actions:/ | `/`, `services/assessment-service/` (its `Dockerfile` has no docker entry) |
| co-abap-plugin | **missing** | — | `/`, `scripts/package.json` + `scripts/bun.lock` |
| co-newbiz | **missing** | — | `/`, `app/web-next/`, `mcp/co-newbiz/`, `packages/core-scoring/` (all with `bun.lock`); `python/requirements*.txt` (5 files); `docker/Dockerfile` |
| co-safety | **missing** | — | **no root `package.json`**; `scripts/package.json` + `scripts/bun.lock` |

Every file that exists parses as YAML with `version: 2` (checked with `Bun.YAML.parse`).

### 2.2 Claim-by-claim

| # | Claim in U-20261202-001 | Verdict | Evidence |
|---|---|---|---|
| C1 | Neither `templates/common/.github` nor `templates/co-abap/.github` contains `dependabot.yml` | **Confirmed** | §1 |
| C2 | 7 of 17 projects have the file; 10 do not | **Wrong (stale clones)** | 14 of 17 have it on GitHub (§2.1). The brief I was given said "six byte-identical". The actual count is **seven** at blob `907bfbb`. |
| C3 | co-security differs only by `/services/assessment-service` | **Confirmed** | §2.1 |
| C4 | co-price has `dependency-waivers.toml` only | **Stale** | co-price now has `dependabot.yml` (bun, docker, actions) |
| C5 | co-abap-plugin has `scripts/package.json` + `scripts/bun.lock` that `/` does not cover; CI audits only the root lock | **Confirmed** | tree listing; the plugin's `scripts/dependency-audit.ts` is `@version 1.2.0` (root-only; the scripts-dir fallback arrived in 1.3.0 and only applies when the root manifest is absent) |
| C6 | Same nested pattern in co-architect, co-deck, co-design, co-game, co-newbiz, co-security | **Confirmed, with nuances** | co-architect: the root has no lock, so the gate reports NOT-APPLICABLE and `scripts/bun.lock` is never audited. co-deck: `scripts/` has no lockfile, so there is nothing to audit there. co-game: 4 nested lockfiles. co-newbiz: 3. co-design: 1. co-security: 1. |
| C7 | `auto-merge.yml` squash-merges on any approval with no status check | **True for co-abap-plugin, false for co-abap** | See §6.1 |
| C8 | The SAP safety layer hashes `package.json` into a per-machine integrity manifest, so a merged bump makes the proxy read-only until a human re-signs | **Confirmed** (code reading, not run) | §7 |
| C9 | Dependabot `bun.lock` support is assumed, not verified | **Now verified from vendor docs** | V1 below |

### 2.3 Vendor documentation (read 2026-12-02)

- **V1**: <https://docs.github.com/en/code-security/dependabot/ecosystems-supported-by-dependabot/supported-ecosystems-and-repositories>. The Bun row has YAML value `bun`, supported versions `>=v1.1.39`, version updates "Supported", security updates **"Not supported"**. The Bun section says Dependabot supports the text `bun.lock` file and not the legacy binary `bun.lockb`. The fleet toolchain pin is bun `1.4.5` (`toolchain.json`), which is above the floor.
- **V2**: <https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference>. `directories` (plural) supports globbing and `*`. `directory` does not. Blocks for the same ecosystem and target branch must not overlap. The default `open-pull-requests-limit` is 5.
- **Not found in the docs I could read**: what happens to an entry whose directory has no manifest, or has `package.json` but no `bun.lock`. The same goes for how a `directories` glob behaves when it matches no manifest, and whether bun version updates rewrite `package.json` ranges or only `bun.lock`. §11 lists these as unverified.

## 3. (a) File content standard and the nested-manifest rule

### 3.1 Common standard: `templates/common/.github/dependabot.yml`

```yaml
# Seeded by the workspace template when absent; project-owned after that
# (upgrades never overwrite or delete it). Rule: one "bun" entry for every
# directory with its own package.json + bun.lock; github-actions stays at "/".
version: 2
updates:
  - package-ecosystem: "bun"
    directory: "/"
    schedule:
      interval: "weekly"
  - package-ecosystem: "github-actions"
    directory: "/"
    schedule:
      interval: "weekly"
```

- The body is the `907bfbb` shape that seven fleet repos run today. Only the header comment is new. I put the rule in the file itself on purpose. No delivered doc fits: `docs/_common/` is `TEMPLATE_ONLY` (removed at scaffold) and common has no `docs/security.md`. The file is the place a maintainer reads when they add a manifest.
- No `groups`, no `open-pull-requests-limit`, no `labels`. The fleet has run the bare shape without trouble, and those knobs are project decisions (non-goal, §10).
- Explicit `directory` entries are used, not `directories` globs. Explicit entries are reviewable, they cannot quietly match a test fixture, and the no-manifest behavior of globs is unverified (§11).

### 3.2 The rule

1. **Always** include `bun` at `/` (when the root has `package.json`) and `github-actions` at `/`.
2. **One entry per manifest directory.** Each directory that holds its own manifest gets its own entry with the matching ecosystem: `bun` for `package.json` + `bun.lock`, `pip` for `requirements*.txt` / `pyproject.toml`, `docker` for a `Dockerfile` the project wants tracked. Directories under `node_modules/`, test fixtures and vendored code are excluded.
3. **No entry for a directory without a manifest.** In particular, do not add `bun` at `/` when the root has no `package.json` (co-safety).
4. **Variant-shipped manifests mean the variant ships the file.** A variant whose template tree contains a manifest outside the root ships its own `.github/dependabot.yml` overlay. The overlay **is** the declaration, so no new `variant.json` field is needed. Today that means three variants (from `find templates -name package.json -o -name 'requirements*.txt' ...`):

   | Variant | Template-shipped nested manifests | Overlay content = current fleet file + header |
   |---|---|---|
   | co-consult | `python/requirements.txt` | bun:/ pip:/python actions:/ (body of `1f84e45`) |
   | co-design | `playground/package.json` | bun:/ bun:/playground actions:/ (body of `a947777`) |
   | co-game | `projects/{bubble-bobble,donkey-kong,pacman,portal}/package.json` | bun:/ + four `/projects/*` + actions:/ (body of `306c7ae`) |

   Each overlay is a variant shadow of a common file. The `variant-common-shadow` check (WARN-only, validate-templates v1.83.0) therefore needs three `variant-owned` rows in the root-only `docs/templates/variant-shadow-allowlist.json`. `co-abap/.github/workflows/ci.yml` already has a row of this kind.
5. **Project-added manifests mean the project adds the entry.** Examples: co-security's `services/assessment-service`, co-newbiz's three app/package dirs, co-abap-plugin's `scripts/`. Once the file exists, the template never rewrites it.
6. **Ecosystems beyond bun and actions are opt-in per project.** pip and docker entries are added only when a project wants those PRs. Today: co-architect, co-consult and co-price have them. co-learning, co-security and co-newbiz Dockerfiles are uncovered by choice or oversight. That is for each project to decide, not the template.

## 4. (b) Delivery semantics

### 4.1 Upgrade claim (root, PR-1)

- Today `resolveClaim('.github/dependabot.yml')` falls through to the default `SYNC` / `TEMPLATE TREE SYNC` claim (`.github` is a known top dir, so it is not a variant asset). `tests/unit/upgrade-policy.test.ts:312` pins the same default for `.github/CODEOWNERS`. A `SYNC` delivery would treat the seven non-standard fleet files as drift or conflicts on every wave and could overwrite them.
- Change: `scripts/lib/upgrade-policy.ts` v1.59.0 → v1.60.0 adds `".github/dependabot.yml"` to `ADD_IF_MISSING_FILES`. This is the `variant.json` v1.58.0 and `docs/project.md` precedent. It is a data-only reclassification with no engine change. The claim resolves above the `LOCKED` / `MERGE` branches, so it wins.
- Engine behavior (TEMPLATE TREE SYNC, `scripts/upgrade-project.ts` around line 8974):
  - absent and never delivered: `NEW    .github/dependabot.yml  (add-if-missing seed)`, a byte copy of the effective template file (variant overlay over common);
  - present: `SEED_SKIP` (INFO). Project bytes are untouched;
  - absent but previously delivered (a baseline exists): the tombstone guard gives `TOMBSTONED` (ERROR) until the project confirms with `--tombstone .github/dependabot.yml`. This is the supported way for a project to opt out.
- **No deletion arm.** `ADD_IF_MISSING` never deletes. `--prune-removed` is opt-in and only acts on files the template removed. Reverting the template file later does not remove any project copy.
- `scripts/lib/upgrade-policy.ts` is L0+L1 and byte-identical in `templates/common/scripts/lib/`. The `/sync` publish carries the change into the template copy. That publish is the normal pipeline, not a hand edit of `templates/`.
- Test pin (PR-1): `tests/unit/upgrade-policy.test.ts` asserts `resolveClaim('.github/dependabot.yml', VARIANT)` equals `{ policy: 'ADD_IF_MISSING', pass: TEMPLATE_TREE_SYNC_PASS }`, and keeps the `CODEOWNERS` SYNC pin.

### 4.2 `docs/templates/common-contract.json` and the coverage gate

- `common-contract.json` (v1.11.0) declares agents, skills, commands, platform skills, scripts and platform-settings tiers. It has **no section for delivered files or upgrade claims**, and nothing in `upgrade-policy.ts` reads it for `.github/` paths. Adding a file inventory there would create a second SSOT next to `resolveClaim`. **Recommendation: no change to `common-contract.json`.** The claim lives only in `upgrade-policy.ts`.
- `scripts/check-upgrade-coverage.ts` walks the effective tree per variant and reports every file's claim. After PR-1 and PR-2, every variant's row for `.github/dependabot.yml` reads `ADD_IF_MISSING / TEMPLATE TREE SYNC`, with `source: variant` for co-consult, co-design and co-game and `source: common` elsewhere. None of the four `--strict` failure modes applies: the claim resolves, the file has no `{{placeholder}}`, it is not `docs/context.md`, and it is not a JSON_MERGE target.

### 4.3 Scaffold and adoption

- `scripts/new-project.ts` copies `templates/common` wholesale (`copyDir(commonDir, projectDir)`) and then applies the variant overlay. A new scaffold therefore gets the file with no code change. co-consult, co-design and co-game scaffolds get their overlay.
- `adopt-project` derives delivered paths from the `upgrade-policy` SSOT. An adopted project gets the seed when absent and keeps its own copy when present.

### 4.4 Existing projects and the three repos without the file

- **14 repos that have it**: `SEED_SKIP` on every future upgrade. No change and no churn.
- **co-safety**: the effective template is common (co-safety ships no package manifest), and its seed puts `bun` at `/`. The repo has no root `package.json`, so that entry would be wrong (rule 3). Its hand-written configuration—`bun` at `/scripts` and `github-actions` at `/`—landed in #256; a future upgrade should record `SEED_SKIP`.
- **co-newbiz**: there is no `templates/co-newbiz`, so the effective template is common and its seed would cover only `/`. Its hand-written configuration landed in #1022 with bun entries for `/`, `/app/web-next`, `/mcp/co-newbiz`, and `/packages/core-scoring`, plus `github-actions` at `/`. pip (`/python`) and docker (`/docker`) remain project decisions (§12 Q4).
- **co-abap-plugin**: excluded from the fleet (`docs/fleet-membership.json`, DEC-20261107-01). Fleet waves never reach it. Only an explicit `upgrade-project --allow-non-member` run would, and its `template-version.txt` shows one such run on 2026-11-29. Its three-entry local configuration (bun `/`, bun `/scripts`, github-actions `/`) landed in #116. No template delivery is needed for it.

## 5. (c) Interplay with the dependency-audit gate

### 5.1 Today

- `scripts/dependency-audit.ts` v1.3.0 (L0+L1, byte-identical in `templates/common/scripts/`) audits one directory. `resolveManifestDir` picks the root when it has `package.json`, otherwise `scripts/` when that has one, otherwise skips. A `package.json` without an auditable lockfile is NOT-APPLICABLE.
- The CI `dependency-audit` job in both template `ci.yml` files runs it once.
- Because Dependabot does not raise bun **security** PRs (V1), the version-update PRs it does raise are hygiene, not a vulnerability control. A nested lockfile the gate does not audit gets **no vulnerability check at all**.

Uncovered tracked lockfiles on GitHub today:

| Repo | Unaudited lockfile dirs |
|---|---|
| co-abap-plugin | `scripts/` (and the plugin copy is v1.2.0) |
| co-architect | `scripts/`. This is the **only** lockfile. The root is NOT-APPLICABLE, so nothing in this repo is audited. |
| co-design | `playground/` |
| co-game | 4 × `projects/*/` |
| co-newbiz | `app/web-next/`, `mcp/co-newbiz/`, `packages/core-scoring/` |
| co-security | `services/assessment-service/` |

### 5.2 Recommendation (root follow-up R1, not part of PR-1 or PR-2)

Extend `dependency-audit.ts` (v1.4.0, L0+L1) to audit **every directory that holds a tracked auditable lockfile**:

- **Discovery**: `git ls-files` for the existing `AUDITABLE_LOCKFILES` names, excluding `node_modules/`, plus an explicit fixture exclusion list in the script. The script must not read `dependabot.yml`. Coupling the vulnerability gate to an update-bot config would let a missing Dependabot entry silently drop a directory from the audit. Discovery from tracked lockfiles fails safe.
- **Per-directory run**: run `bun audit --json` with `cwd` set to each directory, and merge the findings with the directory as a label. The exit is non-zero if any directory has a failing finding. Empty or unparseable output in any lockfile'd directory stays a loud infrastructure failure, as it is today.
- **Waivers**: stay repo-root (`.github/dependency-waivers.toml`), matched on package + GHSA across the union of findings. The stale-waiver guard runs over the union. The version-drift guard reads `node_modules` of the directory where the finding occurred, and skips when that directory has no install (the current `installedVersion` null behavior). The strict schema stays unchanged. A per-directory `directory` key is a possible later extension and is out of scope here.
- **Report-only Dependabot coverage line**: when `.github/dependabot.yml` exists, parse it with the built-in `Bun.YAML` (no `js-yaml`, which keeps the root-script dependency-free contract from `2026-12-02-root-dependency-free-audit-chain-design`). Print `[INFO]` for each audited lockfile directory that has no `bun` entry. This is never a failure. It is the cheap feedback loop for §3.2 rule 5.
- **CI**: no workflow change. The job already calls the script once. Nested installs are not required, because `bun audit` reads the lockfile.
- **Reach**: fleet members receive v1.4.0 through `SYNC_IF_NEWER: scripts/`. co-abap-plugin, being non-member, does not, and keeps v1.2.0 until its own maintainers update it.

**Bun workspaces**: the companion [runtime SSOT and Bun workspaces design](2026-12-02-runtime-ssot-and-bun-workspaces-design.md) is recorded with this design. If a project moves to bun workspaces, all members resolve through one root `bun.lock`. The nested directories then stop being separate lockfile directories, and the Dependabot rule and the audit discovery both reduce to the root entry automatically. Whether Dependabot's bun updater handles workspace members from a single `/` entry remains **unverified**; validate it in the spike required by that design before any conversion.

## 6. (d) Auto-merge on approval: decided, implemented outside this change

### 6.1 Verified state (GitHub `main`, local clone blobs identical)

- **co-abap** (`.github/workflows/auto-merge.yml`, last changed 2026-10-31): this workflow is already gated. It triggers on `pull_request_review` and `workflow_run` (CI completed). It requires `AUTOMERGE_MIN_APPROVALS` (default 1) approvals on the current head SHA, requires the named checks to be present, and requires every check run on the head to be `completed/success`. It refuses fork heads and merges with `merge_method: merge`. The upstream claim does not hold for co-abap.
- **co-abap-plugin** (last changed 2026-05-21): `on: pull_request_review`, `if: review.state == 'approved'`, then an unconditional `pulls.merge` with `merge_method: squash`. It has no check condition, uses the tag-pinned (not SHA-pinned) `actions/github-script@v7`, and has `contents: write`. The claim holds. The owner cannot approve their own PRs in a single-collaborator repo, but they can approve Dependabot-authored PRs. So this path is reachable precisely for Dependabot PRs once Dependabot is enabled there. I believe the human-triggered review event runs with a write token, so the merge would execute, but I have not tested that.
- Neither repo has branch protection on `main` (`branches/main .protected = false`). Both have `allow_auto_merge = false`. co-abap-plugin's only ruleset has `deletion` and `non_fast_forward` rules and no required status checks.

### 6.2 Status

- **Owner decision (2026-12-02): auto-merge must require passing checks.** The co-abap-plugin implementation landed in #112 (`0f0ea089d`): it requires an approval and passing checks before it merges. It is **not part of PR-1 or PR-2**.
- **The templates do not ship `auto-merge.yml`** (common or any variant), so there is no template delivery to change.
- **Recommendation (not applied, owner choice)**: enable branch protection or a ruleset on `main` with the CI checks required, and set `allow_auto_merge = true` on both repos. GitHub's native auto-merge could then replace the custom workflow entirely, and the merge condition would be enforced by the platform instead of by script logic.
- Ordering note: co-abap already has Dependabot enabled (`907bfbb`). co-abap-plugin should land the auto-merge fix **before** it adds `dependabot.yml`.

## 7. (e) SAP integrity re-signing: confirmed, operational note only

Verified by reading `templates/co-abap/scripts/lib/sap-action-lib.ts` (around lines 795-870), `scripts/sap-integrity.ts` and `scripts/sap-mcp-proxy.ts`. The same constants are in the `co-abap` and `co-abap-plugin` clones.

- `INTEGRITY_ROOT_FILES = ['config/sap-action-policy.json', 'bunfig.toml', 'package.json']`. `INTEGRITY_CODE_FILES` adds the enforcement scripts plus `bunfig.toml` and `package.json` relative to `CODE_DIR`, which resolves to the repo root (`resolve(import.meta.dir, '..')`). Bun preload targets are hashed too.
- The HMAC-signed manifest lives per machine at `~/.config/co-abap/manifests/<repo-hash>.json`. On any mismatch, the proxy allows only its hardcoded read-only calls until a human runs `bun scripts/sap-integrity.ts sign`, which asks for a typed `sign` on `/dev/tty`.
- **Not hashed**: `bun.lock` and `scripts/package.json`.

**Operational note** (for co-abap today, and for co-abap-plugin once it enables Dependabot): after a merged change to **root** `package.json`, whether from Dependabot or a human, each maintainer machine must pull, review the diff, and run `bun scripts/sap-integrity.ts verify` and then `bun scripts/sap-integrity.ts sign`. Until then the SAP proxy is read-only on that machine. This fails closed as designed and is not a defect. A Dependabot update that changes only `bun.lock`, or only `/scripts`, does not trigger it. Whether bun version updates rewrite `package.json` ranges or only the lockfile is **unverified** (§11). A `versioning-strategy: lockfile-only` setting for the root entry would avoid the re-sign if bun supports it. That support is unverified, so it is listed as §12 Q5 and not recommended here.

## 8. Non-template effects

- No change to CI workflows, `common-contract.json`, `variant.json` schema or the scaffold code.
- PR-2 adds one new delivered file per scaffold. Projects that run the CI `secret-scan` / audit are unaffected, because the file contains no secrets and no placeholders.

## 9. (f) PR plan

**PR-1: root (merge first).** Branch dependency: PR-2 must not merge before PR-1. Otherwise the file resolves as `SYNC` on the next wave.

- `scripts/lib/upgrade-policy.ts` v1.60.0: add `.github/dependabot.yml` to `ADD_IF_MISSING_FILES`, with a claim-site comment citing this spec. The `/sync` publish carries the change into `templates/common/scripts/lib/upgrade-policy.ts`.
- `tests/unit/upgrade-policy.test.ts`: the claim pin from §4.1.
- `docs/templates/variant-shadow-allowlist.json`: three `variant-owned` rows for `.github/dependabot.yml` (co-consult, co-design, co-game; reason "variant-shipped nested manifests, dependabot nested-manifest rule"). Until PR-2 lands, these may show as `shadow-allowlist-stale` (WARN, never fails).
- Root `CHANGELOG.md` entry, then `bun run test:unit` and `/sync`.

**PR-2: template-only.**

- New `templates/common/.github/dependabot.yml` (§3.1).
- New `templates/co-consult/.github/dependabot.yml`, `templates/co-design/.github/dependabot.yml` and `templates/co-game/.github/dependabot.yml` (§3.2 table; same header).
- `templates/CHANGELOG.md` `[Unreleased]` → `### Added` entry. No `templates/VERSION` bump: it rides the next release cut (T-20261129-010).

**Optional root follow-ups (separate PRs, any order after PR-2):**

- **R1**: `dependency-audit.ts` v1.4.0 multi-lockfile audit plus an INFO coverage line (§5.2), with unit tests in `tests/unit/dependency-audit.test.ts`.
- **R2**: a WARN-only validate-templates arm. For each variant's effective tree, every directory holding a template-shipped manifest outside the root must have a matching entry in the effective `.github/dependabot.yml`. This stops a future variant that adds a nested manifest from forgetting its overlay.

**Project-side actions (each in its own repo, not in this workspace PR):** the co-safety, co-newbiz, and co-abap-plugin hand-written files are complete (§4.4), and the co-abap-plugin auto-merge gate is complete (#112). Optionally, co-architect could reconsider whether a root lockless `package.json` plus `/scripts` matches rule 1. Its current file is already correct under rule 3.

### 9.1 Acceptance commands

Run from the workspace root after both PRs:

```bash
# 1. Claim resolves to add-if-missing (all variants)
bun scripts/check-upgrade-coverage.ts --json | bun -e 'const d=JSON.parse(await Bun.stdin.text()); const r=d.files.filter(f=>f.rel===".github/dependabot.yml"); if(!r.length||r.some(f=>f.policy!=="ADD_IF_MISSING")) {console.error(r); process.exit(1)} console.log(r.map(f=>`${f.variant}:${f.source}`).join(" "))'
bun scripts/check-upgrade-coverage.ts --strict

# 2. Unit pin
bun test tests/unit/upgrade-policy.test.ts

# 3. Fresh scaffold contains the file (common and an overlay variant)
bun scripts/new-project.ts "tests/.temp/dbt-common" --variant co-develop
bun scripts/new-project.ts "tests/.temp/dbt-game" --variant co-game
test -f tests/.temp/dbt-common/.github/dependabot.yml && test -f tests/.temp/dbt-game/.github/dependabot.yml

# 4. YAML validates and has the expected shape
for f in templates/common/.github/dependabot.yml templates/co-{consult,design,game}/.github/dependabot.yml tests/.temp/dbt-*/.github/dependabot.yml; do
  bun -e "const y=Bun.YAML.parse(await Bun.file('$f').text()); if(y.version!==2||!y.updates?.some(u=>u['package-ecosystem']==='github-actions'&&u.directory==='/')) throw new Error('$f'); console.log('$f ok', y.updates.length)"
done

# 5. Upgrade dry-run on a project without the file shows NEW (writes nothing)
bun scripts/upgrade-project.ts Projects/co-newbiz --dry-run 2>&1 | grep -F "NEW    .github/dependabot.yml"
#    and on a project with a hand-shaped file shows no delivery (SEED_SKIP row in the decision log)
bun scripts/upgrade-project.ts Projects/co-game --dry-run 2>&1 | grep -F ".github/dependabot.yml"

# cleanup
rm -rf tests/.temp/dbt-common tests/.temp/dbt-game
```

Run check 5 on co-newbiz **before** its hand-written file lands. After that, the expected row is `SEED_SKIP`. A freshly scaffolded project whose file is deleted is **not** a valid probe for `NEW`: its delivery baseline makes the tombstone guard fire `TOMBSTONED` (by design).

### 9.2 Rollback

- **Revert PR-2 first.** New scaffolds stop getting the file. Already-seeded project copies stay, because there is no deletion arm. A project that wants it gone deletes it and records `--tombstone .github/dependabot.yml`.
- **Then, if needed, revert PR-1.** Reverting PR-1 while the template file still exists would reclassify it to `SYNC` and expose the seven hand-shaped fleet files to overwrite or conflict. Never revert PR-1 alone.
- No data migration or state file is involved.

## 10. Non-goals

- Dependabot `groups`, PR limits, labels, reviewers, target branches or schedules other than weekly.
- Making pip or docker entries part of the common standard.
- Moving any `auto-merge.yml` into templates.
- Changing the waiver schema.
- Delivering anything to co-abap-plugin through fleet machinery.

## 11. What I could not verify

- How Dependabot handles an entry whose directory has `package.json` but no `bun.lock` (co-deck `/scripts`, co-design template `playground/` before its first install), or has no manifest at all.
- How a `directories` glob behaves when it matches no manifest.
- Whether bun version updates rewrite `package.json` ranges or only `bun.lock` (the default `versioning-strategy` for bun), and whether `versioning-strategy: lockfile-only` is honored for bun. This decides whether Dependabot PRs trigger the SAP re-sign (§7).
- Whether a human approval on a Dependabot PR gives the co-abap-plugin workflow a write token (§6.1). I inferred it and did not test it.
- Whether Dependabot bun handles bun-workspace members from a single `/` entry.
- The companion runtime-SSOT design does not verify Dependabot support for Bun workspace members; that support remains unverified.
- I did not run `upgrade-project --dry-run` or a scaffold for this design, because PR-1 and PR-2 do not exist yet. The engine behavior in §4.1 comes from reading the code at `scripts/upgrade-project.ts` around lines 8974-9005 and `scripts/lib/upgrade-policy.ts` `tombstoneGuard`.

## 12. Owner questions

1. **Header comment versus byte identity.** Ship the three-line header (recommended: the file is the only delivered place to state the rule), or keep the body byte-identical to blob `907bfbb` and record the rule only in this design?
2. **Overlay set.** Confirm overlays for co-consult (pip `/python`), co-design and co-game. Should co-consult's pip entry be in the template, or treated as project opt-in under rule 6?
3. **R1 priority.** Approve the multi-lockfile `dependency-audit` extension as the next root task? co-architect currently has zero audited lockfiles.
4. **co-newbiz scope.** For its 2026-12-09 file: bun ×4 plus actions only, or also pip `/python` and docker `/docker`?
5. **SAP re-sign friction.** For co-abap, accept per-machine re-signing after root `package.json` bumps (current state, fail-closed), or investigate `versioning-strategy: lockfile-only` for the root bun entry once its bun support is confirmed?
6. **Native auto-merge.** Adopt the §6.2 recommendation (branch protection or ruleset with required checks, plus `allow_auto_merge`) for co-abap and co-abap-plugin, retiring the custom workflow?

## 13. Reply text for `upstream.resolution` (U-20261202-001)

> Reviewed. Accepted in part. The common template will deliver `.github/dependabot.yml` as an add-if-missing seed: bun at `/` weekly plus github-actions at `/` weekly, with a header stating the rule of one entry per directory that has its own manifest. Existing files are never overwritten or deleted. Variants that ship nested manifests (co-consult, co-design, co-game) deliver their own overlay. Projects that add their own nested manifests add the matching entries themselves. Corrections: on GitHub, 14 of 17 repositories already carry the file (only co-abap-plugin, co-newbiz and co-safety lack it), and co-abap's auto-merge workflow already requires passing checks. Confirmed: co-abap-plugin's auto-merge merges on approval without checks, and that is being fixed separately per an owner decision. Its `scripts/bun.lock` is not covered by the root entry or by the root-only dependency audit, and a dependency-audit extension to nested lockfiles is proposed. The SAP integrity manifest hashes root `package.json` (not `bun.lock` or `scripts/package.json`), so a merged root manifest bump needs a per-machine re-sign. Vendor documentation confirms text `bun.lock` support for version updates. Bun security updates are not supported by Dependabot, so the CI dependency audit remains the vulnerability gate. co-abap-plugin is outside the template fleet, so the template change will not reach it. Its local three-entry design (bun `/`, bun `/scripts`, github-actions `/`) is consistent with the rule and should be implemented in the project after its auto-merge fix lands. Spec: `2026-12-02-dependabot-template-delivery-design`.
