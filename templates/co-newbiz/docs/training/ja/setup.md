---
title: "トレーニング設定ガイド — 専用トレーニング環境"
lang: ja
doc_type: training-setup
updated: "2026-12-20"
review_status: reviewed
---

# トレーニング設定ガイド — 専用トレーニング環境

> **現行実装に関する注意(2026-12-21)** — 専用トレーニング配置プロファイルガード(`CO_NEWBIZ_DEPLOYMENT_PROFILE=training`)、`/admin/training`、2 つの**ショーケース**シナリオ `bf-s1-s12`・`gf-s1-s12`、および**練習用チェックポイント**シナリオ 7 つ(`bf-practice-s4`、`bf-practice-s8`、`bf-practice-s11`、`gf-practice-s4`、`gf-practice-s5`、`gf-practice-s8`、`gf-practice-s11`)を実装しました。ショーケース実行は `learners` を 1 に固定し、共有の読み取り専用ショーケースディール 1 つをシードします。練習実行は `learners` 1〜20 で番号付き学習者別アカウントと学習者ごとの独立ディールコピー(`{idPrefix}-l<nn>-...`、例: `trn-bf-p4-l01-opportunity`)を作成し、メンバーシップはそのコピーに限定されます(学習者間アクセスなし)。削除・再適用・リセットはすべてのコピーを片付けます。トレーニングプロファイルの抑止は実装済みです(スケジューラティック・ジョブは `training_profile_skipped` を返し、外部連携は `training_blocked` で自動ブロック、起動時は設定済み連携環境変数名のみを警告)。キャプチャパイプラインは `--scenario`、`--locale`、`--out-dir`、`--manifest`、`--metadata-out`、繰り返し可能な `--actor` に対応し、トレーニングエンジン経由でシードし、シナリオのペルソナアカウント(既定 `analyst`→`lead`、`admin`→トレーニング管理者)でログインし、エントリ単位・マニフェスト単位の `locales` メタデータを適用して既存の既定動作を維持します。トレーニングキャプチャマニフェストは `training/captures/` にあります。UI カタログは韓国語と英語のみで(`ja` UI ロケールは未有効)、シナリオ叙述はまだ `localized_content` にシードされていません。一部の間接的な低レベル経路は保護されないため、手動隔離は多層防御として引き続き推奨されます([setup.md](setup.md) 参照)。

## 1. 配置プロファイルと専用データベース

サポートされる唯一の構成は、**専用の SQLite データベースを持つ専用トレーニングインスタンス**です。共有開発環境への適用経路はなく、標準または本番インスタンスは `system_mode` やデータベースパスに関係なくトレーニング操作を拒否します。

| 設定 | 値 | 備考 |
|---|---|---|
| `CO_NEWBIZ_DEPLOYMENT_PROFILE` | `training` | プロセス環境に設定します(リポジトリルートの `.env` ローダーはこのキーを読み込みません)。それ以外の値または未設定は `standard` として扱われます。変更後はサーバーを再起動します。 |
| `CO_NEWBIZ_DB_PATH` | 専用パス、推奨 `db/data/co-newbiz-training.sqlite` | 共有・開発・本番データベースを指定しません。リポジトリルートの `.env` が別パスを補わないよう、起動環境に明示的に設定します。 |
| ポート | 推奨 `7750`(`7748`/`7749` は使用中) | トレーニングインスタンスに専用ポートを与え、通常の開発・本番アプリとして公開しません。 |
| `CO_NEWBIZ_BACKUP_DIR` | 書き込み可能なディレクトリ、既定値 `db/backups` | 適用・削除・リセットが操作前バックアップを書き出す場所です。プロセス環境に設定します。 |
| 外部連携キー | 明示的に空(推奨) | トレーニングプロファイルでは外部連携クライアントが `training_blocked` で自動ブロック(fail closed)されます。空値は多層防御として残り、リポジトリルートの `.env` ローダーが未設定キーを埋めるのも防ぎます。 |
| スケジュールジョブ / OS ティック | 無効または未登録(推奨) | トレーニングプロファイルではスケジューラティックとジョブ実行が副作用なしで `training_profile_skipped` を返します。それでも多層防御として、トレーニングホストに OS スケジューラティックを登録せずシードされた `schedule_job` 行は `/admin/schedule` で無効にします。 |

リポジトリルートからの起動例(Bun ランタイム、別ポート):

```bash
export CO_NEWBIZ_DEPLOYMENT_PROFILE=training
export CO_NEWBIZ_DB_PATH="$PWD/db/data/co-newbiz-training.sqlite"
export CO_NEWBIZ_BACKUP_DIR="$PWD/db/backups/training"
# Explicit blanks shadow any repo-root .env values.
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
# Also blank every NOTIFY_* transport variable in your shell before launch.

cd app/web-next
bun install
BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next dev -H 127.0.0.1 -p 7750
```

トレーニングホストで本番ビルドを使う場合は、`app/web-next` で `bun run build` を実行した後、同じ環境で `BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next start -p 7750` として起動します。

新しいトレーニングデータベースで初回起動すると、サーバーはマイグレーションを適用し、初期 `admin` アカウントを作成します。ランダムなパスワードは解決されたデータベースファイルの隣の `0600` ファイルに一度だけ書き込まれます(サーバーログには残りません)。初回ログイン時にパスワード変更が強制されます。共有インスタンスの実運用アカウントや資格情報を再利用しないでください。

## 2. 管理コンソールのワークフロー(`/admin/training`)

`/admin/training` は独立した管理ページです(ナビゲーション項目「トレーニングシナリオ」、ユーザーの次)。すべてのトレーニング API は管理者専用で、MCP には公開されません。シナリオと実行履歴はどのプロファイルでも閲覧できますが、適用・リセット・削除は `CO_NEWBIZ_DEPLOYMENT_PROFILE=training` のときだけ有効になります。標準プロファイルではページに警告バナーが表示され、変更ボタンは無効になります。

1. **ページを開く。** プロファイルバッジが「トレーニングプロファイル」(「標準プロファイル」ではない)であることを確認し、シナリオカードを確認します: タイトル、トラック、モード、バージョン、状態(`有効`/`削除済み`/`未適用`)、カタログ更新済みチップ、ロケール登録状態、有効・最新実行の情報、件数、残存件数、バックアップ参照、有効アカウント一覧。
2. **プランのプレビュー。** `bf-s1-s12` または `gf-s1-s12` のカードで **プランをプレビュー** を押します。ダイアログでシナリオ、適用ロケール(`md_locale` に登録されたロケール)、`learners`(ショーケースシナリオでは無効・1 固定)を選び、**プランを計算** を押して読み取り専用のプラン API を呼び出します。ダイアログにはブロッカー、警告、予定アカウントと操作(`作成`/`パスワード初期化`/`システムフィクスチャ再利用`/`衝突`)、次の実行順序、予定行数(前回実行があるときだけ表示、初回適用ではなし)が表示されます。プラン計算は何も書き込みません。
3. **確認して適用。** 同じダイアログでシナリオ ID を正確に入力し、現在の管理者パスワードを入力します。**適用** はプランが許可され、入力 ID が一致し、パスワードが空でないときだけ有効になります。パスワード失敗は `training.reauth_failed` として監査されます。管理者ごとに 15 分間で 5 回失敗すると `429 reauth_rate_limited` を返します(インメモリカウンター、サーバー再起動で初期化)。適用成功後も、以降のすべての適用・削除・リセットで現在の管理者パスワードを再確認します。
4. **資格情報を直ちに処理。** 適用応答はワンタイム資格情報ダイアログを開きます: 学習者ペルソナごとに仮パスワード 1 つとトレーニング管理アカウント 1 つ(ショーケースシナリオは計 6 件)。すべてコピーまたはクライアント側 CSV ダウンロードで保管してからダイアログを閉じます。閉じると破棄され再表示されないため、紛失した場合は `/admin/users` でパスワードを初期化するかシナリオをリセットします。
5. **リセットまたは削除。** 有効なシナリオカードで **リセット**(1 トランザクションで有効実行を削除し新しい実行を適用)または **削除**(有効実行を削除)を押します。どちらも正確なシナリオ ID の入力と現在の管理者パスワードが必要です。削除は削除・残存・失効の要約を表示するためダイアログを開いたままにし、リセットは新しい実行の資格情報ダイアログを開きます。
6. **履歴とアカウントの確認。** 履歴パネルには最近の実行(実行順序、シナリオ・バージョン、状態、適用・削除した人と日時、バックアップ参照、件数、残存件数)と有効アカウントの要約が表示されます。アカウント操作は `/admin/users` を再利用します: `reset_password`、`disable`、`enable` は通常どおり動作し、トレーニング所有アカウントへの `delete` は `409 training_account_disable_only`(代わりに無効化)、`set_role` は `400 training_account_role_fixed` を返します。ページはハッシュや保存済みパスワードを表示しません。

## 3. トレーニングアカウントとワンタイム資格情報

ショーケースシナリオを適用すると 10 個のアカウントが作成されます: 学習者ペルソナ 5 個、トレーニング管理者 1 個、既存シードのフィクスチャアカウント 4 個。資格情報が発行されるのは学習者・管理者の 6 アカウントのみです。

| ペルソナ | アカウント ID(`{scenario}` = `bf-s1-s12` または `gf-s1-s12`) | ロール | プロジェクトロール | 人的ロール付与 | 目的 |
|---|---|---|---|---|---|
| リード | `trn-{scenario}-lead` | analyst | lead | — | 業務画面の演習と書き込みを担当するディールリード |
| アナリスト | `trn-{scenario}-analyst` | analyst | member | — | データ入力、DD チェックリスト、委員会議事録、レビュー |
| ビューア | `trn-{scenario}-viewer` | viewer | member | — | 読み取り専用ツアーとレポート |
| エンティティレビューア | `trn-{scenario}-entity-reviewer` | analyst | member | `entity-ic-reviewer` | エンティティ IC 連署、waiver 決定、必須 `na` 確認 |
| グループレビューア | `trn-{scenario}-group-reviewer` | analyst | member | `group-ic-reviewer` | グループ IC 連署、中止基準の例外、グループ条件 |
| トレーニング管理者 | `trn-{scenario}-admin` | admin | — | — | 管理コンソール演習専用。管理者は ADR-0146 により業務画面から遮断されます |

- **学習者アカウント** は CSPRNG の仮パスワード、`must_change_password = 1`、適用リクエストのロケール由来の `preferred_locale` を持ち、`pending` → `active` として作成されます。メンバーシップは `need_to_know_basis = 'training scenario <scenario_id>/<run_seq>'` を用い、リードは `project_role` が `lead`、その他は `member` です。2 つのレビューアペルソナには対応する人的ロール付与も付きます。トレーニング管理者にはプロジェクトメンバーシップも付与もありません。
- **既存シードのフィクスチャアカウント** — `demo-seed`(作成者)、`demo-entity-reviewer`(`entity-ic-reviewer`)、`demo-group-reviewer`(`group-ic-reviewer`)、`demo-admin` — は無効・ログイン不可・使用不能なパスワードハッシュで作成または再利用され、トレーニング所有のシステムフィクスチャとして記録されます。既存の決定論的シードが使用し、ペルソナではないため資格情報は発行されません。
- **ショーケース実行は `learners` を 1 に固定します。** 1 つのペルソナセットがシナリオごとに 1 つの共有ショーケースディール(慣例上は読み取り専用)を扱います。練習実行は `learners` 1〜20 を受け取り、番号付きペルソナセットと学習者ごとの独立ディールコピー(`{idPrefix}-l<nn>-...`、例: `trn-bf-p4-l01-opportunity`, `trn-bf-p4-l01-project`)をシードします。各学習者ペルソナは自分のコピーのみのメンバーで、学習者間アクセスはありません。コホートは対象外です。シナリオ ID ごとに有効実行 1 つが部分一意インデックスで強制されます。ブラウンフィールドとグリーンフィールドは独立したシナリオです。
- **資格情報のセキュリティ。** 仮パスワードは CSPRNG で生成され、`Cache-Control: no-store` 応答で一度だけ返され、データベース(ハッシュのみ)、監査ログ、台帳、ログ、エラーメッセージには書き込まれません。資格情報ダイアログはコピーとクライアント側 CSV ダウンロードを提供し、ブラウザの永続ストレージには何も書きません。CSV ファイル名は `training-<scenario>-run-<seq>-credentials.csv` です。
- **再適用・リセット・削除のアカウントライフサイクル。** 再適用やリセットは無効なアカウントを再有効化し、学習者・管理者の 6 アカウントすべてに新しい仮パスワードを発行し、既存セッションを失効させ、不足するメンバーシップ・付与を再発行します。トレーニング管理者パスワードは適用・リセットごとにローテーションされるため、以前の `trn-{scenario}-admin` パスワードは無効です — 資格情報ダイアログがこれを明示します。削除は有効な人的ロール付与とプロジェクトメンバーシップを先に失効(`revoked_retained`)し、セッション・API トークン・OAuth コード・共有リンクを失効させ、その後すべてのアカウントを無効化します(アカウントはハード削除されず履歴が残ります)。別の有効実行が所有するフィクスチャアカウントは、この実行の削除では無効化されません。

## 4. 適用・削除・リセットの動作

- **プランのブロッカー**(1 つでもあれば適用無効): `training_profile_required`、`locale_not_registered`(要求ロケールに有効な `md_locale` 行がない)、`scenario_already_active`、`account_collision`(予定アカウント ID がすでに非トレーニングアカウントとして存在)、不正な `learners`(1〜20 の整数、ショーケースは 1 に強制)。警告は有効実行より新しいカタログバージョンを示します。
- **プランハッシュ。** 適用はプラン要求が返した `plan_hash` を送る必要があります。その間にデータベースや要求が変わると `409 plan_stale` を返すので、プランを再計算します。予定行数は前回実行の `counts_json` から取得し、初回適用には行数のプレビューがありません。`localized_rows` はシナリオのモデル叙述フィールドに対する ko/en/ja ローカライズ行の予定数を表示します。
- **操作前バックアップ。** 適用・削除・リセットは変更前に `scripts/co-newbiz/backup.ts`(WAL チェックポイント + ファイル複製 + 行数マニフェスト)で `CO_NEWBIZ_BACKUP_DIR` にバックアップを作成します。バックアップ失敗は `500 backup_failed` で変更なしに中断します。バックアップファイルパスは実行の `backup_ref` に保存され、カードと資格情報ダイアログに表示されます。
- **適用トランザクション。** 適用は `BEGIN IMMEDIATE` トランザクションを 1 つ開き、`training_scenario_run` 行を挿入(`run_seq` 割当)してアカウントを作成・初期化します。既存の決定論的シード関数でシードしつつ、一時的な所有権トリガーが挿入・更新されたすべての行を `pk_json`、正規 `row_ref`、`disposition = 'active'` とともに `training_scenario_owned_row` に記録し、続けてメンバーシップと人的ロールを付与してキャプチャトリガーを削除します。トランザクション内ですべてのディールコピー(ショーケース 1 つ、練習 `l01..lNN`)を検証します: 機会・プロジェクトキャリアのプロセス評価(ショーケースは全ステージ完了またはスキップ・現在ステージなし・ブロッカーなし)、コピーごとの期待ゲート状態とキャリア行、ブラウンフィールドの副次中止機会、必須台帳テーブルの非空(`gate_decision`、`gate_decision_snapshot`、`approval_chain`、`project_member`、`app_user_human_role`、`route_decision`、`business_case_model`、`process_run`)、学習者間メンバーシップ排除を含むアカウント状態・ロール・ロケール・メンバーシップ・付与、`PRAGMA foreign_key_check` が空。応答の `deal_copies` は検証済みの各コピーを列挙します。失敗時はロールバックし `training.scenario.apply_failed` 監査行を残し、応答は `422 verification_failed`(問題一覧付き)または `500 apply_failed` です。
- **削除トランザクション。** 削除はアクセス行(`project_member`、`app_user_human_role`、`insider_list`)を先に失効させ `revoked_retained` とします。セッション・トークン・OAuth コード・共有リンクを失効させ、アカウントを無効化し、キャリア `md_project` をトゥームストーン化します。保護テーブル(無条件 `BEFORE DELETE` トリガーテーブルと明示的な保護一覧 — 監査、ゲート決定・スナップショット、waiver、条件、アーカイブなど)とその FK 親を `immutable_retained` として残存集合を計算します。可変の所有行を子優先で削除し、各削除がちょうど 1 行に影響することを確認します。台帳 disposition を更新し、実行を `removed` と `retained_json` で記録した後、`PRAGMA foreign_key_check` を確認して `training.scenario.remove` を監査します。すでに削除された実行への削除は新しい監査行なしの冪等な無操作(`noop: true`)です。
- **リセットトランザクション。** リセットは 1 つのバックアップとともに 1 トランザクション内で削除と適用を実行します。新しい実行は次の `run_seq` と `replaces_run_id = 旧実行 id` を取得します。いずれかの段階が失敗するとトランザクション全体がロールバックされ、旧実行は有効のまま残ります。リセットは削除の要約と新しい実行およびワンタイム資格情報を返します。
- **監査アクション。** `training.scenario.apply`、`training.scenario.apply_failed`、`training.scenario.remove`、`training.scenario.remove_failed`、`training.scenario.reset`、`training.scenario.reset_failed`、`training.reauth_failed` と既存のアカウント操作(`account_create`、`account_approve`、`account_enable`、`password_reset`、`account_disable`、`membership_grant`、`membership_revoke`、`grant.issue`、`grant.revoke`)が記録されます。シードされた人為行為に対する適用管理者の監査帰属の書き換えは未完了で、現在のシード行は既存のシード用フィクスチャ行為者を記録します。
- **来歴と KPI 除外。** 適用中に挿入・更新されたすべての行(ゲート決定、スナップショット、承認、メンバーシップ、付与、ルート決定、事業事例、委員会セッションを含む)は台帳所有です。ゲート整合性 KPI は、台帳テーブルが存在するとき共有 `row_ref` SQL 述語で台帳所有行を除外します。シード監査は適用管理者と `<run_id>:` 対象接頭辞を持つ `training.seed.<元の行為>` で帰属され、Seeded バッジはゲート・委員会・waiver・DD 画面に接続されています。
- **実行スコープ ID。** 適用・リセットごとに新しい実行スコープの名前空間(`trn-<track>-r<seq>[-l<nn>]-<local>`)を作成し、以前の実行と保持された不変行はそのまま残します。

## 5. バックアップ、復元、ロールバック

- **自動バックアップ。** `/admin/training` によるすべての適用・削除・リセットは、トレーニングデータベースパスと `CO_NEWBIZ_BACKUP_DIR`(既定値 `db/backups`)で `runBackup` を呼び出します。`<db-file>.<timestamp>.bak` と `<db-file>.<timestamp>.bak.manifest.json`(テーブル別行数)を生成し、ファイルパスを `training_scenario_run.backup_ref` に記録します。
- **手動バックアップ。** `CO_NEWBIZ_DB_PATH=<training-db> bun scripts/co-newbiz/backup.ts --db-path <training-db> --backup-dir <dir>`。
- **自動ロールバック。** 失敗した適用・削除・リセットは SQLite トランザクションをロールバックします。部分状態はコミットされず、ロールバック後に失敗監査行が追加されます。
- **完全復元(CLI)。** 先にトレーニングサーバーを停止し(または書き込みがないことを確認し)、`bun scripts/co-newbiz/restore.ts <backup-file> --db-path <training-db>` を実行します。復元には同名の `.manifest.json` が必要で、ライブ WAL をチェックポイントしてバックアップ後のフレームを無効化し、バックアップをデータベースへコピーした後、すべてのテーブルの行数をマニフェストと照合検証します(不整合時は大きく失敗)。管理コンソールはサーバーがデータベースを開いている間、復元ボタンを提供しません。基本手順はバックアップ・復元ランブック(`docs/runbooks/backup-restore.md`)を参照してください。
- **マイグレーション 0230 のロールバック。** `0230_training_scenarios.sql` は `@reversible: true` であり、ロールバック SQL は `training_scenario_account`、`training_scenario_owned_row`、`training_scenario_run` を削除します(インデックスとトリガーもともに削除)。公式のロールバック経路はマイグレーション前バックアップの復元です(ADR-0014)。台帳・実行行はトレーニング監査記録として無期限に保持され、保持除外として登録されます。

## 6. トラブルシューティング

| 症状 / エラーコード | 原因 | 対処 |
|---|---|---|
| 適用・リセット・削除が無効; `403 training_profile_required` | サーバーがトレーニングプロファイルで実行されていない、または起動時のプロセス環境に `CO_NEWBIZ_DEPLOYMENT_PROFILE=training` がない | 起動環境で変数を export し、専用トレーニング DB を指定してサーバーを再起動します。DB の切替設定はなく、`system_mode` でトレーニング操作は有効になりません。 |
| `409 scenario_already_active` | シナリオ ID に既に有効実行がある | 先に有効実行を削除またはリセットします(シナリオ ID ごとに有効実行 1 つ)。 |
| `409 plan_stale` | プラン計算後にデータベースや要求が変わった | プランを再計算し、新しいプランハッシュで適用します。 |
| `403 reauth_failed` | 現在の管理者パスワードが誤り | 現在の管理者パスワードを再入力します。予期しない失敗なら `training.reauth_failed` 監査行を確認します。 |
| `429 reauth_rate_limited` | この管理者が 15 分間に再認証に 5 回失敗 | 再試行ウィンドウを待つ(インメモリカウンターはサーバー再起動で初期化)か、別の管理者として操作します。 |
| `400 confirmation_mismatch` / `400 plan_hash_required` / `400 invalid_request` / `400 invalid_learners` | 入力したシナリオ ID 不一致、プランハッシュ欠落、不正な本文・learners | シナリオ ID を正確に入力し、先にプランを計算し、learners は 1〜20(ショーケースは 1)で送ります。 |
| `404 scenario_not_found` / `404 run_not_found` | 不明なシナリオ ID または実行 ID | 現在のカタログは `bf-s1-s12`、`gf-s1-s12`、練習チェックポイント 7 つ(`bf-practice-s4`、`bf-practice-s8`、`bf-practice-s11`、`gf-practice-s4`、`gf-practice-s5`、`gf-practice-s8`、`gf-practice-s11`)です。 |
| `400 locale_not_registered` | 要求ロケールに有効な `md_locale` 行がない | `ko` または `en` を使用します。日本語(`ja`)は予定の多言語レジストリ・`md_locale` 行が必要で、このスライスの有効な UI ロケールではありません。 |
| `409 account_collision` | 予定の `trn-...` ID または既存フィクスチャ ID が非トレーニングアカウントとして存在 | `/admin/users` を確認します。適用を強制するために実アカウントを上書き・改名しません。新しい専用トレーニングデータベースを使うか、トレーニング手順外で衝突を解消します。 |
| `409 run_not_active` | シナリオ・実行に有効実行がない(または削除済み実行にリセットを呼んだ) | カード状態と実行履歴を確認します。削除済み実行への削除はエラーではなく無操作です。 |
| `422 verification_failed` | トランザクション内のシード後検証に失敗し、すべてロールバックされた | エラー応答の問題一覧と `training.scenario.apply_failed` 監査行を確認し、環境・データを直して再試行します。 |
| `500 backup_failed` | バックアップディレクトリに書き込めない、または DB パスがない | `CO_NEWBIZ_BACKUP_DIR`・データベースパスの権限を直します。変更は行われていません。 |
| `500 apply_failed` / `500 remove_failed` / `500 reset_failed` | 予期しないトランザクションエラーでロールバック | 対応する失敗監査行とサーバーログ(エラーコードのみ、秘密情報なし)を確認します。 |
| ワンタイム資格情報を配布前に紛失・期限切れ | パスワードは一度だけ表示され平文では保存されない | `/admin/users` の `reset_password`(無効アカウントは先に有効化)またはシナリオのリセットを使用します。新しい資格情報が発行され、トレーニング管理者パスワードがローテーションされます。 |
| 管理者アカウントで `/deals` やプロジェクト業務画面を開けない | 設計上、管理者は業務ルートから遮断される(ADR-0146) | 業務画面は学習者ペルソナアカウント、`trn-{scenario}-admin` は管理コンソール演習のみに使います。 |
| 削除後もデータが残る(ゲート決定、スナップショット、監査、失効したメンバーシップ) | 不変行とアクセス行は `immutable_retained`/`revoked_retained` の履歴として残り KPI から除外される | 想定どおりの動作です。台帳・監査・不変行を削除しません。残存履歴まで完全に消すには、適用前バックアップを復元するか専用トレーニングデータベースを作り直します。 |
| スケジューラ・連携ログの `training_profile_skipped` / `training_blocked` | トレーニングプロファイルによる正常な抑止: ティック・ジョブは副作用なしでスキップされ、外部連携はネットワーク呼び出し前に拒否される | 対応不要。実際のジョブ・連携を実行するには標準プロファイル(非トレーニング)のインスタンスを使います。 |
| 予期しない外部収集・通知の活動 | ランタイムガードは `training_profile_skipped` / `training_blocked` を返すはずなので、保護されていない間接的な低レベル経路かプロファイル設定の誤りが考えられる | サーバーを停止し、起動時に `CO_NEWBIZ_DEPLOYMENT_PROFILE=training` であることを確認して起動警告とログを点検します。プロセス環境で外部キーが明示的に空であることを確認し、`/admin/schedule` のジョブを無効化し、トレーニングホストに OS スケジューラティックが登録されていないことを確認します。 |
| `/admin/users` で `409 training_account_disable_only` / `400 training_account_role_fixed` | トレーニング所有アカウントの削除やロール変更を試みた | アカウントを無効化してください。ロールはシナリオペルソナで固定されています。 |

## 7. 安全ガードと隔離

- **プロファイル専用操作。** 適用・削除・リセットは `CO_NEWBIZ_DEPLOYMENT_PROFILE=training` のときだけ実行されます。標準・開発・本番インスタンスは `system_mode` やデータベースパスに関係なく `403 training_profile_required` で拒否します。トレーニングプロファイルでは `system_mode` はトレーニング操作に対して無視され、プロジェクト・機会の DELETE ブロックのみを引き続き支配します。
- **専用データベース。** トレーニング用の別 SQLite ファイルとバックアップディレクトリを使います。トレーニングインスタンスを共有開発・本番データベースに向けたり、共有環境にシナリオを適用したりしません。
- **管理者専用・再認証・no-store。** すべての `/api/admin/training/**` ルートは `authenticate` + `requireAdmin` を呼び、適用・削除・リセットに現在の管理者パスワードを要求し、入力シナリオ ID を確認し、15 分あたり 5 回の再認証失敗制限を適用し、`Cache-Control: no-store` を返します。資格情報は一度だけ返され、保存もログ記録もされません。
- **台帳ベースの所有権。** 削除は台帳所有の可変行のみを対象にします(FK グラフの子優先)。保護・不変行とその FK 親は残存し、アクセス行は先に失効して履歴として残ります。全テーブルテキスト走査はなく、保護テーブルに列を追加しません。台帳テーブル、監査行、不変ゲート行を編集・削除しません。
- **シナリオ ID ごとに有効実行 1 つ。** 部分一意インデックスで強制します。既存の非トレーニングアカウントとの衝突は、実ユーザーを変更せずに適用をブロックします。
- **ランタイム抑止を実装済み。** トレーニングプロファイルでは、スケジューラティック(`schedule-tick.ts`)とジョブ実行(`run-job.ts`、`job-worker.ts`)がハートビート・占有・`job_run` 書き込み・ロック・ハンドラ副作用の前に `training_profile_skipped` を返して終了コード 0 で終了し、外部連携クライアント(LLM プロバイダー呼び出し、OTel スパン送出、Web リサーチ/検索/取得、DART、公共データ収集器、通知メール・Webhook)はネットワーク呼び出し前に `training_blocked` で自動ブロック(fail closed)されます。起動時には設定済みの外部連携環境変数名のみ(値は決して含めない)を警告ログに出します。
- **多層防御の隔離チェックリスト(推奨)。** ジョブハンドラの直接呼び出し、レガシー `watch-run.ts`、低レベルの既定値など一部の間接的な低レベル経路は保護されないため、次の手動隔離を維持します。
  1. プロセス環境で `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`、専用トレーニング DB を指す `CO_NEWBIZ_DB_PATH`、トレーニングバックアップディレクトリを指す `CO_NEWBIZ_BACKUP_DIR` を設定します。
  2. 起動環境ですべての外部連携変数(LLM provider/key/model、DART、Tavily/Web 検索、ECOS、KRX、KOSIS、LAW_API_OC、DATA_GO_KR、すべての `NOTIFY_*` 配信キー)を多層防御として明示的に空で export し、リポジトリルートの `.env` ローダーが未設定キーを埋めないようにします。
  3. トレーニングホストに OS スケジューラティックを登録しません。`schedule_job` 行がある場合は `/admin/schedule` で無効にし、最近の実行がないことを確認します。
  4. 専用ポート(推奨 `7750`)を用い、トレーニングインスタンスを共有ネットワーク・資格情報から分離します。
  5. 起動ログに設定済み連携環境変数に関するトレーニングプロファイル警告がないこと、適用後に `job_run`、外部通知配信、`localization.drain` の作業がキューに残っていないことを確認します。

## 8. 現在の制限と今後の設計フェーズ

- **練習範囲。** `bf-practice-s4`、`bf-practice-s8`、`bf-practice-s11`、`gf-practice-s4`、`gf-practice-s5`、`gf-practice-s8`、`gf-practice-s11` を `learners` 1〜20、番号付き学習者別アカウント(`-01`..`-NN`)、学習者ごとの独立ディールコピー(`{idPrefix}-l<nn>-...`)で利用でき、メンバーシップは学習者ごとに限定されます(学習者間アクセスなし)。コホートは未実装で、ショーケースの `learners` は 1 に固定されます。
- **ローカライズされたシナリオコンテンツと日本語ランタイム。** シナリオ叙述は ko ソースミラーと作成済み en・ja の `human_edited` 行として `localized_content` にシードされ(機械契約の同等性を検証、実行時 LLM 翻訳なし)、UI カタログと wiki ツリーは `ko`・`en`・`ja` に対応します(すべて有効、ステージ翻訳はリクエストベース)。
- **トレーニングプロファイル抑止は実装済み、間接経路は残存。** スケジューラティックとジョブ実行は副作用前に `training_profile_skipped` を返し、外部連携クライアント(LLM、OTel、Web リサーチ/検索/取得、DART、公共データ収集器、通知メール・Webhook)は `training_blocked` で自動ブロック(fail closed)され、起動時には設定済み連携環境変数名のみを警告します。ジョブハンドラの直接呼び出し、レガシー `watch-run.ts`、低レベルの既定値など一部の間接的な低レベル経路は保護されないため、第 7 節の手動隔離は多層防御として引き続き推奨されます。
- **シード来歴。** 台帳所有権とゲート整合性 KPI 除外は実装済みです。シード行為に対する適用管理者の監査帰属の書き換えは未完了で(現在は `demo-seed` などの既存シード用フィクスチャ行為者が記録)、業務 API の `seeded` フラグと UI の「Seeded」バッジも未接続です。
- **ウィキのトレーニングページと投影。** `docs/training/**` は `/wiki/training/<locale>/...` に投影され、研修専用一般 wiki ページ `95-training-getting-started` … `99-training-setup` が ko/en/ja にあり、サーバー側トークンリゾルバーが接続されます。
- **実行スコープ再シード。** 適用・リセットごとに新しい実行スコープの名前空間を作成し、以前の実行と保持された不変行はそのまま残します。
- **例外モジュールと委員会。** 両ショーケーストラックが補助案件に 10 の例外経路、進出方式委員会(ブラウンフィールドは対象ロングリスト・ショートリストを含む)、プロジェクトの法人・グループ投資委員会セッションをシードします。
- **トレーニングキャプチャパイプライン。** `scripts/co-newbiz/manual-capture.ts` と `capture-training.ts` が `--scenario`、`--locale ko|en|ja`、`--only`、`--out-dir`、`--manifest`、`--metadata-out`、繰り返し可能な `--actor <actor>=<persona>` に対応します。シナリオキャプチャはトレーニングエンジン経由でシードされ、シナリオのペルソナアカウント(既定 `analyst`→`lead`、`admin`→トレーニング管理者、`password-change`→`lead`。`--actor` で設定可能)でログインし、エントリ単位の `locales` またはマニフェスト単位の `locales.<locale>.captures` でロケールメタデータを解決します。既存の既定動作(`docs/wiki/ko`、`ko-KR`、ショーケース 2 チェーン、ハーネス分析者・管理者)は維持されます。トレーニングマニフェストは `training/captures/` にあり(`bf-practice-s4`、`gf-practice-s5`)、既存の `docs/wiki/ko/capture-manifest.json` も引き続き対応します。
- **適用後の書き込みは台帳所有ではない。** 所有権トリガーは適用コミット後に削除されます。適用後に学習者がショーケースデータを編集すると所有権台帳の外になり、削除で整理されません。ショーケースデータは読み取り専用として扱い、セッション間でリセットするかデータベースを復元してください。

## 9. 関連ドキュメント

- [トレーニング環境ランブック](../../runbooks/training-environment.md)(韓国語版: `docs/runbooks/training-environment_ko.md`)
- [トレーニングインスタンスマニュアル](../../manuals/training-instance-manual_ja.md)
- [講師ガイドライン](guidelines.md)
- [ブラウンフィールドシナリオ](scenarios/brownfield.md) · [グリーンフィールドシナリオ](scenarios/greenfield.md)
- [トレーニング索引](../README.md) · [ロケール索引](README.md)
- 設計 · ADR-0238
- 既存ウィキの入口(韓国語): [`docs/wiki/ko/Home.md`](../../wiki/ko/Home.md)
