# co-workspace LibreChat Stage 1 (Secure Base): Stage Report

**Date:** 2026-12-25
**Plan:** `docs/designs/2026-12-24-co-workspace-librechat-stage1-plan.md`, Task 15
**Spikes:** [2026-12-co-workspace-librechat-stage1-spikes.md](2026-12-co-workspace-librechat-stage1-spikes.md)
**Status:** built, not deployed. Stage 1 is complete in these terms: the ten exit criteria are met on an isolated test stack with a mock model and fictional data, with the limits named in the table (a logo, named in the check of criterion 1, is not configurable in the pinned release). The owner confirmed the design section 12 gates on 2026-12-25 ([DEC-20261225-02](../decisions/DEC-20261225-02.md)). One condition of the architect's spike ruling (S3, start cost through the broker) is not met; the architect accepted it for stage 1 and moved it to the stage 2 exit. Stage 2 has not started. Updated 2026-12-25.

## Exit criteria

| # | Criterion (from the plan) | Result | Evidence or gap |
|---|---|---|---|
| 1 | All contract checks pass at the pinned digest, at least one for each touch point in use | Pass, with limits | Full run on data created by v0.8.8, repeated on 2026-12-25 with the file transfer limit in place (the change on top of `75f4e95ec`): 18 checks, none failed, none skipped. Repeated on 2026-12-25 after plan Task 16, again with the upgrade from v0.8.8: 18 checks, none failed, none skipped. Two LibreChat defects are handled in the runner (below). The plan's configuration check also names theme and logo: the title and the theme are configured and checked (plan Task 16); a logo is **not configurable** in v0.8.9 |
| 2 | `check-updates` on a manifest pinned one version back reports the newer version; the weekly job covers the service | Pass | Checked on a copy pinned to v0.8.8. The changed workflow was reviewed; its scheduled run has not happened yet |
| 3 | The runbook has the upgrade procedure and the recorded rollback result | Pass | Runbook section 11 (design section 10 steps); results under "Upgrade, rollback and restore". The restore-copy step is by hand: the contract run cannot start from a restored copy |
| 4 | No open critical or high security finding | Pass | None found; see below. A review of the pull request after the security review raised points that are fixed |
| 5 | Stop behaves as ruled, and the user guide describes it | Pass | `stop` and `stop-subagent` checks; user guide section 10 (English and Korean) |
| 6 | Uploads work with the user's authority only | Pass, with limits | "Authority" here means a signed upload link that is valid for 10 minutes for one workspace and conversation: whoever holds it in that time can upload. `files` check and unit tests |
| 7 | A restore from backup works | Pass | A backup restored into a second project kept accounts, agents, skills, conversations and workspace files; the converter reported no change and a new chat answered |
| 8 | co-consult, co-work and co-design convert without an error; no agent has an empty body | Pass | All three read without error (12, 9 and 9 agents). The contract run applies a small co-consult fixture and the real co-work to a running LibreChat; the real co-consult was applied only for the manual DOCX check below; co-design was not applied. Description length warnings: 25, 14 and 10 |
| 9 | The current service still passes its tests and still serves users | Pass | See the repository checks. The running service was not redeployed or changed. Read-only check on 2026-12-25: `GET http://localhost:9030/login` returned 200 |
| 10 | The owner has the report and the section 12 gates to confirm before stage 2 | Pass | The owner confirmed the gates unchanged on 2026-12-25 ([DEC-20261225-02](../decisions/DEC-20261225-02.md)). No gate is shown to pass by this |

## LibreChat v0.8.9 defects found

Neither can be fixed here: the design allows no change to LibreChat. The contract runner handles each
only when its exact signature is present, and counts it in the check line.

| Defect | Cause, from the v0.8.9 source and traces | What the runner does |
|---|---|---|
| The confirm button of an approval question does nothing | The click reaches the button, but no request leaves the page. The submit (`useResumeSubmit` in `packages/chat`) returns silently without a saved conversation id, and the chat state read `"new"` although the address already showed the id. Seen on the first turn of new chats | Reloads the page, only when no request was sent |
| The share dialog shows "No results found" without searching | `SearchPicker` memoizes its 500 ms debounce on a callback that `UnifiedPeopleSearch` creates anew on each render, and cancels the pending one | Types the last character again, only when no search request was sent |

Users can meet both. The user guide describes the first; the runbook describes both. Reporting them to
the LibreChat project is the owner's decision.

## Upgrade, rollback and restore

Run with the blocks of `backup-restore.md` section 8, taken from the document. The old release was
selected with the image variable, not by editing `external-deps.json`.

| Step | Result |
|---|---|
| v0.8.8 with our configuration | Starts; accounts and chats without a team work. The converter cannot publish teams (the skill API answers 404) |
| Upgrade to v0.8.9 on that data | Accounts and conversations kept. The server suggests `npm run migrate:search-tokens`; people search works without it |
| v0.8.8 on upgraded data, no restore | Starts and shows old conversations and files. A new team chat got no answer; a chat without a team did |
| Rollback: remove the volumes, restore the v0.8.8 backup | The state of the backup, exactly: the later conversation is gone, the earlier one opens |
| Restore the v0.8.9 backup into a second project | Everything present; converter reports no change; a new chat answers |

v0.8.8 sometimes stored an answer and did not show it until a reload. It happened before and after a
restore; a later comparison of six chats before and six after a restore all answered.

## Other checks of this round

| What | Result |
|---|---|
| DOCX report through the workspace server | The real co-consult template was converted, `md-to-report.ts` ran through `run_script`, and the 12 KB document downloaded through a signed link with its Korean title, table and list. The tool image has no LibreOffice, so no PDF is made. The script leaves the first `#` heading out of the body |
| Upload page | Keyboard only, at 375 px and 1280 px: focus visible, file chooser opens, upload succeeds. One defect fixed: a long file name without spaces made the error page scroll sideways. Screenshots: [`2026-12-25-upload-page-verification`](../../services/co-workspace/docs/reports/2026-12-25-upload-page-verification/) |
| Workspace quota | Covers scripts, code and jobs, and the number of files as well as their size; unit tests with a fake Docker, also run on Linux. It is a soft limit; enforce the hard limit at the filesystem |
| Files in transit held in memory | One transfer at a time, upload or download; a second one gets 503. A probe container with the 256 MiB limit and the server's link handler, file backend and tool runner (Docker CLI stood in by a shell script) peaked at 168 MiB with 50 MiB downloads and uploads, alone and from 8 clients at once |
| Theme | The configured colors arrive in light and dark mode on the sign-in and chat pages. The sign-in button takes the accent color; the send button of the chat stays neutral. Screenshots: [`2026-12-25-theme-verification`](../../services/co-workspace/docs/reports/2026-12-25-theme-verification/) |
| Reviewed team scripts | A unit test pins the sha256 of every allow-listed script and of what it imports or starts |
| Converter | It changes a LibreChat object by recorded id only; an object with the same name needs `--adopt` |
| Approval configuration | With `run_code` moved to `allow` on purpose, the `approval` check fails (plan Task 14 step 4). The file was restored |
| Intermittent cancel test on macOS CI (commit `624b5da0a`) | The test stopped a run before its process had printed, so no turn row existed. Reproduced with a delayed fake runtime; the current test, which waits for the first output, passes with the same delay |

## Rulings

The architect (agent role) ruled on 2026-12-25; the full text is at the end of the spike report. It
covers the spikes only and does not confirm the stage 1 exit criteria.

| Spike | Ruling | Condition |
|---|---|---|
| S1 Stop | Kill the tool container on the cancel signal | None. Also checked inside a subagent |
| S2 Uploads | LibreChat files are not used; `import_upload` returns a signed upload page | None |
| S3 Start cost | One container for each call, accepted for stage 1 | Repeat the measurement through the broker; above 1 s at p95 it returns to the architect. **Not met**; accepted for stage 1 as built and moved to the stage 2 exit (second ruling, at the end of the spike report) |
| S4 Fork | A fork or duplicate starts with an empty folder; branches share one | A fork check in the contract run: done, it passes |

Valkey in place of Redis is recorded in [DEC-20261225-01](../decisions/DEC-20261225-01.md): chosen by
the PM, and the owner may reverse it.

## Measurements

| What | Value |
|---|---|
| Full contract run with the upgrade from v0.8.8 | 404 s |
| Memory, one sample during an earlier run (MiB) | LibreChat 573, MongoDB 213, workspace server 42, Valkey 21, broker 11, local issuer 4 |
| Start of a no-op tool call through the broker, p95, 1 at once | 258 to 473 ms over two undisturbed runs |
| The same, 4 at once | 550 to 1178 ms; only Python went above 1 s, in one of the two runs |

A smoke run of `measure-tool-start.ts` on 2026-12-25 (one run of 20 calls per row, on the isolated
contract stack, **not the serving host**; 4 CPUs, Docker 29.10.2) had p95 values of 393 to 471 ms at
1 at once and 740 to 875 ms at 4, with no failed call. It is not a ruling measurement; term 2 of the
ruling stays open.

A third run, taken while other work loaded the host, had p95 values up to 3.1 s. The table of all runs
is in the spike report.

The architect ruled on this result on 2026-12-25: S3 is accepted for stage 1 as built and every tool keeps
using a container. The condition was not met. It stays open and moves to the stage 2 exit, with the
same target of 1 second at p95 for each row, measured on the host that will serve users.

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
| The stack has no admin panel | Local groups are made through the server's administrator routes; sharing with such a group is checked |
| No `User-Agent` is set for the model provider | v0.8.9 replaces a configured one |
| The contract runner has no `--data <backup>` option (plan Task 14) | A start from a restored copy is not automated. The restore-copy test of design section 10 step 4 is done by hand (runbook section 11) |
| The contract runner reads LibreChat's MongoDB, which design section 4 forbids | It checks role and account state on its own throwaway stack, and writes nothing. Recorded in ADR-0118 addendum 1 |
| Valkey instead of Redis | Both passed the restart spike; Valkey has a BSD license |

## Repository checks

| Check | Result |
|---|---|
| `bun run test:unit` | 573 files, 8348 tests, none failed (macOS, the plan Task 16 change on top of `52abd561f`) |
| Service type check (`tsc --noEmit`) | Pass |
| Windows | The workspace server tests are skipped there: they use a POSIX shell shim for Docker, and the server refuses data paths with `:`, which every Windows path has. Lifting it would mean changing the mount validation, so it was left. The server itself runs in a Linux container |

The pull request checks are the current result for the whole repository.

## Remaining work

1. Before stage 2 closes, measure the tool start time through the broker on the serving host, under the
   terms of the S3 ruling, with `services/co-workspace/scripts/measure-tool-start.ts` (runbook section
   11). The owner may reverse the Valkey decision.
2. Nothing is deployed. Stage 2 needs the real model, an identity provider or the tenant decision,
   and a deployment decision.
3. The open lower-severity security items, before any real data. The code part of the follow-up work
   (plan Task 16) is done; the rest is with the operator or a later stage. The owner has the details.
4. A logo: it waits for a LibreChat release with a logo setting, and for images that the owner
   supplies.
5. Newer major versions exist for Valkey (9.2.2) and MongoDB (9.0.9). The pins were not moved.
