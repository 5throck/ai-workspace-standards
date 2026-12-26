---
status: Accepted
date: 2026-12-24
author: architect
owner: PM
approval: owner-approved design 2026-12-24 (DEC-20261224-01); full move and external dependency directed by the owner 2026-12-24 (DEC-20261224-02)
implements:
  - docs/designs/2026-12-24-co-workspace-librechat-adoption-design.md
  - docs/designs/2026-12-24-co-workspace-librechat-stage1-plan.md
  - services/co-workspace/external-deps.json
  - services/co-workspace/src/workspace/server.ts
  - services/co-workspace/src/workspace/script-policy.ts
  - services/co-workspace/src/converter/sync.ts
  - services/co-workspace/scripts/convert-team.ts
  - services/co-workspace/docker/librechat/docker-compose.yml
  - services/co-workspace/docker/Dockerfile.tools
  - services/co-workspace/src/docker-broker-policy.ts
verified_by:
  - services/co-workspace/scripts/contract-librechat.ts
  - tests/unit/co-workspace-librechat-stack.test.ts
  - tests/unit/co-workspace-ws-mcp.test.ts
  - tests/unit/co-workspace-ws-run.test.ts
  - tests/unit/co-workspace-ws-script-policy.test.ts
  - tests/unit/co-workspace-converter-sync.test.ts
  - tests/unit/co-workspace-docker-broker-tool-profile.test.ts
  - tests/unit/co-workspace-external-deps.test.ts
---

# ADR-0118: co-workspace Runs Teams as LibreChat Agents with a Workspace Server

## Context

[ADR-0092](0092-co-workspace-service.md) made co-workspace a gateway that owns the web UI, the conversation
store, the API wires and a headless Hermes process for each turn. The conversation layer fell behind current
tools, and the coupling to the Hermes command line broke when an option changed (2026-12-21).

A local trial on 2026-12-24 ran the co-consult team on LibreChat v0.8.9 with LibreChat's own agents and a small
server for files and scripts. Delegation, approvals, resume and per-user isolation worked. Three real tasks on
fictional data completed, each run once. The
[design](../designs/2026-12-24-co-workspace-librechat-adoption-design.md) holds the evidence and its limits.

## Decision

1. **LibreChat owns the conversation.** Accounts, conversations, streaming, approvals, stop and agent execution
   run in LibreChat, including the user interface.
   LibreChat is an **external dependency**: a published image, declared with tag and digest in
   `services/co-workspace/external-deps.json` and managed by the repository's external dependency tool. We touch it only
   at the documented points listed in the design (section 4). We do not patch, rebuild or mount over its code, and we
   do not write to its database. An upgrade is a pin change that must pass the contract tests on a copy of the data.
2. **No separate agent runtime.** Teams run as LibreChat agents, subagents and skills. OpenCode is allowed only
   for a team that fails the quality gate.
3. **A workspace server gives agents their tools.** It speaks MCP, takes the user and conversation from headers
   that only LibreChat can send, and runs every script in a container without network access. It reaches Docker
   only through the existing broker.
4. **Approval shows what runs.** Team scripts are read-only and matched by content hash. Code that the model wrote
   uses a separate tool, and every call needs approval.
5. **`templates/` stays the source of a team.** A converter generates the LibreChat objects.
6. **Supersession is partial and scoped.** For the new service only, this ADR replaces ADR-0092 Decision 3
   (headless Hermes as the session runtime), Decision 5 (the gateway as the wire surface) and Decision 6 (per-tenant
   Hermes configuration). ADR-0092 stays valid for the current service until stage 5 of the design.
7. **Two addenda stay in force** for both services: ADR-0092 Addendum 17 (attach mode) and Addendum 18 (variables
   and secrets). The new service starts without either. Secrets need their own reviewed design.
8. **The current gateway goes away.** Every feature has a target: LibreChat, the workspace server, a small separate
   admin page, or removal (design section 8). The gateway is removed at stage 5, and not before each target is reached.
   Attach mode ends if nobody uses it, and moves with a new addendum otherwise (design, O10).

## Consequences

- One conversation store, one approval model and one stop path replace two of each.
- We depend more on LibreChat. The version pin, the short list of touch points and the contract tests limit that
  dependence. We accept UI limits that only a source change could lift.
- The external dependency tool needs changes first. It cannot detect a newer image version today, and it overwrites a
  recorded digest on install. MongoDB fails its license policy until the change that the owner approved (design, O8)
  lands in stage 1. The approval does not cover offering the service to outside customers, which needs a legal review.
- An upgrade that changes the database can be undone only from a backup.
- MongoDB and Valkey become services that we operate, back up and secure ([DEC-20261225-01](../decisions/DEC-20261225-01.md): Valkey in place of Redis).
- Accounts and old conversations do not move. The current service keeps only email hashes, and it never stored
  user messages.
- Two services run side by side until stage 5.
- The model provider is opencode-go. It is configuration and can be replaced. Requests send an honest user agent and
  the conversation id as the session id. Client data stays excluded until the owner decides otherwise.

## Implementation

Stage 1 code exists and is not deployed. Its ten exit criteria are met on a test stack, one with stated
limits, and stage 2 has not started: see the
[stage report](../reports/2026-12-co-workspace-librechat-stage1-report.md). The stage 1 plan is
[`docs/designs/2026-12-24-co-workspace-librechat-stage1-plan.md`](../designs/2026-12-24-co-workspace-librechat-stage1-plan.md).
Each stage adds its code and test paths to `implements:` and `verified_by:`.

## Platform Impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | None. The change is inside `services/co-workspace` | N/A |
| Antigravity (GEMINI.md) | None | N/A |
| Hermes | None as a platform surface. Only the new co-workspace runtime stops using it | N/A |
| templates/common | None. The converter reads templates and does not change them | N/A |

## Addendum 1 (2026-12-25): one direct database write

Decision 1 says that we do not write to LibreChat's database. Stage 1 has one exception:
`services/co-workspace/scripts/librechat-ops.ts`.

- **Why**: the management API binds a client to a user id and a tenant id. No vendor script or admin route of
  v0.8.9 that was inspected sets a tenant for a local account.
- **What it writes**: the password-less service account of the converter, once; and the tenant (and for the
  first administrator the role) of an account that the vendor script has just created. It matches only a local
  account without a tenant, so it cannot move or promote a placed one.
- **Limits**: it signs in as the application database user. No other file writes to the database. An upgrade
  must pass the contract check `vendor`.
- **Reads in tests**: `scripts/contract-librechat.ts` reads role and account records of its own throwaway
  stack to check results. It writes nothing.
- **End**: stage 2 re-examines it, with an identity provider or a registration path that sets the tenant.

## Addendum 2 (2026-12-26): the installer chooses the model provider

[DEC-20261226-05](../decisions/DEC-20261226-05.md) replaces the consequence that names a model provider and excludes
client data. The project names no default provider, and each installer decides which data may go to its own. The
honest user agent and the conversation id stay. Details are in section 9 of the design.
