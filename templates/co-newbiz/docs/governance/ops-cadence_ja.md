---
lang: ja
counterpart: ops-cadence.md
---
# 運用リズムと並行案件の処理能力

**担当**: process-governance-manager(システムに依存する行はplatform-leadと共同)
**正式採用設計**: design v1.0 §1-10 / meeting M7-3 / meeting M8
**ステータス**: Stage 3のドラフト — 定期実施表は現在、手動で実行可能(Stage 2/3)。自動化対象の行(`job_run`、定期アラート)はStage 5のリリース後に有効になる。

## 1. 定期実施表

| 頻度 | タスク | 担当 |
|---|---|---|
| 毎日 | ヘルスチェック、バックアップ確認、収集バッチの結果・失敗、エラーログのトリアージ、通知キュー | sre *(Stage 5)* |
| 毎週 | 依存関係の脆弱性スキャン、監査ログレビュー、容量の傾向、鮮度低下レポート、誤検知アラートのレビュー、未定義用語レポート、コンプライアンスレポートと期限が近い免除 | security-engineer, dba *(Stage 5)*; glossary-curator, compliance-officer *(現在実施中)* |
| 毎月 | 復旧訓練、アクセス権限レビュー、クエリ性能レビュー、**RAG閾値の調整**、ガバナンスKPIの集計、解釈のレビュー・公開、ADRバックログの整理 | dba, security-engineer *(Stage 5)*; process-governance-manager, compliance-officer, docs-writer *(現在実施中)* |
| 四半期ごと | 脅威モデルの更新、DR訓練、マスターデータの整合性監査、**プロキシチェーンの再調整**、規程・手順の定期レビュー(免除が集中する条項と解釈に関する問い合わせのトピックに基づき改訂の優先順位を設定)、地域プロファイルの更新、オンボーディング資料の更新 | security-engineer, platform-lead *(Stage 5)*; process-governance-manager, compliance-officer, region-lead *(現在実施中)* |
| 毎年 | ガバナンス文書全体の定期レビュー(`governance_doc.review_cycle_months`に基づく期限切れ文書の強制的な再承認)、規程体系全体の振り返り | process-governance-manager, compliance-officer |

*(Stage 5)*と記された行はスケジューラと監視システムが必要で、手動では実行できない。システムが存在する前に定期実施の取り決めを確定するためにここに記載している(設計の文書優先原則、ADR-0032)。*(現在実施中)*と記された行はStage 3から手動で実施する。

## 2. 並行案件の処理能力 — 固定せずサイクルごとに算出(O-16の解決)

meeting M7-3で計算式が確定した。

```
concurrent_deal_cap = min(reviewer_capacity / 0.3, wall_group_compatible_assignments)
```

**O-16はStage 1の終了時に、"confirm reviewer allocation."としてユーザーにエスカレーションされた。** ユーザーの解決方針(2026-08-20、`docs/planning/transition-plan.md` §5.5を参照): レビュー担当者の構成はレビューごとに異なるため、単一の固定FTE値は人員配置が変わった時点で実態に合わなくなる。これは先送りではなく、**継続的な運用ルール**として解決済みである。

- `reviewer_capacity`は、**各レビューサイクルの開始時**に、そのサイクルの実際に割り当てられた稼働中のレビュー担当者に基づいて毎回取得する(各レビュー担当者が確約したdays/weekの合計 ÷ 5をFTEで表す)。
- 上限は固定表から参照するのではなく、**サイクルごとに再計算する**。確認済みのレビュー担当時間が0.5 FTEのサイクルでは`cap = min(0.5/0.3, wall_group_compatible) ≈ 1`、1.5 FTEのサイクルではwall-groupの上限適用前に`cap ≈ 5`となる。
- **保守的な下限**: サイクルのレビュー担当者の処理能力の数値がまだ得られない場合(例えば、割り当てが一件も確定していない最初のサイクル)、上限のデフォルトは**1**とする。これはmeeting M7-3で確定した保守的な値であり、これまでに確認されたことのない、より充実したレビュー担当者の基準を前提としていた当初の設計の"starts at 3"に代わるものである。
- この計算は、Stage 5で実際の`project_member`/`reviewer`割り当て記録に基づいて自動化されるまで、サイクルの確定済みレビュー担当者名簿に対する`process-governance-manager`の計算として手動で行う。

**これが先送りではなく適切な解決である理由**: 今日決めた固定値は、最初に人員配置が変わった時点で誤りとなり、レビュー担当者が気づかれないまま過負荷になるまで誰も気づかない。サイクルごとの再計算は、設計自体の計算式が意図どおりに機能することを意味する。以前の"decide O-16 now"という捉え方は、実際には成り立たない前提(単一の安定した割り当て値)に基づいていた。

## 3. 役割と権限のマトリクス(RACI) — `docs/governance/raci.md`を参照

ゲートごとのRACI表は、`docs/governance/process-map.md`、`docs/manuals/business-manual.md`、およびエンティティのオンボーディング手順(`docs/planning/transition-plan.md` §4)から参照されるため、独立した文書に置いている。分離することで、三つのコピーの内容が食い違うのを防ぐ。

## 4. 関連

- `docs/governance/governance-operations.md` §6 — この文書が具体化する、上位レベルの定期実施に関する参照先。
- `docs/planning/transition-plan.md` §5.5 — O-3/O-16の解決記録。
- `memory/meeting-2026-08-20-m7-3-deal-execution-model.md` — 計算式の出典と"starts at 1"への修正。
