---
governance_doc_id: tpl-ic-memo
layer: template
title: 投資委員会メモのテンプレート
scope: shared
enforceability: recommended
owner_agent: docs-writer
version: 1.1.0
effective_from: 2026-08-20
lang: ja
counterpart: ic-memo-template.md
---
<!--
  これはTEMPLATEです。これをもとに作成される成果物は韓国語です
  (設計セクション3、言語方針) — このファイル自体は、
  templates/が成果物ではなくコードに隣接するツールであるため、CLAUDE.md §4に従って英語のままにします。
  [角括弧]内の各フィールドは、実行時に前提条件
  レジストリ / 実行記録から入力されます。ここに、
  assumption_keyまたはdd_findingの裏付けがない数値を手入力しないでください。
-->

# [Deal Name] — 投資委員会メモ

**実行ID**: [run_id] · **基準日**: [as_of] · **バージョン**: [document.version] · **方針バージョン**: [project_policy_pin]

## 1. エグゼクティブサマリー
[2-3文:案件タイプ(GF/BF)、投資仮説、推奨事項]

## 2. RAG評価

| 評価項目 | グレード | 根拠 |
|---|---|---|
| 財務 | [grade] | [根拠 — グレードを繰り返すだけでなく、該当したルールを明記すること] |
| 市場 | [grade] | [rationale] |
| データの信頼性 | [grade] | [根拠 — プロキシチェーンを使用した場合はチェーンの信頼性グレード] |
| 規制・許認可 | [grade] | [rationale] |
| 技術・実行 | [grade] | [rationale] |
| リスク | [grade] | [rationale] |
| **総合** | **[grade]** | [該当したルール — Red-if-any-Red、Green-only-if-all-Green、それ以外はAmber] |

## 3. 財務サマリー
`run_output`を出典とするNPV / IRR / Payback / DSCR — [run_id]。シミュレーションを実行した場合はシナリオ比較表(seed: [seed])。

## 4. データの信頼性と方法論
プロキシチェーンを使用した場合:チェーン、信頼性グレード、**グレードを上げるために必要な証拠**(設計のactionable-confidence-dimensionルールに従い、単に"B grade,"とするのではなく、"what gets it to A"を示す)。

## 5. デューデリジェンスの調査結果
`value_impact`およびリンクされた`assumption_key`を含む`dd_finding`レコードの表。文章だけの調査結果は不可。

## 6. 取引ストラクチャーと資金調達(S10出力 — ADR-0106)
事業体: [direct / SPC / holdco / internal-venture spinoff / JV] · 形態: [asset / stock / mixed] · 持分: [type] · 取引構成: [primary / secondary / mixed]
四軸レビュー(四つすべてについて記入し、成果物を参照):税務ストラクチャー — [note];責任の分離 — [note];資金調達レバレッジ — [note];出口ストラクチャー — [note]。成果物参照: [deal_structure_review ref]
資金調達計画(資金の調達と使途):調達 [total] = 使途 [total] KRW millions、収支一致 [yes];資金確保の確実性を示す証拠: [参照したコミットメント文書 / 社内承認]

## 7. M&A特別事項(Brown Fieldのみ)
独占禁止法 / 顧客維持 / インセンティブ / 人事統合 / 認証の移転可能性 / 地域労働力 — 会議M5で定められた評価順序に従った六項目すべての状況(認証は最後)。

## 8. Kill Criteriaチェック
このゲートに適用されるすべてのKill Criteria条件について、合否を明示する。

## 9. 推奨事項
[人間のレビュー担当者による推奨事項 — このセクションは自動生成されない。§2のRAGグレードは*提案*であり、このセクションで人間がそれを確認または修正し、修正する場合は理由を示す。]

## 10. レビュー担当者の承認
| 段階 | レビュー担当者 | 日付 | 結果 |
|---|---|---|---|
| AI 1st(形式) | [agent_key] | [date] | [verified / could-not-verifyのリスト] |
| AI 2nd(分野横断) | [agent_key、異なる分野] | [date] | [verified / could-not-verifyのリスト] |
| 人間による最終確認 | [レビュー担当者名] | [date] | [approved / rejected / conditional] |

---
*`templates/deliverables/ic-memo-template.md` v1.0.0から生成。この文書で使用されている用語集の用語は付録に記載(自動生成、設計セクション7.3)。*
