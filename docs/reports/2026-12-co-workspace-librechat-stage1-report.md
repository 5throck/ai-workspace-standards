# co-workspace LibreChat Stage 1 (Secure Base): Stage Report

**Date:** 2026-12-25
**Plan:** `docs/designs/2026-12-24-co-workspace-librechat-stage1-plan.md`, Task 15
**Spikes:** [2026-12-co-workspace-librechat-stage1-spikes.md](2026-12-co-workspace-librechat-stage1-spikes.md)
**Status:** built, reviewed and submitted as one pull request, not deployed. Stage 1 is **not complete**: see the exit criteria.

## Exit criteria

| # | Criterion (from the plan) | Result | Evidence or gap |
|---|---|---|---|
| 1 | All contract checks pass at the pinned digest, at least one for each touch point in use | **Fail** | Full run: 13 pass, 1 fail, 2 not run. `approval` failed once (no card within 60 s for a call inside a subagent) and passed when run alone. `share-group` and `upgrade` were not run |
| 2 | `check-updates` on a manifest pinned one version back reports the newer version; the weekly job covers the service | Pass | Checked on a copy pinned to v0.8.8. The changed workflow was reviewed; its scheduled run has not happened yet |
| 3 | The runbook has the upgrade procedure and the recorded rollback result | **Fail** | A short upgrade step exists. Rollback was not tested |
| 4 | No open critical or high security finding | Pass | None found; see below |
| 5 | Stop behaves as ruled, and the user guide describes it | Partly | The `stop` check passed (container ended within 551 ms). No user guide text yet |
| 6 | Uploads work with the user's authority only | Pass | `files` check and unit tests; the upload page is reached only by a signed link |
| 7 | A restore from backup works | Not run | Recorded in `services/co-workspace/docs/backup-restore.md` section 8 |
| 8 | co-consult, co-work and co-design convert without an error; no agent has an empty body | Pass | All three read without error (12, 9 and 9 agents). co-work was also applied to the running LibreChat; co-consult and co-design were not. Description length warnings: 25, 14 and 10 |
| 9 | The current service still passes its tests and still serves users | Pass | See the repository checks for the unit suite. The running service was not redeployed or touched |
| 10 | The owner has the report and the section 12 gates to confirm before stage 2 | Open | Waiting for the owner |

## Rulings

| Spike | Ruling |
|---|---|
| S1 Stop | Kill the tool container on the cancel signal |
| S2 Uploads | LibreChat files are not used; `import_upload` returns a signed upload page |
| S3 Start cost | One container for each call (p95 172 to 529 ms for no-ops) |
| S4 Fork | A fork or duplicate starts with an empty folder; branches share one |

The spike report records these as waiting for the architect's signature.

## Measurements

| What | Value |
|---|---|
| Full contract run | 331 s |
| `approval` check alone | 121 s |
| Memory, one sample during the run (MiB) | LibreChat 573, MongoDB 213, workspace server 42, Valkey 21, broker 11, local issuer 4 |
| Container start through the broker (Task 4, step 5) | Not measured |

## Security review

Scope: identity and token checks, signed links and upload page, path and symlink confinement, broker
tool profile, `run_script` and `run_code` separation and the hash manifest, files planted by an
earlier call, converter and local token issuer, compose secrets and exposure, the external
dependency tool, the drift workflow, and a secret scan of the changed files (`gitleaks`: no leaks).

No critical or high finding.

### Fixed, each with a test that failed first

| Severity | Finding | Fix |
|---|---|---|
| Medium | A Python program started by a team script could import a module that an earlier call had written to the working directory | `PYTHONSAFEPATH` in `cow-tool`, plus `sitecustomize.py` in the tool image, which keeps a script's own folder importable |
| Medium | The database bootstrap signed in as the database administrator, rewrote the service account at each start, and could change any account with a matching email | Application user, create once, and only a local account without a tenant |
| Low | A variable of the operator's shell could replace a generated secret of the stack and pass the checks of `up.sh` | `up.sh` drops those variables before it starts compose |
| Medium | `run_script` could reach more than a team's reviewed scripts were meant to do | The server runs a closed list of reviewed scripts and arguments, for the stage 1 teams only; everything else is refused and goes to `run_code`, which asks |
| Low | By the vendor defaults, every user could create MCP servers and publish public shared links | Both switched off in `librechat.yaml`; the contract run checks the first |

### Reviewed and kept

- The broker runs as root with `DAC_READ_SEARCH` only, to check bind sources below folders that only
  the tool user can read. The capability adds nothing to what the Docker socket already gives that
  process.
- No script or client sends a browser's User-Agent. The browser-driven checks use an installed
  Chrome with its own.

### Open (none blocks stage 1 with fictional data; decide before real data)

Six lower-severity items remain open: two medium and four low. Their details are not published in
this public repository; the owner has them. Review them before any real data is used.

## Deviations from the design and the plan

| Deviation | Reason |
|---|---|
| `scripts/librechat-ops.ts` writes to MongoDB, which the integration boundary forbids | The management API binds a client to a user id and a tenant id. No vendor script or admin route of v0.8.9 that was inspected sets a tenant for a local account. The writes are confined to the two cases above and documented in the runbook. Registration with a tenant header behind a trusted proxy was not tried; re-examine it, or an identity provider, in stage 2 |
| Teams are shared by hand | No machine route for permissions; the converter prints the steps |
| The stack has no admin panel, so there are no local groups | `share-group` cannot be checked |
| No `User-Agent` is set for the model provider | v0.8.9 replaces a configured one |
| Valkey instead of Redis | Both passed the restart spike; Valkey has a BSD license |

## Repository checks

The table records the checks at review time, before the publish step of `/sync`. The mirror, audit and
validation failures listed here come from files that step generates; the pull request checks are the
current result.

| Check | Result |
|---|---|
| `bun run test:unit` | 8217 tests, 3 failed. Two are the template mirror check (expected before `/sync`). One, a run-cancel test of the current gateway, passed 3 of 3 runs alone (intermittent). All `co-workspace-` tests run by name, after the script list was added: 1541 pass, 8 skip, 0 fail. The full unit run and the contract run were not repeated after it |
| Service type check (`tsc --noEmit`) | Pass |
| `bun scripts/audit.ts` | Fails, as expected before `/sync`: template mirrors of the external dependency tool and of `SCRIPTS.md`, `docs/VERSION_MANIFEST.md`, and one link to `DEC-20261224-03`, which arrives with the design pull request |
| `bun scripts/validate-templates.ts` | 4 errors, all from the same template mirrors |
| Biome on `scripts/` | Pass (local 2.6.11; the repository pins 2.6.12) |
| `trail check` | Exit 1: 7 text matches against team notes, none a code defect on reading |

## Remaining work

1. Find the cause of the intermittent approval card (also seen as confirm buttons that need a page
   reload) and get one clean full contract run.
2. Run the upgrade and rollback check with a v0.8.8 image, and a backup and restore.
3. Write the user guide text for Stop, uploads and forks.
4. Task 1 (the replay fix in the current UI) is in the same pull request. The pull request also holds
   all other stage 1 tasks: the plan's split into small pull requests was waived.
5. Not verified in this review: the upload page by keyboard and at 375 px and 1280 px (Task 10), and
   a real `md-to-report.ts` run that produces a DOCX (Task 8).
6. Newer major versions exist for Valkey (9.2.2) and MongoDB (9.0.9). The pins were not moved.
