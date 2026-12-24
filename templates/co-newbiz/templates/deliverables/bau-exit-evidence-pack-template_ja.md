---
governance_doc_id: tpl-bau-exit-evidence-pack
layer: template
title: PMI BAU-Exit 証拠パックテンプレート
scope: shared
enforceability: recommended
owner_agent: docs-writer
version: 1.0.0
effective_from: 2026-08-23
output_type: bau_exit_evidence_pack
lang: ja
counterpart: bau-exit-evidence-pack-template.md
---
<!--
  output_type: bau_exit_evidence_pack — "PMI — the BAU-exit precondition
  evidence presented for Finance certification (ADR-0052 §B)"。作成元:
  pmi-integration-executionのステップ4(pmi-agent / pmi-planning)。使用先:
  人間によるステップ5の認証(bau-exit-certifier — 判断語彙:
  demobilization_approved | held_pending_certification |
  conditional_with_named_gaps。その判断は別のoutput_type)。
   シナジーのランレートが未認証の場合、引き継ぎは停止する(中止基準
   レジストリ:synergy_run_rate_uncertified_at_bau_handover — halt)。
   認証基準は決定済み:docs/decisions/2026-08-24-class-c-decisions.md
   (c)— certified = 確約したコストシナジーのランレートの>=90%が、年率換算した
   P&L実績においてクロージング時に固定されたベースラインと比較して達成され、連続2
   四半期(または3回の月次決算)維持され、CFOが署名し、オーナーが連署していること。
   収益シナジーは別添とする。クロージング後のベースライン変更にはCFOの承認と
   開示が必要。同じ記録にある90日間の離職率の閾値:>=10%
   エスカレーション / >=15% ステアリングによる介入 / >=20% 失敗と分類。
-->

# [Deal Name] — BAU移行完了エビデンスパック

**実行ID**: [run_id] · **プロジェクト**: [project_id] · **レビュー時点**: [as_of] · **IMO**: [integration management office] · **ポリシーバージョン**: [project_policy_pin]

## 1. シナジーのランレートに関するエビデンス(財務部門が認証する完了状況)

| シナジー項目(段階別目標から) | 確約値 | 実際のランレート | 維持月数(連続2四半期が必要) | 認証状況 | エビデンス(ADR-0058参照) |
|---|---|---|---|---|---|
| [synergy item] | [target] | [actual] | [months] | >=90% + 2Qのルールに照らしてcertified / NOT certified | [ref] |

**いずれかの行が未認証** → 引き継ぎは停止する。表現を和らげず、ここに明確に記載する:[statement]

## 2. 最初の100日間からの持ち越し事項(hundred_day_reviewから)

- 30/60/90時点のシナジーの確約値と実績:[refs to the hundred-day record]
- 重要人材の離職率と閾値の比較:決定済みの閾値(>=10% エスカレーション / >=15% ステアリング / >=20% 失敗)に対する[measured regretted attrition % at 90d] — リスク責任者へのエスカレーション状況:[status]
- 未解決の重要な判断事項:[list or "none"]

## 3. 体制縮小の準備状況

| 前提条件 | 状況 | エビデンス |
|---|---|---|
| 統合の基本方針が完了またはクローズ済み | [status] | [ref] |
| IMOの基本規程上の義務がクローズ済み | [status] | [ref] |
| クリーンチームのプロトコルが終了済み(ガン・ジャンピングのリスクが解消済み) | [status] | [ref] |
| 統制の引き継ぎ(財務/HR/IT/法務)がBAUオーナーに受け入れられている | [status] | [ref] |
| Day-1の継続性に関する項目がすべて解決済み、または担当者が割り当て済み | [status] | [ref] |

## 4. 明示されたギャップ(このパックで確認できなかったこと)

[gaps stated explicitly — the certifier's conditional_with_named_gaps option exists precisely for this list; an empty gap section must be earned, not assumed]

## 承認

| 役割 | キー | 対象 |
|---|---|---|
| 記録者 — pmi-agent | [key] | [checked scope] |
| 提出先 | bau-exit-certifier(人間のレジストリ)— 判断はbau_exit_decisionとして別途記録 | — |
