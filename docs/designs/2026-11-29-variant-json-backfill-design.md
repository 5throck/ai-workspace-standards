# Design: variant.json seed-when-absent delivery reclassification + standing-project backfill

- **Spec ID**: `2026-11-29-variant-json-backfill`
- **Date**: 2026-11-29
- **Author**: Automation Engineer (Design Gate Row 0)
- **Status**: implemented for the root half (2026-12-07; `scripts/lib/upgrade-policy.ts` v1.58.0 moved `variant.json` into `ADD_IF_MISSING_FILES`). The standing-project backfill PRs (co-hr, co-news) remain open project-side. Basis: adjudication T-20261129-006 resolution 2026-11-29, owner-authorized processing, approved in-train the same day.
- **Tickets**: U-20261129-003 (from Projects/co-hr), U-20261129-004 (from Projects/co-news); adjudication T-20261129-006 (layer ruled L1)
- **Related**: DEC-20261107-01 (`docs/fleet-membership.json` — co-abap-plugin exclusion), `docs/designs/2026-09-24-scaffold-identity-overview-design.md` (docs/project.md add-if-missing precedent), `docs/designs/2026-11-21-co-utility-dedup-and-adoption-role-design.md` (consumption gate, flag-present-only)

## 0. Conclusion

Both upstream tickets report the same L1 defect: `variant.json` — the registry SSOT consumed by the fleet tooling (skill_manifest, hub consumption declarations, designLint per-variant override, lifecycle state) — is classified in `scripts/lib/upgrade-policy.ts` `PROJECT_STATE_FILES` ("exists in projects but is never template-delivered"), so the upgrade engine preserves-but-never-creates it and pre-stub projects lack it forever. The adjudication (T-20261129-006, done 2026-11-29) ruled the layer **L1** and prescribed the fix this design implements: reclassify `variant.json` to **ADD_IF_MISSING_FILES** semantics (seed-when-absent / withhold-when-present) and backfill the two standing projects from their variant templates.

Every ticket claim was re-verified against the tree before this design; one additional verified contributor the tickets missed is recorded in §1.3, and its remediation is scoped as an explicit non-goal (§5).

## 1. Problem (verified evidence)

### 1.1 The gap

- `Projects/co-hr/variant.json` and `Projects/co-news/variant.json` do not exist; `git log --all -- variant.json` is empty in both repos — never present at any point in history (delivery gap, not local deletion). Both projects were scaffolded via the legacy `new-project` path (`chore: initial scaffold (new-project)` initial commits).
- 14 variant-derived fleet projects DO carry `variant.json`; template copies `templates/<variant>/variant.json` exist for all 16 variant templates and are valid JSON with no `{{token}}` placeholders (checked).
- `Projects/co-abap-plugin` also lacks the file and stays that way **by design** — DEC-20261107-01 rules it a Claude Code plugin distribution project, not a template-derived variant; the exclusion is already recorded in `docs/fleet-membership.json` `excluded[]` and enforced by `scripts/lib/fleet.ts` (the sole membership code path), so no automated wave reaches it. This design does not change that.

### 1.2 The classification defect (verified)

`scripts/lib/upgrade-policy.ts` v1.57.0 line 692: `PROJECT_STATE_FILES = new Set(["package.json", "bun.lock", "bun.lockb", "package-lock.json", "variant.json"])` — `resolveClaim("variant.json")` returns `{ policy: "PROJECT_STATE", pass: "(project state)" }`, which sits near the top of `resolveClaim` and wins over every delivery branch. The L1 twin `templates/common/scripts/lib/upgrade-policy.ts` is byte-identical today and must stay so.

Consumers silently degrade when the file is absent (all verified): `scripts/generate-skill-graph.ts:219` keys scope detection on `existsSync(join(root, "variant.json"))` and falls back to the Projects-path heuristic; `scripts/dev-sync.ts:1777` gates worktree-prep / project-scope on the same probe; `scripts/design-lint.ts` forwards a project's `variant.json designLint` override only when present; `scripts/upgrade-project.ts` reads the project manifest for skill gates ("projects without variant.json ungated"). Tooling degrades instead of failing loudly.

### 1.3 Additional verified contributor (beyond the ticket text)

The legacy `new-project` scaffold path **actively deletes** the project's `variant.json` after delivery: `scripts/helpers/scaffold-markers.ts` `NEW_PROJECT_CLEANUP_FILES` (and `NEW_PROJECT_WORKSPACE_ONLY_FILES`) lists it, and `new-project.ts` §final-cleanup removes `projectDir/variant.json` — the same "variant.json is workspace-only" misconception the PROJECT_STATE classification encodes. `adopt-plan.ts` `deliveredThenRemoved: ["variant.json"]` mirrors it. The newer `create-l3-scaffold` path instead writes the file (stub render), and `adopt-project` seeds it with a `consumption` stamp — the ecosystem's actual intent (14 projects have it, validate-templates Check 2 requires it template-side). Fixing the `new-project` cleanup list is an **explicit non-goal** here (scaffold-parity surface, separate gate); the upgrade-side seed below heals any affected project at its first upgrade, so the defect stops being permanent either way.

## 2. Reclassification design

One list move in `scripts/lib/upgrade-policy.ts` (+ the byte-identical L1 twin), versioned v1.58.0:

- Remove `"variant.json"` from `PROJECT_STATE_FILES` (its remaining members — `package.json`, `bun.lock`, `bun.lockb`, `package-lock.json` — stay).
- Add `"variant.json"` to `ADD_IF_MISSING_FILES` (joining `docs/project.md` and the three `.trail/` wiring files). `resolveClaim("variant.json")` now returns `{ policy: "ADD_IF_MISSING", pass: TEMPLATE_TREE_SYNC_PASS }`.

### 2.1 Exact mechanics (existing engine code, no engine change)

The TEMPLATE TREE SYNC pass already owns the ADD_IF_MISSING branch (`scripts/upgrade-project.ts`, seeded-branch block):

- **Project copy absent** → the template's effective-tree copy (`templates/<variant>/variant.json`; variant wins over common in `iterEffectiveTemplateFiles`) is copied into the project; decision row `NEW` — "add-if-missing seed delivered (absent from the project)"; recorded in the delivery manifest.
- **Project copy present** → withheld; decision row `SEED_SKIP` (INFO) — the file is project-owned content from that moment. A project with local `variant.json` edits keeps theirs byte-for-byte (withhold-when-present).
- **Tombstone guard** fires before every seed as usual (a deliberately deleted, previously delivered copy is not silently re-seeded).
- Walker coverage: `variant.json` lives at each variant template's root, so the effective-template walk enumerates it for every variant project; `templates/common` carries no copy.

### 2.2 Why NOT force-deliver (project-wins doctrine)

`variant.json` is project-operated state once delivered: `upgrade-project` reads the *project's* copy for the consumption gate (flag-present-only), skill-manifest gates and prune safety; `design-lint` forwards project overrides; `beta-lifecycle-variant-sync` writes `betaLifecycleSummary` into the project copy. A project may legitimately pin its own lifecycle block, register adopted skills, or stamp `consumption` — a SYNC/OVERWRITE claim would clobber exactly those edits on every upgrade (the `docs/context.md` regression class). ADD_IF_MISSING is the only policy that both closes the absence gap and preserves the project-wins contract; it is the same ruling the ecosystem already made for `docs/project.md` (v1.12.0) and the `.trail/` wiring (v1.38.0).

### 2.3 Downstream claim consumers — no behavior regressions (verified)

- `detect-backport.ts`: E2 surface is literal `SYNC` (unchanged); E3's delivered-content set already includes `ADD_IF_MISSING`, so a future project `variant.json` edit joins the retired-token scan — semantically correct now that the file is delivered content. E4/`PROJECT_STATE` skip arm untouched (not a managed surface).
- `resync-audit.ts` `mergeDeliveryPolicy` maps only MERGE_MANAGED/JSON_MERGE/SCHEMA_MERGE — returns null for ADD_IF_MISSING, unchanged.
- `verify-prompt-integrity.ts` fleetParityCarveOut admits LOCKED/MERGE_MANAGED only — unchanged.
- `check-upgrade-coverage.ts`: the placeholder check and JSON-health gates now cover `templates/*/variant.json` — both pass today (no tokens; valid JSON; validate-templates Check 2 already enforces manifest health template-side).

### 2.4 Activation effects when the seed lands (monitored, not blocking)

Seeding the registry SSOT activates what the file declares. Verified safe for co-hr/co-news: the consumption gate is flag-present-only and neither template manifest carries `consumption` (upgrade stays a normal fleet target); skill prune gains *precision* (manifest-registered skills stop looking "unregistered"); `designLint`/`hub.consumes` declarations activate — the post-backfill audit run (§6) watches for new findings caused by activation.

## 3. Tests

1. **Classification pins** (`tests/unit/upgrade-policy.test.ts`): `resolveClaim("variant.json")` → `{ policy: "ADD_IF_MISSING", pass: "TEMPLATE TREE SYNC" }`; `variant.json` removed from the PROJECT_STATE pin list; the other PROJECT_STATE members keep their classification (guarding neighbors).
2. **Neighbor guard** (`tests/unit/upgrade-policy-scripts-snapshot.test.ts`): drop `variant.json` from the "former PROJECT_STATE neighbors" pin list; `package.json`/lockfiles stay PROJECT_STATE.
3. **Engine fixtures** (`tests/unit/upgrade-tree-sync.test.ts`, existing engine harness, apply mode):
   - a fixture project **without** `variant.json` gets the template copy seeded — file exists post-run, byte-identical to `templates/co-develop/variant.json`, delivery decisions record the add-if-missing NEW row;
   - a fixture **with** a project-authored `variant.json` (distinct content) keeps its own bytes and the run records SEED_SKIP (withhold), never a NEW/copy row for the path;
   - dry-run parity: the absent-file scene reports the seed without writing.
4. **Exclusion invariance** (`tests/unit/upgrade-policy.test.ts`): `lib/fleet.ts` still excludes `co-abap-plugin` (`excludedFleetIds` / `isFleetMember` false) — the reclassification must not and does not reach non-member projects through any automated path (fleet machinery is the sole dispatch surface).

## 4. Rollout

Root first, projects ride the same train (the tooling degradation is live; waiting for the next scheduled wave would leave co-hr/co-news degraded for weeks):

1. **Root PR** (this train): policy reclassification + tests + this design/spec, landed through the gated pipeline (audit + unit suite + spec-check), merged after real CI.
2. **One-shot migration, riding this train**: immediately after the root merge, `Projects/co-hr/variant.json` and `Projects/co-news/variant.json` are backfilled from `templates/co-hr`/`templates/co-news` at origin/main (byte-identity verified against the template), landed as standalone project PRs **left open** (their CI wall is intermittent; merging is the wall train's business). Once the root fix is delivered to a project by any later wave, the engine guarantees the file from then on — the manual backfill only front-runs that first wave.
3. Upstream tickets resolved `fixed` (root PR as the fix URL; project PRs noted open).

## 5. Non-goals

- `new-project.ts` / `adopt-plan.ts` cleanup-list entries for `variant.json` (§1.3): a scaffold-path fix with its own parity harness; the upgrade seed makes the gap self-healing, so the cleanup entries can be revisited with the scaffold-parity batch that owns `NEW_PROJECT_CLEANUP_FILES`.
- co-abap-plugin: excluded by DEC-20261107-01; no upstream request filed, none needed.
- Any merge/SCHEMA-style variant.json delivery: the file is small, whole-file, and project-operated; add-if-missing is sufficient.

## 6. Acceptance

- Full unit suite green; the three new/updated fixture behaviors pass; classification pins updated.
- `bun scripts/audit.ts` (spec-check included) green with this spec registered `approved`.
- After backfill: `contained-run` audit in both projects shows no new findings caused by the file's activation (any finding triaged before merge of the project PRs).
- co-abap-plugin untouched.
