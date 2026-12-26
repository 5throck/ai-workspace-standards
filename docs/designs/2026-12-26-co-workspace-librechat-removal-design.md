# Remove the LibreChat-based co-workspace

- **Status**: implemented in PR #2767. The removal itself is ordered by the owner ([DEC-20261226-07](../decisions/DEC-20261226-07.md)); this document defines its scope.
- **Date**: 2026-12-26
- **Spec id**: `2026-12-26-co-workspace-librechat-removal-design`
- **Withdraws**: [ADR-0118](../adr/0118-co-workspace-librechat-native-agents.md), the [adoption design](2026-12-24-co-workspace-librechat-adoption-design.md) and the [stage 1 plan](2026-12-24-co-workspace-librechat-stage1-plan.md)
- **Executor**: automation-engineer

## Result

The current co-workspace service returns to its state before LibreChat, and keeps the fixes that it can use without
LibreChat. The removed code was never deployed, and the current gateway does not import it.

**Base**: `f92bc8b53`, the last merge on `main` before the first LibreChat change. **Source PRs**: #2731, #2734, #2735,
#2746, #2750, #2754, #2760, #2761, #2763. PRs #2741 to #2745 and #2747 are unrelated; do not touch their changes.

| Class | Files |
|---|---|
| Delete | 70 |
| Restore exactly from the base | 14 |
| Edit by hand | 5 |
| Update versions or regenerate | 7 |
| Keep | see [Keep](#keep) |

## Delete (70)

| Path | Files |
|---|---|
| `services/co-workspace/src/workspace/` (whole folder) | 15 |
| `services/co-workspace/src/converter/` (whole folder) | 7 |
| `services/co-workspace/docker/librechat/` (whole folder, with `.env.sample`) | 6 |
| `services/co-workspace/docker/tools/` (whole folder) | 5 |
| `services/co-workspace/docker/`: `Dockerfile.tools`, `Dockerfile.workspace`, `build-tools-image.sh` | 3 |
| `services/co-workspace/scripts/`: `contract-browser.ts`, `contract-librechat.ts`, `convert-team.ts`, `dev-oidc-issuer.ts`, `external-images.ts`, `librechat-ops.ts`, `measure-tool-start.ts` | 7 |
| `services/co-workspace/external-deps.json` (LibreChat, Valkey and MongoDB only) | 1 |
| `tests/fixtures/librechat/`: `docker-compose.mock.yml`, `mock-plan.ts` | 2 |
| `tests/fixtures/docker-cli/create-request-tool.json` | 1 |
| `tests/unit/co-workspace-ws-*.ts`: `cleanup`, `fake-docker`, `files`, `identity`, `jobs`, `limits`, `links`, `manifest`, `mcp`, `paths`, `quota`, `run`, `script-policy`, `tool-image`, `uploads` | 15 |
| `tests/unit/co-workspace-`: `contract-plan.test.ts`, `converter-fake-librechat.ts`, `converter-sync.test.ts`, `converter-template.test.ts`, `docker-broker-tool-profile.test.ts`, `external-deps.test.ts`, `librechat-stack.test.ts`, `measure-tool-start.test.ts` | 8 |

Remove the tracked files with `git rm`. A local `docker/librechat/.env` is untracked: do not read it, and leave it to the
owner's test server cleanup.

## Restore exactly from the base (14)

Every commit on these files since the base is LibreChat work, so `git checkout f92bc8b53 -- <path>` loses nothing else.
Check that again with `git log f92bc8b53..HEAD -- <path>` before running it.

- `.gitattributes`
- `docs/constitution/07-new-project.md`
- `services/co-workspace/AGENTS.md`, `services/co-workspace/README.md`
- `services/co-workspace/docker/.env.sample`
- `services/co-workspace/docs/`: `backup-restore.md`, `operator-runbook.md`, `user-guide.md`, `user-guide_ko.md`
- `services/co-workspace/src/`: `docker-broker-policy.ts`, `docker-broker.ts`, `reaper.ts`
- `tests/unit/co-workspace-broker-limits.test.ts`, `tests/unit/co-workspace-env-parity.test.ts`

The broker loses the tool container profile, so it accepts turn containers only. `BROKER_POLICY_VERSION` goes from 4
back to 3, because the policy is again exactly version 3. The gateway refuses a broker of another version, so rebuild
both together.

## Edit by hand (5)

| File | Change |
|---|---|
| `scripts/lib/external-deps.ts` | Remove `sspl-1.0` and its comment from `IMAGE_REVIEW_STANDALONE`. Put the three messages back: `AGPL/GPL/SSPL` to `AGPL/GPL` (two), `SSPL source` to `SSPL` (one). Bump to 1.12.2 with a changelog line. Keep everything else, including the 2026-12-26 changes |
| `templates/common/scripts/lib/external-deps.ts` | Byte-identical copy, updated by the publish step of `/sync`, not by hand |
| `tests/unit/external-deps-image.test.ts` | Replace the SSPL block with one test: an `SSPL-1.0` image fails even with a `license_decision`. Keep the BUSL test. Correct the header comment |
| `docs/designs/2026-11-07-external-deps-standard-design.md` | At the three SSPL passages, state that the amendment of 2026-12-24 was withdrawn on 2026-12-26 (DEC-20261226-07) and that `SSPL-1.0` images are denied. Keep the text on digests, V12, V13 and tag lists |
| `CHANGELOG.md` | Add a removal entry under `[Unreleased]`. Keep the earlier entries |

## Update versions or regenerate (7)

`scripts/SCRIPTS.md`, `templates/common/scripts/SCRIPTS.md` and `docs/VERSION_MANIFEST.md` get the new
`lib/external-deps.ts` version. `docs/skill-graph.json`, `docs/skill-graph.md` and `docs/skill-graph-structure.html` are
regenerated. `docs/specs/registry.json` is regenerated from the entry files.

## Keep

| Item | Reason |
|---|---|
| `web/app-helpers.js`, `web/index.html`, `web/ws/chat.js`, `tests/unit/co-workspace-replay-order.test.ts` | Fix of the current web UI: the chat shows the newest turns, not the oldest |
| `tests/unit/co-workspace-run-cancel.test.ts` | Removes a timing failure in a test of the current service |
| `scripts/external-deps.ts` and the rest of `scripts/lib/external-deps.ts`, with `external-deps-image-digest`, `external-deps-image-updates` and `external-deps-service-coverage` tests | Generic. The co-security template pins an image and uses the digest and update checks |
| `.github/workflows/external-deps-drift.yml` | Generic. It skips `services/*` when no service has a manifest |
| `scripts/toolchain-check.ts`, its template copy and `tests/unit/toolchain-check-surfaces.test.ts` | Generic fix: a digest after an image tag no longer hides the tag |
| `scripts/README.md`, `templates/common/scripts/README.md` | Only the date line changed, and later work changed it again |
| `.gitleaks.toml`, `.github/gitleaks-full.toml` entries for `co-workspace-docker-broker-tool-profile.test.ts` | The weekly scan reads the git history, where the deleted test stays |
| Decision records, ADR-0118, both designs and their spec entries | Records are withdrawn or superseded, never deleted |
| `docs/reports/2026-12-co-workspace-librechat-stage1-*.md` and the 12 screenshots under `services/co-workspace/docs/reports/2026-12-25-*` | Reports and their evidence |
| `memory/` | Session history |

References to ADR-0118 under `templates/co-newbiz/`, in ADR-0091 and in the 2026-09-26 design mean another
project's ADR with the same number. Do not change them.

## Trade-offs

| Option | For | Against | Decision |
|---|---|---|---|
| Delete and restore by path | Small, checkable, keeps later work | Needs the list above | Chosen |
| `git revert` of the nine merges | Mechanical | Conflicts in shared files, and removes the kept fixes and the records | Rejected |
| Keep the SSPL rule as unused | No template change | A policy exception without a user, delivered to every project | Rejected |

Projects that already received `lib/external-deps.ts` 1.12.0 get the stricter rule with their next normal upgrade. No
manifest in the templates or in the local projects declares an SSPL image. Merge this before the next template
release, so that no release carries the exception.

## Verification

A trial run in a throwaway clone (70 deletions, 14 restores, the license edit) gave: service type check without
errors; co-workspace unit tests 1349 passed, 8 skipped, 0 failed; external-deps unit tests 255 passed and 3 failed,
which are the three SSPL tests that this design replaces. Audits, image builds and compose checks were not run there.

Run on the branch:

1. `git diff --stat f92bc8b53 -- services/co-workspace` shows only the three `web/` files and the 12 screenshots.
2. `git grep -niE "librechat|cow-tool|cow-fs|TOOL_IMAGE|external-images|co-workspace-tool" -- ':!memory' ':!docs' ':!CHANGELOG.md'` finds nothing. The same search in `docs/` finds only records, reports, the regenerated graph and the spec registry.
3. In `services/co-workspace`: `bun install --frozen-lockfile` and `bun run typecheck`.
4. `bun test tests/unit/co-workspace-` and `bun test tests/unit/external-deps`, then `bun run test:unit`.
5. `bun scripts/typecheck.ts`, `bun scripts/toolchain-check.ts`, `bun scripts/validate-decisions.ts`, `bun scripts/audit.ts`.
6. The current service image builds, and each compose layering passes `docker compose config -q`, as in the co-workspace step of `.github/workflows/test.yml`.
7. `cmp scripts/lib/external-deps.ts templates/common/scripts/lib/external-deps.ts` after the publish step.
8. Set this spec to `implemented` with the PR number as evidence.

## Platform Impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | None. No agent, skill, hook or command changes | N/A |
| Antigravity (GEMINI.md) | None, for the same reason | N/A |
| templates/common | The license rule and its version rows, through the publish step | `scripts/lib/external-deps.ts`, `scripts/SCRIPTS.md` |

## Out of scope

The local test server with its data and images, the local LibreChat branches and worktree, and the next step for the
current service.
