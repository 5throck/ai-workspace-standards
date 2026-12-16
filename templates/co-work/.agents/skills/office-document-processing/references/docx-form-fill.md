---
# Korean exception (validate-md-language): English prose; §2–§4 quote the
# form's own instruction strings and count labels verbatim as evidence
# (source-material).
lang: ko
lang_reason: source-material
---

# Filling a supplied DOCX form (the lane the adapter does not cover)

OfficeCLI's `merge` fills `{{key}}` fields and `edit` addresses a path in the
DOM. A supplied form — merged header cells, a fixed label column, a content
cell sized for prose, a photo cell that says "at least two" — fits neither:
the work is authoring paragraphs inside cells and placing images. This note
records what that lane costs, measured on a real Korean form (A4, 3 pages after
filling, ~1,900 characters of body text per document).

## 1. Lane boundary

| Operation | Surface |
|---|---|
| Fill named `{{key}}` fields | adapter `docx-merge` |
| Change a known cell/paragraph value | adapter `docx-edit` (path-addressed) |
| Author multi-paragraph prose inside a form cell, insert 2+ images, control fonts and spacing | this lane (script + python-docx), then Word COM PDF export |
| Any deck | PPTX-MASTER-FIRST ladder, never this lane |

Script lane rules: do not overwrite the supplied template (write a copy), keep
the template's fonts and margins, and verify with the checklist in §4 before
export.

## 2. python-docx traps

**Merged cells appear more than once.** `row.cells` returns the same `tc` for
every grid position a merged cell covers. Deduplicate by `id(cell._tc)` when
iterating, or you will write the same content twice and wonder why counts
double. Vertical merge state is `cell._tc.vMerge` (capital M), and a cell that
participates in a merge reports it there, not as a width.

**Template cells carry layout you did not ask for.** In the form measured, the
content cell was `CENTER`-aligned with a 1.27 cm left indent at 10 pt. New
paragraphs inherit both. With Korean text and `JUSTIFY`, inherited centering
plus a short line produces the notorious "words spread across the line" look —
each line is justified to a width the author cannot see. Set alignment to
`LEFT`, and zero `left_indent` / `first_line_indent` / `right_indent` on every
paragraph you add.

**`add_picture(width=...)` silently loses to indentation.** An image wider than
the remaining line wraps to its own line, and a pair of images stacks
vertically instead of sitting side by side. The paragraph indent is part of the
available width: reset it exactly as above before inserting, and size the pair
to `available_width - gap`.

**Paired screenshots need a common aspect.** Two crops of different shapes at
the same width render at different heights and look careless. Normalize each to
a 16:9 canvas (letterbox on a dark background) before insertion, then a single
width gives a single size.

**Do not leave the form's guidance text behind.** Labels such as "write here"
or "at least two" are the form's instructions, not the content. Decide
explicitly per label whether it stays (a field-level requirement like
"1,000 characters or more" can stay and demonstrate compliance) or goes.

## 3. Character-count requirements

Korean forms often state a minimum such as "1,000자 이상". Three counts differ,
and the grader may use any of them:

| Metric | What it counts |
|---|---|
| with spaces | every character including whitespace |
| without spaces | characters excluding whitespace |
| Hangul syllables only | `[가-힣]` — the strictest |

Report all three. A document can pass the first and fail the third; if the form
does not say which it means, satisfy the strictest.

## 4. Pre-export checklist

1. Body text counts — all three metrics above, against the stated minimum.
2. Placeholder scan — search the filled doc for the template's instruction
   strings (`작성해주세요`, `최소 2장`, `(예시)`); decide each one deliberately.
3. Image count — the form's stated minimum is met, and images are the intended
   ones (not leftover crops).
4. Whitespace sanity — no double spaces or stray blank paragraphs from
   paragraph surgery.
5. Fonts — body runs carry the template's font and size, not the script
   default.
6. Export and parity — Word COM PDF, page count recorded, edited strings
   confirmed present (see `windows-acceptance-and-pdf-parity.md`).

## 5. When not to use this lane

If the receiving party will edit the document themselves, prefer the adapter's
`merge`/`edit` so the file keeps a clean, field-level edit history. This lane
is for one-way deliverables assembled from a supplied form.
