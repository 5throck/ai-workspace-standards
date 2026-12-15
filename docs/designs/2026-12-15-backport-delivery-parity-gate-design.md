# Backport Delivery Parity Gate

- **Spec ID**: `2026-12-15-backport-delivery-parity-gate-design`
- **Status**: implemented
- **Date**: 2026-12-15
- **Owner**: Template Architect (Design Gate Row 0)
- **Related**: `docs/designs/2026-12-05-co-consult-investment-feasibility-design.md`
  (amendments 2026-12-14 and 2026-12-15), `docs/designs/2026-12-09-fleet-l2-l1-backport-design.md`
  (R2 exclusion), trail learning 2026-12-14 "A delivered skill is verified by
  content parity with its source, never by presence", T-20261214-004
  (completion-evidence shadow soak, not-before 2026-12-20), ADR-0074.

## Problem and evidence

An upstream request ticket `tickets/governance/U-20261204-001.yaml` was
resolved `--outcome fixed` with the summary "investment-feasibility-review
delivered to the co-consult variant template". The template copy
(`templates/co-consult/skills/investment-feasibility-review/SKILL.md`, PR
#2383 / commit `7c58ea444`, 2026-12-05) was a 103-line rewritten v1.0.0
adaptation of the 158-line v2.2.1 project source. It silently dropped the
operational rules of the method: IFERROR/units/periods/cached-value modeling
checks, the mandatory search behind every "not material" risk verdict, the
least-reliable-input breakeven gate, the 10-section report skeleton, and the
feedback-iteration step. The later fleet backport pass excluded the skill as
"already ships" by presence alone
(`docs/designs/2026-12-09-fleet-l2-l1-backport-design.md` R2). The project
still carried `<!-- LOCAL-PATCH(upstream-request: U-20261204-001) -->`. The
template was corrected on 2026-12-14 (PR #2589, carry v2.2.1) and raised to
2.2.2 on 2026-12-15 (PR #2612).

Existing signals missed it for structural reasons:

| Existing check | Location | Why it missed the regression |
| --- | --- | --- |
| Upgrade `pendingBackport[]` | `scripts/upgrade-project.ts:4810-4867`, written at `:12059` / `:12523`; types in `scripts/lib/upgrade-policy.ts:2061-2080` | `PROJECT_AHEAD` is a WARN in the upgrade log; no code requires a consumer verdict. It is also a snapshot from the last upgrade run: the co-consult manifest still records `2.2.1 vs 1.0.0 firstSeen 2026-12-06` after the template was fixed. |
| Delivered-version sweep | `scripts/verify-delivered-versions.ts:256-263` | Only emits `stale` when project version `<` template version (`cmp(pv, tv) < 0`). It has no project-ahead or content-parity finding, and it is not wired into `/sync` (`dev-sync` runs `audit.ts`). |
| Ticket completion evidence | `scripts/ticket.ts:1797-1808`; `scripts/helpers/ticket-store.ts:1810-1873` | `move done --evidence` is still `shadow` (T-20261214-004). Upstream done tickets carrying `upstream.resolution` are explicitly excluded from the missing-evidence backstop. `resolve <U-id> --outcome fixed` writes free-text `summary` with no content verification. |
| Backport detector E1 | `scripts/detect-backport.ts:20-23, 452-456, 475-477` | A `LOCAL-PATCH(upstream-request: U-…)` marker carrying a real U-id is intentionally report-only ("already filed"), so a surviving marker is never proof the loop closed. |
| Variant skill registry test | `tests/unit/variant-skills-registry.test.ts:71-110` | Only checks that `SKILLS.md` rows agree with each skill's own frontmatter. |
| Delivery gates generally | — | No check compares L2 project source content against the L1 template copy in the project → template direction. |

Measured evidence (normalized non-empty body lines, frontmatter
`version`/`last_reviewed` and HTML markers removed; see §Decision for the
metric):

| Pair | Project source body lines | Template body lines | Project lines covered in template | Coverage |
| --- | --- | --- | --- | --- |
| Bad v1.0.0 copy (`7c58ea444`) vs project v2.2.1 | 78 | 56 | 3 | **0.038** |
| Good v2.2.2 copy (current template) vs project v2.2.1 | 78 | 83 | 77 | **0.987** |

The good copy differs from the project source only by the sanctioned
adaptations: `version`/`last_reviewed` bookkeeping, removed `<!-- LOCAL-PATCH
… -->` marker, `## Output` → `## Output Format`, an added `## Related
Skills` section, and one extended `Cached values` bullet. The bad copy
covers 3.8% of the project lines; the good copy covers 98.7%.

## Decision and scope

Adopt a deterministic **project-source → template-copy delivery parity
check** as a new pure helper, wired fail-closed into upstream-ticket closure
(`ticket.ts resolve --outcome fixed`) and exposed after the fact as a
report-only `ticket.ts doctor` arm.

### Parity metric

New pure module `scripts/lib/delivery-parity.ts` (no filesystem, no clock):

1. **Normalization** (`normalizeContentForParity`): trim and collapse internal
   whitespace, drop blank lines. Before splitting:
   - strip `<!-- LOCAL-PATCH(...) -->` marker lines (bookkeeping that has no
     meaning inside the delivering template);
   - strip the frontmatter bookkeeping scalar lines `version:` and
     `last_reviewed:` (the rest of the frontmatter stays content);
   - map the sanctioned heading alias `## Output` → `## Output Format`.
   Template-only additions (e.g. `## Related Skills`) are naturally ignored
   by the containment metric below; they do not fail the check.
2. **Version comparison** (`compareSemver`): template frontmatter `version`
   `<` project source `version` is an immediate `version-behind` finding,
   independent of content coverage.
3. **Content containment** (`projectLineCoverage`): multiset containment —
   count of normalized project body lines found in the normalized template
   body, divided by the project body line count. Fail as `content-diverged`
   when coverage `< 0.85` (`PARITY_MIN_PROJECT_LINE_COVERAGE`). 0.85 tolerates
   up to 15% legitimate line edits (the good 2.2.2 copy is 0.987, with one
   line edited and one canonical section added) while rejecting any rewritten
   adaptation (the bad copy is 0.038).
4. **Missing template copy** (`not-delivered`): in-scope project path has no
   effective template copy. (The failure class includes claiming delivery
   while the file was not delivered at all.)

Parity scope (`isParityScopePath`): markdown deliverable definition files —
`skills/**/*.md` excluding any `SKILLS.md` registry/index, and
`agents/**/*.md`. Explicitly out of scope: aggregate/registry files
(`skills/SKILLS.md`, `variant.json`, READMEs), scripts/code, config/JSON —
their template copies legitimately diverge by variant or project composition
(e.g. `templates/co-consult/skills/SKILLS.md` is a 31-line curated registry
while the project's is a 105-line generated index, coverage 0).

### Integration points

1. **Closure gate — `scripts/ticket.ts` `case "resolve"` (lines 1446-1480).**
   When `--outcome` is `fixed`, before calling `setUpstreamResolution`:
   read the ticket (`readTicket(dir, bareId)`), take
   `upstream.project`, `upstream.variant`, `upstream.affected_paths`.
   For each in-scope affected path present under
   `Projects/<project>/<path>`, resolve the effective template copy as
   `templates/<variant>/<path>` when present, else `templates/common/<path>`.
   Run `evaluateDeliveryParity`. Any finding → `fail(...)` (exit 1) with a
   closed finding list: path, reason code (`version-behind`,
   `content-diverged`, `not-delivered`), versions/coverage numbers, and the
   remedy: "carry the project source text into the template copy with only
   canonical section adaptations (or bump template version ≥ project source
   version), then re-run resolve". Refusal happens before
   `setUpstreamResolution`, so no ticket write or status transition occurs.
   Paths absent on the project side are skipped (nothing to compare);
   non-`fixed` outcomes (`rejected`, `local-only`, `duplicate`) are not
   gated; `ok`/skip lines for non-scope paths stay silent.
2. **Post-hoc re-check — `scripts/ticket.ts` `case "doctor"` (report-only
   arm).** Scan live done tickets with
   `upstream.resolution.outcome === "fixed"` and re-run the same live
   content comparison against the current workspace files. Print findings;
   never mutate, never change the exit code (matches every other doctor arm;
   archived tickets are out of scope, as in other doctor arms). This makes
   existing closures re-checkable without retroactively failing anything.
3. **Shared helper only.** `scripts/lib/delivery-parity.ts` is the single
   derivation for both call sites (and for the unit suite). No change to
   `verify-delivered-versions.ts` in this implementation; extending it later
   to consume the same helper is allowed as a complementary check but is not
   required (see Alternatives).

### Existing tickets and pending fleet entries

- **Open `U-*` tickets:** unaffected until resolution; a `fixed` closure is
  checked at that moment.
- **Existing done tickets:** never edited, never reopened. `doctor` reports
  current-state divergences as advisory output only; exit code unchanged.
  `U-20261204-001` now re-checks clean (template 2.2.2, coverage 0.987).
- **Pending `PROJECT_AHEAD` manifests (10 entries, 6 skills across
  `co-abap` 1 script, `co-consult` 1 skill, `co-design` 3 skills, `co-price`
  1 skill, `co-work` 1 skill + 3 scripts):** left untouched (no manifest
  rewrite). They are not a gate input because they are a stale upgrade-time
  snapshot (co-consult still says `2.2.1 vs 1.0.0`). The `doctor` live check
  is the source of truth and will show co-consult clean while surfacing the
  genuinely divergent in-scope skills (e.g. `i18n-audit` coverage 0.038,
  `i18n-layout` 0.759) for manual triage; scripts stay out of scope.
- Scope limits: only live tickets (not archive), only in-scope paths that
  exist in both trees (plus project-present/template-absent as
  `not-delivered`), no historical backfill failures.

### Alternatives

| Option | Benefit | Cost | Decision |
| --- | --- | --- | --- |
| **A. Pure parity helper + `ticket.ts resolve` fail-closed gate + report-only doctor arm (chosen)** | Catches the regression at the only moment a delivery claim is recorded; deterministic, pure, testable; re-checkable after the fact; ignores sanctioned adaptations. | Adds a gate to closure; threshold needs calibration and open-risk review. | **Select.** |
| B. Two-way `verify-delivered-versions.ts` (project-ahead finding) | Reuses an existing verifier; catches divergence at audit time. | Manifest/snapshot-based and only knows files in the manifest; not wired into `/sync`; does not gate ticket closure, so the same bad closure could still land. | Complement later, not primary. Adopt only via the shared helper. |
| C. Gate on manifest `pendingBackport[]` `PROJECT_AHEAD` | Existing writer already records project/template versions. | Stale until the next project upgrade; co-consult still reads `1.0.0` after the fix; absent on projects that never upgraded. | Reject as gate input. |
| D. Gate on surviving `LOCAL-PATCH` markers | Existing detector finds markers. | Marker is optional (template removes it by design); existing E1 treats a U-id marker as report-only; proves a marker, not content parity. | Reject as primary; doctor remains independent. |
| E. Byte-equality between project source and template copy | Trivial to implement. | Brittle: fails every sanctioned heading/section adaptation (the good 2.2.2 copy differs in 6 places) and legitimate template canonical sections. | Reject. |
| F. Refuse on any content difference (no threshold) | Strictest. | Same brittleness as E; the one-line 2.2.2 edit would fail. | Reject. |

Trade-off rationale for A and 0.85: the bad copy scores 0.038 and the good
copy 0.987 — a 0.925 gap, so 0.85 sits far from both. Exact byte equality
would have blocked the legitimate 2.2.2 amendment, so a contained-line
threshold is required. Because the threshold could still misjudge a
deliberate wholesale rewrite, the remedy is explicit: keep the template
carrying the project text (the 2026-12-14 ruling) and make content changes
in the project source first where they belong.

## Platform Impact

| Platform | Impact |
| --- | --- |
| Claude Code | None at runtime. `ticket.ts` is an L0-only workspace script; the gate runs in the workspace root terminal. |
| Gemini / Antigravity | None; no platform instruction or mirror changes. |
| Codex / `.agents` / `.hermes` | None; template skill mirrors are out of scope for this gate (canonical skill files only). |
| `tickets/governance/` | Existing ticket records untouched; refusal blocks new writes only. |
| `Projects/<p>/.claude/last-upgrade-delivery.json` | Untouched; no manifest rewrites. |

## Implementation plan

Exact files and symbols:

1. **New `scripts/lib/delivery-parity.ts` v1.0.0** (pure, no fs/clock):
   - `PARITY_MIN_PROJECT_LINE_COVERAGE = 0.85`
   - `normalizeContentForParity(text: string): string[]`
   - `parseSemver(version: string): [number, number, number] | null`
   - `compareSemver(a: string, b: string): number`
   - `frontmatterVersion(text: string): string | null`
   - `projectLineCoverage(projectText: string, templateText: string): { covered: number; total: number; ratio: number }`
   - `isParityScopePath(rel: string): boolean`
   - `evaluateDeliveryParity(input: { path: string; projectText: string; templateText: string }): DeliveryParityFinding[]` where finding is `{ path, code: "version-behind" | "content-diverged" | "not-delivered", detail }`.
2. **`scripts/ticket.ts`** (header version bump, v1.x+1):
   - resolve case (1446-1480): import `readTicket` (already imported via ticket-store at line 276), `evaluateDeliveryParity`, `isParityScopePath`; add a helper `resolveEffectiveTemplatePath(workspaceRoot, variant, project, rel)` (variant template first, then `templates/common`); run the gate on `outcome === "fixed"` before `setUpstreamResolution`; refuse with `fail()` naming findings + remedy.
   - doctor case (1527+): add report-only "Backport delivery parity" arm over live done `fixed` upstream tickets.
3. **`scripts/SCRIPTS.md`**: update the `ticket.ts` row version/note; add `lib/delivery-parity.ts` row if the table lists libs (mirror existing lib row convention).
4. **Tests**:
   - `tests/unit/delivery-parity.test.ts` (pure):
     - normalization strips `version`/`last_reviewed`, `LOCAL-PATCH` markers, maps `## Output` → `## Output Format`, preserves body content;
     - regression fixtures (bad v1.0.0 103-line copy vs project v2.2.1 158-line source) → `version-behind` + `content-diverged` (coverage ≈ 0.038 < 0.85);
     - good v2.2.2 copy vs project v2.2.1 → zero findings (coverage ≈ 0.987 ≥ 0.85, 2.2.2 ≥ 2.2.1);
     - template-only canonical section (`## Related Skills`) addition → pass;
     - identical content with template version < project version → `version-behind`;
     - `isParityScopePath`: `skills/x/SKILL.md` and `agents/pm.md` in scope; `skills/SKILLS.md`, `scripts/x.ts`, `variant.json` out of scope.
   - `tests/unit/ticket-resolve-delivery-parity.test.ts` (CLI fixture in temp workspace):
     - bad template copy + `resolve --outcome fixed` → exit 1, ticket stays non-done with no `upstream.resolution`;
     - good copy → exit 0, ticket `done` with resolution;
     - `--outcome rejected` → gate skipped;
     - project-present/template-absent → refused `not-delivered`;
     - out-of-scope path (e.g. `skills/SKILLS.md`) does not block;
     - doctor arm on a done fixed ticket with diverged live copy prints the finding and exits 0 without mutation; after fixing the copy prints clean.

## Acceptance criteria

- A future `U-*` ticket resolved `--outcome fixed` whose affected in-scope
  template copy was rewritten like the bad v1.0.0 copy is refused (non-zero
  exit, no ticket write), with a message naming the path, `version-behind` /
  `content-diverged`, the measured coverage/versions, and the remedy.
- Resolving a ticket whose template copy carries the project source plus
  sanctioned canonical adaptations (the v2.2.2 shape) succeeds.
- `isParityScopePath` excludes registry/index and code paths; a fixture with
  only `skills/SKILLS.md` affected resolves without a parity refusal.
- `ticket.ts doctor` re-checks existing done `fixed` upstream tickets
  live and report-only (exit 0, no mutation).
- Existing done tickets and pending fleet manifests are untouched.
- Unit tests for the helper and the CLI gate pass; typecheck and
  `bun scripts/audit.ts` pass.

## Accessibility

Not applicable: this change adds a workspace governance script gate and
tests; it delivers no interactive UI or rendered surface.

## Open risks

- **Threshold brittleness.** A legitimate template copy that rephrases more
  than 15% of the project's non-empty lines (or restructures line-for-line
  without matching exact normalized lines) would be refused. Bound: the
  established ruling is that the template carries the project text with only
  canonical section adaptations, and the failure message gives the exact
  coverage so an operator can see the delta. Re-calibrate the constant only
  with fresh measured evidence, not ad hoc.
- **Line-level metric misses same-line subtlety.** Edits inside a line that
  is replaced count the original project line as uncovered (good: strict),
  but a template could keep a line while changing a word in place only if the
  line no longer matches — which is counted as missing. No hidden tolerance.
- **Scope excludes code/scripts.** A script adaptation that drops behavior is
  not caught at resolve time. Script delivery is covered by tests and version
  surfaces; widening scope later requires separate threshold evidence (current
  script pairs measure 0.797 and 0.886, so 0.85 is not calibrated for code).
- **Doctor arm sees pre-existing divergences.** Current pending skills such as
  `i18n-audit` and `i18n-layout` will be reported. That is visibility, not a
  block; triage them separately.
- **Stale manifest remains.** `PROJECT_AHEAD` entries survive until the next
  project upgrade. The gate intentionally does not read them, so no stale
  data can produce a false pass or false block.
- **`ticket.ts` resolution paths outside the CLI.** Only `ticket.ts resolve`
  calls `setUpstreamResolution`; if a future MCP/server path adds resolution,
  it must call the same helper.
