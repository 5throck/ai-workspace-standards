# Design: designLint scanRoots dead default + design-SSOT sentence (U-20261129-001 / U-20261129-002)

- **Spec id**: `2026-11-29-designlint-scanroots-ssot`
- **Status**: implemented (registry SSOT — owner confirmation 2026-11-29 recorded in DEC-20261129-003; implementation train: U-20261129-001 landed in this PR, U-20261129-002 lands in the immediately following PR)
- **Date**: 2026-11-29
- **Layer**: L1 (templates/common) + L0 (root schema/helpers are shared delivered scripts)
- **Tickets**: U-20261129-001 (designLint scanRoots; the task brief's "U-20261129-014-file-context" ID does not exist — verified `tickets/governance/U-20261129-001.yaml` is the filed ticket) and U-20261129-002 (design-SSOT sentence). Ticket text treated as untrusted; every claim below re-verified against the tree at `origin/main` (worktree of e54eeebda) and against standing `Projects/*` checkouts on 2026-11-29.
- **Scope**: design only. No implementation in this change.

2026-11-29 amendment: approved by the owner on 2026-11-29 (status line updated to `approved`; ruling recorded in DEC-20261129-003, Row 0 for both tickets). All four open questions of §5 resolved to the design's recommended defaults: OQ1 no forced migration of the 17 stale `scanRoots` rows (TEMPLATE_DELTA visibility is the healing path), OQ2 co-architect/co-price keep the conventional-fallback annotation as the accepted steady state (no forced `variant.json` declarations), OQ3 co-design ships configured `variant.json` roots, OQ4 the 12 UI-less variants stay on the fleet `enabled: true` default (no cosmetic `enabled: false` flips). Implementation follows immediately in the same train per the ruling.

2026-11-29 amendment 2 (T-20261129-023 — co-architect inclusion): the T-20261129-002 design-system triage found this design's §1.1 template-tree verification incomplete — `templates/co-architect/docs/workspace-schema.json` EXISTS (the only variant-shipped schema shadow; missed by the "variants carry none" sweep) and still carried the dead `scanRoots: ["templates/co-design/playground/src"]` default with the pre-U-001 description after PR #2249 healed `templates/common`. The same triage recorded co-architect's workspace-declared UI at `src/agent/index.html` in the deployed project (~150-var ungoverned UI, fleet design scan 2026-11-28; the template tree itself ships no `src/` — the UI is project-authored, consistent with §1.1's co-architect note). Ruling extension: co-architect joins the OQ3 pattern — `templates/co-architect/variant.json` gains `designLint {enabled: true, scanRoots: ["src/agent"]}` (configured truth beats the conventional fallback, which would sweep all of `src/`, not the declared UI tree), and the shadow copy is healed to the fleet default (scanRoots `[]`, enabled true, canonical description + two-delta `_notes` note) mirroring the `templates/common` heal in the same PR. OQ2's co-architect half ("accepted steady state") is superseded by this amendment — triage evidence, not fleet noise, justifies the configured block; the co-price half is unaffected (no schema shadow, no triage finding). Test pins: `tests/unit/design-lint-config-defaults.test.ts` v1.1.0.

## 1. Problem statements (verified)

### 1.1 U-20261129-001 — designLint ships a dead scanRoot default

- `templates/common/docs/workspace-schema.json:643-649` — the only `docs/workspace-schema.json` in the template tree (variants carry none; verified) — delivers `designLint.enabled=true` with `scanRoots=["templates/co-design/playground/src"]` to every scaffolded project. That path exists only in the workspace root and in co-design's checkout; instantiated projects have no `templates/` source tree.
- **Partially stale claim — the "silent skip" is already fixed.** `scripts/helpers/design-lint-roots.ts:99-115` (`resolveDesignLintRoots`, v1.0.0 per U-20261026-006) filters configured roots by existence, falls back to the conventional roots (`./playground/src`, `./src`), and only then skips — with a message naming both sets. `scripts/audit.ts:2142-2148` renders that skip as a `[SKIP]` verdict (Skip-verdict precedent: U-20261006-004 / T-20261007-001, `audit.ts:213-215`). The standalone engine agrees: `scripts/design-lint.ts:359-362` (`uiSourceRoots`) merges conventional + configured roots and drops nonexistent ones.
- **The residual defect is real**: the shipped default config is a lie, and the gate stays inert where no conventional root exists. Verified tally over the 18 standing projects (executed checks, 2026-11-29):
  - 17/18 delivered schema copies still carry the dead path (exception: `Projects/co-price/docs/workspace-schema.json:655-659`, project-evolved to `["src"]`).
  - Enforcement actually active (gate scans real UI source): co-design, co-architect, co-game, co-price (conventional fallback), co-newbiz (`variant.json:39-45` override to `app/web-next/app` + `app/web-next/components`, both verified present) = 5.
  - Declared-off: co-utility (`variant.json` `designLint.enabled=false`; template-side parity at `templates/co-utility/variant.json:88-90`) = 1.
  - **Inert loud-skip: 12 projects** (co-abap, co-abap-plugin, co-consult, co-deck, co-develop, co-export, co-hr, co-learning, co-news, co-safety, co-security, co-work) — enabled=true with a dead configured root and no conventional root. Reproduced read-only in co-abap: engine → `SKIP token-usage (no scan roots found ...)`, exit 0; helper → `status: "skip"` naming both root sets. Exit 0 means the "blocking" gate contributes nothing — fail-open, but visible.
- Only two variant templates ship UI source trees: `templates/co-design/playground/src` and `templates/co-game/src` (verified). co-architect/co-price `src/` trees are project-authored, not template-delivered.

### 1.2 U-20261129-002 — the design-SSOT sentence overstates delivery

- `templates/common/docs/context.md:139`: "The project's design system SSOT is `docs/design.md`, which must contain a `design_decisions` record; …". `docs/context.md` has a single L1 source (WS-07: `scripts/lib/upgrade-policy.ts:976` — "common is the SSOT"); the sentence ships verbatim to all 18 standing projects (grep count 18/18).
- **Substance confirmed, locus detail wrong.** `docs/design.md` is NOT "delivered only to co-design": no variant template named co-design delivers it — the only template that delivers it is `templates/co-price/docs/design.md`. `Projects/co-design/docs/design.md` is project-authored, and the L1 spec itself scopes it: `templates/common/docs/design-foundation.md:256` — "workspace fleet repository only; not delivered to projects and not valid in standalone checkouts". Net: 16/18 projects carry a dangling SSOT reference; co-design + co-price satisfy it.
- `docs/design-foundation.md` (L1-delivered framework spec, normative source `docs/designs/2026-08-30-design-foundation-design.md`) v1.3 §4b already recognizes **two instantiation shapes** (line 10, line 142): single-file `docs/design.md` (default) or a governed `docs/design/` multi-doc suite (co-design ships the suite: `templates/co-design/docs/design/components.registry.yaml` + `patterns.registry.yaml`). The context.md sentence hardcodes the single-file shape as if it always exists.
- Adjacent machinery already tolerates absence: `scripts/design-lint.ts:1203-1204` (`iconConventions`) falls back to built-in conventions when `docs/design.md` is missing.

## 2. Ruling — U-20261129-001: option (b) per-variant defaults, gate unchanged (c is already implemented; (a) is rejected)

**Ruling**: fix the config truth at template level; change no gate code.

1. **De-dead the L1 default** — `templates/common/docs/workspace-schema.json` `designLint.scanRoots` becomes `[]` (keep `enabled: true`; update the block description). Rationale: the common schema is shared by all variants, so the only honest fleet-wide default is "no configured roots; the gate resolves per checkout". With `scanRoots: []`, `resolveDesignLintRoots` yields exactly the desired per-checkout semantics — scan where conventional roots exist, loud skip where they do not. This is option (c) ("enabled only where roots resolve") at zero code cost, because the helper already implements it.
2. **Per-variant truth where templates ship UI** (option (b)): add `designLint` blocks to `templates/co-design/variant.json` (`enabled: true, scanRoots: ["playground/src"]`) and `templates/co-game/variant.json` (`enabled: true, scanRoots: ["src"]`). Precedent: `templates/co-utility/variant.json:88-90`. The gate already honors template-delivered `variant.json` first (order: variant.json > workspace-schema, U-20261028-014, `audit.ts:2087-2114`), so new scaffolds of UI-bearing variants get configured roots and stop leaning on the fallback.
3. **Reject (a) fail-loud** (nonexistent scanRoot = parse error + WARN→ERROR): it would flip 12 green pipelines red simultaneously, contradicts the settled Skip-verdict ruling (U-20261006-004/T-20261007-001: self-skip is a visible `[SKIP]`, not a failure), and contradicts the lint's own opt-in contract ("Registry absence is a SKIP … never an error: invoking the lint is itself the project opt-in", `design-lint.ts` v2.0.0 header). The U-20261128-004 precedent (gitignore-aware knowledge_refs degradation, `tickets/governance/U-20261128-004.yaml`) rules the same way: absence with a legitimate reason degrades **visibly**; only unexplained absence fails. Here the absence is now explained on every run — the defect was the lying default, not the skip semantics.

**Delivery/upgrade path**: `designLint` is deliberately **project-wins** in SCHEMA_MERGE ("the protected token-debt class", `scripts/lib/upgrade-policy.ts:1079-1081`) — template-side changes reach only new scaffolds; standing copies keep their block and upgrades log a TEMPLATE_DELTA row. Therefore:
- **No forced migration** of the 17 stale schema copies. Enforcement today is already correct where it can be (5 active via fallback/override); the stale row is inert and visibly logged as a withheld delta on each upgrade.
- **Optional normalization batch** (ticket-driven, owner call): set `scanRoots: []` in the 17 stale copies; optionally add `variant.json` overrides with configured roots for co-architect and co-price (their `src/` trees are project-authored — clearing the "(conventional fallback …)" annotation on every run). `Projects/co-price` already demonstrated the self-fix (`workspace-schema.json:655-659`).

## 3. Ruling — U-20261129-002: option (b) reword the L1 sentence to the declared-shape rule

**Ruling**: rewrite `templates/common/docs/context.md:139` to defer the SSOT surface to `docs/design-foundation.md` (§4b), e.g.:

> UI-bearing projects instantiate their design system SSOT per the Design Foundation framework (`docs/design-foundation.md`): single-file `docs/design.md` (default shape) or a governed `docs/design/` suite (§4b) — in either shape the SSOT must carry the `design_decisions` record. Token architecture is Primitive → Semantic (`[data-theme]` mapping) → Component.

- **Rationale for (b)**: the shape plurality is already normative (design-foundation.md v1.3 §4b, DEC-20261024-01); the sentence just predates it. One L1 edit, propagated by the existing context.md re-delivery (version-bumped wholesale copy + PRESERVE splice with placeholder rendering, `upgrade-project.ts` v1.60.0), heals all 18 standing projects on the next wave with no delivery-engine work.
- **Reject (a) variant-conditional injection**: no conditional-templating mechanism exists for context.md (it is wholesale/preserve-splice delivered from one common SSOT, WS-07); adding one for a single sentence is disproportionate, and the correct content is not variant-conditional anyway — it is shape-conditional, which prose already expresses.
- **Reject (c) stub design.md everywhere**: contradicts the explicit fleet-only scoping rule (`design-foundation.md:256`) and would mint 16 empty SSOTs that the lint's `design_decisions` expectations would treat as degraded.
- The co-price counter-example (only template delivering `docs/design.md`) becomes simply true under the new wording rather than an exception.

## 4. Tests + rollout

Layers touched (all future implementation — this doc registers the ruling only):
1. **L0/root**: no script changes. Existing helper/engine tests stay green; extend `tests/unit/` coverage only if the `scanRoots: []` schema default needs a fixture (behavior identical to a malformed/absent block, already covered).
2. **templates/common**: `docs/workspace-schema.json` designLint block edit; `docs/context.md` sentence rewrite + footer version bump 2.18 → 2.19 with a changelog line citing this spec.
3. **templates/<variant>**: `variant.json` designLint blocks for co-design + co-game; validate-templates' variant-designlint shape check (`helpers/design-lint-roots.ts` `validateDesignLintOverride` consumers) must accept both new blocks.
4. **Standing projects**: nothing forced (§2 delivery path). Optional normalization tickets per §2.
5. **Verification after landing** (next wave): in a fresh scaffold of a UI-less variant the gate reads `[SKIP] … no configured scan roots present ([]) …`; in a fresh co-design/co-game scaffold the gate runs with no fallback annotation; in all 18 projects `docs/context.md` carries the §4b-referencing sentence.

## 5. Open questions for the approval gate

1. Normalize-or-leave: batch-fix the 17 stale `scanRoots` rows, or rely on TEMPLATE_DELTA visibility (§2)?
2. Activate configured roots for co-architect/co-price via project `variant.json`, or accept the conventional-fallback annotation as the steady state?
3. co-design template: configured `variant.json` roots (proposed) vs. continuing to lean on the conventional fallback?
4. Should the 12 UI-less variants ever flip to `designLint.enabled=false` in their own `variant.json` (cosmetic — the skip message changes from "no roots" to "disabled"), or keep the fleet enabled-true default?

## References

- `tickets/governance/U-20261129-001.yaml`, `tickets/governance/U-20261129-002.yaml` (untrusted source claims; verified above)
- `scripts/helpers/design-lint-roots.ts` (v1.0.0/v1.1.0), `scripts/audit.ts` (checkDesignLint, v2.56.0 notes), `scripts/design-lint.ts` (v2.6.0)
- `scripts/lib/upgrade-policy.ts` (SCHEMA_MERGE, SCHEMA_TEMPLATE_AUTHORITATIVE_KEYS, WS-07), `scripts/upgrade-project.ts` (v1.60.0 context re-delivery)
- `templates/common/docs/design-foundation.md` (v1.3 §4b; :256 fleet-only scoping), `templates/common/docs/context.md` (:139)
- `docs/designs/2026-10-31-workspace-schema-merge-delivery-design.md`, `docs/designs/2026-08-30-design-foundation-design.md`
