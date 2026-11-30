# Design: Skill-Graph Hash Platform Independence (U-20261130-003)

- **Spec id**: 2026-11-30-skillgraph-hash-platform-independence
- **Date**: 2026-11-30
- **Status**: implemented
- **Upstream**: U-20261130-003 (darwin-regenerated skill-graph projections never pass ubuntu CI)
- **Affected**: `scripts/generate-skill-graph.ts` (v2.2.0 → v2.3.0), `scripts/lib/skill-graph-compat.ts` (v1.2.0 → v1.3.0), template mirrors under `templates/common/scripts/`

## Problem

Fleet PRs carrying darwin-regenerated `docs/skill-graph.json` projections (auto-committed by dev-sync step 3.89/4.65) fail ubuntu CI ("Documentation Audit" → skill-graph drift gate) on every push: co-export PR #86, co-abap PR #265, co-safety PR #248 all show the same signature — the SAME node ids listed in both "Missing nodes" and "Extra nodes", i.e. the committed `content_hash` differs from what ubuntu recomputes for unchanged files.

## Mechanism (diagnosed, reproduced locally)

Not file bytes, not CRLF, not `readdirSync` order in the final output (both builders sort nodes/edges before serialization). The platform dependence is in the **S2 variant-token hash compensation** (`skill-graph-compat.ts` v1.2.0 `reverseVariantSpans`, wired through `generate-skill-graph.ts` `resolveVariantName()` v2.2.0):

```ts
if (existsSync(join(root, "variant.json"))) return basename(root);
```

The compensation token is **`basename(ROOT)`** — the checkout directory NAME, a filesystem artifact. Verified on co-export `agents/customs-duty-drawback-specialist.md` (body carries the slug in backticks):

- `contentHash(content, "co-export")` = `3d22df2644d244dc` — compensated; what a checkout NAMED `co-export` computes (ubuntu CI checkout `<repo>/<repo>`, `Projects/co-export`) and what main's committed graph carries.
- `contentHash(content)` / `contentHash(content, "co-export-pr86-wt")` = `6eaccc6bf51a0094` — uncompensated; what the PR branch committed, because the darwin regeneration ran in a fresh worktree (house convention) whose directory name is NOT the variant slug. `reverseVariantSpans` then rewrites a token that never occurs — silently a no-op for every real slug occurrence.

So any regeneration from a worktree/temp clone bakes uncompensated hashes into the committed projection for every slug-bearing file (~12 nodes in co-export), which then fail verification in every properly-named checkout — CI included. The darwin/ubuntu correlation is incidental (fresh worktrees happen on darwin; CI runs on ubuntu).

Secondary determinism gaps found in the same audit (no current CI gate impact, same drift class): final output sorts and several discovery sorts use `localeCompare` (ICU-version/locale dependent — the script's own `compareVariantNames` v1.8.4 note calls this out), `Set`-iteration order feeds edge emission (terms, README skill catalogs), and `normalizeForHash` folds CRLF but not lone-CR line endings.

## Decision

1. **variant.json `name` field is the compensation-token SSOT** (generate-skill-graph.ts v2.3.0): `resolveVariantName()` reads `variant.json` and uses its string `name` field (the slug travels with the repo — identical in every checkout of the same project). Fallbacks preserve prior behavior: missing/unparseable `name` → `basename(root)` (v2.2.0 fixtures with `{}` / `{variant:...}` stay green); no `variant.json` → the legacy `isFleetProjectPath` nested-membership probe → `basename(root)` (Projects/<name> layout, where the directory name is the slug by construction); neither → `undefined` (root/template scope, unchanged no-op).
2. **Code-unit ordering everywhere output-affecting** (compat v1.3.0 + generator): exported `compareCodeUnit(a, b)` (plain `<`/`>` UTF-16 ordering) replaces `localeCompare` in the final node/edge sorts of both builders, `upgradeSkillGraph`, `findCapabilityDivergence`; discovery scans (`scanSkills`, `scanAgents`, procedures, decisions/ADRs, doc-citation walk, scope-graph upstream/skills/agents) sort entries before iterating; term nodes emit edges in sorted order. Effect: regenerated projections are byte-stable across OS/ICU/filesystem iteration orders (one-time reshuffle of committed JSON node/edge order; the drift gate is order-insensitive).
3. **Line endings fully folded** (compat v1.3.0): `normalizeForHash` adds lone-CR → LF after the existing CRLF → LF fold. Zero-shift for the current corpus (scan found no lone CRs) — pure hardening.

## Consequences

- Regeneration from ANY checkout shape (worktree, temp clone, CI, Projects/<name>) now produces identical hashes and byte-identical projections; dev-sync 3.89/4.65 auto-commits converge with CI recomputation.
- Hash values are unchanged for checkouts named like the slug (main branches, CI) — no mass hash churn where projections were already correct; only projections regenerated from misnamed worktrees flip back to compensated values.
- One-time byte reshuffle of committed `skill-graph.json` (node/edge order) from the sort switch; idempotent thereafter. Other fleet repos not in this train converge on their next dev-sync.
- `basename(root)` remains only as fallback, so a variant.json without a usable `name` degrades exactly as v2.2.0 did.
- Pinned by unit tests: checkout-shape invariance of `resolveVariantName` (name field wins over directory name) and hash stability across LF/CRLF/lone-CR.

## Verification

- `bun test tests/unit/variant-name-cwd-stability.test.ts tests/unit/skill-graph-hash-platform-stability.test.ts` (new) + full `bun test`.
- Root: regenerate all projections with the fixed script, `bun scripts/audit.ts` green, dev-sync pipeline PR, CI 4/4 green before merge.
- Fleet: same fixed script + regenerated projections pushed to the three blocked PR branches; ubuntu CI green (co-export real CI; co-abap/co-safety jobs were STARTING and FAILING pre-fix — after the fix they must pass; wall protocol only if a run never starts at the fixed head).
