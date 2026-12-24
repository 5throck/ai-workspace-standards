---
governance_doc_id: gdl-number-format
layer: guideline
title: "Number Display Format"
scope: shared
enforceability: recommended
owner_agent: design-system-lead
version: "1.0.0"
effective_from: "2026-12-14"
lang: en
counterpart: number-format_ko.md
---

# Guideline: Number Display Format

**Layer**: Guideline (recommended — one display convention applied everywhere; a deviation states its reason at the call site)

## Context

The decider ruled on 2026-12-14 that a percentage is shown with **two decimals everywhere in the product**. Before this, precision was chosen per call site: some surfaces rendered `5.8%` and others `5.84%`, and two views of the same number could look like two different numbers.

The reason for one precision is comparability. A reader moving between screens should never have to notice which kind of percentage they are looking at — a growth rate, a share, a gap, a deviation. Uniformity is worth more than the marginal information a shorter figure carries. This guideline records that decision; it does not re-argue it.

## The rule

| What | Shown as |
|---|---|
| Every percentage in the product | Two decimals, always — `5.84%`, `16.67%`, `0.42%` |
| A difference between two percentages | Two decimals with the `%p` unit — `1.45%p` |
| A percentage that is null, undefined, NaN or not finite | An em dash `—`, never `0%` |

That is the whole rule. It covers CAGR and every other growth rate, region weights, segment mixes, shares and 점유율 columns, gap percentages, deviations in `%p`, calibration figures, scenario bands, correction and propagation surfaces, chart axis ticks and tooltips.

Two decimals is a **display** rule only. Stored values, threshold comparisons, and gate arithmetic keep full precision; rounding text never decides a gate.

## One constant, one helper

The shared formatting utility (`app/web-next/lib/format.ts`) exports `PCT_DECIMALS = 2`, `PCT_EMPTY` (the em dash a missing percentage renders as), and the two helpers that format a percentage. Every percentage on every screen goes through them.

- No call site writes `toFixed(1)`, `toFixed(2)`, or its own `Math.round(x * 100) / 100` in front of a percentage. A call-site precision literal is what produced the mixed-precision screens this rule removes.
- The helper is `formatPct(value, { unit, signed, suffix })`. `unit` states which convention the stored value uses:
  - `unit: "ratio"` (the default) is the fraction the database usually stores — `0.0584` → `5.84%`, scaled ×100 by the helper.
  - `unit: "percent"` is a value already in percentage points — `5.84` → `5.84%`, formatted as given.
- **The unit is always stated, never guessed.** The stored data carries both conventions — computed ratios (weights, mixes, CAGR bases, scenario bands) are fractions, while most stored `*_pct` fields are percentages — so the caller says which it holds. Choosing the wrong one prints `0.06%` for `5.84%`, or `584.00%`, a hundred-fold error that no reader can spot as a unit mistake. State the convention in a one-line comment at the conversion point when it is not obvious from the identifier.
- `pctPoints(value, { unit, signed })` is the same helper with the `%p` suffix, for a difference between two percentages. `suffix: ""` exists for the case where a translation string already carries the unit; `signed: true` prefixes `+` on positive values.
- If a second precision is ever needed for a technical reason, it is added as a second named constant next to `PCT_DECIMALS` with a stated reason — never as a literal at the call site. No such constant exists today.

## Worked examples

| Input | Role | Call | Rendered |
|---|---|---|---|
| `0.0584` | CAGR (ratio) | `formatPct(0.0584)` | `5.84%` |
| `16.6667` | segment share, already in percentage points | `formatPct(16.6667, { unit: "percent" })` | `16.67%` |
| `4` | calibration figure (percent) | `formatPct(4, { unit: "percent" })` | `4.00%` |
| `1.4487` | gap between two estimates (percent) | `formatPct(1.4487, { unit: "percent" })` | `1.45%` |
| `0.423` | deviation stated as a difference | `pctPoints(0.423)` | `0.42%p` |
| `-0.0004` | a value that rounds to zero | `formatPct(-0.0004)` | `0.00%` — never `-0.00%` |
| `null` | missing | `formatPct(null)` | `—` |

Note the third and last rows: `4` renders as `4.00%`, not `4%`, and a value that rounds to zero renders without a negative sign.

## `%` versus `%p`

Two units, never interchangeable:

- **`%`** is a rate or a share — a quantity in its own right. A CAGR of `5.84%`, a region weight of `16.67%`.
- **`%p`** (percentage points) is a **difference** between two percentages. A CAGR that moves from `4.00%` to `5.45%` changed by `1.45%p`, not by `1.45%`.

Writing `1.45%` for a difference is wrong even when the number is right: it describes the two quantities as comparable when one is a delta. Both units take two decimals, so the `%`/`%p` distinction is the one thing the reader still has to notice — which is exactly why the numeral before it stays uniform.

## Null, NaN and missing values

A percentage that does not exist is shown as an em dash (`—`). It is never shown as `0%`.

`0.00%` is a measurement: the analysis ran and measured nothing. `—` is an absence: no data, a division by zero, or a field that was never computed. Rendering the second as the first is a false statement about the analysis, and it is the failure this part of the rule exists to prevent. The same em dash covers `undefined`, `NaN`, `Infinity` and an unparseable string; the helper returns it without a unit.

## Dense surfaces

Chart axis ticks, narrow table columns, sparkline labels and legends follow the same rule. Two decimals is not relaxed because space is tight.

If two decimals crowd an axis, the fix is fewer ticks (`62.5%` steps become `70%`/`75%` steps at a wider interval, each still rendered `70.00%`) or a wider column. Precision is never the thing that gives way. A chart whose axis labels disagree with the table beside it reintroduces the exact problem the uniform rule removes.

## A technical figure that needs more digits

A figure that genuinely needs more precision — a rounded display would misstate the test it reports, or the value is a threshold a reader must compare digit for digit — may be shown with more digits, under three conditions:

1. The reason is stated at the call site, in one line, so the next reader does not "fix" it back.
2. It stays out of reader-facing summarised figures. A gate brief, an IC summary, an executive line never carries it.
3. It is labelled as full precision where it appears, so a reader can tell which surface they are on.

Recalibration inputs, regression coefficients and audit-trace values fall here. A market size or a CAGR never does.

## Tabular alignment

Numbers in a table column are right-aligned and set in tabular figures (`font-variant-numeric: tabular-nums`, or the existing `.col-num`/`.mono-num` classes), so digits line up vertically. This matters more at two decimals than at one, because the decimal point is now in the same place in every cell of a column — provided the column is not proportional-font. A column that mixes left and right alignment, or wraps a figure onto two lines, undoes the readability the uniform precision was meant to buy.

Units stay in the column header or caption (`CAGR (%)`, `비중 (%)`) rather than repeating on every cell, except where a cell is read in isolation (a tooltip, a chart label).

## Locale and the decimal marker

The decimal marker stays `.` in both shipped locales.

- The catalogues are `ko` and `en` only (`app/web-next/i18n/config.ts`, `locales = ["ko", "en"]`); both conventions use `.` as the decimal marker and `,` as the thousands separator. No shipped locale uses a decimal comma.
- Two screens confirm it. S1 market sizing pins a CAGR in `tests/unit/cagr-composite-basis.test.ts`, and the S8 synergy factor note (`app/web-next/lib/synergy-score.ts`) pins its growth rate in `tests/unit/synergy-rescore.test.ts`. Both render through this helper, so both emit a dot decimal — the helper fixes the count of decimals, and the locale would fix the separator.
- `formatPercent` in `app/web-next/lib/format.ts` renders through `Intl` with the locale's BCP 47 tag, so a future locale that uses a decimal comma (`de`, `fr`, `es` in the 16-locale baseline) would render `5,84%` **without any code change**. That is correct behaviour, not a violation of this rule: the rule fixes the number of decimals, and the locale fixes the separator.

So: do not hard-code the separator. Let the formatter emit it. The rule to enforce is the count of decimals, which is the same in every locale.

## What this guideline does not cover

Percentage is the only unit this rule governs. These keep their own existing conventions:

- **Money** — KRW millions, the 억/백만원 units, and their per-surface decimal conventions.
- **Market sizes in `$B`** — a size is not a percentage; two decimals there is a separate decision.
- **Dates and times** — `YYYY-MM-DD` and the date-column rules in the component catalogue.
- **Counts and identifiers** — integers, thousand-grouped counts, IDs, codes; they are not rounded.
- **Scores and grades** — RAG grades, 0–100 factor scores, checklist completion counts.
- **Assumption inputs** — the field a person types is stored at full precision; the display rule applies to what the product renders back, never to the typed value.

Applying `PCT_DECIMALS` to any of the above is over-application, not diligence.

## Where this is applied

- Recorded from the decider's ruling, 2026-12-14. Design-system level precedent for display conventions; a project-wide ADR is not required for a display rule that changes no arithmetic.
- Registered in `docs/runbooks/registry.yaml` as `gdl-number-format` so it appears in the `/library` document list.
- Pointed at from `docs/design-system/design-components.md` (screen-building rules) and its Korean counterpart, and from `docs/design-system/design-guide.md` §8 (display conventions that design-lint does not enforce yet).
- `docs/architecture/ui-spec.md` carries per-screen as-built notes with ad-hoc precision statements ("억 (2 decimals)", `impact_pct.toFixed(1)`) but no formatting-conventions section today. It is owned by the architecture agent; this guideline is the thing that section should cite once it exists.

## Source Mapping

| Claim | Basis |
|---|---|
| Two-decimal rule and its scope | Decider ruling, 2026-12-14 |
| Mixed precision before the rule | `app/web-next/components/stages/market/` call sites (`toFixed(1)` beside `toFixed(2)` on the same screen) |
| One helper, `unit` stated by the caller | `app/web-next/lib/format.ts` (`PCT_DECIMALS`, `PCT_EMPTY`, `formatPct`, `pctPoints`); reconciliation of this guideline with that signature, 2026-12-14 |
| Decimal marker `.` in shipped locales | `app/web-next/i18n/config.ts` (`locales = ["ko", "en"]`), `app/web-next/lib/format.ts` (`formatPercent`), the two pinned test suites cited above |
| Em dash for missing values | Existing screen convention (`—` for absent figures); `0%` would assert a measurement that did not happen |
| Tabular figures | `app/web-next/app/styles.css` (`.col-num`, `tabular-nums`), component catalogue's table-alignment rule |
