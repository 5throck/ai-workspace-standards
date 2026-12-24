---
lang: ja
counterpart: rag-framework.md
---
# RAG スコアリングフレームワーク — 詳細ルール

**責任者**: process-governance-manager(financial-analyst、quant-methodologist、risk-officer と共同)
**正式な設計**: 設計 v1.0 §4-2 / 会議 M3 / ADR-0016
**ステータス**: Stage 3 ドラフト — 以下の閾値は会議 M3 の決定事項(D-M3-1 から D-M3-4)であり、将来の `rag_rule` テーブル(Stage 5)の初期設定に使える程度に具体的に定められている。手動での適用は今から開始する。

## 1. 六つの評価軸

Financial、Market、Data Confidence、Regulatory/Permit、Technical/Execution、Risk。各評価軸の入力情報の出所については `docs/governance/process-map.md` を参照。

## 2. Financial 評価軸の判定区分(D-M3-1)

| 判定 | 条件 |
|---|---|
| Green | IRR ≥ ハードルレート + 2.0pp **AND** ダウンサイドシナリオにおける DSCR ≥ 1.3x |
| Amber | IRR ≥ ハードルレートだが、Green 区分には達していない(いずれかの条件を満たしていない) |
| Red | ベースケースで IRR < ハードルレート |

前提条件: この評価軸を採点する前に、WACC/ハードルレートが `assumption.kind = 'user'` でなければならない(設計 §4-1)。会議 M1 でこれが Pre-FS の開始条件として確定しているため、順序はすでに満たされている。

## 2.5. Regulatory/Permit 評価軸 — 構造的措置と行動的措置

独占禁止法上または規制上の是正措置を、単一のパターンで判定することはできない。パイロット案件では構造的に異なる二つの実際の形態が現れており、それぞれ異なる方法で判定すべきである。

- **行動的措置**(継続的なコンプライアンス義務。例:pilot 001の3年間の供給・価格設定条件):**義務の全期間にわたり**Amberと評価する。途中で義務が履行完了となることはなく、義務は継続中(Amber)か失効済み(再評価)のいずれかである。
- **構造的措置**(一度限りの取引完了条件。例:pilot 008の義務的な事業売却):**条件が未履行の間は**Amberと評価する(実際に取引が完了しないリスクがある。例えば、事業売却先の探索が失敗する可能性がある)。ただし、行動的措置とは異なり、履行完了後に監視すべき事項は残らないため、**条件の履行完了が確認されれば**Greenに向けて再評価できる。

両方の形態に同じ評価パターンを適用してはならない。履行完了した構造的措置と継続中の行動的措置は、たとえ両方が「conditional approval」に由来していても、同じリスクではない。

## 3. データ信頼度の評価項目と上限(D-M3-2、D-M3-3)

| チェーンの信頼性等級 | データ信頼度等級 |
|---|---|
| A | Green |
| B | Amber |
| C、または鮮度ゲート違反 | Red(「judgment withheld」) |

**総合RAGルールは加重平均ではなく、優先順位に従う**(D-M3-3、これはフレームワークの中で最も重要なルールである。ADR-0016参照):

```
overall = RED   if any dimension is RED, OR a Kill Criteria condition is triggered
overall = GREEN if all six dimensions are GREEN (including data confidence)
overall = AMBER otherwise
```

データ信頼度は、Greenルールが要求する六つの評価項目の一つであるため、構造上、評価の上限を制約する。Grade-Bの代理チェーン(信頼度 = Amber)では、他の五つの評価項目がどれほど優れていても、すべてGreenという結果は不可能になる。

## 4. ヒステリシス(D-M3-4)

| 移行 | トリガー |
|---|---|
| Amber → Greenへの格上げ | IRR ≥ ハードル + 2.0ppが、丸々一回の実行サイクルにわたり維持されること(単一日の取得データではない) |
| Green → Amberへの降格 | IRR < hurdle + 0.5pp |
| 最低維持期間 | 7 days。`run`のタイムスタンプに基づいて測定する。同じ暦日に手動で再トリガーされた二つの実行では、維持期間を満たさない |

## 5. ステージゲート閾値の適用範囲

設計§4-2に従い、閾値は`stage_gate`ごとに定義される。上記の区分は、完全な財務モデルが存在するようになったFS以降に適用される。ScreeningとPre-FSでは簡略化されたチェックを使用する(財務面はモデルの完成までデフォルトでAmberを上限とし、他の五つの評価項目は通常どおり採点する)。

## 5-1. ステージゲート閾値の適用範囲 — 市場評価項目(Decision 6、ドラフト)

`market`評価項目の**エビデンス層が実装された**(マイグレーション0017、PR-6)。`project_variable_snapshot`テーブル、最初の採点変数シード(市場/勝ち筋の変数9個 + `market.link_fit_quality`)、および`_threshold_placeholder`スカラーを持つ`enabled=0`としてステージングされた五つの`market-dd-*`ルール行であり、閾値会議で内容を埋める改ざん防止の骨組みである。**閾値会議は開催済みである**。承認済み記録`docs/decisions/market-thresholds.md`(2026-08-23)がすべての数値、補完値、`switching_cost_grade` CHECK enum(マイグレーション0019で実装)、および単独変数としての`competitive_intensity`の恒久的な禁止の根拠となる。マイグレーション0019は、ステージングされた五つの行をその場で確定し、記録で義務付けられた三つの行(Screening/Pre-FSのTAM成長ゲートの分割と`market-dd-right-to-win-absent`)を追加した。**有効化が実装された**(マイグレーション0022、PR-9)。Green以外の七つの市場行は、記録からそのまま転記された`policy_id` + `thresholds_source`を持つ`enabled=1`であり、`db/lib/rule-assessment.ts`が実行ごとにそれらを評価する(§5-3)。Greenの`market-dd-right-to-win`行のみが`enabled=0`のままであり、Decision 9のGreen上限はキャリブレーション後にのみ解除される。この小節は、設計のDecision 6(2026-08-22 RAG形式化設計、§1.1)で合意された段階的なルールを、§5の`financial`の扱いと同じパターンに従って文書化したものである。

| ステージゲート | ルール |
|---|---|
| Screening | `market`はデフォルトでAmberが上限となる。評価されるのは`TAM`と`growth_rate`のみで、いずれも`fact_industry`から取得される。他の市場評価軸(交渉力、競争の激しさ、スイッチングコスト、参入障壁、勝ち筋)は未評価のままとなる。 |
| Pre-FS | `TAM`/`growth_rate`はエビデンスに裏付けられていなければならない(単に存在するだけでは不十分で、非null値だけでなく`evidence_ref`が必要)。この段階では、完全な六軸の`value_chain_link`エビデンスはまだ求められない。 |
| DD | 完全な六軸の`value_chain_link`エビデンスが有効になり、Amberの上限が解除される。 |

これは財務面の段階的なアプローチ(§5)を反映している。エビデンスの基盤が完成していない評価項目はGreen評価を出せないが、利用可能なエビデンスが裏付ける場合には、Amber/Redのシグナルは引き続き有効である。

### 修正済みエビデンスマッピング(Decision 6)

設計の会議レビューでは、当初の計画にあったマッピング誤りが修正された(設計文書の会議統合セクションの「flip #4」を参照。韓国語の原文では「deojipim」という語が使われ、反転・覆された前提を意味する)。`value_chain_link.concentration_hhi`が測定するのは水平的な競争の激しさではなく、上流・下流の交渉力(サプライチェーンの隣接する階層における業界集中度)である。両者は逆方向を示すこともあり、混同すると気づかないうちに評価を誤る。修正後のマッピング:

- `concentration_hhi` → `bargaining_power`(元の意味)であり、`competitive_intensity`では**ない**。
- `competitive_intensity`は**新規で、出典がまだない**変数であり、`concentration_hhi`ではなく、`fact_industry`の慣例または`dimension_input`を出典とする。
- `switching_cost_grade`はマイグレーション0019以降、CHECK制約付きのenumである(`negligible`\|`low`\|`moderate`\|`high`\|`very_high`、D-M-MKT-2)。そのため、これに対する`in`述語はタイプミスによる誤りを防げる。`substitution_threat`はマイグレーション0020以降、CHECK制約付きである。D-M-MKT-2の付帯事項である、`switching_cost_grade`のメンバーを反映した五要素の順序型は、実装提案として提出され(リポジトリ全体の調査では、確立された用語はどこにも見つからなかった)、`docs/decisions/substitution-threat-vocabulary.md`(議長:process-governance-manager)により**2026-08-23に承認された**。この列を読み取るルールはまだなく、最初に読み取るルールはその記録を用語の出典として引用できる。
- Vars sourced from `value_chain_link` require `r2 >= 0.6` (mirroring `gradeChain()`'s own reliability threshold) — below that, the var is excluded as low-confidence rather than treated as present. The missing-vs-low-confidence distinction now exists at schema level: `project_variable_snapshot.status` carries a fourth member `low_confidence` (migration 0017 — the design DDL sketched three statuses, but Decision 6's own text requires the distinction). The enforcement has landed: `db/lib/snapshot-filler.ts` (the filler PR) writes all 22 seeded scoring vars once per run per the records' var contracts — an arg-max link below r2 0.6 yields `low_confidence` for `market.bargaining_power_hhi` with the value kept, while `market.link_fit_quality` is written truthfully `present` even below the floor. The market rules are enabled since migration 0022 (PR-9) and evaluated per run by `db/lib/rule-assessment.ts` (§5-3).

## 5-2. 技術/実行およびリスクの側面 — 段階的エビデンス層 (PR-7)

`technical_execution` と `risk` の各ディメンションの**エビデンス層が実装された**(migration 0018、PR-7):`evidence_var` シードをさらに11件追加した。いずれも `computed` である。market の判断に基づく変数とは異なり、すべてのソースが既存のテーブルまたはカラム(`dd_finding`、`certification`、`permit`+`permit_edge`、`contingent_liability`、`covenant_test`、`partner_candidate`)だからである。また、`tech-dd-*` / `risk-dd-*` のルール行八件を `enabled=0` にステージングした(`technical_execution` ×4、`risk` ×4。risk アジェンダの Decision-8 の軸に従い、アジェンダで概説された両方の形式の偶発債務、コベナンツ違反、パートナー調達の失敗――当初のマッピングでは完全に欠落していた risk-officer の中止トリガー――を対象とする)。**閾値の記録も作成された**:`docs/decisions/technical-execution-thresholds.md` と `docs/decisions/risk-thresholds.md`(いずれも 2026-08-23、各 `docs/decisions/open/` アジェンダに代わるもの)である。migration 0019 では、ステージングされた八行すべてを記録のマッピングテーブルに合わせてその場で確定し(すべての vocabulary カラムに CHECK enum を適用)、さらに技術面の Red 行三件(`tech-dd-trl-pre-validation`、`tech-dd-ip-disputed`、新しい `cert.load_bearing_non_transferable_on_coc` var を伴う `tech-dd-cert-load-bearing-loss`)を追加した。**有効化も実施された**(migration 0022、PR-9):11行すべてが `enabled=1` となり、`policy_id` + `thresholds_source` は記録どおりで、`db/lib/rule-assessment.ts` が実行ごとにそれらを評価する(§5-3)。

それぞれ独立して明記すべき境界に関する二つの記述:

- **`antitrust_finding` は前提として `risk` から除外される**(risk アジェンダ §2.1):これはすでに `regulatory_permit` に反映されており、一つの所見を六つのディメンションのうち二つで数えると、総合評価が単一のエビデンスに不均衡に左右されるためである。この方針の変更には別途 ADR が必要であり、閾値の決定では決して変更できない。
- **これらの次元について、完全なゲートのラダーはまだ文書化されていません**。これは意図的です。Marketの§5-1ラダーは、設計のDecision 6で決定されたために存在します。technical/riskについては、2026-08-23の記録では、screening→pre_fs→fsラダーではなく、ルールごとにステージゲートが割り当てられています(すべてのtechnical行 `dd`、riskのパートナー調達行の再記載 `pre_fs`、D-M-RISK-7)。また、述語のfail-closed `is_null`処理を超えるゲートごとの証拠不足への対応は、確定したラダーではなく、引き続き有効化作業(PR-9)の対象です。

## 5-3. ルール評価パス(PR-9の有効化)

`db/lib/rule-assessment.ts`(`assessRulesForRun`)は、段階的なレイヤーが待っていたルール評価コンシューマーです。実行ごとに、以下を行います。

1. 実行の`project_variable_snapshot`を設定します(`snapshot-filler.ts` 1.1.0 — 稼働中の`project_industry`バインディングがデフォルトのファクトファミリー業種セットです)。
2. ステージゲートの**有効な**ルールを読み込み(優先度順)、ADR-0046述語エンジン(Kleene意味論)を通じて、各`condition_expr`をスナップショットに対して評価します。
3. **優先度に基づく最初の一致を採用**して各次元を評価する(D-M-RISK-5、PR-9に固定):次元のグレードは、TRUEである最優先ルールのグレードとなる。Redルールにはより小さい優先度番号が付くため、Redの優位性は構造的に保証される(D-M-RISK-4 レイヤー 2、D-M-TE-8)。
4. **評価済み**の次元ごとに`rag_assessment`行を一つ書き込む。TRUEのルールがなく、いずれかのルールがUNASSESSEDの場合、次元はUNASSESSEDとなり、**行は書き込まれない**(デフォルトのAmberが永続化されることはない)。
5. すべてのルールが確定的にFALSEの場合、**Decision 9のGreen上限の下でAmber**と評価する。キャリブレーション前にGreenとなることはなく、永続化される根拠にはその上限を明記する。

ランタイムガードはマイグレーションレベルのガードを反映する。Green評価のルールが次元で採用された場合、Greenを返す代わりに**例外をスローする**(Decision 9 / D-M-MKT-11.2)。また、有効なルールがmarket/technical_execution/risk以外の次元を対象とする場合も、黙ってスキップせずに例外をスローする。`financial`/`data_confidence`/`regulatory_permit`は既存のスコアラー(`rag-engine.ts`)を維持する。これらは述語ルールではなく、ここでは総合行も作成しない(ADR-0049 §2:評価が不完全な場合、総合グレードは表示されない)。実行は不変である(ADR-0005)。スナップショットの複合PKにより、同じ実行を二度評価すると例外がスローされる。

## 5-4. 中止基準の評価パス(ADR-0057)

Kill-criteria registryには、その実行時コンシューマーが実装された。`db/lib/kill-criteria.ts`(`evaluateKillCriteria`)は、§5-3と同じADR-0046述語エンジンを通じて、プロシージャの**enabled**なレジストリエントリを実行の`project_variable_snapshot`に照らして評価する(変数の型強制は同一。fill-once compositionで、サポートされる順序はassess-first-then-evaluate)。ADR-0057に基づく意味:TRUE ⇒ エントリのアクションを伴う`triggered`、**UNASSESSED ⇒ `unassessed`に記載され、呼び出し元が判断する**――Kill CriteriaにADR-0049の誠実性ルールを適用する(証拠がないことは問題なしの証明ではなく、デフォルトで停止することもない)。FALSE ⇒ 発動していないと確定する。読み取り専用――上記§1の記述("overall = RED if ... a Kill Criteria condition is triggered")は、gate-flowの接続が評価レコードを利用するまで、人によるゲートの振り分けルールのままとなる。そのレコードは現在存在する。`db/repositories/kill-criteria.repository.ts`(`recordKillCriteriaEvaluation`、ADR-0058 §1)は、条件ごとの完全な台帳を`kill_criteria_evaluation`に永続化し(migration 0023――triggered/false/unassessedをすべて記録し、anchorsのスナップショットを保存する。意図的にcompliance_checkでもgate_pass_recordでもない)、gate-flowリーダーも同時に実装された。`getRecordedEvaluation`(同じリポジトリ、1.1.0)は、台帳をゲート影響サマリー(`halt`/`mark_conditional`/`escalate_to_risk_officer`/`unassessed`/`evaluated_false`)にまとめ、明示的な`never_evaluated`ステータスを付ける。要求されたスコープの行がゼロの場合、それを何も表示されない合格として扱うことは決してない(読み取り時にADR-0049を適用)。事実のみを示す。発動した条件がゲートを阻止するかどうかは、引き続き人によるゲートの判断に委ねられる(譲れない境界 #2)。ADR-0055の二つのエントリ(covenant halt、D-M-RISK-2;partner mark_conditional、D-M-RISK-3)は`policy_id: gd-0022-risk-thresholds`付きでenabledになっている。レジストリの状態は宣言済み29 / 実行可能2 / enabled 2(ADR-0052 §A/§Bのdeal-shape-chainおよびPMIのエントリ六つが2026-08-23に非稼働状態で追加された)。読み込み時の改ざん防止機能は、anchorsなしでenabledになっている場合に例外を発生させる。

## 6. キャリブレーション(ステージ3のフォローアップ)

会議M3のアクション項目A-3:キャリブレーションの試行では、上記のバンドを実際のゲート判定に信頼して使用する前に、過去の5-10件の意思決定に照らしてテストする。これは、`docs/planning/transition-plan.md`に基づくエンティティのオンボーディングによって、キャリブレーション対象となる過去の事例が十分に集まり次第実施する。ステージ3のフォローアップとして追跡し、それまでの間にバンドを手動で使用することを妨げるものではない(手動適用では、キャリブレーション用データセットが存在する前に、人が各グレードの妥当性を確認できる)。

**キャリブレーションの経路は一つではなく二つある**――pilot 004の所見F-1:独占禁止法のスクリーニングに関連するステップ(RAGのRegulatory/Permitの評価軸、`brownfield-dd`の独占禁止法ステップ)は、実在する公開済みの規制当局の判断に照らしてバックテストできる。パイロット001-003はまさにこれを行った。`group-investment-review`のグループ議題順位付けステップ(ステップ4:IRR-over-hurdle spread + RAG grade + capital requested)は**できない**。その入力は内部の資本配分数値であり、どのグループもその粒度では公に開示しないためである。このステップのキャリブレーションはチーム自身の内部の過去事例を待つ必要があり、他のステップとは異なり、公開事例による代替経路はない。

## 7. シードデータの構造(ステージ4/5への先行参照)

上記のルールは、`rag_rule`テーブルができ次第、直接コード化できるように記述されている(設計§4-2のスキーマ)。ここでの各行は`(stage_gate, dimension, grade, condition_expr, priority)`タプルになる。ステージ3ではスキーマに関する作業は行わない。この節は、ステージ4のSRSが会議の記録から閾値を導き直すのではなく、確定済みの情報源を参照できるように設けられている。

## 8. 関連項目

- `docs/governance/process-map.md` ―― ステージゲートフローにおけるRAG評価の位置付け。
- `docs/manuals/business-manual.md` §3 ―― 人間のレビュアーがRAGグレードをどう読み取るべきか。
- `memory/meeting-2026-08-20-m3-rag-criteria.md` ―― 元となった会議と議論の全容。
