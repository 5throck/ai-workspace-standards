---
lang: ja
counterpart: training-environment.md
---

# ランブック — トレーニング環境 (専用トレーニングプロファイル)

**オーナー**: platform-lead、release-engineer、sre
**設計記録**: ADR-0238 (トレーニングデモシナリオとトレーニングプロファイル)、`docs/designs/2026-12-19-training-demo-scenarios-design.md`、`docs/training/README.md`
**ステータス**: 実装済み — 専用トレーニングプロファイルガード、`/admin/training`、ショーケースシナリオ `bf-s1-s12`・`gf-s1-s12` (適用/削除/リセット、所有権台帳、KPI 除外、トレーニングアカウント、実行スコープのエンティティ ID `trn-<track>-r<seq>[-l<nn>]-<local>`)、7 つの実践チェックポイント (`learners` 1–20、学習者ごとの案件コピー)、両トラックの 10 例外モジュールカタログと IC 委員会セッション、ko/en/ja シナリオ叙述の `localized_content` シード、スケジュールジョブと送信インテグレーションの自動抑制 (`training_profile_skipped` / `training_blocked`)、キャプチャのパラメーター化、`/wiki/training/<locale>/...` ドキュメント投影、サーバー側トークンリゾルバー付きの研修専用一般 wiki ページ `95-training-getting-started` … `99-training-setup`。**手動分離は、いくつかの間接的な低レベルサーフェスがガードされていないため、多層防御として引き続き推奨されます。**

## 1. スコープとサポートされるトポロジー

サポートされる唯一のトレーニング構成は、**独自の SQLite データベース上の専用トレーニングインスタンス**です。共有の開発、ステージング、または本番データベースにトレーニングシナリオを適用しないでください。

| 項目 | 必須値 | 注記 |
|---|---|---|
| `CO_NEWBIZ_DEPLOYMENT_PROFILE` | `training` | プロセス環境から読み取ります (リポジトリルートの `.env` ローダーはこのキーを読み込みません)。他の値または未設定は `standard` です。変更後に再起動してください。 |
| `CO_NEWBIZ_DB_PATH` | 専用ファイル、推奨 `db/data/co-newbiz-training.sqlite` | 共有/ライブデータベースは決して使用しないでください。起動環境で明示的に設定します。 |
| Port | 推奨 `7750` | `7748`/`7749` は決して使用しないでください。トレーニングインスタンスを別のホスト/ポートに保ちます。 |
| `CO_NEWBIZ_BACKUP_DIR` | 書き込み可能なトレーニングバックアップディレクトリ、デフォルト `db/backups` | 操作前バックアップが書き込まれる場所。プロセス環境で設定します。 |
| External integration keys | 明示的に空 (推奨) | 送信インテグレーションクライアントはトレーニングプロファイルで自動的にフェイルクローズし `training_blocked` になります。空の値は多層防御として機能し、リポジトリルートの `.env` ローダーが未設定キーを埋めるのを防ぎます。 |
| Scheduler jobs / OS tick | 無効または未登録 (推奨) | トレーニングプロファイルではスケジューラティックとジョブ実行は副作用なしで `training_profile_skipped` を返します。それでも多層防御として、トレーニングホストでは OS スケジューラティックを未登録のままにし、`/admin/schedule` でシード済み `schedule_job` 行を無効にしてください。 |

**アプリケーションが強制するガード:** トレーニングの適用/削除/リセットには `CO_NEWBIZ_DEPLOYMENT_PROFILE=training` が必要です。標準/本番プロファイルは `system_mode` や DB パスに関係なく `403 training_profile_required` で拒否されます。トレーニングプロファイルでは、`system_mode` はトレーニング操作では無視され、プロジェクト/オポチュニティの DELETE ブロックを統率するだけです。すべての `/api/admin/training/**` ルートは管理者専用 (`authenticate` + `requireAdmin`) で、MCP を通じて公開されることはなく、`Cache-Control: no-store` を返し、適用/削除/リセットに現在の管理者パスワードを要求し (15 分あたり管理者ごと 5 回の失敗、インメモリ。失敗は `training.reauth_failed` として監査)、適用時には入力されたシナリオ ID の確認とプランハッシュを要求します。共有開発の適用経路はなく、システム設定トグルもありません。

## 2. 専用トレーニングインスタンスのセットアップ

1. **別のデータベースパスとバックアップディレクトリを選択する** (例: `db/data/co-newbiz-training.sqlite` と `db/backups/training`)。`CO_NEWBIZ_DB_PATH` を共有データベースに向けることは決してしないでください。
2. **起動シェルでトレーニング環境をエクスポートする** (明示的な空値は、未設定の許可リストキーだけを埋めるリポジトリルートの `.env` ローダーに対する多層防御です。ランタイムガードもフェイルクローズします):

   ```bash
   export CO_NEWBIZ_DEPLOYMENT_PROFILE=training
   export CO_NEWBIZ_DB_PATH="$PWD/db/data/co-newbiz-training.sqlite"
   export CO_NEWBIZ_BACKUP_DIR="$PWD/db/backups/training"
   export CO_NEWBIZ_LLM_PROVIDER=none
   export CO_NEWBIZ_LLM_API_KEY=
   export CO_NEWBIZ_LLM_MODEL=
   export DART_API_KEY=
   export TAVILY_API_KEY=
   export ECOS_API_KEY=
   export KRX_API_KEY=
   export KOSIS_API_KEY=
   export LAW_API_OC=
   export DATA_GO_KR_API_KEY=
   # Also blank every NOTIFY_* transport variable in the shell.
   ```

3. **専用ポートでアプリを起動する** (Bun ランタイム。`bun install` 後に `app/web-next` から):

   ```bash
   BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next dev -H 127.0.0.1 -p 7750
   ```

   専用トレーニングホストで本番ビルドを実行する場合は、`app/web-next` で `bun run build` を実行し、同じ環境の下で `BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next start -p 7750` で起動します。
4. **新しいデータベースでの初回起動** はマイグレーションを適用し (`0230_training_scenarios.sql` は追加型で `@reversible: true`、`0232_training_learners_cap20.sql` は実践の `learners` CHECK を 1–20 に広げます)、初期 `admin` アカウントを作成します。そのランダムパスワードは解決済みデータベースファイルの隣の `0600` ファイルに一度だけ書き込まれます (ログには決して書き込まれません)。初回ログインではパスワード変更が強制されます。実際の運用認証情報を再利用しないでください。
5. **プロファイルを確認する**: 管理者として `/admin/training` を開きます。プロファイルバッジは「Training profile」 (「Standard profile」ではない) と表示される必要があります。シナリオカードに `bf-s1-s12` と `gf-s1-s12` が表示されます。標準プロファイルでは、ページに警告バナーが表示され、変更ボタンは無効になります。

## 3. ランタイム抑制と多層防御の分離チェックリスト

自動トレーニングプロファイル抑制は**実装済み**です。トレーニングプロファイルでは、スケジューラティック (`schedule-tick.ts`) とジョブ実行 (`run-job.ts`、`job-worker.ts`) はハートビート、クレーム、`job_run` 書き込み、ロック、ハンドラー副作用の前に `training_profile_skipped` を返して終了コード 0 で終了し、送信インテグレーションクライアント (LLM プロバイダー呼び出し、OTel スパンエクスポート、Web 調査/検索/取得、DART、公共データコレクター、通知メール/Webhook) はネットワーク呼び出し前に `training_blocked` でフェイルクローズします。起動時には、設定済みの外部インテグレーション環境変数名 (名前のみ、値は決して含めません) を示す警告がログに記録されます。いくつかの間接的な低レベルサーフェス (直接のジョブハンドラー呼び出し、レガシー `watch-run.ts`、低レベルデフォルト) がガードされていないため、手動分離は多層防御として引き続き推奨されます。毎回のトレーニングセッションの前に以下を実行し、適用後にも再度検証してください:

- [ ] 起動プロセス環境が `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`、`CO_NEWBIZ_DB_PATH` を専用トレーニング DB に、`CO_NEWBIZ_BACKUP_DIR` をトレーニングバックアップディレクトリに設定している。
- [ ] 多層防御として、すべての外部インテグレーション変数が起動環境で明示的に空でエクスポートされている: LLM プロバイダー/キー/モデル、DART、Tavily/Web 検索 (`TAVILY_API_KEY`、`BRAVE_SEARCH_API_KEY`、`SERPER_API_KEY`、`WEB_SEARCH_DDG_ENABLED=false`、`WEB_SEARCH_PLAYWRIGHT_ENABLED=false`)、ECOS、KRX、KOSIS、LAW_API_OC、DATA_GO_KR、およびすべての `NOTIFY_*` トランスポートキー。明示的な空値はリポジトリルートの `.env` 値をシャドウします。
- [ ] OS スケジューラティックがトレーニングホストに**登録されていない**。トレーニング DB に `schedule_job` 行がある場合は、`/admin/schedule` で無効にし、履歴に最近の実行がないことを確認する。
- [ ] `CO_NEWBIZ_KOFIA_COLLECT` が `on` ではない。接続された OAuth クライアントがトレーニングインスタンスに登録されていない。
- [ ] 起動ログに、設定済みインテグレーション環境変数に関するトレーニングプロファイル警告がないことを確認する。適用後、`job_run` アクティビティがないこと、外部通知配信行がないこと、キューに入った `localization.drain` / `localize_artifact` 作業が作成されていないことを確認する。
- [ ] トレーニングインスタンスが独自のポート (推奨 `7750`) を使用し、通常の dev/prod アプリとして到達可能でない。

これらのガードとチェックリストにもかかわらず送信アクティビティが発生した場合は、トレーニングサーバーを直ちに停止し、インスタンスを露出済みとして扱い、専用トレーニングデータベースを再作成してください。

## 4. 管理コンソールワークフロー (`/admin/training`)

1. **カードを確認する。** 各シナリオカードはタイトル、トラック、モード、バージョン、ステータス (`Active` / `Removed` / `Never applied`)、カタログ古いチップ、ロケール登録 (`ko`/`en` は本日登録済み、`ja` は保留中)、アクティブ/最新実行の詳細、カウント、保持カウント、バックアップ参照、アクティブアカウントを表示します。
2. **プランをプレビューする。** 任意のシナリオカード (`bf-s1-s12`、`gf-s1-s12`、または実践チェックポイント) で **Preview plan** を押し、適用ロケールと `learners` を選択し (ショーケースでは無効化され 1 に固定)、**Compute plan** を押します。読み取り専用プランはブロッカー (`training_profile_required`、`locale_not_registered`、`scenario_already_active`、`account_collision`、無効な learners)、警告、アクション付きの計画アカウント (`Create` / `Reset password` / `Reuse system fixture` / `Collision`)、次の実行シーケンス、および以前の実行がある場合の行数 (初回適用時はなし) を表示します。`localized_rows` はシナリオのモデル叙述フィールドに対する ko/en/ja ローカライズ行の予定数を表示します。
3. **適用する。** 正確なシナリオ ID を入力し、現在の管理者パスワードを入力します。Apply はプランハッシュを送信します。DB/リクエストが変更された場合、レスポンスは `409 plan_stale` です — プランを再計算してください。成功時はレスポンスは no-store で、1 回限りの認証情報ダイアログを開きます。
4. **リセットまたは削除。** アクティブなカードで **Reset** (1 トランザクションで削除 + 適用、1 バックアップ、`replaces_run_id` による新規実行) または **Remove** (変更可能な所有行を削除し、不変/取り消し済み行を保持し、すでに削除済みなら冪等な no-op) を押します。どちらも正確なシナリオ ID と現在の管理者パスワードを要求します。Remove はサマリーダイアログを開いたままにし (削除/保持/取り消しカウント、無効化アカウント、グラント/メンバーシップの取り消し、FK 違反、バックアップ参照)、Reset は新しい認証情報ダイアログを開き、以前のトレーニング管理者パスワードが無効であることを示します。
5. **履歴とアカウント。** 履歴パネルは最近の実行とアクティブアカウントのサマリーを一覧表示します。アカウント操作は `/admin/users` を再利用します: `reset_password`、`disable`、`enable` は通常どおり動作します。トレーニング所有アカウントに対する `delete` は `409 training_account_disable_only` を返します。`set_role` は `400 training_account_role_fixed` を返します。台帳テーブル、監査行、不変ゲート行を編集しないでください。

## 5. トレーニングアカウントと認証情報の取り扱い

ショーケースシナリオを適用すると 10 個のアカウントが作成されます: 5 個の学習者ペルソナ (`trn-{scenario_id}-lead|analyst|viewer|entity-reviewer|group-reviewer`)、1 個のトレーニング管理者 (`trn-{scenario_id}-admin`)、および 4 個の既存シードフィクスチャアカウント (`demo-seed`、`demo-entity-reviewer`、`demo-group-reviewer`、`demo-admin`)。後者は無効・ログイン不可のシステムフィクスチャとして記録されます。1 回限りの認証情報を受け取るのは 6 個の学習者/管理者アカウントのみで、ショーケースの `learners` は 1 に固定されています。`learners` N で実践シナリオを適用すると、番号付きペルソナ (`-01`..`-NN`) を持つ `5 × N + 1` 個の学習者/管理者アカウントと、学習者ごとに 1 つの独立した案件コピー (`{idPrefix}-l<nn>-...`) が作成されます。各学習者ペルソナは自分のコピーのみのメンバーです (学習者間アクセスなし)。コホートは削除されました。

- 学習者とトレーニング管理者アカウントは、`must_change_password = 1`、適用ロケールからの `preferred_locale`、および認証情報ダイアログで一度だけ返される CSPRNG 一時パスワードでアクティブになります (すべてコピー / クライアント側 CSV ダウンロード)。ダイアログを閉じると破棄されます。プレーンテキスト、ログ、監査、台帳、ブラウザーの永続ストレージには何も保存されません。
- 認証情報は承認された安全なチャネルを通じてのみ配布し、チケット、チャットログ、リポジトリファイル、スクリーンショットに貼り付けないでください。セッション終了時に CSV を回収または削除してください。
- 認証情報を紛失した場合: アカウントが無効なら有効にし、`/admin/users` の `reset_password` を使用するか、シナリオの **Reset** を使用します。Reset は 6 個のアカウントすべてに新しいセットを発行し、`trn-{scenario_id}-admin` をローテーションします (以前の管理者パスワードは無効になります)。
- 管理者分離 (ADR-0146): `trn-{scenario_id}-admin` は管理コンソール演習専用で、業務画面を開けません。学習者ペルソナは業務画面を使用します。実際の運用アカウントをトレーニングペルソナとして決して使用しないでください。
- 削除は最初にアクティブな人間ロールのグラントとメンバーシップを取り消し (`revoked_retained`)、セッション、API トークン、OAuth コード、共有リンクを取り消し、その後アカウントを無効化します (ハード削除は決してせず、履歴は残ります)。再適用/リセットはアカウントを再有効化し、パスワードをリセットし、欠けているグラント/メンバーシップを再発行します。

## 6. バックアップ、復元、ロールバック

- **操作前の自動バックアップ:** `/admin/training` を通じたすべての適用/削除/リセットは、変更前に `scripts/co-newbiz/backup.ts` (WAL チェックポイント + コピー + 行数マニフェスト) を `CO_NEWBIZ_BACKUP_DIR` に呼び出します。失敗すると `500 backup_failed` で中断され、変更はありません。ファイルパスは `training_scenario_run.backup_ref` に保存され、カードと認証情報ダイアログに表示されます。
- **手動バックアップ:** `CO_NEWBIZ_DB_PATH=<training-db> bun scripts/co-newbiz/backup.ts --db-path <training-db> --backup-dir <dir>`。
- **自動ロールバック:** 失敗した適用/削除/リセットは SQLite トランザクションをロールバックします。部分的な状態はコミットされず、失敗監査行 (`training.scenario.apply_failed` / `remove_failed` / `reset_failed`) が追加されます。
- **完全復元 (CLI):** 最初にトレーニングサーバーを停止し、次に `bun scripts/co-newbiz/restore.ts <backup-file> --db-path <training-db>` を実行します。対応する `.manifest.json` が必要です。復元はライブ WAL をチェックポイントしてバックアップ後のフレームを無効化し、バックアップをデータベースにコピーし、マニフェストに対してすべてのテーブルの行数を検証し、不一致時は大きく失敗します。サーバーが DB を開いている間、管理コンソールに復元ボタンはありません。基本手順: `docs/runbooks/backup-restore.md`。
- **マイグレーション 0230 のロールバック:** `0230_training_scenarios.sql` は `@reversible: true` です。ロールバック SQL は `training_scenario_account`、`training_scenario_owned_row`、`training_scenario_run` を削除します (インデックスとトリガーも一緒に削除されます)。公式のロールバックは引き続きマイグレーション前のバックアップ復元です (ADR-0014)。台帳/実行行はトレーニング監査トレイルとして無期限に保持されます (保持対象外)。
- **マイグレーション 0232 のロールバック:** `0232_training_learners_cap20.sql` は `training_scenario_run` を再構築して `learners` CHECK を 1–8 から 1–20 に広げ、すべての行、インデックス、FK を保持します。ガードされたロールバックは、`learners > 8` の行がない場合にのみ 1–8 CHECK を復元します。それ以外の場合はマイグレーション前のバックアップを復元します (ADR-0014)。
- **保持される履歴:** 削除は保護された不変テーブル (監査、ゲート決定/スナップショット、免除、条件、アーカイブなど) とその FK 親を `immutable_retained` として保持し、アクセス行を `revoked_retained` として保持します。これらの行はゲート整合性 KPI から除外されます。固定 ID の再適用/リセットは、前回の削除済み実行から保持された台帳行をコピーし、トゥームストーン化されたプロジェクトを復元します。保持履歴を完全に破棄するには、適用前バックアップを復元するか専用トレーニングデータベースを再作成してください — 台帳/監査/不変行を手動で削除しないでください。

## 7. トラブルシューティング

| 症状 / コード | 原因 | 対応 |
|---|---|---|
| ボタンが無効。`403 training_profile_required` | トレーニングプロファイルで実行していない、または起動時に環境が設定されていない | 起動環境で `CO_NEWBIZ_DEPLOYMENT_PROFILE=training` をエクスポートし、トレーニング DB を指定して再起動する。`system_mode` はトレーニング操作を有効にしない。 |
| `409 scenario_already_active` | シナリオにすでにアクティブな実行がある | 先に削除またはリセットする (シナリオ ID ごとにアクティブ実行は 1 つ)。 |
| `409 plan_stale` | プラン後に DB/リクエストが変更された | プランを再計算し、新しいハッシュで適用する。 |
| `403 reauth_failed` / `429 reauth_rate_limited` | 現在の管理者パスワードが誤り。15 分間に 5 回失敗 (インメモリ) | 現在のパスワードを再入力する。ウィンドウ/リセットを待つか別の管理者を使用する。`training.reauth_failed` 監査を確認する。 |
| `400 confirmation_mismatch` / `plan_hash_required` / `invalid_request` / `invalid_learners` | 入力 ID の不一致、プランハッシュ欠落、不正な本文/learners | 正確なシナリオ ID を入力し、先にプランを計算し、learners 1–20 (ショーケース 1) を送信する。 |
| `404 scenario_not_found` / `run_not_found` | 不明なシナリオまたは実行 ID | カタログ: `bf-s1-s12`、`gf-s1-s12`、および実践 ID `bf-practice-s4`、`bf-practice-s8`、`bf-practice-s11`、`gf-practice-s4`、`gf-practice-s5`、`gf-practice-s8`、`gf-practice-s11`。 |
| `400 locale_not_registered` | リクエストされたロケールが `md_locale` にない | `ko` または `en` を使用する。`ja` には保留中の多言語レジストリ/`md_locale` 行が必要。 |
| `409 account_collision` | 計画された `trn-...` またはフィクスチャ ID が非トレーニングアカウントとして存在する | `/admin/users` を確認する。実際のアカウントは決して上書きしない。新しいトレーニング DB を使用するか、ワークフロー外で解決する。 |
| `409 run_not_active` | シナリオ/実行のアクティブ実行がない | カード/履歴を確認する。すでに削除済みの実行の削除は no-op。 |
| `422 verification_failed` | トランザクション内検証に失敗し、ロールバックされた | 問題と `training.scenario.apply_failed` 監査行を読み、修正して再試行する。 |
| `500 backup_failed` | バックアップディレクトリが書き込み不可、または DB パスが欠落 | `CO_NEWBIZ_BACKUP_DIR`/パス権限を修正する。変更は行われていない。 |
| `500 apply_failed` / `remove_failed` / `reset_failed` | 予期しないトランザクションエラー。ロールバックされた | 失敗監査行とサーバーログ (エラーコードのみ) を確認する。 |
| 認証情報を紛失 | パスワードは一度だけ表示され、プレーンテキストでは保存されない | `/admin/users` の `reset_password` (無効なら先に有効化)、またはシナリオの Reset。 |
| 管理者が業務画面を開けない | 管理者が ADR-0146 により業務ルートからブロックされる | 業務画面には学習者ペルソナを使用し、トレーニング管理者は管理コンソール専用。 |
| Remove 後もデータが残る | 不変/アクセス行は履歴として保持され KPI から除外される | 想定どおり。破棄するには適用前バックアップを復元するかトレーニング DB を再作成する。 |
| 予期しない送信アクティビティ | ランタイムガードは `training_profile_skipped` / `training_blocked` を返すはず。ガードされていない間接的低レベルサーフェスまたは誤設定のプロファイルが関与している可能性 | サーバーを停止する。起動時に `CO_NEWBIZ_DEPLOYMENT_PROFILE=training` を確認し、起動警告とログを確認し、明示的な空の外部環境、無効ジョブ、OS ティックなしを検証する。必要ならトレーニング DB を再作成する。 |
| `409 training_account_disable_only` / `400 training_account_role_fixed` | トレーニング所有アカウントに対する削除/ロール変更が試行された | 代わりにアカウントを無効化する。ロールはペルソナにより固定。 |

## 8. 現在の制限とギャップ

- **実践スコープ:** ショーケース `bf-s1-s12` と `gf-s1-s12` (`learners` は 1 に固定、1 つの共有読み取り専用案件) に加え、7 つのすべての実践チェックポイント (`bf-practice-s4`、`bf-practice-s8`、`bf-practice-s11`、`gf-practice-s4`、`gf-practice-s5`、`gf-practice-s8`、`gf-practice-s11`) が `learners` 1–20、学習者ごとの案件コピー (`{idPrefix}-l<nn>-...`)、スコープ付きメンバーシップで実装されています。コホートは削除されました。より少ない learners で再適用すると、削除されたコピーの保持された不変履歴が非アクティブ/トゥームストーン化されたままになります。
- **ローカライゼーション:** シナリオ叙述は ko ソースミラーと作成済み en・ja の `human_edited` 行として `localized_content` にシードされ(機械契約の同等性を検証、実行時 LLM 翻訳なし)、UI カタログと wiki ツリーは `ko`・`en`・`ja` に対応します(すべて有効、ステージ翻訳はリクエストベース)。
- **トレーニングプロファイル抑制は実装済み、間接サーフェスは残る:** スケジューラティックとジョブ実行は副作用前に `training_profile_skipped` を返し、送信インテグレーションクライアント (LLM、OTel、Web 調査/検索/取得、DART、公共データコレクター、通知メール/Webhook) は `training_blocked` でフェイルクローズし、起動時は設定済みインテグレーション環境変数名のみを警告します。いくつかの間接的な低レベルサーフェス (直接のジョブハンドラー呼び出し、レガシー `watch-run.ts`、低レベルデフォルト) がガードされていないため、セクション 3 の明示的な空キーによる手動分離が多層防御として引き続き推奨されます。
- **シードの出所:** 台帳所有権とゲート整合性 KPI 除外は実装済みです。シードされた監査は適用管理者に `training.seed.<original>` と `<run_id>:` ターゲットプレフィックスで帰属され、Seeded バッジはゲート、委員会、免除、DD サーフェスに配線されています。
- **Wiki と投影:** `docs/training/**` は `/wiki/training/<locale>/...` に投影され、研修専用一般 wiki ページ `95-training-getting-started` … `99-training-setup` が ko/en/ja にあり、サーバー側トークンリゾルバーが有効な実行のリンクと未適用時のプレーンテキスト+注記を処理します。
- **実行スコープ ID:** 適用・リセットごとに新しい実行スコープの名前空間 (`trn-<track>-r<seq>[-l<nn>]-<local>`) を割り当て、以前の実行の行と不変履歴はそのまま残します。
- **例外と委員会のカバレッジ:** 両ショーケーストラックが補助案件に 10 の例外経路をシードし(`bf-exceptions` / `gf-exceptions`)、進出方式委員会(ブラウンフィールドは対象ロングリスト・ショートリストを含む)とプロジェクトの `entity-ic-committee`・`group-ic-committee` セッションを作成します。
- **キャプチャパイプライン:** `manual-capture.ts` + `capture-training.ts` は `--scenario`、`--locale ko|en|ja`、`--only`、`--out-dir`、`--manifest`、`--metadata-out`、および繰り返し可能な `--actor <actor>=<persona>` をサポートします。シナリオキャプチャはトレーニングエンジンを通じてシードし、シナリオペルソナアカウントでログインし (デフォルト `analyst`→`lead`、`admin`→トレーニング管理者、`password-change`→`lead`)、エントリレベルの `locales` とマニフェストレベルの `locales.<locale>.captures` メタデータを解決します。レガシーのデフォルトは変更されていません。トレーニングキャプチャマニフェストは `training/captures/` (`bf-practice-s4`、`gf-practice-s5`) にあります。レガシー `docs/wiki/ko/capture-manifest.json` は引き続きサポートされます。
- **適用後の書き込み:** 所有権トリガーは適用後に削除されます。適用後の学習者編集は台帳の対象外であり、Remove によって削除されません。ショーケースデータは読み取り専用として扱い、セッション間でリセット/復元してください。
- **その他の設計サーフェス:** 5 つのフラット研修ルート、`/admin/training` の概要・履歴エンドポイント、Seeded バッジ、キャプチャパイプライン、研修 wiki・トークンリゾルバーが実装済みです。

## 9. 関連

- `docs/training/README.md` と `docs/training/{ko,en,ja}/` — セットアップ、講師ガイドライン、トラックシナリオコンパニオン。
- `app/web-next/lib/training/` — プロファイルガード、カタログ、プラン、アカウント、台帳、再実行/削除/リセットエンジン、行参照の出所ヘルパー。
- `db/migrations/0230_training_scenarios.sql` — 所有権台帳マイグレーション。
- `docs/runbooks/backup-restore.md` — バックアップ/復元とロールバックの規律 (ADR-0014/ADR-0015)。
- `docs/designs/2026-12-19-training-demo-scenarios-design.md`、`docs/adr/0238-training-demo-scenarios-and-training-profile.md` — 設計と決定記録。
- `docs/manuals/admin-manual.md`、`docs/manuals/operations-manual.md`、`docs/manuals/training-instance-manual.md` — トレーニングのクロスリンクを含むロール別マニュアル。
