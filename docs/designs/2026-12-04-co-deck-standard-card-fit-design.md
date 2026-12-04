# Standard Card Content Fit — Adaptive Scaling with Readable Floor and Pagination Backstop — Design

- **Status**: implemented (2026-12-04, T-20261203-001 — Option A shipped in gen-slides-pdf.ts v1.19.0: availBh budget, adaptive scale with re-wrap convergence, 11px/8.25pt readable floor, `(cont.)` pagination backstop, telemetry; render suite 74/74)
- **Date**: 2026-12-04
- **Owner**: architect (dispatched by PM)
- **Related**: `T-20261203-001` (normal), `templates/co-deck/scripts/co-deck/gen-slides-pdf.ts`, its render test suite, `U-20261119-007` (pre-existing baseline regression, reproducible on pristine origin/main), ADR-0065 / ADR-0070 (UI scope)
- **UI exemption**: script/docs change only, no UI surface — exempt per ADR-0065 and ADR-0070.
- **Secrecy rule**: this document contains no credential or secret value.

## 1. Problem

The standard-card renderer caps only the card's RECTANGLE, not its content. `cardMaxH = coords.PH * 0.90` (`templates/co-deck/scripts/co-deck/gen-slides-pdf.ts:2126`) bounds `cardH = min(blockH + padY * 2, cardMaxH)` (`:2165`; `blockH` assembled at `:2161`), but the bullet draw loop `bLines.forEach` (`:2177-2189`) renders every wrapped line at the fixed `LH_BULLET` starting from `cardY + padY` (`:2174`) with no fit check. Content taller than the card walks past the page bottom — the ticket's fixture overflows to about `-75.996` pt (text drawn off-page).

The 20-bullet fixture in the render suite (`templates/co-deck/scripts/co-deck/tests/gen-slides-pdf-render.test.ts:678-683`) grows the card to its 90%-page cap, and its bounds assertions (`:733-741`: every `Tm` y-coordinate with `min ys > 0` and `max ys < 540.067`) encode the invariant — those bounds currently pass only because the fixture's card sits at the cap with its LAST lines already at the edge; taller content (or any ordinary card whose wrapped lines exceed the interior) violates them. The regression is pre-existing on pristine `origin/main` (tracked as `U-20261119-007`), so this is not caused by local patches.

The codebase already has the right precedents inside this same file:

1. **Footnote placement ladder** (`:3282-3361`): try rungs from best to worst, with a never-drop invariant and a LOUD `DROPPED` counter (`footnoteDrops` init `:3166`, per-gloss `⚠ … DROPPED` log `:3362`, run summary `:3399`) pinned by tests (`:721-724`, including the readable floor rung `@8.25|9pt` regex at `:724` — the established 11px / 8.25pt floor).
2. **Diagram fit clamp** (`:2144-2145`): `availForDia` subtracts every sibling block from the cap before sizing the image.

## 2. Verified facts

| Fact | Evidence |
|---|---|
| Card height cap is 90% of page height; only the rectangle is capped. | `templates/co-deck/scripts/co-deck/gen-slides-pdf.ts:2126` (`cardMaxH`), `:2165` (`cardH = Math.min(blockH + padY * 2, cardMaxH)`) |
| Bullet draw loop renders every wrapped line at fixed `LH_BULLET` from `cardY + padY`; no fit check exists. | `templates/co-deck/scripts/co-deck/gen-slides-pdf.ts:2174` (start y), `:2177-2189` (forEach loop) |
| Content budget `totalBh` is computed but never compared against available interior height for bullets. | `templates/co-deck/scripts/co-deck/gen-slides-pdf.ts:2123` (`totalBh`), `:2161` (`blockH`) |
| Ticket fixture overflow measured at about -75.996 pt (text below page bottom). | `T-20261203-001` fixture measurement |
| Render-suite tall fixture uses 20 bullets; bounds assertions pin every text op in-page (`min ys > 0`, `max ys < 540.067`). | `templates/co-deck/scripts/co-deck/tests/gen-slides-pdf-render.test.ts:678-683`, `:733-741` |
| Footnote ladder: rungs end in a readable floor (11px / 8.25pt) and a never-reached drop rung with a loud counter and run summary. | `templates/co-deck/scripts/co-deck/gen-slides-pdf.ts:3289-3301` (ladder comment incl. 11px floor), `:3166` (counter init), `:3362` (per-gloss DROPPED log), `:3399` (run summary); pins `:721-724` |
| Diagram sizing already subtracts sibling content from the same cap. | `templates/co-deck/scripts/co-deck/gen-slides-pdf.ts:2144-2145` (`availForDia` clamp) |
| The baseline regression reproduces on pristine origin/main without local patches. | `U-20261119-007` |

## 3. Decision

**Option A (chosen): adaptive fit with a readable floor, pagination as backstop.** Every bullet appears exactly once, in-bounds; nothing is clipped, and nothing is silently dropped.

1. **Available interior height**: `availBh = cardMaxH - 2*padY - titleH - gap1`, further minus the diagram block (`gap2 + boxH + capBlockH`) and/or visual-panel block (`visTxtGap + visTxtH`) when present — reusing the `:2144` subtraction pattern so text and media share one budget.
2. **Adaptive scale**: if `totalBh > availBh`, scale `s = availBh / totalBh` and apply it to `T_BUL`, `LH_BULLET` and `LH_BULLET_GAP`; re-wrap every bullet at the new font size and recompute `totalBh`. Iterate 2–3 times (wrap width is unchanged, so re-measuring absorbs per-platform font metrics; convergence is quick because line counts grow sub-linearly with the shrink).
3. **Readable floor**: stop shrinking at the established 11px / 8.25pt rung (the same floor the footnote ladder pins in its tests). At the floor with content still over budget, paginate the REMAINING bullets onto continuation slides titled `<title> (cont.)`, rendered with the same standard-card style, until all content is drawn in-bounds. Every bullet appears exactly once across the slide + continuations.
4. **Loud telemetry**, mirroring the footnote ladder: `standard card slide N: scaled to X%` / `standard card slide N: floor hit` / `standard card slide N: paginated +M continuation slide(s)` — one line per affected slide, plus a run summary if any floor-hit or pagination occurred.

**Option B (rejected): pure pagination, no scaling.** Splits cards that are only slightly tall (a shrink to 90% would have sufficed), breaks reading flow one slide earlier than necessary, and inflates slide counts for marginal overflows. Scaling with a floor keeps readable single-slide rendering for the common case; pagination exists only so the floor never produces clipped or dropped content. Trade-off accepted in Option A: at the floor, continuation slides still appear — correctness (all text drawn in-bounds, exactly once) outranks slide-count economy.

## 4. Non-goals

- Changing `cardMaxH` (the 90% cap) or the card's visual style.
- Extending the fix to the compact/hero card paths in this change (the same draw pattern exists at `:1885` for another layout — scoped follow-up if measurements show the same gap).
- HTML deck parity for `(cont.)` slides: noted as a scoped follow-up (the HTML injector needs an equivalent continuation rule); PDF correctness lands first.

## 5. Implementation plan

| File | Action | Description |
|------|--------|-------------|
| `templates/co-deck/scripts/co-deck/gen-slides-pdf.ts` | modify | `availBh` budget (§3.1), scale-iterate loop (§3.2), floor + pagination backstop (§3.3), telemetry lines (§3.4); bump version |
| `templates/co-deck/scripts/co-deck/tests/gen-slides-pdf-render.test.ts` | modify | New fixture/pins (see §6); existing bounds assertions unchanged |
| project `scripts/co-deck/SCRIPTS.md` + L2 `scripts/SCRIPTS.md` | modify | Version rows updated at adoption (version-row discipline) |

Platform impact: Claude Code / Antigravity — none (PDF generation script only); `templates/common` — none (co-deck is variant-owned; L1 untouched).

## 6. Acceptance

- [ ] The existing 20-bullet fixture passes its bounds assertions UNCHANGED (`min ys > 0`, `max ys < 540.067`) and all ordinary-card tests keep passing — no assertion weakening.
- [ ] A text-layer assertion extracts ALL 20 bullet strings from the produced PDF (every bullet present exactly once; `extractText` contains each `bullet line N …` string).
- [ ] An overflow fixture past the readable floor paginates onto `… (cont.)` slide(s); every bullet string appears exactly once across the PDF text layer; all `Tm` y-coordinates stay in-page.
- [ ] Telemetry lines appear for scaled / floor-hit / paginated slides and are absent for untouched cards.
- [ ] CI on Linux, macOS and Windows: the re-measure loop absorbs per-platform font metrics (bounds assertions green on all three runners).
- [ ] HTML parity of `(cont.)` slides tracked as a follow-up note in the implementation PR description.

## 7. Risks

- **Re-wrap iteration instability**: shrinking the font can change wrap points non-monotonically in pathological strings (very long unbreakable tokens). Mitigation: cap at 3 iterations and accept the smallest overshoot with pagination covering the remainder — the invariant (all text in-bounds, exactly once) does not depend on convergence.
- **Pagination style drift**: `(cont.)` slides must not diverge visually from the standard card; reusing the same draw block keeps one code path.
- **Cross-platform metric drift**: per-OS font metrics differ; the scale loop re-measures widths each iteration, so the fix is metric-agnostic by construction — pinned by running the fixture on all three CI runners.

## 8. Open questions

1. Should the readable floor be exactly the footnote ladder's 11px/8.25pt rung, or a bullet-specific floor? Recommended: same rung — one floor, one pinned number, one less calibration to explain.
2. Should the compact/hero card path (`:1885` draw loop) receive the same treatment in the same PR? Recommended: separate follow-up with its own fixture, after the standard card lands.
