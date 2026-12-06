# Fleet Upgrade Conflict Dispositions — T-20261203-004 through -008 — Design

- **Status**: implemented (2026-12-07; upgrade dispositions `fd4497628` and fleet ports `c093a9b4f`; T-20261203-004..-008 all done).
- **Date**: 2026-12-04
- **Owner**: architect (dispatched by PM)
- **Related**: tickets `T-20261203-004`, `T-20261203-005`, `T-20261203-006`, `T-20261203-007`, `T-20261203-008` (normal/high mix); fleet gate context `T-20261203-002`; landed companions `T-20261203-003` (i18n-specialist equivalence), `T-20261203-010` (dry-run prompt bypass), `T-20261203-009` (sync lock) — all via PR #2347; `scripts/upgrade-project.ts` disposition flags; `docs/designs/2026-12-02-security-docs-consolidation-design.md` §5 (C5/OQ5); ADR-0065 / ADR-0070 (UI scope)
- **UI exemption**: script/docs change only, no UI surface — exempt per ADR-0065 and ADR-0070.
- **Secrecy rule**: this document contains no credential, secret, or key value. `.env.sample` variable NAMES are referenced, never values.

## 1. Problem

The fleet upgrade train (`T-20261203-002`) requires a 16-project dry-run with ZERO conflict rows before per-project upgrade PRs run. Fleet diff inspection (2026-12-04) adjudicated every open conflict into five tickets. This design records the disposition for each conflicted path — which side wins, which content must be ported to the template first, and which "conflicts" are actually bookkeeping — so the upgrade runs are mechanical. Two dispositions require template-side ports BEFORE the project-side adoption; everything else is a straight `adopt-template`, a no-op, or a tombstone KEEP.

Fleet gate context (already in force): one upgrade PR per project; no concurrent syncs in the same repository; the i18n-specialist equivalence, dry-run prompt bypass, and sync-lock companions landed via PR #2347. The upgrade tool's conflict override is `--disposition adopt-template[=glob]` (`scripts/upgrade-project.ts:1901`, parser `:2067-2075`), and tombstones are never overridden by an adoption grant (`:893`).

## 2. Verified facts

| Fact | Evidence |
|---|---|
| Disposition override flag is `--disposition adopt-template[=glob]`; an adopt grant flips the default to deliver; tombstone wins over adoption. | `scripts/upgrade-project.ts:1901` (semantics comment), `:2067-2075` (parser), `:893` (tombstone guard) |
| The delivery walk dedupes script sources via `scriptSourceMap` (variant-preferred precedence). | `scripts/upgrade-project.ts:6255-6258` |
| `templates/co-architect/.env.sample` does NOT exist; the project copy carries the CAD variable block under a preserved-by-upgrade header. | path check 2026-12-04 (No such file); fleet diff inspection `T-20261203-005` |
| `templates/co-design/docs/security.md` does NOT exist (removed by the security-docs consolidation); canonical is `templates/common/docs/_common/security.md` delivered with OVERWRITE. | path checks 2026-12-04; `docs/designs/2026-12-02-security-docs-consolidation-design.md` §5 |
| `templates/co-design/docs/co-design.context.md` has the generic playground rule but zero esbuild/GHSA content — the planned playground-gap port never landed. | `templates/co-design/docs/co-design.context.md:149` (rule 5, generic); grep: no `esbuild`/`GHSA` mentions |
| Template `gen-slides-pdf.ts` is v1.18.0 (PR #2343 hardened upstreaming of the project's own patch; strict `cover_scrim_rgba` validation, `bgDrawn` guard); the project copy is v1.17.0 with `LOCAL-PATCH(upstream-request: U-20261202-002)`. | `templates/co-deck/scripts/co-deck/gen-slides-pdf.ts:1` (v1.18.0 header), `:3` (v1.17.0 LOCAL-PATCH history line) |
| Fleet project copies verified by md5/byte-diff in the 2026-12-04 inspection (per-ticket findings below). | fleet diff inspection 2026-12-04, tickets T-20261203-004 … -008 |

## 3. Decision — per-ticket dispositions

### 3.1 T-20261203-004 — co-abap / co-export / co-safety: `scripts/generate-skill-graph.ts`

All three project copies are byte-identical to the PRE-47a22db55 template v2.3.0 (md5 `146ee89b`) — stale drift, zero project-specific content. **Disposition: adopt-template** (template v2.3.1 carries the variant.json identity fix already upstream). No port required.

### 3.2 T-20261203-005 — co-architect (4 paths)

| Path | Finding | Disposition |
|---|---|---|
| `scripts/dependency-audit.ts` | project v1.3.0 verbatim vs template v1.4.0 (352 diff lines, zero project-only) | **adopt-template** |
| `.mcp.json` | byte-identical to `templates/common/.mcp.json` — stale baseline bookkeeping only | **adopt / no-op** (content-identical; adoption clears the baseline row) |
| `.env.sample` | template content + 69 appended co-architect-specific variables (CAD_LLM_*, ZWCAD_PATH, k-law OC key, CAD_COUNTRY=KR, CAD Agent server, locale) under a "preserved by upgrade" header; NO template counterpart exists | **PORT-TO-TEMPLATE**: create `templates/co-architect/.env.sample` carrying the CAD variable block (variant overlay, names + placeholders only), then adopt the common base |
| `docs/security.md` (tombstoned) | template-departed by the security-docs consolidation (§5); project copy byte-identical to the old common text | **adopt common copy** (tombstone stands; the delivered file is the consolidated canonical) |

Note: `Projects/co-architect/.mcp.json.sample` (364 B) is project-owned; the upgrader ignores it — no action.

### 3.3 T-20261203-006 — co-newbiz (4 scripts) + co-game (1 script)

All five are old-version drift or already-upstreamed LOCAL-PATCHes:

- `audit.ts` v2.75.0 → template v2.76.0 (ADR-0110) — **adopt-template**
- `pre-commit.ts` v1.14.0 → template v1.16.0 — **adopt-template**
- `constitution-scrub.ts` v1.3.1 → template v1.3.2 (self-scan guard) — **adopt-template**
- `skill-lifecycle-audit.ts` v1.15.0 → template v1.16.0 (hub-consumed scopes) — **adopt-template**
- co-game `skill-lifecycle-audit.ts`: BOTH sides v1.16.0, comment/brace-only diff, logic identical — **adopt-template** (resolves the cosmetic diff to zero)

### 3.4 T-20261203-007 — co-deck (4 paths + 2 bookkeeping rows)

- `scripts/co-deck/gen-slides-pdf.ts`: project v1.17.0 with `LOCAL-PATCH(upstream-request: U-20261202-002)` vs template v1.18.0 — PR #2343 hardened the upstreaming of the project's own patch (strict `cover_scrim_rgba` validation, `bgDrawn` guard). **Disposition: adopt-template**; the LOCAL-PATCH marker retires with the adoption (upstream promotion complete).
- **"Listed twice" explained**: the delivery walk dedupes script sources via `scriptSourceMap` (`scripts/upgrade-project.ts:6255-6258`); the apparent duplication comes from FROZEN `deliverables/**` snapshots (v1.13.1 / v1.14.9) inside the project. **Do NOT sync those** — they are point-in-time deliverable copies, not live scripts. At adoption, update the two SCRIPTS.md version rows (L2 `scripts/SCRIPTS.md` and `scripts/co-deck/SCRIPTS.md`) to 1.18.0.
- `pdf_layout_spec.json`: only diff is the `frame._comment` string (geometry identical after PR #2343) — **adopt-template**. Note: the 7 `baselines/*.png` project baselines differ — same re-measure family; regenerate at adoption (render side, out of this train's conflict scope).
- Two `.gitkeep` files under `deliverables/assets`: byte-identical / zero-byte, matching baselines — **confirm canonical, no-op**.
- Tombstoned `.mcp.json` (templateVersion 0.30.0, confirmed deletion intent): **KEEP the tombstone** — it guards re-delivery of the common MCP seed that co-deck deliberately deleted. The `:893` guard already prevents an adoption grant from overriding it; no flag is passed for this path.

### 3.5 T-20261203-008 — co-design `docs/security.md`

Template/co-design copy removed by the security-docs consolidation; canonical is `templates/common/docs/_common/security.md` delivered with OVERWRITE. The project copy's only unique content is the Dependency Overrides advisory detail (GHSA-67mh-4wv8-2f99 esbuild dev-server CORS citation and the "known gap" playground nested-install sentence); the floors match exactly. The consolidation design's C5 left the advisory-difference check to the security-expert (OQ5) and planned porting the playground-gap sentence to `templates/co-design/docs/co-design.context.md`, which has NOT landed (that file has the generic playground rule at `:149`, zero esbuild/GHSA mentions).

**Disposition: PORT-TO-TEMPLATE, then adopt:**
1. Add the playground nested-install gap sentence to `templates/co-design/docs/co-design.context.md` (bump its version) — the one sentence of unique advisory knowledge, preserved in the variant's context doc.
2. Adopt the common `docs/security.md` (OVERWRITE delivery).
3. The advisory-citation difference (co-design's dev-server CORS citation vs the common file's Windows path traversal citation) is covered by the identical floors — record it as a note, and flag the security-expert OQ5 confirmation as part of implementation verification.

## 4. Execution plan

1. **Template-side ports land first, as ONE workspace-root PR**: create `templates/co-architect/.env.sample` (§3.2), extend `templates/co-design/docs/co-design.context.md` (§3.5). This PR is reviewed independently so the per-project runs consume final template state.
2. **Per-project upgrade runs, one PR per project** (no concurrent syncs in the same repository), passing dispositions the way the tool supports: `--disposition adopt-template` (optionally `=glob` to scope the grant) for the adopt rows in §3.1–§3.4; tombstone paths need no flag (the guard at `:893` stands); no flag is passed for no-op rows.
3. **Re-run the 16-project dry-run** and require zero `CONFLICT` rows (the acceptance gate of `T-20261203-002`).
4. Adoption bookkeeping included in the project PRs: SCRIPTS.md version rows for co-deck (§3.4), baseline regeneration note, LOCAL-PATCH marker retirement for U-20261202-002.

| File | Action | Train |
|------|--------|-------|
| `templates/co-architect/.env.sample` | create | workspace-root PR (step 1) |
| `templates/co-design/docs/co-design.context.md` | modify | workspace-root PR (step 1) |
| `Projects/co-abap`, `Projects/co-export`, `Projects/co-safety` | upgrade run (adopt-template) | per-project PRs (step 2) |
| `Projects/co-architect` | upgrade run (adopt-template; .env.sample re-bases onto common after the port) | per-project PR (step 2) |
| `Projects/co-newbiz`, `Projects/co-game` | upgrade run (adopt-template x5) | per-project PRs (step 2) |
| `Projects/co-deck` | upgrade run (adopt-template; SCRIPTS.md rows; tombstone KEEP; deliverables untouched) | per-project PR (step 2) |
| `Projects/co-design` | upgrade run (adopt common docs/security.md after the context-doc port) | per-project PR (step 2) |

Platform impact: Claude Code / Antigravity — none (templates, upgrade tooling and project scripts only); `templates/common` — no common-side content change (the two ports are variant-owned overlays).

## 5. Acceptance

- [ ] Every disposition in §3.1–§3.5 executed via the mechanism named there (adopt-template grants, no-op confirmations, tombstone KEEP paths untouched).
- [ ] The 16-project dry-run logs show ZERO `CONFLICT` rows after the template ports land.
- [ ] The two PORT-TO-TEMPLATE items are verified content-preserving: the co-architect CAD block diff shows all moved variable names verbatim in `templates/co-architect/.env.sample`; the co-design diff shows the playground nested-install gap sentence verbatim in `templates/co-design/docs/co-design.context.md`.
- [ ] co-deck adoption leaves `deliverables/**` untouched (diff proves no change under `deliverables/`) and retires the U-20261202-002 LOCAL-PATCH marker.
- [ ] The tombstoned `.mcp.json` in co-deck stays tombstoned (no re-delivery of the common MCP seed).
- [ ] Security-expert OQ5 confirmation recorded in the co-design project PR description.

## 6. Risks

- **Ordering hazard**: running project upgrades before the template-side PR lands would adopt stale templates and re-conflict the two ported paths. Mitigated by the hard step order (§4.1 before §4.2) and the dry-run re-check (§4.3).
- **`.env.sample` port loss**: variable names with inline comments could drift during the move. Mitigation: the acceptance requires the verbatim diff check; values are placeholders only, so no secret material moves.
- **Frozen-deliverable regression**: a future delivery-walk change could start syncing `deliverables/**` snapshots. The co-deck adoption PR records the exclusion decision so the next fleet inspection re-confirms it.
- **Tombstone misuse**: an operator "helpfully" passing `--disposition adopt-template` for the co-deck `.mcp.json` would be blocked by the `:893` guard — keep the guard test pinned.

## 7. Open questions

1. Should the co-deck baseline PNG regeneration (§3.4) happen in this fleet train or in the card-fit fix train (`docs/designs/2026-12-04-co-deck-standard-card-fit-design.md`)? Recommended: the card-fit train — regenerating baselines twice in one week is waste; the fleet train only clears the CONFLICT rows.
2. Should `Projects/co-architect/.mcp.json.sample` (364 B) be adopted into the template as a documented sample, or stay project-owned? Recommended: stay project-owned — it is a host-specific convenience file with no template-level contract.
