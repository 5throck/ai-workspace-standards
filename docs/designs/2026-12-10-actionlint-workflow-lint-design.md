# Design: actionlint workflow lint for L0 and the delivered template

- **Spec id**: `2026-12-10-actionlint-workflow-lint-design`
- **Date**: 2026-12-10 (revised the same day; see Revision history)
- **Status**: implemented — approved by the user on 2026-12-10 (rulings R1-R4: R4 makes the wrapper L0-only and drops PR-2); PR-1 (root: wrapper, tests, shadow audit arm, empty baseline) implemented; the install approval (decision 1) remains pending
- **Ticket**: none yet
- **Scope**: L0 only (R4). One PR (PR-1): `scripts/workflow-lint.ts`, the `scripts/audit.ts` arm, `scripts/validate-doc-folder.ts` allowlist, `scripts/SCRIPTS.md` row, tests, baseline. Its only `templates/` diff is the mirrored publish output listed in §D7. No `.github/workflows/**` file changes.
- **Related**: ADR-0105 (billing-wall merge authority, protected paths); ADR-0109 (toolchain SSOT); DEC-20261210-01 (PR-1 mirror paths); `docs/designs/2026-12-06-billing-fallback-merge-gate-design.md`; `docs/designs/2026-12-07-merge-gate-fleet-config-design.md`; AGENTS.md §7 Computational Integrity (no install without security review and explicit user approval)

## Summary

The workspace has no workflow linter. CI cannot catch workflow errors because GitHub Actions is billing-blocked
fleet-wide. `merge-gate.ts` refuses every PR that touches `.github/workflows/**`, so each action bump is merged by
hand with a manual compatibility review. This design adds `actionlint` v1.7.12 as the **only** workflow linter
(R1). It ships as a pinned, checksum- and provenance-verified release binary in a per-user cache. A thin wrapper
(`scripts/workflow-lint.ts`) runs it with shellcheck integration **off** (R2), so every machine gets the same
verdict. On the 11 L0 and template workflows that configuration reports 0 findings, so the committed baseline
starts empty. The wrapper stays at L0 (R4). Fleet workflows are linted on demand from the workspace. The wrapper
reaches `audit.ts` in shadow mode first and is promoted to enforce on a user-set date. The design also states
plainly what actionlint **cannot** check here: action inputs behind SHA pins (R3, §D8).

## Rulings (decided by the user, 2026-12-10)

| # | Ruling | Basis |
|---|---|---|
| R1 | actionlint alone is the linter. The npm schema validator (`@action-validator/cli`) is **rejected**. | Head-to-head experiment, §Evidence |
| R2 | The wrapper runs actionlint with shellcheck integration **off** (`-shellcheck=`) by default (option A). pyflakes stays off. | shellcheck is not version-pinned, so a gate that depends on it is not reproducible across machines |
| R3 | The SHA-pin input-checking limit stands. The manual compatibility review stays a **required** step for major `actions/*` bumps. | Neither tool checks `with:` inputs of SHA-pinned actions (fixture l) |
| R4 | `workflow-lint.ts` stays L0-only. There is no template or fleet delivery. Fleet workflows are linted on demand from the workspace with `--project Projects/<name>`, using the single workspace install. Fleet projects carry no copy. The earlier delivery plan (PR-2) is **rejected**. | Ruled after PR-1 implementation; one install and one pin serve every checkout (§D1, §D7) |

## Evidence: 2026-12-10 experiment (`/private/tmp/wf-lint-experiment`)

Source: `results/matrix.md` and `results/raw.json` (96 runs). The counts below were recomputed from `raw.json`.

- **Tools**: actionlint v1.7.12 (darwin_arm64 archive sha256 equals the pinned digest and the `checksums.txt` line; `gh attestation verify` passed). `@action-validator/cli` 0.6.0 run through bun.
- **Fixtures**: 20 single-defect workflows (a-t) plus 1 valid control.

| Measure | actionlint (shellcheck on) | actionlint `-shellcheck=` | validator 0.6.0 |
|---|---|---|---|
| Fixtures detected (of 20) | 19 | 18 | 8 |
| Control false positives | 0 | 0 | 0 |
| Real L0 + template workflows (11 files): findings | 19 (7 files, all `[shellcheck]`) | **0** | 0 |
| Median wall time per file, all 32 files | 34 ms | 6 ms | 64 ms |

- **Overlap**: caught by both 8; actionlint only 11; **validator only 0**; caught by neither 1 (fixture l). With `-shellcheck=`: actionlint only 10; neither 2 (l, and m, the unquoted shell variable).
- Every validator catch (a, b, c, d, e, i, j, o) is also an actionlint catch. The validator adds no coverage.
- **Validator downsides**: last published 2024-02-23 (stale); one npm maintainer; GPL-3.0-only; one file per call; schema errors print as nested `oneOf` dumps (fixtures c, j).
- **Real-workflow shellcheck findings (19)**: 11 true but low-severity, 8 false positives (`.github/workflows/` unless a template path is given).
  - True: SC2044 (`for` over `find`) ×7: `templates/common/.github/workflows/ci.yml` (3), `templates/co-abap/.github/workflows/ci.yml` (3), `test.yml` (1). SC2337 ×2: `weekly-health-check.yml`, `templates/common/.github/workflows/delete-merged-branches.yml`. SC2206 (unquoted array split) ×1: `edu-sync.yml`. SC2183 (printf argument count) ×1: `cli-version-drift.yml`.
  - False positive: SC2016 (intentional single-quoted literal) ×4: `cli-version-drift.yml` (1), `edu-sync.yml` (2), `test.yml` (1). SC1083 (git `HEAD^{tree}`) ×4: `edu-sync.yml`.

## Context (verified 2026-12-10)

| Fact | Evidence |
|---|---|
| No workflow linter exists | The only repo mention of `actionlint` is `docs/designs/2026-09-19-local-ticket-runner-migration-design.md:60` ("`actionlint`-equivalent: YAML load") |
| L0 workflows: 8 files | `.github/workflows/` (cli-version-drift, edu-sync, external-deps-drift, fork-watch, nightly-scaffold-e2e, nightly-tickets, test, weekly-health-check) |
| Template workflows: 3 files | `templates/common/.github/workflows/{ci,delete-merged-branches}.yml`, `templates/co-abap/.github/workflows/ci.yml` |
| Fleet workflows: 43 files in 17 repos | 2 to 7 per repo; co-newbiz 7; co-abap, co-abap-plugin, co-safety, co-security 3; the other 12 have 2 |
| Fleet `ci.yml`: 11 of 17 are template copies | 10 are byte-identical to `templates/common` (sha256 `8f613024…`); co-abap equals `templates/co-abap` (`cf0d9723…`); co-design and co-develop equal each other (`213b60e5…`) but **not** the template; co-newbiz, co-price, co-work, co-abap-plugin are unique |
| The 2026-12-10 setup-node bump is fleet-only | co-design and co-develop pin `actions/setup-node@8fccf15… # v7.2.0`; L0 and templates still pin `49933ea…` (tag `v4.4.0`) |
| All actions are SHA-pinned with a version comment | L0 + templates: 45 `uses: owner/repo@<40-hex> # vX…` lines, 0 without a comment |
| Dependabot bumps actions weekly | `package-ecosystem: "github-actions"` in `.github/dependabot.yml` and `templates/common/.github/dependabot.yml` |
| Workflows are a protected path | `docs/protected-paths.json` lists `.github/workflows/**`; merge-gate refuses before it reads the rollup or runs the battery |
| Existing hand-rolled checks | `audit.ts` "Workflow permission hygiene" (`write-all` grants). `audit.ts` also has a `scripts/*.sh` shellcheck arm; there are 0 such files, so it is inert |
| CodeQL `Analyze (actions)` covers security queries only | No syntax, expression-type, `needs`, matrix, or input validity checks |
| Local tools | `actionlint` not installed in any repo or on `PATH` (experiment copy lives in `/private/tmp` only); `shellcheck` 0.12.0 present (Homebrew, unpinned); `go` and `docker` present |
| `toolchain.json` is closed | `{ "bun": "1.4.5", "node": "26" }`; `toolchain-check.ts` fails closed on any key other than bun/node/python; JSON-merged to the fleet; generates `.tool-versions` |
| `audit.ts` and `validate-doc-folder.ts` are L0+L1 and auto-mirrored | `/sync` runs `propagate-to-templates.ts --apply`; the root and L1 copies differ only by text transforms |
| Check X polices L1 references to L0 scripts | `scripts/lifecycle-sync-audit.ts` Check X (§D7) |

## Requirements

1. The linter MUST lint every L0 workflow and every `templates/*/.github/workflows/*` file.
2. The linter MUST lint any fleet checkout on demand, from the single workspace install.
3. Fleet projects MUST NOT install the tool or carry a copy of the wrapper (R4).
4. The binary MUST be pinned to one version and verified by sha256 before every run.
5. Installation MUST require explicit user approval. No script installs it implicitly.
6. A missing or unverified binary MUST print an explicit skip or failure. It MUST NOT read as a pass.
7. The verdict MUST NOT depend on any unpinned tool on the machine (R2).
8. The wrapper MUST NOT reach `templates/` (R4). The only `templates/` diff is the sanctioned publish output (§D7, DEC-20261210-01).
9. Unit tests MUST NOT need the real binary or the network.

## Decisions

### D1 — Scope: L0 + templates always; fleet on demand by path

The gate lints 11 files: 8 at L0 and 3 under `templates/`. Fleet projects are linted on demand from the workspace
with `bun scripts/workflow-lint.ts --project Projects/<name>`, which uses the same cached binary.

- 11 of the 17 fleet `ci.yml` files are template copies (10 of `templates/common`, 1 of `templates/co-abap`). Linting the 3 template files covers that delivered surface at its source. A fix lands once and reaches the fleet through `upgrade-project`.
- The remaining 32 fleet files are project-owned. Linting them on demand needs no per-repo install, baseline, pin, or wrapper copy.
- Per-fleet installs would multiply one supply-chain decision by 17 and create 17 pins that can drift.

### D2 — Install and pin: pinned release binary, sha256 + provenance verified

Latest release (`gh api repos/rhysd/actionlint/releases/latest`): **v1.7.12**, published 2026-03-30.
Repository `rhysd/actionlint`, MIT, not archived. Assets: `actionlint_1.7.12_checksums.txt` plus 11 archives.
Each archive has a GitHub-recorded sha256 digest. There are no `.sig`, `.pem`, or SBOM assets. A GitHub
artifact attestation (in-toto, predicate `https://slsa.dev/provenance/v1`) covers all 11 archives. It was built by
`rhysd/actionlint/.github/workflows/release.yaml` at `refs/tags/v1.7.12`.

| Option | Supply-chain evidence | Cross-platform | Verdict |
|---|---|---|---|
| (a) Release binary, pinned sha256 | Pinned archive digest + `checksums.txt` cross-check + SLSA v1 provenance; the binary hash is pinned too | macOS arm64, Linux amd64/arm64, Windows amd64/arm64 archives all exist | **Chosen** |
| (b) Container image by digest | Docker Hub digests; no attestation checked | Linux images only; adds a Docker daemon dependency to `audit.ts` | Rejected |
| (c) `go install …@v1.7.12` | Proves source integrity, not build provenance | Needs Go everywhere; no pinnable binary hash | Rejected |

**Pinned archive digests** (GitHub asset `digest` field; the install step cross-checks `checksums.txt`):

| Platform key | Archive | sha256 |
|---|---|---|
| darwin-arm64 | `actionlint_1.7.12_darwin_arm64.tar.gz` | `aba9ced2dee8d27fecca3dc7feb1a7f9a52caefa1eb46f3271ea66b6e0e6953f` |
| darwin-amd64 | `actionlint_1.7.12_darwin_amd64.tar.gz` | `5b44c3bc2255115c9b69e30efc0fecdf498fdb63c5d58e17084fd5f16324c644` |
| linux-amd64 | `actionlint_1.7.12_linux_amd64.tar.gz` | `8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8` |
| linux-arm64 | `actionlint_1.7.12_linux_arm64.tar.gz` | `325e971b6ba9bfa504672e29be93c24981eeb1c07576d730e9f7c8805afff0c6` |
| windows-amd64 | `actionlint_1.7.12_windows_amd64.zip` | `6e7241b51e6817ea6a047693d8e6fed13b31819c9a0dd6c5a726e1592d22f6e9` |
| windows-arm64 | `actionlint_1.7.12_windows_arm64.zip` | `cadcf7ea4efe3a68728893813643cebe1185e5b1d4be5b96245f65c9a4d5ea41` |

**Verification evidence (not approval).** On 2026-12-10 the experiment verified the darwin_arm64 archive: its
sha256 matched the pin above and `checksums.txt`, and `gh attestation verify` passed. The extracted darwin-arm64
binary (about 5.8 MB) hashed to `8db11704dc296f096216db4db65d86cd7f0ebfdf4c38453a1da276b137b88388`. PR-1 pins
that value. The approved install re-derives it and refuses on a difference. The other 5 binary digests are
**not** pinned yet (§Implementation notes). This evidence does not replace the install approval (pending decision 1).

**Where the pin lives: a typed constant inside `scripts/workflow-lint.ts`, not `toolchain.json`.**
- `toolchain-check.ts` rejects unknown keys. Adding `actionlint` needs a toolchain-check change and an ADR-0109 amendment.
- `toolchain.json` generates `.tool-versions`. mise/asdf would then install actionlint on every fleet machine through an unverified backend. That breaks Requirements 3 and 4.
- `toolchain.json` is JSON-merged to the fleet. An L0-only constant never leaves the workspace (R4).
- A pin bump is a wrapper version bump. It flows through `SCRIPTS.md` and `verify-scripts.ts --verify`.

**Binary location: one per-user cache outside every repository.** macOS/Linux:
`${XDG_CACHE_HOME:-$HOME/.cache}/ai-workspace/tools/actionlint/1.7.12/actionlint`. Windows:
`%LOCALAPPDATA%\ai-workspace\tools\actionlint\1.7.12\actionlint.exe`. One install serves L0 and all fleet
checkouts. No `.gitignore` change is needed. The wrapper never runs an `actionlint` found on `PATH`; it reports it and ignores it.

**Install procedure (`bun scripts/workflow-lint.ts --install`).** The user runs it, or approves one named run:
1. Select the host platform key; refuse unsupported platforms and platforms whose binary digest is not pinned.
2. Download the archive and `actionlint_1.7.12_checksums.txt` from the v1.7.12 release URL.
3. Compare the archive sha256 with the pinned digest **and** the `checksums.txt` line. Any mismatch refuses.
4. Run `gh attestation verify <archive> --repo rhysd/actionlint --signer-workflow rhysd/actionlint/.github/workflows/release.yaml`. A missing `gh` or a failed verification refuses. There is no skip flag.
5. Extract with the system `tar` (bsdtar on macOS and Windows 10+ reads `.zip`; GNU tar on Linux).
6. Compare the binary sha256 with the pinned binary digest; then write it into the cache.
7. Never use `sudo`, never edit `PATH`, never write inside a repository.

`audit.ts`, `/sync`, `merge-gate.ts`, and `battery.ts` never call `--install` and never touch the network.

### D3 — Wrapper contract: `scripts/workflow-lint.ts`

```
bun scripts/workflow-lint.ts [--project <dir>] [--paths <file>...] [--mode off|shadow|enforce]
                             [--baseline <file>] [--json]
bun scripts/workflow-lint.ts --update-baseline [--accept-new] [--prune]
bun scripts/workflow-lint.ts --install
bun scripts/workflow-lint.ts --status        # pin, cache path, binary hash state
```

- **Path set**: `<project>/.github/workflows/*.{yml,yaml}`; when `templates/common` exists (L0), add `templates/*/.github/workflows/*.{yml,yaml}`. `--paths` replaces the set.
- **Invocation (fixed)**: `actionlint -format '{{json .}}' -no-color -shellcheck= -pyflakes= <files…>`, cwd = the project. No flag or env var re-enables shellcheck or pyflakes in this version (R2). A `shellcheck` binary on `PATH` has no effect on output.
- **Project extension point**: a fleet project may own `.github/actionlint.yaml` (for example, self-hosted runner labels). The on-demand run reads it from the project cwd. It is the only sanctioned per-project customization.
- **Run-time verification**: every run re-hashes the cached binary (about 6 MB) against the pinned binary digest.
- **Output**: one line per finding, `path:line:col [kind] message`, repo-relative forward-slash paths (Windows too). The last line is one summary line, in the style of battery's `TEST-RUN-SUMMARY`:
  `WORKFLOW-LINT-SUMMARY mode=<m> actionlint=1.7.12 files=<n> findings=<n> new=<n> baselined=<n> stale=<n> shellcheck=off pyflakes=off skipped=<reason|none>`
- **Reproducibility property**: for the same inputs, pin, and mode, the finding lines and summary line are byte-identical on every machine.
- **Invariant guard**: a finding of kind `shellcheck` or `pyflakes` means the disable flags did not apply. The wrapper treats it as a tool error (exit 3), never as a finding.

**Exit codes** (the actionlint exit code is never passed through as-is):

| Wrapper exit | Meaning |
|---|---|
| 0 | No findings outside the baseline; or mode `shadow`/`off` |
| 1 | `enforce`: at least one finding outside the baseline |
| 2 | Usage error |
| 3 | `enforce`: tool unavailable, binary digest not pinned, binary hash mismatch, actionlint exit 2/3 (bad options, fatal error), or the invariant guard tripped |

**SKIP semantics.** The only skip source is the actionlint binary itself: not installed, digest not pinned for
the host platform, or hash mismatch. shellcheck presence never produces a SKIP, WARN, or summary difference. In
`shadow` mode the wrapper prints `[SKIP] workflow-lint: <reason>` plus its own exact remediation line, sets
`skipped=<reason>`, and exits 0. That matches the `audit.ts` `Skip()` convention ("a self-skipped gate must never
read as a pass"). In `enforce` mode the same condition exits 3.

### D4 — Integration points

| Surface | Decision |
|---|---|
| `scripts/audit.ts` | New arm guarded by `fs.existsSync("scripts/workflow-lint.ts")`; spawns the wrapper through an argument array. Mode: `WORKFLOW_LINT_MODE` env or `--workflow-lint-enforce`; default `shadow` (findings → `Warn`, skip → `Skip`). The default flips to `enforce` at Stage 3 (new findings → `Fail`; unavailable tool at L0 → `Fail`). This mirrors the `SPEC_EVIDENCE_ENFORCE` soak pattern. Hint strings name no literal wrapper command (§D7). |
| `scripts/validate-doc-folder.ts` | v1.9.0: allowlist gains `workflow-lint-baseline.json` |
| `scripts/merge-gate.ts` / `battery.ts` | **No change proposed** (pending decision 3). Workflow PRs are refused at the protected-path arm before the battery runs. For every other PR the battery already runs `audit.ts`, so the arm runs transitively. |
| Manual merge of workflow PRs | Mandatory step for the human merge of a protected-path workflow PR (including weekly Dependabot bumps): from the workspace, run `bun scripts/workflow-lint.ts --project <checkout> --mode enforce` on the PR head and paste the summary line into the PR. For a **major** `actions/*` bump, the manual compatibility review (§D8) is also required. Documented in the wrapper usage header only; no template doc carries it (R4). |
| CI workflow job | **Not added.** A new job edits a protected path and cannot run under the billing wall (open question 1). |
| `scripts/SCRIPTS.md` / `verify-scripts.ts` | New row `workflow-lint.ts`, `@version 1.0.0`, layer **L0** (permanent, R4). `audit.ts` and `validate-doc-folder.ts` rows bumped. |
| Tests | `tests/unit/workflow-lint.test.ts` and fixtures under `tests/fixtures/workflow-lint/` (§Test plan). |

### D5 — shellcheck and pyflakes: off (R2)

- **shellcheck integration: off.** The wrapper always passes `-shellcheck=`. Reason: shellcheck is not version-pinned (Homebrew 0.12.0 here), so findings vary by machine, and a gate must be reproducible.
- **Measured effect** on the 11 L0 + template workflows: with shellcheck on, 19 findings, all `[shellcheck]` (§Evidence); with `-shellcheck=`, 0. Turning it off removes noise, not workflow-structure coverage.
- **Accepted coverage loss**: shell-script defects inside `run:` steps (experiment fixture m) are not caught.
- **Upgrade path** (Stage 4, only if shell defects prove to cause real incidents), as a separate design and approval: pin shellcheck as a second verified tool under the D2 rules; ship a suppression list for the 8 known false positives (SC2016 ×4, SC1083 ×4); re-measure and baseline the rest before any enforce flip.
- **Optional cleanup (not part of the gate PR)**: the 11 true findings (SC2044 ×7, SC2337 ×2, SC2206 ×1, SC2183 ×1; files in §Evidence). Each fix touches `.github/workflows/**` and takes the manual protected-path merge. Template fixes reach the fleet through `upgrade-project`.
- **pyflakes: off** (`-pyflakes=`). L0, templates, and the fleet have 0 `shell: python` steps. If one appears later, the wrapper prints a WARN line naming it, so the gap is never silent.

### D6 — Baseline

- **File**: `docs/workflow-lint-baseline.json` (L0, tracked). Templates and L0 share one baseline. On-demand fleet runs use no baseline and report every finding.
- **Starts empty**: `{"version":1,"entries":[]}`. With `-shellcheck= -pyflakes=`, actionlint v1.7.12 reports 0 findings on the 11 files (§Evidence). That result does not depend on the install timing.
- **Why keep the mechanism**: a future pin bump can add rules and surface new findings. The baseline lets that bump land without fixing workflows in the same PR.
- **Entry**: `{ file, kind, message, fingerprint }`; fingerprint = sha256 of `file`, `kind`, `message`. Line and column are excluded to avoid churn. Identical findings count as a multiset.
- **Shrink-only**: `--update-baseline` refuses new entries unless `--accept-new` is passed. `--prune` removes only stale entries. `audit.ts` WARNs on stale entries.
- **Never fix in the gate PR.** Workflow fixes land in separate PRs with the manual protected-path merge.

### D7 — Delivery: L0 only (R4); the mirrored `audit.ts` arm

**Nothing about `workflow-lint.ts` itself reaches `templates/`**: no wrapper copy, no L1 `SCRIPTS.md` row, no
`templates/common/docs/context.md` sentence. The sanctioned L0→L1 publish step of `/sync` still mirrors the
L0+L1 scripts that PR-1 edits. PR-1 therefore carries these `templates/common` paths, all mechanical publish output:

| Mirrored path | Content |
|---|---|
| `templates/common/scripts/audit.ts` | The workflow-lint arm. It is dead code at L1: the `existsSync` guard is false because the wrapper never exists there |
| `templates/common/scripts/validate-doc-folder.ts` | One allowlist string, `workflow-lint-baseline.json` (v1.9.0) |
| `templates/common/scripts/SCRIPTS.md` | The mirrored registry span (`audit.ts`, `validate-doc-folder.ts` version rows) |
| `templates/common/scripts/README.md` | Regenerated footer date only |

The user allowed the first three in DEC-20261210-01. `templates/common/scripts/README.md` is not named there (see Open question 2).

**Check X finding (from implementation).** `scripts/lifecycle-sync-audit.ts` Check X scans
`templates/common/scripts/**/*.ts` for scripts registered L0 or L0-only. It flags two literal forms:
`bun [run] scripts/<name>` and `import … from '…/<name>'`. It does not see `existsSync` guards or spawn argument
arrays. The arm as first written carried three `Warn`/`Skip` hint strings with the literal
`bun scripts/workflow-lint.ts` (no-summary, shadow findings, stale baseline). Mirrored to L1, each one trips Check X.

**Wiring decision (option A).**
- Keep the arm in `scripts/audit.ts`, guarded by `existsSync`, spawning the wrapper through an argument array.
- Shadow semantics and the SKIP counter stay unchanged.
- Reword the three hint strings so none carries a literal `bun scripts/workflow-lint…` command. The wrapper prints its own exact remediation lines.
- This follows the existing ~20 L0-only arms in `audit.ts` (agent-lifecycle-audit, skill-lifecycle-audit, verify-scripts, validate-skills, …).
- No `INTENTIONAL_CROSS_REFS` entry and no Check X change.

| Alternative | Verdict |
|---|---|
| (b) Register `workflow-lint.ts` as L0+L1 | Rejected: contradicts R4 |
| (c) A Check X exemption (`INTENTIONAL_CROSS_REFS` entry or rule change) | Rejected: weakens a governance check to fit one arm |
| (B) Root-only `scripts/audit-variant.ts` hook instead of an `audit.ts` arm | Rejected: works, but stretches the variant-hook contract. Its exit-code-only summary would make a shadow-mode SKIP read as a PASS, which breaks "a skip never reads as a pass" |

Fleet projects never carry or patch the wrapper. Project needs go in the project's `.github/actionlint.yaml` (§D3).

### D8 — Coverage limit: SHA-pinned action inputs (R3)

actionlint validates `with:` inputs only for popular actions referenced by a **major tag** (for example
`actions/checkout@v4`), using a dataset embedded at build time. A commit-SHA reference is not looked up. Every
`uses:` in this workspace is SHA-pinned. The validator does not check `with:` inputs at all.

- **Experiment proof**: fixture k (bogus `with:` key, `actions/checkout@v4`) → actionlint `[action]` finding. Fixture l (same key, SHA-pinned) → **both tools exit 0**.
- **Dataset reach (v1.7.12)**: even if the wrapper mapped each SHA comment back to a major tag, 9 of 45 L0 + template lines and 46 of 287 fleet lines would resolve. The dataset stops at `actions/checkout@v6`, `actions/setup-node@v6`, and `actions/setup-python@v6`. The workspace uses checkout v7.0.1, setup-python v7.1.0, and (fleet) setup-node v7.2.0.
- **Consequence: actionlint would NOT have caught any input incompatibility in the 2026-12-10 setup-node 4→7 bump.** A wrong input name would also pass with exit 0.
- **Required manual step (unchanged)**: for every major `actions/*` bump, compare the release notes and `action.yml` at the new SHA against the workflow's `with:` inputs. The 2026-12-10 setup-node 4→7 review is the model. The lint summary line does not replace this review.

What the gate adds mechanically (experiment kinds in brackets): YAML and schema keys `[syntax-check]`,
expression syntax and types `[expression]`, `needs` references and cycles `[job-needs]`, matrix and
`steps.*.outputs` references, runner labels `[runner-label]`, events and cron `[events]`, constant `if:`
`[if-cond]`, duplicate ids `[id]`, permissions `[permissions]`, deprecated commands `[deprecated-commands]`,
script-injection patterns, and reusable-workflow contracts. A "tag-shadow" pass is **not** built (open question 3).

## Implementation notes (PR-1, 2026-12-10)

- **Binary digests: 1 of 6 pinned.** Only darwin-arm64 carries a binary digest (`8db11704…88388`). The other five `binarySha256` values are `null`. On those platforms the code refuses `--install` and refuses to run, with reason `binary-digest-not-pinned`. Deriving them needs the approved install (decision 1). The acceptance item for 6 binary digests stays open until then.
- **Test seams.** A fake binary cannot match the real digest, so two seams exist: `readBinaryHash` on the lint deps, and a `pin` override on the install deps. There is no env-var override, so there is no runtime escape hatch.
- **`--json`.** The wrapper prints one JSON line that carries the single summary string.
- **Baseline file** is `{"version":1,"entries":[]}`.
- **Unrelated test failure.** The unit test `upgrade-project-keep-disposition` fails identically on a clean HEAD. It is unrelated to this design.
- **Hint strings.** At the time of this revision the three `audit.ts` hint strings still carry the literal command. Task 3a rewords them before `/sync`.

## Rejected alternatives

| Option | Why rejected |
|---|---|
| `@action-validator/cli` (npm schema validator), alone or alongside actionlint | **R1, 2026-12-10.** 8 of 20 fixtures vs 19; 0 validator-only catches; stale (2024-02-23), single maintainer, GPL-3.0-only, one file per call, nested `oneOf` messages |
| shellcheck integration on, advisory (first-draft D5) | Machine-dependent output in every run; 19 findings on 11 files, 8 of them false positives; adds a WARN/SKIP state that varies per machine (R2) |
| shellcheck integration on, enforced, unpinned | Not reproducible across machines (R2) |
| Template and fleet delivery of the wrapper (former PR-2, layer flip to L0+L1) | **R4, 2026-12-10.** One workspace install already lints any checkout with `--project`; delivered copies add 17 wrapper copies, upgrade churn, and a patch surface. Wiring alternatives (b), (c), (B): §D7 |
| Do nothing; wait for billing to return | Running workflows catches errors only after merge and only on triggered paths. Dependabot PRs keep arriving weekly. |
| Hand-rolled YAML validation | Re-implements the Actions schema and expression type checker; must track GitHub changes by hand |
| Rely on CodeQL `Analyze (actions)` | Security queries only; also runs in Actions, which is billing-blocked |
| Per-repo installs (17 fleet + L0) | 18 install decisions and 18 drifting pins; `--project` covers the fleet from one verified binary |
| Pin in `toolchain.json` | Closed schema; JSON-merged to the fleet; drives mise/asdf installs (§D2) |
| Extend `external-deps.json` with a `binary` type | Installs per project into `external/<id>` (conflicts with Requirement 3); schema v3 change is larger than this need |
| Container image / `go install` | Linux-only images and a Docker dependency / no pinnable binary hash (§D2) |
| Use any `actionlint` on `PATH` | Version and build vary per machine |
| Add a lint step to `battery.ts` now | Never runs for workflow PRs (protected-path refusal comes first) |

## Residual risks (accepted)

1. **Upstream release cadence.** The latest release is about 8 months old; its action dataset lags the majors in use (§D8). A newer release needs a new pin, review, and approval.
2. **Single maintainer upstream.** Mitigated by pinned hashes and SLSA provenance; not mitigated against a malicious tagged release. The review at each pin bump is the control.
3. **The cache is user-writable.** The run-time hash check detects replacement. The threat model is the supply chain, not a hostile local user.
4. **Windows extraction relies on the system `tar`.** If absent, `--install` refuses with a named reason.
5. **Comment-to-SHA truthfulness is unchecked.** A wrong `# vX` comment is not detected (no network in the gate).
6. **No shell-script coverage in `run:` steps** (R2). The 11 known true findings stay until the optional cleanup.
7. **The dead L1 arm keys on a path.** A fleet project that adds its own `scripts/workflow-lint.ts` would wake the arm in its `audit.ts`. R4 forbids such a copy, and the arm stays shadow (WARN/SKIP only).

## Platform Impact

| Platform | Impact | Files Affected |
|---|---|---|
| Claude Code | None. No agent, command, skill, hook, or settings change; the wrapper is a platform-neutral `bun` script | N/A |
| Antigravity (GEMINI.md) | None. No instruction file, command, or platform wiring changes; every platform reaches the gate through `bun scripts/audit.ts` | N/A |
| templates/common | Publish-step mirrors only (§D7, DEC-20261210-01); no `workflow-lint.ts` and no doc change (R4) | `templates/common/scripts/{audit.ts,validate-doc-folder.ts,SCRIPTS.md,README.md}` |

**Accessibility / Preview Verification**: no UI. Plain-text output; each line carries its own label (`WARN`,
`[SKIP]`, `FAIL`), never color alone (`-no-color`). ADR-0070 preview verification does not apply.

## Acceptance criteria

- [ ] `scripts/workflow-lint.ts` embeds the v1.7.12 pin: 6 archive digests and the darwin-arm64 binary digest.
- [ ] **Open until the install is approved**: the 5 remaining binary digests, derived from verified archives.
- [ ] The darwin-arm64 binary digest equals `8db11704…88388`; the approved install refuses on a difference.
- [ ] A platform with a `null` binary digest refuses `--install` and runs with reason `binary-digest-not-pinned`.
- [ ] `--install` refuses on a digest mismatch, a `checksums.txt` mismatch, or a failed attestation.
- [ ] Every run re-hashes the cached binary and refuses a mismatch.
- [ ] An `actionlint` on `PATH` is reported and never executed.
- [ ] Every actionlint invocation includes `-shellcheck=` and `-pyflakes=`.
- [ ] Output is identical whether or not `shellcheck` is on `PATH`.
- [ ] A `shellcheck` or `pyflakes` kind finding exits 3 (invariant guard).
- [ ] Shadow mode with no binary prints `[SKIP]` and exits 0; enforce mode with no binary exits 3.
- [ ] Enforce mode with a finding outside the baseline exits 1.
- [ ] Each run prints exactly one `WORKFLOW-LINT-SUMMARY` line, with `shellcheck=off pyflakes=off`; `--json` prints one JSON line carrying it.
- [ ] `docs/workflow-lint-baseline.json` is committed as `{"version":1,"entries":[]}`.
- [ ] A real-binary run on the 11 L0 + template files reports 0 findings (after the install).
- [ ] `audit.ts` shows WARN or SKIP for the arm, never Fail, while the default is `shadow`.
- [ ] No `audit.ts` hint string contains a literal `bun scripts/workflow-lint` command; Check X passes with no `INTENTIONAL_CROSS_REFS` entry.
- [ ] Unit tests pass without the binary and without network, on all 3 OS path styles.
- [ ] `bun scripts/audit.ts`, `bun scripts/verify-scripts.ts --verify`, and `bun run test:unit` pass (apart from the known unrelated `upgrade-project-keep-disposition` failure).
- [ ] PR-1 changes no file under `.github/workflows/**`. Its `templates/` diff is only the §D7 mirrored paths. No `workflow-lint.ts` exists under `templates/` or `Projects/`.

## Test plan

**Fixture set** (`tests/fixtures/workflow-lint/`), modeled on the experiment's seeded defects. Each file has one
defect. Unit tests pair each fixture with recorded actionlint JSON (`recorded.json`) from a `-shellcheck= -pyflakes=` run.

| Fixture | Seeded defect | Expected kind |
|---|---|---|
| `00-control.yml` | none (valid ci.yml) | 0 findings |
| a, b, c, d, i | YAML syntax error; unknown top-level key; unknown job key; missing `runs-on`; `timeout-minutes: abc` | `syntax-check` |
| e, f | `needs` a missing job; `needs` cycle | `job-needs` |
| g, h, p | malformed expression; undefined step id; undefined matrix key | `expression` |
| j, q | invalid `on:` event; invalid cron | `events` |
| k, n, o | bogus `with:` key on `actions/checkout@v4`; `::set-output`; invalid permissions value | `action`; `deprecated-commands`; `permissions` |
| r, s, t | `if: ${{ 'false' }}`; duplicate step ids; invalid `runs-on` label | `if-cond`; `id`; `runner-label` |
| l, m (known misses) | bogus `with:` key on a SHA-pinned action; unquoted shell variable | **0 findings** — pin the §D8 limit and the R2 trade-off |

**Unit cases.** Tests inject a fake runner function and use the two seams in §Implementation notes (no env-var binary override).

| # | Case | Assertion |
|---|---|---|
| a, c | Control (runner returns `[]`); known-miss fixtures l and m | exit 0, `findings=0` |
| b | Each defect fixture (18), empty baseline, `enforce` | exit 1, `new=1`, expected kind, normalized `path:line:col [kind]` line |
| d | Finding present in baseline; then moved 5 lines down | exit 0, `baselined=1`; fingerprint unchanged |
| e | Baseline entry not produced | `stale=1`, WARN; `--prune` removes only that entry |
| f | `--update-baseline` with a new finding, no `--accept-new` | refused; file unchanged |
| g | Argument vector of every invocation | contains `-shellcheck=` and `-pyflakes=`; never a shellcheck path |
| h | Runner returns a `shellcheck` kind finding | exit 3 in `enforce`; WARN naming the guard in `shadow` |
| i | No cached binary, or digest not pinned; `shadow` / `enforce` | `[SKIP]` + exit 0 / exit 3 |
| j | Cached binary hash mismatch | exit 3 in `enforce`; `[SKIP]` with the reason in `shadow` |
| k | Runner exit 2 or 3 | wrapper exit 3, never 0 in `enforce` |
| l | Install verifier: wrong archive digest, missing `checksums.txt` line, attestation failure (stubbed) | each refuses; nothing written to the cache |
| m | Path set at L0 vs a project checkout; Windows-style input paths | correct file lists; forward-slash output |
| n | `shell: python` step present | WARN names it (pyflakes off) |

**Integration test (optional).** Runs the real binary against the fixture set and the 11 live files, only when
the verified cache exists. It asserts the kinds above and 0 live findings. Without the cache it prints an explicit
skip, never a silent pass.

## Rollout stages

| Stage | Content | Exit criteria |
|---|---|---|
| 0 | Design Gate approval; `security-expert` review of D2; user install approval | Recorded user approval naming v1.7.12 and the install command (pending decision 1) |
| 1 | PR-1 merged; tool installed on the operator machine | Arm visible in `audit.ts` in shadow; empty baseline committed; summary line in the `/sync` output |
| 2 | L0 shadow soak | 14 consecutive days with `new=0` and no `skipped` on the operator machine; every workflow PR merged in the window carries a pasted summary line |
| 3 | Flip the L0 default to `enforce` (separate PR) | On the user-set date (pending decision 2), and only once the Stage 2 criteria hold; `audit.ts` Fails on new findings at L0 |
| 4 | Optional: shellcheck upgrade path (§D5), 11-finding cleanup, tag-shadow pass, CI job after billing returns | Each is a separate design or decision |

Fleet workflows have no enforcement stage. They are linted on demand only (R4, §D1).

## Task table (for the later execution plan)

| # | Task | Agent | Tier | Model | State |
|---|---|---|---|---|---|
| 0 | This design doc (revised) | architect | High | opus | done |
| 0a | Design Gate decision; register spec after approval | pm | Medium | inherit (session) | done |
| 0b | Security review of D2 (source, provenance, install steps) | security-expert | Medium | sonnet | open |
| 0c | Install pinned v1.7.12 — **user action, or one named run approved by the user** | user / automation-engineer | Medium | sonnet | pending decision 1 |
| 0d | Derive and pin the 5 remaining binary digests from verified archives | automation-engineer | Medium | sonnet | after 0c |
| 1 | `scripts/workflow-lint.ts` (pin, install, verify, fixed flags, normalize, baseline, guard) + `SCRIPTS.md` row (L0) | automation-engineer | Medium | sonnet | done |
| 2 | `tests/unit/workflow-lint.test.ts` + 21-fixture set under `tests/fixtures/workflow-lint/` | automation-engineer | Medium | sonnet | done |
| 3 | `audit.ts` shadow arm + version bump; `validate-doc-folder.ts` v1.9.0 allowlist | automation-engineer | Medium | sonnet | done |
| 3a | Reword the three `audit.ts` hint strings (no literal wrapper command); confirm Check X passes | automation-engineer | Medium | sonnet | open |
| 4 | Commit empty `docs/workflow-lint-baseline.json`; confirm 0 live findings once 0c is done | automation-engineer | Medium | sonnet | baseline done; live run after 0c |
| 5 | Verify: audit, verify-scripts, lifecycle-sync-audit (Check X), `bun run test:unit` | pm | Medium | inherit (session) | open |
| 6 | `/sync` PR-1 (mirrors per §D7), then landing verification | automation-engineer, pm | Medium | sonnet / inherit | open |
| 9 | Optional, separate: fix the 11 true shellcheck findings (manual protected-path merges) | automation-engineer | Medium | sonnet | later |

**Execution order**: 3a and 5 before 6. Tasks 0d and 4 (live run) follow the install approval and may land in a
follow-up PR. Task 9 is outside the gate PR.

## Decisions needed from the user

1. **Install approval — pending.** Approve installing actionlint v1.7.12 into the per-user cache via `bun scripts/workflow-lint.ts --install`. The `security-expert` review of D2 comes first. The experiment's darwin_arm64 verification is evidence, not the approval. Without it, PR-1 still ships (empty baseline) and the arm prints `[SKIP]`. The approval also unblocks task 0d.
2. **Warn-to-enforce date — pending.** Set the Stage 3 date, or accept "once the Stage 2 exit criteria hold".
3. **merge-gate scope — pending.** Proposed default: `merge-gate.ts` and `battery.ts` stay unchanged. The lint step becomes mandatory in the manual workflow-PR merge procedure instead (§D4).

## Open questions

1. After billing returns, add a CI job (a protected-path PR) that runs the same wrapper?
2. Mirror scope: resolved by DEC-20261210-01 for `audit.ts`, `validate-doc-folder.ts`, and the `SCRIPTS.md` span. The arm stays inert at L1 only with the reworded hint strings (§D7). Does the PM accept `templates/common/scripts/README.md` (footer date only) under the same ruling, or amend the DEC?
3. Build the tag-shadow pass (§D8) once a newer actionlint dataset covers the v7 majors? Or an input check that reads `action.yml` at the pinned SHA (needs network outside the gate)?

## Revision history

| Date | Change | Why |
|---|---|---|
| 2026-12-10 | First draft | Design Gate input |
| 2026-12-10 | Recorded rulings R1-R3. Added §Evidence (experiment counts recomputed from `raw.json`). D3: fixed `-shellcheck= -pyflakes=`, removed `advisory`, added the invariant guard and reproducible SKIP semantics. D5: off by default, with an upgrade path and optional cleanup. D6: baseline starts empty. D8: experiment proof and an explicit required manual review. Rewrote rejected alternatives, acceptance, test plan (21-fixture set), rollout, tasks, and decisions (3 pending) | User rulings after the 2026-12-10 head-to-head experiment |
| 2026-12-10 | Corrections: 11 (not 12) fleet `ci.yml` files are template copies; the binary is about 6 MB (the first draft gave the 2 MB archive size); recorded the observed darwin-arm64 binary digest; noted the inert `scripts/*.sh` shellcheck arm in `audit.ts`. The template path (`templates/co-abap/.github/workflows/ci.yml`) and the co-design/co-develop divergence were re-verified and were already correct | Fact check against the repo and experiment artifacts |
| 2026-12-10 | Added R4 (wrapper L0-only). **Dropped PR-2** (template delivery): its D7 half, task rows 7-8, the "delivered projects enforce?" question, the PR-1/PR-2 ordering notes, and rollout Stage 2's delivery step. D7 now lists the four mirrored publish paths and records the Check X finding with wiring option A and rejected options (b), (c), (B). Added §Implementation notes (1 of 6 binary digests pinned, test seams, `--json`, baseline shape, unrelated test failure). Updated requirements, D2-D4, acceptance, rollout, tasks, decisions, open questions, platform impact | User ruling after PR-1 implementation: one workspace install lints every checkout; delivered copies add cost without coverage |
