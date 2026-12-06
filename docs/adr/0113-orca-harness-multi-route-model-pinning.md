---
status: Accepted
date: 2026-12-07
author: architect
owner: PM
approval: owner-approved design 2026-12-07 (design 2026-12-07-orca-multi-tool-tier-routing, §21 rulings R1-R4)
---

# ADR-0113: Orca Is a Supported Harness, Not a Surface — Tier Routes Declared in `orca_routes`, a `deepseek` Model Column, and an Explicit Unpinnable Opt-In

## Context

Orca hosts AI development tools: `orca agent launch`, `orca orchestration
worker-start` and `orca worktree create --agent` start another agent process
with `--agent`, `--model` and `--effort`. That makes Orca the path an increasing
share of tiered work actually takes, and it is invisible to the Claude Code
`Agent()` gate. The 2026-12-04 design built a wrapper (`scripts/orca-dispatch.ts`)
that resolves an agent's `tier:` through `docs/workspace-schema.json`
`models.<platform>.<tier>` and pins the model at launch. It shipped with three
logical platforms, `claude`, `codex` and `antigravity`.

By 2026-12-07 that coverage had become the limiting factor, not the pinning
mechanism. Verified on this host with `orca agent models --agent <id> --json`:

- Orca can pin a model on six agents this workspace tiers work for, but the
  wrapper reaches three. `zai` and `deepseek` are rejected as a usage error
  before any model is considered.
- The same command reports models, per-model effort levels, and — for an agent
  that cannot be pinned — a typed `capability_unsupported` error. The wrapper
  still shelled out to `agy models` and `codex debug models` and treated Claude
  as catalog-less (`unchecked`), so one platform's availability was never
  checked and two parsers re-derived effort from id suffixes.
- Antigravity's registry column names models this account's catalog does not
  list. The wrapper refused the high tier — correctly — but the refusal arrived
  as an unexplained dead end rather than a recorded decision.
- Z.AI and DeepSeek each reachable through more than one Orca agent
  (`opencode`; `zcode`; `dsh`; `opencode`), with different model id forms and,
  for `dsh`, an effort level that applies on one surface only.

Two things were missing, and only one of them is code. Every existing platform
in this workspace arrived with a decision record (ADR-0077 for Codex,
ADR-0088/ADR-0093 for Hermes), and the vocabulary they extend has its own design
(`docs/designs/2026-10-31-registry-platform-vocabulary-design.md`). Orca had a
wrapper and no decided status: nothing in the workspace's vocabulary said whether
Orca is a platform, a surface, or a launcher, so "support Orca like Hermes" had
no referent.

## Decision

1. **Orca is a harness, not a surface.** It delivers no instruction file
   (`ORCA.md` does not exist and is not read) and no skill or command mirror of
   its own; it runs the CLIs that already own those surfaces. It therefore
   stays **out** of the `CONSTITUTION.md` §11.0 eight-surface registry and gets
   no `platform_surfaces.orca` row — a row would need four `supported:false`
   entries whose evidence could only say "nothing to deliver", in a registry
   built to stop exactly that kind of empty claim. "First-class" is carried by
   the route table, the wrapper, the gate message, the operator guide and this
   record.

2. **Orca gets no `models.orca` column either.** `models.<platform>` answers
   "which model does this platform run per tier". Orca runs other platforms'
   models; a column of its own would invent an id space that no provider serves,
   and the AGENTS.md `models` distinct check would then require those invented
   ids in the tier block.

3. **A logical platform may have several routes, declared in a new top-level
   `orca_routes` block of `docs/workspace-schema.json`.** A route is
   `(route id, Orca agent id, provider, model form, effort policy)`. `models.<platform>.<tier>`
   remains the single tier mapping the validator already polices; a route only
   translates that registry id into the id its agent accepts (`registry-id` or
   `provider-prefixed`, plus an optional per-route `model_aliases`). The first
   pinnable route is the default; `--route` selects another. The block is
   declared in the schema, not in a library constant, for the same reason
   `platform_surfaces` is: it is a template-owned vocabulary that must survive
   upgrade merges and be shape-checkable.

4. **`deepseek` joins the model registry as the ninth platform** —
   `models.deepseek = { high: "deepseek-v4-pro", medium: "deepseek-flash", low: "deepseek-flash" }` —
   because the `dsh` route needs a registry column, and the medium tier must sit
   at the model a default session runs (the ADR-0102 tier-floor rule; the
   `models.zai` shape is the precedent). The `opencode` route reaches the same
   models through `model_aliases`.

5. **The catalog question is answered by Orca, not by each harness.**
   `orca agent models --agent <id> --json` is the single catalog command: one
   payload shape, real effort lists, typed errors, and workspace-aware via
   `--worktree`. `agy models` and `codex debug models` leave the dispatch path,
   and `unchecked` leaves the vocabulary — a pinnable route either has a catalog
   or fails closed.

6. **Unpinnable harnesses are supported, refused by default, and opted into
   explicitly.** `zcode` and `hermes` (`capability_unsupported`) are declared as
   routes with `pinnable: false` and an evidence string naming the command and the
   literal error, so `--platform zcode` / `--platform hermes` are valid values
   rather than usage errors. `openclaw` and `opencode2` are verified unpinnable by
   the same probe, but they stay outside the `PLATFORMS` vocabulary: no route is
   declared for them and `--platform openclaw` remains a usage error. Adding them
   is a separate decision that would also require a `models` column and a
   `platform_surfaces` row. A launch on a declared route is refused with the tier's
   intended model and the pinnable alternative named; `--allow-unpinned` launches
   without `--model`/`--effort` and records `pinnable:false`,
   `source:"unpinned"`, `model:null`. Writing the harness's own configuration is
   **rejected**: no documented setting exists to write (`zcode 0.18.3 --help`,
   `~/.zcode/cli/config.json`), and an undocumented write would be a second,
   unverifiable pinning mechanism.

7. **Effort posture is per route, and it is recorded.** Tier-equal effort
   (`high`/`medium`/`low`) is the default; a catalog without `medium` rounds
   **up** to the nearest real level (`off` below `low`, the literal `default`
   never selected); Z.AI is pinned to `fixed:high`, matching the workspace
   posture already stated in the AGENTS.md tier note, so its low- and
   medium-tier launches also run at high effort. Every dispatch records the
   requested level, the applied level, the policy and whether a substitution
   happened.

8. **Antigravity keeps its registry column and refuses unavailable tiers.** No
   effort-only substitution: the high tier asserts a model, and an effort level
   cannot stand in for one. `--allow-lower` remains the only path to a lower
   model, recorded `degraded`.

## Alternatives considered

- **Register Orca as a ninth surface** (`platform_surfaces.orca`, a ninth line
  in CONSTITUTION §11.0). Rejected: the four capability rows would all be
  `supported:false` with evidence that says "nothing is delivered", and the
  §11.0 registry would then claim a surface that has no file. The Hermes
  precedent does not transfer — Hermes reads `HERMES.md` and mirrors skills.
- **Add `models.orca`** and let the wrapper resolve tiers through it. Rejected:
  Orca has no model of its own; the column would be a copy of the other columns
  and would pollute the AGENTS.md distinct-model check.
- **Keep three routes and add flags** (`--provider`, `--harness`) to reach the
  rest. Rejected: a flag allows combinations that are invalid today
  (`--provider zai-coding-plan --platform deepseek`) and needs its own matrix;
  naming a route makes the same statement and is validated by existence.
- **Drop `--effort` silently on dsh terminal launches.** Rejected: the launch
  would report an effort it never applied. `dsh` routes default to the chat
  surface, and the operator is pointed at the terminal-capable route instead.
- **Substitute an effort level when a tier model is missing (Antigravity).**
  Rejected: it certifies a tier that did not run.
- **Write the unpinnable harness's config.** Rejected in Decision 6.
- **Two ADRs (deepseek registry entry / Orca routing).** Rejected: `deepseek`
  exists to give the dsh route a column; splitting them would leave a schema
  block with no decision behind it.

## Consequences

- **Positive**: every model family the workspace tiers for can be pinned through
  Orca from one registry, with one evidence trail that names the route, the
  provider, the catalog and the applied effort. The "usage error" and "unchecked"
  classes disappear. Unpinnable harnesses have a sanctioned, recorded path
  instead of a raw command the gate cannot see. Orca's status is now a decided
  fact rather than an assumption.
- **Cost**: `PLATFORMS` grows to nine, which pulls a mandatory
  `platform_surfaces.deepseek` row, the AGENTS.md tier-block ids, and the L1
  schema mirror in the same change — a failed gate rather than a silent gap if
  any of them is skipped. `orca_routes` is a new hand-maintained pair (L0/L1)
  under the schema-hash-parity gate. Each dispatch pays one catalog probe
  (~0.2 s, cached by Orca). Z.AI runs at high effort for every tier by decision.
- **Neutral**: the Bash gate still cannot recover an agent's tier from a raw
  command, so it stays advisory (a missing `--model` is blocked; a missing
  `--effort` only warns). Tier enforcement remains the PM dispatch rule plus the
  evidence log. `gemini` and `gemini-cli` have no Orca agent and resolve to a
  typed refusal pointing at `antigravity`.
- **Revisit**: if Orca ever delivers files of its own (hooks or agent
  definitions), Decision 1 gets a `platform_surfaces.orca` row. If a `zcode`
  release exposes a documented model setting, that route graduates to
  `pinnable: true`.

## References

- Design (authoritative, owner-approved 2026-12-07):
  `docs/designs/2026-12-07-orca-multi-tool-tier-routing-design.md`
  (spec `2026-12-07-orca-multi-tool-tier-routing-design`)
- Precedent, platform extension: ADR-0077
  (`docs/adr/0077-codex-platform-support.md`), ADR-0088
  (`docs/adr/0088-hermes-agent-platform-support.md`), ADR-0093
  (`docs/adr/0093-hermes-md-instruction-file.md`)
- Precedent, registry vocabulary: `docs/designs/2026-10-31-registry-platform-vocabulary-design.md`,
  `docs/designs/2026-10-26-model-registry-platform-coverage-design.md`
- Precedent, tier semantics: ADR-0102 (scalar tier declaration),
  `docs/designs/2026-09-29-pm-tier-capability-floor-design.md` (tier = floor),
  `docs/designs/2026-10-23-zai-tier-floor-support-design.md` (medium at the
  default session model)
- Prior art this extends: `docs/designs/2026-12-04-orca-tier-model-dispatch-design.md`
  (wrapper + gate), `docs/designs/2026-12-04-orca-codex-unattended-launch-design.md`
- Surfaces registry: `CONSTITUTION.md` §11.0 (ADR-0097)
- Routes: `docs/workspace-schema.json` `orca_routes`, `models.deepseek`,
  `platform_surfaces.platforms.deepseek`
