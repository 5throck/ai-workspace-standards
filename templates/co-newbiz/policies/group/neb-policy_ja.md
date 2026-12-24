---
governance_doc_id: pol-group-neb
layer: policy
title: グループ新規事業審査方針
scope: shared
level: group
version: 1.2.1
enforceability: mandatory
owner_agent: process-governance-manager
approver_role: group-ic
effective_from: 2026-08-20
review_cycle_months: 12
lang: ja
counterpart: neb-policy.md
---
# グループ新規事業審査方針

**ステータス**: 有効(v1.2.1、[ADR-0187](../../docs/adr/0187-process-ssot-decision-evidence.md) phase P2により2026-10-28改定、記録 `DEC-20261028-01`。以前の版: ADR-0187 P0によるv1.2.0、記録 `DEC-20261027-03`、[ADR-0186](../../docs/adr/0186-gate-integrity.md)によるv1.1.0、記録 `DEC-20261027-01`)
**正式設計**: [design v1.0 §6](https://github.com/5throck/ai-workspace-standards/blob/main/docs/designs/2026-08-19-co-newbiz-design_ko.md)、[Stage 1 meetings](../../memory/meeting-2026-08-20-m1-process-skeleton.md)により詳細化。

## 1. 目的と適用範囲

本方針は、ScreeningからGroup ICまで、グループ全体のあらゆる新規事業審査(Green Field(新設)およびBrown Field(M&A))を規定する。五層のガバナンス階層(方針 → 手順 → ガイドライン → チェックリスト → テンプレート)における最上位文書である。各事業体は追加文書を設けることができるが(`policies/entities/<entity>/addendum.md`参照)、本方針の必須条項を緩和してはならない。

## 2. 必須要件

1. **ステージゲートは順番に通過し、システムによって強制される。** ゲートでのGOには、当該トラックのゲート順序における直前のゲートで、有効なGOと成果物が記録されていることが必要である。ゲート順序は、Green Field: Screening → Pre-FS → FS → DD → Entity IC → Group IC、Brown Field: Screening → Pre-FS → Target Screening → FS → DD → Entity IC → Group IC。Entity ICまたはGroup ICのGOは、別の人物による副署(§2.9)後にのみ有効となる。失効した決定や副署のない決定は、ゲート順序上GOでないものとみなす。HOLDとKILLはゲート順序によって阻止されない。Entity ICの承認はグループレベルの手続きに入るための必須の前提条件であり、システムは警告するだけでなく、移行を拒否する。
2. **FSゲートが開く前に、WACCとハードルIRRは必ず`kind=user`でなければならず、`assumed`であってはならない。** 暫定的な割引率は、その後のすべてのNPVを無効にする。WACCの対象と両方の率がユーザーによって確認されるまで、Stage S8は完了せず、FSのGOは拒否される(Brown Field: bf-13の免除に取得企業ベースの代替措置が記録されていない限り対象企業、Green Field: 投資事業体)。確認されるまで、割引率を使用するすべての出力には暫定と表示する。
3. **Brown Field審査では、必須のクロスチェック検証項目六件すべて**(antitrust、customer-retention、incentive、hr-integration、certification transferability、region-lead labor review)をDD終了前に記録しなければならない。この要件には免除手段がない。これは完全性の確認であり、例外の対象となる判断事項ではない。完全性は手動で設定したチェックリストの状態ではなく、検証項目の完全性エンジン(宣言済み 6 / 該当 N / 完了 M)から算出する。チェックリスト項目(bf-01)は算出結果を読み取り専用で表示し、該当する検証項目が欠けている間はDDのGOを拒否する。
4. **認証の支配権変更時の移転可能性**がBrown Field案件の投資仮説を支える重要要素である場合、Pre-FSゲートの終了までに確認しなければならない。この確認は認証機関自身の規則を根拠とし、対象企業の説明から推測してはならない。投資仮説を支える重要要素である場合、この確認はPre-FSのGOに対する必須の阻止条件である(チェックリスト項目bf-03はbf-01およびbf-02と同様に拘束力があり、免除できない)。これは確認のみを要する項目ではない。
5. **Kill Criteriaには拘束力がある。** Kill Criteriaの条件(design §8.2、プロセスマップ)に該当するプロジェクトは停止する。Kill Criteriaを覆すには、事業体の一方的な行動ではなく、明示的なGroup ICの決定を記録する必要がある。この覆しは、`group-ic-reviewer`の役割を持つ人物が事業体および基準ごとに理由を付して発行する、記録・監査対象の`kill_criteria_override`であり、正式なGroup IC開催前にも発行できる。アクションが`halt`である基準には拘束力がある。一致する覆しが存在しない限りGOは拒否され、その発行者は、阻止が解除される決定を記録する人物とは別でなければならない。その他のアクションを持つ基準、およびシステムが評価できなかった基準については、理由を付した確認の記録が必要である。
6. **情報保護は譲れない要件である**(design §8.10、meeting M7-1)。エージェントは呼び出し元ユーザーの権限を継承し、独自のアカウントを持たない。`management_package`は実名を決して保存しない。`comp_benchmark`には最低5人のコホートが必要である。MNPIプロジェクトでは、アクセス前にインサイダー登録が必要である。
7. **すべての成果物は、ゲートが開く前に三段階のレビュー**(AI形式 → AIクロスドメイン → 人間による最終レビュー)を通過する。規則、ゲート承認、投資判断、セキュリティ/プライバシーモデル、ADRは、AIレビューだけでは通過できない。**明示された例外 — Target Screening:** brownfieldの`target_screening`ゲート決定(S7ショートリスト)はゲートレビューパイプラインを通さない(AI-2nd段階および人間による最終スナップショットはない)。人間によるゲート記録と候補ごとのスクリーニング証拠がレビューを担い、ゲートには引き続き人間の決定の記録が必要である(ADR-0153 addendum 2026-10-22 a、ADR-0187によりここで明示)。ほかに例外はない。すべてのステージ出力はレビュー要件とともにレビュー台帳に記載され、デフォルトはAI-2nd必須である。台帳にない出力は報告・修正すべき網羅性の欠陥であり、黙示的な免除ではない。
8. **プロジェクトは、開始時に固定された方針バージョンの下で評価される**(`project_policy_pin`)。これはGroup ICでも同様である。ただし、重大な方針変更により明示的な再評価の決定が必要となり、`policy_change`として記録される場合を除く。
9. **ゲート記録の完全性。** いずれのゲートでも、GOは決定時点で判明していた事項についてサーバーが算出した変更不能なスナップショットとともに記録される。対象は、kill criteriaの結果(発動、未評価、非稼働)、RAGグレードとデータ信頼度の上限、検証項目の完全性、未解決の免除不可項目、WACCの状態、有効な免除および未解決の条件である。記録者は判断を要する各項目を理由とともに確認する。クライアントがこれらの事実を提供することはない。本方針がすでに拘束力を与えている項目(§2.1のゲート順序、§2.2のWACC、§2.3の検証項目、§2.4のbf-03、§2.5の拘束力のあるkill criteria)のみが必須の阻止条件であり、それ以外はすべて確認事項である。理由には実質が必要であり(文字体系ごとの最小文字数と単語数、プレースホルダーや文字の繰り返しは拒否)、この検査は形式のみを対象とする。理由の妥当性は人間のレビュアーに委ねられる。AIの推奨が存在し、記録された決定がそれと異なる場合は、相違の理由が必要である。Entity ICとGroup ICの決定には起案者と確認者が必要であり、確認者は対応する人間の役割(`entity-ic-reviewer`または`group-ic-reviewer`)を持つ別の人物である。HOLDとKILLは決して阻止されず、記録済みの決定が遡って編集または無効化されることはない。従来の記録にはラベルを付け、書き換えない。エージェントとMCPツールは提案できるが、確認、副署、承認、解除、覆しを行うことはできない。
10. **先行条件は追跡される。** 条件付き決定またはGO決定に付された条件は、担当者の役割、解消期限(Group IC、設立またはクロージング)およびステータスを持つ追跡対象である。未解決のGroup IC対象条件はGroup ICのGOを阻止し、未解決の設立またはクロージング条件がある間はS11が未完了のままとなる。条件は、ICレビュアーの役割を持ち、その条件を作成していない人物が、注記を付してのみ解消できる(クロージング条件には証拠も必要)。未解決のHOLDで不足している成果物と`mark_conditional`のkill結果は条件候補として提示され、候補を除外するには理由が必要である。
11. **免除および`na`の規則。** 免除の有効期間は最長90日である。一人が申請し、別の人物が承認する。承認者は申請者とは別人で、`entity-ic-reviewer`(グループレベルの項目では`group-ic-reviewer`)を持つ必要がある。承認時刻は承認者の認証済みIDとともに記録し、自由記述の名前は使用しない。必須で免除対象とならない項目には免除を適用できず、すべての免除で既存のチェックリスト項目を指定する。必須項目を`na`とするには理由が必要で、別の人物が確認する。必須項目の未確認の`na`は保留扱いとなる。拘束力のある項目は`na`にも免除の対象にもできない。

## 3. Group IC固有の審査軸

meeting M2に従い、Group ICはEntity ICが構造上答えられない問いに答える。

- **ポートフォリオ適合性** — 他のグループ会社の事業との重複または共食い。
- **グループ内取引のコンプライアンス** — 関係会社との取引を含む案件について、Fair Trade Act Art. 47(関連当事者への不当な利益供与)に照らしたスクリーニング。
- **資本配分の順位付け** — Group ICは通常、単独案件の単純な承認/却下ではなく、同じ資本予算をめぐって競合する複数の同時進行中の`group_agenda`提案についての順位付けの決定である。
- **グループ信用および持株会社の行為制限の遵守。**

Group ICの決定は`approved`、`rejected`、または**`conditional`**(減額された資本での承認、または特定の是正措置を条件とする承認)となり得る。`conditional`は`approved`に付記される注記ではなく、独立した正式な結果である。

## 4. Kill Criteria(グループレベルの拘束力あるリスト)

kill criteria台帳(`procedures/_kill-criteria/<procedure>__<criterion>.json`)は、唯一の正規のkillリストである。各基準の文言とアクションについては手順のYAML宣言が引き続き権威ある定義であり、台帳には手順ごとに一つのエントリとして記録する。`process/flow.spec.yaml`は、ゲートごとにそこで拘束力を持つ台帳キー(`killCriteriaRegistry`)を列挙する。その`killCriteria`文字列は人間向けの要約にすぎない。以下のグループレベルの拘束力あるリストは台帳の一部であり、キーで引用する。

| # | グループレベルの基準 | 台帳キー |
|---|---|---|
| 1 | 必須のインフラ最低要件を満たす用地候補がゼロ(Green Field)。 | `greenfield-screening__zero_site_clears_infrastructure_minimums` |
| 2 | DD終了時にBrown Fieldの必須検証項目六件のいずれかが欠けている。 | `brownfield-dd__any_of_six_ma_validators_missing_at_dd_exit` |
| 3 | リスク責任者の承認なしに、成長予測が過去実績/同業他社のベースレートの上位十分位を超えている。 | `greenfield-fs__growth_projection_outside_top_decile_without_risk_officer_signoff` |
| 4 | 下振れシナリオにおけるコベナンツ違反。 | `brownfield-dd__covenant_breach_with_coc_acceleration_under_downside`(Brown Field)、`greenfield-dd__covenant_breach_under_downside_financing_plan`(Green Field — 下振れの判定条件が決まるまでは宣言済みだが非稼働。DDゲートのレビュアーが資金調達DDに照らして判断する)。 |
| 5 | 投資仮説を支える重要要素である必須認証が移転できない。 | `greenfield-pre-fs__certification_transferability_unconfirmed_and_load_bearing`、`brownfield-pre-fs__certification_transferability_unconfirmed_and_load_bearing`、`brownfield-dd__certification_transferability_computed_by_inference_not_confirmation` |
| 6 | パートナーなしでは事業を進められない場合のパートナー調達の失敗(partnership-agent参照)。 | `greenfield-screening__partner_dependency_unconfirmed_and_no_alternative`、`brownfield-dd__partner_dependency_unconfirmed_and_no_alternative` |

このリストへの基準の追加または削除は、ADRおよび`policy_change`記録(§5)の下で、対応する台帳エントリと手順宣言の追加または削除と同時にのみ行う。ADR-0187 phase P1以降、整合性検証により、この表、台帳およびflow.spec `killCriteriaRegistry`の一致が維持される。

## 5. 改定

本方針の改定には、発効前にADR(design §6.5/§11のトリガーリスト)と影響分析を含む`policy_change`記録が必要である。遡及適用には`project_policy_pin`が適用される(上記§2.8)。履歴: v1.2.1(2026-10-28)— §4の基準4は、ADR-0187 phase P2の下で`greenfield-dd`に宣言されたGreen Fieldのコベナンツ違反の台帳キーを引用。`docs/decisions/DEC-20261028-01.md`参照。v1.2.0(2026-10-27)— §2.7はTarget Screeningのレビュー例外とレビュー台帳のデフォルトを明示。§4はADR-0187の下、kill criteria台帳を正規リストとして引用。`docs/decisions/DEC-20261027-03.md`参照。v1.1.0(2026-10-27)— ADR-0186の下で§2.1–§2.5を改定し、§2.9–§2.11を追加。`docs/decisions/DEC-20261027-01.md`参照。

## 6. 関連文書

- `policies/entities/*/addendum.md` — 事業体固有の追加事項
- `procedures/_shared/*` — 本方針の要件を実施する手順
- `procedures/_kill-criteria/` — 正規のkill criteria台帳(§4)
- `docs/governance/governance-operations.md` — コンプライアンス監視、免除、解釈台帳
- `docs/planning/transition-plan.md` — 既存の審査慣行を本方針へ移行する方法
