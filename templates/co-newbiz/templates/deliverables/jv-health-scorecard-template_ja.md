---
governance_doc_id: tpl-jv-health-scorecard
layer: template
title: JV健全性スコアカードテンプレート
scope: shared
enforceability: recommended
owner_agent: docs-writer
version: 1.0.0
effective_from: 2026-08-23
output_type: jv_health_scorecard
lang: ja
counterpart: jv-health-scorecard-template.md
---
<!--
  output_type: jv_health_scorecard — "JV lifecycle monitor — seven-dimension
  health scorecard; weights/cadence DECIDED by
  docs/decisions/2026-08-24-class-c-decisions.md (b)".
  jv-lifecycle-governanceのステップ2(partnership-agent /
  project-review)で作成。フィールド構造はADR-0059のventure_scorecardテーブル
  (section/measure/target/actual/status + evidence_ref)に準拠しているため、記入済みの
  スコアカードは、E.4マイグレーションが完了した現在、行に1:1で対応する。
  重み:各次元のスコアは等重み/無重みで、次元ごとに警戒フラグの
  閾値を設定する(Ankura/Watermarkのフラット集計の先例)。重みの差異は
  4-6四半期分のサイクルが蓄積された後、事例横断のエビデンスに基づいて再検討する。
  頻度:四半期ごとのスコアリングサイクルを四半期ごとのJV取締役会に反映する。年次の
  詳細検討レイヤー、三年ごとの外部ガバナンスレビュー、およびイベント駆動の
  定義済みトリガーに基づく再スコアリングを実施する。加重
  合成値ではなく、生の評価を記録する。キャリブレーションに裏付けられた
  改定で変更されるまで、フラット集計ルールを維持する。
  カード全体の指標は~20を上限とする(バランス・スコアカードの規律)。
-->

# [JV Name] — 健全性スコアカード

**実行ID**: [run_id] · **プロジェクト**: [project_id] · **レビューサイクル**: [review_cycle] · **venture_class**: jv · **基準日**: [as_of]

## 七つの次元(jv-lifecycle-governance ステップ2)

各次元:2-3指標。すべての指標に目標を設定すること。目標のない指標は無効。このJVの目標が未決定の場合、推測した評価ではなく、ステータスを必ず`insufficient_evidence`とすること。

| 次元 | 指標 | 目標 | 実績 | ステータス | エビデンス(ADR-0058参照) |
|---|---|---|---|---|---|
| パフォーマンス | [measure] | [target] | [actual] | on_target / deviation / insufficient_evidence | [ref] |
| 人材 | [measure] | [target] | [actual] | [status] | [ref] |
| パートナー間の整合性 | [measure] | [target] | [actual] | [status] | [ref] |
| 意思決定の健全性 | [measure] | [target] | [actual] | [status] | [ref] |
| マイルストーンと資金調達 | [measure] | [target] | [actual] | [status] | [ref] |
| ガバナンスの健全性 | [measure] | [target] | [actual] | [status] | [ref] |
| 価値分配の対称性 | [measure] | [target] | [actual] | [status] | [ref] |

## 乖離に関する注記(単発の評価ではなく、傾向とトリガー)

各`deviation`について:[前回サイクルからの変化 · トリガーへの影響 — 指標に紐づく再編トリガー(ステップ4のメニュー)のいずれかが発動するか · 是正策と担当者]

## 頻度とレビュー

- **今回のレビューサイクル**: [サイクル — (b)の決定に従い四半期ごと] · **独立した外部ガバナンスレビュー**: 3年ごと(決定済みの頻度レイヤー)
- **反映先**: 年次戦略的資産レビュー(ステップ3)およびSection Eのポートフォリオ集計(portfolio-venture-monitoring ステップ1)

## 承認

| 役割 | キー | 対象 |
|---|---|---|
| 記録担当 — partnership-agent | [key] | [checked scope] |
| 人間のレビュアー(今期に指定されている場合) | [registry key] | verified / could not verify / needs judgment |
