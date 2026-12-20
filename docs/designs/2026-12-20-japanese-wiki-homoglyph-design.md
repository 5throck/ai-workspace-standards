# Japanese wiki homoglyph audit

- **Spec id**: `2026-12-20-japanese-wiki-homoglyph-design`
- **Status**: implemented
- **Source**: U-20261220-001

The audit treats ordinary fullwidth parentheses in Japanese wiki prose as confusables. Preserve the shared detector and apply an audit-only exception for those two characters under `docs/wiki/ja/` Markdown files. Use Bun's existing Markdown parser to identify paragraphs; reject HTML-bearing documents, URL-like paragraphs, code, links, marker collisions, parser failures and excessively large candidate sets. Unknown contexts remain errors. The parser is used without adding dependencies. This deliberately conservative policy does not exempt headings or ambiguous Markdown and leaves all other character classes unchanged. Tests cover prose, code, URL, HTML, malicious characters, and path boundaries. L0-to-L1 propagation delivers both audit and utility together.
