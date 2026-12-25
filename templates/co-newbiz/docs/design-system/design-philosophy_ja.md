---
governance_doc_id: gov-des-01
layer: docs-content
title: 設計思想と原則
scope: co-newbiz
owner_agent: design-system-agent
version: 1.0.0
effective_from: 2026-09-05
lang: ja
counterpart: design-philosophy.md
---
# このサイトの画面設計にはどのような基準が適用されますか

co-newbizのウェブサイトは、新規事業審査の全12段階(S1–S12)を網羅する単一のシステムです。画面は数十あり、各人がそれぞれのやり方で作ると、利用者は画面ごとに使い方を覚え直さなければなりません。それを防ぐため、すべての画面に共通して適用される五つの設計原則が定められています。(根拠文書:`docs/designs/2026-09-01-standard-screen-patterns-design_ko.md`、`docs/design-system/design-guide.md`)

1. **"in progress"と"decided"を決して混同させない** — 画面には二種類の指標が混在します。一つは"where things stand right now"を示す**状態**(例:In Progress、Pending)、もう一つは"who decided what"を示す**決定**(例:Approve、Reject、Required)です。両者が視覚的に明確に区別されていないと、利用者は色を見て、何かが"has already been approved"と誤解するおそれがあります。
2. **AIが提案したものと人間が決定したものを決して混同させない** — システム(AI)が推奨する値には常に"proposal"マーカーを付け、人間が実際に承認または却下する画面要素(ゲート決定カード)とは視覚的に明確に分離します。つまり、AIの推奨を、人間がすでに下した決定のように見せてはなりません。
3. **一画面、一目的** — 一覧画面は"picking"、詳細画面は"reading"、決定画面は"deciding"のためのものです。一つの画面に複数の目的を混在させると、利用者はそこで何をすべきか分からなくなります。(画面タイプの詳細な分類については、[Standard Screen Patterns P0–P5]を参照してください。)
4. **色、余白、タイポグラフィには定義済みのトークンのみを使用する** — 画面のコードに色の値を直接記述せず、定義済みのトークンのみを使用します(詳細は[Design Tokens]を参照)。これにより、後から製品全体の色やスタイルを一度に変更できます。
5. **アクセシビリティは任意ではなく、標準である** — キーボード操作への対応、スクリーンリーダー用の標準タグ、動きに敏感な人のための設定の尊重は、すべての画面がリリース前に満たさなければならない条件です(詳細は[Accessibility · Universal Design]を参照)。

## 🌐 外部参照 — "separating AI proposals from human decisions"は業界標準でもあるのか?

はい — この原則は、業界で広く使われている**Human-in-the-Loop**(人間が最終決定権を持つ)という概念と完全に一致します。AIは判断材料を提供し、実際の決定は常に人間が行い、人間の承認前に自動的に実行されることはありません。ただし、関連研究によると、この構造を設けるだけで自動的に良い結果が得られるわけではありません。AIの精度が低いときにこそ、人はかえって確認を慎重に行わなくなることがあります(自動化への慢心/過度の依存)。そのため、AIの提案と人間の決定を視覚的に分離することに加え、取るに足らない低リスクの項目すべてに人間の承認を求めて、確認者を疲弊させないことも重要です。確認するものが多すぎると、人はやがてきちんと見なくなり、ただApproveをクリックするようになります。出典と詳細は[docs/research/human-in-the-loop-ui.md]を参照してください(調査日:2026-09-05)。

## 出典の対応関係

| 主張 | 根拠 |
|---|---|
| 境界 #2の視覚的分離 | docs/adr/0106、flow.specの境界不変条件 |
| トークン優先 | docs/design-system/design-guide.md、標準画面パターン設計書 §2 |
| アクセシビリティのリリース条件 | ui-specの実装済み仕様(UD監査)、manual-authoringスキル |
| HITLの設計実践 | docs/research/human-in-the-loop-ui.md |
