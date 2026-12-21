# Japanese wiki homoglyph audit — fullwidth punctuation in prose and quoted labels

- **Status**: implemented
- **Spec id**: `2026-12-21-japanese-wiki-homoglyph-prose-design`
- **Date**: 2026-12-21
- **Source**: U-20261220-002 (upstream request from co-newbiz), extending `docs/designs/2026-12-20-japanese-wiki-homoglyph-design.md` (U-20261220-001)

## Problem

The 2026-12-20 audit-only exception for `docs/wiki/ja/**/*.md` exempted only fullwidth
parentheses (`U+FF08`/`U+FF09`) and only when they appeared in a bare paragraph that
contained no inline code, link, colon, slash or backtick. Translated Japanese wiki prose
uses the wider fullwidth punctuation set (e.g. `：`, `？`, `＋`, `／`, `＝`, `～`, `［］`)
and wraps UI labels in inline code; those files still failed the homoglyph gate with
over a thousand matches, and the 256-candidate cap rejected large translated wikis
outright.

## Design

`detectAuditHomoglyphs` in `scripts/lib/encoding-utils.ts` (v1.6.0) keeps the narrow
path scope (`docs/wiki/ja/**.md`, no `..` segments) and raw-HTML/marker fail-closed guards,
then classifies candidates in a single `Bun.markdown.render` pass:

- **Exempt codepoints** — the fullwidth punctuation/symbol subset only:
  `U+FF01–U+FF0F`, `U+FF1A–U+FF20`, `U+FF3B–U+FF40`, `U+FF5B–U+FF5E`. Fullwidth ASCII
  letters (`U+FF21–U+FF3A`, `U+FF41–U+FF5A`) and digits (`U+FF10–U+FF19`) are never
  exempt; Cyrillic/Greek confusables remain flagged.
- **Allowed contexts** — every candidate is replaced once with a private-use sentinel and
  one Markdown render reports which sentinels survive. Paragraphs, headings, list items,
  blockquotes, table cells, emphasis and inline-code spans (quoted UI labels) pass
  sentinels through; fenced/indented code blocks, links, image destinations and raw HTML
  callbacks return empty so their candidates stay flagged.
- **URL-like guard** — candidates inside an `scheme://`, `www.`, bare domain or email
  token on the source line stay flagged even when they survive rendering (covers
  autolinks/plain domains that Bun's renderer leaves as text).
- **Bounds** — raw HTML/autolink tags (`<[A-Za-z!/?]`) and existing sentinel markers fail
  closed for the whole file; candidates above 4096 per file fall back to flagging all
  matches (the old cap was 256). Path matching and normalization are unchanged.

`templates/common/scripts/lib/encoding-utils.ts` mirrors the root file; both registries
(`scripts/SCRIPTS.md`, `templates/common/scripts/SCRIPTS.md`) advance the version to
1.6.0. `scripts/audit.ts` needs no change — it already calls `detectAuditHomoglyphs`.

## Verification

- `tests/unit/japanese-wiki-homoglyph.test.ts`: prose/heading/list/table/blockquote/
  emphasis/inline-code fullwidth punctuation is exempt; fullwidth letters/digits and
  Cyrillic/Greek stay flagged; fenced/indented code, links, URLs, domains, images and
  HTML stay flagged; non-ja paths stay strict; markers and >4096 candidates fail closed.
- Local repro: the 39 `docs/wiki/ja` Markdown files in `Projects/co-newbiz` (with the
  workspace fix applied to an isolated copy) scan with zero false-positive fullwidth
  matches; legacy fixtures with inline-code quoted labels and punctuation-only prose stay
  clean while malicious/URL/HTML fixtures still fail.
- `bun scripts/audit.ts` on the workspace remains green for homoglyph checks.

## Platform impact

| Platform | Impact | Files |
|---|---|---|
| Claude Code / Antigravity / Codex | None. Audit-only library change; no agent/skill/command changes | `scripts/lib/encoding-utils.ts`, mirror |
| `templates/common` | L1 mirror updated in lockstep (version 1.6.0) | `templates/common/scripts/lib/encoding-utils.ts`, registry row |
