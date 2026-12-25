---
lang: ja
counterpart: process-flow.md
---
# プロセスフロー — 新規事業検討プロセス(生成文書)

> **⚠ この文書は生成物です。** `process/flow.spec.yaml`(SSOT, ADR-0074)から
> `bun scripts/co-newbiz/generate-process-flow.ts`によって生成されます。このファイルを
> 直接修正しないでください — 修正は仕様で行い、本文書は参照用としてください。
> 設計思想・原則・ベストプラクティスについては、`docs/design-system/design-guide.md`とADR-0074を参照してください。


## プロセスフローの概要

S1 市場分析 → S2 機会発掘 → S3 シナジー・戦略的適合性 → S4 進出方式の決定 → S5 自社進出(greenfield専用) → S6 対象候補の発掘(brownfield専用) → S7 対象の選定(brownfield専用) → S8 事業性分析 → S9 デューデリジェンス・検証 → S10 投資構造の設計 → S11 投資審査・実行 → S12 事後管理

エンティティのライフサイクル:
- opportunity: S1 → S2 → S3 → S4 → S5 → S6 → S7
- project: S8 → S9 → S10 → S11 → S12

## ゲートの定義

### Screening (screening)
**判定基準**
- 市場の魅力度が受容基準以上である
- 戦略的適合性のknock-out項目をすべて通過した
- シナジースコアが合意基準を満たしている

**Kill基準**
- 市場に構造的な魅力がない(縮小+コモディティ化)
- データの信頼性が判断不能な水準である
- 戦略的適合性のknock-outに不合格

**リソース決定**: Screening通過時にPre-FSの予算トランシェを開始

### Pre-FS (pre_fs)
**判定基準**
- トラック(グリーンフィールド/ブラウンフィールド)の決定根拠が記録された
- トラックごとの後続検討に必要な入力が存在する(greenfield: 能力評価、brownfield: Target Universeの定義)

**Kill基準**
- 進出方式が決定されていない

**リソース決定**: FSの本格検討にリソースを割り当て

### Target Screening (target_screening)
**判定基準**
- Target Company Short Listが存在する
- すべてのLong List候補にランキングまたは除外理由が記録された
- 最終候補リストの候補がknock-outスクリーニングを通過した

**Kill基準**
- knock-out通過候補が0件である(スクリーニングの結果、進出可能な対象がない)

**リソース決定**: 最終候補リスト対象の事業性分析にリソースを割り当て

### FS (fs)
**判定基準**
- 定量化されたBusiness Case(NPV/IRR/BEPまたはバリュエーションの範囲)が存在する
- 事前に定義された事業目標基準(グループ/系列会社マスターデータ、ADR-0114)を満たしているかどうかが、基本シナリオに基づいて確認された
- brownfield: 対象別の比較分析と人による対象選定の記録(target_selection)が存在する

**Kill基準**
- 基準収益率を下回ることが基本シナリオで確認される

**リソース決定**: DD着手のためのリソースを割り当て

### DD (dd)
**判定基準**
- 必須チェックリスト項目がすべて充足/該当なし/例外処理された
- 未解消の必須項目の不充足が0件である

**Kill基準**
- waiverが不可能な必須項目の不充足が継続

**リソース決定**: 投資審議資料の作成にリソースを割り当て

### 法人投資審議委員会 (entity_ic)
**判定基準**
- 投資審議資料が完備された
- 人による最終承認が必須の成果物についてreviewed_byが記録された
- ゲートスナップショットの確認が理由とともに記録され、別の担当者(entity-ic-reviewer)のcountersignによりGOが有効になった
- IC委員会のセッションが存在し、その議事録(確定版または草案)がICパッケージで参照された

**Kill基準**
- 必須成果物が未承認

**リソース決定**: Entityレベルでの投資推奨

### グループ投資審議委員会 (group_ic)
**判定基準**
- 法人投資審議委員会の承認が先行している
- グループの観点からポートフォリオ適合性が検討された
- ゲートスナップショットの確認が理由とともに記録され、別の担当者(group-ic-reviewer)のcountersignによりGOが有効になっており、グループICの範囲に未解消の条件がない
- IC委員会のセッションが存在し、その議事録(確定版または草案)がグループICパッケージで参照された

**Kill基準**
- グループレベルでの差し戻し

**リソース決定**: 最終投資の実行

## 設計原則とエージェントオーケストレーション

このプロセスはAgentic-first、Human-finalの原則で運用される — エージェントがステージを実行・推奨し、人はIC承認と例外時の介入のみを行う(docs/design-system/design-guide.md、ADR-0074)。

**ステージ別の担当エージェント(オーケストレーターがActivitiesのagentフィールドを実行)**

- S1 市場分析: `market-intelligence-agent`
- S2 機会発掘: `market-intelligence-agent`, `greenfield-agent`
- S3 シナジー・戦略的適合性: `process-governance-manager`, `market-intelligence-agent`, `risk-officer`, `greenfield-agent`, `brownfield-agent`, `financial-analyst`
- S4 進出方式の決定: `pm`, `valuation-agent`, `certification-agent`, `legal-counsel`
- S5 自社進出: `greenfield-agent`, `financial-analyst`
- S6 対象候補の発掘: `brownfield-agent`, `market-intelligence-agent`
- S7 対象の選定: `brownfield-agent`, `antitrust-agent`
- S8 事業性分析: `financial-analyst`, `valuation-agent`, `quant-methodologist`, `pm`
- S9 デューデリジェンス・検証: `commercial-dd-agent`, `technical-dd-agent`, `legal-counsel`, `financial-analyst`, `hr-integration-agent`, `market-intelligence-agent`, `financing-agent`, `compliance-officer`, `brownfield-agent`, `antitrust-agent`, `region-lead`, `customer-retention-agent`, `incentive-agent`, `valuation-agent`, `ip-agent`
- S10 投資ストラクチャー設計: `brownfield-agent`, `valuation-agent`
- S11 投資審査・実行: `pm`, `brownfield-agent`, `risk-officer`, `group-review-agent`, `process-governance-manager`, `pmi-agent`, `greenfield-agent`
- S12 事後管理: `group-review-agent`, `pmi-agent`, `partnership-agent`

スキル・プロシージャの対応については各ステージのActivities表を、全体のマッピングの根拠についてはADR-0074を参照する。

## ステージ詳細

## S1 — 市場分析

**目標**: どこに機会があるか? — 市場規模・成長・競争構造とバリューチェーンを把握する

**入力**
- 外部市場データ (fact_market_observation)
- 産業ドライバーレジストリ

**Activities**
- market-research · agent: `market-intelligence-agent` · skills: `market-data-pipeline`, `proxy-industry-chain`, `systematic-market-sizing`, `forward-industry-research` · procedure: `greenfield-screening`, `brownfield-screening`
- competitive-intelligence · agent: `market-intelligence-agent` · skills: `competitive-intelligence` · procedure: `greenfield-screening`, `brownfield-screening`
- value-chain-analysis · agent: `market-intelligence-agent` · skills: `value-chain-linkage-analysis`, `value-chain-stage-financials` · procedure: `greenfield-screening`, `brownfield-screening`
- data-source-acquisition · agent: `market-intelligence-agent` · skills: `market-data-pipeline`, `research-analysis`, `systematic-market-sizing` · procedure: `greenfield-screening`, `brownfield-screening`

**必須成果物**
- 市場規模・成長の推定
- 競争構造
- バリューチェーン構造

**完了基準**
- 定量化された需要推定(直接またはプロキシチェーン)が少なくとも1つ存在する
- 最新の完了バージョンのマトリックスに競争構造(集中度の要約・主要プレイヤー)が記録されている
- データ信頼度の等級が記録されている

**エンジンブロックキー**(必須成果物・完了基準の番号は1から)
- `s1.market_size_growth` — 成果物 1 · 完了基準 1
- `s1.competitive_structure` — 成果物 2 · 完了基準 2
- `s1.value_chain_structure` — 成果物 3
- `s1.data_confidence_grade` — 完了基準 3

**適用トラック**: greenfield, brownfield

### ゲート
### Gate: Screening (screening)

**判定基準**
- 市場の魅力度が受容基準以上である
- 戦略的適合性のknock-out項目をすべて通過した
- シナジースコアが合意基準を満たす

**Kill基準**
- 市場に構造的な魅力がない(縮小+コモディティ化)
- データ信頼度が判断不能な水準である
- 戦略的適合性のknock-out不通過

**資源決定**: Screening通過時にPre-FS予算トランシェを開始

## S2 — 機会発掘

**目標**: 何をするか? — バリューチェーン上の事業機会を登録・評価する

**入力**
- 市場規模・成長の推定 (S1)
- バリューチェーン構造 (S1)

**Activities**
- opportunity-discovery · agent: `market-intelligence-agent` · skills: `insight-synthesis` · procedure: `opportunity-discovery`, `greenfield-screening`, `brownfield-screening`
- business-model-sketch · agent: `greenfield-agent` · skills: `scenario-planning` · procedure: `opportunity-discovery`
- entry-market-sizing · agent: `market-intelligence-agent` · skills: `systematic-market-sizing` · procedure: `opportunity-discovery`, `greenfield-screening`, `brownfield-screening`

**必須成果物**
- 機会の登録(バリューチェーンノード・魅力度)
- 参入市場の算定(S1リンク・対象範囲・導出チェーン)

**完了基準**
- 少なくとも1つの機会が登録され、魅力度が評価された
- 少なくとも1つの機会にS1の市場規模バージョンが紐付けられ、対象範囲が記録された(ADR-0180 — 未紐付けの状態は未紐付けと正直に表示され、ゲートを妨げない)

**エンジンブロックキー**(必須成果物・完了基準の番号は1から)
- `s2.attractiveness_assessment` — 成果物 1 · 完了基準 1
- `s2.entry_market` — 成果物 2 · 完了基準 2

**適用トラック**: greenfield, brownfield

### ゲート
### Gate: Screening (screening)

**判定基準**
- 市場の魅力度が受容基準以上である
- 戦略的適合性のknock-out項目をすべて通過した
- シナジースコアが合意基準を満たす

**Kill基準**
- 市場に構造的な魅力がない(縮小+コモディティ化)
- データ信頼度が判断不能な水準である
- 戦略的適合性のknock-out不通過

**資源決定**: Screening通過時にPre-FS予算トランシェを開始

## S3 — シナジー・戦略的適合性

**目標**: 我々が行うべきか? — 自社の能力とのシナジーを評価する

**入力**
- 候補となる機会(S2 機会ファネル)
- 参入市場の算定(S2 — 地域・セグメントから導出された市場、ADR-0180; S3~S12が対象とする市場)
- 自社の能力・ポートフォリオ情報(グループ/系列会社分析の成果物 — グループ/系列会社プロファイル)

**Activities**
- strategic-fit-screening · agent: `process-governance-manager` · skills: `strategic-fit-screening`, `portfolio-fit-assessment`, `brownfield-feasibility`, `antitrust-screening`, `site-infrastructure-assessment`, `regional-incentive-sourcing` · procedure: `greenfield-screening`, `brownfield-screening`
- synergy-analysis · agent: `market-intelligence-agent` · skills: `value-chain-linkage-analysis`, `investment-feasibility-modeling`, `historical-financial-analysis` · procedure: `greenfield-screening`, `brownfield-screening`
- synergy-red-team · agent: `risk-officer` · skills: `assumption-audit` · procedure: `greenfield-screening`, `brownfield-screening`
- capability-register-greenfield · agent: `greenfield-agent` · skills: `greenfield-feasibility` · procedure: `greenfield-screening`
- capability-register-brownfield · agent: `brownfield-agent` · skills: `brownfield-feasibility` · procedure: `brownfield-screening`
- our-company-profile · agent: `financial-analyst` · skills: `historical-financial-analysis`, `company-intelligence`, `competitive-intelligence` · procedure: `company-profile-analysis`

**必須成果物**
- シナジー評価
- シナジースコアの確定・根拠(戦略的適合性の判断)

**完了基準**
- 機会にsynergy_scoreと根拠が記録された
- 適合性の判断が、人が確定したシナジー評価(synergy_score_confirmed_atの記録 + 空でないsynergy_rationale)によって満たされた(ADR-0192、v2.18.0 — 2026-11-06より前に作成された機会は従来の基準(opportunity.rationale)を維持)
- この機会がselected状態である — 選定はシナジースコアの確定後に人がS3意思決定タブの'이 기회 선택'で記録する明示的な行為であり、シナジーの確定だけでは選定されない(ADR-0192、境界
- 必要能力登録簿に出典(source)が記録された能力が1件以上存在する(capability-register活動 — grandfatheredの機会を除く)

**エンジンブロックキー**(必須成果物・完了基準の番号は1から)
- `s3.synergy_assessment` — 成果物 1 · 完了基準 1
- `s3.strategic_fit_judgement` — 成果物 2 · 完了基準 2
- `s3.opportunity_selected` — 完了基準 3
- `s3.capability_register` — 完了基準 4

**適用トラック**: greenfield, brownfield

### ゲート
### Gate: Screening (screening)

**判定基準**
- 市場魅力度が受容基準以上である
- 戦略的適合性のknock-out項目をすべて通過した
- シナジースコアが合意基準を満たす

**Kill基準**
- 市場に構造的な魅力がない(縮小+商品化)
- データの信頼度が判断不能な水準である
- 戦略的適合性のknock-out失敗

**資源決定**: Screening通過時にPre-FS予算トランシェを開始

## S4 — 進出方式の決定

**目標**: どのように参入するか? — Greenfield(自社能力による進出)とBrownfield(既存企業・資産との結合)を決定する。Brownfield ≠ M&A — M&A・JV・戦略的投資・少数持分・パートナーシップ・R&BD・社内ベンチャー(CVC)からRouteを選ぶ

**入力**
- シナジー・適合性評価
- 能力ギャップ分析(S3 — 市場要件に対するグループ/系列会社の保有能力)
- 参入市場の成長率(S2で確定 — ADR-0181;ルートアドバイザーの成長シグナルの基準)
- 市場規模・成長の推定(S1)
- 競争構造(S1)
- バリューチェーン構造(S1)

**Activities**
- route-strategy · agent: `pm` · skills: `deal-execution-playbook`, `jv-structuring`, `partner-sourcing-strategy`, `brownfield-feasibility`, `greenfield-feasibility`, `site-infrastructure-assessment`, `regional-incentive-sourcing`, `partner-due-diligence`, `partnership-health-scorecard`, `investment-vehicle-structuring` · procedure: `greenfield-pre-fs`, `brownfield-pre-fs`, `deal-shape-chain`
- route-advisory · agent: `pm` · skills:  · procedure: `greenfield-pre-fs`, `brownfield-pre-fs`, `deal-shape-chain`
- wacc-hurdle-confirmation · agent: `valuation-agent` · skills: `wacc-input-session` · procedure: `greenfield-pre-fs`, `brownfield-pre-fs`
- certification-screen · agent: `certification-agent` · skills: `certification-roadmap`, `certification-transferability` · procedure: `greenfield-pre-fs`, `brownfield-pre-fs`
- regulatory-screening · agent: `legal-counsel` · skills: `regulatory-screening`, `permit-pathway-mapping`, `k-law` · procedure: `greenfield-screening`, `brownfield-screening`

**必須成果物**
- トラック決定(GF/BF)・根拠
- Brownfield選択時のRoute類型(M&A/JV/戦略的投資/少数持分/パートナーシップ/R&BD/CVC)
- 5criteriaの採点結果(コントロールの必要度・能力の決定性・市場の不確実性・統合能力・能力獲得速度は各20%)
- 検討した代替案
- 法務・規制スクリーニングの判定(chk-legal-regulatory lr-01~lr-07 — regulatory-screening活動)

**完了基準**
- route_decisionレコードが存在する(trackは必須;brownfieldではRoute類型(sub_track)が必須、greenfieldのsub_trackは任意)
- Brownfieldの場合、5criteriaの採点結果と事前除外の点検が記録された
- Greenfieldの場合も、5criteriaの採点結果を記録する(ADR-0104 — トラック間の比較可能性)
- 法務・規制スクリーニングの判定(chk-legal-regulatoryの必須項目)が人によって記録された — 必須項目はpassまたは理由のあるnot_applicableでなければならず、推奨項目はブロックしない(ADR-0187 P3、ファミリーlegal_regulatoryがenforceのときにブロック)

**エンジンブロックキー**(必須成果物・完了基準の番号は1から)
- `s4.route_decision` — 成果物 1 · 完了基準 1
- `s4.brownfield_sub_track` — 成果物 2 · 完了基準 1
- `s4.five_criteria_scores` — 成果物 3 · 完了基準 2, 3
- `s4.alternatives_considered` — 成果物 4
- `s4.legal_regulatory_screening` — 成果物 5 · 完了基準 4

**適用トラック**: greenfield, brownfield

### ゲート
### Gate: Screening (screening)

**判定基準**
- 市場魅力度が受容基準以上である
- 戦略的適合性のknock-out項目をすべて通過した
- シナジースコアが合意基準を満たす

**Kill基準**
- 市場に構造的な魅力がない(縮小+商品化)
- データの信頼度が判断不能な水準である
- 戦略的適合性のknock-out失敗

**資源決定**: Screening通過時にPre-FS予算トランシェを開始

### Gate: Pre-FS (pre_fs)

**判定基準**
- トラック(グリーンフィールド/ブラウンフィールド)の決定根拠が記録された
- トラック別の後続検討に必要な入力が存在する(greenfield: 能力評価、brownfield: Target Universeの定義)

**Kill基準**
- 進出方式が決定されていない

**資源決定**: FSの本格検討に資源を配分

## S5 — 自社進出 (greenfield専用)

**目標**: 自力で参入できるか? — 自社の能力を評価し、ギャップを構築方法(Build/Partner/Hire/Invest)で解消して進出戦略を策定する (Greenfield専用 — Target Companyオブジェクトは存在しない)

**入力**
- トラックの決定 (greenfield)
- 自社の能力・組織・インフラ情報
- 必要能力リスト (S3の適合性評価から導出)
- 参入市場の算定 (S2で確定 — ADR-0181; S3~S12の基準市場、ADR-0187 M9)

**Activities**
- capability-assessment · agent: `greenfield-agent` · skills: `greenfield-feasibility`, `org-readiness-assessment` · procedure: `greenfield-capability-assessment`
- entry-strategy · agent: `greenfield-agent` · skills: `scenario-planning`, `talent-pipeline-planning` · procedure: `greenfield-capability-assessment`
- business-case-lines · agent: `financial-analyst` · skills: `investment-feasibility-modeling` · procedure: `greenfield-capability-assessment`

**必須成果物**
- 能力ギャップ評価
- 進出戦略(Build/Partner/Hire/Investの決定・根拠)
- グリーンフィールド実現可能性チェックリストの判定 (chk-greenfield-feasibility gf-01~gf-12)
- 用地選定チェックリストの判定 (chk-site-selection ss-01~ss-09)

**完了基準**
- 必要な能力に対する保有能力のギャップと解消方法が記録された
- 進出戦略が決定され、検討した代替案が記録された
- グリーンフィールド実現可能性チェックリスト(chk-greenfield-feasibility)の必須項目が人によって判定された (ADR-0187 P3、ファミリー checklist_consumersがenforceの場合はブロック)
- 用地選定チェックリスト(chk-site-selection)の必須項目が人によって判定された — 既存用地の増設は理由を付してnot_applicableと記録する (ADR-0187 P3、ファミリー checklist_consumersがenforceの場合はブロック)

**エンジンのブロックキー** (必須成果物・完了基準の番号は1から)
- `s5.capability_gap_register` — 完了基準 1
- `s5.capability_assessment` — 成果物 1 · 完了基準 1
- `s5.entry_strategy` — 成果物 2 · 完了基準 2
- `s5.alternatives_considered` — 完了基準 2
- `s5.greenfield_feasibility_checklist` — 成果物 3 · 完了基準 3
- `s5.site_selection_checklist` — 成果物 4 · 完了基準 4

**適用トラック**: greenfield

### ゲート
### Gate: Pre-FS (pre_fs)

**判定基準**
- トラック(グリーンフィールド/ブラウンフィールド)の決定根拠が記録された
- トラック別の後続検討の入力が存在する (greenfield: 能力評価、brownfield: Target Universeの定義)

**Kill基準**
- 進出方式が決定されていない

**リソース決定**: FS本格検討のリソース配分

## S6 — 対象候補の発掘 (brownfield専用)

**目標**: 誰と結合するか? — Opportunityに参入可能な既存企業・資産のTarget Universeを定義し、Target Company Long Listを作成する (Brownfield専用)

**入力**
- トラックの決定・Routeの種類 (brownfield)
- 市場の定義・バリューチェーン構造 (S1)
- 必要能力・参入条件 (S3)
- 参入市場の算定 (S2で確定 — ADR-0181; S3~S12の基準市場、ADR-0187 M9)

**Activities**
- target-universe-definition · agent: `brownfield-agent` · skills: `brownfield-feasibility`, `competitive-intelligence` · procedure: `brownfield-target-identification`
- target-longlist · agent: `market-intelligence-agent` · skills: `company-intelligence`, `brownfield-feasibility` · procedure: `brownfield-target-identification`

**必須成果物**
- Target Universeの定義
- Target Company Long List

**完了基準**
- 候補Universeの定義・選定基準が記録された
- 最低カバレッジ基準を満たすLong Listが存在する
- Long Listの候補に必須属性と出典/根拠が記録された
- pre_fsゲートのGO決定が記録された

**エンジンのブロックキー** (必須成果物・完了基準の番号は1から)
- `s6.target_universe` — 成果物 1 · 完了基準 1
- `s6.longlist_attributes` — 完了基準 3
- `s6.longlist_coverage` — 成果物 2 · 完了基準 2
- `s6.pre_fs_go` — 完了基準 4

**適用トラック**: brownfield

### ゲート
### Gate: Pre-FS (pre_fs)

**判定基準**
- トラック(グリーンフィールド/ブラウンフィールド)の決定根拠が記録された
- トラック別の後続検討の入力が存在する (greenfield: 能力評価、brownfield: Target Universeの定義)

**Kill基準**
- 進出方式が決定されていない

**リソース決定**: FS本格検討のリソース配分

## S7 — 対象の選定 (brownfield専用)

**目標**: どの対象が有望か? — Long Listを戦略・能力・財務・所有権・規制の基準でスクリーニングし、Target Company Short Listに絞り込む (Brownfield専用 — CDD/TDDは最終候補リストの確定後、S9で実施する)

**入力**
- Target Company Long List (S6)
- トラックの決定・Routeの種類 (S4)
- スクリーニング基準(戦略的適合性・能力適合性・財務・地域・所有権/取得可能性・規制上の制約)
- 参入市場の算定 (S2で確定 — ADR-0181; S3~S12の基準市場、ADR-0187 M9)

**Activities**
- target-screening · agent: `brownfield-agent` · skills: `brownfield-feasibility`, `strategic-fit-screening`, `peer-benchmarking` · procedure: `brownfield-target-screening`
- ownership-regulatory-screening · agent: `antitrust-agent` · skills: `antitrust-screening`, `regulatory-screening` · procedure: `brownfield-target-screening`
- target-ranking · agent: `brownfield-agent` · skills: `strategic-fit-screening`, `brownfield-feasibility`, `peer-benchmarking` · procedure: `brownfield-target-screening`
- deal-shape-evaluation · エージェント: `brownfield-agent` · スキル: `deal-execution-playbook` · 手順: `brownfield-target-screening`

**必須成果物**
- 対象企業ショートリスト
- 対象の順位/スコア
- 除外理由
- ディール形態の評価(全体的な実行可能性、意図と根拠を伴う実行可能な形態)

**完了基準**
- すべてのロングリスト候補に順位スコアまたは除外理由が記録されている
- 最終候補リストの候補がノックアウトスクリーニングを通過している
- スクリーニングの根拠(エビデンス)が候補ごとに記録されている

**エンジンのブロックキー**(必須成果物・完了基準の番号は1から)
- `s7.candidate_screening` — 完了基準 1
- `s7.candidate_verdict` — 成果物 2, 3 · 完了基準 1
- `s7.candidate_evidence` — 完了基準 3
- `s7.knockout_shortlist` — 成果物 1 · 完了基準 2
- ブロック対象外の成果物: 4

**適用トラック**: brownfield

### ゲート
### ゲート: 対象スクリーニング (target_screening)

**判定基準**
- 対象企業ショートリストが存在する
- すべてのロングリスト候補に順位または除外理由が記録されている
- 最終候補リストの候補がノックアウトスクリーニングを通過している

**中止基準**
- ノックアウト通過候補が0件である(スクリーニングの結果、進出可能な対象がない)

**リソース決定**: 最終候補リスト対象の事業性分析リソースを配分

## S8 — 事業性分析

**目標**: 利益が出るか? — Greenfieldは進出戦略に基づくビジネスケースを、Brownfieldは最終候補リストの対象ごとのバリュエーションを定量化し、比較・選定する

**入力**
- トラック決定
- 進出戦略・ビジネスケースの項目(greenfield — S5)
- 最終候補リスト対象の財務情報(brownfield — S7、対象ごと)
- 参入市場の算定(S2で確定 — ADR-0181、市場アンカー・成長率・為替レートの概算とモンテカルロ法による為替リスクの基準)

**活動**
- business-case-modeling · エージェント: `financial-analyst` · スキル: `growth-projection-modeling`, `investment-feasibility-modeling`, `comparable-case-research`, `target-costing-analysis`, `financial-statement-analysis`, `antitrust-screening`, `peer-benchmarking`, `quality-of-earnings`, `scenario-planning`, `value-chain-stage-financials`, `historical-financial-analysis`, `site-infrastructure-assessment` · 手順: `greenfield-fs`, `brownfield-fs`
- valuation · エージェント: `valuation-agent` · スキル: `dd-to-valuation-bridge`, `monte-carlo-simulation`, `investment-vehicle-structuring` · 手順: `greenfield-fs`, `brownfield-fs`
- quant-methods · エージェント: `quant-methodologist` · スキル: `wacc-input-session`, `monte-carlo-simulation`, `proxy-industry-chain`, `unit-conversion-calibration`, `value-chain-driver-identification` · 手順: `greenfield-fs`, `brownfield-fs`
- target-comparison · エージェント: `financial-analyst` · スキル: `investment-feasibility-modeling` · 手順: `brownfield-fs-comparative`
- target-selection · エージェント: `pm` · スキル:  · 手順: `brownfield-fs-comparative`

**必須成果物**
- ビジネスケース(費用・収益項目またはバリュエーション — brownfieldは対象ごと)
- シミュレーションNPV分位数
- BEP時点とシミュレーション入力スナップショット
- 対象の比較分析(brownfield)
- 対象選定記録(brownfield)

**完了基準**
- 感度を含む定量評価が存在する(シミュレーションまたはバリュエーション範囲)
- BEP時点とシミュレーション入力スナップショットが算出されている
- brownfield: 最終候補リストのすべての対象がそれぞれ分析されている(対象ごとのビジネスケース + シミュレーション)
- brownfield: 対象の比較分析と人による対象選定記録が存在する
- 割引率の適用主体とWACC・hurdle IRRを人が確認した(ADR-0186 D8 — ファミリーwaccがenforceのときブロック)

**エンジンのブロックキー**(必須成果物・完了基準の番号は1から)
- `s8.business_case_per_target` — 成果物 1 · 完了基準 3
- `s8.business_case` — 成果物 1 · 完了基準 1
- `s8.npv_quantiles` — 成果物 2 · 完了基準 1
- `s8.bep_input_snapshot` — 成果物 3 · 完了基準 2
- `s8.target_selection_record` — 成果物 4, 5 · 完了基準 4
- `s8.wacc_hurdle_confirmed` — 完了基準 5

**適用トラック**: greenfield, brownfield

### ゲート
### ゲート: FS (fs)

**判定基準**
- 定量化されたビジネスケース(NPV/IRR/BEPまたはバリュエーション範囲)が存在する
- 事前定義された事業目標基準(グループ/系列会社のマスターデータ、ADR-0114)の充足 여부が基本シナリオに基づいて確認された
- brownfield: 対象ごとの比較分析と人による対象選定記録(target_selection)が存在する

**中止基準**
- 基本シナリオにおいて基準収益率未達が確認される

**リソース決定**: DD着手のリソースを配分

## S9 — デューデリジェンス・検証

**目標**: 事実か? リスクは何か? — トラックごとのデューデリジェンスチェックリストを実施する(brownfieldはS8で選定された対象のDDを行い、必要に応じて比較根拠として他の最終候補リスト対象のDDを開始できる。greenfieldは実現可能性を検証する)

**入力**
- ゲートチェックリスト(commercial/technical/legal)
- 調査根拠
- S8対象選定記録(brownfield)
- S3必要能力登録簿(brownfield — capability-dd入力、design 2026-10-19-brownfield-capability-dd)
- 参入市場の算定(S2で確定 — ADR-0181、S3~S12の基準市場、ADR-0187 M9)

**活動**
- commercial-dd · エージェント: `commercial-dd-agent` · スキル: `commercial-due-diligence` · 手順: `greenfield-dd`, `brownfield-dd`
- technical-dd · エージェント: `technical-dd-agent` · スキル: `technical-due-diligence`, `site-infrastructure-assessment`, `site-visit-protocol`, `community-partnership-planning` · 手順: `greenfield-dd`, `brownfield-dd`
- legal-dd · エージェント: `legal-counsel` · スキル: `legal-due-diligence`, `regulatory-screening` · 手順: `greenfield-dd`, `brownfield-dd`
- financial-dd · agent: `financial-analyst` · skills: `quality-of-earnings`, `historical-financial-analysis`, `dd-to-valuation-bridge` · procedure: `greenfield-dd`, `brownfield-dd`
- hr-dd · agent: `hr-integration-agent` · skills: `org-readiness-assessment`, `talent-pipeline-planning`, `management-incentive-review`, `compensation-harmonization-analysis` · procedure: `greenfield-dd`, `brownfield-dd`
- market-dd · agent: `market-intelligence-agent` · skills: `competitive-intelligence` · procedure: `greenfield-dd`, `brownfield-dd`
- financing-dd · agent: `financing-agent` · skills: `financing-plan-review` · procedure: `greenfield-dd`, `brownfield-dd`
- dd-waiver-review · agent: `compliance-officer` · skills: `waiver-management`, `compliance-monitoring` · procedure: `greenfield-dd`, `brownfield-dd`
- capability-dd · agent: `brownfield-agent` · skills: `brownfield-feasibility` · procedure: `brownfield-dd`
- antitrust-dd · agent: `antitrust-agent` · skills: `antitrust-screening` · procedure: `brownfield-dd`
- region-labor-review · agent: `region-lead` · skills: `regulatory-screening` · procedure: `greenfield-dd`, `brownfield-dd`
- customer-retention-dd · agent: `customer-retention-agent` · skills: `customer-attrition-risk` · procedure: `brownfield-dd`
- incentive-dd · agent: `incentive-agent` · skills: `incentive-clawback-assessment` · procedure: `brownfield-dd`
- contingent-liability-dd · agent: `valuation-agent` · skills: `debt-and-contingent-liability-simulation` · procedure: `brownfield-dd`
- certification-transferability-dd · agent: `legal-counsel` · skills: `certification-transferability` · procedure: `brownfield-dd`
- ip-fto-dd · agent: `ip-agent` · skills: `ip-fto-review` · procedure: `greenfield-dd`, `brownfield-dd`

**必須成果物**
- DDチェックリストの判定(必須項目の解消)

**完了基準**
- 適用チェックリストのすべての項目が判定され、必須項目の未充足が0件である

**エンジンのブロックキー**(必須成果物・完了基準の番号は1から)
- `s9.dd_checklist_judgement` — 成果物 1 · 完了基準 1
- `s9.dd_mandatory_resolved` — 成果物 1 · 完了基準 1

**適用トラック**: greenfield, brownfield

### ゲート
### ゲート: DD (dd)

**判定基準**
- 必須チェックリスト項目がすべて充足/該当なし/例外処理となっている
- 未解消の必須項目の未充足が0件である

**Kill基準**
- waiver不可能な必須項目の未充足が継続

**リソース決定**: 投資審議資料の作成リソースを割り当てる

## S10 — 投資構造設計

**目標**: どのような器で、どのような資金で参入するか? — 投資主体(direct/SPC/holdco/社内スピンオフ/JV)とADR-0045の4大軸(節税構造・責任分離・財務レバレッジ・エグジット構造)を検討し、資金調達計画(sources & uses)を均衡させる(投資審議のインプット設計)

**インプット**
- S8で採用されたBusiness Case
- S9 DDの発見事項(dd_finding value_impactを含む)
- WACC・hurdleの入力値
- 参入市場の算定(S2で確定 — ADR-0181; S3~S12の基準市場、ADR-0187 M9)

**アクティビティ**
- deal-structure-hypothesis · agent: `brownfield-agent` · skills: `investment-vehicle-structuring` · procedure: `deal-structuring`
- financing-plan · agent: `valuation-agent` · skills: `financing-plan-review`, `investment-feasibility-modeling`, `regional-incentive-sourcing` · procedure: `deal-structuring`

**必須成果物**
- 投資構造仮説(4軸の検討完了)
- 資金調達計画(sources & usesの均衡)

**完了基準**
- 最新の投資構造仮説の4軸検討(節税構造・責任分離・財務レバレッジ・エグジット構造)が、根拠となるアーティファクトへの参照とともに完了している
- 資金調達のsourcesとusesの合計が均衡し、0より大きい
- 資金使途(uses)の合計がS8で採用されたケースの投資額と±5%以内で照合される — 採用された投資額を導出できない場合はブロックせず、人による照合を求める(ADR-0187 D2·P3; 閾値の所有者はrisk-officerとquant-methodologist)
- 負債調達がある場合、ダウンサイドシナリオのDSCRコベナンツ余力が1.3倍以上である(ADR-0187 D2·P3; 閾値の所有者はrisk-officerとquant-methodologist)
- すべての調達源(sources)について資金確定性の証拠(evidence_kind·evidence_ref)が記録されている(ADR-0187 P3)

**エンジンのブロックキー**(必須成果物・完了基準の番号は1から)
- `s10.deal_structure_hypothesis` — 成果物 1 · 完了基準 1
- `s10.sources_uses_balance` — 成果物 2 · 完了基準 2
- `s10.uses_reconcile_adopted_investment` — 完了基準 3
- `s10.downside_covenant_headroom` — 完了基準 4
- `s10.funding_evidence` — 完了基準 5

**適用トラック**: greenfield, brownfield

### ゲート


## S11 — 投資審査・実行

**目標**: 投資するか? — S10で設計した投資構造と資金調達計画を投資審議資料にまとめ、法人・グループの投資審議委員会の審査を通過し、承認されたらトラックに応じた実行に入る(買収クロージング、設立または事業部新設の実行、greenfield実行ベースラインの確定)

**インプット**
- 投資審議資料(事業計画・DD・RAG・検討)
- 投資構造案(S10投資構造設計の成果物 — 投資主体・4軸検討・資金調達計画)
- 人による最終承認の成果物
- 参入市場の算定(S2で確定 — ADR-0181; S3~S12の基準市場、ADR-0187 M9)

**アクティビティ**
- ic-preparation · agent: `pm` · skills: `executive-presentation`, `sample-driven-report-writing`, `dd-to-valuation-bridge`, `financing-plan-review`, `insight-synthesis` · procedure: `entity-ic-review`, `group-investment-review`
- charter-baseline · agent: `pm` · skills:  · procedure: `entity-ic-review`
- investment-structuring · agent: `brownfield-agent` · skills:  · procedure: `entity-ic-review`
- risk-review · agent: `risk-officer` · skills: `legal-risk-register`, `rag-scoring-framework` · procedure: `entity-ic-review`
- group-review · agent: `group-review-agent` · skills: `group-level-review`, `intra-group-transaction-compliance`, `portfolio-fit-assessment`, `two-tier-approval-chain` · procedure: `group-investment-review`
- entity-establishment-execution · agent: `process-governance-manager` · skills: `legal-due-diligence`, `k-law`, `certification-transferability`, `org-readiness-assessment`, `stage-gate-governance`, `permit-pathway-mapping` · procedure: `entity-establishment-execution`, `business-unit-establishment-execution`
- pmi-kickoff · agent: `pmi-agent` · skills: `pmi-planning`, `compensation-harmonization-analysis` · procedure: `pmi-integration-execution`
- greenfield-execution-baseline · agent: `greenfield-agent` · skills: `greenfield-feasibility`, `talent-pipeline-planning`, `certification-roadmap`, `financing-plan-review`, `incentive-clawback-assessment` · procedure: `greenfield-execution-baseline`

**必須成果物**
- 投資審議資料
- 推進計画(チャーター)ベースライン — 目的・トラックの根拠・進出範囲・KPIの事前コミット
- 人による最終承認(reviewerの記録)
- 設立実行記録(新規法人設立 — 設立準備・登記・許認可の分類・人員異動・完了確認 — chk-entity-formationの証跡、origin∈{internal,joint} / 新規事業部の推進 — 新設決議・事業者登録の整理・許認可の名義確認・人員配置・完了確認 — chk-business-unit-formationの証跡、origin=internal)

**完了基準**
- 法人投資審議委員会とグループ投資審議委員会の承認が両方とも記録されている
- 推進計画(チャーター)ベースラインが確定し、append-onlyの変更履歴が開始されている
- origin∈{internal,joint}のプロジェクトには、entity-establishment-executionの5段階の完了記録が存在する
- 実行順序は、法人投資審議委員会 GO → グループ投資審議委員会 GO → 実行(設立・事業部新設 / PMIキックオフ / greenfield実行ベースライン)である — グループ GOの前に設立・資本コミットメントを実行しない(ADR-0187 D7)
- S8で人が採択したBusiness Caseの記録(s8_case_adopt)が存在する
- 法人・グループ投資審議委員会の最新のGO決定者は人である(人による最終承認 — grandfatheredプロジェクトを除く)
- brownfield M&A・JV・戦略的投資:人が記録したPMIキックオフ(統合責任者・統合計画ベースライン)が存在する(少数持分・パートナーシップ・R&BD・CVC・既存事業R&BD・社内ベンチャーを除く)
- greenfield:実行ベースラインが人によって確認された(トラック分類の衝突は人が整理する — ADR-0161)
- 投資審議委員会が設定した先行条件(condition precedent)がすべて解消された(ADR-0186 D4 — ファミリーvalidatorsがenforceのときにブロック)

**エンジンブロックキー**(必須成果物・完了基準の番号は1から)
- `s11.entity_ic_approval` — 完了基準 1
- `s11.group_ic_approval` — 完了基準 1
- `s11.adopted_business_case` — 成果物 1 · 完了基準 5
- `s11.charter_baseline` — 成果物 2 · 完了基準 2
- `s11.human_reviewer_record` — 成果物 3 · 完了基準 6
- `s11.pmi_kickoff` — 完了基準 7
- `s11.establishment_mode` — 成果物 4 · 完了基準 3
- `s11.business_unit_execution` — 成果物 4 · 完了基準 3
- `s11.entity_establishment_execution` — 成果物 4 · 完了基準 3
- `s11.condition_precedents` — 完了基準 9
- `s11.classification_conflict` — 完了基準 8
- `s11.execution_baseline` — 完了基準 8

**適用トラック**: greenfield, brownfield

### ゲート
### Gate: 法人投資審議委員会 (entity_ic)

**判定基準**
- 投資審議資料が完備された
- 人による最終承認が必須の成果物のreviewed_byが記録された
- ゲートスナップショットの確認が理由とともに記録され、別の担当者(entity-ic-reviewer)のcountersignによりGOが有効になった
- IC委員会セッションが存在し、その議事録(確定版または草案)がICパッケージで参照された

**Kill基準**
- 必須成果物が未承認

**資源決定**: Entityレベルの投資勧告

### Gate: グループ投資審議委員会 (group_ic)

**判定基準**
- 法人投資審議委員会の承認が先行した
- グループの観点からポートフォリオへの適合性が検討された
- ゲートスナップショットの確認が理由とともに記録され、別の担当者(group-ic-reviewer)のcountersignによりGOが有効になり、グループICの範囲に未解消の条件がない
- IC委員会セッションが存在し、その議事録(確定版または草案)がグループICパッケージで参照された

**Kill基準**
- グループレベルでの差し戻し

**資源決定**: 最終的な投資実行

## S12 — 事後管理

**目標**: 投資後、事業は軌道に乗ったか? — ポートフォリオの成果をモニタリングする

**入力**
- IC承認決定
- 実行計画
- 参入市場の算定(S2で確定 — ADR-0181; S3~S12の基準市場、ADR-0187 M9)

**活動**
- portfolio-monitoring · agent: `group-review-agent` · skills: `portfolio-fit-assessment` · procedure: `portfolio-venture-monitoring`
- integration-monitoring · agent: `pmi-agent` · skills: `pmi-planning` · procedure: `pmi-integration-execution`
- partnership-monitoring · agent: `partnership-agent` · skills: `partnership-health-scorecard`, `jv-structuring`, `portfolio-fit-assessment` · procedure: `jv-lifecycle-governance`

**必須成果物**
- ベンチャースコアカード(greenfield — brownfieldはintegration/partnershipモニタリング、推奨・非ブロック)
- 人による移行決定の記録(語彙5種類、decided_by=venture-portfolio-ic、rationale必須 — venture_transition_decision台帳)
- 移行別の決定付属記録:次のトランシェの条件(next_tranche_released/held_evidence_incomplete)、中核事業への引き継ぎ記録(graduate_to_core)、売却/清算計画(reduce_or_divest)、学習の捕捉記録(kill_with_learning_captured — group-review-agentが記録し、risk-officerがS1/S2のベースレートにフィードバック)
- 実行ベースラインとの差異(greenfield)

**完了基準**
- レビュー周期ごとにスコアカードの検討が存在する(greenfield — brownfieldはintegration/partnershipモニタリングで代替、推奨・非ブロック)
- 各検討において、人による移行決定が根拠(rationale)とともに記録されている
- 継続決定(next_tranche_released/held_evidence_incomplete)では、次のトランシェの条件を記録する
- 拡大決定(graduate_to_core)では、中核事業への引き継ぎを記録する
- 縮小/撤退決定(reduce_or_divest)では、売却または清算の計画を記録する
- 中止決定(kill_with_learning_captured)では、捕捉された学習を記録し、S1/S2のベースレートにフィードバックする
- greenfieldは各スコアカード周期に、S11実行ベースライン・S8採択ケース・S8事業目標(参考)との差異を報告する

**エンジンブロックキー**(必須成果物・完了基準の番号は1から)
- `s12.venture_scorecard` — 成果物 1 · 完了基準 1
- `s12.scorecard_refresh` — 成果物 1 · 完了基準 1
- `s12.transition_decision` — 成果物 2 · 完了基準 2
- `s12.tranche_condition` — 成果物 3 · 完了基準 3
- `s12.core_handoff` — 成果物 3 · 完了基準 4
- `s12.divest_plan` — 成果物 3 · 完了基準 5
- `s12.learning_capture` — 成果物 3 · 完了基準 6
- 非ブロック成果物: 4

**適用トラック**: greenfield, brownfield

### ゲート




---

# 補遺 — 実装された自動化の状態 (v2.0.0, ADR-0095~0102)

> この部分は仕様から生成されない**手動で保守される補遺**である。本文(S1~S12
> ステージ/ゲート参照)はflow.spec.yamlの生成物であり、以下の段落は実装された
> 自動化サーフェス(ADR-0095~0102, PRs #191~#199)を文書化する。修正はこの定数
> (`scripts/co-newbiz/generate-process-flow.ts`の`ADDENDUM`)で行う。

## プロセスエンジンとステージ評価

ステージの状態は**導出されるものであり、保存されることはありません**。永続化された`current_stage`は存在しません。
UIとエージェントオーケストレーターはどちらも、次の場所で`evaluateProcess(entity)`を呼び出します
`app/web-next/lib/process-flow.ts`。これは次の完全な情報を再計算します:
`ProcessEvaluation` (currentStage, completedStages, blockedStages, nextStage,
blockers, requiredArtifacts, gateStatus, track/subTrack, terminated)を次の情報から
永続化された成果物と最新の`gate_decision`行。

二つのエンティティのライフサイクル(ADR-0094/0095):

- **opportunity**はS1–S7を持つ。トラックはS4の
  `route_decision`から(`latestRouteDecision`を介して)導出される。トラックに適用されないステージは
  `skipped`として、未完了のステージの下流にある同階層のステージは`locked`として表示される。
- **project**はS8–S12を担う。**S7→S8への引き継ぎは昇格である**
  (`promoteOpportunity`, `db/repositories/project.repository.ts`; 以下によって接続:
  `app/web-next/lib/pipeline.ts:290`) — 前提条件は、トラック固有の
  S5出力(greenfield)またはS7 Short List(brownfield)を、projectの行が
  存在する前に検証する(ADR-0095)。

### 実装されている完了述語(レジストリキー;2026-09-18に更新)

述語は`OPPORTUNITY_STAGE_COMPLETION` /
`app/web-next/lib/process-flow.ts`内の`PROJECT_STAGE_COMPLETION`レジストリに存在する
(キーは`S1`…`S12`);古くなる行番号ではなく、これらのキーを参照すること。
v2.4.1との整合:S1の競争構造が必須要件になった(欠落
成果物が完了を妨げ、S4は現在`alternatives_considered`をチェックする)。

| ステージ | 条件 |
|---|---|
| S1 | 市場規模・成長率 + バリューチェーン上のノード。業界レベルで完成した`market_sizing_analysis` / `proxy_link`で代替可能。最新の完成済みマトリクスには競争構造(경쟁 구조 — v2.4.1以降は必須)を含める必要がある |
| S2 | 機会魅力度スコアが記録されている |
| S3 | synergy_score + 根拠 + status `selected`(droppedはS4への進行を妨げる) |
| S4 | trackを伴う`route_decision`。brownfieldでは、さらにsub_track + 5つすべての基準スコア + 検討した代替案の記載が必要 |
| S5 | greenfieldの能力ギャップ(≥1)、参入戦略、検討した代替案 |
| S6 | brownfield Target Universe JSON + 最小カバレッジ以上のLong List(デフォルトは3) |
| S7 | すべてのターゲットがショートリストに選定されている(除外基準を通過)か、理由を付して除外されている。除外基準を通過した候補が0の場合、target_screeningのKILL基準が示される |
| S8 | プロジェクトについて≥1の`business_case_model`かつ≥1の`valuation_simulation`行(NPVパーセンタイル)— ADR-0098 |
| S9 | `ddCompletionSummary`: total > 0, pending = 0, mandatoryUnmet = 0 — ADR-0099 |
| S10 | 最新の `deal_structure_hypothesis` は `four_axis_review_completed` = 1 かつ `financing_sources_uses` sources == uses > 0(均衡) — flow.spec v2.2.0, ADR-0045 |
| S11 | `entity_ic` と `group_ic` のゲート判定がともに `go`(人間による記録のみ)。origin ∈ {internal, joint} の場合、`establishmentProgress` = 5/5 — ADR-0100 |
| S12 | ADR-0150 の六つの基準:新しいレビューサイクル(当四半期または前四半期、`isFreshReviewCycle`)を持つ `venture_scorecard` が存在すること(基準 1、ADR-0101 §4 の仕組み。**v2.10.1 以降は greenfield のみ — T-20261022-001: brownfield は統合・パートナーシップを通じて監視、推奨・非ブロッキング**)、かつ最新サイクルについて理由を添えた人間の移行判断が記録されていること(基準 2、トラックを問わない)、かつ移行に関する基準ごとの記録があること — トランシェ条件(基準 3)、中核業務の引き継ぎ(基準 4)、売却・清算計画(基準 5)、得られた教訓の S1/S2 の基準率へのフィードバック(基準 6) |

ゲートの意味:すべてのゲート判定は人間が記録した `gate_decision` 行
(ADR-0053 `decision_authority: human`; ADR-0094 — 唯一の人間による確認
台帳)。HOLD は現在のステージのゲートの再評価を妨げるが、作業
自体は妨げない(`process-flow.ts` のステージウォーカーの HOLD 分岐)。いずれの
`kill` もエンティティを終了させる。

## ステージごとの自動化機能(S8–S12)

- **S8 — 3シナリオの事業計画生成(ADR-0098)**:
  `generateBusinessCases` は FS シナリオ契約(downside / base /
  upside)をシナリオごとに一つの `runActivityChain` として実行し、各シナリオの
  `business_case_model` + `business_case_line` + `valuation_simulation`
  のパーセンタイルを書き込み、RECOMMENDED のケースにフラグを付ける。シナリオ→ケースの対応付けは
  **人間による採用**である — エージェントが生成し、人が FS ゲート用に一つのケースを採用する。
- **S9 — カスタマイズされた DD チェックリスト(ADR-0099)**: 標準の商業・技術・
  法務チェックリストは引き続き正式な基準であり、`tailorDdChecklist` が
  プロジェクト固有のカスタム項目を提案する。デフォルトの実行器は決定論的であり、
  WebSearch を活用したベンチマーク実行器も
  `CO_NEWBIZ_DD_TAILOR_AGENTS` の接続点から利用できる。誠実性の制約:出典のない提案
  (出典 URL / 実在する出典がないもの)は信頼性等級 **C** で記録される —
  権威を捏造するのではなく、接続点の限界を人間のレビュー担当者に
  明示する。
- **S10 — ディール組成(flow.spec v2.2.0, ADR-0045)**: ディール組成
  機能は、事業体の仮説(direct / SPC / holdco / internal-venture
  spin-off / JV)を四つの必須軸の注記(税務 / 責任分離 /
  資金調達レバレッジ / exit)とともに記録し、資金計画(sources & uses、
  migration 0075)を組み立てる。四軸の完了には `deal_structure_review`
  の成果物参照が必要である(単一の明示的な設定者)。S10 が完了するのは、
  最新の仮説の四軸が完了し、かつ sources と uses が均衡している場合のみ。
- **S11 — IC パッケージ、二重ゲート、設立(ADR-0100)**: IC パッケージ
  機能は `entity_ic` → `group_ic` に向けてプロジェクトの証拠をまとめる
  (どちらも人間によるゲート)。origin ∈ {internal, joint} の場合、設立の実行は
  **プロジェクトをキーとして** 5 ステップで追跡される(設置 → 登記・許認可の
  分類 → 人員異動 → 完了確認。`chk-entity-formation`
  の証拠)。Green Field プロジェクトでは、ステップ群は設立に従う
  モード(ADR-0167):`new_entity` はこれらの五つのステップを維持し、`business_unit`
  (起点は内部のみ)は、決議 → 登記更新 → 許可保有者
  の確認 → 人員配置 → 完了確認を `chk-business-unit-formation` の証拠に基づいて実施する。案件をキーとする ADR-0057 パターンは非推奨となっている。
- **S12 — スコアカードと移行(ADR-0101)**:ポートフォリオのスコアカードビューは
  プロジェクトごとに `venture_scorecard` を参照する。中止/卒業の結果は、
  venture-portfolio-ic の用語を使用して、人が管理する移行判断台帳に記録される
  (next_tranche_released / held_evidence_incomplete / graduate_to_core /
  reduce_or_divest / kill_with_learning_captured)— これはポートフォリオガバナンスであり、
  S1–S11 の中止基準とは異なるカテゴリである。

## 運営委員会制度(ADR-0097、`procedures/_committees.yaml`)

登録済みの四つの委員会 — `route-steering-committee`(S4 のルート決定)、
`target-longlist-shortlist-committee`(S6/S7 のショートリストへの昇格)、
`entity-ic-committee` および `group-ic-committee`(S11 の投資委員会)。

- **構成**:固定の 5 役割の基本構成(領域専門家 — 唯一、
  担当トラックを切り替える席;業界;地域;定量的厳密性;レッドチーム)に加え、六つの
  常設の機能別の席(資金調達、用地・施設、法務、HR・労務、IR、
  IP)。`risk-officer` が `veto_dissent: true` を伴うレッドチームであり、
  すべての委員会で必須。この席を廃止するには新たな ADR が必要。
- **議長**:記録係パターンにおける `process-governance-manager` —
  取りまとめを行い、投票は一切しない。
- **決定モード**(クローズドenum):`human_only`、`agent_team`、`hybrid`。
  モードによって確認者が変わることはありません。`agent_team`モードでは、議長による取りまとめは
  `gate_evaluation`の**PROPOSALとして記録され、`gate_decision`にはなりません**
  (設計境界 #2、ADR-0053/0094)。
- 全メンバーに対する`rounds: 2`は、ラウンドエンジンにのみ適用されます。
  以下の保留リストを参照してください。
- **会議エンジン(ADR-0204)**:会議は、ターン制の
  対話または従来のラウンドエンジンのいずれかで実行され、セッションごとに一度選択され、
  セッションメタデータに保存されます。`CO_NEWBIZ_COMMITTEE_ENGINE`が未設定の場合(または`turns`)は、
  対話エンジンが選択されます。これは2026-11-21のオーナー決定以来のデフォルトです。
  `CO_NEWBIZ_COMMITTEE_ENGINE=rounds` は明示的なオプトアウトであり、それ以外の値は
  招集時に例外を発生させます。`human_only` セッションはラウンド経路に留まります。
  ラウンドエンジンは明示的なフォールバックに限られ、暗黙的なフォールバックになることはありません。対話形式の会議では、議長が
  議題の各問題について3-5人の参加者を選びます(拒否権 / 必須席は常に
  含まれます)。各席の参加者は表示名を使って質問、回答、反論を行い、参加者のみが
  議題ごとの合意について投票する。不参加者は欠席として記録され、
  同意としては一切数えられない。ハイブリッドモードでは、人間の参加者に一定の範囲内で最低限の時間が保証される
  (各ターンにつき3 minutes、各会議につき20 minutes)。議事録はスキーマv2で保存される
  (対話形式、turn-id参照)。以前の会議はv1の形式のままとする。
  プロンプトは`committee.agenda`(v2)、`committee.turn`、
  `committee.consensus`と`committee.minutes_turns`。これらは
  `agent: null`を持ち、specアクティビティがないため、フローコンソールはこれらを
  動的項目として数え、`/api/flows`のプロンプトリストにのみ表示します。

## エンドツーエンドの自動パイプライン(ADR-0102)

`app/web-next/lib/pipeline.ts`は、
`evaluateProcess`のルールテーブルをループ内で使用するステートマシンです。業界(`md_industry`)
と開始企業(`md_company`)が与えられると、`advancePipeline`
(pipeline.ts:386)は現在のステージの自動処理を実行して再評価し、
**人間による判断が必要な箇所でのみ一時停止します**(ゲートのgo/hold/kill、ビジネスケースの
採用、チェックリストの最終承認、トラック/ルートの確認、S12への移行)。
`pipeline_run`(migration 0072)はステータス`running` /
`paused_for_human` / `completed` / `failed` / `killed`を保持します。一時停止時には
`pipeline_paused`通知を書き込みます(pipeline.ts:497)。OSスケジューラーのバッチ
`scripts/co-newbiz/watch-run.ts`はパイプラインの再開処理を実行します
(watch-run.ts:203–239)。`resumePausedPipelines`(pipeline.ts:586)は、
障害要因が解消した実行を自動再開し、残りは一時停止したままにします。昇格は前提条件が満たされると
パイプライン内で行われます(pipeline.ts:276–290)。

## 延期された機能 / 環境変数で切り替わる機能

隠されたものではなく、明示された未対応事項です:

- **LLMを利用するエグゼキューター** — ほとんどの生成エグゼキューターはデフォルトで決定論的に
  動作します。LLMモードは環境変数による切り替えで利用でき、オプトインです:
  `CO_NEWBIZ_BUSINESS_CASE_AGENTS=llm`(S8、business-case-generator.ts:18、
  `setExecutorFactory`パターン)、`CO_NEWBIZ_DD_TAILOR_AGENTS`(S9 WebSearch
  の調整)、および
  `CO_NEWBIZ_LLM_PROVIDER / _MODEL / _BASE_URL / _API_KEY`ファミリー。
  委員会の審議(owner decision 10、ADR-0196改正 2026-11-09)
  にはLLMモードの環境変数はありません(会議エンジンの切り替えは
  `CO_NEWBIZ_COMMITTEE_ENGINE`、運営委員会のセクションを参照)。
  会議はLLMプロバイダーが設定されている場合にのみ実行されます
  (`CO_NEWBIZ_LLM_PROVIDER / _API_KEY / _MODEL`)。設定されていない場合、招集は
  `llm_required`で拒否されます(CLIの`--deterministic`フラグまたは
  注入されたcallAgentが唯一の決定論的な経路です)。
- **ラウンド1のみの機能別席の参加(ラウンドエンジン)** — メンバーが12人いるため、
  機能別席ごとのメンバー単位の`rounds: 1`が検討され、延期されました。
  これを明確に表現するには、
  `committee-session.ts`のハイブリッド経路と、`runDeliberationRounds`の両方を
  `agent-orchestrator.ts`で変更する必要があるため、全メンバーは`rounds: 2`を維持します
  (`_committees.yaml`フォローアップノート)。
- **スコアカードの重み / 頻度(ADR-0052の未解決事項b)** — 正確な
  ベンチャースコアカードの重み付け方式と見直し頻度は、引き続き未解決の
  問題;S12の完了条件はADR-0150の六つの基準のセットである
  (各レビューサイクルで新たに行うスコアカードレビュー + 人間による移行判断
  には根拠が伴い、各移行にはそれぞれの基準に固有の記録が付随する —
  flow.spec S12 completionCriteria)。
