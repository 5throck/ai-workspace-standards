---
title: "トレーニング用デモシナリオ — 日本語ドキュメント案内"
lang: ja
doc_type: training-index
updated: "2026-12-20"
review_status: reviewed
---

# トレーニング用デモシナリオ — 日本語ドキュメント案内

> **現行実装に関する注意(2026-12-21)** — 専用トレーニング配置プロファイルガード(`CO_NEWBIZ_DEPLOYMENT_PROFILE=training`)、`/admin/training`、2 つの**ショーケース**シナリオ `bf-s1-s12`・`gf-s1-s12`、および**練習用チェックポイント**シナリオ 7 つ(`bf-practice-s4`、`bf-practice-s8`、`bf-practice-s11`、`gf-practice-s4`、`gf-practice-s5`、`gf-practice-s8`、`gf-practice-s11`)を実装しました。ショーケース実行は `learners` を 1 に固定し、共有の読み取り専用ショーケースディール 1 つをシードします。練習実行は `learners` 1〜20 で番号付き学習者別アカウントと学習者ごとの独立ディールコピー(`{idPrefix}-l<nn>-...`、例: `trn-bf-p4-l01-opportunity`)を作成し、メンバーシップはそのコピーに限定されます(学習者間アクセスなし)。削除・再適用・リセットはすべてのコピーを片付けます。トレーニングプロファイルの抑止は実装済みです(スケジューラティック・ジョブは `training_profile_skipped` を返し、外部連携は `training_blocked` で自動ブロック、起動時は設定済み連携環境変数名のみを警告)。キャプチャパイプラインは `--scenario`、`--locale`、`--out-dir`、`--manifest`、`--metadata-out`、繰り返し可能な `--actor` に対応し、トレーニングエンジン経由でシードし、シナリオのペルソナアカウント(既定 `analyst`→`lead`、`admin`→トレーニング管理者)でログインし、エントリ単位・マニフェスト単位の `locales` メタデータを適用して既存の既定動作を維持します。トレーニングキャプチャマニフェストは `training/captures/` にあります。UI カタログは韓国語と英語のみで(`ja` UI ロケールは未有効)、シナリオ叙述はまだ `localized_content` にシードされていません。一部の間接的な低レベル経路は保護されないため、手動隔離は多層防御として引き続き推奨されます([setup.md](setup.md) 参照)。

## 1. シナリオカタログ

| シナリオ ID | トラック | モード | チェックポイント | 現在の状態 | トラック文書 |
|---|---|---|---|---|---|
| `bf-s1-s12` | ブラウンフィールド | ショーケース | — | 実装済み(v1.0.0、ショーケースのみ) | [ブラウンフィールド](scenarios/brownfield.md) |
| `gf-s1-s12` | グリーンフィールド | ショーケース | — | 実装済み(v1.0.0、ショーケースのみ) | [グリーンフィールド](scenarios/greenfield.md) |
| `bf-practice-s4` | ブラウンフィールド | 練習 | S4 | 実装済み(学習者別コピー) | [ブラウンフィールド](scenarios/brownfield.md) |
| `bf-practice-s8` | ブラウンフィールド | 練習 | S8 | 実装済み(学習者別コピー) | [ブラウンフィールド](scenarios/brownfield.md) |
| `bf-practice-s11` | ブラウンフィールド | 練習 | S11 | 実装済み(学習者別コピー) | [ブラウンフィールド](scenarios/brownfield.md) |
| `gf-practice-s4` | グリーンフィールド | 練習 | S4 | 実装済み(学習者別コピー) | [グリーンフィールド](scenarios/greenfield.md) |
| `gf-practice-s5` | グリーンフィールド | 練習 | S5 | 実装済み(学習者別コピー) | [グリーンフィールド](scenarios/greenfield.md) |
| `gf-practice-s8` | グリーンフィールド | 練習 | S8 | 実装済み(学習者別コピー) | [グリーンフィールド](scenarios/greenfield.md) |
| `gf-practice-s11` | グリーンフィールド | 練習 | S11 | 実装済み(学習者別コピー) | [グリーンフィールド](scenarios/greenfield.md) |

**実装済みの練習シナリオ:** `bf-practice-s4`、`bf-practice-s8`、`bf-practice-s11`、`gf-practice-s4`、`gf-practice-s5`、`gf-practice-s8`、`gf-practice-s11`。管理コンソールにはショーケース 2 つと練習チェックポイント 7 つがすべて表示されます。

## 2. 前提条件

- 専用のトレーニングインスタンスと SQLite データベース — 共有・開発・本番データベースは使用しません。プロセス環境変数に `CO_NEWBIZ_DEPLOYMENT_PROFILE=training` を設定し、専用の `CO_NEWBIZ_DB_PATH`(推奨 `db/data/co-newbiz-training.sqlite`)を指定します。
- 別ポート(推奨 `7750`、`7748`・`7749` は使用禁止)。
- 書き込み可能なバックアップディレクトリを `CO_NEWBIZ_BACKUP_DIR` に設定(既定値 `db/backups`)。
- 外部連携設定は空にし、スケジュールジョブは無効または未登録のままにします(多層防御として推奨) — トレーニングプロファイルもジョブ・連携を自動抑止(`training_profile_skipped` / `training_blocked`)しますが、一部の間接的な低レベル経路は保護されません。
- トレーニングインスタンスの管理者アカウント(新しいトレーニングデータベースでは初回起動時に、データベース隣のワンタイムパスワードファイルとともに初期 `admin` アカウントが作成されます)。

## 3. ドキュメント構成

| ファイル | 目的 |
|---|---|
| [`setup.md`](setup.md) | 環境設定、隔離、`/admin/training` の運用、アカウント・資格情報、バックアップ・復元、トラブルシューティング、制限 |
| [`guidelines.md`](guidelines.md) | 講師ガイドライン: 学習目標、ペルソナ対応、日程・時間配分、演習、評価、リセット、個人情報・セキュリティ、アクセシビリティ |
| [`scenarios/brownfield.md`](scenarios/brownfield.md) | ブラウンフィールドトラック資料: `bf-s1-s12` のシード状態、期待ゲート、演習、マニュアル・キャプチャへのリンク、実装済み練習チェックポイント |
| [`scenarios/greenfield.md`](scenarios/greenfield.md) | グリーンフィールドトラック資料: `gf-s1-s12` のシード状態、期待ゲート、演習、マニュアル・キャプチャへのリンク、実装済み練習チェックポイント |
| [`../README.md`](../README.md) | トレーニング文書全体の英語入口インデックス |

## 4. SSOT と文書の責務

- **シナリオ実装(`app/web-next/lib/training/catalog.ts` と既存シード)** が、現在の 2 つのショーケースシナリオ(固定エンティティ ID、期待ゲート、アカウント)の機械可読な定義です。
- **利用マニュアルの目標はウィキ**(`docs/wiki`、`/wiki` でレンダリング)です。この文書セットは `scripts/co-newbiz/sync-training-docs-projection.ts` で `/wiki/training/<locale>/...` に投影され、既存の一般ウィキは韓国語のみでトレーニング専用ウィキページは今後の段階です。
- **`setup.md`** は環境設定、適用・削除・リセット操作、アカウント・資格情報のライフサイクル、隔離ガード、バックアップ・復元、トラブルシューティングの SSOT です。
- **`guidelines.md`** は講師進行(学習目標、日程・時間配分、ペルソナ対応、評価、クラス間リセット、よくある落とし穴、アクセシビリティ、個人情報・セキュリティ規則)の SSOT です。
- **`scenarios/brownfield.md` と `scenarios/greenfield.md`** は、シードされたエンティティ、期待状態、演習と解答、マニュアル・キャプチャ参照を扱う講師・運用者向け資料です。画面ごとのクリック手順を繰り返さず、ウィキページへリンクします。
- **`docs/manuals/*`** は役割別の管理者・運用・業務マニュアルであり(利用マニュアルではありません)、関連する箇所でのみ相互リンクします。

## 5. 現在の不足と今後の段階

- **学習者ごとのディールコピーを実装。** ショーケースの `learners` は 1 に固定され、共有の読み取り専用ディールを 1 つシードします。練習実行は `learners` 1〜20 と番号付き学習者別アカウントに対応し、学習者ごとの独立ディールコピー(`{idPrefix}-l<nn>-...`)を作成してメンバーシップをそのコピーに限定します(学習者間アクセスなし)。コホートは対象外です。
- **ローカライズ。** シナリオ叙述は ko ソースミラーと作成済み en・ja の `human_edited` 行として `localized_content` にシードされます(機械契約の同等性を検証、実行時 LLM 翻訳なし)。UI カタログと wiki ツリーは ko・en・ja に対応します。
- **トレーニングプロファイルの抑止。** 実装済み: スケジューラティック・ジョブは副作用前に `training_profile_skipped` を返し、外部連携クライアント(LLM、OTel、Web リサーチ/検索/取得、DART、公共データ収集器、通知メール・Webhook)は `training_blocked` で自動ブロック(fail closed)され、起動時は設定済み連携環境変数名のみを警告します。ジョブハンドラの直接呼び出し、レガシー `watch-run.ts`、低レベルの既定値など一部の間接的な低レベル経路は保護されないため、専用データベース、外部キー環境変数の明示的な空設定、スケジュールジョブの無効化または未登録という手動隔離は多層防御として引き続き推奨されます。
- **シードの来歴。** シードされた人為行為の行は所有権台帳に記録されゲート整合性 KPI から除外されます。シード監査は適用管理者と `<run_id>:` 対象接頭辞を持つ `training.seed.<元の行為>` で帰属され、Seeded バッジはゲート・委員会・waiver・DD 画面に接続されています。
- **ウィキ・文書の投影。** `docs/training/**` は `/wiki/training/<locale>/...` に投影され、研修専用一般 wiki ページ `95-training-getting-started` … `99-training-setup` が ko/en/ja にあり、サーバー側トークンリゾルバーが接続されます。
- **実行スコープ ID。** 適用・リセットごとに新しい実行スコープの名前空間(`trn-<track>-r<seq>[-l<nn>]-<local>`)を作成し、以前の実行と保持された不変行はそのまま残します。
- **キャプチャパイプライン。** `manual-capture.ts`・`capture-training.ts` が `--scenario`、`--locale`、`--only`、`--out-dir`、`--manifest`、`--metadata-out`、繰り返し可能な `--actor <actor>=<persona>` に対応します。トレーニングキャプチャはトレーニングエンジン経由でシードされ、シナリオのペルソナアカウント(既定 `analyst`→`lead`、`admin`→トレーニング管理者)でログインし、エントリ単位・マニフェスト単位の `locales` メタデータを適用します。既存の既定動作は維持され、トレーニング用キャプチャマニフェストは `training/captures/` にあります(`bf-practice-s4`、`gf-practice-s5`)。
- **例外・委員会の範囲。** 両ショーケーストラックが補助案件に 10 の例外経路、進出方式委員会(ブラウンフィールドは対象ロングリスト・ショートリストを含む)、プロジェクトの法人・グループ投資委員会セッションをシードします。

## 6. 関連記録

- 設計: トレーニング用デモシナリオ設計
- ADR: ADR-0238 — トレーニング用デモシナリオとトレーニングプロファイル
- ランブック: [トレーニング環境](../../runbooks/training-environment.md) · 韓国語版 `docs/runbooks/training-environment_ko.md`
- マニュアル: [管理者マニュアル](../../manuals/admin-manual.md) · [運用マニュアル](../../manuals/operations-manual.md) · [トレーニングインスタンスマニュアル](../../manuals/training-instance-manual_ja.md)
- 既存ウィキの入口(韓国語): [`docs/wiki/ko/Home.md`](../../wiki/ko/Home.md)
