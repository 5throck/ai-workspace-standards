# Design: Gemini tier mapping refresh — Carbon / Neon / Hydrogen

- **Spec id**: 2026-12-07-gemini-tier-mapping-refresh
- **Date**: 2026-12-07
- **Status**: implemented (owner decision 2026-12-07; landed in PR #2450 — the three Gemini rows are carbon / neon / hydrogen in `docs/workspace-schema.json`, both registry copies, the 17 managed tier blocks, the constitution and context prose, and the retired-id pins in `tests/unit/managed-block-parity.test.ts`)
- **Owner decision**: tier mapping updated to the official Gemini 4 lineup (Carbon / Neon / Hydrogen), applied to L0 and the templates; the fleet receives it through `upgrade-project`.
- **Affected**: `docs/workspace-schema.json` `models.{gemini,gemini-cli,antigravity}` + the two delivered registry copies; tier prose in root `AGENTS.md`, `GEMINI.md`, `templates/common/AGENTS.md`, `templates/common/GEMINI.md`, 16 `templates/co-*/AGENTS.md`; `CONSTITUTION.md` example literal; constitution/context/pm-schema prose; the Orca guide caveat; `tests/unit/managed-block-parity.test.ts`.
- **Related**: `docs/designs/2026-11-28-tier-model-mapping-refresh-design.md` (prior refresh — kept `gemini-3.8-flash` as the low incumbent and did not evaluate Neon), `docs/designs/2026-12-07-orca-multi-tool-tier-routing-design.md` (Orca route table and refusal semantics), ADR-0114.

## 1. Problem, goal, non-goals

### 1.1 Problem

The registry (`docs/workspace-schema.json:42-56`) assigns the Gemini family as high `gemini-4-carbon`, medium `gemini-4-hydrogen`, low `gemini-3.8-flash`. That mapping mixes two generations: `gemini-3.8-flash` is now published under "Gemini 3" as a **previous-generation stable** model (evidence §2), while the Gemini 4 series ships a complete three-slot lineup (Carbon > Neon > Hydrogen > Argon). The 2026-11-28 refresh verified only Carbon and Hydrogen and kept `3.8-flash` as the low incumbent; Neon was never evaluated. The current low tier therefore points at a previous-generation id even though a Gemini 4 slot exists for it.

### 1.2 Goal

Move all three Gemini registry rows to the official Gemini 4 lineup:

| Tier | New | Old |
|---|---|---|
| high | `gemini-4-carbon` | `gemini-4-carbon` (unchanged) |
| medium | `gemini-4-neon` | `gemini-4-hydrogen` |
| low | `gemini-4-hydrogen` | `gemini-3.8-flash` |

The mapping lives in one registry SSOT (`models.*`) and is projected into managed prose blocks, the constitution tier table, the Gemini platform doc, and the Orca guide. `validate-model-registry.ts` Step 4 requires exact prose↔registry parity per platform and per tier, and the managed-block parity test requires the `AGENTS.md` block to be byte-identical across `templates/common` and all 16 variants — so the change is atomic or it does not pass the gates.

### 1.3 Non-goals

- No change to `models.claude`, `models.hermes`, `models.codex`, `models.deepseek`, `models.zai`, or `models.zcode`.
- No `gemini-4-argon` assignment (deprecated; see §2 and §3).
- No removal of the Gemini 3 family from the provider; only the registry's low-tier pointer moves off `gemini-3.8-flash`.
- No change to `scripts/lib/model-literal-patterns.ts` — its Check-MM pattern (`gemini-[\d.]+-[a-z]+`) already matches the material-named ids.
- No direct edit to any `Projects/co-*` project (fleet delivery is §7).
- No implementation in this document's PR beyond the design doc and its spec entry.

## 2. Evidence (official)

Fetched 2026-12-07 from `https://ai.google.dev/gemini-api/docs/models` ([Source](https://ai.google.dev/gemini-api/docs/models)).

| Model | Official description (verbatim) | Verdict |
|---|---|---|
| **Gemini 4 Carbon** (`gemini-4-carbon`) | "Our strongest reasoning model, built for complex software engineering, multimodal knowledge work, scientific reasoning, and cybersecurity defense." | VERIFIED — top slot |
| **Gemini 4 Neon** (`gemini-4-neon`) | "Frontier-level intelligence with fast end-to-end task completion across complex software engineering, knowledge work, and science workflows." | VERIFIED — middle slot |
| **Gemini 4 Hydrogen** (`gemini-4-hydrogen`) | "Brings cutting-edge intelligence to everyone, with speed and efficiency for everyday coding and agentic workflows." | VERIFIED — everyday/low slot |
| **Gemini 4 Argon** (`gemini-4-argon`) | "Gemini 4 Argon (Deprecated)" — "Effective December 15, 2026, it will no longer be available to select in Google AI Studio. API requests to `gemini-4-argon` will automatically route to `gemini-4-carbon`… Update your model string to `gemini-4-carbon`, or use `gemini-4-neon` for faster responses." | VERIFIED — **not adopted** (deprecated) |
| **Gemini 3.8 Flash** (`gemini-3.8-flash`) | Listed under "Gemini 3" with badge **Stable**: "Our previous-generation Flash model for software engineering, autonomous agents, and complex enterprise workflows." | VERIFIED — previous generation |

Series positioning: Carbon > Neon > Hydrogen > Argon. The Argon deprecation note itself points faster-response users at **Neon**, which independently confirms Neon as the next slot below Carbon.

⚠️ Unverified: per-model `thinking_level` parameter semantics for `gemini-4-neon` and `gemini-4-hydrogen`. The `GEMINI.md` rows carry "(no thinking parameter)" for medium/low, matching the current medium row's posture; this annotation was not re-verified against an official reference in this run. It is descriptive and non-executable — it does not gate dispatch.

## 3. Decision

Adopt the owner's 2026-12-07 table as recorded in §1.2: high `gemini-4-carbon` (unchanged), medium `gemini-4-neon`, low `gemini-4-hydrogen`, for `models.gemini`, `models.gemini-cli`, and `models.antigravity`.

**Why medium moves to Neon.** Neon is the only Gemini 4 model positioned between Carbon and Hydrogen ("frontier-level intelligence with fast end-to-end task completion"), and the Argon deprecation note recommends Neon "for faster responses." The medium tier covers code review, testing, PR review, and quality gates — work that needs frontier reasoning with lower latency than the high slot. The previous occupant, Hydrogen, is described as an everyday-coding/efficiency model, which matches the low tier's workload (fast, repetitive coding, script maintenance) better than the medium tier's.

**Why low moves to Hydrogen.** Hydrogen is the only Gemini 4 model positioned for "everyday coding and agentic workflows… speed and efficiency"; it is the natural successor of the flash slot that `gemini-3.8-flash` occupies today. It also preserves the current low-tier speed/efficiency posture without leaving the Gemini 4 family.

**Why `gemini-3.8-flash` is retired from the tier mapping.** It is a previous-generation model (Gemini 3 family) and the only previous-generation id left in any Gemini registry row once medium and low move. Keeping it would make the low tier the sole cross-generation pointer in the mapping and would teach a retired id in prose examples (§5.1). It remains a supported provider model — this decision removes it from the registry mapping only, not from Google's catalog.

**Why not Argon.** It is deprecated with a firm 2026-12-15 removal date and automatic rerouting to Carbon; assigning it would encode an id that is already scheduled to disappear and would break the low tier's stability.

**Operational caveat (recorded, not blocking).** This host's Antigravity account catalog (`agy models`) lists only `gemini-4-hydrogen`. After this change, the Orca `antigravity` route refuses **high** (`gemini-4-carbon`) and **medium** (`gemini-4-neon`) on this account and runs **low** (`gemini-4-hydrogen`). This is the designed behavior: the registry records intent, and the Orca wrapper refuses a tier this account's catalog lacks rather than substituting (ADR-0114; `docs/guides/orca-platform-integration.md:154-167`). `--allow-lower` remains the explicit, recorded escape (`source: "degraded"`), and `google/gemini-4-*` / `opencode/gemini-4-*` remain available through the `opencode` agent. The registry is not downgraded to match this host's catalog.

## 4. Impact on the `distinct` tier union in `AGENTS.md`

`validate-model-registry.ts:607-608` builds the expected §3.6 list as the **sorted distinct union** of every `PLATFORMS` row for the tier (`[...new Set(PLATFORMS.map((p) => models[p][tier]))].sort()`), and compares it element-wise against the ids parsed from the AGENTS.md line. The union is order-insensitive on the page but exact as a set.

New sorted union (validator's expected value, JS default lexicographic sort):

- **high**: `claude-opus-5-5`, `deepseek-v4-pro`, `gemini-4-carbon`, `glm-5.4`, `gpt-6.2-sol`
- **medium**: `claude-sonnet-5-5`, `deepseek-flash`, `gemini-4-neon`, `glm-5.3-flash`, `gpt-6.1-terra`
- **low**: `claude-haiku-5-5`, `deepseek-flash`, `gemini-4-hydrogen`, `glm-5.3-flash`, `gpt-6-luna`

Delta against today:

- high — **unchanged**: `gemini-4-carbon` remains because it is still the high id for all three Gemini rows (it does **not** drop out of the union).
- medium — `gemini-4-hydrogen` leaves; `gemini-4-neon` enters.
- low — `gemini-3.8-flash` leaves; `gemini-4-hydrogen` enters. `gemini-3.8-flash` drops out of the union entirely (no platform retains it).

The page text in `AGENTS.md:119-121` (and every copy) keeps its existing display order — claude, deepseek, gemini, gpt, glm — which differs from the sorted comparison order but is set-equal, so the validator passes.

## 5. Surfaces

### 5.1 Registry and tier blocks (gated)

| Surface | Current | Change |
|---|---|---|
| `docs/workspace-schema.json:42-56` (`models.gemini`/`antigravity`/`gemini-cli`) | carbon / hydrogen / 3.8-flash | carbon / neon / hydrogen |
| `templates/common/docs/workspace-schema.json:42-56` | same | same (L0↔L1 hash parity, `validate-templates.ts:2037-2063`) |
| `templates/co-architect/docs/workspace-schema.json:42-56` | same | same (only variant shipping its own registry copy) |
| `AGENTS.md:118-122` managed `tier-model-mapping` block | medium hydrogen, low 3.8-flash | medium neon, low hydrogen |
| `templates/common/AGENTS.md:116-118` + 16 `templates/co-*/AGENTS.md` tier blocks (e.g. `templates/co-design/AGENTS.md:198-200`) | same | same, byte-identical to common |
| `GEMINI.md:183-185` + `templates/common/GEMINI.md:183-185` | carbon / hydrogen / 3.8-flash | carbon / neon / hydrogen |
| `CONSTITUTION.md:296` (example literal only) | `e.g. claude-haiku-5-5, gemini-3.8-flash` | `gemini-3.8-flash` → `gemini-4-hydrogen`; **rule text unchanged** |
| `tests/unit/managed-block-parity.test.ts:154-172` | asserts hydrogen present | add `gemini-4-neon` pin and a `not.toMatch(/gemini-3\.8-flash/)` retirement pin |
| `docs/guides/orca-platform-integration.md:154-167` | caveat quotes carbon/hydrogen/3.8-flash | caveat quotes carbon/neon/hydrogen and this host's high+medium refusal |

**CONSTITUTION.md rationale (owner-requested 2026-12-07).** `CONSTITUTION.md:296` uses `gemini-3.8-flash` purely as an illustrative literal in the "Skills MUST NOT hardcode literal model IDs" rule. The rule's examples should name ids that are current, otherwise the normative document teaches a retired id. Only the example changes; the prohibition, its enforcement (`skill-lifecycle-audit.ts` Check MM), and the surrounding text are untouched.

### 5.2 Additional registry-quoting prose found by sweep (must move with the registry)

These files quote concrete tier ids and are listed in `scripts/sync-model-registry.ts` `SURFACES`; leaving them behind would re-introduce the exact drift class the `model-migration` skill exists to prevent. They are **not** gate-checked by `validate-model-registry.ts` Step 4 (that check reads AGENTS/CLAUDE/GEMINI/CODEX only), so they need an explicit edit.

| Surface | Lines | Change |
|---|---|---|
| `docs/constitution/05-multi-agent-architecture.md:178-180` tier table | medium hydrogen, low 3.8-flash | medium neon, low hydrogen |
| `templates/common/docs/context.md:30-32` Gemini tier list | same | same; bump the footer version (`:655`, 2.24 → 2.25) with a one-line reason |
| `templates/common/docs/variants/pm-yaml-schema.md:277-278` | medium names hydrogen | medium → neon |

`templates/common/CLAUDE.md`, `templates/common/CODEX.md`, `templates/co-architect/CODEX.md`, and `docs/governance/agents/execution-plan-templates.md` were grepped: they contain no Gemini id literals, so they need no edit.

Deliberately **not** edited: historical/provenance records (`CHANGELOG.md`, `docs/adr/**`, `docs/designs/**`, `docs/lifecycle/**`, `docs/specs/**`, `memory/**`) keep the old ids, and `tests/unit/sync-model-registry.test.ts` keeps `gemini-3.8-flash` as a sweep-fixture literal (it tests the sweep tool, not the mapping).

## 6. Migration mechanics — why not `sync-model-registry.ts`

`sync-model-registry.ts` is a curated-surface sweep that requires `--from` to still be registered somewhere and performs a blind `split(from).join(to)` (script header, §Behavior 1 and `sweepContent`). This change is a **two-id swap with reuse**: the retiring medium id (`gemini-4-hydrogen`) becomes the new **low** id. That cannot be expressed as a sequence of sweeps:

1. `--from gemini-4-hydrogen --to gemini-4-neon` must run while Hydrogen is still registered — but after the registry is edited to the target state, Hydrogen is registered only as **low**, so this sweep would also rewrite the low rows to Neon.
2. `--from gemini-3.8-flash --to gemini-4-hydrogen` fails closed once the registry no longer lists `gemini-3.8-flash` (the tool rejects an absent `--from` as "already ran / stale"), so it cannot run against the target registry at all; run before the registry edit, it makes medium and low both Hydrogen, which step 1 then corrupts in the other direction.
3. Running step 1 before the registry edit fails the other precondition (`--to gemini-4-neon` is not yet registered).

There is no ordering that both satisfies the tool's registration preconditions and avoids the reuse collision. Therefore the surfaces are edited as **exact per-tier lines** (one line per tier per file), not swept. This is the same ruling as the 2026-11-28 refresh (§4 there), extended with the reuse proof above.

The gates replace the sweep: `validate-model-registry.ts` Step 4 proves the AGENTS/GEMINI prose equals the registry-derived distinct union, Step 1-3 prove the registry is well-formed and every agent declares a valid scalar tier, and `managed-block-parity` proves common↔all-16-variant identity. A missed per-tier line fails at least one of these.

The same reasoning applies to the Orca guide: its example output is prose about a **specific account catalog**, not a tier line, so it is hand-edited (a sweep would rewrite the illustrative "Available: hydrogen" text to Neon, which would be false for this host).

## 7. Fleet delivery

The fleet receives the change through `upgrade-project`, not through direct project edits. `upgrade-project` carries:
- the schema (delivered under `docs/workspace-schema.json`, read by each project's `validate-model-registry.ts`), and
- the managed `tier-model-mapping` block (delivered into each project's `AGENTS.md`; TIER NORMALIZED pass where applicable).

Projects keep their own registry rows and AGENTS.md blocks until their next upgrade visit — the model registry validator resolves per-project, so no project is forced green mid-cycle. No `Projects/co-*` file is edited by this design's implementation.

## 8. Verification

Run from the workspace root of the implementation branch:

1. `bun scripts/validate-model-registry.ts` — must print `✓ All agent model names + tier→model mapping prose match registry`. This covers Step 4 prose↔registry parity (AGENTS.md distinct union; GEMINI.md gemini column) and Step 6 `orca_routes` shape (antigravity route unchanged, `model_form: registry-id` still resolves against `models.antigravity`).
2. `bun test tests/unit/managed-block-parity.test.ts` — the common↔16-variant block parity invariant plus the updated Gemini contains/not-contains pins.
3. `bun scripts/validate-templates.ts` — `schema-hash-parity` (L0 vs `templates/common` schema) and `managed-block-parity` arm.
4. `bun scripts/audit.ts` (or `bun scripts/audit.ts --spec-check --lifecycle-only` for the spec gate) — registry-vs-design-header status consistency (Check 6) for this design's `approved` entry.
5. Retirement spot-check — the only remaining `gemini-3.8-flash` occurrences must be historical records (`docs/designs/**`, `docs/adr/**`, `CHANGELOG.md`, `memory/**`, `docs/lifecycle/**`, `docs/specs/**`) or the sweep-tool test fixture in `tests/unit/sync-model-registry.test.ts`. No normative/tier line may name it:

```
grep -rn "gemini-3\.8-flash" --include="*.md" --include="*.json" --include="*.ts" . \
  | grep -v -E "node_modules|/\.git/|docs/designs/|docs/adr/|docs/lifecycle/|docs/specs/|CHANGELOG\.md|^\./memory/|sync-model-registry\.test\.ts"
```

Expected: empty. Any hit is a missed surface.

6. Optional consistency cross-check: `bun -e` over `docs/workspace-schema.json` asserting each of `gemini`, `gemini-cli`, `antigravity` equals `{high: gemini-4-carbon, medium: gemini-4-neon, low: gemini-4-hydrogen}`, and that `gemini-3.8-flash` appears in no `models.*` row.

## 9. Rollback

Revert the three registry rows (`models.gemini`, `models.gemini-cli`, `models.antigravity`) back to carbon / hydrogen / 3.8-flash and revert the managed blocks + prose to the prior text — a single PR revert restores the previous mapping everywhere. This is pure config/prose ids: no data, no derived artifacts, and no delivered-project migration is involved (fleet projects are untouched until their next upgrade). The retired ids remain registered nowhere after landing; reverting re-registers them and the prose follows from the same diff.

## 10. Accessibility / Preview exemption

This change is configuration and prose only — no UI component, template render, or user-facing surface changes. The WCAG 2.1 Level AA gate and any Preview/deployment review are therefore **not applicable**; no accessibility audit step is added. This design doc is the required spec artifact for the change (Universal Design Gate, ADR-0074); no E1–E5 exemption code is used.

## 11. File-by-file change set and owners

| # | File | Change | Owner | Risk |
|---|---|---|---|---|
| 1 | `docs/designs/2026-12-07-gemini-tier-mapping-refresh-design.md` | this design + spec registration (`--source architect --status approved`) | architect | low |
| 2 | `docs/workspace-schema.json` | 3 Gemini rows: medium neon, low hydrogen | automation-engineer | low |
| 3 | `templates/common/docs/workspace-schema.json` | identical rows (hash parity) | automation-engineer | low |
| 4 | `templates/co-architect/docs/workspace-schema.json` | identical rows | automation-engineer | low |
| 5 | `AGENTS.md` (managed tier block) | medium neon, low hydrogen | docs-writer | low |
| 6 | `templates/common/AGENTS.md` + 16 `templates/co-*/AGENTS.md` | identical managed block | docs-writer | low (16 files, parity-pinned) |
| 7 | `GEMINI.md`, `templates/common/GEMINI.md` | medium neon, low hydrogen | docs-writer | low |
| 8 | `CONSTITUTION.md:296` | example literal → `gemini-4-hydrogen`; rule text unchanged | docs-writer | low |
| 9 | `docs/constitution/05-multi-agent-architecture.md` | tier table medium neon, low hydrogen | docs-writer | low |
| 10 | `templates/common/docs/context.md` | Gemini tier list + footer version 2.24 → 2.25 | docs-writer | low |
| 11 | `templates/common/docs/variants/pm-yaml-schema.md` | medium → neon | docs-writer | low |
| 12 | `tests/unit/managed-block-parity.test.ts` | add `gemini-4-neon` + retirement pins | automation-engineer | low |
| 13 | `docs/guides/orca-platform-integration.md` | caveat quotes new mapping + this host's high/medium refusal | docs-writer | low |
| 14 | verification runs (§8), `/sync` pipeline | gates, PR | automation-engineer / PM | low |

No script logic changes: `validate-model-registry.ts`, `sync-model-registry.ts` (surfaces already list these files), `validate-templates.ts`, and `model-literal-patterns.ts` are reused unchanged. `scripts/SCRIPTS.md` therefore needs no version bump.
