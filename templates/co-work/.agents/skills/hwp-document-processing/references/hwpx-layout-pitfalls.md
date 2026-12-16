# HWPX layout pitfalls — editing a filled template in place

Scope: this note is for the case where a deliverable is produced by **editing a
supplied HWPX template** (form-style reports, official forms) rather than by
generating a document from Markdown. The adapter's `fill` covers field values;
bulk cell replacement, table insertion and style normalisation do not fit that
contract and are done on `Contents/section0.xml` directly. Everything below was
learned by measuring the printed result, not by reading the specification.

Numbers are HWPUNIT: 1 inch = 7,200 units, so 10 pt = 1,000 units.

---

## 1. Editing

### 1.1 `cellMargin` is an attribute bag, not an element

```xml
<hp:tc hasMargin="1" ...>
  ...
  <hp:cellMargin left="340" right="340" top="141" bottom="141"/>
</hp:tc>
```

Writing `<hp:cellMargin><hp:top value="141"/></hp:cellMargin>` parses without
error and is silently ignored — the cell keeps its previous margins. Also note
`hasMargin="0"` disables the block entirely, so set `hasMargin="1"` together with
the attributes.

### 1.2 Column widths must be set on every row's cells

`cellSz/@width` is per cell, not per column. If the header row gets new widths
and the data rows keep the template's, the renderer reconciles the column set by
some rule of its own and the visible proportions end up matching neither
(e.g. widths of 21/43/18/18 % rendering as 30/42/14/14 %). Set the same width on
the `cellSz` of every cell in the column, and set `tbl/sz/@width` to their sum.

### 1.3 Row height is a budget, and the default margins are large

A row must hold:

```
row_height >= lines * line_height + cellMargin.top + cellMargin.bottom
line_height  = charPr.height * paraPr.lineSpacing
```

With the usual 10 pt body at 160 % line spacing, one line is 1,600 units. Many
templates ship `cellMargin top/bottom = 850`, which is 1,700 units of overhead —
a two-line cell then needs about 4,900 units, while the inherited height is often
1,765. That is exactly the "text overlaps the row above" defect. Reduce vertical
margins to roughly 113–141 and size the height from the formula above.

### 1.4 Drop stale `linesegarray` when text changes

`<hp:linesegarray>` caches line-break positions. After replacing a paragraph's
text, remove the cached `linesegarray` (and its `lineseg`) children so the
renderer recomputes them. Left in place, they produce breaks that belong to the
old text — most visibly a single character stranded on the next line.

### 1.5 Paragraph spacing via `margin/prev` is unreliable; use a blank paragraph

`paraPr/margin/prev` (space before) did not produce a reproducible gap in the
print/export path, whether written in the `hh` or the `hc` namespace. An empty
paragraph of the body style between sections renders predictably. Use the blank
paragraph when the visual separation matters.

### 1.6 A placeholder may exist in two places

Template hints are frequently duplicated: one paragraph in the cell, and one more
inside a merged row of a table nested in that same cell. Replacing "the paragraph
with that text" then leaves a duplicate copy, which prints as two overlapping
sentences. Before replacing, count how many cells contain the string
(`''.join(t.text for t in tc.iter('t'))`); if a cell also contains a nested
`tbl`, that cell's text includes the table's text and will match too.

### 1.7 Normalise styles explicitly, then re-check

Copy-pasted content drags its own `charPr`/`paraPr` in. Reassign paragraph
`paraPrIDRef` (keep `keepWithNext` for headings so they stay with their table)
and run `charPrIDRef`, then verify — see §3. Italic is a child element
(`<hh:italic/>` inside `charPr`), not a run attribute, so an italics sweep means
editing character styles, not runs.

---

## 2. What the renderer does when a cell overflows

It does not clip. Text that does not fit is drawn outside the cell border,
overlapping the neighbouring row — which is why the symptom shows up as doubled
or half-height glyphs rather than as a missing line. Two consequences:

- A cell whose content is one line too tall looks like a *styling* bug, not a
  sizing bug. Check heights first.
- Chasing the symptom in the wrong place wastes time: measure `cellSz/@height`
  against §1.3 before touching fonts.

## 3. Verifying the result

Three checks, in order, each answering a different question:

| Step | Question it answers |
|---|---|
| `validate` (kordoc) | Is the package structurally sound? |
| `audit` (adapter) | Did the template leak anything (non-black text, italics, size drift)? |
| `reverse --verify --verify-pages` (rhwp) | Does HWPX → HWP5 preserve the IR, and the page count? |
| Open in real Hancom Office | Is it right to a human reader? (the acceptance surface) |

`audit` is the only one of these that needs no pinned binary, so it is also the
one that belongs in CI. Its gate blocks on non-black text, italics and denied
strings; font-size drift is reported but never blocks, because template tables
legitimately use smaller sizes.

### 3.1 Do not judge layout from a low-DPI raster

At 90–110 dpi a two-line cell whose text touches the border can rasterise so that
the first line looks cut in half. It is antialiasing, not a layout defect. Before
"fixing" anything, re-render that region at ≥ 200 dpi, or check the extracted
text plus `cellSz` heights. Acting on the low-DPI impression led to a height that
was already correct being changed again.

### 3.2 Verify text presence, not just absence of complaints

A pass on `--verify` means nothing changed, not that the content is right. Cheap
text-level checks catch a lot: characters per page (a page with a handful of
characters is an orphaned tail or an empty page), the page on which a known
section heading appears, and whether an appendix starts on a fresh page.

---

## 4. Scope boundary — what belongs to `patch`/`fill` and what does not

| Operation | Surface |
|---|---|
| Fill named form fields in a known template | `fill` |
| Replace a body paragraph / a cell value, style-preserving | `patch` |
| Tens of cells across many tables, new nested tables, style normalisation, appended appendix sections | direct HWPX XML edit, then the §3 ladder |
| Anything that must survive as HWP5 | `reverse` with both gates |

When the work falls in the third row, keep the machine gates: run `validate` and
`audit` before conversion and `reverse --verify --verify-pages` after. An XML
edit that skips the gates produces a file that opens but should not be shipped.

## 5. Acceptance on Windows-hosted Hancom Office

When the receiving party opens the file in desktop Hancom Office, PDF export via
its COM automation is the usual acceptance aid. Two operational notes:

- `Open` can return false intermittently while another instance is running. Kill
  the process, wait, and retry; do not treat the first false as a corrupt file.
- Wrap each export in a timeout. A hung instance otherwise stalls a batch
  silently.

This is a local acceptance step, not an adapter command — the adapter's rhwp
`export-pdf` remains the reproducible renderer.

## 6. Anti-patterns

- Setting column widths on the header row only.
- Sizing a row to the number of lines without adding the vertical margins.
- Judging overflow from a 90 dpi raster.
- Replacing a placeholder without checking for a second copy inside a nested
  table.
- Padding a page count by enlarging fonts or margins — page count is a content
  outcome, never a knob.
- Shipping on `validate` alone: a structurally valid document can still carry the
  template's red sample URL on page one.
