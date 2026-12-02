---
status: Accepted
date: 2026-12-02
author: architect
owner: PM
approval: owner auto-approval 2026-12-02
---

# ADR-0111: Gemini CLI Consumer Retirement — Antigravity Is the Primary Google Surface; Gemini Assets Stay As Is; co-abap Gains a Vendor-Path Project MCP File

## Context

On 2026-05-19 Google announced that Gemini CLI is transitioning to Antigravity CLI
(Google Developers Blog, "An important update: Transitioning Gemini CLI to Antigravity CLI").
The vendor facts, checked 2026-12-02:

- On 2026-06-18, Google AI Pro, Google AI Ultra and free Gemini Code Assist for
  individuals lost access to Gemini CLI and the Code Assist IDE extensions.
- Gemini Code Assist Standard and Enterprise keep access unchanged.
- Gemini CLI stays usable with paid Gemini API keys and Gemini Enterprise Agent
  Platform API keys. Google gives no end date for that path.
- The replacement is Antigravity CLI (command `agy`). Feature parity at launch is not
  1:1. Skills, hooks and subagents carry over; extensions become Antigravity plugins.
- The Antigravity migration and MCP pages say the CLI reads `GEMINI.md` and `AGENTS.md`,
  workspace skills from `.agents/skills/` (a project `.gemini/skills/` folder must be moved
  there), project MCP servers from `.agents/mcp_config.json`, and global MCP servers from
  `~/.gemini/config/mcp_config.json`. The server map sits under a top-level `mcpServers`
  key. It has no commands directory: `agy plugin import gemini` converts legacy commands
  to skills.

A third-party issue (not Google) claims an enterprise maintenance mode from 2027-01-31
and end of support on 2028-01-31. This ADR treats that claim as **UNVERIFIED**.

The owner's statement that Google now supports only Antigravity is **partly correct**.
Consumer access ended on 2026-06-18. The API-key path and the Code Assist
Standard/Enterprise path continue. The owner confirmed on 2026-12-02 that nobody on the
team and no fleet project uses Gemini CLI through a paid API key or Code Assist
Standard/Enterprise.

The workspace already treats Gemini CLI as "the legacy path of the Google family"
(CONSTITUTION §11.0 trailing note, ADR-0097 D1). Antigravity and Antigravity CLI are
registry rows #3 and #4. The `.gemini/` tree ships at L0, L1 and all 16 L2 variants. The
`.agents/` tree (skills mirror, `skills.json`) also ships at every layer, so Antigravity
users already get workspace skills.

The repo ships `.agents/mcp.json` (ZCode's project MCP file, still in use by the owner),
not the vendor's `.agents/mcp_config.json`. So Antigravity CLI sessions in co-abap
projects do not get the project-scoped `abap` SAP proxy server. The owner requires that
server to reach Antigravity CLI.

The design document `docs/designs/2026-12-02-gemini-cli-retirement-design.md` holds the
inventory, the vendor schema and the evidence.

## Decision

1. **Status correction (PR-A, root only).** The §11.0 trailing note in CONSTITUTION.md is
   rewritten with the owner-approved wording: consumer accounts lost Gemini CLI on
   2026-06-18; the paid API-key and Code Assist Standard/Enterprise paths continue;
   Antigravity and Antigravity CLI are the primary Google surfaces. The eight registry
   rows do not change.
2. **Gemini CLI stays a supported legacy path. Nothing is removed.** The `.gemini/` trees,
   `.gemini/commands/*.toml`, the `.gemini/skills` mirrors, the `--platform gemini` hook
   arms, `render-commands.ts`, the parity gates and the upgrade-policy rows stay.
3. **No removal phase is scheduled.** Stopping delivery of the `.gemini/` mirrors and
   deleting them are **deferred, not planned**. The owner's confirmation that no team
   member or fleet project uses Gemini CLI through the remaining paid paths makes those
   phases technically possible. The owner still wants nothing removed now. Revisit only
   when a vendor change breaks a workspace gate or the owner asks.
4. **co-abap gains a sibling `.agents/mcp_config.json` (PR-B, templates only).** The file
   holds only the `abap` server, with the same `command`/`args` as the `.mcp.json` entry,
   under `mcpServers`. It carries no `env` block, because Antigravity does not document
   environment-variable expansion and the proxy fails closed on a literal `$VAR` value.
   `.agents/mcp.json` is never renamed or removed, because ZCode reads it.
   `templates/common` and `co-architect` get no sibling: their only server is `trail`,
   which reaches Antigravity through the machine-global config, and a project copy
   would register the same server name twice with undocumented precedence.
5. **PR-A and PR-B are separate PRs** (root versus templates, CLAUDE.md §9). Hardening that
   touches root code (an upgrade-policy JSON_MERGE row and a co-abap parity-gate row with
   its root registry and test pin) is an optional follow-up, PR-C, and needs its own owner
   go-ahead.

## Consequences

- **Positive**: the registry states the vendor change accurately. Antigravity CLI users in
  co-abap projects get the SAP proxy through the vendor-documented file. No fleet project
  outside co-abap receives any change.
- **Delivery**: the new file reaches new co-abap projects through the `new-project.ts`
  variant overlay. It reaches existing co-abap projects through the upgrade TEMPLATE TREE
  SYNC pass, which claims `.agents/**` as SYNC and seeds a missing file as NEW. Until PR-C
  lands, a later template change to the file overwrites project edits (with the standard
  conflict warning) instead of merging them.
- **Cost**: the repo keeps shipping `.gemini/` mirrors that Antigravity does not read, and
  parity gates keep `.gemini` findings fatal. The co-abap `abap` server definition now
  lives on seven surfaces. Until PR-C, nothing machine-checks the seventh.
- **Gate impact**: PR-A changes no gate input. `validate-surface-registry.ts` compares only
  the eight table rows, and CONSTITUTION §11 sits outside every `COMMON-CONSTITUTION`
  block. PR-B adds a JSON file and co-abap docs and changes no script.
- **Unverified**: how Antigravity CLI resolves the relative `scripts/sap-mcp-proxy.ts`
  argument; whether the stdio child inherits the parent environment; how global and
  workspace MCP files combine; where Antigravity CLI reads hooks from; the third-party
  2027/2028 dates. PR-B acceptance therefore includes an on-device `agy` check.

## References

- Design: `docs/designs/2026-12-02-gemini-cli-retirement-design.md`
- CONSTITUTION §11.0; ADR-0097 (supported-surface registry; D5 vendor-verification rule);
  ADR-0100 (eight tools on four platform profiles); ADR-0076 (MCP delivery, JSON_MERGE)
- Vendor sources (checked 2026-12-02):
  - https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/
  - https://antigravity.google/docs/cli/gcli-migration
  - https://antigravity.google/docs/mcp
