# Orca Multi-Tool Tier Routing — Design

- **Status**: implemented (owner-approved 2026-12-07; the four rulings in §21 are authoritative; shipped in PR #2434 — nine-value `--platform` vocabulary, `orca_routes`, `models.deepseek`, route-derived evidence lines, the `--effort` advisory, and the L1/template sweep)
- **Date**: 2026-12-07
- **Owner**: architect (dispatched by PM)
- **Related**: `docs/designs/2026-12-04-orca-tier-model-dispatch-design.md` (the implemented single-catalog dispatch this extends), `docs/designs/2026-09-29-pm-tier-capability-floor-design.md` (tier = capability floor), `docs/designs/2026-10-23-zai-tier-floor-support-design.md` (platform-extension precedent), `docs/designs/2026-10-26-model-registry-platform-coverage-design.md`, `docs/designs/2026-10-31-registry-platform-vocabulary-design.md`, ADR-0100 (platform profiles), ADR-0102 (scalar tier), ADR-0111 (Gemini CLI retirement / Antigravity primary)
- **UI exemption**: CLI, hook, schema and documentation changes only. No rendered surface. Exempt per ADR-0065 and ADR-0070 (see §19).
- **Secrecy rule**: no credential, client name or incident detail appears here.

## 1. Problem and goal

### 1.1 What the wrapper can do today

`scripts/orca-dispatch.ts` resolves an agent's `tier:` to a model through `docs/workspace-schema.json` `models.<platform>.<tier>` and launches it through Orca with `--model` / `--effort`. It knows exactly three logical platforms:

| Fact | Evidence |
|---|---|
| The route table is three entries: `claude`, `codex`, `antigravity`. | `scripts/lib/orca-dispatch-lib.ts:27-31` (`ORCA_AGENT_ID`), `:33` (`PLATFORMS`) |
| `--platform` is validated against that list. | `scripts/orca-dispatch.ts:117-119` |
| The usage string advertises the same three. | `scripts/orca-dispatch.ts:77` |
| Catalogs come from the harness CLIs: `agy models`, `codex debug models`; Claude returns `null` and is recorded `unchecked`. | `scripts/orca-dispatch.ts:157-189`, `scripts/lib/orca-dispatch-lib.ts:167-169` |
| Effort is a single global map, tier-equal. | `scripts/lib/orca-dispatch-lib.ts:36` (`EFFORT_BY_TIER`), `:37` (`EFFORT_ORDER`) |
| Effort substitution is "nearest at or above", with a note. | `scripts/lib/orca-dispatch-lib.ts:139-149` |
| A tier model missing from the catalog falls **up** by registry tier, else refuses, unless `--allow-lower` records `degraded`. | `scripts/lib/orca-dispatch-lib.ts:177-211` |
| The Bash gate only requires a non-empty `--model`. | `scripts/hooks/orca-model-gate.ts:249-256` |

### 1.2 What Orca actually supports (re-verified on this host, 2026-12-07)

Measured with `orca agent models --agent <id> --json` (exit code in parentheses; payload on stdout in every case):

| Orca agent | `--model` | Catalog | Notes |
|---|---|---|---|
| `claude` | yes | 8 models, e.g. `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-fable-5-2`; efforts `low,medium,high,xhigh,max` | `chatEfforts` adds `ultracode`; alias hints `opus`/`fable` in `description` only |
| `codex` | yes | 8, e.g. `gpt-6.2-sol`, `gpt-6.1-terra`, `gpt-6-luna`, `gpt-6-astra` | per-model `efforts` |
| `opencode` | yes | 116 `provider/model` ids incl. `zai-coding-plan/glm-5.4`, `zai-coding-plan/glm-5.3-flash`, `opencode/deepseek-v4-pro`, `opencode/deepseek-v4.1-flash`, `opencode/glm-5.3` | efforts include a literal `default` value |
| `antigravity` | yes | **one** model: `gemini-4-hydrogen`, efforts `low,medium,high,xhigh`, `defaultEffort: "high"` | no `-carbon`, no `-3.8-flash` on this account |
| `dsh` | yes | 5 ids, **array-form strings**: `["deepseek-official","deepseek-v4-flash"]`, `["deepseek-official","deepseek-flash"]` (label `DeepSeek-V4.1-Flash`), `["deepseek-official","deepseek-v4-pro"]`, plus two `deepseek-account` variants; efforts `off,low,high,max` | no `medium` effort |
| `zcode` | **no** | `ok:false`, `error.code = "capability_unsupported"` (exit 1): "Agent zcode does not support --model at launch." | the owner asked for zcode "support" |
| `hermes`, `openclaw`, `opencode2` | **no** | same `capability_unsupported` | |
| `copilot` | **no** | `ok:false`, `error.code = "model_catalog_unavailable"` | |
| `gemini` | — | `ok:false`, `error.code = "invalid_argument"`: `Unknown TUI agent "gemini"` | no Orca agent id |
| `pi` | — | out of scope | |

`orca agent launch --help` (same host) states: `--model` takes a provider model id; `--effort` requires `--model`; **DeepSeek Harness (dsh)** takes "a listed model id, `provider/model`, or bare model id and optional `--effort` **in Chat mode only**"; other agents apply both on either surface. `orca orchestration worker-start --help` has **no** `--surface` flag; `orca worktree create --help` does (`--surface chat|terminal`).

Cost of the uniform probe: `orca agent models --agent <id> --json` took 0.24 s (`opencode`), 0.22 s (`dsh`), 0.21 s (`antigravity`), 0.20 s (`zcode`, error path) wall clock. Two consecutive `antigravity` calls returned an identical `result.fetchedAt` (`1796578168941`), i.e. Orca caches the provider catalog itself.

### 1.3 Reproduced failures

Command: `bun scripts/orca-dispatch.ts architect --platform <p> --dry-run -- "probe"` (architect is `tier: high`):

| Platform | Result | Evidence |
|---|---|---|
| `claude` | resolved `claude-opus-5-5`, effort `high`, **`unchecked`** | "this platform has no model catalog command" — a real Orca catalog exists and is now ignored |
| `codex` | resolved `gpt-6.2-sol`, effort `high`, `registry` | works |
| `antigravity` | **REFUSED**: `gemini-4-carbon (tier high) is not available and no model at or above the tier is` | see §6 |
| `zai` | **usage error** exit 2: `--platform must be one of claude, codex, antigravity (got zai)` | |
| `deepseek` | **usage error** exit 2 | no registry entry and no route |

Two further gaps found by independent review and reproduced:

- `bun scripts/orca-dispatch.ts architect --platform codex --effort` — effort is tier-equal, but no catalog on the new routes has a `medium` level (`dsh`: `off,low,high,max`; `zai-coding-plan/glm-5.4`: `low,high,max,default`), and `pickEffort` currently moves `medium` to `high` while labelling it a mere "note" (`scripts/lib/orca-dispatch-lib.ts:139-149`). Undecided behaviour, not a rule.
- The `dsh` route would pass `--effort` to a **terminal** surface, where Orca ignores it, while the wrapper prints "effort high" and the evidence line claims it.

### 1.4 Goal

"Support ORCA the way HERMES is supported" is read here as three concrete outcomes:

1. **Every model family the workspace tiers for can be pinned through Orca**, from one registry, with one evidence trail.
2. **Orca is a first-class harness in the workspace's own vocabulary**: a declared route table, a documented operator guide, an advisory gate that names every route, and an ADR — not a wrapper that happens to work for three CLIs.
3. **The failure modes are typed and loud**: an unavailable tier model, an unpinnable harness, a provider that ignores effort — each produces a distinct, actionable refusal recorded in evidence.

### 1.5 Non-goals

- Changing any existing model's tier (claude/gemini/antigravity/gemini-cli/codex/hermes/zai/zcode ids stay as they are).
- `cursor` (56 models) and `pi` support; `copilot`, `openclaw`, `opencode2` beyond typed refusal.
- Attach-mode / remote-server dispatch (`--environment`, `--pairing-code`).
- Launching any agent while this design is written, and any launch as an acceptance gate for this PR.
- Fixing the adjacent stale prose at `CONSTITUTION.md:195` (it lists `gemini-4-hydrogen` as the low tier; not validator-checked). See §13.4.

## 2. Catalog source ruling (D1)

**Decision: `orca agent models --agent <id> --json --worktree <selector>` becomes the single catalog command for every route. `agy models` and `codex debug models` are removed from the dispatch path in the same PR; `parseAgyModels` / `parseCodexCatalog` are deleted with their tests.**

Reasons, each against a verified fact:

| Reason | Evidence |
|---|---|
| One payload shape covers every agent, including agents with no local CLI to interrogate (`opencode`, `dsh`) | `orca agent models --agent opencode --json` returns 116 models |
| It reports per-model **efforts**, which the `agy`/`codex` parsers had to re-derive from id suffixes and `supported_reasoning_levels` | `scripts/lib/orca-dispatch-lib.ts:83-123` vs `result.models[].efforts[].value` |
| Unpinnable agents come back as a **typed** error instead of "command not found"/"no catalog" ambiguity | `error.code` ∈ {`capability_unsupported`, `model_catalog_unavailable`, `invalid_argument`} |
| Claude stops being `unchecked` — it has a real catalog | closes `scripts/lib/orca-dispatch-lib.ts:167-169` and the reproduced failure in §1.3 |
| It reads the catalog of the workspace the agents actually run in (`--worktree`), matching `--agent launch`'s workspace resolution | `orca agent models --help` note |

Cost and caching:

- **One probe per dispatch**, ~0.2 s, plus Orca's own provider cache (identical `fetchedAt` across calls). No wrapper-side disk cache: a stale catalog causes exactly the wrong pin this design removes, and the evidence line is more valuable than 200 ms.
- Optional optimization, not part of this design: one process may probe once and resolve several dispatches. Revisit only if a batch dispatcher appears.
- **Offline / catalog unavailable**: for a `pinnable: true` route the wrapper **fails closed** — exit 2 with the Orca error code quoted, no `unchecked` fallback, no default model. `unchecked` is deleted from the `Source` union. A `pinnable: false` route never probes at all (§7).
- `result.origin` (`"probe"`) and `result.fetchedAt` are copied into evidence so a later audit can tell a live catalog from a cached one.

Six payload shapes the parser must handle (all six verified):

1. `ok:true`, plain string `models[].id` — claude, codex, antigravity.
2. `ok:true`, `provider/model` ids — opencode.
3. `ok:true`, JSON-array-string ids (`"[\"deepseek-official\",\"deepseek-v4-pro\"]"`) — dsh; the parser joins to `provider/model`.
4. `ok:false / capability_unsupported` — zcode, hermes, openclaw, opencode2.
5. `ok:false / model_catalog_unavailable` — copilot.
6. `ok:false / invalid_argument` — unknown agent id (`gemini`).

Shape 6 is a **configuration error** (the route table names an agent Orca does not know) and fails with a distinct message pointing at `orca agent installed`, not at the catalog.

## 3. Route model (D2)

**Decision: a logical platform is a registry column; a route is (Orca agent id + provider + model form + effort policy). `models.<platform>.<tier>` stays the canonical single-source tier mapping; the route table is a new top-level schema block `orca_routes`, and the library translates the registry id into a route-native id.**

Why a schema block and not a constant in the lib: the same argument that put `platform_surfaces` in the schema (`docs/workspace-schema.json:664`) — it is a vocabulary the template owns, it must survive `upgrade-project` merges, and `validate-templates.ts` can shape-check it. A constant would be a second, unreviewable copy of provider names.

### 3.1 Exact JSON shape (`docs/workspace-schema.json`, sibling of `models`)

```json
"orca_routes": {
  "description": "Logical platform -> Orca launch routes (design 2026-12-07-orca-multi-tool-tier-routing). `models.<platform>.<tier>` stays the tier SSOT; a route translates that registry id into the id the Orca agent accepts. First pinnable route is the default. `pinnable: false` requires `evidence`.",
  "version": 1,
  "platforms": {
    "claude": [
      { "route": "claude", "agent": "claude", "pinnable": true, "model_form": "registry-id" }
    ],
    "gemini": [],
    "antigravity": [
      { "route": "antigravity", "agent": "antigravity", "pinnable": true, "model_form": "registry-id" }
    ],
    "gemini-cli": [],
    "codex": [
      { "route": "codex", "agent": "codex", "pinnable": true, "model_form": "registry-id" }
    ],
    "deepseek": [
      { "route": "dsh", "agent": "dsh", "pinnable": true, "model_form": "provider-prefixed", "provider": "deepseek-official", "effort_surface": "chat", "effort_policy": "tier" },
      { "route": "dsh-account", "agent": "dsh", "pinnable": true, "model_form": "provider-prefixed", "provider": "deepseek-account", "effort_surface": "chat", "effort_policy": "tier" },
      { "route": "opencode-deepseek", "agent": "opencode", "pinnable": true, "model_form": "provider-prefixed", "provider": "opencode", "effort_policy": "tier", "model_aliases": { "deepseek-flash": "deepseek-v4.1-flash" } }
    ],
    "hermes": [
      { "route": "hermes", "agent": "hermes", "pinnable": false, "evidence": "orca agent models --agent hermes --json → capability_unsupported (2026-12-07): Agent hermes does not support --model at launch." }
    ],
    "zai": [
      { "route": "opencode-zai", "agent": "opencode", "pinnable": true, "model_form": "provider-prefixed", "provider": "zai-coding-plan", "effort_policy": "fixed:high" },
      { "route": "zcode", "agent": "zcode", "pinnable": false, "effort_policy": "tier", "evidence": "orca agent models --agent zcode --json → capability_unsupported (2026-12-07): Agent zcode does not support --model at launch. zcode 0.18.3 --help exposes no --model and ~/.zcode/cli/config.json has no model key; the harness model is chosen in the TUI." }
    ],
    "zcode": [
      { "route": "zcode", "agent": "zcode", "pinnable": false, "evidence": "same harness as zai.zcode; models.zcode mirrors models.zai (2026-10-31 registry vocabulary design §R2.4)" }
    ]
  }
}
```

Field contract (all validated by §13.2):

| Field | Required | Meaning |
|---|---|---|
| `route` | yes | Unique route id across the block; what `--route` takes. |
| `agent` | yes | Orca agent id (`orca agent installed`). Must equal a value Orca knows; shape 6 fails at dispatch, not at schema time. |
| `pinnable` | yes | `true` = Orca accepts `--model` for this agent. |
| `evidence` | when `pinnable:false` | The command and the literal error, so the matrix cannot rot into folklore (same rule as `platform_surfaces`, `scripts/validate-templates.ts:4846-4856`). |
| `model_form` | when `pinnable:true` | `registry-id` (pass the registry id verbatim) or `provider-prefixed` (`<provider>/<id>`). |
| `provider` | when `provider-prefixed` | The provider segment; validated non-empty. |
| `model_aliases` | optional | `{ "<registry-id>": "<route-native-id>" }` for ids the prefix rule does not map correctly. Keys must be ids of that platform's `models` row. |
| `effort_policy` | optional (default `tier`) | `tier` = `EFFORT_BY_TIER`; `fixed:<level>` = that level for every tier. |
| `effort_surface` | optional (default `any`) | `chat` = Orca applies `--effort` only on the chat surface (dsh). |

### 3.2 Route table summary

| Logical platform | Routes (default first) | Native ids for high / medium / low |
|---|---|---|
| `claude` | `claude` | `claude-opus-5-5` / `claude-sonnet-5-5` / `claude-haiku-5-5` (verbatim registry ids) |
| `codex` | `codex` | `gpt-6.2-sol` / `gpt-6.1-terra` / `gpt-6-luna` |
| `antigravity` | `antigravity` | `gemini-4-carbon` / `gemini-4-hydrogen` / `gemini-3.8-flash` — **refused unless the catalog lists them** (§6) |
| `zai` | `opencode-zai` (pinnable), `zcode` (unpinnable) | `zai-coding-plan/glm-5.4` / `zai-coding-plan/glm-5.3-flash` / `zai-coding-plan/glm-5.3-flash` — pure prefix, both verified present |
| `zcode` | `zcode` (unpinnable) | (resolved for display only: `glm-5.4` / `glm-5.3-flash` / `glm-5.3-flash`) |
| `deepseek` | `dsh` (pinnable), `dsh-account`, `opencode-deepseek` | `deepseek-official/deepseek-v4-pro` / `deepseek-official/deepseek-flash` / `deepseek-official/deepseek-flash`; opencode route: `opencode/deepseek-v4-pro` / `opencode/deepseek-v4.1-flash` / `opencode/deepseek-v4.1-flash` |
| `hermes` | `hermes` (unpinnable) | (display only: the claude ids) |
| `gemini`, `gemini-cli` | none | wrapper refuses: no Orca agent exists (`invalid_argument: Unknown TUI agent "gemini"`); Gemini models run through `--platform antigravity` |

Route resolution algorithm (pure, `resolveRoute`):

1. `--route <id>` given → that route only; if it is `pinnable:false` and `--allow-unpinned` is absent → refuse (§7). No cross-route fallback when the operator named a route.
2. Else first `pinnable:true` route for the platform.
3. Probe that route's catalog. If the tier id is absent and **another** `pinnable:true` route for the same platform lists it, switch to that route and record `source: "route-fallback"` + `routeFrom` (e.g. dsh down → `opencode-deepseek`). Then apply the floor rule of `scripts/lib/orca-dispatch-lib.ts:177-191` inside the chosen route.
4. No route at all → exit 2, "no Orca route for `<platform>`".

`model_aliases` is applied **after** the floor rule settles which registry id wins, so aliases never participate in tier selection.

## 4. DeepSeek registry entry (D3)

```json
"deepseek": {
  "high": "deepseek-v4-pro",
  "medium": "deepseek-flash",
  "low": "deepseek-flash"
}
```

Justification, against the verified `dsh` catalog:

- `deepseek-v4-pro` is the only "pro" id (`["deepseek-official","deepseek-v4-pro"]`, label `DeepSeek-V4-Pro (DeepSeek)`). High tier = pro.
- `deepseek-flash` is the id whose label is **`DeepSeek-V4.1-Flash (DeepSeek)`**. It is the correct medium/low id; the separately listed `deepseek-v4-flash` carries no label and cannot be tied to a version — not used.
- `medium == low == deepseek-flash` mirrors `models.zai` (`docs/workspace-schema.json` `zai.medium/low` = `glm-5.3-flash`) and the ruling of `docs/designs/2026-10-23-zai-tier-floor-support-design.md:90-95`: a medium tier must sit **at** the model a default session runs, otherwise every default session raises a below-floor warning.
- **Registry ids are the bare model ids the dsh route accepts**, per `orca agent launch --help` ("dsh takes a listed model id, `provider/model`, or bare model id"). The dsh catalog lists array form; the route's `provider` + `model_form: provider-prefixed` reconstructs `deepseek-official/deepseek-v4-pro`. ⚠️ Unverified by launch: that dsh accepts the `provider/model` string form. `--help` documents it; no agent was launched for this design (§1.5). Mitigation: the dry-run matrix (§16.3) plus one launch probe in the implementing PR.
- The `opencode` route needs one alias because the same model has a different name there: `opencode/deepseek-v4.1-flash` exists and `opencode/deepseek-flash` does not. `model_aliases: {"deepseek-flash": "deepseek-v4.1-flash"}` keeps one registry id for both routes. `opencode/deepseek-v4-pro` exists unaliased.

**Owner ruling (2026-12-07, §21 R3): confirmed as designed** — `high = deepseek-v4-pro`, `medium = low = deepseek-flash`. No alternative mapping ships.

`PLATFORMS` consequences (append as the 9th entry, matching the v2.3.0 zcode precedent, `scripts/validate-model-registry.ts:31-35`):

| Surface | Consequence | Evidence |
|---|---|---|
| `scripts/validate-model-registry.ts:108` `PLATFORMS` | 8 → 9 (`deepseek` appended) | Step 1 then requires `models.deepseek` |
| `platform_surfaces.platforms.deepseek` | **required row** — `validate-templates.ts:4834-4844` demands exact set equality with `PLATFORMS` | |
| `AGENTS.md` §3.6 distinct list | must gain `deepseek-v4-pro` (high) and `deepseek-flash` (medium, low) | prose check `scripts/validate-model-registry.ts:571-584` |
| `DEEPSEEK.md` prose target | **none** — no instruction file exists; zcode precedent ("no ZCODE.md proseTarget", `scripts/validate-model-registry.ts:31-35`) | |
| `EFFORT_BY_TIER` | **unchanged** — keys stay `high|medium|low` | Step 5 of the same validator |
| `models.deepseek` in `templates/common/docs/workspace-schema.json:36` | added verbatim (template-authoritative block, `scripts/lib/upgrade-policy.ts:1134`) | |
| README / `CONSTITUTION.md` §11.0 platform tables | **unchanged for deepseek** — those tables enumerate *delivery profiles and instruction-file surfaces* (ADR-0100), and DeepSeek ships no instruction file and no profile. Adding a row would claim a file that does not exist. | `README.md:144-153`, `CONSTITUTION.md:773-791` |

## 5. ORCA as a supported harness (D4)

**Decision: no `models.orca` row and no `platform_surfaces.orca` row. Orca's first-class artifacts are `orca_routes` (§3), the widened `--platform` vocabulary, `docs/guides/orca-platform-integration.md`, the gate message, and ADR-0114 (§14).**

Justification against both precedents, because they disagree and the difference is the point:

| Precedent | What it registered | Why it does not transfer |
|---|---|---|
| Hermes (`docs/adr/0088-hermes-agent-platform-support.md`, ADR-0093) | `models.hermes` (mirrors the claude ids) **and** `platform_surfaces.hermes` **and** `HERMES.md` + `.hermes/` | Hermes is a *surface*: it reads an instruction file and mirrors skills. A `models.hermes` column exists because "Hermes validates against the claude model ids" — it *is* a model-resolution platform. |
| ZCode (`scripts/validate-model-registry.ts:31-35`) | `models.zcode` + a `platform_surfaces.zcode` row with `skills.supported: true` + **no** prose target | ZCode loads the shared `.agents/skills` mirror, so it has a real delivery surface. |

Orca has neither property:

- **No instruction file.** Nothing named `ORCA.md` exists or is read; Orca hosts `claude`/`codex`/`antigravity`/`opencode`/`dsh`/`zcode` tabs, which read `CLAUDE.md` / `CODEX.md` / `GEMINI.md` / `AGENTS.md` as they always did. A `platform_surfaces.orca` row would need four `supported:false` rows whose `evidence` strings would have to say "nothing to deliver" — a fabricated evidence string in a registry built to prevent exactly that (`docs/workspace-schema.json` `platform_surfaces.description`).
- **No model column.** `models.<p>` answers "which model does this platform run per tier". Orca runs *other* platforms' models; `models.orca` would invent an id space, and the AGENTS.md `distinct` check would then require those invented ids in the tier block.

What "first-class" means concretely, and what each document must say:

| Document | Change | Why |
|---|---|---|
| `docs/workspace-schema.json` | new `orca_routes` block (§3.1) | the declarative SSOT |
| `AGENTS.md:129-137` "Orca Tier Dispatch" | rewrite: logical platforms = the `PLATFORMS` vocabulary; routes; `--route`; default-route rule; unpinnable rule | this is the rule PMs read |
| `templates/common/AGENTS.md:126` + 16 × `templates/co-*/AGENTS.md` | mirror (managed-block parity, `tests/unit/managed-block-parity.test.ts:178`) | |
| `HERMES.md:47` | one clause: Hermes is reachable through `--platform hermes` only as `unpinned`; pinned Hermes work runs through the Claude column | currently Hermes has a tier line but no Orca statement; it is a route now |
| `CLAUDE.md:299-301`, `GEMINI.md:183`, `CODEX.md:154` | **no tier-id change**. Add a single line to each pointing at `docs/guides/orca-platform-integration.md` | their columns are unchanged; the validator's per-platform prose check (`scripts/validate-model-registry.ts:329-347`) must keep passing byte-for-byte |
| `docs/governance/agents/pm-gateway-workflow.md:177` | replace `--platform claude|codex|antigravity` with the vocabulary + "`--route` only when you need a non-default route" | stale today |
| `README.md:144-153` + `README_ko.md:145`, `README_es.md:133`, `README_ja.md:133` | **not a platform row.** One sentence below the table: "Orca is a host that runs these CLIs; tier-pinned launches go through `bun scripts/orca-dispatch.ts` (guide: `docs/guides/orca-platform-integration.md`)." | Orca is a harness, not a 9th tool; a table row would imply an instruction file |
| `CONSTITUTION.md:773-791` §11.0 | one paragraph after the table: Orca is a **host**, not a surface — it delivers no instruction file, so it is deliberately absent from the eight-surface registry | otherwise the next reader files a bug asking why Orca is missing |
| `templates/common/docs/context.md` | one line in the platform/tooling section | the scaffolded-project orientation doc |
| `docs/guides/orca-platform-integration.md` | **new** (peer of `graft-platform-integration.md`, `trail-platform-integration.md`) | the operator guide: route table, dry-run, evidence log, per-harness caveats |

Naming note: this document says "harness" for Orca and "surface" for the eight §11.0 entries. The words are deliberately distinct so "first-class harness" is not read as "ninth surface".

## 6. Antigravity ruling (D5)

**Decision: keep `models.antigravity` as it is. The wrapper refuses a tier whose model the catalog does not list. No silent effort-only substitution. `--allow-lower` remains the only way to run a lower model, and it records `degraded`.**

Current registry: `gemini-4-carbon` (high) / `gemini-4-hydrogen` (medium) / `gemini-3.8-flash` (low). This account's catalog: `gemini-4-hydrogen` only, `efforts low|medium|high|xhigh`, `defaultEffort: high`. Reproduced: high → refusal; medium → `registry` (the base id is listed); low → falls **up** to `gemini-4-hydrogen` (higher tier, allowed) and records `fallback-higher`.

Exact refusal message (one line, stderr, exit 2):

```
[REFUSED] <agent> (tier high, antigravity via route antigravity): gemini-4-carbon is not in this account's catalog (orca agent models --agent antigravity). Available: gemini-4-hydrogen (efforts: low, medium, high, xhigh; default high). A lower model is never substituted for a higher tier, and no effort level substitutes for a missing model. Re-run with --allow-lower to run gemini-4-hydrogen at effort high (recorded as degraded in .pipeline-state/orca-dispatch.jsonl).
```

`--allow-lower` behaviour (unchanged semantics, restated so the message is true): try the lower-tier registry ids first, then the first catalog entry; the evidence line records `source: "degraded"` and the reason. On this account high-with-`--allow-lower` therefore launches `gemini-4-hydrogen` at effort `high`.

Why no effort-only substitution: the high tier asserts **Gemini 4 Carbon**; Hydrogen at `xhigh` is a different model, and Orca's `--effort` cannot change which model runs. Substituting effort would answer a model question with an effort answer, and the evidence line would certify a tier that did not run — the exact failure class the original design set out to remove (`docs/designs/2026-12-04-orca-tier-model-dispatch-design.md` §3.1 step 6, "never falls back to Orca's default"). The cheapest honest outcome is a refusal a human can act on: sign in with an account that serves Carbon (⚠️ unverified — needs the owner's credentials, unchanged from Q5 of the 2026-12-04 design), or accept `--allow-lower` knowingly.

## 7. Unpinnable agents (D6)

Verified unpinnable: `zcode`, `hermes`, `openclaw`, `opencode2` (`capability_unsupported`), `copilot` (`model_catalog_unavailable`). Orca refuses `--model` for them, so a tier **cannot** be enforced on those launches by any flag.

Only `zcode` and `hermes` become declared routes (§3.1). `openclaw`, `opencode2` and `copilot` stay outside the `PLATFORMS` vocabulary, so `--platform openclaw` remains a usage error; adding one is a separate decision that would also require a `models` column and a `platform_surfaces` row.

**Definition of support** (three tiers of it):

1. **Recognized** — the route exists in `orca_routes` with `pinnable:false` and an `evidence` string. `--platform zcode` / `--platform hermes` are valid `--platform` values, not usage errors. This alone fixes the "zai/deepseek → usage error" class for the unpinnable harnesses too.
2. **Refused by default** — exit 2, one line, typed message naming the harness, the tier, the model the tier *would* use, and the Orca error code:
   ```
   [REFUSED] <agent> (tier high, zai via route zcode): Orca cannot pin a model on zcode (capability_unsupported: "Agent zcode does not support --model at launch."). The tier would use glm-5.4. Use --route opencode-zai to pin glm-5.4, or --allow-unpinned to launch zcode on its own configured model (recorded as unpinned).
   ```
3. **Explicit opt-in** — `--allow-unpinned` launches **without** `--model` / `--effort` and records `pinnable: false`, `source: "unpinned"`, `requestedModel` (what the tier wanted), `model: null`. A loud stderr warning states the tier is advisory for this launch and the audit cannot prove which model ran.

Why the opt-in exists at all: without it, "zcode support" degrades to "zcode is refused twice for two different reasons", and an operator with a legitimate unpinnable harness has no sanctioned path — which pushes them to a raw `orca` command the gate cannot see. With it, the gap is *recorded* instead of hidden.

**Owner ruling (2026-12-07, §21 R2): approved as designed.** The three-step contract stays (recognized → refused by default → `--allow-unpinned` recorded `unpinned`), and writing the harness's own configuration remains **rejected** as a mechanism.

Checked, and unverified where checked: `zcode 0.18.3 --help` exposes no `--model` / model selection flag; `~/.zcode/cli/config.json` has no model key (top-level keys `mcp`, `toolConcurrency`, `plugins`, `skills`); `zcode doctor` reports no model. So there is no documented out-of-band way for the wrapper to write the harness's model choice. ⚠️ Unverified: whether the ZCode TUI persists a model selected interactively to disk (no settings file observed), and whether any plugin surface sets it. **Consequence: writing the harness's own config is rejected as a mechanism for this design.** If a future `zcode` release adds a documented model setting, the route graduates to `pinnable:true` and this section shrinks.

`copilot` (`model_catalog_unavailable`) is treated as unpinnable **and** unusable: catalog unavailable also means the launch would take an unknown model, so `--allow-unpinned` for a `model_catalog_unavailable` route requires the operator to see the exact Orca message. No route is declared for copilot in this design (non-goal); if one is added later it must carry `pinnable:false` plus that evidence.

## 8. Effort semantics on catalogs without `medium` (D7)

**Decision: keep "nearest at or above" and make it a rule, not a footnote. `medium` resolves to `high` on every route whose catalog lacks `medium`; `off` ranks below `low`; the literal value `default` is never selected as an effort.**

| Route | Catalog efforts | high | medium | low |
|---|---|---|---|---|
| `claude` | low,medium,high,xhigh,max | high | medium | low |
| `codex` | low…ultra | high | medium | low |
| `antigravity` | low,medium,high,xhigh | high | medium | low |
| `opencode-zai` (`glm-5.4`) | low,high,max,default | high (**policy fixed:high**) | high | high |
| `dsh` / `dsh-account` | off,low,high,max | high | **high** (no medium) | low |
| `opencode-deepseek` (`v4-pro`) | high,max,default | high | **high** | **high** (no low) |
| `opencode-deepseek` (`v4.1-flash`) | low,high,max,default | high | **high** | low |

Rationale:

- Effort is a *quality* knob, and the tier is a capability floor (`docs/designs/2026-09-29-pm-tier-capability-floor-design.md`). Rounding a medium task up costs tokens; rounding down costs quality silently. The workspace already accepts the up-rounding cost in prose: `AGENTS.md:124` states "Z.AI (zai) models take reasoning levels low/high/max (default max); workspace dispatch posture is reasoning level high for all tiers."
- `zai` is therefore expressed as an explicit `effort_policy: "fixed:high"` instead of relying on the catalog's accident of having no `medium`. That removes the difference between "we intended high" and "high happened to be nearest".

**Owner ruling (2026-12-07, §21 R1): `fixed:high` kept for `opencode-zai`.** The consequence is stated plainly and accepted: **low- and medium-tier Z.AI work also runs at `high` effort** — the tier still selects the model (`glm-5.4` for high, `glm-5.3-flash` for medium/low), but Z.AI launches never run at `low` or `medium` effort. The evidence line records `effortPolicy: "fixed:high"` on every tier, `effortSubstituted: false` on the high tier (its request and the policy agree) and `effortSubstituted: true` on the medium and low tiers (the fixed policy overrides their request), with a `reason` naming the tier's own request. `--effort <level>` remains the per-dispatch override for an operator who wants a cheaper run.
- `off` must sort below `low`, otherwise `EFFORT_ORDER.indexOf("off") === -1` makes it rank `MAX_SAFE_INTEGER` and `pickEffort` could pick "off" for a high-tier task (`scripts/lib/orca-dispatch-lib.ts:37,141-144`).
- `default` must be filtered out of the supported set before ranking: it is a provider label, not a level, and today it would win by ranking last whenever the wish is above every real level.

Evidence must carry both numbers: `effortRequested: "medium"`, `effort: "high"`, `effortPolicy: "tier"|"fixed:high"`, `effortSubstituted: true`. Pinned by tests (§16.1).

`--effort <level>` still overrides per dispatch (existing flag); an override that the catalog cannot express rounds the same way and records the same fields.

## 9. dsh applies effort only in chat mode (D8)

**Decision: the `dsh` and `dsh-account` routes declare `effort_surface: "chat"`. On those routes the wrapper defaults `--surface chat` for `--mode launch` and `--mode worktree`; an explicit `--surface terminal` is refused; `--mode worker` is refused outright.**

| Mode | dsh behaviour | Why |
|---|---|---|
| `launch` | `--surface` defaults to `chat` when not given; `--surface terminal` → exit 2 | `orca agent launch --help`: dsh takes optional `--effort` "in Chat mode only" |
| `worktree` | same (`orca worktree create --help` has `--surface chat\|terminal`) | |
| `worker` | **refused**: `orca orchestration worker-start` has no `--surface` flag, so effort cannot be applied; message points at `--route opencode-deepseek` | `orca orchestration worker-start --help` |

Exact refusal (terminal surface):

```
[REFUSED] <agent> (tier medium, deepseek via route dsh): Orca applies --effort on dsh in Chat mode only, and a terminal-surface launch would silently drop effort high while the evidence line claimed it. Re-run with --surface chat, or use --route opencode-deepseek (terminal surface supported).
```

Rejected alternatives:

- **Silently drop `--effort`** on terminal dsh: produces a launch whose recorded effort is a lie. Rejected.
- **Launch with the model and no effort, recorded as `model-only`**: honest but useless — dsh's default is `high` whatever the tier, so a low-tier task would still run at high effort with no record of intent. Rejected as a *default*; `--route opencode-deepseek` already covers "terminal surface, effort applied".
- **A third flag (`--allow-no-effort`)**: more surface than the problem. The operator has a working alternative route.

Note the honest consequence: on dsh, `medium` and `high` differ only by model (`deepseek-flash` vs `deepseek-v4-pro`), both at effort `high` (§8).

## 10. Provider selection (D9)

**Decision: providers are routes, not a flag. `--route` is the only selector; each declared route fixes one provider.**

- **dsh default = `deepseek-official`.** The `deepseek-account` ids are the same five models under a balance-based account (`label` suffix "(DeepSeek Account)"). The vendor-official path is the default because it is the one the CLI's own `login` flow provisions; the account variant is opt-in through `--route dsh-account`.
- **opencode default = the logical platform's own provider**: `zai-coding-plan` for `zai`, `opencode` for `deepseek`. Verified present: `zai-coding-plan/glm-5.4`, `zai-coding-plan/glm-5.3-flash`, `opencode/deepseek-v4-pro`, `opencode/deepseek-v4.1-flash`.
- **No `--provider` flag.** A flag would allow `--provider zai-coding-plan --platform deepseek`, which has no valid combination today and would need its own validation matrix. The route id is the validation.
- Route ids are unique **across the whole block**, not per platform, so `--route opencode-zai` is unambiguous even though two platforms share the `opencode` agent.
- If a provider's ids diverge beyond what `model_aliases` can express, the remedy is a new route with its own `provider` + aliases — not a wider flag.

## 11. CLI surface (D10)

```
bun scripts/orca-dispatch.ts <agent-name> --platform <claude|gemini|antigravity|gemini-cli|codex|deepseek|hermes|zai|zcode>
    [--route <route-id>] [--agent <route-id>]
    [--mode launch|worker|worktree] [--worktree <sel>] [--repo <sel>] [--name <name>]
    [--surface terminal|chat] [--effort <level>]
    [--allow-lower] [--allow-unpinned]
    [--launch-timeout-ms <ms>] [--dry-run] -- "<prompt>"
```

| Flag | Default | Rule |
|---|---|---|
| `--platform <p>` | required | The full `PLATFORMS` vocabulary (9). `gemini` / `gemini-cli` are accepted values that resolve to "no Orca route" and exit 2 with a pointer to `--platform antigravity` — a typed refusal, not a usage error. |
| `--route <id>` | first `pinnable:true` route for the platform | Explicit route. Disables cross-route fallback (§3.2). |
| `--agent <id>` | alias of `--route` | The owner's wording. Documented once as an alias; the workspace agent name stays positional, so `--agent` can never be confused with it. If both are given and differ → exit 2. |
| `--surface terminal\|chat` | `terminal`, except `chat` on `effort_surface: "chat"` routes | §9. |
| `--effort <level>` | `EFFORT_BY_TIER[tier]`, or the route's `fixed:` level | Existing. Rounds per §8 and records `effortRequested` ≠ `effort`. |
| `--allow-lower` | off | Existing floor escape (§6). |
| `--allow-unpinned` | off | New. Required to launch a `pinnable:false` route; records `source: "unpinned"`. |
| `--dry-run` | off | Probe the catalog, resolve the route, print the exact argv, append **no** evidence line (unchanged). |
| `--launch-timeout-ms`, `--mode`, `--worktree`, `--repo`, `--name` | unchanged | `--launch-timeout-ms` 120000; `--mode launch` |

Exit codes unchanged: `0` launched/resolved, `1` Orca failed, `2` refused/usage, `3` launched but parked on the Codex hooks-trust dialog.

Usage string (`scripts/orca-dispatch.ts:77`) becomes the block above, generated from `PLATFORMS` + the route ids so it cannot drift again. The gate's guidance message (`scripts/hooks/orca-model-gate.ts:249-256`) changes from the hardcoded three to the same generated list plus one sentence: "`--route` is only needed when the platform has several routes."

## 12. Evidence line (D11)

`.pipeline-state/orca-dispatch.jsonl` gains fields; nothing is removed and field order is not a contract.

```json
{"at":"2026-12-07T…","agent":"architect","tier":"high","platform":"deepseek",
 "route":"dsh","agentId":"dsh","provider":"deepseek-official",
 "catalogSource":"orca-agent-models","catalogFetchedAt":1796578168941,"pinnable":true,
 "requestedModel":"deepseek-v4-pro","model":"deepseek-official/deepseek-v4-pro",
 "effortRequested":"high","effort":"high","effortPolicy":"tier","effortSubstituted":false,
 "source":"registry","reason":null,
 "mode":"launch","surface":"chat","orcaExit":0,"operationId":"…","blocked":false,
 "evidenceKind":null,"hooksHash":"…"}
```

| New field | Purpose |
|---|---|
| `route`, `agentId`, `provider` | proves *which harness* ran, across two routes of the same platform |
| `catalogSource` (`orca-agent-models` \| `none`), `catalogFetchedAt` | proves the catalog was live/cached, and when |
| `pinnable` | distinguishes "pinned this model" from "Orca chose" |
| `effortRequested`, `effortPolicy`, `effortSubstituted` | makes §8 auditable instead of inferred |
| `surface` | makes §9 auditable (dsh must be `chat`) |
| `surfaceFallback` | set to Orca's `receipt.detail` when a chat-only route (dsh) actually launched on another surface; that line records `effort: null` and the command exits 2 (launched-but-unverified) |
| `source` vocabulary | gains `route-fallback` and `unpinned`; `unchecked` retires |

Older-host residual: when the launch response carries no `outcome.kind`, the wrapper cannot observe the surface. It records the requested `surface` and the resolved `effort`, and it does not mark `surfaceFallback`. The surface guarantee is therefore limited to hosts that report `outcome.kind`.

Backward compatibility: `lastTrustedHooksHash` reads only `blocked` and `hooksHash` (`scripts/lib/orca-dispatch-lib.ts:424-437`), so old and new lines coexist in one file. Old lines lack `route`/`pinnable`; an audit must treat a missing `pinnable` as `true` (every pre-2026-12-07 line was a pinned launch) and a missing `route` as the platform name. That rule is written into the guide, not into code.

## 13. Validator and documentation changes (D12)

### 13.1 `scripts/validate-model-registry.ts`

| Change | Detail |
|---|---|
| `PLATFORMS` (`:108`) | 8 → 9, `deepseek` appended |
| prose expectation | automatic: the `distinct` check (`:571-584`) now requires `deepseek-v4-pro` / `deepseek-flash` in the AGENTS.md §3.6 block and fails if absent |
| effort check | unchanged (`EFFORT_BY_TIER` keys stay the three tiers) |
| new **Step 6** `validateOrcaRoutesSchema` | pure function over `orca_routes` + `models`: every `platforms` key ∈ `PLATFORMS` and every `PLATFORMS` entry present (an explicit `[]` is legal and means "no Orca route"); route ids unique; `pinnable:false` ⇒ non-empty `evidence`; `model_form: provider-prefixed` ⇒ non-empty `provider`; every `model_aliases` key is a `models.<platform>` id; every `effort_policy` fixed value ∈ {low,medium,high,xhigh,max}; every `models.<platform>` row has exactly `high|medium|low` |
| report | `orcaRouteMismatches: ProseMismatch[]` on `ModelRegistryReport`, printed as ERROR, counted in `main()`'s `failed` |

### 13.2 `scripts/validate-templates.ts`

WS-01 Check 8 (`:4834-4844`) already enforces `platform_surfaces` set equality with `PLATFORMS`; the new `deepseek` row is what makes it pass. No code change; the same check must be extended to require an `orca_routes` block? **No** — a project schema without `orca_routes` is legal (§17.2). Absence is tolerated by the wrapper and by Step 6 (which skips when the block is absent at L2/L3 and fails only at L0 — `isWorkspaceRoot` gate), matching the `platform_surfaces` precedent that template-added blocks are merge additions (`scripts/lib/upgrade-policy.ts:648`).

### 13.3 Merge policy

`SCHEMA_TEMPLATE_AUTHORITATIVE_KEYS` (`scripts/lib/upgrade-policy.ts:1134`) += `"orca_routes"`, alongside `models` and `platform_surfaces`. Rationale: a route table is vocabulary, not project policy; a project-wins divergence would desync `models` from the routes that translate it, the same argument already recorded for `models`.

### 13.4 Documentation surfaces (complete list, each with a verdict)

| File | Verdict |
|---|---|
| `AGENTS.md:119-124` managed tier block | **change** — add `deepseek-v4-pro` / `deepseek-flash`; the validator's `distinct` check fails otherwise |
| `AGENTS.md:129-137` Orca Tier Dispatch | **change** — routes, `--route`, default-route rule, unpinnable rule, `--allow-unpinned` |
| `templates/common/AGENTS.md:122-134` + 16 × `templates/co-*/AGENTS.md` | **change** — identical block (managed-block parity, `tests/unit/managed-block-parity.test.ts:178-190`) |
| `docs/governance/agents/execution-plan-templates.md:88` | **change** — carries the same managed tier block (it is in `scripts/sync-model-registry.ts` SURFACES) |
| `docs/governance/agents/pm-gateway-workflow.md:177` | **change** — stale `--platform claude|codex|antigravity` |
| `scripts/hooks/orca-model-gate.ts:249-256` | **change** — guidance message generated from `PLATFORMS` + route ids |
| `README.md:144-153`, `README_ko.md:145`, `README_es.md:133`, `README_ja.md:133` | **change (one sentence each)** — Orca is a host, not a tool row. `*_<lang>.md` are declared translation zones (`CONSTITUTION.md:144`), so localized edits are in policy. |
| `CONSTITUTION.md:773-791` §11.0 | **change (one paragraph)** — Orca is a host, deliberately not a ninth surface |
| `CONSTITUTION.md:195` | **no change in this PR** — already stale (`gemini-4-hydrogen` listed as the low tier) and not validator-checked; file a governance ticket (§17.4) rather than widen this design |
| `templates/common/docs/context.md` | **change (one line)** — Orca route pointer |
| `HERMES.md:47` | **change (one clause)** — Hermes is `unpinned` through Orca; pinned work goes through the claude column |
| `CLAUDE.md:297-301`, `GEMINI.md:183`, `CODEX.md:154` | **no tier-id change**; one pointer line each to the new guide |
| `docs/guides/orca-platform-integration.md` | **new** |
| `docs/lifecycle/scripts/orca-dispatch.md`, `…/orca-model-gate.md`, `…/validate-model-registry.md` | **change** — version + phase-history rows (shape: `docs/lifecycle/scripts/validate-model-registry.md:6-30`) |
| `scripts/SCRIPTS.md` | **change** — registry rows for the three scripts + the new/locked versions |
| `docs/VERSION_MANIFEST.md` | **check** — scripts are not listed there today; only touch if the sweep finds a row |
| `docs/specs/registry.json` | **change** — this spec (register step) and ADR-0114's spec row |
| `templates/common/scripts/{orca-dispatch.ts,lib/orca-dispatch-lib.ts,hooks/orca-model-gate.ts,validate-model-registry.ts}` | **change** — L1 mirrors (`@l2-propagate` default for these; the 2026-12-04 design shipped them L0+L1) |
| `templates/common/docs/workspace-schema.json:36` | **change** — `models.deepseek` + `orca_routes` + `platform_surfaces.deepseek` |
| `templates/co-architect/docs/workspace-schema.json` | **change** — the one variant carrying its own registry copy (`scripts/sync-model-registry.ts:11-15`) |
| `scripts/sync-model-registry.ts` SURFACES (`:55-115`) | **change** — add `docs/guides/orca-platform-integration.md` so a future id bump sweeps the guide |

## 14. ADR (D13)

**Decision: file ADR-0114 — "Orca as a supported harness with multi-route model pinning". The number was 0113 at authoring time (`docs/adr/` ended at `0112-security-sensitive-work-off-repository.md`); it moved to 0114 at merge because `0113-fleet-repository-visibility-never-public-by-default.md` landed on main first, and `verify-adr-governance.ts` blocks duplicate ADR numbers in every mode.**

Precedent: every platform extension landed with a decision record (`docs/adr/0077-codex-platform-support.md`, `docs/adr/0088-hermes-agent-platform-support.md`, ADR-0093) and the vocabulary changes with a design + ticket (`docs/designs/2026-10-31-registry-platform-vocabulary-design.md`, `scripts/validate-model-registry.ts:31-35`).

Scope in the ADR (one decision, three consequences): Orca is a **host**, not a surface; a logical platform may have several routes including unpinnable ones; `models` stays the only tier SSOT and route translation lives in `orca_routes`. It also records the rejected alternative "add `models.orca`" and the rejected alternative "make `platform_surfaces.orca` a row" with the reasons from §5.

`deepseek` joining `PLATFORMS` is recorded **in the same ADR** as a consequence, not a second one: it exists to give the dsh route a registry column, and splitting it would leave a schema block with no decision behind it. **Owner ruling (2026-12-07, §21 R4): one ADR-0114 covering the Orca harness, the `deepseek` platform and multi-route pinning — the split is rejected, so this design creates exactly one decision record and one spec row.**

## 15. Gate scope, residual bypass, and `agent-model-gate.ts`

**What `orca-model-gate.ts` enforces today**: a non-empty `--model` on `orca agent launch`, `orca orchestration worker-start`, and `orca worktree create --agent` (`scripts/hooks/orca-model-gate.ts:207-256`). It does **not** look at `--effort`.

**Residual bypass, stated plainly**: `orca agent launch --agent claude --model claude-haiku-5-5` passes the gate, even for high-tier work; `orca agent launch --agent claude --model claude-opus-5-5` (no `--effort`) passes and takes the model's default effort. The gate cannot close this: a raw command carries no agent name, hence no tier, and `--model` alone cannot be checked against a floor.

**Decision**:

1. Gate stays `ask` on a missing `--model` (unchanged).
2. **New warn path**: when a matched raw command supplies `--model` but **no** `--effort`, the gate returns the same `ask` verdict with a second sentence: "`--effort` is absent, so the model's default effort applies; the supported tier→effort pair comes from `bun scripts/orca-dispatch.ts`." Non-blocking (`ask`, not deny) because legitimate raw launches exist and an absent effort is a weaker signal than an absent model.
3. The tier guarantee stays where it can be enforced: the PM dispatch rule (`AGENTS.md:129-137`, `docs/governance/agents/pm-gateway-workflow.md:177`) and the evidence line (§12). An audit reads the evidence log, not the shell history.
4. The guidance message lists every route and says `--route` is for non-default routes.

**`agent-model-gate.ts`: no change needed.** It derives a Claude alias from `models.claude` only (`scripts/hooks/agent-model-gate.ts:30-45`) and fires on Claude Code's `Agent()` tool, which never resolves `deepseek`/`zai` ids. One residual note for the record: if a Claude Code session is ever pointed at a non-Anthropic provider, the gate would still demand a claude-column alias — pre-existing and out of scope here.

## 16. Verification

### 16.1 Unit tests (`tests/unit/orca-dispatch.test.ts`, extended; new `tests/unit/orca-routes.test.ts`)

Catalog parsing, six shapes:

1. claude-shaped payload: plain ids, multi-level efforts, `chatEfforts` ignored.
2. opencode-shaped: 116 ids, `provider/model` preserved, literal `default` filtered out of the supported set.
3. dsh-shaped: JSON-array-string ids joined to `provider/model`; `off` present.
4. `capability_unsupported` → typed `unpinnable` result, **no** process exit inside the parser.
5. `model_catalog_unavailable` → distinct `catalog-unavailable` result.
6. `invalid_argument` → distinct `unknown-agent` result naming `orca agent installed`.
7. Malformed/empty JSON, and a catalog with zero models → fail closed, never `unchecked`.

Route resolution:

8. `--platform claude` → route `claude`, registry ids verbatim, catalog probed (no more `unchecked`).
9. `--platform zai` → default route `opencode-zai`, `zai-coding-plan/glm-5.4`, effort `high` for all three tiers (policy `fixed:high`, `effortSubstituted: false` for high, `true` for medium/low).
10. `--platform deepseek` → route `dsh`, `deepseek-official/deepseek-v4-pro` / `deepseek-official/deepseek-flash`.
11. `--platform deepseek --route opencode-deepseek` → `opencode/deepseek-v4-pro`; medium/low apply `model_aliases` → `opencode/deepseek-v4.1-flash`.
12. `--platform deepseek --route dsh-account` → `deepseek-account/…`.
13. Route fallback: dsh catalog without `deepseek-flash`, opencode route with it → `source: "route-fallback"`, `routeFrom: "dsh"`.
14. Explicit `--route` disables fallback → refusal.
15. `--platform antigravity` high → refusal message contains the model, the catalog command, the available list and the `--allow-lower` hint; with `--allow-lower` → `gemini-4-hydrogen` effort `high`, `source: "degraded"`.
16. `--platform zcode` / `--platform hermes` without `--allow-unpinned` → exit 2, message names the tier's intended model and the pinnable alternative; with it → argv has **no** `--model` and **no** `--effort`, evidence has `model: null`, `pinnable: false`, `source: "unpinned"`.
17. `--platform gemini` → exit 2 "no Orca route", message names `--platform antigravity`; `--platform bogus` stays a usage error.
18. Effort rounding pinned: dsh medium → `high` with `effortSubstituted: true`; `opencode-deepseek` low on `v4-pro` → `high`; `off` never selected for any tier.
19. dsh + `--surface terminal` → exit 2; dsh + `--mode worker` → exit 2; dsh launch default surface is `chat`.
20. `--effort max` override on a route whose catalog lacks `max` → nearest supported, recorded.
21. `--route` and `--agent` disagreeing → exit 2; agreeing → one route.
22. Evidence line shape: all §12 fields present, `hooksHash` still 64 hex, old-format lines still tolerated by `lastTrustedHooksHash`.

Validator tests (`tests/unit/validate-model-registry-orca-routes.test.ts`):

23. `PLATFORMS` contains `deepseek`; `models.deepseek` has exactly the three tiers.
24. Missing `orca_routes` block at L0 → FAIL; absent at L2/L3 → skipped with the same visibility rule as other template-added blocks.
25. Structurally invalid routes (duplicate id, `pinnable:false` without evidence, `provider-prefixed` without provider, alias key that is not a registry id, `fixed:` value out of range, platform set mismatch) → one FAIL each.
26. The AGENTS.md `distinct` failure is reproducible: remove `deepseek-flash` from the block → FAIL naming both missing ids.

### 16.2 Existing tests to update (they pin today's shape)

| Test | Why it breaks / must change |
|---|---|
| `tests/unit/managed-block-parity.test.ts:156-176` | asserts the AGENTS.md tier list's contents ("4 model families"); add the two deepseek ids and the parity rerun across 16 variants |
| `tests/unit/managed-block-parity.test.ts:178-190` | 16 × `templates/co-*/AGENTS.md` must be edited in the same PR or parity fails |
| `tests/unit/orca-dispatch.test.ts:362-365` | `--platform gemini` still exits 2, but for a new reason — assert the message; add the new-platform cases |
| `tests/unit/validate-model-registry-tier-coverage.test.ts:9,58` | fixture `MODELS` is a local 8-platform map (header comment says "8 platforms"); it keeps passing but must gain `deepseek` to stay representative |
| `tests/unit/orca-model-gate.test.ts:21-22,111` | asserts only `--model` / `orca-dispatch.ts` substrings — passes; add the new `--effort`-warn case |
| `tests/unit/platforms.test.ts` | **unaffected** — pins `lib/platforms.ts` delivery constants, and `deepseek` ships no delivery profile |

### 16.3 Dry-run smoke matrix (no launches; runs in CI as a shell script with a stubbed `orca`)

| # | Command | Expected |
|---|---|---|
| 1 | `bun scripts/orca-dispatch.ts architect --platform claude --dry-run -- "probe"` | resolves `claude-opus-5-5`, `registry` (not `unchecked`) |
| 2 | `… --platform codex --dry-run` | `gpt-6.2-sol`, `registry` |
| 3 | `… --platform antigravity --dry-run` | REFUSED (exit 2), message per §6 |
| 4 | `… --platform antigravity --allow-lower --dry-run` | `gemini-4-hydrogen`, `degraded` |
| 5 | `… --platform zai --dry-run` | route `opencode-zai`, `zai-coding-plan/glm-5.4`, effort `high` |
| 6 | `… --platform zai --route zcode --dry-run` | REFUSED, message per §7 |
| 7 | `… --platform zai --route zcode --allow-unpinned --dry-run` | argv without `--model`, `unpinned` |
| 8 | `… --platform deepseek --dry-run` | route `dsh`, `deepseek-official/deepseek-v4-pro`, surface `chat` |
| 9 | `… --platform deepseek --route opencode-deepseek --dry-run` | `opencode/deepseek-v4-pro`, surface `terminal` |
| 10 | `… --platform deepseek --route dsh --surface terminal --dry-run` | REFUSED per §9 |
| 11 | `… --platform deepseek --mode worker --dry-run` | REFUSED per §9 |
| 12 | `… --platform gemini --dry-run` | REFUSED "no Orca route" |
| 13 | `… --platform hermes --allow-unpinned --dry-run` | `unpinned`, intended model `claude-opus-5-5` |
| 14 | `orca agent launch --agent claude --prompt x` (gate) | `ask`, message lists all 9 platforms + route ids |
| 15 | `orca agent launch --agent claude --model claude-opus-5-5 --prompt x` (gate) | `ask` with the new effort-warning sentence |
| 16 | `bun scripts/validate-model-registry.ts` | exits 1 before the doc/schema edits, 0 after |
| 17 | `bun scripts/validate-templates.ts` | 0 (plaintext parity + platform_surfaces set) |
| 18 | `bun scripts/audit.ts` | 0 |

Real launches are **not** part of this design (§1.5). The implementing PR runs one probe per pinnable route (`claude`, `codex`, `antigravity-medium`, `zai`, `deepseek-dsh` in chat surface) against a throwaway folder workspace and closes it, as the 2026-12-04 design did.

## 17. Rollout and compatibility

### 17.1 Order

1. **L0**: schema (`models.deepseek`, `orca_routes`, `platform_surfaces.deepseek`), lib, wrapper, gate, validator + Step 6, `upgrade-policy` key, tests.
2. **Docs (same PR)**: `AGENTS.md` block + section, `execution-plan-templates.md`, `pm-gateway-workflow.md`, `HERMES.md`, three platform docs' pointer line, four READMEs, `CONSTITUTION.md` §11.0 paragraph, `templates/common/docs/context.md`, new guide, lifecycle records, `SCRIPTS.md`.
3. **L1**: `templates/common/` mirrors of the four scripts + schema + `AGENTS.md` + `context.md`; then the 16 × `templates/co-*/AGENTS.md` managed block and `templates/co-architect/docs/workspace-schema.json`.
4. **Fleet**: nothing forced. Projects receive the wrapper/schema at their next `upgrade-project`; §17.2 keeps them working until then.

### 17.2 Old schemas, new wrapper (the compatibility rule)

`orca_routes` absent (any project that has not upgraded):

- `claude`, `codex`, `antigravity` → synthesized as `registry-id` routes with `agent === platform`, which is exactly today's behaviour. No table needed, so no duplicated vocabulary.
- `zai`, `deepseek`, `zcode`, `hermes` → exit 2: "this workspace's `docs/workspace-schema.json` has no `orca_routes` block; run `bun scripts/upgrade-project.ts` to receive it". Refusing is correct: without routes there is no provider mapping, and guessing `zai-coding-plan` would hardcode a provider in code.
- A project that overrides `models` but not `orca_routes` gets template-authoritative routes (`SCHEMA_TEMPLATE_AUTHORITATIVE_KEYS`) and a `TEMPLATE_DELTA` log row if it diverged — the existing merge contract.

### 17.3 Evidence lines

Old lines stay readable: new fields are additive, `lastTrustedHooksHash` reads two keys only (§12), and the two new `source` values (`route-fallback`, `unpinned`) are strings in an open field. A reader that switches on `source` must add two cases or fall through to "unknown" — that reader does not exist in-tree today (grep: `.pipeline-state/orca-dispatch.jsonl` is read only by the wrapper itself).

### 17.4 Fleet impact and adjacent ticket

- No agent tier changes; no skill or command changes; `PLATFORMS` growth affects only the schema/validator/`platform_surfaces` set and the AGENTS.md tier block.
- `validate-templates` Check 8 fails any template whose `platform_surfaces` lacks `deepseek`, so the 16 variants fail **until** the L1 sweep lands — this is why step 3 is in the same PR, not a follow-up.
- Adjacent defect to file as a governance ticket, not fix here: `CONSTITUTION.md:195` names `gemini-4-hydrogen` as the low tier and omits codex/zai/hermes/deepseek entirely.

## 18. Rollback and kill criteria

**Rollback**: the change is additive at every layer.

| Layer | Rollback |
|---|---|
| `orca_routes` block | delete the key → the wrapper takes the §17.2 legacy path (three platforms, refuse the rest) and Step 6 skips |
| `models.deepseek` | revert the row **and** re-remove `deepseek` from `PLATFORMS` **and** drop the `platform_surfaces.deepseek` row — all three or the validator/Check 8 fail loudly (validated in §16.1 #23-26) |
| Wrapper/lib | revert the two files to the 2026-12-04 shapes; evidence lines written in the interim stay readable (extra keys are ignored) |
| Gate message | trivial revert; no behaviour depends on the text |

**Kill criteria** (any one → revert or gate behind a flag, file the ticket):

1. `orca agent models` p95 > 2 s, or fails intermittently on a healthy host (10 consecutive failures) → the probe is not a per-dispatch cost we accept.
2. Orca renames an `error.code` or changes the payload shape in a way the parser cannot classify → tests fail; do not "fix" by treating unknown shapes as pinnable.
3. A route-native id disappears from a catalog on two consecutive dispatches for the same provider → mark the route broken (evidence `catalog-miss`), ticket, do not substitute a different provider silently.
4. Any evidence line for a `pinnable:true` route that lacks `model` or `route` → stop the rollout; the audit trail is the point.
5. `dsh` behavior contradicts `--help` (effort accepted on a terminal surface, or `provider/model` rejected) → keep the route but flip `effort_surface` / `model_form` per observation, and correct §9/§4 with the verification.

## 19. Accessibility / preview exemption

Backend CLI, a schema block, a PreToolUse hook, and Markdown only. No rendered component, no template, no user-facing web surface — nothing in scope of WCAG 2.1 AA. Exempt under ADR-0065 (UI-change scope) and ADR-0070 (preview evidence); the exemption statement is the one above, and the audit's UI gates have nothing to check.

## 20. File-by-file change set

Tier labels per the workspace 3-tier strategy. Owners are the roles the PM would dispatch; every row is a separate reviewable unit.

| # | File | Change | Tier | Owner |
|---|---|---|---|---|
| 1 | `docs/workspace-schema.json` | `models.deepseek`; new `orca_routes`; `platform_surfaces.platforms.deepseek` (four `supported:false` + evidence) | High | architect |
| 2 | `scripts/lib/orca-dispatch-lib.ts` | `ORCA_ROUTES` reader, `parseOrcaModels` (6 shapes), `resolveRoute`, `translateModelId`, `EFFORT_ORDER` gains `off` / filters `default`, `Source` += `route-fallback`\|`unpinned` and − `unchecked`; delete `parseAgyModels`/`parseCodexCatalog` | High | automation-engineer |
| 3 | `scripts/orca-dispatch.ts` | `--route`/`--agent`, `--allow-unpinned`, route resolution + fallback, dsh surface rule, generated usage string, evidence fields, `loadCatalog` → `orca agent models` | High | automation-engineer |
| 4 | `scripts/hooks/orca-model-gate.ts` | generated platform/route list in the message; `--effort`-absent warn sentence | Medium | automation-engineer |
| 5 | `scripts/validate-model-registry.ts` | `PLATFORMS` += `deepseek`; new Step 6 `validateOrcaRoutesSchema` + report field | Medium | automation-engineer |
| 6 | `scripts/lib/upgrade-policy.ts` | `SCHEMA_TEMPLATE_AUTHORITATIVE_KEYS` += `orca_routes` | Low | automation-engineer |
| 7 | `scripts/sync-model-registry.ts` | SURFACES += new guide | Low | automation-engineer |
| 8 | `tests/unit/orca-dispatch.test.ts`, `tests/unit/orca-routes.test.ts` (new) | §16.1 items 1-22 | Medium | automation-engineer |
| 9 | `tests/unit/validate-model-registry-orca-routes.test.ts` (new), `tests/unit/validate-model-registry-tier-coverage.test.ts` | §16.1 items 23-26; fixture refresh | Medium | automation-engineer |
| 10 | `tests/unit/managed-block-parity.test.ts` | deepseek ids in the tier-list assertion | Low | automation-engineer |
| 11 | `tests/unit/orca-model-gate.test.ts` | `--effort`-warn case, new platform list | Low | automation-engineer |
| 12 | `AGENTS.md` | tier block ids; Orca section rewrite | Medium | docs-writer |
| 13 | `docs/governance/agents/pm-gateway-workflow.md`, `docs/governance/agents/execution-plan-templates.md` | platform vocabulary, route rules | Medium | docs-writer |
| 14 | `docs/guides/orca-platform-integration.md` (new) | route table, dry-run matrix, evidence log, per-harness caveats (§6-§10) | Medium | docs-writer |
| 15 | `README.md`, `README_ko.md`, `README_es.md`, `README_ja.md` | one sentence: Orca is a host | Low | docs-writer |
| 16 | `CONSTITUTION.md` §11.0 | one paragraph: host, not surface | Medium | architect |
| 17 | `HERMES.md`, `CLAUDE.md`, `GEMINI.md`, `CODEX.md` | one pointer line each | Low | docs-writer |
| 18 | `templates/common/docs/context.md` | one line | Low | docs-writer |
| 19 | `templates/common/{docs/workspace-schema.json,AGENTS.md,docs/context.md}` | L1 mirrors of #1, #12, #18 | Medium | automation-engineer |
| 20 | `templates/common/scripts/{orca-dispatch.ts,lib/orca-dispatch-lib.ts,hooks/orca-model-gate.ts,validate-model-registry.ts}` | L1 script mirrors | Medium | automation-engineer |
| 21 | 16 × `templates/co-*/AGENTS.md`, `templates/co-architect/docs/workspace-schema.json` | managed block + registry copy parity | Low | automation-engineer |
| 22 | `docs/lifecycle/scripts/{orca-dispatch,orca-model-gate,validate-model-registry}.md`, `scripts/SCRIPTS.md` | version + phase history | Low | automation-engineer |
| 23 | `docs/adr/0114-orca-harness-multi-route-model-pinning.md` (new) + `docs/specs/registry.json` | the decision record (§14) | High | architect |
| 24 | `.pipeline-state/orca-dispatch.jsonl` | runtime only; gitignored | — | — |

## 21. Owner decisions (2026-12-07)

All four open questions were answered on 2026-12-07. These rulings are authoritative for the implementing PRs; each is reflected in the section named below.

| # | Ruling | Effect on this design |
|---|---|---|
| **R1** | **Z.AI effort: `fixed:high` kept.** | §8 and the `orca_routes` shape in §3.1 keep `"effort_policy": "fixed:high"` on the `opencode-zai` route. Stated consequence, accepted: **low- and medium-tier Z.AI work also runs at `high` effort.** Tier still selects the model (`glm-5.4` / `glm-5.3-flash`); `--effort <level>` remains the per-dispatch override. §16.1 item 9 pins this (all three tiers → effort `high`, `effortPolicy: "fixed:high"`). |
| **R2** | **`--allow-unpinned` approved.** | §7 stays as designed: recognized route (`pinnable:false` + `evidence`) → refused by default (exit 2, typed message naming the tier's intended model and the pinnable alternative) → `--allow-unpinned` launches without `--model`/`--effort` and records `pinnable:false`, `source:"unpinned"`, `model:null`. **Writing the harness's own configuration remains rejected** (`zcode 0.18.3 --help`, `~/.zcode/cli/config.json`: no model setting). §16.1 item 16 and §16.3 rows 7 and 13 verify it. |
| **R3** | **DeepSeek medium = `deepseek-flash`.** | §4 keeps `high = deepseek-v4-pro`, `medium = low = deepseek-flash` (V4.1 Flash), with the `model_aliases` translation to `opencode/deepseek-v4.1-flash` on the `opencode-deepseek` route. No alternative mapping ships. §16.1 items 10-11 pin both routes. |
| **R4** | **One ADR-0114.** | §14 stays one decision record covering the Orca harness, the `deepseek` platform and multi-route pinning. The split into two ADRs is rejected: the design produces exactly one ADR and one spec row (§20 row 23). |

Effect on scope: none of the four rulings adds or removes a file. §20 (file-by-file change set), §17 (rollout) and §18 (rollback and kill criteria) are unchanged; only the four sections named above gained their ruling note, and this section replaces the former open-question list.
