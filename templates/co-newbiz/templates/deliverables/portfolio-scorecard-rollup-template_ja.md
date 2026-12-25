---
governance_doc_id: tpl-portfolio-scorecard-rollup
layer: template
title: ポートフォリオ・スコアカード集計テンプレート
scope: shared
enforceability: recommended
owner_agent: docs-writer
version: 1.0.0
effective_from: 2026-08-23
output_type: portfolio_scorecard_rollup
lang: ja
counterpart: portfolio-scorecard-rollup-template.md
---
<!--
  output_type: portfolio_scorecard_rollup — "Portfolio monitoring —
  bifurcated financial/strategic metrics rollup over the venture portfolio
  (ADR-0052 §E.1)"。portfolio-venture-monitoringのステップ1で作成
  (group-review-agent / portfolio-fit-assessment)。フィールド構造は
  ADR-0059のventure_scorecardテーブルを反映(実行単位、レビューサイクルの時系列、
  venture_class別の内訳、指標ごとの目標は必須)。20-30%のCVC
  ベンチマーク確率は例示。セクションファミリーごとの指標は約20個が
  上限。目標のない指標は無効(代わりにステータスをinsufficient_evidence
  とする)。
-->

# ベンチャーポートフォリオ — スコアカード集計

**実行ID**: [run_id] · **レビューサイクル**: [review_cycle] · **ポートフォリオの対象範囲**: [今サイクルの対象ベンチャー、それぞれのventure_classを明記: driving / enabling / emergent / passive / jv] · **基準日**: [as_of]

## 1. 財務セクション

| venture_class | ベンチャー | 指標 | 目標 | 実績 | ステータス | 根拠(ADR-0058参照) |
|---|---|---|---|---|---|---|
| [class] | [venture] | [例: IRRとハードルレートのスプレッド / 現金投資利回り / マイルストーン計画に対する投入資本 / 売上成長率 / ステージで正規化した評価額] | [target] | [actual] | on_target / deviation / insufficient_evidence | [ref] |

## 2. 戦略セクション

| venture_class | ベンチャー | 指標 | 目標 | 実績 | ステータス | 根拠(ADR-0058参照) |
|---|---|---|---|---|---|---|
| [class] | [venture] | [例: 実施した紹介 / 製品・パートナーシップ・JVにつながる学びの進展(先行指標と遅行指標) / ステージ進行率 / 中止・卒業件数] | [target] | [actual] | [status] | [ref] |

## 3. クラス別集計(クラス別に報告し、一括化しない)

| venture_class | 件数 | on_target | deviation | insufficient_evidence | 注記 |
|---|---|---|---|---|---|
| driving / enabling / emergent / passive / jv | [n] | [n] | [n] | [n] | [クラスレベルの見解] |

## 4. ベンチマークの枠組み(例示)

CVCの成功確率は20-30% — この範囲が示唆する水準を超えてベンチャーに資金を提供する場合は、明確な根拠をここに記載する必要がある: [根拠または"n/a"]。

## 5. インプットと出所

- 今サイクルの対象となるGate `gate_pass_record`の成果物: [refs]
- インプットとなるJVスコアカード(jv-lifecycleステップ2): [refs]
- PMIシナジートラッカーのインプット(該当する場合): [refs]

## 承認

| 役割 | キー | 対象 |
|---|---|---|
| 記録担当 — group-review-agent | [key] | [確認済みの範囲] |
| 連携先 | portfolio-venture-monitoringステップ2(エビデンスパック) → ステップ3(人間によるICの意思決定) | — |
