---
governance_doc_id: tpl-partner-dd-report
layer: template
title: パートナーデューデリジェンス報告書テンプレート
scope: shared
enforceability: recommended
owner_agent: docs-writer
version: 1.0.0
effective_from: 2026-08-23
output_type: partner_dd_report
lang: ja
counterpart: partner-dd-report-template.md
---
<!--
  output_type: partner_dd_report — "Deal-shape chain P2 — seven-workstream
  partner DD report with deal-shape recommendation (ADR-0052 §A)"。
  deal-shape-chainのステップ3(partnership-agent /
  partner-due-diligence、ゲートP2)で作成。調査結果はP3の形態決定
  (独自の出力であるdeal_shape_decision)とチェーンの中止基準に反映される。
  手順上の必須証拠項目:
  当該パートナーの他の提携先のうち少なくとも二社を参照する。技術ワークストリームの証拠は
  rbdチェックリスト(rbd-08..rbd-15)に従う。テスト、環境、成果物を具体的に明示し、
  推進者ではないレビュアーを置く(GAO-20-48Gの規律)。
-->

# [Partner Name] — パートナー・デューデリジェンス報告書

**実行ID**: [run_id] · **チェーンステップ**: deal-shape-chain P2 · **想定形態(P1/P0から)**: [shape] · **基準日**: [as_of]

## ワークストリームの調査結果(七項目)

| # | ワークストリーム | 調査結果 | 重大度 | 証拠(ADR-0058参照) |
|---|---|---|---|---|
| 1 | 法務 / 権原 | [finding:知的財産権の所有権、負担、訴訟を含む] | green / amber / red | [ref] |
| 2 | 技術 — 当社の次のゲートに照らしたTRL/MRLの証拠 | [finding:具体的に明示されたテスト、環境、成果物、および推進者ではないレビュアーを含む] | [severity] | [ref] |
| 3 | 協業能力 | [finding] | [severity] | [ref] |
| 4 | 財務 | [finding] | [severity] | [ref] |
| 5 | 事業上の利益相反(競合の重複) | [finding] | [severity] | [ref] |
| 6 | 文化 | [finding] | [severity] | [ref] |
| 7 | 撤退 / 可逆性 | [finding:提携が失敗した場合の事業停止・撤退の選択肢を含む] | [severity] | [ref] |

## 提携実績(必須証拠項目)

当該パートナーの他の提携先のうち少なくとも二社を参照:
| 参照したパートナー | 関係 | 結果・教訓 | 出典 |
|---|---|---|---|
| [partner 1] | [context] | [outcome] | [ref] |
| [partner 2] | [context] | [outcome] | [ref] |

## redの調査結果 → 中止基準の確認

[redの調査結果をチェーンの中止基準に照らして確認する(パートナーDDのredの調査結果は中止基準に反映される)— 基準、適用可能性、結果、証拠。該当がなければ「no red findings」と記載。]

## 取引形態の推奨(P3への入力であり、決定ではない)

**推奨形態**: [license-in / co-development / minority investment / JV / full M&A / recycle] · **五つの基準について**: 支配の必要性 [reading] · 知的財産上の立場 [reading] · リスクにさらされる資本 [reading] · 撤退の選択可能性 [reading] · 市場投入までの時間 [reading] · **根拠**: [2-3文]

## 承認

| 役割 | キー | 表示先 |
|---|---|---|
| 記録者 — partnership-agent | [key] | [確認した範囲 — 検証できなかった事項を明示] |
