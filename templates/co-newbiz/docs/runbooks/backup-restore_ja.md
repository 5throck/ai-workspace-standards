---
lang: ja
counterpart: backup-restore.md
---

# 運用手順書 — バックアップ、リストア、ロールバック

**担当**: dba、release-engineer
**根拠設計**: ADR-0014 (デプロイとロールバックの規律)、ADR-0015 (運用リズムと SLO)、`docs/security/security-baseline.md`
**状態**: ステージ 5 Wave 5.9 — 現時点で実行可能。実際のリハーサルで検証済み (§4)。

## 1. ツール

| スクリプト | 目的 |
|---|---|
| `bun scripts/co-newbiz/backup.ts [--db-path <path>] [--backup-dir <dir>]` | WAL をチェックポイントし (TRUNCATE モード)、メインの DB ファイルをコピーし、行数マニフェストを並べて書き出します。 |
| `bun scripts/co-newbiz/restore.ts <backup-file> [--db-path <path>]` | バックアップを現行 DB に上書きして復元し、全テーブルの行数をバックアップのマニフェストと照合します — 不一致があると明確に失敗します (非ゼロ終了)。 |

バックアップは毎回 2 つのファイルを生成します: `<name>.sqlite.<timestamp>.bak` と `<name>.sqlite.<timestamp>.bak.manifest.json`。マニフェストはリストアに必須です — マニフェストのないバックアップファイルは復元できません (ADR-0015 の「リストアしたことのないバックアップは検証されていない」は、良い習慣としてではなく、検証不能なリストアを拒否することで強制されています)。

## 2. バックアップ — 実行タイミング

- **あらゆるマイグレーションの直前** (ADR-0014) — 「最近」ではなく、即座にです。これにはマイグレーション `0223` (`s1_source_domain`) と `0224` (`market_external_reference.external_cagr_pct` の nullable テーブル再構築 — 行は変わらなくても先にバックアップします) が含まれます。
- **毎日** (`docs/governance/ops-cadence.md` のケイデンス表、ステージ 5 自動化行)。
- 現行データに実質的な影響範囲を持つあらゆる操作の前 — S1–S12 デモチェーン削除のような手動データクリーンアップ (運用マニュアル セクション 3.5) を含みます。クリーンアップスクリプトは `--backup-dir` で独自の `sqlite3 .backup` スナップショットを取得できます。2026-12-15 の現行環境クリーンアップでは `db/backups/co-newbiz.sqlite.2026-12-15T10-07-27-977Z.bak` を使用しました。

## 3. ロールバック (マイグレーション) 手順

1. 実行しようとしているマイグレーションが、自身のファイルヘッダーで `@reversible: true` とタグ付けされていることを確認します — `db/migrations/` のすべてのマイグレーションはこのタグを持ちます (Wave 5.9 でマイグレーション 0001-0009 に遡及付与。今後の新規マイグレーションには `db-migration-governance` に従い必須です)。
2. `bun scripts/co-newbiz/backup.ts` — これがロールバック計画そのものです。このコードベースにはマイグレーションごとの個別 DOWN スクリプトはありません (SQLite とプロジェクトの前進専用マイグレーションランナー)。
3. マイグレーションを適用します (`bun scripts/co-newbiz/newbiz.ts db:migrate`)。
4. ヘルスチェックを実行します (API サーバーが起動して `/api/health` が応答すること、マイグレーション後のスキーマに対して `bun test` が合格することを確認します)。
5. **ロールバックが必要な場合**: `bun scripts/co-newbiz/restore.ts <the-backup-from-step-2>` を実行します。これによりマイグレーション前の状態に復元し、検証します。
6. 不可逆マイグレーション (`@reversible: false`) はステップ 3 の前に release-engineer と dba の共同承認が必要です — 通常のレビューより高い基準です。

### 3.1 マイグレーション 0224 と external-CAGR バックフィル (ADR-0228) — マージ後の順序

1. **バックアップ**: `bun scripts/co-newbiz/backup.ts --db-path <live.sqlite> --backup-dir <dir>` (Docker: `--backup-dir /backups`)。
2. **マイグレーション**: `bun scripts/co-newbiz/newbiz.ts db:migrate`。0224 は `BEGIN IMMEDIATE … COMMIT` の中で `market_external_reference` を再構築します。S1 パイプラインがこのテーブルに同時書き込みするためです。実行中の S1 分析がない時間帯を選んでください。
3. **検証**: `GET /api/health` が 200。`PRAGMA foreign_key_check` が空。`PRAGMA table_info(market_external_reference)` で `external_cagr_pct` の `notnull = 0` が確認できる。行数がマイグレーション前の数と一致する。
4. **新コードのデプロイ** (NULL を理解するライター、ビュー、UI)。
5. **バックフィルのドライラン**: `bun scripts/co-newbiz/backfill-external-cagr-null.ts --dry-run` を実行し件数を確認します (2026-12-15 の現行コピー: 候補 21 件、`user` 行 6 件は未変更)。
6. **バックフィルの適用**: `bun scripts/co-newbiz/backfill-external-cagr-null.ts --apply --db-path <live.sqlite> --backup-dir <dir>`。`--apply` (および `--rollback <manifest> --apply`) は両方の明示的なパスがないと実行を拒否します。Docker ではバックアップディレクトリを `--backup-dir /backups` にする必要があります。スクリプトは自身でバックアップを取り、その隣にロールバックマニフェストを書き出します。`--rollback <manifest> --apply` はデータを戻し、ステップ 1 のバックアップでの `restore.ts` はすべてを戻します。

## 4. リハーサル記録

**2026-08-20 — Wave 5.9、初の実リハーサル** (`deployment-and-release`/`database-operations` スキル自身の規律を、記述だけではなく実際に実行):

- **復旧ドリル**: 新しくマイグレーションしたスクラッチ DB に 2 行を seed → バックアップ → ライブファイルを削除 (全データ消失を模擬) → リストア → 行数と実際の行内容の両方が一致することを検証。**合格。**
- **ロールバックリハーサル**: スクラッチ DB を 0009 までマイグレーション → バックアップ (マイグレーション 0010 前の状態) → マイグレーション 0010 (`idx_audit_log_created_at`、実用的なインデックス — 自身のファイルを参照) を適用し存在を確認 → 0010 前のバックアップに対してリストアを実行 → インデックスが消え、`schema_migrations` が 9 行に戻ったことを確認。**初回試行は失敗** (§5 を参照)。**修正後の 2 回目試行は合格。**

## 5. リハーサルで見つかった欠陥 (そしてリハーサル規律が重要な理由)

最初のロールバックリハーサル試行は「リストア検証済み」と報告しましたが、その後もマイグレーションの効果 (新しいインデックス) は残っていました — `restore.ts` はバックアップのメイン `.sqlite` ファイルをライブパスにコピーしましたが、ライブ DB 自身の `-wal`/`-shm` サイドカーファイルをそのまま残していました。SQLite は次回オープン時にそれら残存 WAL フレーム (バックアップ後のマイグレーション 0010 の書き込みを含む) を再生し、リストアが取り消すはずだったまさにその書き込みを黙って再適用しました — 行数検証まで合格したのは、チェックが実際にコピーされたファイルではなく、WAL 再生がすでにデータを再追加した*後*の DB に対して実行されたためです。

修正は、サイドカーファイルを後から削除しようとするのではなく (テスト中に Windows のファイルロックのタイミング問題も判明しました)、クローズしてバックアップを上書きコピーする前に、ライブ接続自身の WAL をインプレースでチェックポイント切り詰め (`PRAGMA wal_checkpoint(TRUNCATE)`) することでした。修正後に再リハーサルし、合格しました。これは `deployment-and-release` のスキルファイル自身が「一度も実行されたことのないロールバック計画は証明済みではなく未検証である」と言うときに指す具体例です。この欠陥はコードレビューだけでは見つからず、実際のリストアと確認を行って初めて浮かび上がりました。

## 6. 関連

- `db/migrations/0010_audit_log_created_at_index.sql` — リハーサルに使用したマイグレーション (使い捨てではなく実用的なインデックス)
- `tests/unit/backup-restore.test.ts` — この挙動を固定した回帰テスト
- `skills/SKILLS.md` の `deployment-and-release` 行、`skills/SKILLS.md` の `database-operations` 行 — この手順書が実装する運用規律
- **初期トレーニングショーケースのスライスを実装済み** — 専用トレーニングプロファイルでのトレーニングシナリオの適用/削除/リセットは、`scripts/co-newbiz/backup.ts` を通じて操作前バックアップを取得し、プラン確認とパスワード再認証を要求し、所有権台帳を通じて行を削除します。詳細は [`docs/runbooks/training-environment.md`](training-environment.md) を参照してください (ADR-0238、`docs/designs/2026-12-19-training-demo-scenarios-design.md`)。練習チェックポイント、ローカライズされたシナリオコンテンツ/日本語ランタイム、wiki トレーニング投影、トレーニングプロファイルでのジョブ/統合の完全抑制は未対応です。多言語スキーマのマイグレーション/バックフィルはマイグレーションのバックアップ規律に従います (ADR-0014/ADR-0236、`docs/designs/2026-12-19-multilingual-coverage-design.md`)。
