# co-workspace on LibreChat: native agents plus a workspace server

> **WITHDRAWN** (2026-12-26): the owner stopped the LibreChat-based co-workspace
> ([DEC-20261226-07](../decisions/DEC-20261226-07.md)). Do not build from this document. The code is removed under the
> [removal design](2026-12-26-co-workspace-librechat-removal-design.md). The text below is kept as history.

- **Status**: superseded, withdrawn on 2026-12-26 ([DEC-20261226-07](../decisions/DEC-20261226-07.md)). History: approved by the owner on 2026-12-24 ([DEC-20261224-01](../decisions/DEC-20261224-01.md)). Extended the same day by the owner's direction to move everything to LibreChat and to connect it as an external dependency ([DEC-20261224-02](../decisions/DEC-20261224-02.md)). The new parts are sections 4 (boundary, UI), 8 (targets), 10 (external dependency, upgrades) and 13. The owner confirmed O8 to O14 with the recommended defaults the same day ([DEC-20261224-03](../decisions/DEC-20261224-03.md)). Stage 1 plan: [2026-12-24-co-workspace-librechat-stage1-plan.md](2026-12-24-co-workspace-librechat-stage1-plan.md). The owner confirmed the section 12 gates on 2026-12-25 ([DEC-20261225-02](../decisions/DEC-20261225-02.md)). The owner limited agent creation on 2026-12-26 ([DEC-20261226-01](../decisions/DEC-20261226-01.md)); see [Who may create agents](#who-may-create-agents). The owner limited ordinary users to the PM agents the same day ([DEC-20261226-02](../decisions/DEC-20261226-02.md)) and chose a general worker for run-time roles ([DEC-20261226-03](../decisions/DEC-20261226-03.md)); see [Who may chat with which agent](#who-may-chat-with-which-agent), implemented the same day. The owner made the model provider the installer's choice the same day ([DEC-20261226-05](../decisions/DEC-20261226-05.md)); section 9 has the findings on connection methods and a proposal. The owner approved phase A of it the same day ([DEC-20261226-06](../decisions/DEC-20261226-06.md)); see [Phase A](#phase-a-the-model-list), implemented the same day. The other phases are not decided.
- **Date**: 2026-12-24
- **Spec id**: `2026-12-24-co-workspace-librechat-adoption-design`
- **Scope**: `services/co-workspace` (user interface, conversation layer, agent runtime). `templates/` content stays the source of truth.
- **Decision record**: [ADR-0118](../adr/0118-co-workspace-librechat-native-agents.md) supersedes [ADR-0092](../adr/0092-co-workspace-service.md) Decisions 3, 5 and 6 for the new service only (see [ADR impact](#16-adr-impact)).

Evidence labels used in this document:

| Label | Meaning |
|---|---|
| **[T]** | Verified in the local trial of 2026-12-24 (section 11) |
| **[C]** | Read in this repository's code |
| **[D]** | Stated in vendor documentation or source, linked in [References](#17-references), not exercised |
| **[A]** | Assumption or proposal. It needs a check before a builder relies on it |

## 1. Intent

The owner judges the co-workspace user interface and features to be far behind current AI tools, asked for a structure based on LibreChat, and asked for a simpler connection than Hermes.

The largest gaps are in the conversation layer, not in the styling: no formatted answers, one endless conversation per team, no visible tool steps, no approvals, and work that stops when the browser disconnects. LibreChat already provides these. The value that co-workspace adds is different: curated agent teams, team files and scripts, isolation, and policy. This design keeps the second group and stops building the first.

The end state has no web UI, chat gateway or API wire of our own. LibreChat is an external dependency: a published image, pinned in a manifest, never changed by us, and replaced by a newer image when one is released.

### Goals

1. Give users a current chat experience: formatted answers, many conversations, branches, search, approvals, visible delegation, and resumable work.
2. Run each `templates/co-*` team as LibreChat agents and skills, generated from the template.
3. Give those agents an isolated workspace for team files and team scripts.
4. Remove the per-turn CLI process, its output parser, and the second conversation store.
5. Keep the security posture of the current service or improve it.
6. Move every remaining feature to LibreChat, to an extension beside it, or out of the product, and then remove the current gateway.
7. Make a LibreChat upgrade a pin change plus a test run, not a porting project.

### Non-goals

- Moving old conversations or accounts (section 8).
- Changing agent, skill or script content in `templates/`. The free-cash-flow and percentage-point defects found in co-consult during the trial are separate work.
- Replacing Hermes as a supported platform elsewhere in the workspace. Only the co-workspace runtime changes.
- Public or multi-replica hosting.

### Anti-goals

The project fails, even if it works, when any of these is true:

- We maintain a fork of LibreChat, or a patch that every release can break.
- LibreChat becomes the only place where a team is defined.
- An approval prompt hides what will run.
- A secret, or another user's file, becomes reachable through a chat.
- The current gateway stays for years because one feature never got a target.

## 2. Current state

The gateway runs `hermes chat --format stream-json` once per message, in a sibling container under Docker isolation, and translates the output into server-sent events **[C]** ([`src/hermes.ts`](../../services/co-workspace/src/hermes.ts), [`src/chat.ts`](../../services/co-workspace/src/chat.ts)). Every team has one named Hermes thread, `gw-<tenantId>` **[C]**.

This coupling breaks when the CLI changes. On 2026-12-21 a rejected `--run-budget` option made every turn exit with code 2 ([design](2026-12-21-co-workspace-hermes-gateway-chat-compat-design.md)).

### Confirmed defects

| # | Defect | Evidence |
|---|---|---|
| D1 | The user's message is never stored. `TurnStore` has no column for it, and it cuts an answer to 4,000 characters and keeps 100 turns per team | **[C]** [`src/tenant-files.ts`](../../services/co-workspace/src/tenant-files.ts) |
| D2 | Reopening a team replays the wrong turns. The server returns the latest 50 turns, newest first. The page takes the last ten of that list, which are the oldest ten of the window. The newest answers disappear once a team has more than ten turns | **[C]** `list()` in `src/tenant-files.ts`; `slice(-10).reverse()` in [`web/ws/chat.js`](../../services/co-workspace/web/ws/chat.js) and [`web/index.html`](../../services/co-workspace/web/index.html) |
| D3 | A client disconnect kills the turn. `cancel()` in the SSE stream kills the process. A comment in `web/ws/chat.js` says that the server keeps the turn running, which is wrong | **[C]** [`src/sse.ts`](../../services/co-workspace/src/sse.ts); [`tests/unit/co-workspace-sse-cancel.test.ts`](../../tests/unit/co-workspace-sse-cancel.test.ts) asserts the kill |

D3 was a deliberate choice to stop paying for abandoned turns. It conflicts with long agent work.

## 3. Approaches

| Approach | For | Against | Ruling |
|---|---|---|---|
| A. Improve the current UI in steps | No new platform. Keeps every existing rule | Rebuilds features that LibreChat already has. Needs new storage, resume and approval work on the server too | Rejected |
| B. LibreChat in front of the Hermes API server | Hermes documents an OpenAI-compatible server with runs, stop and approvals **[D]** | Two conversation stores, two approval models and two stop paths to keep in step. The Hermes install is 2.2 GB in the current image **[T]** | Rejected |
| C. LibreChat in front of OpenCode | Smaller install: one 224 MB binary **[T]**. Session, permission and fork APIs **[D]** | No OpenAI-compatible endpoint, so an adapter is needed **[T]**. Same duplication as B. Templates need conversion: raw co-consult and co-design copies loaded no team skills or agents **[T]** | Kept as the exit path |
| D. LibreChat SDK runtime | Approvals and progress appear natively **[D]** | Experimental. A worker must return a real `@librechat/agents` run, and native file transfer is pending **[D]** | Rejected |
| **E. LibreChat agents plus a workspace server** | One conversation store, one approval model, one stop path. Skills use the same `SKILL.md` form. The trial ran end to end **[T]** | Greater dependence on LibreChat. We own a new server and a converter. Token use is high (section 11) | **Recommended** |

### Exit path

- `templates/` stays the only source of a team. LibreChat receives a generated copy.
- The workspace server speaks MCP, an open protocol. Another MCP-capable host can use it.
- A team that fails the quality gate in section 12 may use OpenCode behind the same workspace volume. co-develop is the most likely case **[A]**. No OpenCode work starts before a team fails the gate.

## 4. Architecture

```text
Browser
  |  HTTPS, LibreChat session
LibreChat (pinned, unmodified)      -- model provider (HTTPS)
  |  accounts, conversations, agents, skills, approvals
  |-- MongoDB   (authenticated, private network)
  |-- Valkey    (persistent, private network)
  |
  |  MCP over HTTP: service token + user id + conversation id
Workspace server (new, Bun)
  |  identity check, team lookup, limits, audit, redaction
  |  constrained Docker API
Docker broker (existing, extended)
  |
Tool containers: no network, read-only root, one user+team volume

Team converter (new, operator job): templates/co-* -> LibreChat agents and skills
```

### Trust boundaries

| Boundary | Rule |
|---|---|
| Browser to LibreChat | LibreChat authenticates. The browser never reaches the workspace server, except for signed download links |
| LibreChat to workspace server | Private network plus a service token. The server trusts the user and conversation headers only after the token check. Anyone who holds the token can claim any user, so the token is a high-value secret |
| Model output to tools | Untrusted. Every path, script name and argument is checked by the server |
| Workspace server to Docker | Through the broker only. The server never mounts the Docker socket |
| Tool container | Treated as hostile. It holds no provider key, no service token and no other team's data |

### Identity headers

LibreChat fills these placeholders for a configured MCP server **[D]**. The trial received the correct user and conversation, also from a subagent **[T]**.

| Header | Value |
|---|---|
| `X-WS-Token` | `${WS_TOKEN}`, from the server environment |
| `X-User-ID` | `{{LIBRECHAT_USER_ID}}` |
| `X-Conversation-ID` | `{{LIBRECHAT_BODY_CONVERSATIONID}}` |

The team comes from the URL path, for example `/mcp/co-consult`. A user could otherwise ask an agent for a different team in a tool argument. The server must reject a missing or malformed user id. It must reject a file or run call without a conversation id.

Set `requiresOAuth: false` for this server. LibreChat read our `401` as a request for OAuth when the setting was absent **[T]**.

### Request flow

1. The user picks a team, which is the PM agent of a variant, and sends a message.
2. The PM agent delegates to specialist subagents. Each has its own instructions, skills and tools.
3. A subagent calls a workspace tool. LibreChat applies the approval policy, also inside a subagent **[T]**.
4. The workspace server checks identity and policy, runs the tool in a container, redacts the output and returns it.
5. LibreChat stores the conversation. The work continues when the browser disconnects **[T]**.

### Integration boundary

An upgrade stays cheap only when we touch LibreChat at documented points. Everything else is forbidden.

| # | Allowed touch point | Used for | Our single adapter |
|---|---|---|---|
| B1 | `librechat.yaml` and environment | Endpoints, approval policy, theme, limits | `docker/librechat/librechat.yaml`, `.env.sample` |
| B2 | MCP over HTTP | All workspace tools | `src/workspace/mcp.ts` |
| B3 | Agent and skill HTTP APIs | Converter | `src/converter/librechat.ts` |
| B4 | Admin and permission HTTP APIs | Group shares, group lookup. Role permissions and configuration overrides (section 8) | `src/converter/access.ts`. For role permissions, `scripts/librechat-ops.ts` |
| B5 | Chat, status and resume HTTP APIs | Contract tests only | `scripts/contract-librechat.ts` |
| B6 | Vendor command-line scripts in the image | First admin, user removal | `scripts/librechat-ops.ts` |
| B7 | Tool approval hook, a documented trusted module | Only if the `allow` and `ask` lists cannot express a rule | None today |

Paths are under `services/co-workspace/`. The trial used the browser API (`/api/agents`, `/api/skills`, `/api/permissions`) for B3 and B4 **[T]**. LibreChat also has a machine management API for agents and skills, which needs an OIDC client **[D]**. Prefer the management API. Where it has no function, the adapter uses the browser API, which has no stability promise **[A]**, so a contract test must cover each such call.

Forbidden:

- Changing, patching or rebuilding LibreChat source, server or client.
- Mounting any file over its code. The documentation suggests mounting a logo into `client/dist/assets` **[D]**. Do not do that. Use the logo settings once the pinned release has them.
- Reading or writing its MongoDB collections or cache keys. Backup and restore tools are the only exception, and the one operator write of [ADR-0118 addendum 1](../adr/0118-co-workspace-librechat-native-agents.md).
- Injecting scripts or styles through a proxy.
- Depending on internal class names, DOM structure or undocumented events.

A static test checks the compose file for mounts under `/app` other than the configuration file, uploads, images, logs and data.

### User interface

LibreChat's client is the UI. The following is what we can set without a source change.

| Item | How | Status |
|---|---|---|
| Product name, footer | `APP_TITLE`, `CUSTOM_FOOTER` | **[D]** |
| Colors, corner radius and fonts for light and dark mode | `interface.theme`, inline definition with documented tokens. It yields to high-contrast mode | **[D]** |
| Logo, dark logo, browser tab icon | Not configurable in v0.8.9. LibreChat added `APP_LOGO_URL`, `APP_LOGO_DARK_URL` and `APP_ICON_URL` on 2026-12-08, after that release. Set them after an upgrade to a stable release that has them, with images that the owner supplies | **[D]**, corrected 2026-12-25 |
| Welcome text, terms and privacy links | `customWelcome`, `termsOfService`, `privacyPolicy` | **[D]**. Replace the vendor's sample terms |
| Team list | One lead agent for each team, shared to a group. `modelSpecs` can group and order entries with icons | Agents **[T]**. That a `modelSpecs` entry can point at a saved agent is **[A]** |
| Hide model, parameter and preset menus | `interface.modelSelect`, `parameters`, `presets` | **[D]** |
| Language | Each user picks one. The four current languages exist | **[D]** |
| Administration | The separate admin panel: users, groups, roles, grants, configuration | **[D]** |

What we cannot change without breaking the boundary:

- The layout of the sidebar, the delegation view and the approval card. The card showed the raw tool name `run_script_mcp_workspace` in the trial **[T]**. Clear tool names and descriptions are our only lever.
- Missing translations. Some labels were English in the Korean UI **[T]**. Send them upstream.
- The icons in the web app manifest, which stay the vendor's **[D]**.
- Custom pages or menu entries inside LibreChat. We found no setting for them.
- A default language for all users. We found no setting for it.

An improvement that needs a client change goes upstream as a contribution, or is dropped.

## 5. What happens to each current module

Paths are under `services/co-workspace/src/`. "Retire" happens only at stage 5. No module stays on the current gateway in the end state.

| Module | Decision | Reason |
|---|---|---|
| `docker-broker.ts`, `docker-broker-policy.ts`, `broker-limits.ts` | Keep, extend | Add one runtime profile for tool containers (section 6) |
| `reaper.ts`, `redaction.ts`, `env-names.ts` | Keep | Orphan cleanup, output redaction and name rules apply unchanged |
| `variable-store.ts`, `variable-crypto.ts`, `variable-ring.ts`, `variable-classify.ts`, `variable-import.ts`, `variable-migrations.ts`, `routes/variables.ts`, `routes/admin/variables.ts` | Keep, re-home | Storage and permission rules stay. The principal key and the UI host change |
| `variable-delivery.ts` | Adapt | Injection moves from a chat turn to one tool run |
| `variable-scrub.ts`, `variable-purge.ts` | Open | They clean Hermes, Claude and Codex session files, which no longer exist. Transcripts move to MongoDB (section 8) |
| `tenant-files.ts` | Split | Keep path confinement and the deny list. Retire `TurnStore` |
| `attachment-*.ts`, `routes/attachments.ts` | Adapt | Keep limits, staging and checks behind an upload tool |
| `policy.ts`, `access.ts` | Adapt | Keep strictest-policy resolution. Replace principals with LibreChat user ids |
| `scaffold.ts`, `tenant.ts`, `lifecycle.ts`, `registry-db.ts` | Adapt | A workspace needs a small seeded volume, not a full scaffolded project. See the open question below |
| `attach.ts` | Drop, or move to the workspace server | Decision O10 |
| `tenant-loop.ts`, `routes/admin/tenant-loop.ts` | Retire | The converter replaces it (section 8) |
| `atlas.ts`, `routes/atlas.ts`, `routes/admin/work-queue.ts` | Move to the admin page, read-only | Section 8 |
| `interaction.ts` | Move | The converter adds the short form of the [LLM Interaction Standard](../standards/llm-interaction-standard.md) to agent instructions |
| `hardening.ts` (audit part) | Move to the workspace server | One audit trail for tools and the admin page |
| `routes/admin/*` (other), `web/admin*` | Retire | LibreChat admin panel. Gaps are in section 8 |
| `hermes.ts`, `claude.ts`, `codex.ts`, `antigravity.ts` | Retire | No CLI runtime |
| `chat.ts`, `responses.ts`, `sse.ts`, `runs.ts` | Retire | LibreChat owns turns, streams and stop |
| `openai.ts`, `anthropic.ts`, `gemini.ts`, `routes/compat.ts`, `routes/gemini.ts` | Retire | Decision O12 |
| `users.ts`, `auth.ts`, `google-sso.ts`, `routes/auth.ts` | Retire | LibreChat accounts |
| `pages.ts`, `routes/public.ts`, `web/` | Retire | LibreChat UI. The admin page is new and small, and does not reuse the chat shell |

**Open question.** Today a tenant is a full project created by [`scripts/new-project.ts`](../../scripts/new-project.ts). The trial seeded only `scripts/` and `python/` of the variant. Some scripts in other variants may need files from the common template. Stage 1 must list those files for each variant.

## 6. Workspace server contract

### Tools

| Tool | Effect | Approval |
|---|---|---|
| `list_files`, `read_file` | Read the workspace | None |
| `write_file` | Write under the conversation folder or `shared/`. Never under `scripts/` | None |
| `run_script` | Run one team script by name, with arguments | Ask. The user can allow it for the rest of the conversation |
| `run_code` | Run code that the model wrote. The code is an argument of the call | **Always ask** |
| `start_script_job`, `start_code_job`, `get_job`, `cancel_job` | Long work | Same rule as `run_script` or `run_code`. Two start tools exist because LibreChat applies approval rules by tool name |
| `import_upload` | Return a signed upload page for one workspace and conversation. Nothing is copied from LibreChat (spike S2) | None |
| `share_file` | Return a signed, short-lived link | None |

### Why `run_script` and `run_code` are separate

In the trial, the model wrote four new scripts into the team script folder and ran them. The trial runner approved them because it checked only the form of the name **[T]**. An approval that shows only a file name does not show what will run.

Rules:

1. Team scripts are mounted read-only, outside the writable volume. The model cannot add or change one.
2. The converter produces a manifest of script paths and SHA-256 content hashes for each variant version. `run_script` runs a file only when its hash matches. A name match alone is never enough.
3. New code goes through `run_code`. The approval card shows call arguments **[T]**, so the user sees the code itself. The server rejects a call that points to a file instead of carrying the code.
4. The LibreChat approval configuration lists `run_code` under `ask`, so "always approve" cannot cover it **[D]**.
5. Approval is a user control, not the security boundary. The container limits apply after approval.

### Folder layout and sharing

```text
/work/team/                        read-only: scripts, python, reference files
/work/shared/                      read-write: files the user or group chose to keep
/work/conversations/<id>/inputs/   uploads
/work/conversations/<id>/output/   results
```

- In the trial, three parallel conversations shared one folder, and agents read files of unrelated tasks **[T]**. A tool call therefore sees only its own conversation folder, `team/` and `shared/`.
- The server mounts only those paths. It does not rely on instructions to the model.
- A branch (an edited or regenerated message) keeps the conversation id, so it shares the folder. A fork or a duplicate gets a new id and starts with an empty conversation folder; `shared/` stays available. Files are not copied (spike S4).
- **Personal team**: the volume key is the user id plus the variant.
- **Shared team**: the volume key is the group id plus the variant. Conversations stay private to each member. Only `shared/` is common.
- LibreChat sends a user id, not a group id. The server must resolve the group itself and must never accept a group named in a request. This is the bypass that the earlier shared-team work closed. Decision O4 puts shared teams in stage 3.

### Isolation

| Control | Value | Status |
|---|---|---|
| Network | None | **[T]** |
| Root filesystem | Read-only, with a temporary `/tmp` | **[T]** |
| User | Unprivileged, all capabilities dropped, `no-new-privileges` | **[T]** |
| Limits | 512 MB memory, 1 CPU, 256 processes | **[T]** as settings. Load behavior is untested |
| Mounts | Only the paths above | **[A]** The trial mounted one volume per user and team |

The trial used `docker exec` into long-lived containers from a host process. The broker does not allow that: its container routes are create, attach, start, wait, kill and delete **[C]**. Two changes are needed:

- Use one short-lived container for each tool call, which fits the current broker model. Measure the added start time in stage 1. If it is too slow, keep file tools in the server with the existing path confinement, and use containers only for code and scripts. The measurement through the broker was above 1 second in one case; the [architect's S3 ruling](../reports/2026-12-co-workspace-librechat-stage1-spikes.md#architect-ruling-on-s3-after-the-broker-measurement) keeps a container for every tool and moves the condition to the stage 2 exit.
- Add a tool profile to [`src/docker-broker-policy.ts`](../../services/co-workspace/src/docker-broker-policy.ts). Today the policy accepts only the `default` and `bridge` network modes **[C]**. The tool profile must accept only `none`.

Do not add an exec route and do not mount the raw Docker socket.

### Long jobs

The MCP timeout defaults to 60 seconds **[D]**. The trial set 180 seconds, and no script came close. The rule:

- `run_script` and `run_code` stop at a limit below the MCP timeout and return a clear error that names the matching job tool.
- A start tool returns a job id at once. `get_job` returns state, a bounded tail of output, and result files.
- A job belongs to its user, team and conversation. Every call checks all three.
- Stop cancels a running call: LibreChat sends a cancel notification and the server kills the container. A cancel is matched on user, team, MCP session and request id, because request ids collide between conversations (spike S1). The time limit and the reaper stay for the cases without a signal.
- Jobs have a maximum duration and a per-user concurrency limit. The state survives a server restart. A job that was running during a restart is reported as `interrupted`, never as complete.

### Files

- **Upload**: LibreChat holds chat attachments, and a tool gets no file reference and no credential for them (spike S2). `import_upload` returns a signed upload page on the workspace server instead. The link is valid for 10 minutes for one workspace and conversation, and whoever holds it can use it in that time. The limits stay: 5 files, 10 MiB each, 50 MiB together.
- **Download**: a link carries the workspace, path and expiry, signed with HMAC. The trial rejected a changed link **[T]**. Use a signing key that is separate from the service token; the trial reused one key. Serve files as downloads, with `nosniff`, and never render HTML on the LibreChat origin.
- In the trial, one final answer contained a download link that the model had invented **[T]**. Instructions alone do not prevent this. Return links from `share_file` as opaque text, and make the link endpoint give a clear "invalid link" page.

### Web search

Tool containers have no network, so `web-search.ts` cannot work in them. Provide search as a separate tool with an outbound allowlist, query logging and result size limits. LibreChat also has a web search feature **[D]**. Decision O6 sets the default, and stage 2 compares the two. Search results are untrusted text.

### Audit

Write one row per call: time, user, team, conversation, tool, script hash or code hash, exit code, duration, output size. Do not store file content or secret values.

## 7. Team converter

The converter reads `templates/co-*` and writes agents and skills through LibreChat's management API. The trial converted co-consult through the normal user API: 21 skills and 12 agents (one PM, 11 specialists) in under one second **[T]**.

### Mapping

| Template | LibreChat |
|---|---|
| `agents/pm.md` | Lead agent. Its `subagents` list holds the specialists |
| Other `agents/*.md` | One agent each. `README` files are skipped |
| None. A reviewed file of the converter | One general worker for each team ([below](#general-worker)) |
| `required_skills` | The agent's selected skills |
| `skills/*/SKILL.md` and bundled files | One skill each. The trial moved only `SKILL.md`, so bundled files are untested |
| `scripts/`, `python/` | Workspace image or read-only mount, with the hash manifest |

### Instructions

- Repository rules (branches, sync, memory logs, PM Gateway) do not apply in a web chat. `AGENTS.md` in co-consult is about 35 KB, mostly of that kind. The converter must not copy it.
- Each variant gets a short web preamble. It is a reviewed file in the converter, not text produced by a model.
- The trial used a hand-written PM instruction, because the variant `pm.md` holds only frontmatter with `extends:`.
- The converter **must resolve `extends:`**. 31 variant agent files use it, among them `pm.md` and `i18n-specialist.md` **[C]**. The trial converter did not resolve it, so the trial's `i18n-specialist` lacked its inherited instructions. This was not noticed until the design review.
- The converter fails when an agent ends with an empty instruction body.

### Limits

| Limit | Value | Effect here |
|---|---|---|
| Subagents per agent | Default 10, hard cap 50 **[D]** | co-consult needs 11, co-architect 22 and co-newbiz 39 **[C]**. The general worker adds one to each. Set `maxSubagents: 30`, which covers the pilot teams. co-newbiz needs a higher value before its conversion |
| Skill description, model view | 250 characters by default **[D]** | The log showed `gtm-strategy` cut from 679 to 250 **[T]**. Warn, and put trigger words first |
| Skill description, hard limit | 1,024 characters **[D]** | Fail the conversion |
| Skill body | 100,000 characters **[D]** | The largest co-consult skill is 43,219 bytes **[T]** |
| Skills in the catalog | 100 **[D]** | co-safety has 60 **[C]**. Give each agent only its own skills |
| Skill names | Unique per owner **[D]** | Prefix generated names with the variant |
| Step limit | Default 25 **[D]** | The trial used 100 and 200. One run made 30 tool calls in a row **[T]** |

### General worker

The owner chose one general worker for each team on 2026-12-26 ([DEC-20261226-03](../decisions/DEC-20261226-03.md)). It lets the PM give a role at run time, while no user creates an agent. Implemented the same day.

- The converter creates one extra agent for each team, `<team>-worker`. Its instructions are the specialist preamble plus a short reviewed file, `src/converter/preambles/worker.md`. No template changes.
- The PM states the role, the goal, the limits and the expected output in the task text. The worker sees only that text, not the conversation **[D]**.
- The worker has the model and the workspace tools of the specialists, and no skills. The approval list applies to it without change: `run_code` always asks.
- The worker cannot delegate: `subagents: { enabled: false }`. The PM keeps `allowSelf: false`. A copy of the PM would carry instructions to delegate and could not follow them.
- The worker is in the PM's `agent_ids` and in the PM's team list. The PM preamble says when to use it: only when no specialist fits.
- `--group` prints the worker with the specialists. Without the viewer role on it, LibreChat skips it silently **[D]**.
- The converter stops with a clear message when a template agent is named `worker`, or when a team with its worker is above `maxSubagents`.
- Keep `run_in_background` out of the agent capabilities, so that the worker's steps stay in the PM's message **[D]**.

LibreChat saves no agent for such a role. The steps and the result are part of the PM's message **[D]**.

**Limits, accepted by the owner for now**: a role given in the task text cannot choose its own model or tools, and there is no fixed limit on how many workers one run starts. The PM's step limit bounds this only in part. The contract run records what happens with many workers at once, so that a limit can be decided later with a number.

### Updates and drift

- Each generated object stores the template version and a hash of its source. The converter keeps a mapping file of source path to LibreChat id.
- A second run with no source change makes no writes.
- An update changes objects in place, so that conversations and shares keep working. The skill API needs the expected version and returns `409` when it is stale **[D]**.
- A dry run prints creates, updates and removals. Removal is a separate, explicit step.
- A drift check compares LibreChat with the source and reports manual edits. The converter does not overwrite an edited object without a flag.
- Users get the viewer role only, so they cannot change a generated agent.
- Run the converter as a dedicated service account, not as a person. The account needs its own role (section 8, [Who may create agents](#who-may-create-agents)).

### Sharing

Sharing one team needed 33 separate permissions in the trial: 12 agents and 21 skills **[T]**. A subagent that the user cannot see is skipped **[D]**, so a partial share silently weakens a team. The converter grants the whole bundle to a **group** and then verifies it as a member. Users join groups. No one shares single objects by hand.

## 8. Accounts, access and existing features

### Accounts

- The current service stores only a hash of each email. Accounts cannot be moved to LibreChat, because it needs the address. Users register again or sign in with Google.
- Old conversations cannot be rebuilt, because user messages were not stored (D1). Team files can be exported for each user.
- Disable open registration. LibreChat gives the first registered account the admin role **[D]**, so the operator must create that account before anyone else can reach the server.

### Who may create agents

The owner ruled on 2026-12-26 that ordinary users may not create agents ([DEC-20261226-01](../decisions/DEC-20261226-01.md)). Implemented the same day: `scripts/librechat-ops.ts roles`, contract check `agent-roles`.

| Role in LibreChat | Use shared team agents | Create, change, copy, share or publish agents |
|---|---|---|
| `USER` (ordinary users) | Yes, with the viewer role on each shared object | No |
| `ADMIN` | Yes | Yes, unchanged |
| `co-workspace-converter`, a new role for the service account only | Not needed | Create, change and delete its own agents and skills. No sharing |

**Set role permissions, not `librechat.yaml`.** The keys `interface.agents.use`, `create`, `share` and `public` exist in v0.8.9, but they do not fit this rule **[D]**:

- At start, LibreChat writes them to both built-in roles, `USER` and `ADMIN`. `create: false` would also stop administrators. The vendor page now says "`USER` role only", but it describes a later version. The source of the pinned tag decides.
- At start, it writes only the role records that have no tenant. Every account of this stack belongs to the tenant `co-workspace`, which has its own role records.

So `librechat.yaml` gets no `interface.agents` block. An administrator of the tenant sets these values through the vendor's role API (touch point B4):

| Call | Body |
|---|---|
| `PATCH /api/admin/roles/USER/permissions` | `{"permissions":{"AGENTS":{"USE":true,"CREATE":false,"SHARE":false,"SHARE_PUBLIC":false}}}` |
| `POST /api/admin/roles` | `{"name":"co-workspace-converter","description":"Team converter service account","permissions":{"AGENTS":{"USE":true,"CREATE":true},"SKILLS":{"USE":true,"CREATE":true},"MCP_SERVERS":{"USE":true}}}` |

**The service account changes role.** It has the role `USER` today. The management API checks `AGENTS.USE` and `AGENTS.CREATE` of the bound account's role for create, update and delete **[D]**. With the first call alone, the converter would stop working. `scripts/librechat-ops.ts` creates the account with the new role name instead, and a later run of `service-account` (part of `up.sh`) moves an existing account to it. Do not give the account the role `ADMIN`, because that grants far more than it needs.

The `roles` command creates the converter role when it is missing, then writes both roles with the permissions call, so that a second run repairs changed values. It also writes the converter's remaining flags as `false` (no sharing, no new MCP servers). It writes nothing unless the record it reads belongs to the tenant.

**Order at setup**: service account, first administrator, the two role calls, first ordinary user, converter. LibreChat refuses an account whose role has no record, so the converter fails visibly if the role step is missing **[D]**.

**What v0.8.9 does in each path** (source of tag `v0.8.9`, commit `d4e85d2`; read):

| Path | Finding **[D]** |
|---|---|
| Agent builder and its API: create, change, copy, restore a version, delete, actions | Each needs `AGENTS.CREATE`. The builder entry in the side menu follows the same permission |
| Share an agent | Needs `AGENTS.SHARE`, or the administrator capability for agents. Public sharing needs `AGENTS.SHARE_PUBLIC` |
| Marketplace | It lists agents and creates none. `USER` does not have it by default |
| Management API | Accepts only a bound machine client, then checks the role of the bound account |
| Remote agent API | It runs existing agents. `USER` does not have it by default |
| Use a shared agent | Needs `AGENTS.USE` and view access to the object. Both stay |
| Restart | Role values set by an administrator stay, as long as `librechat.yaml` has no `interface.agents` |
| Skills, prompts, presets | Separate objects that `AGENTS` permissions do not cover. This rule does not change them. See [Still open](#still-open) |

**Verified on 2026-12-26** by the contract run against the pinned images with a mock model: the calls, the change of an existing service account's role, the missing builder entry for an ordinary user, the converter with exactly these permissions, and a restart of `api`. The other rows of the table above (versions, actions, marketplace, management and remote agent API) come from the source and were not run one by one. An upgrade from the previous release was not run.

**Acceptance criteria** for the implementation, as contract checks against the pinned image:

- [x] An ordinary user gets `403` for creating and for copying an agent, and does not see the agent builder.
- [x] The same user can still chat with a shared lead agent, and its specialists still run.
- [x] An administrator can still create and share an agent.
- [x] The converter can still create, change and delete agents and skills.
- [x] All four still hold after a restart of the `api` container.
- [x] The role step reads the roles back and fails when a value differs. LibreChat can answer `200` although the write failed **[D]**.
- [x] Role checks in the contract run read the record of the tenant, not the one without a tenant.

### Who may chat with which agent

The owner ruled on 2026-12-26 that ordinary users chat only with the PM agent of a team, and that administrators may also chat directly ([DEC-20261226-02](../decisions/DEC-20261226-02.md)). Implemented the same day, on top of the role step of [PR 2750](https://github.com/5throck/ai-workspace-standards/pull/2750) (merged).

| Role | PM agent of a team | Specialists and the general worker | A model without an agent |
|---|---|---|---|
| `USER` | Yes, with the team's group | Only through the PM | No |
| `ADMIN` | Yes, and in the team's group for delegation | Yes | Yes |

LibreChat can do this by configuration, without a change to its code and without a service in front of it **[D]**. The server applies the rule, so it does not depend on what the web page shows. Four parts belong together:

| # | Part | Where | Effect |
|---|---|---|---|
| 1 | `modelSpecs.enforce: true` with one hidden entry that names no real agent | `librechat.yaml` | The safe start: nobody chats before the teams are entered. Enforcement needs at least one entry, so the entry stays in the file |
| 2 | The list of PM agents, one entry for each team | Tenant configuration override | A chat request must name an entry. The server uses the agent of that entry |
| 3 | Role permissions of `USER`: `MULTI_CONVO.USE` and all `REMOTE_AGENTS` values off | Role step of PR 2750 | A chat has one agent, and the remote agent API stays with administrators |
| 4 | `modelSpecs.enforce: false` for `ADMIN` | Role configuration override | Administrators keep direct chat |

Part 1, in `librechat.yaml`:

```yaml
modelSpecs:
  enforce: true
  prioritize: true
  list:
    - name: not-ready
      label: Not ready
      showInMenu: false
      preset: { endpoint: agents, agent_id: agent_not_ready }
```

Set no `addedEndpoints`. Parts 2 and 4 are calls of an administrator of the tenant (touch point B4). They write single fields, so other stored settings stay:

| Call | Entries |
|---|---|
| `PATCH /api/admin/config/role/__base__/fields` | `modelSpecs` = `enforce: true`, `prioritize: true` and a `list` with one item for each team: `name` and `label` (the team), `preset` (`endpoint: agents`, `agent_id` of the PM) |
| `PATCH /api/admin/config/role/ADMIN/fields` | `modelSpecs.enforce` = `false`; `interface.modelSelect`, `interface.parameters` and `interface.presets` = `true` |

**Why the rule is in the base and the exception in `ADMIN`**: when LibreChat cannot load the overrides, it uses `librechat.yaml` **[D]**. Then administrators lose direct chat for a while, and the rule for ordinary users stays.

**New command** `scripts/librechat-ops.ts chat-rules <admin email>`. It reads the PM id of each converted team from the converter's mapping files, makes both calls, reads the result back and fails when a value differs. Run it after the converter, and again when a team is added or removed. An update of a team keeps its ids.

**Role step.** The `USER` values of PR 2750 get the entries of part 3. The step also writes the link sharing values that `librechat.yaml` declares, so that the tenant's role record matches the configuration. It reads them from `interface.sharedLinks` in that file: `create`, `share` and `public` become `CREATE`, `SHARE` and `SHARE_PUBLIC`. There is then one source for these values.

**Specialists need the viewer role.** LibreChat checks at delegation that the person may view the specialist, and skips one that the person may not view **[D]**. The shares of section 7 therefore stay. Ordinary users can still see the names of specialists in lists. They cannot start a chat with them.

**Administrators join the group of each team that they use.** The check at delegation looks at shares only, also for an administrator **[D]**. Without the group, the PM works without its specialists. The runbook says so.

**Order at setup**: service account, first administrator, role step, ordinary users, converter, group shares, `chat-rules`.

**Side effects to handle**

- Links to a team use `?spec=<team>`. A link with only `?agent_id=` is for administrators **[A]**. The contract run opens chats with such links and has to change.
- Every signed-in person sees the names of all teams in the list. A person outside a team's group is refused.
- Some refusals arrive as HTTP `200` with an `event: error` body **[D]**. A test must read the body, and check in the log of the mock model that no call was made.

**Tests.** Each rule is run against the pinned images with the mock model, as a signed-in person who calls the API, not only through the page. A new contract check `chat-rules` holds them:

| # | Case | Expected |
|---|---|---|
| C1 | User, before `chat-rules` ran | Every chat is refused |
| C2 | User, a model without an agent | Refused, no model call |
| C3 | User, a specialist or the worker by its id, without an entry and with an unknown entry | Refused, no model call |
| C4 | User, the PM entry together with the id of a specialist | The PM answers |
| C5 | User, a second model or a second agent in the same chat | `403` |
| C6 | User, the remote agent API and the creation of a key for it | `403` |
| C7 | User in the group: the PM delegates to a specialist and to the worker | Both run |
| C8 | User outside the group, the PM entry | `403` |
| C9 | User, a scheduled turn and a fork or import that names a specialist | No run of the specialist |
| C10 | User, approval, reject, Stop and resume in a PM chat | As before this change |
| C11 | Administrator, a model without an agent, and a specialist | Both answer |
| C12 | Administrator in the group, and one outside | Delegation works; outside, record what happens |
| C13 | Role records of the tenant | Equal to part 3 and to `interface.sharedLinks` |
| C14 | Worker with two different roles in one chat | Both results return. The number of agent records does not change |
| C15 | Worker calls `run_code` | An approval card appears. Reject and Stop work |
| C16 | Worker tries to delegate | It has no delegation tool |
| C17 | The PM is told to start 10 workers at once | No fixed expectation. Record the number, the time and the memory of `api` |
| C18 | Agent creation by a user (`agent-roles` of PR 2750) | Still refused |
| C19 | C2 to C8, C11 and C13 after a restart of `api` | Same results |
| C20 | A second run of the converter and of `chat-rules` | No change |

Unit tests: the worker's payload and mapping key, the name clash, the `maxSubagents` check, the share list with the worker, the list built from mapping files, the two calls and their read-back, the YAML block, and the role values taken from `interface.sharedLinks`.

**When a test fails**

| Failed | Do |
|---|---|
| C1 to C6, C8, C9, C13 or C19 | No pilot. First look for a setting. If there is none, build a small gate in front of the chat API of LibreChat and design it separately: it passes only entries of the list for ordinary users and forwards streams unchanged. It must follow each LibreChat upgrade |
| C7, C10 or C18 | Do not merge |
| C11 | The rule for users stays. Administrators use the PM until it is fixed |
| C14 to C16 | Leave the worker out. The PM keeps its fixed specialists |
| C12 or C17 | Report the result to the owner |

**Results of 2026-12-26** (pinned images, mock model, contract checks `chat-rules` and `agent-roles`):

| Case | Result |
|---|---|
| C1 to C8, C11, C13, C14 to C16, C18, C19, C20 | Pass. C1 and C3 are refused with a model-spec error (C1's placeholder entry with `404`) |
| C9 | Pass. LibreChat has scheduled chats off unless `interface.schedules` turns them on, so as shipped a schedule is refused. Turned on for the test only, the PM's schedule ran and a specialist's made no model call. An imported conversation that names a specialist is refused without an entry |
| C10 | Approval, reject, Stop and resume work in a PM chat. `stop-subagent` can time out waiting for the approval card. It does so without this change as well: in six repeats it failed once here and three times on `main`. The cause is a LibreChat fault, described [below](#a-subagent-approval-card-can-stay-hidden-librechat-v089) |
| C12 | In the group, delegation works. Outside it, the PM has no delegation tool and works alone |
| C17 | 10 of 10 workers ran, the answer came after about 10 s, `api` memory went from 553 MiB to a sampled peak of 586 MiB |

Not run on that day: an upgrade from the previous LibreChat release, and any real model. The upgrade was run afterwards, see below.

**Results on merged `main`** (2026-12-26, commit `6680658f1`, which includes `90956812c`, pinned images, mock model, `--upgrade-from` v0.8.8):

| Check | Run 1 | Run 2 |
|---|---|---|
| `config`, `converter`, `real-team`, `vendor`, `share-user`, `share-group`, `identity` | Pass | Pass |
| `approval` | Pass | Fail: no card for the subagent approval ([below](#a-subagent-approval-card-can-stay-hidden-librechat-v089)) |
| `always-allow`, `isolation`, `fork`, `written-script`, `stop`, `stop-subagent` | Pass | Pass |
| `files`, `disconnect`, `restart`, `agent-roles` | Pass | Pass |
| `chat-rules` | Fail at C15: no card for the worker's approval, the same fault. C17, C19 and C20 were not reached | Pass, all cases. C17: 10 of 10 workers, answer after 10 s, `api` memory 569 MiB to a sampled peak of 610 MiB |
| `upgrade` | Pass | Pass |

Each run: 19 checks pass, 1 fails, none skipped. Each of the 20 checks passed in at least one run.

### A subagent approval card can stay hidden (LibreChat v0.8.9)

**What an operator sees.** A specialist or the worker needs an approval. The chat stays at "Running agent" and "Working…", no card appears and no error is shown. The tool has not run. A reload of the page shows the card. If nobody reloads, the approval stays open until it expires, after 24 hours.

**Cause**, traced with a temporary copy of the contract runner and the source in the pinned image:

1. The run pauses for the approval. LibreChat then releases its ownership of the job (`onPaused` in `GenerationJobManager`).
2. If the browser's first stream request arrives after that, the server, with Redis streams, finds no replay for a job that it does not own and destroys the response on purpose (`TERMINAL_PUBLICATION_RECONNECT_ERROR`). The browser reports `net::ERR_INCOMPLETE_CHUNKED_ENCODING`.
3. The browser reattaches with `resume=true` one to two seconds later. The `sync` frame holds the pending approval, but the page does not draw the card for a tool inside a subagent. A top-level approval on the same path is drawn.

The fault is in LibreChat (steps 2 and 3). Our test code only meets it, and LibreChat is not patched. Which line in the page code loses the card was not traced.

| Evidence, 2026-12-26 | Result |
|---|---|
| `stop-subagent`, unchanged order, instrumented | 21 of 164 attempts failed (13%). No preceding `stop` check is needed |
| Stream trace in `api`, one run of 24 | 2 failures and 2 destroyed responses, both first streams |
| First stream request delayed by 1 s, subagent approval | 3 of 3 attempts show no card |
| The same delay, top-level approval (`stop`) | 4 of 4 attempts show the card |
| The same delay, `USE_REDIS_STREAMS=false` | 6 of 6 attempts pass |
| `USE_REDIS_STREAMS=false`, check `restart` | 1 of 1 attempt fails on the approval card after the restart |

**Configuration is not a fix.** Redis streams are a condition of the fault, but turning them off appears to lose what the `restart` check requires, that an approval survives a restart of `api`. The setting stays.

**Effect on the contract run.** `approval`, `stop-subagent` and case C15 of `chat-rules` wait for such a card, so each can fail without a fault of ours. The runner does not reload or retry for this; run the check again. The mock model answers at once, which lets the pause come before the first stream request. A real model takes longer, so users are expected to meet this less often than the test does. That was not measured.

### Chat attachments

A file attached to a chat stays in LibreChat and never reaches the workspace (spike S2). A user who wants a file in the workspace uses the upload page of `import_upload`. Agent instructions and the user guide say so.

### Feature targets

Targets: **N** native LibreChat, **W** workspace server extension, **P** a small separate admin page, **X** dropped.

| Current feature | Target | Stage | Reason and gaps |
|---|---|---|---|
| Users, groups, roles | N | 3 | Admin panel **[D]**. It cannot delete a user yet **[D]**; use the vendor script |
| Variant allowlist | N | 3 | A group sees only the teams shared to it |
| Turn and token policies | N, W | 3 | LibreChat balance and per-group configuration profiles **[D]**. "Strictest of several policies" becomes "highest priority profile wins", which is a behavior change. The workspace server keeps strictest-wins for storage, runs and jobs |
| Audit log | W, N | 1, 4 | Tool calls in the workspace server. Sign-in and admin events depend on LibreChat logs, whose coverage is not verified. A gap there blocks stage 4 |
| Run-scoped stop | N | 1 | Whether it stops a container is spike S1 |
| Voice | N | 3 | Speech input and output **[D]**. The spoken-summary loop is dropped |
| Languages | N | 1 | Section 4 |
| Artifacts panel | N, W | 1 | Links and attachments. No file browser for `shared/` until an MCP App or the admin page needs one |
| Plain variables | W, P | 4 | Injected for one tool run. Managed on the admin page |
| Secrets | W, P | 5, gate | Separate reviewed design first. See below |
| Attach mode | X or W | 5, gate | Decision O10 |
| Tenant loop | X | 5 | It upgrades scaffolded projects, and the new model has none. A converter run updates every team at once. User schedules use LibreChat scheduled chats, which are experimental **[D]** |
| Atlas, delegation view, work queue | P | 5 | Read-only operator views over repository files. They are independent of chat |
| "Why does this user have access" lens | X | 5 | The admin panel shows groups and roles |
| OpenAI wire | N | 5 | Agents API, Chat Completions form, in beta **[D]**. Keys belong to a user. No lazy team creation |
| Anthropic and Gemini wires, token count stubs | X | 5 | No equivalent. Decision O12 |

### The admin page

One small read-only site with one write area, plain variables. It is a second entry point beside the workspace server, on its own port, reachable by operators only. It never proxies LibreChat and holds no chat data.

- Sign-in: Google, limited to a configured list of administrators, with the current session and CSRF rules. A link from LibreChat's own admin role is not possible without reading its database, so the list is separate **[A]**. Decision O11.
- It keeps the Atlas rules of today: no email, no free text, `no-store`, and an audit row for each read.
- Do not add features that the LibreChat admin panel has.

### MCP Apps

LibreChat can render small interactive views from an MCP server. A connection that uses request-body placeholders does not get an interactive view **[D]**, and `X-Conversation-ID` is such a placeholder. If we want a view later, for example a browser for `shared/`:

- Register a second MCP server entry, `/apps/<team>`, that sends the service token and user id only.
- Give it read-only tools for `shared/`. It must not accept a conversation id as an argument, because the user could then name another conversation.
- Keep `/mcp/<team>` unchanged for agents.

No stage depends on MCP Apps.

### Variables and secrets

[ADR-0092](../adr/0092-co-workspace-service.md) Addendum 18 stays normative:

- Secrets are write-only for everyone. No API returns a value or a mask.
- Secrets exist only under Docker isolation.
- Attach tenants never receive secrets.
- The permission table, precedence and caller-kind rules apply to the new service without change.

The new architecture adds a problem. A tool result becomes part of a conversation in MongoDB and is sent to the model provider. The current scrub cannot clean that store. Redaction before the result leaves the workspace server is then the only defense, and the current code documents its limits: it misses transformed values **[C]**.

Rule: **the new service starts with plain variables only.** Secret injection waits for a separate reviewed design, written during stage 4. It must cover injection for one tool run, redaction of output and job logs, what a transcript in MongoDB may contain, and rotation. LibreChat's own per-user MCP variables are not a substitute, because Addendum 18 sets who may write a secret and at which scope. Teams that need secrets stay on the current service until the design is built. Stage 5 cannot start before that (decision O14).

### Attach mode

Addendum 17 stays normative and must not be weakened. Three of its rules do not fit LibreChat as they are: a key for each spoke with an identity that the gateway derives, a provider key for each session, and cancellation when a hub is unavailable. The addendum also says that the feature ends if its adoption test fails.

Decided (O10): check real use first. If nobody uses it, end it under that rule. If it is used, build it as a workspace server team type with only the scratch and ticket-queue mounts, and write a new addendum for the identity and provider key rules before any code.

## 9. Model provider

Individuals and companies download co-workspace, install it and set up their own model. The project sets defaults only and names no default provider. Which data may go to a provider is the installer's responsibility ([DEC-20261226-05](../decisions/DEC-20261226-05.md)).

| Topic | Finding |
|---|---|
| Provider | The installer's choice, through any OpenAI-compatible address. The trial used opencode-go as a custom endpoint **[T]**; that is a test record, not a default. Test a second provider in stage 2 |
| Session header | The trial's provider refused a request without `x-opencode-session` **[T]**. The shipped configuration sends the real conversation id as `X-Conversation-ID` **[C]**. A provider that needs another header name needs an edited configuration |
| User agent | The trial's provider asks clients to identify themselves **[D]**. The trial configured `co-workspace-trial/0.1`. Never imitate another client |
| Context size | LibreChat did not know the custom model and compacted a conversation early **[T]**. Set `maxContextTokens` for every model. The trial used 120,000, which is not a confirmed model limit |
| Data sent | Messages, instructions, skills, file content read by an agent, and tool output all go to the provider. So do an internal user id and the conversation id **[D]**. The installer decides which data may go there and tells the users. The operator runbook had a checklist (the section was removed with the LibreChat code, DEC-20261226-07). The project's own tests use fictional data only |
| Model id | LibreChat runs an agent only when its model id is in the model list of the endpoint **[D]**. The shipped list comes from `<LLM_BASE_URL>/models`. When that call gives nothing, the list is `mock-model` **[C]**, and every chat with a real model is refused. [Phase A](#phase-a-the-model-list) repairs this |

### Connection methods

Read on 2026-12-26 in the source of tag `v0.8.9` (commit `d4e85d2`) and in our code. **Nothing was run, and no real provider was called.** Every finding about LibreChat in this section is **[D]**, and every finding about our files is **[C]**.

Only the first method ships.

| Method | `librechat.yaml` | Environment of `api` | `LIBRECHAT_AGENT_PROVIDER` | Contract run |
|---|---|---|---|---|
| **OpenAI-compatible** (shipped) | `endpoints.custom`, name `co-workspace` | `LLM_BASE_URL`, `LLM_API_KEY` | `co-workspace` | Covered by the mock model |
| **Anthropic Messages through the custom endpoint** | The same block plus `provider: anthropic`. LibreChat adds `/v1/messages` to the address, so the address has no `/v1` | The same two | `co-workspace` | The mock model must learn `/v1/messages` |
| **Anthropic, native** | Optional block `anthropic`. Its `vertex` part uses Google Cloud instead of a key | `ANTHROPIC_API_KEY`; optional `ANTHROPIC_MODELS` | `anthropic` | As above |
| **OpenAI, native** | Optional block `openAI` | `OPENAI_API_KEY`; optional `OPENAI_MODELS` | `openAI` | The mock model fits through `OPENAI_REVERSE_PROXY`, but then the Responses API, which LibreChat selects for some models at the vendor's own address, is not covered |
| **Azure OpenAI** | Block `azureOpenAI` with `groups`: instance, deployment, API version, model names. The model names are keys, which take no variable | One key for each group, with a name of our choice | `azureOpenAI`. The model is the name in `groups`, not the deployment | The mock model may fit through the `baseURL` of a group |
| **Google** | Optional block `google` | `GOOGLE_KEY`, or `GOOGLE_SERVICE_KEY_FILE` as path, URL, JSON or base64; `GOOGLE_MODELS` | `google` | Needs a new mock for this protocol |
| **AWS Bedrock** | Optional block `bedrock` | `BEDROCK_AWS_DEFAULT_REGION` and one of: access key pair, bearer token, profile, or the standard credential chain; `BEDROCK_AWS_MODELS` | `bedrock` | Needs a new mock over HTTPS. The checks find calls by the conversation header, which this client does not send |

**What stays the same for every method**

- **Converter**: no code change. It passes provider and model on as text and writes one pair for all agents of a team, the general worker included. After a change, a second run updates the agents in place and keeps their ids.
- **Context size**: the converter's `maxContextTokens` applies to every provider. For Google, the limit of the model caps it. The default of 128,000 is not a statement about any model.
- **Chat rules, model specs and roles**: they name agents, not providers.
- **Allowed providers**: `endpoints.agents.allowedProviders` is not set, so every configured provider may run agents. If it is set later, it must hold the value of `LIBRECHAT_AGENT_PROVIDER`.

**What a native method would need or break**

| Part | Finding |
|---|---|
| `docker-compose.yml` | It passes only `LLM_BASE_URL` and `LLM_API_KEY` to `api` and requires both. A native method needs its own variables, and these two become optional |
| `up.sh` | It requires and stores the same two. It must know the variables of the chosen method and also ignore them from the shell after the first start, as it does today for keys |
| Unit test of the stack | In `docker-compose.yml` it allows only the generated secrets and `LLM_API_KEY` as secret names, and no further mount below `/app`. A Google key can go in as text instead of a file. An AWS profile would need a mount |
| Titles | `titleConvo: false` is set on the custom endpoint only. A native endpoint makes titles by default, which is one more model call for each new chat. Set it to `false` there too |
| Conversation header | OpenAI and Anthropic accept the same `headers` block. Azure takes it from `endpoints.all.headers`. Google fills it before the run starts, so it may be empty in the first turn. Bedrock has no such setting |
| Model list | Anthropic and OpenAI ask the vendor for it. Google and Bedrock use a list built into LibreChat. A newer model must be named in the variable or the block |
| API form | LibreChat selects the Responses API by itself only on the native OpenAI and Azure endpoints. The custom endpoint stays on Chat Completions unless it is configured otherwise, so a model that calls tools only through the Responses API may fail there |
| Model settings | The converter sends the context size only, so LibreChat's defaults apply. For Anthropic these turn on thinking and prompt caching where the model supports them |
| Contract run | Provider `co-workspace` and `mock-model` are written into some checks |

**Not verified**: any call to a real provider; tool calls, approvals, subagents and Stop with a native client; whether each provider accepts the schemas of the workspace tools; old conversations after a change of provider; token counts and cost.

### Proposal: opt-in connection methods

A proposal of the architect. The owner approved phase A on 2026-12-26 ([DEC-20261226-06](../decisions/DEC-20261226-06.md)); it is specified [below](#phase-a-the-model-list) and was built the same day. Phases B to D are not decided.

Keep the OpenAI-compatible connection as the only default. Add one setting, `LLM_CONNECTION`, with `openai-compatible` as its default value. For another value, `up.sh` writes a `librechat.yaml` with that one provider block into the state folder and adds a small compose file with the variables of that method. The compose file already accepts another configuration file (`LIBRECHAT_CONFIG_FILE`). One stack has one provider.

| Phase | Tasks | Result |
|---|---|---|
| A. Repair the default path (approved) | 1: `up.sh` takes `LIBRECHAT_AGENT_MODEL` and puts it into the fallback model list, and a check reports a model id that LibreChat would refuse | A provider without a model list works. A wrong id is reported at setup when the provider has a list |
| B. The selection and the first method | 3: the setting with the generated file and its unit tests; Anthropic Messages through the custom endpoint; its mock protocol and a contract subset | The second method needs no new variable and no converter change |
| C. Azure OpenAI, native OpenAI | 1 each, on request: the block, its variables, a contract subset | Models that need the Responses API. The mock model covers only Chat Completions, so that path also needs a mock or a manual run |
| D. Google, AWS Bedrock | 2 each, on request: the block with its variables, and a mock for its protocol | Without the mock, only a manual run with the installer's own account can test it |

Native Anthropic is not proposed, because the custom endpoint reaches the same protocol. Phase A is useful without the others.

| Option | For | Against |
|---|---|---|
| Only OpenAI-compatible, guidance only | No work | The model id trap stays. Other protocols need a gateway of the installer |
| **Default plus opt-in methods, in phases** | Small steps, each with a test | Each method adds a contract subset to every LibreChat upgrade |
| All native endpoints at once | Widest choice | Three new mock protocols at once, and every method is tested again at each LibreChat upgrade |

**Acceptance criteria of phases B to D**

- [ ] Without `LLM_CONNECTION`, the generated stack is the same as today, apart from the model list.
- [ ] A method is documented as supported only when its contract subset passes: answer, tool call, approval, delegation, Stop, context size, no title call.
- [ ] A key appears only in `stack.env` and in the environment of `api`.
- [ ] No text of the project recommends a provider.

**Platform impact**: none for Claude Code, Antigravity and `templates/common`. The change stays inside `services/co-workspace`, which no platform file and no template contains.

### Phase A: the model list

Approved by the owner on 2026-12-26 ([DEC-20261226-06](../decisions/DEC-20261226-06.md)). Implemented the same day.

**Reproduction on the unchanged code [T]**: on v0.8.9, with a mock that answers `/models` with 404 and an agent on `unlisted-model`, the chat request answered HTTP 200 with a `streamId`, the stream then held `event: error` with `{ "type": "illegal_model_request", "info": "co-workspace|unlisted-model" }`, and the mock got no chat call. The same request on `mock-model` was answered just before. A client must read the stream to see this refusal.

**How v0.8.9 builds the list of a custom endpoint [D]**

| Question | Answer |
|---|---|
| Can an entry of `models.default` come from a variable? | No. LibreChat resolves variables in `apiKey`, `baseURL` and `headers`, and nowhere in `models`. The entry `${NAME}` stays that text |
| How do `fetch: true` and `default` combine? | They do not merge. A fetched list with at least one entry replaces `default`. `default` counts only when the fetch gives nothing |
| When does the fetch give nothing? | An HTTP error, no connection, no answer within 5 seconds, an answer of another form, or an empty list |
| How often does it fetch? | At least once for each chat request. Our endpoint sends a header, and LibreChat does not cache the list of an endpoint with headers |
| What does the check compare? | The model id of the agent with the list, letter by letter. The check covers the PM and each subagent |
| When does a changed file count? | After a restart of `api`, or a reload by an administrator. Compose does not recreate a container when only the content of a mounted file changes |

Two results follow. The fault also reaches a provider that has a list: one failed fetch refuses that chat. And no value of `default` helps when the provider returns a list without the id.

**Mechanism**

1. **The value.** `stack.env` holds `LIBRECHAT_AGENT_MODEL`. `up.sh` requires it at the first start, as it requires the address and the key. When the shell sets it at a later start, `up.sh` stores the new value and prints the old and the new one. The id is not a secret, so this differs from the rule for keys on purpose.
2. **The list.** `up.sh` writes `<state>/librechat.generated.yaml` at every start. It is the shipped `librechat.yaml` with one change: the id replaces `mock-model` in `models.default`. `fetch: true` stays. The file holds no secret and has mode 0644, because the user of the container must read it.
3. **The mount.** `up.sh` exports `LIBRECHAT_CONFIG_FILE` with that path for its own compose calls and stores no path. A restored or moved state folder therefore needs no edit. If the installer sets `LIBRECHAT_CONFIG_FILE`, in the shell or in `stack.env`, `up.sh` uses that file unchanged and writes none.
4. **The restart.** `api` receives `LIBRECHAT_AGENT_MODEL` as a variable. LibreChat does not read it. It makes Compose recreate `api` when the model changes.
5. **The check.** `librechat-ops.ts check-model [<id>]` reports what LibreChat would do with the id. Without an argument it uses the id of the stack. `up.sh` runs it as its last step.

The check runs one request to `<LLM_BASE_URL>/models` inside the `api` container, with the same address, key and 5 second limit as LibreChat. It reads the configuration file that is mounted there. The key stays in the container: it is not an argument and is not printed.

| Fetched list | Id | Report | Exit |
|---|---|---|---|
| Has entries | In the list | `[OK]` | 0 |
| Has entries | Not in the list | `[FAIL]` LibreChat refuses this model. Up to 20 ids of the provider, without control characters | 1 |
| Nothing | In `models.default` | `[WARN]` The provider gave no list, with the reason. LibreChat accepts the id. Nobody has checked that the provider knows it | 0 |
| Nothing | Not in `models.default` | `[FAIL]` LibreChat refuses this model | 1 |
| Not asked: the mounted file has no endpoint `co-workspace`, or it names another address or key | Any | `[WARN]` Not checked | 0 |

When the mounted file does not set `fetch`, LibreChat does not ask for a list. `check-model` then reports the two `Nothing` rows. When the check cannot run (the `api` container is down or the file is not valid YAML), it reports `[FAIL]` with exit 1.

After a `[FAIL]`, `up.sh` ends with an error and leaves the stack running, so that the installer can correct the id and run it again.

**Allowed characters of an id**: letters, digits and `_ . : / @ + ~ -`, at most 256. `up.sh` refuses any other id before it writes a file. An installer with such an id uses an own configuration file.

**Existing installations and later changes**

| Case | Behavior |
|---|---|
| `stack.env` without the value | The stack starts as today, with `mock-model` as the fallback. `up.sh` prints a `[WARN]` with the command that sets the value, and runs no check |
| Set the value once | `LIBRECHAT_AGENT_MODEL=<id> docker/librechat/up.sh` |
| Change the model | The same command, then the converter for each team with `--apply`. The ids of the agents stay |
| Own configuration file | Unchanged. The installer maintains its model list. The check reads that file |

**What phase A cannot do**

- It cannot detect a wrong id when the provider gives no list. Only a real model call shows that, and the setup makes none, because it costs money.
- It does not repair a list that omits a working id, for example a preview model. The check reports it. The installer then uses an own file with `fetch: false`.
- A provider that never answers `/models` delays each chat by 5 seconds or more. An own file with `fetch: false` avoids the wait.
- The converter takes the model from its own environment and does not know the stack. With no list from the provider, it must use the same id. The runbook puts `check-model "$LIBRECHAT_AGENT_MODEL"` before the converter.
- Without a list, only one model works. Teams with different models then need an own file.

**Options**

| Option | For | Against |
|---|---|---|
| **Write the file at start, keep `fetch: true`** | A working provider sees no change. No database write and no change inside the image | One generated file. A list that omits the id still refuses |
| A variable in `models.default` | One line | Does not work in v0.8.9 |
| The same with `fetch: false` | Works for every provider, with no wait and no list request | Administrators lose the other models in direct chat, and teams cannot use different models without an own file. This changes what works today |
| Store the list through the configuration routes, as `chat-rules` does | No file | Needs an administrator, who does not exist at the first start. The database then hides the file |
| Change the file inside the container at start | No file on the host | Replaces the start command of the vendor image |
| Check in `chat-rules`, with LibreChat's own list | The exact answer of LibreChat, and it covers the agents | It needs a password, comes last in the setup, and nobody runs it after a change of model |

**Files**

| File | Action | Change |
|---|---|---|
| `services/co-workspace/docker/librechat/up.sh` | modify | Value, generated file, export, check |
| `services/co-workspace/docker/librechat/docker-compose.yml` | modify | `LIBRECHAT_AGENT_MODEL: ${LIBRECHAT_AGENT_MODEL:-}` for `api` |
| `services/co-workspace/docker/librechat/librechat.yaml` | modify | Comment at `models` only |
| `services/co-workspace/docker/librechat/.env.sample` | modify | The new variable |
| `services/co-workspace/scripts/librechat-ops.ts` | modify | `renderConfig` and the verdict as exported pure functions; commands `render-config` and `check-model` |
| `services/co-workspace/scripts/contract-librechat.ts` | modify | Give the model to `up.sh`; new check `model-list` |
| `tests/fixtures/librechat/mock-plan.ts`, `docker-compose.mock.yml` | modify | `MOCK_MODELS=off` answers `/models` with 404. The default stays |
| `tests/unit/co-workspace-librechat-stack.test.ts`, `co-workspace-contract-plan.test.ts` | modify | Tests below |
| `services/co-workspace/README.md`, `services/co-workspace/docs/operator-runbook.md` | modify | First start, change of model, existing installations, the limits above. The runbook text on a provider without a list becomes the case of an own file |

`convert-team.ts` and `src/converter/` do not change.

**Acceptance criteria**

- [x] A1. The report shows the refused chat on the unchanged code, with the answer of LibreChat and no call at the mock model.
- [x] A2. With the same mock and the id in `stack.env`, the chat gets an answer.
- [x] A3. The generated file differs from the shipped file in one line. `fetch: true` stays.
- [x] A4. A provider with a list that names the id behaves as before.
- [x] A5. `check-model` gives the report and the exit code of each row of the table above.
- [x] A6. A `stack.env` without the value still starts and prints the `[WARN]`.
- [x] A7. After a change of the value, `up.sh` recreates `api` and the new list applies.
- [x] A8. `up.sh` neither changes nor replaces a configuration file of the installer.
- [x] A9. No output and no process argument holds the key.
- [x] A10. The existing unit tests and contract checks pass. A failure from the [known card fault](#a-subagent-approval-card-can-stay-hidden-librechat-v089) is reported as such.

**Test plan**

| Level | Test |
|---|---|
| Unit, `renderConfig` | One line changes. Ids such as `vendor/model:free`, `@cf/x/y`, `1.0` and `true` stay text after parsing. A refused character throws. A source without exactly one `default: [mock-model]` line throws, so a later edit of the file cannot pass unseen |
| Unit, verdict | Each row of the report table; ids with control characters; more than 20 ids |
| Unit, `up.sh` with a stub `docker` (not on Windows) | First start without the model fails before it writes `stack.env`. First start with it stores the value, writes the file and passes its path to compose. An old `stack.env` starts with a `[WARN]`. A new value in the shell replaces the stored one. An own `LIBRECHAT_CONFIG_FILE` in the shell or in `stack.env` stays untouched and in use. A failed check gives an error exit without `down` |
| Unit, compose and sample | `api` has the variable; the sample lists it; no new secret name and no new mount |
| Unit, mock | `/models` answers the list by default and 404 with `MOCK_MODELS=off`; `/chat/completions` answers in both cases |
| Contract, `model-list` (mock model, no provider call) | 1: agents on the id `unlisted-model`, no list, shipped fallback: refused, and the mock gets no chat call. 2: the file from `renderConfig` with that id and `docker compose up`: `api` is recreated and the chat is answered; `check-model` exits 0 with the `[WARN]`. 3: the mock returns its list, which lacks the id: refused, and `check-model` exits 1. 4: put model and agents back |

**Result [T]** (2026-12-26, v0.8.9, mock model only): the whole contract run had 0 failed checks and 1 not run (`upgrade`). The known hidden-card fault did not occur in that run. A manual run of `up.sh` on a throwaway stack covered A6 to A9. The chat of A2 was answered with the model in the environment of `compose`, not through `up.sh`.

Step 1 of the contract check is the reproduction. Run it alone on the unchanged code first and keep the output for the report. A refusal can be HTTP 200 with an error event, so check the body and the log of the mock. The contract run needs Docker and the pinned image of 4.4 GB.

**Platform impact**: none for Claude Code, Antigravity and `templates/common`. No platform file and no template contains `services/co-workspace`.

**Rollback**: go back to the previous commit and run `up.sh`. The old script ignores the extra line in `stack.env` and mounts the shipped file. The generated file can be deleted.

## 10. Operations

| Topic | Requirement |
|---|---|
| Version | LibreChat is an entry in `services/co-workspace/external-deps.json` (below). Pin v0.8.9 by digest: `sha256:4a3967a47031c1fdba8302a6a341be7671101e40b617f7934ba25aac69fcea2b`, as pulled in the trial. GitHub marks v0.8.9, and the four releases before it, as prerelease. The vendor compose file uses a moving development image; do not use it |
| MongoDB | The vendor compose file starts it with `--noauth` **[D]**. Require authentication, a private network and no published port |
| Cache | Valkey ([DEC-20261225-01](../decisions/DEC-20261225-01.md)), with persistence and `noeviction`. In the trial, which used Redis, a restart without a cache lost a run that waited for approval, and schedules were off. With one, the approval survived **[T]**. The restart spike passed with Valkey |
| Search | Meilisearch gives message search **[D]**. The trial ran without it. Its license fails our policy (decision O9) |
| File search (RAG) | Not in scope. The trial ran without it |
| Backups | MongoDB, Valkey, workspace volumes, the converter mapping file and configuration. Extend [`docs/backup-restore.md`](../../services/co-workspace/docs/backup-restore.md) and record a restore test before stage 4 |
| Memory | In the trial: LibreChat 509 to 782 MB, MongoDB 328 to 424 MB, Redis 10 to 58 MB. An idle workspace container used about 1 MB, and up to 14 MB after work **[T]**. The test host gives Docker 8.3 GB |
| Disk | The LibreChat image is 4.41 GB **[T]** |
| Monitoring | Health of each service, failed and interrupted jobs, approval wait time, tokens per conversation, broker refusals, disk use |
| Secrets | Separate values for the service token, link signing key, database passwords, session keys and provider key. Use Docker secret files where LibreChat supports them **[A]**. Never commit them |
| Login limits | The default login limit blocked repeated trial sign-ins **[T]**. Keep it on. Use longer-lived service credentials for tests |

### LibreChat as an external dependency

The repository already tracks upstream software with [`scripts/external-deps.ts`](../../scripts/external-deps.ts). It has an entry type for published images ([design](2026-12-06-external-deps-image-type-design.md)). We use it with a new manifest at `services/co-workspace/external-deps.json`.

```jsonc
{
  "id": "librechat",
  "type": "image",
  "image": "registry.librechat.ai/librechat-ai/librechat",
  "pin": "v0.8.9",
  "digest": "sha256:4a3967a47031c1fdba8302a6a341be7671101e40b617f7934ba25aac69fcea2b",
  "propagation": "never",
  "license": "MIT",
  "usage": "as-is",
  "adapter": "docker/librechat/librechat.yaml",
  "compatibility_test": "bun scripts/contract-librechat.ts"
}
```

A scratch manifest was run through the tool on 2026-12-24. What works today: `--project` accepts any folder, the image name is valid, the license gate passes for MIT, and an adapter path is checked **[T]**. There is no registry allowlist in the code **[C]**.

What does not work, all in [`scripts/lib/external-deps.ts`](../../scripts/lib/external-deps.ts) unless another file is named:

| Gap | Finding | Effect |
|---|---|---|
| G1 | `checkUpstreamTags` only tests that the pinned image tag exists. With the pin at v0.8.8, `check-updates` printed `[OK] librechat: v0.8.8 is current`, although v0.8.9 was published **[T]** | An upgrade is never detected, and the message is wrong |
| G2 | `isNewerTag` treats `v0.9.0-rc1` as newer than `v0.8.9` **[C]** | A tag search built on it would offer release candidates |
| G3 | GitHub marks every LibreChat release as a prerelease, so its "latest release" request returns `404` **[T]** | Detection must read registry tags. The registry allows that without an account, and lists `v0.8.9` and its candidates **[T]** |
| G4 | `installImageDependency` pulls by tag, then `fetchProjectExternalDeps` overwrites the recorded digest **[C]** | A moved tag changes the pin without a review |
| G5 | Verification checks that a digest is recorded, not that the tag still has it **[C]** | A moved tag is not reported |
| G6 | A floating tag such as `8-alpine` is accepted as a pin **[T]** | The version is not fixed |
| G7 | [`external-deps-drift.yml`](../../.github/workflows/external-deps-drift.yml) scans `templates/*/external-deps.json` only **[C]** | The service manifest gets no weekly check |
| G8 | Only `upgrade-project.ts` runs a `compatibility_test`, and it leaves image entries to a manual step **[C]** | Nothing runs our contract tests for a new version |
| G9 | Nothing compares a compose file with the manifest **[C]** | Two places can name different versions |

The stage 1 plan has one task for each group of gaps. The tool is shared with every project, so its changes must keep existing manifests valid.

**Companion images**

| Image | License and policy result | Ruling |
|---|---|---|
| Admin panel, `registry.librechat.ai/librechat-ai/librechat-admin-panel`, tag `1.1.0` | AGPL-3.0. Passes as a separate service with a decision record **[T]** | Declare. Its repository is separate and has its own version |
| Redis 8 | Choice of RSALv2, SSPLv1 or AGPLv3 **[D]** | Not used: Valkey (BSD-3-Clause) replaces it, [DEC-20261225-01](../decisions/DEC-20261225-01.md) |
| MongoDB | SSPL. The current policy denies it, and a decision record cannot override that **[T]** | LibreChat needs it. Allowed by decision O8. Declare after the policy change in stage 1, PR 4 |
| Meilisearch | MIT, with parts under BUSL-1.1 **[D]**. Denied **[T]** | Leave out. Decision O9 |

License notes here describe our policy tool. They are not legal advice.

### Upgrade procedure

| Step | Action | Stop when |
|---|---|---|
| 1. Detect | The weekly drift job lists newer stable tags and opens an issue | Nothing newer |
| 2. Read | Read the release notes and every section of `UPGRADING.md` since our version. Note changed settings, removed features and database steps | A required feature is gone |
| 3. Bump | In a branch, move tag and digest in the manifest. The compose file reads them from there | The new tag's digest does not match the registry |
| 4. Test | Start the new image on a restored copy of the production data. Run all contract tests, the converter dry run, and one real task. In stage 1 the restored-copy part is by hand: the contract runner cannot start from a backup | Any contract test fails |
| 5. Back up | MongoDB, Valkey, workspaces, configuration and mapping file. Confirm that the backup restores | The restore fails |
| 6. Switch | Announce, drain runs, change the image, run the smoke subset | The smoke subset fails |
| 7. Watch | Check errors, stuck approvals and token use for one day | Go to rollback |

**Rollback.** Without a database change, start the previous digest again. With one, the old version may not read the new data, so **restore the step 5 backup**. Work done after the switch is then lost. For that reason decide within one day.

**Rules.** Stable tags only, never `rc`, `latest` or `-dev`. One LibreChat version per change. The admin panel moves in its own change. Never skip step 4 because a release looks small.

**Cadence (decision O13).** The last five stable releases, v0.8.5 in April to v0.8.9 in November 2026, came 23 to 99 days apart. Look weekly, wait 14 days after a stable release, and finish within 30 days after that. A security fix that affects us skips the wait. The operator owns the decision, and automation-engineer does the work.

## 11. Trial evidence

The trial ran on one machine on 2026-12-24, separate from the running service, with LibreChat v0.8.9. The repository was not changed.

### Plumbing, with a scripted mock model

| Check | Result |
|---|---|
| Delegation, skill load, file write, script, link | Pass |
| Approval card in the browser, opened in a different session from the one that started the run | Pass |
| Approve, then continue | Pass |
| Reject | Pass. The script did not run |
| Approval for a script called inside a subagent | Pass |
| Question to the user, then continue | Pass |
| 11 specialists in parallel | Pass |
| 30 tool calls in one turn | Pass |
| Disconnect, reconnect, complete answer | Pass |
| Separate memory in two conversation branches | Pass |
| Restart while waiting for approval | Fail without Redis. Pass with Redis |
| Second user without a share | `403` |
| Second user with a share | Works, with an empty workspace of their own |
| Path traversal, absolute path, missing token, network access, write to the root filesystem | All refused |

### Real tasks, with `deepseek-v4.1-flash` and fictional data

| Task | Time | Input tokens | Output tokens | Result against an independent reference |
|---|---|---|---|---|
| Market entry review | 7 min 21 s | 497,939 | 58,515 | Break-even volumes match. Preferred the newer survey over the outdated report and said why |
| Financial diagnosis | 15 min 49 s | 2,066,087 | 142,074 | Compared ratios and cash-flow values match. Found a real inconsistency between two outputs |
| Executive report | 10 min 8 s | 1,093,479 | 53,477 | Savings and payback match. Labeled an unsupported claim. DOCX created |

### Limits of this evidence

- Each real task ran once. This shows that success is possible, not how often it happens.
- The plumbing checks used a mock model that followed a script.
- The three real tasks ran at the same time, so the times include contention.
- Scripts in the real tasks were approved automatically by a weak rule (section 6).
- The report used a date that was not in the source, and one answer had an invented link.
- Cost in money was not measured.
- The `i18n-specialist` conversion was incomplete (section 7).
- **Not tested**: PDF output, web search, uploads, bundled skill files, jobs longer than the timeout, stop of a running script, many users, any variant except co-consult, OpenCode with a real task, screen readers, mobile layout.

## 12. Gates

The owner confirmed these numbers unchanged on 2026-12-25 ([DEC-20261225-02](../decisions/DEC-20261225-02.md)). Confirming them does not show that they are met. "Tool start overhead" is still to be shown to pass before stage 2 closes (architect's S3 ruling).

| Gate | Value |
|---|---|
| Task success | At least 9 of 10 runs for each of three reference tasks per variant, with every reference number correct |
| Invented links, sources or dates | None in those runs |
| Time | Median at or below 8 minutes for the reference tasks |
| Input tokens | At least 50% below the trial figures |
| First visible activity | Within 5 seconds for 95% of messages |
| Tool start overhead | At or below 1 second for 95% of calls, measured on the host that serves users, for each row of the measurement |
| Isolation, approval and secret tests | 100% pass. One failure stops the rollout |

Ways to reduce time and tokens, in order: stop agents from reading unrelated files (section 6), shorten the instructions, return file summaries and line ranges instead of whole files, tell subagents what the PM already read, and choose a smaller model for simple specialists. Measure one change at a time.

## 13. Stages

The new service runs beside the current one on its own port, network and volumes until stage 5. Stage 5 ends with the current gateway removed.

| Stage | Work | Exit criteria | Rollback |
|---|---|---|---|
| 0. Decisions | Approve this design, record the decisions, write ADR-0118 and the stage 1 plan | Done when the documents land on `main` | None needed |
| 1. Secure base | External dependency manifest and tool gaps, workspace server, broker tool profile, read-only scripts, `run_code`, conversation folders, jobs, upload path, converter with `extends:`, authenticated database | Contract tests pass for every touch point in section 4. Update detection reports a newer stable tag. Stop cancels a container. Security review has no open high finding | Remove the new stack |
| 2. One team | co-consult with the real model, reference tasks, web search decision, second provider, tuning, theme and wording | Gates in section 12 pass. One upgrade rehearsal, from v0.8.8 to v0.8.9 or to a newer stable release | Remove the new stack |
| 3. Pilot | A few invited users, two or three more variants, group shares, limits, admin panel, voice check | Owner accepts the results. No isolation failure. Restore test passes | Users go back to the current service, which still has their teams |
| 4. Default | New teams start on LibreChat. The current service stays available. Export of team files. Admin page with plain variables. Secrets design | The owner sets the length of this stage. No missing feature blocks a user. Audit gaps closed | Point the entry address back to the current service |
| 5. Retire | Atlas and work queue on the admin page. Secrets built. Attach mode moved or ended. Then remove the web UI, wires and gateway in small changes | Every row in section 8 has reached its target. No client uses a removed route. The gateway container is gone. Backups kept as [`docs/data-handling.md`](../../services/co-workspace/docs/data-handling.md) requires | Restore the image and data backup |

**Stage 0b: repair the current UI.** The owner chose the D2 repair only (decision O5). D1 and D3 stay unrepaired.

- D2 is a small change: take the first ten turns instead of the last ten.
- D2 is repaired with the stage 1 pull request (`replayTurns` in `web/app-helpers.js`). The table in section 2 records the behavior before the repair.
- D1 needs a new column and a retention decision, because user messages are personal data.
- D3 needs a stored event log and a rule for abandoned turns. It is the largest of the three.

## 14. Accessibility and preview verification

**Accessibility** ([ADR-0065](../adr/0065-accessibility-standard.md)). Target: WCAG 2.1 AA for every user task.

- We do not control the LibreChat UI. Test it, report defects upstream, and record gaps. A gap that blocks a core task blocks stage 4.
- Areas: sign-in, team choice, composer, approval card, question card, delegation activity, download links, error states, and status announcements for long work.
- Methods: keyboard-only run, one screen reader, contrast check in light and dark themes, 200% zoom, reduced motion.
- Our own surfaces (invalid-link page, any variables page) must meet the target fully.
- Generated DOCX files need headings, table headers and a document language.

**Preview verification** ([ADR-0070](../adr/0070-ui-preview-verification.md)). Attach rendered evidence at 375 px and 1280 px wide. Cover at least: approve a script, reject a script, view code in a `run_code` approval, reload during work, and download a result. The trial viewed only a desktop width.

## 15. Tests, risks and open decisions

### Tests

| Level | Content |
|---|---|
| Unit | Path rules, hash allowlist, link signing and expiry, job ownership, converter mapping, `extends:` resolution, limits |
| Broker | The tool profile accepts only `none` networking and the listed mounts. Every other create request is refused |
| Contract | Against the pinned LibreChat: headers arrive, also from subagents; approval inside a subagent; reject; resume after restart; share a whole team; stop; only administrators and the converter create agents; ordinary users chat with PM agents only (C1 to C20 in section 8) |
| Security | Two users and two groups cannot read each other's files. A model-written script cannot run through `run_script`. A forged header without the token fails. A secret write is refused |
| Quality | Reference tasks with an independent answer key, repeated runs |

Contract tests must use a mock model, so that they run without cost. Follow the existing `tests/unit/co-workspace-*` pattern.

### Risks

| Risk | Response |
|---|---|
| LibreChat changes an interface that we use | Pin by digest, one adapter and one contract test for each touch point, no fork |
| A browser API that we use has no stability promise | Prefer the management API. Contract tests catch a change before the switch |
| A failed upgrade after a database change loses recent work | Restored-copy test, backup, one-day decision |
| LibreChat stops, or changes its license | Templates stay the source, and the tools speak MCP |
| The provider is unavailable or changes its interface | Keep the provider replaceable by configuration and test a second provider in stage 2 |
| An installer sends data to a provider without checking the conditions | The runbook lists what is sent and what to check. No default provider. The decision is the installer's ([DEC-20261226-05](../decisions/DEC-20261226-05.md)) |
| Prompt injection from uploads or search | No network in tools, visible approvals, no secrets in tools, conversation folders |
| Users approve without reading | Ask only for scripts and code. Limits still apply after approval |
| Token cost grows | Per-user balance, step limits, the token gate |
| One run starts many general workers | Step limit, Stop, per-user balance. Case C17 gives a number for a later limit |
| A later change of the configuration removes the chat rule | `chat-rules` reads its values back. The contract check runs before each upgrade and each change of this file |
| Two services run for a long time | Secrets and attach mode have a decision each (O10, O14). A date for the stage 4 decision |
| A leaked service token allows impersonation | Private network, separate keys, rotation, audit |

### Recorded decisions

The owner decided O1 to O7 on 2026-12-24: opencode-go as the provider, and the recommendation for everything else ([DEC-20261224-01](../decisions/DEC-20261224-01.md)). O1 was replaced on 2026-12-26 ([DEC-20261226-05](../decisions/DEC-20261226-05.md)). The owner confirmed O8 to O14 with the recommended defaults the same day ([DEC-20261224-03](../decisions/DEC-20261224-03.md)).

| # | Decision | Ruling |
|---|---|---|
| O1 | Model provider | The installer's choice; the project names no default ([DEC-20261226-05](../decisions/DEC-20261226-05.md)). Unchanged: send an honest user agent and the real conversation id |
| O2 | Accounts | Google sign-in for invited users, open registration off. Local accounts for those without Google |
| O3 | Approval level | Ask once per conversation for `run_script`. Always ask for `run_code` |
| O4 | Shared teams | Personal teams first. Shared teams in stage 3, with a server-side group lookup |
| O5 | Current UI | Fix D2 only |
| O6 | Web search | Workspace-side tool with an allowlist. Compare with LibreChat search in stage 2 |
| O7 | Pilot variants | co-consult, co-work and co-design. co-develop gets a separate check |
| O8 | MongoDB license (SSPL, which our policy denies) | Yes, unmodified, private and internal only. Change the policy so that an SSPL image needs a decision record, as AGPL images do. This does not cover offering the service to outside customers, which needs a legal review first |
| O9 | Message search (Meilisearch, whose license our policy denies) | Leave search out. Review the license of the exact image in stage 2 |
| O10 | Attach mode | Check use. End it if nobody uses it, otherwise move it with a new addendum |
| O11 | A small admin page for Atlas, work queue and variables, with its own administrator list | Yes |
| O12 | Drop the Anthropic and Gemini API forms | Yes, after a check of real clients |
| O13 | Upgrade cadence and owner | Weekly check, 14 days wait, 30 days to finish. The operator decides |
| O14 | Secrets must work on the new service before the old one goes | Yes |
| O15 | May ordinary users create agents? | No. They use the shared team agents. Ruled on 2026-12-26 ([DEC-20261226-01](../decisions/DEC-20261226-01.md)) |
| O16 | With whom may people chat? | Ordinary users with the PM agents only; the PM delegates. Administrators also directly. Ruled on 2026-12-26 ([DEC-20261226-02](../decisions/DEC-20261226-02.md)) |
| O17 | Agents made at run time | Yes, through one general worker for each team, with the role in the task text and no fixed limit at first. Ruled on 2026-12-26 ([DEC-20261226-03](../decisions/DEC-20261226-03.md)) |

### Still open

| Item | Rule until decided | Needed before |
|---|---|---|
| May client data go to the model provider? | Answered: the installer decides for its own installation ([DEC-20261226-05](../decisions/DEC-20261226-05.md)). The project's own tests use fictional data only | Closed |
| Which connection methods besides the OpenAI-compatible one? ([Proposal](#proposal-opt-in-connection-methods), phases B to D) | Only the OpenAI-compatible one ships | An installer needs another one |
| May ordinary users create skills? In v0.8.9 they may by default, for themselves. Sharing is off by default | Vendor default | Stage 3 |
| May ordinary users create prompts and presets? A preset holds personal instructions for a chat. Both are allowed by default. In a PM chat, the settings of the PM apply **[D]** | Vendor default | Stage 3 |
| A subagent approval card can stay hidden until a reload ([LibreChat fault](#a-subagent-approval-card-can-stay-hidden-librechat-v089)). Report it to the LibreChat project, and may the contract run reload for it and count the reload? | Users reload the page. The contract run does not work around it | Stage 2 |
| Do the link sharing values of `librechat.yaml` also apply to administrators? | `USER` only; `ADMIN` keeps the values of LibreChat | Stage 3 |
| Are the gates in section 12 right? | Answered: the owner confirmed them unchanged on 2026-12-25 ([DEC-20261225-02](../decisions/DEC-20261225-02.md)) | Closed |

## 16. ADR impact

ADR-0092 Decision 3 makes headless Hermes the session runtime. Decision 5 makes the gateway the wire surface. Decision 6 stamps the Hermes configuration for each tenant. This design replaces them for the new service.

[ADR-0118](../adr/0118-co-workspace-librechat-native-agents.md) supersedes those three decisions for the new service only. Addendum 17 (attach mode) and Addendum 18 (variables and secrets) stay in force. ADR-0092 stays valid for the current service until stage 5, and is retired with it. At that point Addendum 18 moves to the new service's own ADR. Addendum 17 moves with it, or ends by its own adoption rule. The license policy change of decision O8 amends the [external dependency standard](2026-11-07-external-deps-standard-design.md) in stage 1, PR 4.

## 17. References

Repository:

- [ADR-0092](../adr/0092-co-workspace-service.md), [ADR-0074](../adr/0074-universal-design-gate.md)
- [Architecture and UI design](2026-12-19-co-workspace-architecture-and-ui-design.md)
- [Environment variables design](2026-12-19-co-workspace-environment-variables-design.md)
- [Attachments design](2026-12-20-co-workspace-attachments-design.md)
- [Docker broker design](2026-09-30-coworkspace-docker-broker-raw-proxy-design.md)
- [Attach mode design](2026-11-01-coworkspace-attach-mode-design.md)
- [Shared teams design](2026-11-09-gw-shared-teams-design.md)
- [Tenant loop design](2026-11-08-gw-tenant-loop-and-hardening-design.md)
- [External dependency standard](2026-11-07-external-deps-standard-design.md) and [image type](2026-12-06-external-deps-image-type-design.md)

LibreChat v0.8.9 source, read on 2026-12-26 for sections 7 and 8:

- [Entry check of a chat](https://github.com/danny-avila/LibreChat/blob/v0.8.9/api/server/middleware/buildEndpointOption.js), [agent access of a chat](https://github.com/danny-avila/LibreChat/blob/v0.8.9/api/server/middleware/accessResources/canAccessAgentFromBody.js), [configuration layers](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/api/src/app/service.ts), [configuration API](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/api/src/admin/config.ts), [delegation](https://github.com/danny-avila/LibreChat/blob/v0.8.9/api/server/services/Endpoints/agents/initialize.js)
- [Role values at start](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/api/src/app/permissions.ts), [start sequence](https://github.com/danny-avila/LibreChat/blob/v0.8.9/api/server/index.js), [role records](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/data-schemas/src/methods/role.ts), [role defaults](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/data-provider/src/roles.ts), [role API](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/api/src/admin/roles.ts)
- [Agent routes](https://github.com/danny-avila/LibreChat/blob/v0.8.9/api/server/routes/agents/v1.js), [management create](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/api/src/agents/creates.ts), [sharing rules](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/api/src/middleware/share.ts)

LibreChat v0.8.9 source, read on 2026-12-26 for section 9:

- [Provider selection](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/api/src/endpoints/config/providers.ts), [model lists](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/api/src/endpoints/config/models.ts), [model check of an agent](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/api/src/agents/validation.ts), [agent start](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/api/src/agents/initialize.ts), [headers](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/api/src/utils/headers.ts), [configuration schema](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/data-provider/src/config.ts)
- Clients: [custom](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/api/src/endpoints/custom/initialize.ts), [Anthropic](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/api/src/endpoints/anthropic/initialize.ts), [OpenAI and Azure](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/api/src/endpoints/openai/initialize.ts), [Google](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/api/src/endpoints/google/initialize.ts), [AWS Bedrock](https://github.com/danny-avila/LibreChat/blob/v0.8.9/packages/api/src/endpoints/bedrock/initialize.ts)
- Vendor documentation, current version, which may differ from v0.8.9: [custom endpoint](https://www.librechat.ai/docs/configuration/librechat_yaml/object_structure/custom_endpoint), [Azure OpenAI](https://www.librechat.ai/docs/configuration/librechat_yaml/ai_endpoints/azure), [Anthropic](https://www.librechat.ai/docs/configuration/pre_configured_ai/anthropic), [AWS Bedrock](https://www.librechat.ai/docs/configuration/pre_configured_ai/bedrock). It says that a custom endpoint with `provider: anthropic` does not fetch a model list; the source of the tag does

Vendor documentation, read on 2026-12-24:

- LibreChat: [upgrading notes](https://github.com/LibreChat-AI/LibreChat/blob/main/UPGRADING.md), [MCP Apps](https://github.com/LibreChat-AI/LibreChat/blob/main/docs/mcp-apps.md), [interface settings](https://www.librechat.ai/docs/configuration/librechat_yaml/object_structure/interface), [scheduled chats](https://www.librechat.ai/docs/features/scheduled_chats), [admin panel source](https://github.com/LibreChat-AI/admin-panel), [repository](https://github.com/LibreChat-AI/LibreChat), [agents](https://www.librechat.ai/docs/features/agents), [subagents](https://www.librechat.ai/docs/features/subagents), [skills](https://www.librechat.ai/docs/features/skills), [MCP servers](https://www.librechat.ai/docs/configuration/librechat_yaml/object_structure/mcp_servers), [agents configuration and tool approval](https://www.librechat.ai/docs/configuration/librechat_yaml/object_structure/agents), [resumable streams](https://www.librechat.ai/docs/features/resumable_streams), [admin panel](https://www.librechat.ai/docs/features/admin_panel), [balance](https://www.librechat.ai/docs/configuration/librechat_yaml/object_structure/balance), [Agents API](https://www.librechat.ai/docs/features/agents_api)
- Hermes: [API server](https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server)
- Licenses: [Valkey](https://github.com/valkey-io/valkey/blob/8.1/COPYING), [Redis](https://github.com/redis/redis/blob/unstable/LICENSE.txt), [Meilisearch](https://github.com/meilisearch/meilisearch/blob/main/LICENSE)
- OpenCode: [API](https://opencode.ai/docs/api/)
