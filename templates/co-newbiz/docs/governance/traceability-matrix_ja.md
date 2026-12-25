---
lang: ja
counterpart: traceability-matrix.md
---
# トレーサビリティマトリクス — 規制条項 → 手順 → システム要件 → 実装 → テスト

**担当者**: process-governance-manager, data-architect
**正式設計**: 設計 v1.0 §10(ステージ 4 タスク 4.2)、ADR-0033
**ステータス**: `docs/architecture/srs.md` の **Must** 優先度の要件をすべて網羅(MVP スコープ、ADR-0042)— これは、規制条項が変更された際に `policy:impact`(ステージ 5 CLI)が再確認すべき内容を正確に把握できるようにし、設計自体の問題 #9(規制は変わるが、システムが追従しない)を解決する仕組みです。ステージ 5 は完了しています。以下の「Implementation Target」の項目は、各要件を何によって満たしているかを示すものであり、将来の計画ではありません。大半は構築済みですが、いくつか(`policy:impact` CLI コマンド自体を含む)は未完了で、ここで各行に再記載するのではなく、`docs/co-newbiz.context.md` の残存ギャップに関するメモで追跡しています。

**列の意味**: *Source* = この要件のトレーサビリティの起点となるガバナンス文書の条項。*Requirement* = `docs/architecture/srs.md` の FR-ID。*Implementation Target* = 要件を満たすモジュール/テーブル/コンポーネント(ステージ 5 — 行に別途記載がない限り構築済み)。*Verification* = 確認方法 — 合格済みの手動パイロットウォークスルー(ステージ 3)またはステージ 5 の自動テスト。

## 1. データアーキテクチャ

| 出典 | 要件 | 実装対象 | 検証 |
|---|---|---|---|
| 設計 §4-1(三層モデル) | FR-DATA-01 | `db/raw_payload`、`db/fact_*`、`db/v_*` のスキーマ層 | ステージ 5: 層の分離を検証するスキーマ移行テスト |
| 設計 §4-1(マスターデータカタログ) | FR-DATA-02 | `md_industry`、`md_company`、`md_unit`、`md_currency`、`md_country`、`md_period`、`md_source`、`md_statute`、`md_account`、`md_entity`、`md_project` | ステージ 5: フリーテキストのコードを拒否する FK 制約テスト |
| 設計 §4-1(単位変換) | FR-DATA-03 | `md_unit.dimension` + `proxy_link` のトラバーサル強制 | ステージ 5: 異なる次元間の変換を試みると、DB レベルのエラーが発生すること |
| 設計 §4-1(ステージング) | FR-DATA-04 | `staging_unmapped` 隔離テーブル | ステージ 5: 未登録の業種コードを使った取り込みテスト → 読み込み失敗 + 隔離行 |
| ADR-0004 | FR-DATA-05 | `ensure_fresh()` 関数、`data_change_log` テーブル | ステージ 5: 再取得テスト(ネットワーク呼び出し 0 回)+ 改訂値テスト(新しい `revision_no` 行、古い行は保持) |
| 設計 §4-1 | FR-DATA-06 | `scripts/lib/ssrf.ts` `safeFetch()` の呼び出し箇所の監査 | ステージ 5: `safeFetch()` を迂回する直接の `fetch()` 呼び出しを静的スキャン |
| 設計 §4-1 | FR-DATA-07 | `kind`/`rationale`/`ttl_days` を備えた `assumption` テーブル | ステージ 5: 有効期限切れの `assumed` 入力によってレポートの確定が阻止されるテスト |
| ADR-0041(会議 G4) | FR-DATA-08 | `fx_policy` テーブル、`run` FX スナップショットフィールド | ステージ 5: 異なる日付での二度の実行で、過去の FX 適用が同一に再現される |
| 設計 §9(会議 G5) | FR-DATA-09 | `retention_policy` テーブル + アーカイブバッチジョブ | ステージ 5: N-month 経過をシミュレートした `simulation_draw` 行をアーカイブし、分位点を保持 |
| ADR-0005 | FR-DATA-10 | `run`、`run_input`、`simulation.seed`、`document.superseded_by` | ステージ 5(設計 §12 検証項目 13): 同じシード + 入力で同一の出力を再現 |

## 2. ガバナンスシステム

| 出典 | 要件 | 実装対象 | 検証 |
|---|---|---|---|
| 設計 §2-0 | FR-GOV-01 | `governance_doc` テーブル | ステージ 5: 層/強制可能性の enum 制約テスト |
| 設計 §2-2、`procedures/_validate.ts` | FR-GOV-02 | `references`/`overrides` JSON 列を備えた `procedure` テーブル | 一部検証済み: `procedures/_validate.ts` は実際の手順ファイル 12/12 で合格(ステージ 2-3) |
| 設計 §2-2 | FR-GOV-03 | 監査スクリプトの重複検出器 | ステージ 5: `_shared` の手順をエンティティのオーバーライドに意図的に複製 → 監査が失敗すること |
| `procedures/_shared/group-investment-review/schema.yaml` ステップ 1 | FR-GOV-04 | `approval_chain` テーブル、強制拒否ロジック | ステージ 5: Entity IC レコードなしで Group レベルの手順入力を試行 → 強制拒否 + `blocked_reason` に値を設定 |
| ADR-0029 | FR-GOV-05 | `group_agenda` ランキングビュー | ステージ 5: 一つのサイクルで同時に 3 件の提案 → 3 件の独立した承認ではなく、順位付き比較ビュー |
| pilot 003 F-2 | FR-GOV-06 | `entity_ic_decision`/`group_ic_decision` の 4 状態 enum | 検証済み: パイロット 003 のウォークスルーで、実際の取り下げ・再提出ケースにこの状態が必要であることを確認 |
| ADR-0021 | FR-GOV-07 | `project_policy_pin` テーブル | ステージ 5(設計 §12 検証項目 4):ポリシー改定後も進行中のプロジェクトは固定されたバージョンを維持する |
| 設計 §2-4 | FR-GOV-08 | `policy_change` + `policy_impact` テーブル | ステージ 5:`policy:impact --from vX --to vY` が影響を受けるオブジェクトのリストを生成する |
| 設計 §2-5、`docs/governance/governance-operations.md` §1 | FR-GOV-09 | `compliance_check` ゲート遮断ロジック | ステージ 5(設計 §12 検証項目、ガバナンス運用):必須チェックリストが未完了 → 免除がない場合はゲートを遮断 |
| ADR-0037 | FR-GOV-10 | `waiver` テーブル、`expires_at` NOT NULL 制約、六つの検証項目に対する免除不可の例外リスト | ステージ 5:六つの検証項目の完全性チェックに対する免除の試み → 承認者の役割にかかわらず却下 |

## 3. RAG 評価エンジン

| 出典 | 要件 | 実装対象 | 検証 |
|---|---|---|---|
| ADR-0016、`docs/governance/rag-framework.md` §3 | FR-RAG-01 | `rag_rule` 優先順位順の評価エンジン | 手動で検証済み:pilot 010 §3(初の実際の Red グレード事例);ステージ 5 自動テスト:チェーングレードを C に強制 → 財務力にかかわらず全体評価の上限は Amber |
| `docs/governance/rag-framework.md` §2(会議 M3 D-M3-1) | FR-RAG-02 | 財務面の格付け機能 | ステージ 5:IRR/DSCR 境界値テストマトリクス |
| `docs/governance/rag-framework.md` §3 | FR-RAG-03 | データ信頼度のマッピング機能 | ステージ 5:チェーングレード A/B/C → 信頼度 Green/Amber/Red のマッピングテスト |
| `docs/governance/rag-framework.md` §4 | FR-RAG-04 | `run` のタイムスタンプに紐づくヒステリシス状態機械 | ステージ 5:同日に手動実行を重複しても 7 日間の保留要件を満たさない |
| `docs/governance/rag-framework.md` §2.5、pilot 008 F-1 | FR-RAG-05 | 規制・許認可の格付け機能における構造的措置と行動的措置の識別 | 一部検証済み:パイロット 008 のウォークスルー;ステージ 5:履行完了が確認された構造的措置は Green に向けて再格付けされ、継続中の行動的措置は上限が維持される |
| `greenfield-fs`/`brownfield-fs` 中止基準 | FR-RAG-06 | 過去・同業他社の分布に照らしたベースレートチェック | ステージ 5(設計 §12 検証項目 7):成長率を上位 5% に強制 → 自動警告 |
| `docs/governance/rag-framework.md` §7 | FR-RAG-08 | `rag_rule` シードデータ読み込みスクリプト | ステージ 5:`docs/governance/rag-framework.md` §2-4 に明記された区分に対するシードデータの読み込みテスト |

## 4. M&A 特別トピック

| 出典 | 要件 | 実装対象 | 検証 |
|---|---|---|---|
| 設計 §8.9-1(f) | FR-MA-01 | `dd_finding` 六つの検証項目の完全性チェック、免除不可の徹底 | ステージ 5(設計 §12 検証項目):DD 終了時に六つの検証項目のいずれかが欠けている → 完全に遮断 |
| pilot 010 F-2 | FR-MA-02 | `antitrust_finding` 共通所有の企業結合タイプ | パイロット 010 を通じて手動で検証済み;ステージ 5:共通支配下の事例(直接合併ではない)に正しくフラグが付けられる |
| `checklists/ma-special-topics-checklist.yaml` ma-02 | FR-MA-03 | 複数法域の届出トラッカー | 検証済み:パイロット 001(単一法域)と 002(複数法域)はいずれも手動で正しく処理された |
| 設計 §4-6 | FR-MA-04 | ガンジャンピングの手続上の遮断(承認前の統合行動に対するガード) | ステージ 5:承認前の統合行動の試み → 事後にフラグを付けるだけでなく遮断 |
| pilot 002 F-2 | FR-MA-05 | 顧客契約とサプライヤー契約の両方を対象とする CoC 条項スキャン | `checklists/ma-special-topics-checklist.yaml` ma-07/08(ステージ 3)に適用済み |
| 設計 §4-9-1(b) | FR-MA-06 | `management_package.executive_ref` 役割に基づくキー制約、`comp_benchmark` 集計データのみのスキーマ | ステージ 5(設計 §12 検証項目 6):個人単位の給与行はゼロ、実名はゼロ |
| ADR-0027 | FR-MA-07 | 報酬の統一における上方バイアスの計算 | ステージ 5(設計 §12 の検証項目):target-higher と acquirer-higher の入力はいずれも、モデル上の人件費を増加させる |
| ADR-0026 | FR-MA-08 | `contingent_liability` テーブルと Monte Carlo の統合 | ステージ 5(設計 §12 の検証項目):偶発債務を追加すると、NPV の下方裾が目に見えて厚くなる |
| `checklists/ma-special-topics-checklist.yaml` ma-11 | FR-MA-09 | `covenant_test` テーブル、+200bp ショックシナリオ | ステージ 5(設計 §12 の検証項目):DSCR 違反 → `covenant_test.breached=1` と Kill Criteria が発動 |
| ADR-0030 | FR-MA-10 | 統合 `incentive(direction, obligation_json, clawback_rule)` テーブル | ステージ 5:単一のインセンティブ記録に買収 NPV と返還請求リスクの両方が表示される |

## 4.5. R&BD(Brown Field Sub-Type)

| 出典 | 要件 | 実装対象 | 検証 |
|---|---|---|---|
| `checklists/rbd-technology-checklist.yaml`、pilot 011、pilot 012 | FR-RBD-01, FR-RBD-03, FR-RBD-04, FR-RBD-05 | `dd_finding.category='rbd'` 拡張フィールド(コア技術の TRL、IP/FTO の状況、事業化経路の決定、親組織との関係条件) | 構造が異なる二つの実例で手動検証済み:pilot 011(完全に内部)と pilot 012(アクセラレーターとの提携) |
| `checklists/rbd-technology-checklist.yaml` rbd-02、pilot 012 調査結果 F-1 | FR-RBD-02 | `dd_finding.category='rbd'` 政府共同出資フィールド | 手動検証済み:pilot 012 における TIPS/DIPS の関与は、パイロット群におけるこの項目の初の実例による陽性テスト |
| `procedures/_shared/brownfield-pre-fs/schema.yaml` v1.2.0 | FR-RBD-07 | `deal_structure_hypothesis.vehicle` enum を `internal_venture_spinoff` で拡張 | pilot 011 と pilot 012 で手動検証済み。この構造を実際に適用した二つの実例 |
| pilot 011 F-2、pilot 012 F-2、pilot 013 F-4 | FR-RBD-08 | `dd_finding.rbd_source` enum(`internal_only` \| `accelerator_partnered` \| `external_technology_acquisition`) | 手動検証済み:三つの enum 値すべてに、少なくとも一つの裏付けとなる実例が存在する(それぞれ pilot 011、012、013)。2026-08-21 に構築(`db/migrations/0011_dd_finding_and_remaining_tables.sql`、`CHECK (rbd_source IS NULL OR rbd_source IN (...))`)— システムでの再検証はまだ行っていない(上記の手動ウォークスルーのみ) |
| `checklists/rbd-technology-checklist.yaml` v1.1.0、pilot 013 | FR-RBD-09 | `external_technology_acquisition` 案件向けの rbd-01/rbd-05 分岐ロジック | 手動検証済み:pilot 013は、両方の分岐を明らかにし、検証した実例 |
| `checklists/rbd-technology-checklist.yaml` v1.2.0、pilot 014 F-1 | FR-RBD-10 | rbd-02 政府との関係の公式・非公式の分類 | 手動検証済み:pilot 014 の政府研究機関との関係は、このギャップを明らかにした曖昧な実例 |
| `checklists/rbd-technology-checklist.yaml` v1.2.0、pilot 014 F-2 | FR-RBD-11 | rbd-03 IP 共同所有のデューデリジェンス分岐 | 手動検証済み:pilot 014 で進行中の共同研究は、この分岐が対象とする実例 |
| `procedures/_shared/brownfield-pre-fs/schema.yaml` v1.3.0、pilot 014 F-4 | FR-RBD-12 | `deal_structure_hypothesis` ベンチャーへの少数持分投資オプション | 手動検証済み:pilot 014は、少数持分投資の形をとる R&BD の実例 |

## 5. Green Field

| 出典 | 要件 | 実装対象 | 検証 |
|---|---|---|---|
| 会議 M6 D-M6-1 | FR-GF-01 | `site_candidate` フィルタリング後にスコアリングする二段階パイプライン | 手動検証済み:pilot 007 §4 F-3 で、実際の欠陥のある代替案との対比により設計上の選択を確認 |
| pilot 007 F-1 | FR-GF-02 | 法的基準に基づく影響範囲の半径計算を `greenfield-screening` のステップ 2 に適用(ADR-0051 の戦略的適合性の挿入後はステップ 3) | `procedures/_shared/greenfield-screening/schema.yaml` v1.2.0 に適用済み(ステージ 3) |
| pilot 005 F-1 | FR-GF-03 | `infrastructure_plan_not_finalized_at_site_announcement` 中止基準 | `greenfield-screening` v1.1.0 に適用済み(ステージ 3) |
| 設計 §4-7 | FR-GF-04 | `site_candidate.incentive_npv`、`infra_capex`、`logistics_cost` を比較可能な一つの行に表示 | ステージ 5:`compare_sites` の出力では三つすべてが一つのテーブルに表示される |
| 設計 §4-7、§5-2 | FR-GF-05 | `permit`/`permit_edge` DAG と期限対クリティカルパスのチェック | ステージ 5(設計 §12 の検証項目):建設期限が許認可のクリティカルパスより短い → 警告が発動 |
| pilot 005 F-2 | FR-GF-06 | `checklists/site-selection-checklist.yaml` ss-08 の範囲拡大 | 適用済み(ステージ 3) |

## 6. 情報保護(スコープ縮小不可)

| 出典 | 要件 | 実装対象 | 検証 |
|---|---|---|---|
| ADR-0038 | FR-SEC-01 | `project_member` デフォルト拒否のリポジトリフィルター | ステージ 5(設計 §12 の検証項目、"one gap and it fails"):非メンバーにはプロジェクトがどこにも表示されない |
| 設計 §4-9-1(a) | FR-SEC-02 | ロール/メンバーシップの二軸アクセスモデル | ステージ 5:メンバーシップのない管理者アカウントも案件データへのアクセスを拒否される |
| 設計 §4-9-1(a) | FR-SEC-03 | `db/repositories/*.ts` コンテキストを注入したプロジェクトフィルター | ステージ 5:バイパスクエリ経路についてのコードレビューと静的スキャン |
| 設計 §4-9-1(a) | FR-SEC-04 | `wall_group` リポジトリ層での除外 | ステージ 5:wall-groupによって除外されたユーザーは、それ以外は有効なメンバーシップを持っていてもアクセスを拒否される |
| ADR-0039 | FR-SEC-05 | `comp_benchmark` 集計のみ、`management_package.executive_ref` 代替キー制約 | ステージ 5(FR-MA-06 と同じテスト) |
| ADR-0040 | FR-SEC-06 | `insider_list`、`data_access_log`、`mnpi_flag=true` の MCP デフォルト除外 | ステージ 5(設計 §12 の検証項目):MNPI プロジェクトはインサイダーリストを自動生成し、すべてのアクセスを記録し、デフォルトの MCP 応答から除外される |
| ADR-0012 | FR-SEC-07 | 追記専用の `audit_log`(DB ロールレベルで DELETE 権限を付与しない) | ステージ 5:DB ロール権限テスト — 管理者を含め、どのロールも `audit_log` に対して DELETE を実行できない |
| 設計上の譲れない境界 #1 | FR-SEC-08 | 認証スキーマにサービスアカウントの認証情報型が存在しない | ステージ 5:エージェント専用の認証情報テーブルが存在しないことをスキーマレビューで確認 |
| ADR-0009 | FR-SEC-09 | `scripts/lib/auth.ts` PBKDF2 の再利用 | ステージ 5(設計 §12 の検証項目):DB を直接読み取っても平文パスワードを復元できない |

## 7. 三段階レビュー

| 出典 | 要件 | 実装対象 | 検証 |
|---|---|---|---|
| 設計 §10.1-2 | FR-REV-01 | `review_stage` 順序の強制(author-domain ≠ 2nd-reviewer-domain のチェック) | ステージ 5:同一ドメインによる 2nd レビューの試行 → 拒否され、1st 段階としてのみカウントされる |
| 設計 §8.9-1 | FR-REV-02 | `review_stage.unverified_items_json` NOT NULL 制約 | ステージ 5:検証できなかった項目を記載しない AI レビューの提出 → 拒否される |
| 設計上の譲れない境界 #2 | FR-REV-03 | 人間のみが承認できるゲートのリスト(規制、ゲート承認、投資判断、セキュリティモデル、ADR) | ステージ 5:リストにある項目種別について AI のみでの承認を試行 → 阻止される |
| `procedures/_shared/entity-ic-review/schema.yaml` | FR-REV-04 | `analysis_task.reviewed_by` NOT NULL ゲートチェック | ステージ 5:必須成果物の `reviewed_by` が NULL の状態でゲート通過を試行 → 阻止される |

## 8. システムレベル(MCP、認証、運用)

| 出典 | 要件 | 実装対象 | 検証 |
|---|---|---|---|
| ADR-0011 | FR-SYS-01 | MCP サーバーは REST クライアントとしてのみ実装され、`mcp/co-newbiz/` に DB ドライバーの依存関係はない | ステージ 5:依存関係グラフのチェック — MCP パッケージに DB クライアントのインポートがない |
| 設計 §4-9-1(c) | FR-SYS-02 | 同じ `mnpi_flag` 除外ロジックを MCP 応答層で再利用 | ステージ 5(FR-SEC-06 と同じテスト) |
| ADR-0022 | FR-SYS-04 | 用語集のツールチップ/レポート付録/`glossary:lint`/`lookup_term` のすべてを用語集項目の作成時に連携 | 一部検証済み:`glossary/_validate.ts` が必須フィールドを強制する(ステージ 0.3) |
| ADR-0014 | FR-OPS-01 | 移行メタデータの `reversible: boolean` フィールド、移行前後のフック | ステージ 5(設計 §12 の検証項目):実際の移行で、事前バックアップ、事後ヘルスチェックの順序を確認 |
| `docs/governance/ops-cadence.md` §1 | FR-OPS-03 | スケジュールされた復旧訓練ジョブと `job_run` の記録 | ステージ 5:実際の復旧訓練を一度実施し、記録 |
| `docs/governance/ops-cadence.md` §2、会議 M7-3 | FR-OPS-04 | `reviewer_capacity` はサイクルごとに新たに計算し、キャッシュやハードコードをしない | ステージ 5:レビュー担当者の名簿が異なる連続した二つのサイクルで、同時取引上限が異なる |

## 9. カバレッジに関する注記

上記の各行はすべて Must 優先度の `docs/architecture/srs.md` 要件に対応しており、その要件はさらに、承認済みのガバナンス成果物(`policies/`、`procedures/`、`checklists/`)または特定のパイロットでの発見事項(`docs/pilots/pilot-NNN-*.md`)のいずれかに対応している。「Already verified」または「Already applied」と記された行は、ステージ 2-3 での手動検証を反映している。ステージ 5 の役割は、同じ動作を自動的に実現することであり、それを再び導き出すことではない。`docs/architecture/srs.md` の Should/Could 優先度の要件は、このマトリクスの Must のみに限定した対象範囲から意図的に除外されている。ステージ 5 の計画で Tier 2/3 のスコープが確定した後、それらには別途、より軽量なトレーサビリティを適用する。
