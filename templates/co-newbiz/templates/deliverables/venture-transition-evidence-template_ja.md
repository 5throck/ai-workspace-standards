---
governance_doc_id: tpl-venture-transition-evidence
layer: template
title: ベンチャー移行エビデンスパックのテンプレート
scope: shared
enforceability: recommended
owner_agent: docs-writer
version: 1.0.0
effective_from: 2026-08-23
output_type: venture_transition_evidence
lang: ja
counterpart: venture-transition-evidence-template.md
---
<!--
  output_type: venture_transition_evidence — "Portfolio monitoring —
  stage-transition evidence pack: tranche preconditions, obligation
  tracking, exit-path evaluation, time-boxed windows (ADR-0052 §E.2/E.3)".
  portfolio-venture-monitoringのステップ2(process-governance-
  manager / project-review)が作成。このパックは、人間がステップ3で
  判断するための証拠であり、決定は含まない。決定記録は、専用テンプレートを持つ別の
  出力(venture_transition_decision)である。
-->

# [Venture Name] — ステージ移行の証拠パック

**Run ID**: [run_id] · **レビューサイクル**: [review_cycle] · **提案された移行**: [from stage] → [to stage] · **venture_class**: [class] · **基準日**: [as_of]

## 1. トランシェの前提条件(段階的資金提供の規律に従う)

| 前提条件 | ステータス | 証拠(ADR-0058参照) |
|---|---|---|
| [前提条件 — 例:マイルストーン達成 / rbdチェックリストrbd-08..rbd-13に基づくTRL-MRLの証拠 / オプション価値とステージプレミアムの比較を記録(rbd-15)] | met / not_met / insufficient_evidence | [ref] |

次のステージへの資金提供のみとし、いずれのトランシェも後のステージの資金を前倒しで拠出しない。

## 2. 義務の追跡(出資責任)

| 義務 | 担当者 | 期限 | ステータス | 証拠 |
|---|---|---|---|---|
| [ベンチャーのガバナンス文書に記載された義務] | [party] | [date/window] | on_track / overdue / disputed | [ref] |

## 3. 出口経路の評価(有力な選択肢だけでなく、六つの選択肢を評価)

| 選択肢 | 今サイクルの見立て | 発動条件 | 証拠 |
|---|---|---|---|
| 中核事業に統合 | [reading] | [conditions] | [ref] |
| 独立事業 | [reading] | [conditions] | [ref] |
| スピンアウト | [reading] | [conditions] | [ref] |
| 保有比率を引き下げる | [reading] | [conditions] | [ref] |
| 売却 | [reading] | [conditions] | [ref] |
| 中止(学びの記録を伴う) | [reading] | [conditions] | [ref] |

## 4. 期間が限定された機会

[今サイクルに終了する機会:例:決定期限、オプションの失効日、資金拠出要請日 — それぞれを逃した場合の結果を明記]

## 5. 繰り越される逸脱とリスク

[集約結果(ステップ1)から:この移行に重要な未解決の逸脱を、それぞれ証拠の参照先とともに記載]

## 承認

| 役割 | キー | 対象範囲 |
|---|---|---|
| 記録者 — process-governance-manager | [key] | [確認した範囲 — 検証できなかった事項を明示] |
