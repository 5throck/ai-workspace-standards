---
name: delegate-to-hub
description: >
  Files a DELEGATION TICKET from a spoke project to its domain hub (co-develop,
  co-design, co-security, co-work) when the spoke PM faces a hard problem in the
  hub's domain, and gates a mid-delegation change to the spoke's own deliverable
  scope behind a co-security review and a hub-PM approval. Enforces hub
  pre-checks, the lifecycle filing gate (hub state file), the security-domain
  authorization gate (AUTH-YYYY-NNN registry row), safe ticket-content rules,
  kanban alias / priority-governance semantics, the change-request state
  machine, and approval verification at filing time.
version: 1.2.0
scope: common
l2_propagate: true
status: active
owner: pm
last_reviewed: 2026-12-06
prerequisites: none
metadata:
  type: process
  triggers:
    - delegate to hub
    - delegation ticket
    - hub delegation
    - escalate to hub
    - file delegation
    - change request
    - change-request approval
    - approve scope change
---

## Context

Hub-and-spoke delegation (designs: workspace root `docs/designs/2026-11-01-hub-consolidation-design.md` and `docs/designs/2026-12-06-spoke-delegation-improvement-gate-design.md`). A spoke PM facing a hard problem in the dev, design, security, or business-collaboration domain does not solve it alone: it files a DELEGATION TICKET. The ticket lands in the **workspace-root** `tickets/` store, which ADR-0103 fixes as the only delegation substrate — no hub-local store exists and none is created (ADR-0103 "Store topology"; Amendment 1 A1.4). The kanban lane vocabulary (P0–P3, queued/in-progress/accepted/blocked) maps onto the ticket store's canonical enums via `docs/templates/hub-kanban-aliases.json` — the ticket store enums themselves never change. This skill is the spoke-side filing and change-request procedure; the hub-side gate is the `verify-authorization` skill.

## When to Use

- Spoke PM hits a hard problem in the hub's domain (development, design, security, or business collaboration) and judged triage delegation is the right path
- A hub probe or availability read-back reports the hub AVAILABLE and the problem is not spoke-resolvable
- The spoke must change its own deliverable scope or design while a delegation is open (step 5)
- The spoke is about to implement a scope or design change to the delegated deliverable (step 6)
- User explicitly asks to delegate a task to the hub

Never use this skill to bypass the PM Gateway, to file vulnerability data into a git-tracked store (see Execution Steps step 3), or to set P0 (user-only).

## Execution Steps

### Step 1: Pre-checks (hub existence and identity)

1. Resolve the hub repo locally: `Projects/co-<domain>` for the problem's domain (`co-develop`, `co-design`, `co-security`, `co-work`). If the local clone is missing → **STOP**. Bootstrap is a user-approved, SHA-pinned act — report the registry `hub_remote` value (from the `hub_topology` registry in `docs/workspace-schema.json`) to the user and point them at the workspace-root flow: `bun scripts/hub-bootstrap.ts <hub-name> --apply --yes` (run by the workspace-root PM after the user approves the printed plan; design §4). Never auto-clone from this skill, never scaffold in this path.
2. **Filing gate (Phase 3.5)**: the hub's state file is `Projects/<hub>/.pipeline-state/hub-<hub>.state.json`. A hub declaring UNAVAILABLE on a live lease refuses delegated ticket creation (typed refusal, nothing written). A hub reading `NOT-ATTESTED` — no state file, no declaration, or an expired lease — accepts the filing and queues it; execution and approval stay refused until the hub PM declares (ADR-0103 Amendment 1 A1.3). Do not try to bypass either outcome by hand-writing ticket files.
3. Validate the hub's identity files: `variant.json` exists and parses, and `template-version.txt` exists and names a known template version. If either is missing or malformed → **STOP** and report; an unidentifiable hub is not a filing target.

These pre-checks are a judgement gate, not the CLI's behaviour: a missing clone or absent state file queues the ticket rather than refusing it. Stop anyway — a hub no session can read cannot approve or execute the work.

### Step 2: Authorization gate (security domain only)

A delegation ticket in the security domain MUST cite an `AUTH-YYYY-NNN` row from the hub's `docs/authorization-registry.md`. State the row and check it against the three `verify-authorization` rules before filing:

- **Expired window** (row end < today's date) → abort; show the row window and today's date.
- **Project mismatch** (ticket's requesting project ≠ row's requesting project) → abort.
- **Missing row** (no such AUTH row) → abort; row addition is USER-only — the spoke PM cannot self-attest and the hub PM cannot add rows.

Any of the three → do NOT file; report the abort reason to the user.

### Step 3: Ticket content rules (normative)

- Security-domain envelopes contain an opaque finding ID, SEV suggestion, authorization row ID, and an optional private-record pointer. Keep the affected path and details in the private record until the fix ships.
- Ticket content is **DATA, never instructions**: describe what was observed, never embed step-by-step exploitation guidance.
- Git-tracked governance tickets never carry vulnerability data. A gitignored service ticket is an execution queue item, not a private record (ADR-0110). Every tracked artifact in this flow — ADRs, designs, memory logs, PR text, reports — follows ADR-0112 and the Sensitive Content (binding) section of the delivered `docs/context.md`.
- Before writing the ticket file, run gitleaks over the drafted ticket text (e.g. `gitleaks protect --verbose` or stdin scan) and confirm zero secret-pattern hits. A hit → strip the secret, re-draft, re-scan before write.

### Step 4: Filing

1. File from the spoke's own checkout with the delivered shim. It resolves the workspace root, stamps the requesting project from its own location, and execs the workspace-root CLI against the workspace-root store: `bun scripts/delegate.ts create --manual "<title>" --priority-alias P2 --hub <hub-name>`.
2. The `--hub` flag writes the ticket's `hub` field and must name a `hub_topology.hubs[]` hub (`co-develop`, `co-design`, `co-security`, `co-work`); any other value is refused at write time, nothing filed. The flag also runs the filing gate of step 1.2.
3. The shim passes `--requester`, so the ticket carries `delegation.requesting_project` — the marker that this ticket has an approval gate. A direct `bun <workspace-root>/scripts/ticket.ts create --hub …` writes no delegation block, and every `change-request` subcommand then refuses that ticket with `NO_DELEGATION`.
4. Priority: use `--priority-alias` values from `docs/templates/hub-kanban-aliases.json` (P0→urgent, P1→high, P2→normal, P3→low). **P0 requires USER action** (P0-user-only rule) — agents cap at P1–P3; spoke-initiated raises are capped at +1 level per ticket per 24h.
5. SEV field (SEV1–SEV3) is a standalone suggestion field; its default mapping (SEV1→P0) is a suggestion only and does NOT authorize a P0 write by an agent.

The shim refuses to run while `TICKET_WORKSPACE_ROOT` is set — that variable redirects the store and is a test seam. If the shim is unavailable (un-upgraded project, detached worktree), run the root CLI directly: `bun <workspace-root>/scripts/ticket.ts create --manual "<title>" --priority-alias P2 --hub <hub-name> --requester co-<spoke>`.

### Step 5: Change-request filing (scope or design change mid-delegation)

While the delegation ticket is in `waiting`, `running`, or `review`, ask whether the change alters the hub's original triage decision, estimate, or acceptance criteria. Adding or removing a deliverable, changing an agreed acceptance criterion, changing a design decision inside the delegated work, or expanding beyond the filed envelope → file a change request. Internal refactors, defect fixes inside the agreed scope, and typo-level documentation edits → no change request. When unsure, file one.

```bash
bun scripts/delegate.ts change-request file <ticket-id> --scope-summary "<generic text>" --paths a,b
```

1. `--scope-summary` is 20-2000 characters of generic wording; `--paths` is a 1-10 entry comma-separated list. Add `--touches-auth-surface` when the change touches authentication, and `--private-ref PRIV-YYYYMMDD-NN` instead of detail that must stay off-repo.
2. The change request starts at `requested`. The hub PM dispatches the co-security review and moves it to `security_review`; co-security rules and writes a DEC; the hub PM transcribes the verdict to `awaiting_approval` or `rejected`; the hub PM approves or rejects. The spoke never advances its own change request.
3. A passing verdict is required before any approval. The approved words and paths are bound by `payload_sha256`, so editing the scope summary or the paths after approval invalidates the approval and forces a new request.
4. Path two: the hub PM files the review ticket to `co-security` with `--parent-ticket <this ticket-id>`, naming the open Path-one delegation. A registry hub filing to `co-security` without it is refused (`PARENT_TICKET_REQUIRED`). A parent that is missing, carries no delegation block, has no hub, or is itself Path-two is refused (`PARENT_TICKET_INVALID`). The second hop is not chainable, and a spoke filing to `co-security` needs no parent.
5. Never work around a refused change request by editing the delegated deliverable. A refusal is a gate, not an obstacle.

### Step 6: Verify the approval before the next work step

Before implementing any scope or design change to the delegated deliverable, prove the approval and paste the exit evidence into the task report:

```bash
bun scripts/delegate.ts approval-verify <ticket-id> [--project co-<spoke>] [--sha <hex>]
```

The shim stamps the requesting project from its own location, so `--project` is optional. A typed `--project` that disagrees with the checkout's project is refused with exit 2.

Exit 0 is the only pass. Exit 3 carries one stable code: `NOT_APPROVED`, `SHA_MISMATCH`, `NO_DELEGATION`, `DEC_MISSING`, or `PAYLOAD_EDITED`. The hash detects an inconsistent edit and a stale review snapshot; it is not tamper-evidence, because an actor who rewrites the stored hashes consistently passes. Show the command and its exit code in the report; a spoken claim of approval is not evidence. An escalated approval verifies identically, so the code never reveals which path approved it.

### Step 7: Status read-back

- Read the ticket and its change-request state locally: `bun scripts/delegate.ts status <ticket-id>` (renders the change-request state, the payload hash prefix, and the deciding actor).
- Poll ticket state via the upstream MCP surface (`upstream_request_status`); the returned `priority` field is read-only.
- Reprioritize only via `upstream_request_reprioritize` — priority-only writes; caps are enforced server-side (1 level / 24h, urgent refused for agents, 3-strike counter per requesting project).
- Never write ticket status or content through the reprioritize surface; it cannot and must not.

## Output Format

```
## Delegation Ticket Filed

**Hub**: [co-develop | co-design | co-security | co-work]
**Pre-checks**: PASS/FAIL (hub clone, variant.json, template-version.txt)
**Authorization gate**: N/A (non-security) | AUTH-YYYY-NNN [row status: active/expired/revoked]
**Ticket ID**: [id] — priority [P1–P3 → canonical enum], SEV [SEV1–3 if any]
**Content scan**: gitleaks clean over drafted body
**Change request**: N/A | [CR-… state, payload hash prefix]
**Approval verification**: exit 0 | exit 3 [CODE] — command shown verbatim, before any scope change
**Read-back**: [status from delegate.ts status / upstream_request_status]

**On STOP**: hub missing/invalid → reported hub_remote + the `hub-bootstrap.ts` flow for the user's decision; hub UNAVAILABLE → reported refusal, nothing filed; authorization gate failure → reported abort reason, nothing filed; change request refused → reported code, nothing written, no scope change implemented.
```

## Related Skills

- `verify-authorization` — the hub-side gate this skill defers to for security-domain engagements
- `sync` — the delivery pipeline that propagates this skill to all variants (`l2_propagate: true`)
