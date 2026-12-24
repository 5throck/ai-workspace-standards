---
lang: ja
counterpart: training-instance-manual.md
---

# トレーニングインスタンスマニュアル — オペレーターと講師

> **言語**: [English](training-instance-manual.md) · [한국어](training-instance-manual_ko.md) · **日本語**

**対象**: 専用トレーニング環境を運用するトレーニングインスタンスのオペレーター、講師、システム管理者
**対象外**: 業務画面を使うアナリスト(`business-manual_ja.md` 参照)、または共有開発・本番インスタンスを運用するオペレーター(`operations-manual_ja.md` 参照)

## このマニュアルが扱う内容

専用**トレーニングインスタンス**を最初から最後まで運用・管理する方法: プロビジョニング、起動・停止、隔離、トレーニングシナリオの適用・リセット・削除、トレーニングアカウントと資格情報、バックアップ・復元、アップグレード・マイグレーション、監視、トラブルシューティング、セッション終了後の片付け。

画面の動作と設定の詳細な基準は、対になるランブック [`docs/runbooks/training-environment.md`](../runbooks/training-environment.md)(韓国語版 `docs/runbooks/training-environment_ko.md`)、[`docs/training/`](../training/README.md) 配下のセットアップ・ガイドライン文書、管理者マニュアルにも記載されています。

## 1. 運用モデルと前提条件

- **専用インスタンス 1 つ、共有データベースは不可。** トレーニングインスタンスは独自の SQLite ファイル(推奨 `db/data/co-newbiz-training.sqlite`)、独自のバックアップディレクトリ(推奨 `db/backups/training`)、独自のポート(推奨 `7750`。`7748`・`7749` は使用しない)を使います。
- **トレーニング配置プロファイルが必須。** プロセス環境に `CO_NEWBIZ_DEPLOYMENT_PROFILE=training` を設定します。標準・開発・本番インスタンスは `system_mode` やデータベースパスに関係なく、適用・削除・リセットを `403 training_profile_required` で拒否します。
- **専用トレーニングプロファイルでのみトレーニング変更操作が可能。** トレーニングプロファイルでは `system_mode` はトレーニング操作に対して無視され、プロジェクト・機会の DELETE ブロックのみを引き続き支配します。
- **練習の定員とショーケースの動作。** 2 つのショーケースシナリオ `bf-s1-s12`・`gf-s1-s12` は `learners` を 1 に固定し、共有の読み取り専用ショーケースディールを 1 つシードします。7 つの練習チェックポイント(`bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`)は `learners` 1〜20 を受け付け、番号付きの学習者別ペルソナアカウントを作成し、学習者ごとの独立ディールコピー(`{idPrefix}-l<nn>-...`)とそのコピーに限定されたメンバーシップをシードします。
- **シナリオ ID ごとに有効実行 1 つ。** 部分一意インデックスで強制します。別のクラスのために同じシナリオを再実行するには、**リセット**または**削除**を使うか、別のチェックポイントシナリオを使います。
- **推奨される手動隔離(多層防御)。** トレーニングプロファイルはスケジューラーティック・ジョブを抑止し(`training_profile_skipped`)、外部連携クライアントを自動ブロック(`training_blocked`)しますが、一部の間接的な低レベル経路は保護されません。次を維持します:
  - 専用データベースとバックアップディレクトリ。`CO_NEWBIZ_DB_PATH` を共有開発・本番データに向けない;
  - 起動環境のすべての外部連携キーを明示的に空にする(LLM provider/API key/model/base URL、DART、Web 検索、ECOS、KRX、KOSIS、LAW_API_OC、DATA_GO_KR、すべての `NOTIFY_*` キー);
  - トレーニングホストに OS スケジューラーティックを登録しない。`schedule_job` 行がある場合は `/admin/schedule` で無効化し、最近の実行がないことを確認する;
  - アプリをループバック(`127.0.0.1`)にバインドし、専用のネットワーク・ポートを使う;
  - 実際の運用資格情報を再利用せず、実際の LLM プロバイダーに接続しない。

## 2. トレーニングインスタンスのプロビジョニング

1. **専用ストレージを準備する。** 専用データベースパスとバックアップディレクトリを作成します(例:
   ```bash
   mkdir -p db/backups/training
   ```
2. **リポジトリルートのシェルで起動環境を export する:**
   ```bash
   export CO_NEWBIZ_DEPLOYMENT_PROFILE=training
   export CO_NEWBIZ_DB_PATH="$PWD/db/data/co-newbiz-training.sqlite"
   export CO_NEWBIZ_BACKUP_DIR="$PWD/db/backups/training"
   export CO_NEWBIZ_LLM_PROVIDER=none
   export CO_NEWBIZ_LLM_API_KEY=
   export CO_NEWBIZ_LLM_MODEL=
   export CO_NEWBIZ_LLM_BASE_URL=
   export DART_API_KEY=
   export TAVILY_API_KEY=
   export BRAVE_SEARCH_API_KEY=
   export SERPER_API_KEY=
   export WEB_SEARCH_DDG_ENABLED=false
   export WEB_SEARCH_PLAYWRIGHT_ENABLED=false
   export ECOS_API_KEY=
   export KRX_API_KEY=
   export KOSIS_API_KEY=
   export LAW_API_OC=
   export DATA_GO_KR_API_KEY=
   export CO_NEWBIZ_KOFIA_COLLECT=off
   ```
   起動シェルですべての `NOTIFY_*` 送信変数も空にします。
3. **`app/web-next` から専用インスタンスを起動する:**
   ```bash
   cd app/web-next
   BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next dev -H 127.0.0.1 -p 7750
   ```
   専用トレーニングホストで本番ビルドを使う場合は、`app/web-next` で `bun run build` を実行した後、同じ環境で `BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next start -H 127.0.0.1 -p 7750` を起動します。
4. **新しいデータベースでの初回起動。** 起動時に保留中のマイグレーション(台帳マイグレーション `0230_training_scenarios.sql`、定員マイグレーション `0232_training_learners_cap20.sql` を含む)を適用し、初期 `admin` アカウントを作成します。ランダムなパスワードは解決されたデータベースファイルの隣の `0600` ファイル(`bootstrap-admin-password.txt`; `CO_NEWBIZ_BOOTSTRAP_PASSWORD_FILE` で上書き可能)に一度だけ書き込まれ、ログには出力されません。初回ログインでパスワード変更が強制され、変更後はパスワードファイルを削除します。
5. **プロファイルを確認する。** `GET http://127.0.0.1:7750/api/health` が `200` を返すことを確認し、`/admin/training` を開いてバッジが**トレーニングプロファイル**(**標準プロファイル**ではない)であり、シナリオカードにカタログが表示されることを確認します。起動ログに設定済み連携環境変数名を警告するトレーニングプロファイルのメッセージがないか確認します。
6. **意図しないワーカーや外向き活動がないことを確認する。** トレーニングプロファイルのスケジューラーティックとジョブ実行は heartbeat・クレーム・`job_run` 書き込みの前に `training_profile_skipped` で終了コード 0 を返し、外向き連携は `training_blocked` で遮断されます。シナリオ適用後に `job_run` 行、通知配信行、保留中の `localization.drain` / `localize_artifact` 作業が生成されていないことを確認します。

## 3. 起動・停止とヘルスチェック

- **起動**は上で export した環境と専用ポートで行います。プロセスは `127.0.0.1` にのみバインドします。
- **停止**は復元・データベースコピー・ホスト保守の前にトレーニングサーバーを正常終了します(`Ctrl-C` またはプロセス終了)。実行中の書き込みがないことを確認します。
- **ヘルスチェック**: `curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:7750/api/health` が `200` を返す必要があります。
- **簡単なデータベース確認**(読み取り専用):
  ```bash
  sqlite3 db/data/co-newbiz-training.sqlite \
    "SELECT scenario_id, run_seq, status, learners, requested_locale, applied_at FROM training_scenario_run ORDER BY run_seq;"
  sqlite3 db/data/co-newbiz-training.sqlite "PRAGMA foreign_key_check;"
  ```
- **監査と実行履歴**: `/admin/audit` と `/admin/training` の**履歴**パネルを確認します。実行行は決して削除されず、削除済みの実行も不変履歴を保持します。

## 4. 管理コンソール(`/admin/training`)でのシナリオ管理

1. **計画(読み取り専用)。** シナリオカードで**計画プレビュー**を押し、適用ロケールと `learners`(ショーケースは無効・1 固定、練習チェックポイントは 1〜20)を選び、**計画を計算**を押します。計画はブロッカー、警告、計画アカウント、計画ハッシュを表示し、何も書き込みません。
2. **適用。** 正確なシナリオ ID を入力し、現在の管理者パスワードを入力し、計画ハッシュとともに**適用**を押します。再認証の失敗は監査され(`training.reauth_failed`)、管理者ごとに 15 分あたり 5 回に制限されます(`429 reauth_rate_limited`)。計画やデータベースが変わった場合は `409 plan_stale` を返すので、計画を再計算します。適用は事前バックアップを取り、1 つのトランザクションでアカウント作成・リセット、所有権台帳記録付きのシナリオシード、限定メンバーシップ・ロール付与、検証を実行します。失敗するとロールバックし `training.scenario.apply_failed` を残します。
3. **ワンタイム資格情報をすぐに扱う。** 成功応答は `Cache-Control: no-store` で、ワンタイム一時パスワードを一度だけ返します: ショーケースは 6 件(学習者ペルソナ 5 件 + トレーニング管理者)、`N` 名の練習シナリオは `5 × N + 1` 件(`N=20` なら学習者アカウント 100 件 + トレーニング管理者 1 件 = 101 件)。コピーするか CSV をダウンロードし、ダイアログを閉じると破棄されます。パスワードは PBKDF2 ハッシュとしてのみ保存され、ログ・監査・台帳・ブラウザー保存領域には記録されません。
4. **リセット。** 有効な実行を削除し、バックアップ 1 つと 1 トランザクションで新しい実行を適用します。新しい実行は次の `run_seq` と `replaces_run_id` を持ち、すべての学習者・管理者アカウントに新しい資格情報を発行し、トレーニング管理者パスワードをローテーションします(以前のトレーニング管理者パスワードは無効)。クラス間のリセットや紛失資格情報の復旧に使います。
5. **削除。** アクセス行を先に失効させ(`revoked_retained`)、セッション・トークン・OAuth コード・共有リンクを失効させ、アカウントを無効化します(アカウントはハード削除されません)。可変の台帳所有行を子優先で削除し、不変行と FK 親は `immutable_retained` として残し、キャリアプロジェクトをトゥームストーン化し、FK を検証して `training.scenario.remove` を監査します。削除済み実行の削除は新しい監査行のない冪等な無操作(`noop: true`)です。
6. **クラス前・クラス間のチェックリスト。** クラス前: トレーニングプロファイルバッジの確認、バックアップの確認、正しいロケール・`learners` での計画・適用。クラス間・クラス後: 必要に応じて有効実行を削除・リセットし、ダウンロードした資格情報ファイルを削除し、完全にきれいな状態が必要なら適用前バックアップを復元するか専用トレーニングデータベースを再作成します。

## 5. アカウント、ペルソナ、資格情報

- **トレーニングアカウント**はトレーニング実行の所有です:
  - ショーケースペルソナ: `trn-{scenario}-lead|analyst|viewer|entity-reviewer|group-reviewer`、トレーニング管理者 `trn-{scenario}-admin`。
  - 練習ペルソナ: `nn = 01..N` について `trn-{scenario}-{persona}-{nn}` + `trn-{scenario}-admin`。
  - 既存のシードフィクスチャ(`demo-seed`, `demo-entity-reviewer`, `demo-group-reviewer`, `demo-admin`)は無効・ログイン不可のシステムフィクスチャとして記録され、資格情報は発行されません。
- **ペルソナと分離。** lead/analyst/reviewer ペルソナは analyst(lead はプロジェクトロール `lead`、他は `member`)、viewer は読み取り専用、entity/group reviewer は対応する人的人的ロール付与を受けます。トレーニング管理者は `/admin/training`・`/admin/users`・`/admin/audit` の演習専用で、ADR-0146 により業務画面から遮断されます。業務画面の演習には学習者ペルソナアカウントを使います。
- **資格情報のライフサイクル。** 新規作成・リセットされた学習者・管理者アカウントは `active`、`must_change_password = 1`、適用ロケールの `preferred_locale` で始まります。資格情報は承認された安全な経路でのみ配布し、チケット・チャットログ・リポジトリファイル・画面キャプチャに貼り付けません。配布後に CSV を削除し、紛失時は `/admin/users` の `reset_password`(無効アカウントは先に有効化)またはシナリオの**リセット**を使います。
- **ユーザールートのガード。** トレーニング所有アカウントは無効化・有効化とパスワードリセットが可能ですが、`delete` は `409 training_account_disable_only`、`set_role` は `400 training_account_role_fixed` を返します。
- **削除のライフサイクル。** 削除はアカウントをハード削除せず無効化し履歴を保持します。再適用・リセットはアカウントを再有効化し新しい資格情報を発行します。

## 6. バックアップ、復元、ロールバック

- **自動の操作前バックアップ。** `/admin/training` によるすべての適用・削除・リセットは `scripts/co-newbiz/backup.ts`(WAL チェックポイント + ファイルコピー + 行数マニフェスト)を `CO_NEWBIZ_BACKUP_DIR` に対して呼び出します。失敗すると `500 backup_failed` で中止され変更は行われず、結果のバックアップパスは `training_scenario_run.backup_ref` に保存されます。
- **手動バックアップ。** サーバーを停止またはアイドル状態にして実行します:
  ```bash
  CO_NEWBIZ_DB_PATH=<training-db> bun scripts/co-newbiz/backup.ts --db-path <training-db> --backup-dir <dir>
  ```
- **自動ロールバック。** 失敗した適用・削除・リセットは SQLite トランザクションをロールバックし、失敗監査行(`training.scenario.apply_failed` / `remove_failed` / `reset_failed`)を残します。部分状態はコミットされません。
- **完全復元(CLI)。** 先にトレーニングサーバーを停止し、次を実行します:
  ```bash
  bun scripts/co-newbiz/restore.ts <backup-file> --db-path <training-db>
  ```
  復元は一致する `.manifest.json` を要求し、ライブ WAL をチェックポイントしてバックアップをデータベースにコピーし、すべてのテーブルの行数をマニフェストと照合検証します。不一致時は大きく失敗します。サーバーがデータベースを開いている間、管理コンソールは復元ボタンを提供しません。基本手順は [`docs/runbooks/backup-restore.md`](../runbooks/backup-restore.md) を参照してください。
- **マイグレーションのロールバック。** `0230_training_scenarios.sql` は追加型で `@reversible: true` であり、ロールバック SQL は 3 つの台帳テーブルを削除します。`0232_training_learners_cap20.sql` は行・インデックス・FK を保持して `learners` CHECK を 1〜20 に拡張するよう `training_scenario_run` を再構築し、ガード付きロールバックは `learners > 8` の行がない場合のみ 1〜8 CHECK を復元します。いずれも公式のロールバックはマイグレーション前バックアップの復元です(ADR-0014)。
- **保持履歴と完全な初期状態。** 削除は監査・履歴のため不変行と失効したアクセス行を意図的に保持します。台帳・監査・不変行を手動で削除しません。保持履歴まで破棄するには、適用前バックアップを復元するか専用トレーニングデータベースを新規作成します。

## 7. 更新、マイグレーション、メンテナンスウィンドウ

1. メンテナンスウィンドウを告知し、講師・学習者の適用・書き込みを停止します。
2. トレーニングデータベースの手動バックアップを取り、バックアップマニフェストを確認します。
3. プロジェクトの通常手順でアプリケーションコードと依存関係を更新します。トレーニング環境を共有開発・本番の資格情報から切り離したままにします。
4. 同じトレーニング環境でトレーニングサーバーを再起動します。既定の `CO_NEWBIZ_BOOTSTRAP_MIGRATIONS=auto` では起動時に保留中のマイグレーションが適用されます。サーバー停止中に `bun db/migrate.ts --db-path <training-db>` を直接実行してもかまいません。
5. `/api/health` が 200 を返すこと、`/admin/training` がトレーニングプロファイルを表示すること、`PRAGMA foreign_key_check` が空であること、既存の実行行が保たれていることを確認します。
6. テーブル再構築マイグレーション(`0232` など)の後は、`training_scenario_run`, `training_scenario_owned_row`, `training_scenario_account` の行数がマイグレーション前と同じであること、`sqlite_master` に期待するインデックスがあることを確認します。

## 8. 監視、トラブルシューティング、インシデント対応

| 症状 / コード | 原因 | 対処 |
|---|---|---|
| ボタンが無効; `403 training_profile_required` | サーバーが `CO_NEWBIZ_DEPLOYMENT_PROFILE=training` で起動されていない、またはデータベースパスが誤り | 起動環境にトレーニングプロファイルと専用 DB パスを export し、サーバーを再起動します。 |
| `409 scenario_already_active` | シナリオに有効な実行がすでにある | 先に有効実行をリセットまたは削除します(シナリオ ID ごとに有効実行 1 つ)。 |
| `409 plan_stale` | 計画計算後にデータベースまたは要求が変わった | 計画を再計算し、新しい計画ハッシュで適用します。 |
| `403 reauth_failed` / `429 reauth_rate_limited` | 現在の管理者パスワードが誤り; 管理者ごとに 15 分あたり 5 回の失敗 | 現在のパスワードを再入力するか待機します; `training.reauth_failed` 監査行を確認します。 |
| `400 confirmation_mismatch` / `plan_hash_required` / `invalid_request` / `invalid_learners` | 確認 ID 不一致、計画ハッシュ欠落、不正な要求、learners が 1〜20 の範囲外 | 正確なシナリオ ID を入力し、先に計画を計算し、`learners` 1〜20(ショーケースは 1 固定)を送ります。 |
| `404 scenario_not_found` / `run_not_found` | 不明なシナリオ・実行 ID | カタログ ID(`bf-s1-s12`, `gf-s1-s12`, `bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`)を使います。 |
| `400 locale_not_registered` | 要求ロケールに有効な `md_locale` 行がない | 登録済みの有効ロケール(例: `ko`, `en`)を使います; `/admin/training` のロケール状態を確認します。 |
| `409 account_collision` | 計画された `trn-...`・フィクスチャ ID が非トレーニングアカウントとして存在 | `/admin/users` を確認し、実アカウントを上書き・改名しません。新しい専用トレーニング DB を使うか、手順外で衝突を解消します。 |
| `422 verification_failed` | トランザクション内のシード後検証に失敗し、すべての変更がロールバックされた | 応答の問題一覧と `training.scenario.apply_failed` 監査行を読み、環境・データを直して再試行します。 |
| `500 backup_failed` | バックアップディレクトリに書き込めない、またはデータベースパスがない | `CO_NEWBIZ_BACKUP_DIR`・パスの権限を直します; 変更はありませんでした。 |
| `500 apply_failed` / `remove_failed` / `reset_failed` | 予期しないトランザクションエラー; ロールバック済み | 失敗監査行とサーバーログ(エラーコードのみ、秘密情報なし)を確認します。 |
| 削除後もデータが残る | 不変・アクセス行が履歴として保持され KPI から除外される | 正常です。履歴まで完全に破棄するには適用前バックアップを復元するか専用トレーニング DB を再作成します。 |
| ログの `training_profile_skipped` / `training_blocked` | 想定されたトレーニングプロファイル抑止: ティック・ジョブは副作用なくスキップし、外向き連携はネットワーク呼び出し前に拒否 | 対応不要。実際のジョブ・連携を実行するには標準プロファイルのインスタンスを使います。 |
| 予期しない外向き収集・通知活動 | ランタイムガードが `training_profile_skipped` / `training_blocked` を返すはずなので、間接的な低レベル経路またはプロファイル設定の誤りが考えられる | トレーニングサーバーを直ちに停止し、起動プロファイル、起動警告・ログ、外部キーの明示的空白、`/admin/schedule` のジョブ無効化、OS ティック未登録を確認します; 必要なら専用トレーニング DB を再作成します。 |
| トレーニング管理者が `/deals`・業務画面を開けない | 管理者は設計上業務ルートから遮断される(ADR-0146) | 業務演習には学習者ペルソナアカウントを使い、`trn-{scenario}-admin` は管理コンソール演習のみに使います。 |
| `/admin/users` の `409 training_account_disable_only` / `400 training_account_role_fixed` | トレーニング所有アカウントの削除・ロール変更を試みた | アカウントを無効化します; ロールはシナリオペルソナで固定されています。 |

**運用チェック。** 有効なトレーニングセッション中はヘルスを確認し、`/admin/training` の履歴で失敗した適用・削除がないか確認し、バックアップディレクトリが書き込み可能で十分な空きがあることを確認します。予期しない外向き活動があった場合は、トレーニングインスタンスを露出したものとみなし、停止して専用データベースを再作成します。

## 9. セッション終了と再プロビジョニング

- 必要に応じて有効なシナリオ実行を削除・リセットします。適用後の学習者の編集が削除で片付くことを期待しません(所有権トリガーは適用コミット後に削除されるため、適用後の学習者書き込みは台帳外です)。ショーケースデータは読み取り専用として扱い、セッション間でリセット・復元します。
- ダウンロードしたすべての資格情報と一時 CSV を削除します。初期 `admin` パスワードファイルが露出した場合はブートストラップ `admin` のパスワードをローテーションまたは再設定します; 初期パスワードファイルを残しません。
- バックアップ(`CO_NEWBIZ_BACKUP_DIR`)へのアクセスを制限します; トレーニングデータとアカウントメタデータ(パスワードハッシュのみで平文パスワードは保存されない)を含みます。
- 完全にきれいなクラスのためには、適用前バックアップを復元するか、新しいパスに専用トレーニングデータベースを新規作成して `CO_NEWBIZ_DB_PATH` を更新します; 共有データベースをトレーニング用に掃除しません。

## 10. 関連ドキュメント

- [トレーニング環境ランブック](../runbooks/training-environment.md)(韓国語版 `docs/runbooks/training-environment_ko.md`)
- [トレーニングセットアップガイド](../training/ja/setup.md) · [講師ガイドライン](../training/ja/guidelines.md) · [トレーニング索引](../training/ja/README.md)
- [ブラウンフィールドシナリオ](../training/ja/scenarios/brownfield.md) · [グリーンフィールドシナリオ](../training/ja/scenarios/greenfield.md)
- [管理者マニュアル](admin-manual_ja.md) · [運用マニュアル](operations-manual_ja.md)
- [トレーニング環境の設定・コマンド](../training/ja/setup.md) および基準設計: [`docs/designs/2026-12-19-training-demo-scenarios-design.md`](../designs/2026-12-19-training-demo-scenarios-design.md), [ADR-0238](../adr/0238-training-demo-scenarios-and-training-profile.md)
- マイグレーションファイル: `db/migrations/0230_training_scenarios.sql`, `db/migrations/0232_training_learners_cap20.sql`
