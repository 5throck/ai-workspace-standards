# Orca Platform Integration Guide

How the workspace dispatches tiered work through Orca (`bun scripts/orca-dispatch.ts`), which
harness each logical platform reaches, and how to read the evidence each launch leaves behind.

Orca is a **host**, not a platform surface: it runs Claude, Codex, Antigravity, OpenCode, dsh and
zcode tabs, and those tabs read the instruction files they always read. Orca therefore has no
`models.orca` row and no `platform_surfaces.orca` row. Its first-class artifacts are the
`orca_routes` block in `docs/workspace-schema.json`, the wrapper, and this guide.

**Policy**: ADR-0114 · **Design**: `docs/designs/2026-12-07-orca-multi-tool-tier-routing-design.md`
· **Predecessor**: `docs/designs/2026-12-04-orca-tier-model-dispatch-design.md`

## Surface and route table

A **logical platform** is a column in `models.<platform>` in `docs/workspace-schema.json`. It is
the only tier SSOT. A **route** is one Orca launch path: an Orca agent id plus a provider, a model
form and an effort policy. A route translates a registry model id into the id the Orca agent
accepts. The route table is the `orca_routes` block in the same schema file.

| Logical platform | Routes (default first) | Orca agent | Pinnable | Model form | Effort policy |
|---|---|---|---|---|---|
| `claude` | `claude` | `claude` | yes | registry id verbatim | tier |
| `antigravity` | `antigravity` | `antigravity` | yes | registry id verbatim | tier |
| `codex` | `codex` | `codex` | yes | registry id verbatim | tier |
| `deepseek` | `dsh`, `dsh-account`, `opencode-deepseek` | `dsh`, `dsh`, `opencode` | yes | `provider/model` | tier (dsh: chat surface only) |
| `zai` | `opencode-zai`, `zcode` | `opencode`, `zcode` | yes, no | `provider/model` | `fixed:high` on `opencode-zai` |
| `zcode` | `zcode` | `zcode` | no | — | — |
| `hermes` | `hermes` | `hermes` | no | — | — |
| `gemini` | none | — | — | — | — |
| `gemini-cli` | none | — | — | — | — |

Every tier mapping stays in `models.<platform>`. Translate ids with this rule, and never invent a
column for the host:

| Route | `deepseek-v4-pro` (high) becomes | `deepseek-flash` (medium, low) becomes |
|---|---|---|
| `dsh` / `dsh-account` | `<provider>/deepseek-v4-pro` | `<provider>/deepseek-flash` |
| `opencode-deepseek` | `opencode/deepseek-v4-pro` | `opencode/deepseek-v4.1-flash` (via `model_aliases`) |
| `opencode-zai` | `zai-coding-plan/glm-5.4` | `zai-coding-plan/glm-5.3-flash` |

## Route resolution

1. `--route <route-id>` names one route. Cross-route fallback is then disabled, so a missing model
   is a refusal and not a silent switch.
2. Without `--route`, the first `pinnable: true` route for the platform wins. That is the default
   route.
3. The wrapper probes that route's catalog. If the tier model is absent and another pinnable route
   for the same platform lists it, the wrapper switches route and records
   `source: "route-fallback"` plus `routeFrom`.
4. A platform with no route exits 2 with "no Orca route is defined for this platform".

Pass `--route` only when you need a route other than the default. `--agent <route-id>` is an alias
of `--route`; the workspace agent name stays positional. When `--route` and `--agent` are both
given and differ, the wrapper exits 2.

## CLI surface

```bash
bun scripts/orca-dispatch.ts <agent-name> --platform <platform>
    [--route <route-id>] [--agent <route-id>]
    [--mode launch|worker|worktree] [--worktree <sel>] [--repo <sel>] [--name <name>]
    [--surface terminal|chat] [--effort <level>]
    [--allow-lower] [--allow-unpinned]
    [--launch-timeout-ms <ms>] [--dry-run] -- "<prompt>"
```

| Flag | Default | Rule |
|---|---|---|
| `--platform` | required | `claude`, `gemini`, `antigravity`, `gemini-cli`, `codex`, `deepseek`, `hermes`, `zai`, `zcode`. |
| `--route` | first pinnable route | Explicit route. Disables cross-route fallback. |
| `--agent` | alias of `--route` | Same value space. A disagreement with `--route` exits 2. |
| `--surface` | `terminal`, or `chat` on a chat-only route | See the dsh caveat below. |
| `--effort` | the tier's level, or the route's `fixed:` level | Rounds per the effort rule below. |
| `--allow-lower` | off | Floor escape for a missing model. Records `degraded`. |
| `--allow-unpinned` | off | Required on a `pinnable: false` route. Records `unpinned`. |
| `--dry-run` | off | Probe, resolve, print the argv, append no evidence line. |
| `--mode` | `launch` | `launch`, `worker`, `worktree`. |
| `--launch-timeout-ms` | 120000 | Existing. |

Exit codes: `0` launched or resolved, `1` Orca failed, `2` refused or usage error, `3` launched but
parked on the Codex hooks-trust dialog.

## Dry-run usage

Run a dry run before a dispatch you have not used on this host yet. It costs one catalog probe
(about 0.2 s) and launches nothing.

```bash
bun scripts/orca-dispatch.ts architect --platform claude --dry-run -- "probe"
bun scripts/orca-dispatch.ts architect --platform zai --dry-run -- "probe"
bun scripts/orca-dispatch.ts architect --platform deepseek --dry-run -- "probe"
bun scripts/orca-dispatch.ts architect --platform deepseek --mode worker --dry-run -- "probe"
```

The output line states the agent, the tier, the route, the native model id, the effort and the
resolution source, then prints the exact `orca` argv. A refusal prints one `[REFUSED]` line and
exits 2.

## Effort rule

Effort is a quality knob; the tier is a capability floor. The wrapper therefore rounds **up** to
the nearest supported level and records the pair.

- `medium` resolves to `high` on every route whose catalog has no `medium`.
- `off` ranks below `low`, so it is never selected for a tier.
- The literal value `default` is a provider label, not a level. It is filtered out before ranking.
- `--effort <level>` overrides the tier per dispatch, and an override that the catalog cannot
  express rounds the same way.

The evidence line carries both numbers: `effortRequested`, `effort`, `effortPolicy` and
`effortSubstituted`.

## Evidence log

Each dispatch appends one JSON line to `.pipeline-state/orca-dispatch.jsonl` (gitignored). Field
order is not a contract.

```json
{"at":"…","agent":"architect","tier":"high","platform":"deepseek",
 "route":"dsh","agentId":"dsh","provider":"deepseek-official",
 "catalogSource":"orca-agent-models","catalogFetchedAt":1796578168941,"pinnable":true,
 "requestedModel":"deepseek-v4-pro","model":"deepseek-official/deepseek-v4-pro",
 "effortRequested":"high","effort":"high","effortPolicy":"tier","effortSubstituted":false,
 "source":"registry","reason":null,
 "mode":"launch","surface":"chat","orcaExit":0,"operationId":"…","blocked":false,
 "evidenceKind":null,"hooksHash":"…"}
```

Read the log, not the shell history, to audit "did a tiered task run on its tier". `orca agent list
--json` carries no model field.

- `route`, `agentId` and `provider` prove which harness ran, including across two routes of the same
  platform.
- `catalogSource` and `catalogFetchedAt` prove the catalog was live or cached, and when. A line
  carries `catalogFetchedAt: null` when the agent's payload reports no `result.fetchedAt`. Read
  `null` as "the timestamp is not provable for this agent", not as "cached".
- `pinnable` separates "the wrapper pinned this model" from "Orca chose".
- `surfaceFallback` marks a chat-only route (dsh) that Orca actually launched on another surface. The
  field carries Orca's `receipt.detail`, and that same line records `effort: null` and exits 2 as
  launched-but-unverified, because the effort the tier asked for never ran.
- `source` is `registry`, `fallback-higher`, `route-fallback`, `degraded` or `unpinned`.

Older-host residual: when the launch response carries no `outcome.kind`, the wrapper cannot observe
the surface. It records the requested `surface` and the resolved `effort`, and it does not mark
`surfaceFallback`. The surface guarantee is therefore limited to hosts that report `outcome.kind`.

Backward compatibility: old and new lines coexist in one file. Treat a missing `pinnable` as
`true`, because every line written before 2026-12-07 was a pinned launch. Treat a missing `route`
as the platform name.

## Per-harness caveats

### Antigravity refuses a tier its catalog lacks

The registry maps `antigravity` to `gemini-4-carbon` (high), `gemini-4-neon` (medium) and
`gemini-4-hydrogen` (low). An account whose catalog lists fewer models gets a refusal, not a
substitute:

```
[REFUSED] <agent> (tier high, antigravity via route antigravity): gemini-4-carbon is not in this
account's catalog (orca agent models --agent antigravity). Available: gemini-4-hydrogen …
Re-run with --allow-lower to run gemini-4-hydrogen at effort high (recorded as degraded).
```

This host's Antigravity catalog lists only `gemini-4-hydrogen`. The `antigravity` route therefore
refuses **high** (`gemini-4-carbon`) and **medium** (`gemini-4-neon`) on this account, and it runs
**low** (`gemini-4-hydrogen`) without complaint. This is the designed behaviour: the registry
records intent, and the wrapper refuses a tier the catalog lacks instead of substituting.

No lower model stands in for a higher tier, and no effort level stands in for a missing model: a
`high` tier asserts a specific model, and `--effort` cannot change which model runs. `--allow-lower`
is the only way to run a lower model, and it records `source: "degraded"`.

### Z.AI runs at `fixed:high` effort on every tier

`opencode-zai` declares `effort_policy: "fixed:high"`. Low- and medium-tier Z.AI work therefore
also runs at `high` effort. The tier still selects the model (`glm-5.4` for high, `glm-5.3-flash`
for medium and low). The evidence line records `effortPolicy: "fixed:high"` plus a reason naming the
tier's own request. It records `effortSubstituted: false` for the high tier, where the request and
the policy agree, and `effortSubstituted: true` for the medium and low tiers, whose request the fixed
policy overrides. Pass `--effort <level>` when you want a cheaper single run.

### dsh applies `--effort` in chat mode only

`orca agent launch --help` documents that dsh takes `--effort` in Chat mode only. The `dsh` and
`dsh-account` routes therefore declare `effort_surface: "chat"`:

| Mode | Behaviour |
|---|---|
| `launch`, `worktree` | `--surface` defaults to `chat`. An explicit `--surface terminal` exits 2. |
| `worker` | Refused: `orca orchestration worker-start` has no `--surface` flag. |

Refusal text:

```
[REFUSED] <agent> (tier medium, deepseek via route dsh): Orca applies --effort on dsh in Chat mode
only, and a terminal-surface launch would silently drop effort high while the evidence line claimed
it. Re-run with --surface chat, or use --route opencode-deepseek (terminal surface supported).
```

The honest consequence on dsh: `medium` and `high` differ only by model
(`deepseek-flash` versus `deepseek-v4-pro`), both at effort `high`.

### `zcode` and `hermes` are unpinnable

Both reject `--model` at launch, so no flag can enforce a tier on them. The contract has three
steps:

1. **Recognized**: `--platform zcode` and `--platform hermes` are valid values, not usage errors.
2. **Refused by default**: exit 2, one line, naming the harness, the tier, the model the tier would
   use, and the pinnable alternative.
3. **Explicit opt-in**: `--allow-unpinned` launches without `--model` and without `--effort` and
   records `pinnable: false`, `source: "unpinned"`, `requestedModel` (what the tier wanted) and
   `model: null`. A stderr warning states that the tier is advisory for that launch.

Writing the harness's own configuration is not a supported mechanism: zcode exposes no model
setting in its CLI flags or its config file.

### `gemini` and `gemini-cli` have no route

Orca has no agent id `gemini`, so those two values resolve to "no Orca route" and exit 2 with a
pointer to `--platform antigravity`. Gemini models run through the `antigravity` route. An unknown
`--platform` value stays a usage error, which is a different message on purpose.

## Troubleshooting matrix

| Symptom | Cause | Action |
|---|---|---|
| `--platform must be one of …` (exit 2) | Value is outside the nine-value vocabulary. | Check the spelling against the vocabulary table. |
| `no Orca route is defined for this platform` | Orca has no `gemini` agent, so `orca_routes.platforms.gemini` is empty. | Use `--platform antigravity`. |
| `… has no orca_routes block` | The project schema predates this design. | Run `bun scripts/upgrade-project.ts` to receive the block. |
| `[REFUSED] … is not in this account's catalog` | The account does not serve the tier model. | Sign in with an account that serves it, or accept `--allow-lower`. |
| `[REFUSED] … cannot pin a model` | Route is `pinnable: false`. | Pin through a pinnable route of the same platform, or accept `--allow-unpinned`. |
| `[REFUSED] … Chat mode only` | dsh on a terminal surface or in worker mode. | Add `--surface chat`, or use `--route opencode-deepseek`. |
| `[REFUSED] unknown Orca agent` | The route names an agent this host does not have. | Compare `orca agent installed` with `orca_routes`. |
| Evidence line has `pinnable: false` | Launch was opted in through `--allow-unpinned`. | Nothing to fix. The tier was advisory for that launch. |
| Evidence line has `source: "degraded"` | `--allow-lower` ran a lower model. | Note the tier gap in the plan row or re-run on a capable account. |
| Gate returns `ask` on a raw `orca` command | The command bypassed the wrapper. | Re-run through `bun scripts/orca-dispatch.ts`. |

## Related documents

- `docs/workspace-schema.json` — `models.<platform>` (tier SSOT) and `orca_routes` (route table).
- `AGENTS.md` "Orca Tier Dispatch" (shared policy section) — the dispatch rule a PM reads.
- `docs/governance/agents/pm-gateway-workflow.md` §3.1.6 — the gateway rule and the evidence log.
- `ADR-0114` — Orca as a supported harness with multi-route model pinning.
