---
governance_doc_id: gov-dd-05
layer: docs-content
title: 免除·中止基準
scope: co-newbiz
owner_agent: compliance-officer
version: 1.0.0
effective_from: 2026-09-05
lang: ja
counterpart: dd-waiver-kill.md
---
# 例外が認められる場合と、完全に停止すべき場合
> **言語**: **英語** · [한국어](dd-waiver-kill_ko.md)

デューデリジェンス([the DD overview]参照)を実施する際、必須項目を完全には満たせないケースがあります。その場合、状況を踏まえて例外を認める(waiver)か、案件自体を停止する(kill criteria)かの分岐があります。この文書では、その分岐で判断に用いる基準を説明します。

## waiver — 例外は認められるが、決して安易には認めない

チェックリストで「mandatory」とされた項目を満たしていない場合、原則として次の段階には進めません。ただし、状況によっては、正式に承認された例外(waiver)があれば通過できます。ここにはルールが適用されます。

- waiverを承認する際は、**理由、承認者、有効期限**を一緒に記録しなければなりません。口頭での「we'll let it slide just this once」は認められません。
- 当初から「waiver-ineligible」に指定された必須項目には例外がありません。そのような項目を満たせなければ、waiverの対象にはならず、即座に**KILL**(停止)となります。
- 一方、「recommended」(必須ではない)項目が欠けている場合は、正式なwaiver手続きは不要で、理由を説明する記述があれば十分です。理由は、推奨項目もwaiver承認に回すと、本当に重要な必須項目に対するwaiverの審査が形骸化するおそれがあるためです。

## kill criteria — これらの条件のいずれかに該当すれば、案件は停止する

以下の状況では、プロジェクトを即座に停止します。これらは「let's take another look if we can」という助言ではなく、拘束力のあるルールです。

- 項目が信頼性の低い代替情報(proxy)によってのみ検証され、その評価がB以下であるにもかかわらず、その状態で上位の段階に進もうとしている
- waiverが一切不可能なデューデリジェンスの必須項目を満たしていない
- 事前に定められた除外ルール(Stage 4で定められたルール)に該当する選択肢しか残っていない

これらのkill criteriaのいずれか一つに該当する場合、役員や審査担当者が単独で例外を認めることはできません。例外の検討への道を開けるのは、Group Investment Committee(Group IC)による明示的な決定のみです。これは、一人の判断によって停止基準が緩められることを防ぐための安全策です。

## 🌐 外部参考情報 — 業界ではどのような場合に案件を停止するか

業界のM&Aでは、実際に案件を破談にする基準も、co-newbizと同様に、問題の**重要性**と、問題を**金額として正確に定量化できるかどうか**の二つの軸に集約されます。共通する結論は、リスクの範囲が明確で、価格調整、補償条項、またはエスクローによって契約上対処できる場合は交渉を通じて解決する一方、その規模すら測れない定量化不能な「black box」リスクからは撤退するのが合理的だというものです。一方、融資の財務制限条項違反を巡るwaiverの実務では、waiverが「limited to this single breach」であることを明確に文書化しなければならないとされています。そうしなければ、度重なる権利行使の猶予が「effectively ongoing forbearance」という黙示の合意と解釈されるおそれがあります。co-newbizがすべてのwaiverに有効期限を義務付けているのは、まさにこの失敗パターンを構造的に防ぐためです。出典と詳細は[docs/research/dd-dealbreaker-criteria.md]の文書を参照してください(調査日 2026-09-05)。

## 出典対応表

| 主張 | 根拠 |
|---|---|
| waiverルール | business-manual §checklist, skills/waiver-management |
| 六つのkill criteria | policies/group/neb-policy §4, ADR-0008 |
| 案件を破談にする基準とwaiverの実務 | docs/research/dd-dealbreaker-criteria.md |
