# Tier-Based Model Selection for Orca-Hosted Agents — Design

- **Status**: implemented (PR-1 wrapper and library, PR-2 model gate, and PR-3 documentation, all implemented 2026-12-04; the Q3 Codex hooks-trust unattended path remains tracked in `T-20261204-004`). Owner rulings of 2026-12-04: dispatch-time catalog check applies to Claude, Codex and Antigravity alike (Q5); effort is tier-equal (Q2).
- **Date**: 2026-12-04
- **Owner**: architect (dispatched by PM)
- **Related**: `AGENTS.md` §3.6 (3-Tier Strategy), `docs/designs/2026-09-29-pm-tier-capability-floor-design.md` (a session-hosted PM tier is a capability floor), `docs/designs/2026-10-26-model-registry-platform-coverage-design.md`, `scripts/hooks/agent-model-gate.ts` (Claude Code `Agent()` gate), ADR-0102 (scalar tier declaration)
- **UI exemption**: script, hook and documentation changes only. No UI surface. Exempt per ADR-0065 and ADR-0070.
- **Secrecy rule**: this document contains no credential, client name or incident detail.

## 1. Problem

Every agent declares `tier: high|medium|low` in `agents/<name>.md`; the tier maps to a concrete model per AI development tool through the registry in `docs/workspace-schema.json` (`models.<platform>.<tier>`). The tier strategy only saves cost and protects quality if the model that actually runs matches the tier.

The enforcement that exists covers one path. `agent-model-gate.ts` is a PreToolUse hook on Claude Code's `Agent()` tool: it blocks a dispatch whose `model` is missing and names the alias to add. Under Orca the work runs through two other paths the gate cannot see:

1. **Session-hosted work.** The Orca session runs on whatever model the user selected. The PM does the work inline at that model. Per the PM capability-floor design (2026-09-29) a session-hosted PM may run above its tier, so the PM itself is not a violation. But tiered work done inline (a high-tier design, a low-tier mechanical edit) silently takes the session model instead of its tier.
2. **Orca-launched workers.** `orca agent launch`, `orca orchestration worker-start` and `orca worktree create --agent` start another agent process. They are ordinary shell commands, so the `Agent()` gate does not fire. If `--model` is omitted the worker takes Orca's default for that agent, not the tier.

Observed in practice (2026-12-03/04): a long multi-step session produced PM Gateway plan tables with tier columns, yet every step ran inline at the session model; no tiered worker was ever launched.

## 2. Verified facts

| Fact | Evidence |
|---|---|
| Orca can pin the model and effort per launch. `orca agent launch`, `orca worktree create` and `orca orchestration worker-start` all accept `--agent`, `--model <provider model id>` and `--effort <level>`; `--effort` requires `--model`. | `--help` of the three commands (Orca CLI on this host) |
| The model flag takes effect. `orca agent launch --agent claude --model claude-haiku-5-5 --surface terminal` started a session whose banner reads "Haiku 5.5 with low effort" and which answered `claude-haiku-5-5`. | probe run 2026-12-04, terminal closed afterwards |
| The model and effort flags also take effect for Codex. `orca agent launch --agent codex --model gpt-6-luna --effort low` produced a Codex session whose own record (`~/.codex/sessions/…/rollout-*.jsonl`) shows `model: gpt-6-luna`, `effort: low`. The model's self-report ("I can't verify the exact model ID") is not evidence and was not used. | probe run 2026-12-04, session record read |
| A Codex launch via Orca stops at a "Hooks need review" trust dialog (15 new or changed hooks: 9 Orca agent-status hooks and 6 legacy graft hooks, nothing unfamiliar), and Orca refuses to let an agent answer it (`agent_prompt_blocked`: a person answers). So the first launch needs one human answer; whether later launches prompt again depends on the trust choice and was not tested. | probe run 2026-12-04 |
| Orca's agent id for the Antigravity CLI is `antigravity` (`--agent agy` is rejected as unknown). Orca composes `agy --dangerously-skip-permissions --model <id> --effort <level> --prompt-interactive '<prompt>'`. | probe run 2026-12-04 |
| `agy` 1.5.23 was installed from Google's official installer (script read first; it verifies the release SHA-512, writes `~/.local/bin/agy`, runs `agy install`, and appended one PATH line to `~/.zshrc`). `agy --help` documents `--model`, `--effort low\|medium\|high\|xhigh\|max`, and `-p` (non-interactive print mode). The CLI was already signed in. | install and `agy --help`, 2026-12-04 |
| `agy models` lists only the Gemini 4 Hydrogen family on this account, with the effort in the id: `gemini-4-hydrogen-low`, `-medium`, `-high`, `-xhigh`. `agy -p … --model gemini-4-hydrogen-low` and `--model gemini-4-hydrogen --effort low` both ran and answered. `--model gemini-4-carbon` and `--model gemini-3.8-flash` (the registry's antigravity high and low tiers) are rejected: "not recognized as a known model … Available models: Gemini 4 Hydrogen (High/XHigh…)". The CLI validates `--model`, so a selection is honored or refused, but the log only says "Model resolved via default"; which model answered was not independently read back. | `agy models`, `agy -p` probes, 2026-12-04 |
| Orca-launched agents start with permission prompts bypassed (`--dangerously-skip-permissions` for Antigravity, "bypass permissions on" for Claude). | probe banners |
| `orca agent list --json` carries no model or effort field (keys: agent, state, kind, workspace, title, worktreeId, paneKey, updatedAt, lastAssistantMessage, …), so a post-hoc audit cannot read the model from it. | `orca agent list --json` |
| The tier→model mapping per platform already has a single source. | `docs/workspace-schema.json` `models` (claude, gemini, antigravity, gemini-cli, codex, hermes) |
| The existing gate only inspects `Agent()` tool calls. | `scripts/hooks/agent-model-gate.ts` v1.3.0 header |

## 3. Decision

Make the tier→model derivation a single function used by every dispatch path, and make skipping it a visible event.

### 3.1 `scripts/orca-dispatch.ts` (new, L0+L1)

```
bun scripts/orca-dispatch.ts <agent-name> --platform claude|codex|gemini|antigravity \
    [--mode launch|worker|worktree] [--worktree <selector>] [--surface terminal|chat] -- "<prompt>"
```

1. Reads `tier` from `agents/<agent-name>.md` (same reader as `agent-model-gate.ts`; scalar form, legacy per-platform block tolerated).
2. Resolves the model id from `docs/workspace-schema.json` `models.<platform>.<tier>` (the registry id, which is the provider model id Orca expects).
3. Maps tier to `--effort` through a small table kept next to the registry (proposal: high → high, medium → medium, low → low; see §9 Q2).
4. Execs the right Orca command with `--agent`, `--model`, `--effort` and the prompt.
5. Appends one JSON line to `.pipeline-state/orca-dispatch.jsonl` (agent, tier, platform, requested and used model, effort, resolution source, reason, Orca exit code, operation id), because the model cannot be read back from `orca agent list` (§2). The memory log was rejected as the sink: its blocks are guarded by the structural-integrity gate (3.88) and a raw appended line could trip it; `.pipeline-state/` is untracked.
6. Refuses (exit 2, clear message) when the agent has no tier or the platform has no mapping — never falls back to Orca's default.

**Dispatch-time availability (applies to every platform).** Before launching, the wrapper reads the platform's own catalog (`agy models`, `codex debug models`) because availability is per account (§2). Claude Code has no catalog command (`claude models` is treated as a prompt), so Claude's registry id is used and the evidence line is marked `unchecked`; a post-launch banner check is a possible follow-up. Resolution order: (1) the registry model for the tier if the catalog has it; (2) otherwise a model of a HIGHER tier, nearest first, recorded as `fallback-higher` with the reason (the tier is a capability floor, so a lower model is never substituted silently); (3) otherwise the dispatch is refused with the available list, unless `--allow-lower` was passed, which records `degraded`. The effort is tier-equal (high→high, medium→medium, low→low) and moves to the nearest supported level at or above the wish when the model lacks it.

### 3.2 `orca-model-gate.ts` (new PreToolUse hook on Bash)

Matches commands containing `orca agent launch`, `orca orchestration worker-start` or `orca worktree create` with `--agent`. If `--model` is absent the call is blocked in ask mode with the message "use `bun scripts/orca-dispatch.ts <agent> --platform …`". Calls made through the wrapper pass because the wrapper adds `--model`. The gate reuses the registry reader of `agent-model-gate.ts`; no tier or model is hard-coded.

### 3.3 PM rules (documentation, `AGENTS.md` §3.6 and the PM gateway workflow)

- Under Orca, tiered work whose tier differs from the session model is dispatched through the wrapper, not done inline. The PM plan table keeps its `tier | model | platform` columns and the model column states how it will be satisfied (`inline: session model` or `orca-dispatch`).
- Inline execution is allowed only when the session model is at or above the task's tier floor and the work is small (a single file or a single command). A below-floor session model is a warning in the plan table.
- The PM's own tier remains a capability floor (2026-09-29 design); this design does not change it.

### 3.4 Evidence instead of an `agent list` audit

Because `orca agent list` exposes no model (§2), the check "did a tiered task run on its tier" reads the wrapper's memory-log lines. An audit step (later, optional) can flag a worker launch recorded without a model. Revisit if Orca adds a model field to its agent listing.

## 4. Platform notes

- **Claude**: verified end to end (§2). Aliases and registry ids both work as `--model`; the wrapper passes the registry id.
- **Codex**: verified. `--model` and `--effort` apply (§2). The remaining obstacle is the hooks-trust dialog: it needs a person's answer once, and an unattended worker must not be launched until the hooks are trusted. The wrapper does not try to answer it (Orca forbids it); it should detect `agent_prompt_blocked` and report it instead of waiting forever (§9 Q3).
- **Antigravity**: use Orca's agent id `antigravity`, not `agy`. `agy` is installed and signed in, and `--model` / `--effort` are accepted and validated (§2). The blocker is the registry, not the launch path: the registry's antigravity tier models (`gemini-4-carbon`, `gemini-3.8-flash`) are rejected on this account, which exposes only `gemini-4-hydrogen-*`. Until the mapping question (§9 Q5) is decided the wrapper must refuse antigravity tiers whose model `agy models` does not list, instead of launching with a default.
- **Gemini CLI**: no Orca agent id was found for it; the wrapper rejects it.

## 5. Non-goals

- Changing the session model from inside the session (an agent cannot).
- Forcing the PM below or above its declared floor.
- A global ban on inline work: small tasks stay inline.
- Replacing the Claude Code `Agent()` gate; this design adds the missing Orca paths next to it.

## 6. PR plan (root, L0; the wrapper and gate are L0+L1 scripts, so the L1 copies are published by the pipeline)

1. **PR-1** (implemented): `scripts/orca-dispatch.ts` and `scripts/lib/orca-dispatch-lib.ts`, 18 unit tests (readers, catalog parsers, resolution incl. fallback and refusal, argv, and an end-to-end run against fake `agy`, `codex` and `orca`), evidence file. Verified with real launches through Orca: Claude low tier started as Haiku 5.5 with low effort; Antigravity medium tier ran through `agy`; real `agy models` / `codex debug models` dry-runs resolved as described above (Antigravity high refused, low fell up to `gemini-4-hydrogen`).
2. **PR-2** (implemented): `scripts/hooks/orca-model-gate.ts` v1.0.0 + hook registration (`.claude/settings.json` and every variant's settings via `sync-variant-settings.ts`) + unit tests. The Codex hooks-trust dialog still needs one human answer before an unattended launch; tracked in `T-20261204-004`.
3. **PR-3** (implemented): documentation (`AGENTS.md` §3.6 clause, `docs/governance/agents/pm-gateway-workflow.md` §3.1.6, `orchestration` skill guidance), and the model-registry check extension (`validate-model-registry.ts` Step 5, effort-map drift check, T-20261204-003) so the effort map cannot drift from the registry.

Each PR is verified with a real `orca agent launch` probe against a throwaway folder workspace (the probe used in §2), closed afterwards.

## 7. Acceptance

```bash
bun scripts/orca-dispatch.ts <low-tier-agent> --platform claude -- "Probe only: state your model id"   # banner shows the low-tier model
bun scripts/orca-dispatch.ts <high-tier-agent> --platform claude -- "Probe only: state your model id"  # banner shows the high-tier model
orca agent launch --agent claude --prompt "x"        # blocked by the gate: --model missing
bun scripts/orca-dispatch.ts <agent-without-tier> --platform claude -- "x"   # refuses, exit != 0
bun scripts/audit.ts
```

## 8. Risks

- A prompt passed through the wrapper must be quoted safely (no shell interpolation of untrusted text): the wrapper passes arguments as an argv array, never through a shell string.
- Extra launches cost quota: a probe per PR is acceptable; the wrapper never launches on its own.
- If Orca changes the meaning of `--model` ids, the registry ids may stop matching; the wrapper fails loudly on an Orca launch error instead of retrying with a default.

## 9. Open questions

1. **Q1**: Should the wrapper become the only sanctioned launch path (the gate blocking raw `orca … --agent` even with `--model`), or only require `--model`? Recommended: require `--model` first; tighten after one soak cycle.
2. **Q2** (decided: tier-equal effort; `--effort` overrides per dispatch): Effort mapping per tier. Observed default for the low tier on Claude is "low effort".
3. **Q3** (resolved 2026-12-04 by `docs/designs/2026-12-04-orca-codex-unattended-launch-design.md`, implemented via T-20261204-004): Codex path: the model flags are verified; the hooks-trust answer is trust-once — a person approves the "Hooks need review" dialog once in Orca's Codex tab and the choice persists keyed to the hook content until Orca's managed hooks change (§3.1 there); the wrapper detects a parked launch via `orca orchestration worker-show` (`observation.agentWait`) and exits 3 `BLOCKED_NEEDS_HUMAN` instead of waiting out the launch cap.
4. **Q4**: Should a below-floor session model produce a hard stop (not only a plan-table warning) for high-tier work such as design and security review?
5. **Q5** (decided: dispatch-time catalog check with a recorded, floor-preserving fallback, for all platforms): Antigravity tier mapping. The signed-in account is a personal Google account (OAuth `consumer`) and the model catalog is served per account (`agy` log: "CCPA routed this account to AICode; serving … FetchConfig flags"), which is the likely reason only `gemini-4-hydrogen-{low,medium,high,xhigh}` exist. Whether a business or API-key sign-in lists `gemini-4-carbon` and `gemini-3.8-flash` was not tested (needs the owner's credentials).
