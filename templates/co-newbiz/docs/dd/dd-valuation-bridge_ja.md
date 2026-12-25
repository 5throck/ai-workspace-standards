---
governance_doc_id: gov-dd-06
layer: docs-content
title: DD→バリュエーションの橋渡し
scope: co-newbiz
owner_agent: valuation-agent
version: 1.0.0
effective_from: 2026-09-05
lang: ja
counterpart: dd-valuation-bridge.md
---
# デューデリジェンスの結果を実際の投資判断にどう反映するか
> **言語**: **English** · [한국어](dd-valuation-bridge_ko.md)

デューデリジェンスをどれほど厳密に実施しても、その結果が実際の投資条件に反映されなければ、DDは引き出しにしまわれるだけの報告書にすぎません。この文書では、[DD指摘事項の記録ルール]に基づいて正式に記録された指摘事項が、最終的に投資委員会(IC)の承認判断にどのように反映されるかを説明します。

## 指摘事項から投資判断までの三つのステップ

1. **金額に換算された指摘事項**(`dd_finding.value_impact`、単位はKRW millions)は、各指摘事項の定量的な影響を示します。例えば、"core customer churn risk could reduce annual revenue by KRW 3 billion"というように、前の文書で説明した原則に従って数値で表します。
2. これらの金額を、先に(Stage S8で)策定した事業計画の三つのシナリオ、すなわち**downside(悲観)**、**base**、**upside(楽観)**に反映し、デューデリジェンス前には把握されていなかったリスクと機会を計画に組み込みます。
3. 調整後の結果は、投資委員会に提出する最終パッケージの財務サマリーと、投資提案全体の信頼性を示す総合**RAGグレード**(信号機方式の評価:red / amber / green)に反映されます。

## 必ず守るべき二つのルール

- **金額がなければ反映しない** — 指摘事項をICパッケージに反映するには、value_impact(金額)を付すか、それがない場合は金額に換算できない明確な理由を記載する必要があります。"discovered but unquantified"のままの指摘事項は、最終判断に反映できません。
- **情報の信頼度がグレードの上限を決める** — 財務数値がどれほど良く見えても、基礎となる情報の信頼度(data confidence)が低ければ、総合RAGグレードはその水準を超えることはできません。これは、"the numbers are good but the sources are weak."という場合に、数値だけで楽観的に判断することを防ぐための措置です。

## 🌐 外部参考情報 — 業界でも指摘事項をこのように価格に反映しているのか

はい。この仕組みは、業界のM&A実務と原則を共有しています。業界では、デューデリジェンスを通じて正常化した利益(Quality of Earnings)に倍率を適用して最終価格を算出する一方、負債類似項目はその倍率計算とは別に価格から直接控除します。2026時点では、売り手と買い手がそれぞれ独立して正常化利益を算出し、結果が10–15%以内に収束するか確認することも標準的な実務です。両者の算出結果が大きく異なる場合、その差自体が交渉上の論点となります。出典と詳細は[docs/research/dd-findings-quantification.md]を参照してください(調査日2026-09-05)。

## 出典対応表

| 主張 | 根拠 |
|---|---|
| 橋渡しの手順 | skills/dd-to-valuation-bridge, ADR-0098 |
| グレードの上限設定 | docs/governance/rag-framework.md, ic-packageルートのコメント |
| QoE橋渡しの実務 | docs/research/dd-findings-quantification.md |
