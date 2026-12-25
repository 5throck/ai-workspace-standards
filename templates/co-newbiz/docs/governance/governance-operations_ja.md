---
lang: ja
counterpart: governance-operations.md
---
# ガバナンス運用

**責任者**: compliance-officer
**正式な設計**: [設計 v1.0 §6.6](https://github.com/5throck/ai-workspace-standards/blob/main/docs/designs/2026-08-19-co-newbiz-design_ko.md)

> ポリシーの策定はガバナンスの半分です。この文書はもう半分、つまりチームが作成したルールを運用し続けるためのものです。具体的には、コンプライアンスの監視、適用免除、解釈登録簿、ガバナンスKPIを扱います。これがなければ、規程集は誰も遵守を徹底しない文書にすぎません。

## 1. コンプライアンス監視

各ステージゲートで、`compliance-officer`は次の項目を確認します。

- ゲートで必要な成果物がすべてそろっていること(`procedures/*/schema.yaml` `steps[].output_type`に準拠)。
- 必須のチェックリスト項目がすべて完了していること(チェックリストはステージ 2.4 — `checklists/`を参照)。
- いずれかの確認に不合格となり、**かつ、その具体的な不備を対象とする有効な適用免除がない場合**、ゲートは**ブロック**されます。

これは裁量によるレビューではなく、システムによって強制されるチェックです。`procedures/_validate.ts`および今後の`compliance_check`スキーマ(設計 §6.6、ステージ 4)を参照してください。

## 2. 適用免除

適用免除は、明示的に記録される例外措置です。これがないと、違反が潜在化します。

| ルール | 詳細 |
|---|---|
| **有効期限は必須** | すべての適用免除には有効期限があります。無期限の適用免除は事実上のポリシー廃止であり、認められません。 |
| **承認権限** | 規程層の適用免除 → Group IC。手順層の適用免除 → `process-governance-manager`。チェックリスト項目の適用免除 → 該当するドメインリード。 |
| **完全性チェックには適用免除なし** | 六つのバリデーターによるBrown Fieldクロスチェック(設計 §8.9-1(f))には適用免除の措置はありません。これは判断を要するものではなく、完全性チェックです。 |
| **集中状況の監視** | 同じ条項に適用免除が繰り返し蓄積する場合、それは違反が繰り返されている証拠ではなく、規程自体が実態に合っていないことを示すシグナルです。これは懲罰的な指標ではなく、改定の優先順位(下記§4)を決めるための主要な入力です。 |

## 3. 解釈登録簿

疑問が生じた場合 — "does this clause apply to our case?" — 回答を記録します。次回に一から導き直すことはせず、明示的な置き換えの注記なしに後の回答で矛盾させることもありません。

- 依頼者: すべてのエージェントまたは人間のレビュアー。
- 回答者: 対象のガバナンス文書の`owner_agent`(例: ポリシーの法的な質問には`legal-counsel`、手順に関する質問には`process-governance-manager`)。
- 定義済みの用語に関する質問については、公開された解釈を用語集のMCP `lookup_term`連携を通じて検索できます。

## 4. ガバナンスKPI

| 指標 | 明らかになること |
|---|---|
| ゲートのサイクルタイム(ゲートごとの中央値) | 手順がボトルネックになっているか |
| ゲートの却下率 | 前工程の品質が低いか、または基準が適切に設定されていないか |
| チェックリスト完了率 | 実質ではなく形式でゲートを通過していないか |
| **条項別の適用免除件数と集中状況** | どの規程条項が実態に合っていないか — 改定の優先順位を決める |
| 手戻り率 | どのステージが最も頻繁に作業を前工程へ戻しているか |
| 解釈に関する照会件数とトピック | どの条項が曖昧か |

**適用免除の集中状況と解釈に関する照会のトピックは、次の規程改定サイクルに向けた主要な入力です** — 改定の優先順位は直感ではなく、このデータに基づいて設定されます(設計 §6.6)。

### 4.1 ゲートの完全性に関するKPI(ADR-0186)

`compliance-officer`が運用し、定義の責任は`process-governance-manager`が担います。運用上の期間は暦週、傾向の期間は直近4週間です。レビューの頻度は、shadow期間中およびいずれかのファミリーをenforceに切り替えた後の最初の四週間は週次、その後は月次です。"LI"は**ファミリーをenforceに切り替えるための先行指標**を表します。テーブル名と列名は、設計`2026-10-26-gate-integrity-design.md`のセクション 6およびセクション 11の監査イベント名に従います。リリース済みの列が異なる場合は、リリース済みのスキーマを優先し、記録された決定を通じてこの表を修正します。以下の「ソース」列は、`app/web-next/lib/gate-integrity-kpis.ts`が読み取るリリース済みスキーマに合わせて2026-10-27に修正され、このセクションの要件に従い[DEC-20261027-02](../decisions/DEC-20261027-02.md)に記録されました。KPIは`GET /api/admin/gate-integrity/kpis`によって提供されます(管理者のみ。`compliance-officer`は管理者セッションを通じて読み取ります)。

| # | KPI | 正確な定義 | ソース | 閾値超過と対応 |
|---|---|---|---|---|
| G1 | GO/HOLD/KILLの構成比 | ゲートおよび期間ごとの、決定別の`gate_decision`行の件数と割合(エンティティおよびゲートごとの最新の有効な決定。レガシー行は別途報告)。 | `gate_decision.decision, gate, decided_at`。レガシー = `gate_decision_snapshot`行なし | 10件以上の決定でGOの割合が95 percentを超えるゲート、または構成比が直近4週間と比べて30ポイントを超えて急変したゲートについて、compliance-officerがrisk-officerと基準調整レビューを開始します。 |
| G2 | AIと人間の判断の乖離率 | `ai_recommended_decision`が設定され、`decision`と異なる決定の数を、AIの推奨がある決定の数で割った値。 | `gate_decision.ai_recommended_decision, decision, ai_brief_id` | 10件以上の決定で率が40 percentを超えるか、または0 percentの場合、ブリーフの品質(risk-officer)または形骸化した承認(compliance-officer)をレビューします。S1/S2のベースレートループに反映します。 |
| G3 | 乖離理由の有無(`divergence`のLI) | 乖離した決定のうち、空でない`divergence_reason`が根拠プロファイルを満たす件数を、乖離した決定の総数で割った値。enforceでの目標は100 percentです。shadowでは不足分は`would_block:divergence_reason_required`に等しくなります。 | `gate_decision.divergence_reason`。監査`gate_integrity.would_block:divergence_reason_required` | shadowで不足がある場合、`divergence`を切り替える前にUI/提案フローを修正します。 |
| G4 | 種類別の確認件数 | ゲートおよび期間ごとの、`kind`別の確認行数(中止が発動、中止が未評価、RAG red、RAG absent、未解決の適用免除不可項目、その他)。 | `gate_decision_snapshot.acknowledgements_json`(エントリごとの種類。`gate_decision_acknowledgement`テーブルは存在しません) | 理由の内容を根拠とする却下が確認件数の10 percentを超える場合、または同じ理由の文面が5件を超える決定で再利用されている場合は、確認疲れを示します。基準ではなく、グループ化を調整します。 |
| G5 | GO時の未評価の中止基準の割合(`kill_binding`、`snapshot_ack`のLI) | ゲートごとの、GO決定のスナップショットにおける未評価の基準の数を、適用される基準の数で割った値。 | `gate_decision_snapshot`の中止基準の結果 | いずれかのゲートで25 percentを超える場合、`kill_binding`を強制する前に、根拠となる変数を提供するようrisk-officerに回します。すべての場所で未評価となっている停止クラスの基準は、有効化に関する欠陥です。 |
| G6 | would_block件数(shadow)(LI、全ファミリー) | ファミリーおよびコード別の週ごとの監査イベント`gate_integrity.would_block:<code>`の件数。未レビューとして報告されます。説明済み/未説明のフラグは、週次レビューに記録されるレビュアーの判断であり、システムには保存されません。 | `audit_log`(`appendAudit`)のアクション接頭辞`gate_integrity.would_block:` | 未説明のイベントがある場合、そのファミリーの切り替えをブロックします。説明済みのイベントは、フィクスチャ、既知のレガシーレコード、または修正済みの欠陥に関連付ける必要があります。 |
| G7 | 連署の遅延時間と保留件数 | `entity_ic`および`group_ic`について、`approval_chain.decided_at`(`gate_decision_id`で結合)から`gate_decision.decided_at`を引いた値の中央値とp90、および`pending_countersign`の判断件数。 | `gate_decision.decided_at`、`approval_chain.decided_at`を`gate_decision_id`で結合;`gate_decision.countersign`を監査 | 5 business daysを超える保留、またはp90が10 business daysを超える場合:人間の役割担当者にエスカレーションする。役割の担当者が継続的に単独である場合、O-1は満たされない。 |
| G8 | 未解決の前提条件と経過日数 | 未解決の`condition_precedent`行。経過日数は現在時刻から`created_at`を引いた値。30 daysを超えた件数と、`clear_by`ゲートを通過したものを報告する。 | `condition_precedent.status, created_at, clear_by` | 30 daysを超える未解決案件がある場合:オーナーの役割担当者に通知する。到達済みの`clear_by`ゲートで未解決の案件がある場合:ゲートは設計上ブロックされるため、ICレビュー担当者に報告する。 |
| G9 | 適用除外の件数と経過日数 | 有効、期限切れ、および14-days以内に期限切れとなる適用除外。有効な適用除外の平均経過日数。条項別の集中度(既存の適用除外KPI)。 | `waiver.approved_at, expires_at, clause_ref`;`waiver.approve`を監査 | 期限切れだが依拠されている適用除外、または90 daysを超える有効な適用除外(enforceでは不可能なはず)がある場合:platform-leadに不具合を報告する。条項別の集中度は改定サイクルに反映する。 |
| G10 | `na`の確認遅延時間と滞留件数(`waiver`のLI) | `na_confirmed_by`のない必須項目の`na`行。`na`の入力から確認までの日数の中央値。従来分の未確認件数。 | `project_checklist_item_state.status='na', na_confirmed_by, na_confirmed_at` | 14 daysを超えて未確認の場合:確認担当者にリマインダーを送る。`waiver`が切り替わる前に、従来分の滞留案件をレビューしなければならない(ランブックの前提条件)。 |
| G11 | S8+におけるWACC暫定割合(`wacc`のLI) | S8以降のプロジェクトのうち、WACCの対象が未設定、または`wacc`/`hurdle_irr`の前提が`kind=user`でないプロジェクトの数を、S8以降の全プロジェクト数で割った値。 | `md_project.wacc_subject`、前提`kind`、プロセス段階 | `fs`への移行時に割合がゼロでない場合:quant-methodologistがWACC入力セッションを実施する。`wacc`が切り替わる前に、割合をゼロにするか、各例外をオーナーが明示的に受け入れなければならない。 |
| G12 | ブロックされるはずの事象がない日数(LI、全ファミリー) | 当該ファミリーについて説明のつかない`would_block`イベントがゼロである連続日数。ただし、そのファミリーの種類に属するゲートへの書き込みが少なくともN件観測されていること(Nはランブックで設定)。 | G6とゲートへの書き込み量から算出 | 説明のつかないイベントが発生するたびにカウンターをリセットする。 |

訂正注記(2026-10-27、出荷済みスキーマを優先):G1とG7は`gate_decision.decided_at`を使用します(`created_at`ではありません)。G4とG5は`gate_decision_snapshot.acknowledgements_json`を読み取ります。G7の連署の発効時刻は、`gate_decision_id`で結合された`approval_chain.decided_at`です。G6はすべての`would_block`イベントを未レビューとして返します。[DEC-20261027-02](../decisions/DEC-20261027-02.md)に記録されています。

## 5. ポリシー変更 → システム反映パイプライン

1. 改定を提案(ADRトリガーリストに従いADRが必要 — `docs/adr/README.md`を参照)。
2. 影響分析:影響を受ける`procedure`、`rag_rule`、`assumption`、チェックリスト、および用語集の用語への参照を特定します。
3. `process-governance-manager`が変更計画を起草し、PMが承認します。
4. システム反映:手順スキーマ、`rag_rule`、チェックリスト、用語集を更新します。ドキュメント表示面については、別途再生成する手順は不要です — `/library`(ADR-0108)はこれらの原本をリアルタイムで読み取るため、変更がコミットされるとすぐに反映されます。
5. **遡及適用の判断**:進行中のプロジェクトは、変更が明示的な再評価を強制するほど重大でない限り、現在の`project_policy_pin`バージョンを維持します。再評価は`policy_change`の決定として記録され、通知なしに適用されることはありません。
6. 影響を受けるプロジェクトオーナーへの通知。

## 6. 実施頻度

この運用における日次・週次・月次・四半期ごとのサイクルについては、`docs/governance/ops-cadence.md` *(Stage 2のフォローアップ)*を参照してください。月次のガバナンスKPIレビューと、免除や解釈を契機とする四半期ごとの改定レビューは、`compliance-officer`が担当します。

## 7. ガバナンス文書の階層(再確認)

| 階層 | 拘束力 | 例 |
|---|---|---|
| ポリシー | 必須 | `policies/group/neb-policy.md` |
| 手順 | 必須 | `procedures/_shared/brownfield-screening/` |
| ガイドライン | 推奨 | `guidelines/*` |
| チェックリスト | 項目ごと(`mandatory: true\|false`) | `checklists/*` |
| テンプレート | 推奨 | `templates/deliverables/*` |

この文書が運用に移す階層表については、設計書の§6.1を参照してください。
