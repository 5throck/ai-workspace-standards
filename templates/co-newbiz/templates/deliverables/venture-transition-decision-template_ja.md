---
governance_doc_id: tpl-venture-transition-decision
layer: template
title: ベンチャー移行に関する意思決定記録テンプレート
scope: shared
enforceability: recommended
owner_agent: docs-writer
version: 1.0.0
effective_from: 2026-08-23
output_type: venture_transition_decision
lang: ja
counterpart: venture-transition-decision-template.md
---
<!--
  output_type: venture_transition_decision — "Portfolio monitoring — human
  tranche + kill/graduate decision: next_tranche_released |
  held_evidence_incomplete | graduate_to_core | reduce_or_divest |
  kill_with_learning_captured (ADR-0052 §E.2/E.3)"。作成段階:
  portfolio-venture-monitoring ステップ 3 — 人間の権限によるステップ
  (venture-portfolio-ic、procedures/_human-roles.yaml)。トランシェの判断
  と中止/昇格の判断は、ステップ-2の
  エビデンスパックに基づき、同じ場で行う。中止は、学びを記録する統制された判断であり、
  黙って資金供給を絶つことではない。このテンプレート自体が署名の場であり、PASSの押印はない。
  人間による評価は verified / could not verify / needs judgment で示す。
-->

# [Venture Name] — ベンチャー移行決定

**実行 ID**: [run_id] · **レビューサイクル**: [review_cycle] · **エビデンスパック**: [venture_transition_evidence ref] · **基準日**: [as_of]

## 1. 決定(限定された選択肢 — 必ず一つ)

**決定**: [ ] next_tranche_released · [ ] held_evidence_incomplete · [ ] graduate_to_core · [ ] reduce_or_divest · [ ] kill_with_learning_captured

**理由**(根拠となったエビデンスパックの行を引用し、単に繰り返さないこと): [2-4 sentences]

## 2. トランシェの処置(中止/昇格の判断と同じ場で完了)

- **対象トランシェ**: [stage / amount] · **前提条件の状況**: [n met / n total, per evidence pack §1]
- **held_evidence_incomplete の場合**: 特定された不足エビデンス: [items] · 再レビュー期間: [date]

## 3. kill_with_learning_captured の場合 — 学習記録(中止時の必須セクション)

- **中止前にベンチャーが検証したこと**: [learning, with evidence refs]
- **トランシェの拠出時には分かっておらず、現在ポートフォリオが把握していること**: [statement]
- **今後のゲートに向けた学びの保存先**: [ref — assumption registry / review model input]

## 4. graduate_to_core の場合 — 引き継ぎ記録

- **受け入れ先のコア組織**: [org] · **BAU-exit 前提条件の状況**: [refs] · **移管される未完了の義務**: [list]

## 5. 人間による承認(これは人間の権限によるステップ — ADR-0053)

| メンバー(venture-portfolio-ic) | 評価 | 注記 |
|---|---|---|
| [member] | verified / could not verify / needs judgment | [what could not be verified, if anything] |

沈黙を承認とみなすことは決してない。未検証の項目は明示的に記録に残す。
