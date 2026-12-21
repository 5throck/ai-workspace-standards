---
status: implemented
---

# co-workspace Hermes gateway-chat compatibility (Hermes v1.0.4+canary)

- **Status**: implemented
- **Date**: 2026-12-21
- **Spec id**: `2026-12-21-co-workspace-hermes-gateway-chat-compat-design`
- **Scope**: `services/co-workspace` Hermes turn spawn + tenant config stamping + provider-key env mapping.
- **Reported symptom**: newly created team `gw-e921b48ec915` accepted a chat request but produced no response; gateway logs showed every turn ending `exit_code 2`, `output 0`.

## Root cause

Two incompatibilities with the pinned Hermes runtime (`HERMES_TAG=canary.20261215T065603Z-v1.0.4`):

1. **`--run-budget` is rejected in `--format stream-json` gateway-chat mode.** Hermes v1.0.4
   exits 2 immediately with `Unsupported gateway CLI options: --run-budget ... use
   agent.run_budget_seconds in config.yaml`. `co-workspace` spawned every Hermes turn with
   `--run-budget <seconds>` (`src/hermes.ts`) and never stamped `agent.run_budget_seconds`
   into the tenant `config.yaml`.
2. **Provider `opencode-go` uses a provider-specific credential env.** Hermes's built-in
   `opencode-go` provider resolves `OPENCODE_GO_API_KEY` (and `OPENCODE_ZEN_API_KEY` for
   `opencode-zen`); `resolveLlmProviderKey()` mapped every non-anthropic/gemini/zai
   provider to `OPENAI_API_KEY`. The stamped `model.api_key` was not sufficient for the
   built-in provider, so once (1) is fixed Hermes reports `No usable credentials found for
   provider 'opencode-go'. Set OPENCODE_GO_API_KEY.`

## Changes

- `services/co-workspace/src/hermes.ts`: `hermesArgs()` no longer passes `--run-budget`;
  `runBudgetSeconds` remains on the options contract and is stamped into config.
- `services/co-workspace/src/tenant.ts`: `tenantConfigYaml()` accepts
  `agentRunBudgetSeconds` and writes `agent.run_budget_seconds` alongside
  `agent.reasoning_effort`; `seedHermesHome()` receives the budget at provisioning.
- `services/co-workspace/src/chat.ts`: every turn stamp includes
  `agentRunBudgetSeconds: state.cfg.runBudgetSeconds` (also in OAuth/legacy mode, without
  provider lines).
- `services/co-workspace/src/lifecycle.ts`: tenant seeding passes `runBudgetSeconds`.
- `services/co-workspace/src/config.ts`: `resolveLlmProviderKey()` maps `opencode-go` →
  `OPENCODE_GO_API_KEY`, `opencode-zen` → `OPENCODE_ZEN_API_KEY`.
- `services/co-workspace/src/docker-broker-policy.ts`: provider-key env allowlist gains
  `OPENCODE_GO_API_KEY` and `OPENCODE_ZEN_API_KEY` (still at most one provider key per
  turn container).
- Tests updated: `tests/unit/co-workspace-jsonl.test.ts` (no `--run-budget` argv),
  `tests/unit/co-workspace-tenant.test.ts` (budget config stamp + provider key names).

## Verification

- `bun test tests/unit/co-workspace-*.test.ts` → 1340 pass, 8 skip, 0 fail.
- `cd services/co-workspace && bun run typecheck` → exit 0.
- Manual container repro against tenant `gw-e921b48ec915` copy: with
  `agent.run_budget_seconds` stamped and `OPENCODE_GO_API_KEY` injected, Hermes v1.0.4
  answered `ping` (`exit_code 0`, text returned); before the fix it exited 2 at
  `--run-budget` validation.
- `services/co-workspace/docker/rebuild.sh` rebuilt `co-workspace-gateway:latest`, passed
  the in-image SQLite gate, recreated gateway + docker-broker; `/health` is healthy and
  the live stack serves port 9030.
