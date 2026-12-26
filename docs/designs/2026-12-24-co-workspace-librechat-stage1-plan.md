# co-workspace LibreChat Stage 1 (Secure Base) Implementation Plan

> **WITHDRAWN** (2026-12-26): the owner stopped the LibreChat-based co-workspace
> ([DEC-20261226-07](../decisions/DEC-20261226-07.md)). Do not build from this document. The code is removed under the
> [removal design](2026-12-26-co-workspace-librechat-removal-design.md). The text below is kept as history.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the isolated workspace server, the team converter and the hardened LibreChat stack that stage 2 needs to run co-consult.

**Architecture:** LibreChat runs unmodified and calls a Bun workspace server over MCP. The server checks identity and starts one short-lived, no-network container for each script or code call through the existing Docker broker. A converter turns `templates/co-*` into LibreChat agents and skills plus a read-only script bundle with a hash manifest.

**Tech Stack:** Bun 1.5, TypeScript, LibreChat v0.8.9, MongoDB 8.0, Valkey 8.1 ([DEC-20261225-01](../decisions/DEC-20261225-01.md); the plan named Redis 8), Docker.

**Spec:** [2026-12-24-co-workspace-librechat-adoption-design.md](2026-12-24-co-workspace-librechat-adoption-design.md) · [ADR-0118](../adr/0118-co-workspace-librechat-native-agents.md) · [DEC-20261224-01](../decisions/DEC-20261224-01.md) · [DEC-20261224-02](../decisions/DEC-20261224-02.md) · [DEC-20261224-03](../decisions/DEC-20261224-03.md)

**Status:** superseded, withdrawn on 2026-12-26 ([DEC-20261226-07](../decisions/DEC-20261226-07.md)). History: tasks 1 to 15 are built and delivered; a second pull request closed the open checks and the review points. Stage 1 is complete in these terms: the ten exit criteria are met on a test stack, criterion 1 with the limits named in the [stage report](../reports/2026-12-co-workspace-librechat-stage1-report.md) (the logo of the configuration check is not configurable in the pinned release). The owner confirmed the design section 12 gates on 2026-12-25 ([DEC-20261225-02](../decisions/DEC-20261225-02.md)). The S3 condition of the architect's ruling is not met; it is accepted for stage 1 and moved to the stage 2 exit. Nothing is deployed and stage 2 has not started.

## Global Constraints

- LibreChat image: `registry.librechat.ai/librechat-ai/librechat:v0.8.9`, pinned by tag and digest in `services/co-workspace/external-deps.json`, which is the only place that names a version. No LibreChat source change, and no mount over its code. Use only the touch points B1 to B7 of design section 4.
- `services/co-workspace` takes no new runtime npm dependency. Use Bun built-ins, including `Bun.YAML`.
- Service code does not import from the workspace-root `scripts/`. Tasks E1 to E3 change the shared tool itself.
- No raw Docker socket and no exec route. All container calls go through the broker.
- Tool containers: network `none`, read-only root, user `10000:10000`, all capabilities dropped, `no-new-privileges`, 512 MB, 1 CPU, 256 processes.
- No variables and no secrets in stage 1. No secret reaches a tool container.
- Fictional or non-client data only. Automated tests use a mock model and make no provider call.
- The current service keeps running and keeps its behavior, except for the D2 fix.
- English only in code, comments and git artifacts. No task edits `templates/` by hand. The shared external dependency tool has a byte-identical copy in `templates/common`; the existing publish step of `/sync` updates it in PR 3 and PR 4.
- Commits go through `/sync` (automation-engineer), with every hook active. The user merges.

## Review Focus

1. Two calls in one conversation write the same file at the same time. The file must hold one complete version, never a mix. (Task 7)
2. A script prints far more output than the limit, or binary data. The call must return a bounded, valid text result and the server must stay up. (Task 8)
3. A file name contains Korean text, spaces or quotes. Write, list, link and download must keep the name. (Tasks 6 and 10)
4. The server restarts while a job runs. The job must read `interrupted`, and its container must not stay behind. (Task 9)
5. A template agent or skill disappears between two conversions. The converter must report it and must not delete it without the explicit flag. (Task 12)

## Where the code lives

New code stays inside `services/co-workspace`, because it reuses the broker policy, the redactor and the test pattern. It has its own entry point and container. The current gateway does not import it.

| Path (under `services/co-workspace/`) | Responsibility |
|---|---|
| `src/workspace/server.ts` | HTTP entry: MCP endpoint, link endpoint, upload endpoint, health |
| `src/workspace/config.ts` | `WORKSPACE_*` environment, fail-closed at boot |
| `src/workspace/identity.ts` | Service token check, user, conversation and team |
| `src/workspace/mcp.ts` | JSON-RPC: `initialize`, `ping`, `tools/list`, `tools/call`, cancellation |
| `src/workspace/paths.ts` | Workspace key, folder layout, relative path rules |
| `src/workspace/files.ts` | List, read and write |
| `src/workspace/runner.ts` | One container for each call, through the Docker CLI and the broker |
| `src/workspace/manifest.ts` | Script hash manifest: build, load, verify |
| `src/workspace/jobs.ts` | Job store in SQLite, limits, restart handling |
| `src/workspace/links.ts` | Signed download and upload links |
| `src/workspace/audit.ts` | One row for each tool call |
| `src/workspace/tools.ts` | Tool definitions and dispatch |
| `src/converter/{template,librechat,access,sync}.ts` | Read templates, agent and skill client, permission client, plan and apply |
| `scripts/convert-team.ts` | Converter command for operators |
| `scripts/librechat-ops.ts` | The only caller of vendor scripts in the image |
| `external-deps.json`, `scripts/external-images.ts` | Pinned images, and the variables that compose reads |
| `docker/Dockerfile.tools`, `docker/tools/cow-tool` | Tool image and its fixed entry point |
| `docker/librechat/` | Compose file, LibreChat configuration, database setup, environment sample |

Changed files: `src/docker-broker-policy.ts`, `src/docker-broker.ts`, `src/reaper.ts`, `web/app-helpers.js`, `web/ws/chat.js`, `web/index.html`, `AGENTS.md`, `README.md`. Tests go to `tests/unit/` at the workspace root.

Host layout under the data directory `<D>`:

```text
<D>/teams/<variant>/<bundle-hash>/{scripts,python,manifest.json}
<D>/workspaces/<key>/shared/
<D>/workspaces/<key>/conversations/<conversationId>/{inputs,output}/
<D>/workspace-server.db
```

Stage 1 supports bind mounts only. Volume mode fails closed at boot with a clear message.

## Pull requests

Work in this order. Merge each PR before the next branch starts (CONSTITUTION.md §3.3).

| PR | Tasks | Content |
|---|---|---|
| 0 | none | Design, ADR-0118, decision record, this plan, spec registration |
| 1 | 1 | D2 fix in the current UI |
| 2 | 2 | Spike report (documentation only) |
| 3 | E1, E2, E3 | External dependency tool: update detection, digest safety, service coverage |
| 4 | E4 | License policy change for SSPL images (decision O8) and the LibreChat manifest |
| 5 | 3, 4 | Tool image and broker tool profile |
| 6 | 5, 6, 7 | Workspace server core, folders and file tools |
| 7 | 8 | `run_script` and `run_code` |
| 8 | 9, 10 | Jobs, links and uploads |
| 9 | 11, 12 | Converter |
| 10 | 13, 14 | Hardened stack and contract tests |
| 11 | 15 | Security review fixes and stage 1 report |

Each PR ends with these commands, then a `/sync` row for automation-engineer (Medium, `sonnet`):

```bash
bun test tests/unit/co-workspace-
cd services/co-workspace && bun run typecheck
```

Expected: no failure, and `tsc` exits 0.

---

### Task 1: Show the newest turns in the current UI (D2)

**Agent:** automation-engineer · Medium · `sonnet`

**Files:**
- Modify: `services/co-workspace/web/app-helpers.js`, `services/co-workspace/web/ws/chat.js:267`, `services/co-workspace/web/index.html:725`
- Test: `tests/unit/co-workspace-replay-order.test.ts`

**Interfaces:**
- Produces: `replayTurns(turns, limit = 10)` in `web/app-helpers.js`. Input is newest first, as `/history` returns it. Output is the newest `limit` turns, oldest first.

- [ ] **Step 1: Write the failing test**

```ts
const turns = Array.from({ length: 50 }, (_, i) => ({ seq: 60 - i }));
test("replays the newest ten, oldest first", () =>
  expect(replayTurns(turns).map((t) => t.seq)).toEqual([51, 52, 53, 54, 55, 56, 57, 58, 59, 60]));
test("short history keeps every turn", () =>
  expect(replayTurns([{ seq: 2 }, { seq: 1 }]).map((t) => t.seq)).toEqual([1, 2]));
test("missing history is empty", () => expect(replayTurns(undefined)).toEqual([]));
test("both pages use the helper", () => {
  for (const f of ["web/ws/chat.js", "web/index.html"]) {
    const src = readFileSync(join(SERVICE, f), "utf8");
    expect(src).toContain("replayTurns(");
    expect(src).not.toContain("slice(-10)");
  }
});
```

- [ ] **Step 2:** Run `bun test tests/unit/co-workspace-replay-order.test.ts`. Expected: FAIL, `replayTurns` is not exported.
- [ ] **Step 3:** Add `replayTurns` and use it in both pages.
- [ ] **Step 4:** Run the same command. Expected: 4 pass.
- [ ] **Step 5:** Open a team with more than ten turns at 375 px and 1280 px. The last answer is visible. Attach both screenshots to the PR.

### Task 2: Settle the four unproven points

**Agent:** automation-engineer · Medium · `sonnet`. The architect (High, `opus`) signs the rulings.

**Files:**
- Create: `docs/reports/2026-12-co-workspace-librechat-stage1-spikes.md`
- Throwaway code stays in the session scratch folder. Do not commit it.

Use a local LibreChat at the pinned digest, on loopback, with a mock model, Redis and a probe MCP server. Do not touch the running `co-workspace` project. S3 uses a draft of the Task 3 image and calls Docker with the Task 4 container settings, because the broker does not accept them yet. The four spikes do not depend on each other. Run S3 alone, so that other load does not change its timings.

- [ ] **S1. Does Stop cancel a tool container?** The probe tool starts a container that sleeps for 120 seconds. Press Stop after 5 seconds, once for a direct call and once inside a subagent. Record whether the server receives `notifications/cancelled`, a closed request, or nothing, and after how long.

| Result | Ruling |
|---|---|
| A signal arrives within 5 seconds in both cases | Kill the container on that signal |
| A signal arrives only for direct calls, or never | Limit `run_script` and `run_code` to 60 seconds, send longer work to jobs, and tell users that Stop does not end a running tool |

- [ ] **S2. How does an upload reach the workspace with the user's authority?** Attach a file and record what an MCP tool call carries. Then try to read the file through LibreChat as that user, and as a second user.

| Result | Ruling |
|---|---|
| LibreChat gives the tool a reference that only the owning user can read, without a service-wide credential | `import_upload` uses it |
| Reading needs a user token that we do not have, a service-wide credential, or direct database or disk access | Do not use it. `import_upload` returns a signed upload page on the workspace server (Task 10) |

- [ ] **S3. What does one container for each call cost?** Run a no-op 100 times, 1 at a time and then 4 at a time. Record the median and the 95th percentile. Task 4 repeats the measurement through the broker.

| Result | Ruling |
|---|---|
| 95th percentile at or below 1 second in both runs | Every tool uses a container |
| Above 1 second | File tools run in the server (`ServerFileBackend`, Task 7). Scripts and code always use a container |

The [architect's S3 ruling of 2026-12-25](../reports/2026-12-co-workspace-librechat-stage1-spikes.md#architect-ruling-on-s3-after-the-broker-measurement) overrides the "Above 1 second" fallback for the measurement through the broker: every tool keeps using a container.

- [ ] **S4. Does a fork get a new conversation id?** Compare the `X-Conversation-ID` header for an edited message branch and for a forked conversation.

| Result | Ruling |
|---|---|
| The fork sends a new id, and the branch keeps the id | A fork starts with an empty folder. Branches share a folder, and the tool description says so |
| The fork keeps the old id | Stop and return to the architect. The folder design needs a change |

- [ ] **Step 5:** Write the report: setup, versions, raw numbers, and one ruling for each point. Update design sections 6 and 8 when a ruling changes them.
- [ ] **Step 6:** Remove the spike containers and volumes. `docker ps -a --filter label=co-workspace.spike=1` prints no rows.

### Task E1: Detect newer image versions

**Agent:** automation-engineer · Medium · `sonnet`

**Files:**
- Modify: `scripts/lib/external-deps.ts` (`checkUpstreamTags`), `scripts/external-deps.ts` (`cmdCheckUpdates`)
- Test: `tests/unit/external-deps-image-updates.test.ts`, with a local fake registry. No test uses the network

**Interfaces:**
- Produces: `listImageTags(image, fetchImpl?)`, which uses the registry tag list API with the anonymous token challenge and follows pages, and `newestStable(tags, pin)`. A stable tag is `v?MAJOR.MINOR.PATCH` with no suffix.

- [ ] **Step 1:** Write tests. From `v0.8.8`, the tags `v0.8.9-rc1`, `v0.8.9`, `v0.9.0-rc1`, `latest`, `chart-2.0.3` and a commit hash give `v0.8.9`. From `v0.8.9`, the same list gives nothing. `1.0.0` finds `1.1.0`, and never the short tags `1` or `1.1`. A second page is read. A token realm on another host than the registry is accepted only over HTTPS. A `401`, a timeout or a malformed answer prints `[WARN]`, never `[OK]`.
- [ ] **Step 2:** Run `bun test tests/unit/external-deps-image-updates.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement it. An entry whose tags cannot be compared prints `[WARN] <id>: no version comparison for this tag`. Git entries keep their behavior; a test locks it. If the release candidate rule for git entries should change too, file that separately.
- [ ] **Step 4:** Run again with `bun test tests/unit/external-deps`. Expected: PASS, with the existing tests unchanged. Then run once against the real registry with a scratch manifest pinned at `v0.8.8`. Expected: `[UPDATE] librechat: v0.8.8 → v0.8.9`, or a newer stable tag.

### Task E2: Protect the recorded digest

**Agent:** automation-engineer · Medium · `sonnet`. Reviewer: security-expert.

**Files:**
- Modify: `scripts/lib/external-deps.ts` (`installImageDependency`, `fetchProjectExternalDeps`, `verifyProjectExternalDeps`, image parsing), `scripts/external-deps.ts`
- Test: `tests/unit/external-deps-image-digest.test.ts`, with a stub `docker` on `PATH`

- [ ] **Step 1:** Write tests for these rules.
  - With a recorded digest, install pulls `image@digest`. It never writes a different digest.
  - When the tag now points to another digest, `verify` reports `FAIL` and names both digests. Install stops with the same message.
  - A new flag, `install --id <id> --accept-digest`, records a new digest on purpose. It needs `--id`.
  - An entry without a digest still installs by tag and records one, as today.
  - A tag without a full version, such as `8-alpine`, gives `WARN` in `verify`. It is not an error, because existing manifests may use one.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement. Compare the manifest-list digest, which is what Docker records.
- [ ] **Step 4:** Run `bun test tests/unit/external-deps` and `bun scripts/validate-templates.ts`. Expected: PASS. The co-security ARTEX entry stays valid.

### Task E3: Cover the service manifest and run its test

**Agent:** automation-engineer · Medium · `sonnet`

**Files:**
- Modify: `.github/workflows/external-deps-drift.yml`, `scripts/external-deps.ts`
- Test: `tests/unit/external-deps-service-coverage.test.ts`

- [ ] **Step 1:** Write tests. The workflow loop covers `templates/*/external-deps.json` and `services/*/external-deps.json`, and labels a finding with its folder. A new subcommand, `test --id <id>`, runs the declared `compatibility_test` from the project folder and returns its exit code. With no declared test it exits 1 and says so.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement both. The issue title must fit services as well as templates. A workflow change needs the review that AGENTS.md §7 requires for CI files, so name it in the PR text.
- [ ] **Step 4:** Run again, plus `bun scripts/external-deps.ts verify --manifest-only --project services/co-workspace` once Task E4 has added the manifest.

### Task E4: Declare LibreChat and its companions

**Agent:** automation-engineer · Medium · `sonnet`

**Files:**
- Create: `services/co-workspace/external-deps.json`, `services/co-workspace/docker/librechat/librechat.yaml` (minimal, completed in Task 13), `services/co-workspace/scripts/external-images.ts`
- Modify, for decision O8: `scripts/lib/external-deps.ts` (`IMAGE_REVIEW_STANDALONE`), `docs/designs/2026-11-07-external-deps-standard-design.md`
- Test: `tests/unit/co-workspace-external-deps.test.ts`, `tests/unit/external-deps-image.test.ts`

**Interfaces:**
- Produces: `bun services/co-workspace/scripts/external-images.ts env`, which prints `LIBRECHAT_IMAGE=<image>@<digest>` and one line for each other entry. Compose uses only these variables.

| Entry | Pin | License field |
|---|---|---|
| `librechat` | `v0.8.9` and the digest in design section 10 | `MIT` |
| `librechat-admin-panel` | `1.1.0` | `AGPL-3.0-only`, with a decision record |
| `redis` | An exact 8.x tag, chosen in this task | `AGPL-3.0-only`, with a decision record |
| `mongodb` | `8.0.20`, as in the trial | `SSPL-1.0`, with a decision record |

Decision O8 allows MongoDB as an unmodified, private, internal-only image, so the `mongodb` entry cites DEC-20261224-03. It does not cover offering the service to outside customers, which needs a legal review first. DEC-20261224-03 does not cover the admin panel or Redis. Their decision record is written with the owner. Do not cite DEC-20261224-02 for any license, because that record excludes license changes.

- [ ] **Step 1:** Write the license policy tests for decision O8 in `tests/unit/external-deps-image.test.ts`. An `SSPL-1.0` image entry without `license_decision` fails, and with one it passes. An `SSPL-1.0` git entry still fails with one. A `BUSL-1.1` image entry still fails with one. Run `bun test tests/unit/external-deps-image.test.ts`. Expected: FAIL.
- [ ] **Step 2:** Add `sspl-1.0` to `IMAGE_REVIEW_STANDALONE` and name SSPL in the verdict messages. Amend section 5.4 and Addendum A.1 of the external dependency standard, and state the limit on outside customers there. Run `bun test tests/unit/external-deps`. Expected: PASS, with the existing tests unchanged.
- [ ] **Step 3:** Write the manifest tests. Every entry has a digest and an exact tag. The `env` command prints digests, not tags. It exits 1 when an entry has none. No compose file under `docker/librechat/` contains a literal image version.
- [ ] **Step 4:** Run the tests. Expected: FAIL.
- [ ] **Step 5:** Write the files, then run `install --project services/co-workspace` to record the digests.
- [ ] **Step 6:** Run `verify --project services/co-workspace` and `check-updates --project services/co-workspace`. Expected: 0 fail.

### Task 3: Tool image with one fixed entry point

**Agent:** automation-engineer · Medium · `sonnet`

**Files:**
- Create: `services/co-workspace/docker/Dockerfile.tools`, `services/co-workspace/docker/tools/cow-tool`, `services/co-workspace/docker/build-tools-image.sh`
- Test: `tests/unit/co-workspace-ws-tool-image.test.ts`

**Interfaces:**
- Produces: image `co-workspace-tools:<version>`, working directory `/work/conversation`, entry point `/usr/local/bin/cow-tool` with these commands:
  - `script <relative-path> [args...]`: run `/work/team/<path>` with `bun` or `python3`, by extension
  - `code <bun|python> [args...]`: read the source from standard input, write it to `/tmp`, run it
  - `fs <list|read|write> <path>`: file work for the container file backend

- [ ] **Step 1:** Write tests that read the Dockerfile: base images pinned by digest, `USER 10000:10000`, `pandas>=3.1.2,<4.0`, no provider CLI, no script piped from the network into a shell. Check `cow-tool` with `bash -n`, and check that an unknown command exits 64.
- [ ] **Step 2:** Run `bun test tests/unit/co-workspace-ws-tool-image.test.ts`. Expected: FAIL, files missing.
- [ ] **Step 3:** Write the files. Put the libraries that `md-to-report.ts` imports (`docx`, `mdast-util-from-markdown`, `micromark-extension-gfm`, `mdast-util-gfm-table`, `yaml`) in `/node_modules`, from a lockfile.
- [ ] **Step 4:** Run the test again. Expected: PASS. Build the image, then run `echo 'console.log(1)' | docker run --rm -i --network none co-workspace-tools:dev code bun`. Expected output: `1`.
- [ ] **Step 5:** For each of the 16 variants, list the script imports that neither the bundle nor the image contains. Add the list to the spike report. A missing file for co-consult, co-work or co-design blocks PR 7.

### Task 4: Broker tool profile

**Agent:** automation-engineer · Medium · `sonnet`. Reviewer: security-expert.

**Files:**
- Modify: `services/co-workspace/src/docker-broker-policy.ts`, `services/co-workspace/src/docker-broker.ts`, `services/co-workspace/src/reaper.ts`
- Create: `tests/fixtures/docker-cli/create-request-tool.json`, captured from the real Docker CLI
- Test: `tests/unit/co-workspace-docker-broker-tool-profile.test.ts`

**Interfaces:**
- Produces:

```ts
export const TOOL_NAME_RE = /^co-workspace-tool-[0-9a-f]{16}-[0-9a-f]{8}$/;
export interface ToolPolicyConfig { toolImage?: string; toolMemoryBytes: number; toolCpus: number; toolPids: number }
export function validateToolCreate(bodyText: string, cfg: PolicyConfig & ToolPolicyConfig, name: string): CreateResult;
```

- A create request with a tool name goes to `validateToolCreate`. Every other name goes to `validateCreate`, unchanged. When `CO_WORKSPACE_TOOL_IMAGE` is unset, every tool create is refused.
- Labels: `co-workspace.tool=1`, `co-workspace.instance`, `co-workspace.workspace=<key>`. The container list filter and the reaper accept both kinds.
- Only these binds are accepted:

```text
<D>/teams/<variant>/<hash>:/work/team:ro
<D>/workspaces/<key>/shared:/work/shared[:ro]
<D>/workspaces/<key>/conversations/<id>:/work/conversation[:ro]
```

- [ ] **Step 1: Write the failing tests.** The captured fixture passes. Each change below is refused, one test each:

```ts
const refused: Array<[string, (b: any) => void]> = [
  ["bridge network", (b) => { b.HostConfig.NetworkMode = "bridge"; }],
  ["default network", (b) => { b.HostConfig.NetworkMode = "default"; }],
  ["missing network mode", (b) => { delete b.HostConfig.NetworkMode; }],
  ["writable root", (b) => { b.HostConfig.ReadonlyRootfs = false; }],
  ["writable team mount", (b) => { b.HostConfig.Binds[0] = b.HostConfig.Binds[0].replace(/:ro$/, ":rw"); }],
  ["mounts of two workspaces", (b) => { b.HostConfig.Binds[1] = b.HostConfig.Binds[1].replace(KEY, OTHER_KEY); }],
  ["fourth mount", (b) => { b.HostConfig.Binds.push(`${DATA}/storage:/work/x:ro`); }],
  ["any environment entry", (b) => { b.Env = ["OPENAI_API_KEY=x"]; }],
  ["other entry point", (b) => { b.Entrypoint = ["sh"]; }],
  ["root user", (b) => { b.User = "0:0"; }],
  ["memory above 512 MB", (b) => { b.HostConfig.Memory = 536870913; }],
  ["turn image", (b) => { b.Image = "co-workspace-runtime:latest"; }],
];
```

Also test: a turn request with network `none` is still refused, and a symlink in a bind source is refused by the on-disk check.

- [ ] **Step 2:** Run `bun test tests/unit/co-workspace-docker-broker-tool-profile.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. `Tmpfs` is accepted only as `{"/tmp": "rw,nosuid,nodev,size=67108864"}`. Raise `BROKER_POLICY_VERSION` to 4.
- [ ] **Step 4:** Run `bun test tests/unit/co-workspace-docker-broker`. Expected: PASS, with every existing broker test unchanged.
- [ ] **Step 5:** Repeat the S3 measurement through the broker. If the result crosses the 1 second line, the S3 ruling changes with it. The [architect's S3 ruling of 2026-12-25](../reports/2026-12-co-workspace-librechat-stage1-spikes.md#architect-ruling-on-s3-after-the-broker-measurement) overrides this fallback: the containers stay.

### Task 5: Workspace server identity and MCP endpoint

**Agent:** automation-engineer · Medium · `sonnet`

**Files:**
- Create: `config.ts`, `identity.ts`, `mcp.ts`, `audit.ts`, `server.ts` in `services/co-workspace/src/workspace/`
- Test: `tests/unit/co-workspace-ws-identity.test.ts`, `tests/unit/co-workspace-ws-mcp.test.ts`

**Interfaces:**
- Produces:

```ts
export interface Caller { userId: string; conversationId: string; variant: string }
export function identify(req: Request, cfg: WorkspaceConfig): Caller | Response;
export interface ToolContext { caller: Caller; signal: AbortSignal }
export interface ToolDef { name: string; description: string; inputSchema: object; run(args: unknown, ctx: ToolContext): Promise<ToolResult> }
export type ToolResult = { text: string; isError?: boolean };
export function createHandler(cfg: WorkspaceConfig, tools: ToolDef[]): (req: Request) => Promise<Response>;
```

- `userId` matches `^[0-9a-f]{24}$`. `conversationId` is a UUID. `variant` is on the configured list.
- `WORKSPACE_SERVICE_TOKEN` and `WORKSPACE_LINK_KEY` hold at least 32 bytes each and differ. Boot fails otherwise.
- An audit row holds time, user, team, conversation, tool, script or code hash, exit code, duration and output size.

- [ ] **Step 1: Write the failing tests:** a missing or wrong token gives `401`, compared with `timingSafeEqual`; a bad user id, an unknown variant, or a missing conversation id on `tools/call` gives an error and runs nothing; `tools/list` works without a conversation id; a user id in tool arguments is ignored; `notifications/cancelled` aborts only the matching request of the same user; a body above 1 MiB gives `413`; an unexpected tool error returns a generic text without a stack or host path; an audit row contains no file content and no code.
- [ ] **Step 2:** Run `bun test tests/unit/co-workspace-ws-identity.test.ts tests/unit/co-workspace-ws-mcp.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Apply the S1 ruling to `signal`.
- [ ] **Step 4:** Run again. Expected: PASS.

### Task 6: Workspace keys and path rules

**Agent:** automation-engineer · Medium · `sonnet`

**Files:**
- Create: `services/co-workspace/src/workspace/paths.ts`
- Test: `tests/unit/co-workspace-ws-paths.test.ts`

**Interfaces:**
- Consumes: `Caller`, `WorkspaceConfig`
- Produces:

```ts
/** 16 hex of SHA-256 over "user\0<userId>\0<variant>". The "user" prefix leaves room for group keys in stage 3. */
export function workspaceKey(c: Caller): string;
export interface WorkspaceDirs { key: string; shared: string; conversation: string }
export function ensureWorkspace(cfg: WorkspaceConfig, c: Caller): Promise<WorkspaceDirs>;
/** Tool paths: "inputs/...", "output/..." or "shared/...", and "team/..." for reads. */
export function parseToolPath(p: unknown, mode: "read" | "write"): { root: "conversation" | "shared" | "team"; rel: string };
```

- [ ] **Step 1: Write the failing tests:** two users, and two variants of one user, get different keys; `..`, absolute, empty, NUL and backslash paths are refused; writes to `team/` and `inputs/` are refused; `.env`, `*.pem` and `.git` are refused through `isDeniedName` from `src/tenant-files.ts`; a file name in Korean with a space and quotes is accepted unchanged.
- [ ] **Step 2:** Run `bun test tests/unit/co-workspace-ws-paths.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Directories get mode `0700` and owner `10000:10000`.
- [ ] **Step 4:** Run again. Expected: PASS.

### Task 7: File tools

**Agent:** automation-engineer · Medium · `sonnet`

**Files:**
- Create: `services/co-workspace/src/workspace/files.ts`, `services/co-workspace/src/workspace/tools.ts`
- Test: `tests/unit/co-workspace-ws-files.test.ts`

**Interfaces:**
- Consumes: `parseToolPath`, `WorkspaceDirs`, `ToolDef`
- Produces: tools `list_files`, `read_file`, `write_file`, and

```ts
export interface FileBackend {
  list(d: WorkspaceDirs, path: string): Promise<string[]>;
  read(d: WorkspaceDirs, path: string, range?: { from: number; to: number }): Promise<{ text: string; totalLines: number }>;
  write(d: WorkspaceDirs, path: string, content: string): Promise<{ bytes: number }>;
}
```

Implement exactly one backend, by the S3 ruling: `ContainerFileBackend` or `ServerFileBackend`. The server backend checks every path component and opens files with `O_NOFOLLOW`, because a script may have left a symlink.

- [ ] **Step 1: Write the failing tests:** a listing never shows another conversation; `read_file` returns a line range and the total line count; a read above 256 KiB returns an error that suggests a range; a symlink to another workspace is refused for read and write; ten concurrent writes to one file leave one complete version; a write above the workspace quota (default 1 GiB) is refused.
- [ ] **Step 2:** Run `bun test tests/unit/co-workspace-ws-files.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Write to a temporary file in the same directory, then rename.
- [ ] **Step 4:** Run again. Expected: PASS.

### Task 8: `run_script` and `run_code`

**Agent:** automation-engineer · Medium · `sonnet`. Reviewer: security-expert.

**Files:**
- Create: `services/co-workspace/src/workspace/manifest.ts`, `services/co-workspace/src/workspace/runner.ts`
- Modify: `services/co-workspace/src/workspace/tools.ts`
- Test: `tests/unit/co-workspace-ws-manifest.test.ts`, `tests/unit/co-workspace-ws-run.test.ts`

**Interfaces:**
- Produces:

```ts
export interface Manifest { variant: string; bundleHash: string; files: Record<string, string> } // path -> sha256
export function buildManifest(dir: string, variant: string): Promise<Manifest>;
export function verifyBundle(teamDir: string, m: Manifest, script: string): Promise<{ sha256: string }>;
export interface RunRequest { kind: "script" | "code"; argv: string[]; stdin?: string; dirs: WorkspaceDirs; teamDir: string; timeoutMs: number; signal: AbortSignal }
export interface RunResult { exitCode: number; stdout: string; stderr: string; truncated: boolean; timedOut: boolean; cancelled: boolean }
export function runTool(cfg: WorkspaceConfig, r: RunRequest): Promise<RunResult>;
```

- `verifyBundle` checks the script and every other bundle file, because scripts import each other. It throws on a changed, missing or unlisted file.
- `run_script` arguments: `{ script: string; args?: string[] }`. `run_code` arguments: `{ language: "bun" | "python"; code: string; args?: string[] }`, with code at most 64 KiB.
- Output limit: 64 KiB for each stream, keeping the end. Time limit: 150 seconds, or the S1 ruling. MCP timeout: 180 seconds.

- [ ] **Step 1: Write the failing tests**

```ts
const SCRIPT = "scripts/co-consult/md-to-report.ts";
test("a changed script does not run", async () => {
  await appendFile(join(teamDir, SCRIPT), "\n// x");
  await expect(verifyBundle(teamDir, manifest, SCRIPT)).rejects.toThrow("hash mismatch");
});
test("a changed Python helper blocks the script that uses it", async () => {
  await appendFile(join(teamDir, "python/normalize.py"), "\n# x");
  await expect(verifyBundle(teamDir, manifest, SCRIPT)).rejects.toThrow("hash mismatch");
});
test("a script that the model wrote does not run through run_script", async () => {
  await call("write_file", { path: "output/market-sizing.ts", content: "console.log(1)" });
  for (const script of ["output/market-sizing.ts", "../conversation/output/market-sizing.ts", "scripts/co-consult/new.ts"]) {
    expect((await call("run_script", { script })).isError).toBe(true);
  }
  expect(startedToolRuns).toBe(0);
});
test("run_code refuses a file reference", async () =>
  expect((await call("run_code", { language: "bun", file: "output/a.ts" })).isError).toBe(true));
```

Also test with a fake Docker CLI: the exact argument list, with no environment entry and no code in it; 10 MB of output gives `truncated: true`; invalid UTF-8 gives valid text; a timeout and an abort both kill the container by name; output passes through `redactText`.

- [ ] **Step 2:** Run `bun test tests/unit/co-workspace-ws-manifest.test.ts tests/unit/co-workspace-ws-run.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Send code through standard input. Write the hash of the script or code to the audit row.
- [ ] **Step 4:** Run again. Expected: PASS. Then run one real `md-to-report.ts` call through the broker and confirm that a DOCX file appears in `output/`.

### Task 9: Jobs

**Agent:** automation-engineer · Medium · `sonnet`

**Files:**
- Create: `services/co-workspace/src/workspace/jobs.ts`
- Modify: `services/co-workspace/src/workspace/tools.ts`
- Test: `tests/unit/co-workspace-ws-jobs.test.ts`

**Interfaces:**
- Consumes: `runTool`, `verifyBundle`
- Produces: tools `start_script_job`, `start_code_job`, `get_job`, `cancel_job`, and

```ts
export type JobState = "queued" | "running" | "succeeded" | "failed" | "cancelled" | "interrupted";
export interface JobView { id: string; state: JobState; outputTail: string; files: string[]; reason?: string }
export class JobStore {
  constructor(dbPath: string, run: typeof runTool);
  start(c: Caller, r: Omit<RunRequest, "signal" | "timeoutMs">): { jobId: string };
  get(c: Caller, id: string): JobView | null;
  cancel(c: Caller, id: string): boolean;
  recover(): number;
}
```

- Two start tools exist because LibreChat applies approval rules by tool name, and code must always ask.
- Limits: 2 running and 20 queued jobs for each user, 30 minutes for each job.

- [ ] **Step 1: Write the failing tests:** another user, another team and another conversation all get "not found"; the third job waits in `queued`; `recover()` turns `running` into `interrupted` and removes the container; a cancelled job never becomes `succeeded`; the time limit gives `failed` with a reason.
- [ ] **Step 2:** Run `bun test tests/unit/co-workspace-ws-jobs.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement on `bun:sqlite`, with WAL and `PRAGMA user_version = 1`.
- [ ] **Step 4:** Run again. Expected: PASS.

### Task 10: Links and uploads

**Agent:** automation-engineer · Medium · `sonnet`

**Files:**
- Create: `services/co-workspace/src/workspace/links.ts`
- Modify: `services/co-workspace/src/workspace/server.ts`, `services/co-workspace/src/workspace/tools.ts`
- Test: `tests/unit/co-workspace-ws-links.test.ts`, `tests/unit/co-workspace-ws-uploads.test.ts`

**Interfaces:**
- Produces: tools `share_file`, `import_upload`, and

```ts
export interface LinkClaims { op: "get" | "put"; key: string; conversationId: string; path: string; exp: number }
export function signLink(c: LinkClaims, linkKey: string): string; // "<base64url claims>.<hmac-sha256>"
export function verifyLink(token: string, linkKey: string, now?: number): LinkClaims | null;
```

- Links last 10 minutes. Upload limits: 5 files, 10 MiB each, 50 MiB together.

- [ ] **Step 1: Write the failing tests:** a changed claim, a changed signature, an expired link, and a `get` link used for `put` all fail; the service token does not verify a link; a download has `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store`; a Korean file name survives the round trip; an invalid link gives `404` and a readable page with a heading; an upload is limited while it streams, not by its declared size; an uploaded file lands in `inputs/` without an execute bit.
- [ ] **Step 2:** Run `bun test tests/unit/co-workspace-ws-links.test.ts tests/unit/co-workspace-ws-uploads.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `import_upload` by the S2 ruling.
- [ ] **Step 4:** Run again. Expected: PASS. Check the error page, and the upload page if S2 needs it, by keyboard and at 375 px and 1280 px. Attach the evidence.

### Task 11: Read a team from templates

**Agent:** automation-engineer · Medium · `sonnet`

**Files:**
- Create: `services/co-workspace/src/converter/template.ts`, `services/co-workspace/src/converter/preambles/lead.md`, `services/co-workspace/src/converter/preambles/specialist.md`
- Test: `tests/unit/co-workspace-converter-template.test.ts`

**Interfaces:**
- Consumes: `Manifest`, `buildManifest`
- Produces:

```ts
export interface TeamAgent { source: string; name: string; description: string; instructions: string; skills: string[]; lead: boolean }
export interface TeamSkill { source: string; name: string; description: string; body: string; files: Array<{ path: string; content: Uint8Array }> }
export interface Team { variant: string; agents: TeamAgent[]; skills: TeamSkill[]; bundle: Manifest; warnings: string[] }
export function readTeam(templatesDir: string, variant: string): Promise<Team>;
```

- Rules for `extends:`: the variant frontmatter wins; the inherited body is used when the variant body is empty; the target must stay inside `templates/`; one level only.
- `pm.md` is the exception. Its inherited body is repository governance, so the lead agent uses `preambles/lead.md`.
- An inherited agent may need a skill from `templates/common/skills/`. The reader looks there after the variant folder. `i18n-specialist` needs four of them.

- [ ] **Step 1: Write the failing tests against the real co-consult template**

```ts
const team = await readTeam(TEMPLATES, "co-consult");
test("counts", () => {
  expect(team.agents.length).toBe(12);
  expect(team.agents.filter((a) => a.lead).length).toBe(1);
});
test("i18n-specialist inherits its instructions and skills", () => {
  const a = team.agents.find((x) => x.name === "i18n-specialist")!;
  expect(a.instructions).toContain("## Role");
  expect(a.skills).toEqual(["i18n-locale-config", "i18n-formatting", "i18n-layout", "i18n-audit"]);
  for (const s of a.skills) expect(team.skills.map((k) => k.name)).toContain(s);
});
test("no agent carries repository governance", () => {
  for (const a of team.agents) expect(a.instructions).not.toMatch(/\/sync\b|PM Gateway|memlog/);
});
```

Also test with fixtures: an empty instruction body fails; an `extends:` target outside `templates/` fails; a description above 1,024 characters fails, and one above 250 warns; a missing required skill fails.

- [ ] **Step 2:** Run `bun test tests/unit/co-workspace-converter-template.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement with `Bun.YAML`. Remove governance text from specialist bodies with a reviewed list of section headings, never with a model.
- [ ] **Step 4:** Run again. Expected: PASS. Then run `readTeam` for co-work and co-design and record the warnings in the PR.

### Task 12: Apply a team to LibreChat

**Agent:** automation-engineer · Medium · `sonnet`

**Files:**
- Create: `services/co-workspace/src/converter/librechat.ts`, `services/co-workspace/src/converter/access.ts`, `services/co-workspace/src/converter/sync.ts`, `services/co-workspace/scripts/convert-team.ts`
- Test: `tests/unit/co-workspace-converter-sync.test.ts`

**Interfaces:**
- Consumes: `Team`
- Produces: `bun services/co-workspace/scripts/convert-team.ts <variant> [--apply] [--remove] [--force-edited] [--group <id>]`. Without `--apply` it only prints the plan.

```ts
export type ObjectKind = "agent" | "skill" | "bundle";
export interface RemoteObject { kind: ObjectKind; id: string; name: string; version: number; contentHash: string }
export interface SyncState { variant: string; objects: Record<string, { id: string; version: number; sourceHash: string; contentHash: string }> } // key: source path
export interface Change { op: "create" | "update" | "remove" | "edited" | "same"; kind: ObjectKind; source: string; name: string }
export function planSync(team: Team, state: SyncState, remote: RemoteObject[]): Change[];
export function applySync(plan: Change[], team: Team, state: SyncState, client: LibreChatClient, opts: { remove: boolean; forceEdited: boolean; groupId?: string }): Promise<SyncState>;
```

- Skill names in LibreChat are `<variant>-<name>`. The converter rewrites the agent references to match.
- The client signs in as a service account with credentials from the environment. Use the management API when the stack configures it, otherwise the user API that the trial used. Record the choice in the PR.

- [ ] **Step 1: Write the failing tests with a fake client:** a second run without a source change makes zero writes; a changed skill updates in place and keeps its id; a manual edit gives `edited` and is not overwritten without `--force-edited`; a source that disappeared gives `remove` and is deleted only with `--remove`; after a failure in the middle, the next run finishes without duplicates; a `409` causes one fresh read, then an error; `--group` shares the lead, all specialists and all skills, and fails when the check afterwards finds one missing.
- [ ] **Step 2:** Run `bun test tests/unit/co-workspace-converter-sync.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Apply skills first, then specialists, then the lead. Save the state after each object. Write the script bundle to a new hash folder and never change an old one.
- [ ] **Step 4:** Run again. Expected: PASS.

### Task 13: Hardened stack

**Agent:** automation-engineer · Medium · `sonnet`. Reviewer: security-expert.

**Files:**
- Create in `services/co-workspace/docker/librechat/`: `docker-compose.yml`, `librechat.yaml`, `mongo-init.js`, `.env.sample`, `up.sh`, and `services/co-workspace/scripts/librechat-ops.ts`
- Modify: `services/co-workspace/docs/operator-runbook.md`, `services/co-workspace/docs/backup-restore.md`
- Test: `tests/unit/co-workspace-librechat-stack.test.ts`

**Interfaces:**
- Produces: compose project `co-workspace-next`, with its own networks and volumes. LibreChat and the link endpoint bind to `127.0.0.1`. MongoDB, Redis, the broker and the MCP endpoint publish no port.

| File | Required settings |
|---|---|
| Compose | Images come only from the variables of Task E4, so the manifest is the single source. The admin panel runs as its own service on a loopback port. No mount under `/app` except the configuration file, uploads, images, logs and data. `mongod --auth`, and an application user with `readWrite` on one database only. Redis with a password, `appendonly yes` and `noeviction`. Health checks and memory limits. Only the broker mounts the Docker socket |
| `.env.sample` | `ALLOW_REGISTRATION=false`, `ALLOW_SOCIAL_REGISTRATION=false`, `USE_REDIS=true`, `USE_REDIS_STREAMS=true`. No value for any secret |
| `librechat.yaml` | `maxSubagents: 30`. MCP server with `requiresOAuth: false`, `timeout: 180000` and the three identity headers. Provider headers: the real conversation id, and user agent `co-workspace/<version>`. The converter sets `maxContextTokens` on each agent |
| Approval | `mode: default`, `allowAlways: true`. `ask`: `run_code`, `start_code_job`. `allow`: the file, link, upload, `get_job` and `cancel_job` tools, and LibreChat's own `subagent`, `skill`, `read_file` and `ask_user_question`. `run_script` and `start_script_job` are on no list, so they ask, and the user can allow them for that conversation |

- [ ] **Step 1:** Write tests that parse the files and assert every row above, that no image is a literal, and that no mount covers LibreChat code.
- [ ] **Step 2:** Run `bun test tests/unit/co-workspace-librechat-stack.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Write the files. `up.sh` refuses an empty or sample secret, and stops when a port or project name collides with the current service.
- [ ] **Step 4:** Run again. Expected: PASS. Start the stack. An anonymous `mongosh` query and an anonymous `redis-cli ping` both fail. `docker port` shows loopback addresses only. The current service still answers on port 9030.
- [ ] **Step 5:** Back up MongoDB, Redis and the workspaces, restore them into a second project, and record the result in `backup-restore.md`.

Google sign-in needs an OAuth client that the owner creates. Stage 1 uses local test accounts. Document the setup steps, and do not block the stage on them.

### Task 14: Contract tests against the pinned LibreChat

**Agent:** automation-engineer · Medium · `sonnet`

**Files:**
- Create: `services/co-workspace/scripts/contract-librechat.ts`, `tests/fixtures/librechat/mock-plan.ts`
- Test: `tests/unit/co-workspace-contract-plan.test.ts`, for the mock model only

**Interfaces:**
- Produces: `bun services/co-workspace/scripts/contract-librechat.ts [--only <name>]`. It starts its own compose project, uses a mock model, prints one line for each check, and exits 1 on any failure. It is opt-in and not part of `test:unit`. `--image <ref>` tests another version, and `--data <backup>` starts from a restored copy. It is the `compatibility_test` of the `librechat` entry.

| Check | Pass condition |
|---|---|
| Identity | User and conversation headers are correct for a direct call and inside a subagent |
| Approval | `run_script` and `run_code` pause, also inside a subagent. The approval data contains the full code |
| Always allow | It covers a second `run_script` in the same conversation, but not in a new one. It never covers `run_code` |
| Reject | No container starts |
| Isolation | A second user, and a second conversation, read nothing from the first |
| Written script | A file that the model wrote does not run through `run_script` |
| Sharing | A group member runs the lead and reaches every specialist. A non-member gets `403` |
| Stop | The result matches the S1 ruling |
| Upload and download | The round trip keeps bytes and file name |
| Disconnect | The answer is complete after the client reconnects |
| Restart | An approval survives a restart, and a running job reads `interrupted` |
| Configuration (B1) | LibreChat accepts the file with no ignored key in its log. Theme and title appear in the startup configuration that the client reads |
| Converter calls (B3, B4) | Create, update, stale version, share to a group, and list. One check for each HTTP call that the adapters make |
| Vendor scripts (B6) | A first administrator is created and a test user is removed |
| Upgrade | The whole list also passes when the data was created by the previous stable version, v0.8.8 |

- [ ] **Step 1:** Write the mock model and its unit test, then the checks. Run independent checks at the same time, and the restart check last.
- [ ] **Step 2:** Run the command. Expected: every line reads `PASS`, exit 0.
- [ ] **Step 3:** Run the upgrade check: create data with v0.8.8, start v0.8.9 on it, and run the list. Then start v0.8.8 on the upgraded data and record whether it works. That result tells the runbook whether a rollback needs the backup.
- [ ] **Step 4:** Move `run_code` to `allow` and confirm that the command exits 1. Restore it.

### Task 15: Security review and stage report

**Agent:** security-expert · Medium · `sonnet` for the review. automation-engineer for fixes. docs-writer for the report. PM verifies.

**Files:**
- Create: `docs/reports/2026-12-co-workspace-librechat-stage1.md`
- Modify: `docs/adr/0118-co-workspace-librechat-native-agents.md` (`implements:` and `verified_by:`), `services/co-workspace/AGENTS.md`, `services/co-workspace/README.md`

- [ ] **Step 1:** Review the trust boundaries of design section 4: token handling, broker profile, path rules, links, upload parsing, audit and log content, and the approval configuration. Keep sensitive findings in the private record that ADR-0110 and ADR-0112 require, not in this report.
- [ ] **Step 2:** Fix every critical and high finding, each with a failing test first.
- [ ] **Step 3:** Run the unit tests, the type check and the contract tests again.
- [ ] **Step 4:** Write the report: results, measured times and memory, the four rulings, remaining gaps.

### Task 16: Follow-up work after the stage report

**Agent:** automation-engineer. PM verifies.

- **Measurement:** `scripts/measure-tool-start.ts` repeats the S3 measurement through the broker, under the terms of the architect's ruling. The measurement on the serving host stays a stage 2 exit condition.
- **Workspace limits:** the limit covers the number of files as well as their size (`WORKSPACE_MAX_FILES`, default 20,000). The hard limit stays with the filesystem.
- **Team scripts:** a test keeps the rules for reviewed scripts.
- **Team servers:** people reach the tools of a team through its agents. The chat menu does not list the servers.
- **Theme:** a first theme sets the accent colors of the current service for light and dark mode.
- **Conversation folders:** an operator command lists the folders and removes one that the operator names. Nothing is removed automatically.

**Acceptance:** the unit tests, the type check and the full contract run pass at the pinned digest. The startup configuration returns the configured theme.

**Not included:** a logo (LibreChat v0.8.9 has no setting for it), deployment, new major versions of Valkey or MongoDB, and shared teams.

## Stage 1 exit criteria

- All contract checks pass at the pinned digest, with at least one for each touch point in use.
- `check-updates` on a manifest pinned one version back reports the newer stable version. The weekly job covers the service.
- The runbook has the upgrade procedure of design section 10 and the recorded rollback result.
- No open critical or high security finding.
- Stop behaves as the S1 ruling says, and the user guide describes it.
- Uploads work with the user's authority only.
- A restore from backup works.
- co-consult, co-work and co-design convert without an error, and no agent has an empty body.
- The current service still passes its tests and still serves users.
- The owner has the stage report and the section 12 gates to confirm before stage 2.

**Rollback:** stop and remove the `co-workspace-next` project. The broker change stays inactive while `CO_WORKSPACE_TOOL_IMAGE` is unset.

## Not in this stage

The admin page, secrets design, attach mode and Atlas moves, MCP Apps, themes beyond a first draft, shared teams, web search, message search, real model runs, Google sign-in for users, variables and secrets, wire clients, volume mode, and any change to `templates/`.
