# co-workspace LibreChat Stage 1: Spike Report (Task 2)

**Date:** 2026-12-24
**Plan:** `docs/designs/2026-12-24-co-workspace-librechat-stage1-plan.md`, Task 2
**Status:** measured; the architect ruled on 2026-12-25 (see "Architect ruling"). The design edits that follow from the rulings were made the same day.

"Verified" means observed in this run. "Not verified" means assumed, read in documentation only, or not exercised.

## Rulings at a glance

| Spike | Question | Outcome | Ruling |
|---|---|---|---|
| S1 | Does Stop cancel a tool container? | Signal in 19 to 34 ms, direct and in a subagent | Kill the container on the signal |
| S2 | Can a tool read a chat upload with the user's authority? | No. It gets no file reference and no credential | `import_upload` returns a signed upload page |
| S3 | What does one container per call cost? | Direct Docker: p95 172 to 529 ms for no-ops; through the broker 258 to 1178 ms in undisturbed runs; see the last section | Every tool uses a container |
| S4 | Does a fork get a new conversation id? | Yes. A branch keeps the id | A fork starts with an empty folder |
| Extra | Can Valkey replace Redis for restart-resume? | Yes, 4 of 4 runs | The PM chose Valkey; the owner may reverse it ([DEC-20261225-01](../decisions/DEC-20261225-01.md)) |

## Setup

| Part | Value |
|---|---|
| LibreChat | `registry.librechat.ai/librechat-ai/librechat:v0.8.9`, digest `sha256:4a3967a47031c1fdba8302a6a341be7671101e40b617f7934ba25aac69fcea2b` |
| MongoDB | `mongo:8.0.20` |
| Redis | `redis:8-alpine` (8.12.2), digest `sha256:7c001f908c1ff6b7cb87fabf75dce17abea4de0f4a4a1e26d94a43a7c2a4ddb2` |
| Valkey | `valkey/valkey:8-alpine` (8.1.13), digest `sha256:082126f460d612af52b7266ca1b20e870a2f03487c680fabd1d6c053f6d2d6b1` |
| Host | macOS arm64, Docker Desktop 4.103.0, engine 29.10.2, 4 CPUs, 8 GB, shared with running production containers |
| Bun (mock, probe, drivers) | 1.5.0 |
| Model | Scripted mock on loopback. No provider call was made |
| Tool server | Throwaway probe MCP server, JSON responses, logging each request, header and socket abort |

The spike tested the `-alpine` Valkey image. `external-deps.json` pins the non-alpine `8.1.13` image;
the restart check of the contract run passed on that one.

The stack ran as its own compose project on loopback, with `USE_REDIS=true` and `USE_REDIS_STREAMS=true`. Spike code stayed in the session scratch folder. The LibreChat source clone used for reading is at `main`, not at v0.8.9, so every finding below rests on the behavior of the pinned image.

## S1: Stop and tool containers

The probe tool started a container running `sleep 120`. Stop (`POST /api/agents/chat/abort`) was sent 5 seconds after the container started.

| Run | Path | `notifications/cancelled` after Stop | Socket abort | Container after kill |
|---|---|---|---|---|
| 1 | Direct | 28 ms | yes | exit 137 |
| 2 | Subagent | 34 ms | yes | exit 137 |
| 3 | Direct | 19 ms | yes | exit 137 |
| 4 | Subagent | 33 ms | yes | exit 137 |

**Verified**

- A signal arrives within 5 seconds in both cases. LibreChat sends `notifications/cancelled` (reason `AbortError`) and closes the pending request. The order of the two was not isolated, because the probe's kill call blocks its event loop.
- The notification carries the user, conversation and message headers of the cancelled request.
- **JSON-RPC request ids collide.** Two concurrent conversations of one user opened two MCP connections, and both sent `tools/call` with id `3`. A server that matches on user and request id overwrites one entry with the other.
- When the server issues `Mcp-Session-Id` on `initialize`, LibreChat echoes it on the call and on the cancel. Matching on user, session and request id then stopped only the intended container, and the other one kept running.

**Ruling:** kill the container on the signal.

**Not verified:** no signal can be expected if LibreChat crashes or is restarted during a call; behavior on MCP timeout expiry; an SSE response mode. A time limit and the reaper stay necessary.

## S2: uploads

Files were attached to a chat message, then a tool was called.

| Upload | Upload result | Model receives | Tool call carries |
|---|---|---|---|
| CSV (Korean name, spaces, quotes), attach | 200 | Extracted text, no file id | Nothing about the file |
| Text, "upload as text" | 200 | Extracted text and name | Nothing about the file |
| DOCX | 200 | Extracted text and name | Nothing about the file |
| ZIP | 200 | Nothing at all | Nothing about the file |
| PNG | 200 | Image content | Nothing about the file |

The tool call carried only the configured identity headers. Mentions of a file name in tool arguments came from the mock model copying its prompt.

| Reader | `GET /api/files/download/:userId/:file_id` |
|---|---|
| Owner, own token | 200; same bytes for CSV, text, DOCX and ZIP. The PNG is re-encoded, so bytes differ |
| Second user | 403 |
| Anonymous | 401 |
| Identity headers without a token | 401 |

**Verified**

- Reading an upload needs the owner's own token or cookie. The image path gave 200 with the owner's cookie, 403 with the second user's cookie, and 401 anonymously. The document storage path is not served; it returns the web page.
- The second user's file list does not contain the files.
- The header placeholders of v0.8.9 offer no file reference. The only token placeholders are the OpenID and Graph ones.
- A fake XLSX and a fake PNG were rejected with 500. Real files of the other types were accepted. A real XLSX was not tried.

**Ruling:** do not use LibreChat's files. `import_upload` returns a signed upload page on the workspace server (Task 10).

**Not verified:** whether an OpenID login with token reuse could forward a usable user token. Stage 1 uses local accounts.

## S3: one container per call

`docker run --rm -i` with the Task 4 settings: no network, read-only root, user `10000:10000`, all capabilities dropped, `no-new-privileges`, 512 MB, 1 CPU, 256 processes, 64 MB `/tmp`, three bind mounts. The image was a draft of Task 3 (Bun 1.3 base with the libraries of the earlier trial). The spike stack was stopped during the run. Load average rose from 1.7 to 4.3, mostly from the benchmark itself.

| No-op (n=100 each) | At once | Median ms | p95 ms | Max ms |
|---|---|---|---|---|
| `fs list` | 1 | 140 | 172 | 184 |
| `fs list` | 4 | 327 | 379 | 435 |
| `code bun` | 1 | 158 | 195 | 235 |
| `code bun` | 4 | 337 | 372 | 387 |
| `code python` | 1 | 152 | 200 | 467 |
| `code python` | 4 | 476 | 529 | 538 |

For reference (n=20 each): importing pandas took p95 448 ms alone and 691 ms at 4; importing `docx` and `yaml` in Bun took 232 ms and 395 ms.

**Verified:** p95 is at or below 1 second in both runs, for all three no-ops.

**Ruling:** every tool uses a container. Task 7 implements `ContainerFileBackend`.

**Not verified:** the cost through the broker (Task 4 step 5 repeats it); a Linux target host; a loaded host; Docker Desktop bind mounts differ from Linux ones.

## S4: fork and branch ids

| Action | `X-Conversation-ID` on the next tool call |
|---|---|
| First and second turn | Same id, a real UUID from the first turn |
| Edited message (new branch) | Same id |
| Regenerate | Same id |
| Fork `directPath`, `includeBranches`, `targetLevel` | New id each |
| Duplicate conversation | New id |
| Original conversation after the forks | Unchanged |

**Verified:** all rows.

**Ruling:** a fork starts with an empty folder. Branches share a folder, and the tool description says so. The same applies to a duplicate.

**Not verified:** continuing a shared link, importing a conversation, temporary chats.

## Extra: Valkey in place of Redis

Each run paused a `run_script` call for approval, restarted the cache and LibreChat together, approved, and waited for the answer.

| Cache | Runs that completed | Note |
|---|---|---|
| Redis 8.12.2 | 3 of 3 | A fourth, first run got 503 on resume and did not retry |
| Valkey 8.1.13 | 4 of 4 | The first run resumed at once |

**Verified**

- The pending approval survived each restart with the same action id, and the tool ran after the restart with the correct conversation id.
- With both caches, a resume sent right after `/health` turned OK sometimes returned `503 SERVER_NOT_READY`. A retry 2 seconds later succeeded. The body of the unretried first Redis failure was not captured, so its cause is inferred.
- LibreChat used its stream keys in Valkey. Valkey reports `redis_version:7.2.4`.

**Licenses**

- Valkey server: BSD-3-Clause (`COPYING` on the `8.1` branch).
- Redis 8: a choice of RSALv2, SSPLv1 or AGPLv3 (`LICENSE.txt` on the `8.0` branch).
- The `valkey:8-alpine` image is Alpine 3.25.1 and also holds other licenses, such as busybox (GPL-2.0-only), OpenSSL (Apache-2.0) and musl (MIT). This is not a full image license audit.

**Not verified:** password or ACL authentication, TLS, cluster mode, memory pressure under `noeviction`, moving existing Redis data to Valkey, a full day of use, whether LibreChat states support for Valkey.

## What changes in later tasks

| Task | Change |
|---|---|
| 3 | `cow-tool fs` is the only file path, so it needs listing, line ranges, temporary file plus rename, and the symlink and size rules |
| 4 | The broker must allow kill by tool name on cancel. Repeat the S3 measurement through it |
| 5 | Issue `Mcp-Session-Id` on `initialize`. Match cancel on user, session and request id. Add the test "same user, two connections, same request id". Decide what an unknown session id does after a server restart (not tested) |
| 7 | Build `ContainerFileBackend` only. `ServerFileBackend` is not needed |
| 8 | Keep the 150 second limit. Kill on cancel as well as on timeout |
| 9 | No change from these spikes |
| 10 | `import_upload` returns a signed upload page. It copies nothing from LibreChat |
| 11, 12 | Agent instructions must say that a chat attachment does not reach the workspace, and how to upload |
| 13 | A healthy `/health` does not mean resume is ready. If the owner picks Valkey, change the cache image, server command and `redis-cli` checks |
| 14 | The Stop check expects a kill. The restart check retries on 503. The upload check uses the signed page |
| E4 | If the owner picks Valkey, declare it in place of Redis |

Design edits that follow (made in design sections 6 and 8 on 2026-12-25):

- Section 6, tool table: `import_upload` no longer copies a chat attachment.
- Section 6, long jobs or isolation: state the session-based cancel matching.
- Section 6, folders: a fork and a duplicate start empty; replace the **[A]** note with the measured result.
- Section 8: chat attachments stay in LibreChat and never reach the workspace.

## Script imports that neither the bundle nor the tool image holds (Task 3, step 5)

A static scan of the import statements under `scripts/` of each variant template, compared with
`docker/tools/package.json`. No script was run for this list.

| Variant | Packages missing from the image | Relative imports that the bundle cannot resolve |
|---|---|---|
| co-consult, co-work, co-design | none | none |
| co-deck | `pdf-lib`, `@pdf-lib/fontkit`, `@resvg/resvg-js`, `pdf-to-png-converter`, `playwright`, `puppeteer-core` | none |
| co-safety | `js-yaml` | `../../retry-handler` |
| co-abap | none | `../dispatch*.ts`, `../retry-handler.ts` |
| Every other variant | none found | none found |

None of this blocks stage 1, which runs co-consult, co-work and co-design. Each entry has to be
resolved before its variant is offered.

## Open decisions

1. **Cache:** Redis 8 or Valkey. Both passed the restart check.
2. **Attachment button:** it stays useful for reading text and images in chat, but users may expect the file to reach the scripts, and a ZIP reaches nothing without any message. Decide between an explanation in the agent's replies and restricting uploads in `librechat.yaml`. The restriction was not tested.

## Cleanup

The spike containers, volumes, network and draft image were removed, and `docker ps -a --filter label=co-workspace.spike=1` prints no rows. The production containers were not touched. The `valkey/valkey:8-alpine` image remains in the local cache. Containers and volumes of an earlier trial (names starting `lcspike-` and `lcspike_`) were not removed.

## Architect ruling
Date: 2026-12-25. Signed: architect (agent role), on the evidence in this report and the stage 1 code. The spikes were not repeated.
S1 Accepted: kill the tool container on the cancel signal; match user, team, session and request id; keep the time limit and the reaper.
S2 Accepted: do not use LibreChat files; import_upload returns a signed, short-lived upload page for one workspace and conversation.
S3 Accepted with condition: every tool uses a container; provisional until the measurement is repeated through the broker; if p95 is above 1 s it returns to the architect.
S4 Accepted with condition: a fork or duplicate starts with an empty conversation folder, shared/ stays available, branches share one folder; a fork check joins the contract run before the next LibreChat version change.
Cache: Valkey is technically acceptable; the choice needs a decision record.
This ruling covers the spikes only. It does not confirm the stage 1 exit criteria.

## Conditions of the ruling, checked on 2026-12-25

### S3 through the broker

The server's own `runTool` ran inside the workspace container of an isolated stack, so each call went
through the Docker CLI and the broker. No-op calls, 100 per row, empty workspace, the tool image of
the stack. Same host as above (4 CPUs, 8 GB for Docker), shared with running production containers.

| No-op | At once | Run 1 median / p95 ms | Run 2 median / p95 ms (disturbed) | Run 3 median / p95 ms |
|---|---|---|---|---|
| `fs list` | 1 | 217 / 258 | 457 / 2184 | 206 / 277 |
| `fs list` | 4 | 479 / 551 | 848 / 3128 | 481 / 550 |
| `code bun` | 1 | 224 / 273 | 404 / 765 | 209 / 314 |
| `code bun` | 4 | 546 / 712 | 1003 / 2522 | 485 / 678 |
| `code python` | 1 | 244 / 473 | 406 / 839 | 212 / 410 |
| `code python` | 4 | 615 / **1178** | 1250 / 1989 | 641 / 895 |

Run 2 was taken while other work on the host pushed the load average from 27 to above 60, so it says
little about the broker. It does show how the cost grows on a loaded host. Runs 1 and 3 started at a
load average of about 4 to 5.

**Result: the condition is not met.** One of the two undisturbed runs has a p95 above 1 second
(Python, 4 at once: 1178 ms), the other stays below it (895 ms). Under the ruling, S3 returns to the
architect. No code was changed for it.

### S4 fork check

The contract run has a `fork` check: a regenerated answer still lists the conversation's file, and a
forked conversation lists none of it while it sees `shared/`. It passes at v0.8.9. A duplicated
conversation was not checked there; the spike measured that it gets a new id.

### S1 Stop inside a subagent

The contract run has a `stop-subagent` check: the tool container of a subagent's call ends on Stop.
It passes at v0.8.9.

## Architect ruling on S3 after the broker measurement

Date: 2026-12-25. Signed: architect (agent role), on the table above, the plan and the stage 1 code. The measurement was not repeated.

**Ruling:** accepted for stage 1 as built. Every tool keeps using a container. The condition "p95 at or below 1 second through the broker" was not met. It stays open and moves to the stage 2 exit.

**Reasons**

- The plan's answer to a result above 1 second is to move the file tools into the server. That would not change the row that failed: code always uses a container.
- In the undisturbed runs, the highest p95 of `fs list` is 551 ms. This deviates from the plan's S3 table on purpose.
- Two undisturbed runs on a shared Docker Desktop host gave 1178 ms and 895 ms for the same row. The cause was not isolated. This is not enough evidence for a design change, and it is not a pass.

**Terms**

1. The target does not change: p95 at or below 1 second. It applies to each row of the table, not to an average over the rows.
2. Before stage 2 closes, repeat the measurement through the broker on the host that will serve users. Take at least three runs of 100 calls per row, with no unrelated load. Every row must pass in every run.
3. Record the CPU count, Docker version and load average of each run. Report every run, including failed and disturbed ones.
4. Keep the measurement script in the repository, so that the runs can be repeated. None was found there at this ruling.
5. Before pilot users are invited, repeat it with the number of parallel calls expected from all users together. The workspace server limits containers per user (default 4). No limit across users was found in the workspace server or the broker.
6. If a row fails under term 2 or 5, S3 returns to the architect with the time split by step. Reusing containers between calls changes the isolation design and needs a new ruling and a security review.

**Exit criteria:** no stage 1 exit criterion names the start time, so none changes. Stage 1 stays incomplete because criterion 10 is with the owner. The start time is a proposed gate in design section 12 and is not yet shown to pass.

*Note added 2026-12-25, not part of the ruling:* criterion 10 was since confirmed ([DEC-20261225-02](../decisions/DEC-20261225-02.md)).
