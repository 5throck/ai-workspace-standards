---
title: Japanese Style Guide (ja-JP)
lang: en
doc_type: reference
owner: i18n-specialist
verified_on: 2026-12-21
---

# Japanese Style Guide (ja-JP)

This guide governs Japanese copy across the co-newbiz UI catalogs
(`app/web-next/locales/ja.json`), wiki translations (`docs/wiki/ja`), glossary
term maps (`glossary/*.yaml`), training documents (`docs/training/ja`), manuals
(`docs/manuals/*_ja.md`), and report/export headings. It is the reference for
catalog, wiki, glossary and translation-prompt reviews. Open decision OD-7
(design 2026-12-19 multilingual coverage §15.2) is resolved to the default
register below.

## 1. Register

- **Default register: plain polite です/ます** for sentences, notices, help text
  and error messages. Do not use だ/である or casual forms.
  - Good: この画面では、選択した案件の事業性分析を確認できます。
  - Avoid: この画面では、選択した案件の事業性分析を確認できる。
- **Labels, buttons, tabs, column headers, status chips and units** stay concise
  noun phrases or verb stems — do not force です/ます onto fragments.
  - Examples: 保存 / キャンセル / 承認 / 進行中 / 該当なし / 未設定 / 取得 / 監査ログ.
- Address the reader directly and keep procedures crisp: one action per step,
  active voice, no honorific padding.
- Do not translate product names (`co-newbiz`), stage IDs (`S1`–`S12`), acronyms
  and identifiers (`WACC`, `IRR`, `NPV`, `DSCR`, `QoE`, `CAGR`, `EBITDA`,
  `ROIC`, `RAG`, `KPI`, `DD`, `FS`, `IC`, `AI`, `LLM`, `API`, `MCP`, `URL`,
  `PDF`, `CSV`, `JSON`, `ID`, `NDA`, `MNPI`, `SPV`, `HHI`, `HSR`, `CFIUS`,
  `DART`, `KSIC`, `KOSIS`, `ECOS`, `KRX`, `KRW`, `USD`), checklist/item codes
  (`lr-01`, `gf-01`, `bf-01`, `cdd-01`, `ma-01`, `tdd-01`, `rbd-05`) or code
  tokens (`new_entity`, `/deals/{id}/s1`).

## 2. Terminology

- Use the glossary termbase (`glossary/*.yaml`, `ja` locale maps) as the single
  source for domain terms. Every term with a `ja` definition in the glossary
  must keep that rendering across catalog, wiki, manual and report strings.
- Established core renderings include: Green Field → グリーンフィールド,
  Brown Field → ブラウンフィールド, Stage Gate → ステージゲート,
  Entity IC → 法人投資委員会, Group IC → グループ投資委員会,
  Kill Criteria → 中止基準, Waiver → 免除, Covenant → ローン契約条件(コベナンツ)/コベナンツ,
  Due diligence → デューデリジェンス, Synergy → シナジー,
  Value chain → バリューチェーン, Market sizing → 市場規模算定,
  RAG dimension → RAG判定次元, Data confidence → データ信頼度,
  Fallback → フォールバック, Badge → バッジ, Audit log → 監査ログ,
  Master data → マスタデータ, Glossary → 用語集, Deal board → 案件ボード,
  Flow console → フローコンソール, Training scenarios → トレーニングシナリオ.
- Keep the acronym in parentheses when the source spells a term out with its
  acronym. Proper names of companies and agencies remain in English (DART, KRX,
  KOSIS, ECOS, CFIUS, HSR, DNV, LR, ABS, KR, IMO).
- When the source pairs a Korean screen label with a backticked on-screen value,
  render the value in backticks using the Japanese UI label when one exists in
  `app/web-next/locales/ja.json`; do not invent a Japanese label that differs
  from the shipped catalog.

## 3. Punctuation and typography

- Use Japanese sentence punctuation 、。「」『』 in prose. Do not use ASCII
  commas or periods for sentence separation, except inside code, URLs, file
  paths, numbers and Latin abbreviations.
- Parentheses, colons, slashes and other ASCII-equivalent characters: use
  half-width ASCII (...) in documentation files (`docs/**`, including the wiki),
  because the repository homoglyph audit rejects full-width ASCII forms
  U+FF01-U+FF5E. Do not mix parenthesis styles in one string unless the source
  is code. (The shipped application catalog `app/web-next/locales/ja.json`
  predates the docs rule and uses full-width parentheses; follow the catalog
  when quoting a literal UI string there.)
- Quotes: use 「」 for UI notices and quoted phrases; use 『』 only for nested
  quotes or work titles.
- Keep symbols and operators from the source as written: `—`, `·`, `→`, `✓`,
  `◐`, `✕`, `▲`, `▼`, `・`, `%`, `§`, `×`, `÷`, `≥`, `≤`, `±`, and emoji.
- Line breaking: `word-break: normal`, `line-break: strict` (registry
  typography hints). Do not insert manual line breaks inside sentences; let the
  layout wrap. Long unbroken tokens use `overflow-wrap: anywhere`.
- Preferred font stack (registry): Noto Sans JP, Hiragino Sans,
  Hiragino Kaku Gothic ProN, Yu Gothic, sans-serif.

## 4. Numbers, units and dates

- Use half-width digits and Latin letters for numbers and units (`1,200件`,
  `KRW 120百万`, `3.5%`, `S1–S12`). Do not convert currency, scale or units —
  copy the source value and unit notation exactly (`KRW`, `USD`, `%`, `%p`,
  `$B`, `×100M`, `p.p.`).
- Use Japanese counters and date wording where the source is prose: 年 / 月 / 日
  (`2026年10月13日`), but keep ISO-shaped values in code spans (`2026-10-13`)
  unchanged.
- Place the unit after the number unless the source uses a prefixed notation
  such as `KRW 120M`.
- Large-number conventions stay locale-specific: the Korean 10,000/100,000,000
  scaling is Korean-only; Japanese uses 万 / 億 / 兆 where a large-number
  shorthand is needed, and otherwise renders full digits with thousands
  separators (`1,234,567`).
- Preserve ICU placeholders and formatting tokens exactly (`{date}`, `{count}`,
  `{year}`). Japanese has only the `other` plural category.

## 5. Full-width and half-width

- Letters, digits, symbols, operators, file paths, URLs, JSON keys and code
  tokens: half-width ASCII.
- Japanese prose punctuation (、。「」()): full-width.
- Katakana middle dot `・` between katakana words; keep source spacing exactly
  when a string is a concatenated fragment (leading/trailing spaces, ` — `,
  ` ({who})`, `… (`).
- Do not use full-width Latin letters/digits (ABC, 123) anywhere unless a
  literal source string requires it.

## 6. Review checklist

1. Sentences use です/ます; labels stay fragment-style.
2. Domain terms match the glossary `ja` map and the core renderings above.
3. No Korean (Hangul) outside literal seeded data names or the registry endonym
   labels for the Korean and Japanese languages.
4. Punctuation is Japanese where prose, ASCII where code/numbers; no mixed
   full-width/half-width inconsistencies.
5. ICU placeholders, rich-text tags, spacing fragments and literal UI values
   are preserved.
6. Screen labels in backticks match `app/web-next/locales/ja.json` where the
   catalog has the key.

## Related

- `glossary/_schema.yaml` and `glossary/*.yaml` — locale-map termbase.
- `app/web-next/locales/ja.json` — shipped UI catalog.
- `docs/wiki/ja/` — translated wiki.
- `docs/manuals/*_ja.md` — translated manuals.
- Design: `docs/designs/2026-12-19-multilingual-coverage-design.md` §11.4.
