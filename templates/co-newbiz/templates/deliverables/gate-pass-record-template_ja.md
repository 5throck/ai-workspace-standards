---
governance_doc_id: tpl-gate-pass-record
layer: template
title: ゲートパス記録テンプレート
scope: shared
enforceability: recommended
owner_agent: docs-writer
version: 1.0.0
effective_from: 2026-08-23
output_type: gate_pass_record
lang: ja
counterpart: gate-pass-record-template.md
---
<!--
  output_type: gate_pass_record (procedures/_output-types.yaml) — "Stage-gate
  pass/fail record incl. the applicable Kill Criteria results"。以下で作成される:
  stage-gate-governance スキルの下でのすべてのゲート移行時(13の手順が
  これを参照)。TEMPLATEは英語のままとする(CLAUDE.md §4)。
  これから作成される成果物は、言語ポリシーに従い韓国語とする。[Bracketed] フィールドには
  実行記録から入力する。次のいずれにも裏付けられていない結果を手入力してはならない:
  kill_criteria_evaluation 行、compliance_check 行、または記録された
  免除。証拠の規律(GAO-20-48G):信憑性、客観性、
  信頼性、有用性 — 以下の各フィールドは、ゲートにおいて
  これら四つのいずれかを可視化するために存在する。
-->

# [Deal Name] — ゲート通過記録

**実行ID**: [run_id] · **手順**: [procedure_key] v[procedure.version] · **ゲート**: [gate] · **基準時点**: [as_of] · **ポリシーバージョン**: [project_policy_pin]

## 1. ゲート判定

**判定**: [ ] Go · [ ] Kill · [ ] Hold · [ ] Recycle  *(選択肢は固定 — Hold/Recycle は、エビデンスが未成熟な技術投資において想定される結果であり、例外ではない)*

**根拠**: [判定を繰り返すのではなく、判断の根拠となったエビデンスを引用した2-3文]

## 2. 中止基準の結果(3つの数値による記録)

**宣言済み [N_declared] / 適用対象 [N_applicable] / 完了 [N_completed]** — `getRecordedEvaluation`(ADR-0058)より。`never_evaluated` のスコープは承認ではなく、以下に記載しなければならない。

| 基準 | 適用可否 | 結果 | エビデンス(ADR-0058参照) |
|---|---|---|---|
| [criterion_key] | applicable / not_applicable(理由) | pass / fail / never_evaluated | [doc:/src:/https: 参照] |

**未評価の基準の解決**:各`never_evaluated`行には、その項目を解決した明示的な人間の判断が記録されている(沈黙は決して解決ではない)。

## 3. 上書き記録(Kill Criteriaへの該当が上書きされた場合のみ)

| 基準 | 該当のきっかけとなった所見 | 上書きの判断 | Group ICの記録 |
|---|---|---|---|
| [criterion_key] | [所見 + 証拠の参照先] | [明示的な判断の文言] | [記録の参照先 — 何もしなかったことによるデフォルトまたは暗黙の上書きは無効] |

## 4. 成果物とチェックリストの完全性

**必須チェックリスト項目**:[M_completed] / [M_required]完了 · **有効な免除**:[免除の参照先または "none"]
*(compliance-monitoringのゲートチェック結果。項目は完了または免除によって満たされ、省略によって満たされることはない)*

## 5. 証拠の品質(GAO-20-48G)

- **信憑性**:[情報源が明記され、主張に関して適格か?]
- **客観性**:[該当する場合、レビュー担当者は作成者から独立していること — 技術的証拠については推進者ではないレビュー担当者]
- **信頼性**:[検証可能な参照先。実行記録に基づいて再現済み、または再現可能]
- **有用性**:[この記録は、レビュー担当者が実際に問うゲートの問いに答えているか?]

## 6. 承認

| 役割 | 名前/キー | 判断への入力を確認済み |
|---|---|---|
| [記録者 — エージェントキー] | [キー] | [確認した内容の範囲] |
| [人間の権限者 — このゲートが人間によるものである場合は登録キー] | [キー] | [署名欄:verified / could not verify / needs judgment] |
