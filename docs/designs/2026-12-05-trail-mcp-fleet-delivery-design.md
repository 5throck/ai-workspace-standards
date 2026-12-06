# Trail MCP fleet delivery

- **Status**: implemented (2026-12-07). Delivered by `67a883594` (PR #2398): Trail MCP registration across scaffold, the upgrade corrective and variant promotion, with project-specific MCP servers preserved.
- **Date:** 2026-12-05
- **Owner:** architect
- **Related:** `2026-10-31-graft-trail-migration`, ADR-0074, ADR-0076
- **UI scope:** Backend/configuration delivery only; no UI changes.

## Problem and objective

The fleet needs a usable Trail MCP registration on each supported platform. A seed in a common template alone does not deliver this contract: an upgrade corrective currently skips absent files and absent `mcpServers` containers. The migration guard also deliberately retires the old graft-era `.mcp.json` seed after `.trail/` appears. Existing projects can therefore have Trail enabled on one client and unavailable on another. Project-specific MCP registrations and edits must survive.

## Decision

1. The canonical project-scoped Trail stdio command is `trail` with argument `mcp`. Register Claude Code in `.mcp.json`, Gemini/Antigravity in `.gemini/settings.json`, and Codex in `.codex/config.toml`. Where OpenCode and `.agents/mcp.json` are supported by existing delivery contracts, preserve their existing valid Trail registrations; do not remove other servers. Do not confuse CLI availability, session hooks, graph index state, client approval, and an active MCP connection.
2. Hermes CLI and the existing upstream MCP installer use `$HERMES_HOME/config.yaml` or `~/.hermes/config.yaml` with `mcp_servers`. No project-local Hermes MCP config is established by the available evidence. Do not invent `.hermes/config.yaml` delivery. Provide a separate explicit, non-destructive machine-level Hermes registration or an actionable diagnostic; establish actual active home and preserve other entries. Never claim every project has its own Hermes registration merely because the global registration exists.
3. Define one reusable, idempotent registration transformation for JSON and TOML surfaces. Add missing Trail entries and containers without changing unrelated servers, settings, hooks, permissions, or comments when feasible. Treat invalid syntax, unsupported shape, or a non-equivalent existing Trail definition as a reviewable error; never overwrite a custom Trail command or silently treat malformed config as empty. Use safe parse/verification and atomic writes in apply mode. Preserve bytes when no change is needed.
4. Seed Trail-native registrations from the common template in new-project and L3 scaffold paths, with platform selection respected. The variant conversion and L3-to-variant pipeline must retain or reconstruct the canonical Trail registration without copying project-specific credentials or unrelated project MCP servers. Validate generated variants and all effective template overlays; variant-specific MCP entries must survive.
5. Upgrade delivery must reconcile each applicable Trail entry, including absent files and absent containers, using the same transformation. This is a new Trail-native registration, not resurrection of the old graft registration. Continue retiring `graft` entries and helper seeds. Do not regenerate a tombstoned file silently: record the conflict with an actionable explicit decision. Dry-run must plan the exact same semantic changes without writes, stash, baseline mutation or network calls. Preserve uncommitted user edits and report a conflict if reconciliation cannot be proved safe.
6. Run a one-time, narrowly scoped fleet remediation using the authoritative fleet membership helper. Snapshot pre-existing status and merge only absent Trail entries; preserve project-only configurations and all unrelated dirty content. The user has requested MCP restoration, including co-price; retain its other uncommitted changes. Log each changed surface and each refusal. Do not run full project upgrades or modify CI/CD or hook files.
7. Ensure `trail mcp` is resolvable on the target host; otherwise report an actionable prerequisite. A project config does not install the binary or build a graph. Client approval/trust remains client-controlled; report pending approval rather than claiming success.

## Platform impact

| Platform | Impact |
|---|---|
| Claude Code | Project `.mcp.json` merge and potential client approval; unrelated servers preserved. |
| Gemini / Antigravity | `.gemini/settings.json` Trail entry merged; preserve all other settings. Verify the actual supported entry point; global IDE configuration is not inferred from project config. |
| Codex | `.codex/config.toml` project registration merged; preserve TOML sections and custom settings. |
| Hermes | Actual machine-level home configuration only, verified separately; no unsupported project-local file. |
| `templates/common` and variants | Common seeds and effective variant overlays provide Trail without leaking project-specific servers. OpenCode / `.agents` remain subject to their documented contracts. |

## Implementation guidance

- Reuse and extend existing MCP config editing helpers where they enforce semantic preservation; inspect importers before changing shared helpers. Inspect `scripts/upgrade-project.ts` corrective, retired seed logic and tombstone handling, `scripts/new-project.ts`, `scripts/create-l3-scaffold.ts`, `scripts/project-to-variant.ts`, and `scripts/l3-to-variant-pipeline.ts` before choosing integration points.
- Ensure the common seed is not masked by variant-specific `.mcp.json`, platform settings, or project-to-variant overlays. Never carry arbitrary source project MCP endpoints, tokens or environment into a template.
- Keep graft retirement for genuinely graft-only content, while allowing a Trail-native entry without restoring any removed helper or graft server. Treat prior registered tombstones as explicit decisions requiring review.
- Register all changed script versions, mirror common code where required, and update documentation to describe the revised Trail-native rule. Do not alter the vendor-owned Trail session hook.

## Acceptance and verification

- Test absent config, absent server container, existing unrelated servers, existing valid Trail entry, custom Trail definition, malformed syntax, platform selection, and idempotent second execution. Prove unrelated configuration is preserved and unsupported cases fail visibly.
- Test upgrade dry-run/apply parity on scratch fixtures, including `.trail/` marker, dirty edits, an existing tombstone, and graft-to-Trail migration. Confirm dry-run has zero writes and a tombstone is never silently overridden.
- Test fresh scaffolds for Claude, Gemini/Antigravity, Codex and all-profile, including a variant overlay with its own server. Verify the Trail MCP stdio handshake against the installed binary, not merely text presence. Distinguish the Hermes machine home test and Claude approval state.
- Test project-to-variant and L3-to-variant scratch fixtures with and without source registration; ensure no source-project secrets or unrelated server entries leak into templates. Confirm resulting variants scaffold valid Trail registrations.
- Verify each fleet project across its applicable actual platform surfaces, preserve pre-run dirty changes, and report missing binary, malformed/custom config or client approval separately. Run template validation, focused tests, and root audit.

## Trade-offs

Retiring every `.mcp.json` seed is too broad for the explicitly requested Trail-native registration. Reinstating the old file wholesale risks restoring graft or overwriting project-specific MCP settings. A narrow semantic merge makes the new Trail entry explicit while preserving the original safety intent. Hermes lacks confirmed project-scoped configuration, so a machine-global registration cannot honestly be represented as a delivered project file.

## Narrow retraction of a delivery tombstone

An operator who explicitly withdraws a prior deletion decision may preview an exact project-relative path with `bun scripts/retract-delivery-tombstone.ts <project-dir> <path>` and apply it with `--apply`. This operation requires a clean delivery manifest and does not run an upgrade, stash, or modify the target file. It removes that path's tombstone and baseline, records `TOMBSTONE_CLEARED`, and leaves other manifest entries intact. A subsequent delivery treats the path as new; callers must separately review or create the desired file.

The narrow operation and the ordinary upgrade manifest writer use the same exclusive lock and compare the manifest bytes with their original snapshot before an atomic write. A stale snapshot or existing lock fails closed. If a concurrent retraction invalidates an already-running upgrade after its other file deliveries began, that upgrade exits nonzero and warns that its working tree may be partially changed. This lock coordinates these writers; it cannot prevent arbitrary external programs that do not honor the protocol from modifying the file. Tests cover previews, exact-path retraction, idempotence, symlink refusal, locking, stale snapshots, and the existing upgrade tombstone behavior.
