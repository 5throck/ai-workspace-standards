---
lang: ja
counterpart: scheduler.md
---

# ランブック — スケジューラティック (OS 登録、ハートビート、およびジョブ)

**オーナー**: infra-automation-engineer
**対象読者**: オペレーター、release-engineer、sre
**設計記録**: ADR-0189、`docs/designs/2026-10-29-scheduled-jobs-design.md` (§2.3 環境、§6 障害アラート、§7 インストーラー、§8 P2、§9 手動テスト)
**ステータス**: active (P2)。インストーラー (`scripts/co-newbiz/scheduler-install.ts`) は出荷済みです。登録はオペレーターが実行します。本番登録は P7 で予定されています。

## 1. モデル概要

各環境ごとに 1 つの OS エントリが 60 秒ごとに `bun scripts/co-newbiz/schedule-tick.ts` を起動します。ティックは短命のディスパッチャーです。ハートビートを書き込み、古い実行をスイープし、起動時に `schedule_job` (enabled フラグと cron) を読み取り、期限の来たジョブごとに `run-job.ts` を 1 回スポーンして終了します。ティック自体はハンドラーコードを実行しません (ADR-0019/ADR-0189: OS が時計であり、アプリケーションはアプリ内タイマーを決して実行しません)。

念頭に置くべき 2 つの帰結:

- **管理画面のトグルと cron の編集には OS の再登録は不要です。** OS エントリは静的で、`schedule_job.enabled` と `cron_expr` はティックごとに読み取られるため、`/admin/schedule` ページでの変更は 1 分以内に反映されます。
- **OS エントリのアンインストールはグローバルなキルスイッチです。** ティックがなければ何も起動しません。ジョブはディスパッチされず、手動の「今すぐ実行」リクエストはキューに入ったままになり、ハートビートは古くなります (高重大度アラート、設計 §6)。

このランブックのラベル接頭辞は `local` です。接頭辞は `CO_NEWBIZ_LABEL_PREFIX` から取得します。未設定の場合、インストーラーはホストに導入済みのエージェントの接頭辞を引き継ぎ、新しいホストでのみ `local` を使います。以下のコマンドの `local` は自分の接頭辞に置き換えてください。

環境分割 (設計 §2.3):

| 環境 | OS エントリ (ラベル / インスタンス) | ティックコマンド | DB |
|---|---|---|---|
| prod | `local.co-newbiz.prod.tick` (launchd) | `docker exec -e CO_NEWBIZ_SCHEDULER_ENV=prod co-newbiz-web bun scripts/co-newbiz/schedule-tick.ts` | コンテナボリューム |
| dev | `local.co-newbiz.dev.tick` (launchd) | `<bun> scripts/co-newbiz/schedule-tick.ts` | ホスト上の `db/data/co-newbiz.sqlite` |

ティックは `CO_NEWBIZ_SCHEDULER_ENV` (`prod`|`dev`) なしでは実行を拒否し、すべての `job_run` に環境を記録するため、dev のティックが prod の実行と誤認されることはありません。デフォルトの cron 式は KST の壁時計 (Asia/Seoul、夏時間なし) で評価されます。

launchd エントリは LaunchDaemon ではなく LaunchAgent (ユーザーセッション) です。Docker Desktop はユーザーセッションで動作し、オーナー判断 D5 として受け入れたトレードオフは、**ユーザーがログアウトしている間は何も実行されない**ことです。

## 2. インストール (dev、macOS)

インストーラーが唯一サポートされる登録経路です。`ops/scheduler/launchd/co-newbiz-tick.plist.tmpl` をレンダリングし、plist を書き込み、ログディレクトリを作成し、自ら `launchctl bootstrap gui/$UID` を呼び出します。インストールのために手動で `launchctl` を呼び出すことはありません。

1. **プランをプレビューする** (何も書き込まず、何も呼び出しません):

   ```bash
   bun scripts/co-newbiz/scheduler-install.ts --env dev --dry-run
   ```

   期待される出力 (パスはホームディレクトリに従います):

   ```
   [dry-run] would write plist: ~/Library/LaunchAgents/local.co-newbiz.dev.tick.plist
   [dry-run] would create log dir ~/Library/Logs/co-newbiz (mode 0700) with log files (mode 0600):
   [dry-run]   ~/Library/Logs/co-newbiz/dev-tick.out.log
   [dry-run]   ~/Library/Logs/co-newbiz/dev-tick.err.log
   [dry-run] would run: launchctl bootstrap gui/${UID} ~/Library/LaunchAgents/local.co-newbiz.dev.tick.plist
   ```

2. **レンダリングされた plist を確認する** 必要なら launchd が読み込む内容を正確に確認できます:

   ```bash
   bun scripts/co-newbiz/scheduler-install.ts --env dev --print
   ```

   内容: ラベル `local.co-newbiz.dev.tick`、`ProgramArguments` = `<bun> scripts/co-newbiz/schedule-tick.ts`、`WorkingDirectory` = リポジトリルート (dev のみ)、`EnvironmentVariables` = 明示的な `PATH` (bun ディレクトリとシステムパス — launchd が継承する PATH は最小限です) と `CO_NEWBIZ_SCHEDULER_ENV=dev`、`StartInterval 60`、`RunAtLoad false`、`ProcessType Background`、`AbandonProcessGroup true` (必須: ティックは切り離された `run-job.ts` 子プロセスをスポーンして終了します — これがないと launchd はティック終了時に子プロセスを kill します)、ログパス。**シークレットはありません。**

3. **インストール**:

   ```bash
   bun scripts/co-newbiz/scheduler-install.ts --env dev
   ```

   インストーラーは `installed: <plist path>`、ログパス、および `launchctl print` の検証コマンドを出力します。失敗時は非ゼロで終了し、`launchctl bootstrap` のエラーを出力します。ラベルがすでに読み込まれている場合は、先に `--uninstall` を実行してください (§8)。

書き込まれる場所:

| 成果物 | パス | モード |
|---|---|---|
| Plist | `~/Library/LaunchAgents/local.co-newbiz.dev.tick.plist` | 0644 |
| ログディレクトリ | `~/Library/Logs/co-newbiz/` | 0700 |
| 標準出力ログ | `~/Library/Logs/co-newbiz/dev-tick.out.log` | 0600 |
| 標準エラーログ | `~/Library/Logs/co-newbiz/dev-tick.err.log` | 0600 |

次にジョブ行をシードします (§6) — 行がないティックはハートビートを書き込む以外何もしません。

## 3. インストール (prod)

本番エントリは同じ macOS ホスト上に登録されますが、ティックは `docker exec` を介して**コンテナ内部**で実行されます (設計 §2.3)。DB 書き込みトポロジーは 1 つで、コンテナの環境がシークレットを持ち、本番 SQLite ファイルのホストマウントは不要です。

```bash
bun scripts/co-newbiz/scheduler-install.ts --env prod
```

インストール前に受け入れるべき影響:

- **`co-newbiz-web` コンテナが起動している必要があります。** ダウンしていると `docker exec` が毎分失敗し、launchd が `~/Library/Logs/co-newbiz/prod-tick.err.log` に失敗を記録し、ハートビートが古くなります → 高アラート (§6)。これは障害ではなく設計された動作です。修正はコンテナを戻すこと (`bun scripts/deploy-web.ts`) であり、ティックを無効化することではありません。
- **コンテナ環境のセットアップは不要です。** `docker exec` は launchd ジョブの環境をコンテナに転送しないため、インストーラーは exec 自体に環境を注入します。本番の `ProgramArguments` は `docker exec` 内に `-e CO_NEWBIZ_SCHEDULER_ENV=prod` を含みます (同じフラグが systemd の `ExecStart` と Task Scheduler の `Arguments` にも組み込まれています)。`bun scripts/co-newbiz/scheduler-install.ts --env prod --print` によるレンダリング:

  ```
  	<key>ProgramArguments</key>
  	<array>
  		<string>docker</string>
  		<string>exec</string>
  		<string>-e</string>
  		<string>CO_NEWBIZ_SCHEDULER_ENV=prod</string>
  		<string>co-newbiz-web</string>
  		<string>bun</string>
  		<string>scripts/co-newbiz/schedule-tick.ts</string>
  	</array>
  ```

- **シードは prod と dev の両方で、すべてのジョブを無効状態で作成します** (シードコードは enabled の行を決して挿入しません)。管理者が `/admin/schedule` で各ジョブを有効にします — §6 を参照。設計の文言「prod ジョブは有効」 (オーナー判断 D3) は、シードではなくその管理操作によって実現されます。

## 4. その他の OS 経路 (文書化のみ、自動インストールなし)

インストーラーは systemd (Linux) と Windows Task Scheduler に対して同じ CLI をサポートしますが、どちらのプラットフォームも自動ブートストラップされません。インストーラーはファイルを書き込みコマンドを出力しますが、`systemctl` や `schtasks` を実行することは決してありません。

**systemd ユーザータイマー** — `--platform systemd` は `ops/scheduler/systemd/co-newbiz-tick@.service` と `.timer` を `~/.config/systemd/user/` にレンダリングし、次を出力します:

```bash
systemctl --user daemon-reload
systemctl --user enable --now co-newbiz-tick@<env>.timer
```

タイマーは毎分発火します (`OnCalendar=*-*-* *:*:00`、`Persistent=false` — 逃した分はティック自身のキャッチアップポリシーで処理されます、§7)。これら 2 つのコマンドは自分で実行してください。インストーラーは決して実行しません。アンインストール: `--uninstall` は `systemctl --user disable --now co-newbiz-tick@<env>.timer` コマンドを出力し、共有テンプレートユニットを削除します (両方の環境インスタンスが停止します)。

**Windows Task Scheduler** — `--platform schtasks` は `ops/scheduler/schtasks/co-newbiz-tick.xml` からレンダリングされた XML と登録コマンドを出力します。インストーラーを実行しているマシンには何も書き込まれません:

```
schtasks /Create /TN "co-newbiz-<env>-tick" /XML "<path-to-saved-xml>" /F
```

Windows ホスト上のファイルに XML を保存し、そこでコマンドを実行します。タスクは毎分繰り返されます (`PT1M`、`StartWhenAvailable=true`)。Windows ホストでのアンインストール: `schtasks /Delete /TN "co-newbiz-<env>-tick" /F`。

同じ注入が systemd と schtasks の本番バリアントにも適用されます。インストーラーは `-e CO_NEWBIZ_SCHEDULER_ENV=prod` を `ExecStart` / `Arguments` 行に組み込むため、コンテナ自体に環境設定は不要です。

## 5. 検証

### 5.1 launchd 登録

```bash
launchctl print gui/$UID/local.co-newbiz.dev.tick
```

正常な出力には次の主要行が含まれます (正確な形式は macOS バージョンにより異なります):

```
local.co-newbiz.dev.tick => ...
	program = /Users/<you>/.bun/bin/bun
	arguments = (
		0: /Users/<you>/.bun/bin/bun
		1: scripts/co-newbiz/schedule-tick.ts
	)
	state = waiting
	run interval = 60000 milliseconds
	last exit code = 0 (no error)
```

`state = waiting` は発火間では正常です。発火後の `last exit code = 0` はティックがクリーンに実行されたことを意味します。`could not find service` は plist がブートストラップされていないことを意味します (§2 を再実行)。本番では `prod.tick` ラベルを使用してください。

### 5.2 ハートビート

毎回のティックは他の何よりも**前に** `schedule_heartbeat(env, last_tick_at)` をアップサートするため、その後の失敗があってもティックが発火したことが示されます (ADR-0189 決定 5)。3 分より古いハートビートは**高重大度**アラートです (設計 §6)。将来の管理画面のヘルスバナーも同じしきい値を使用します。

Dev (ホスト DB):

```bash
sqlite3 db/data/co-newbiz.sqlite "SELECT env, last_tick_at, CAST((strftime('%s','now') - strftime('%s', last_tick_at)) / 60 AS INTEGER) AS minutes_ago FROM schedule_heartbeat;"
```

正常: `dev` の行が 1 つ、`minutes_ago` は 0 または 1、毎分更新されます。

Prod (コンテナ内):

```bash
docker exec co-newbiz-web bun -e 'const { getDb } = await import("./db/client.ts"); console.log(getDb().query("SELECT env, last_tick_at FROM schedule_heartbeat").all())'
```

ディスパッチャーが何を判断するか確認するため、ティックを手動で実行します (分ごとに冪等 — 安全に実行できます):

```bash
CO_NEWBIZ_SCHEDULER_ENV=dev bun scripts/co-newbiz/schedule-tick.ts
```

JSON サマリー (`env`、`tickAt`、`dispatched`、`skippedMissed`、`invalid`) を出力して 0 で終了します。終了コード 2 は環境変数が欠けているか、スケジューラースキーマ (マイグレーション 0183) が適用されていないことを意味します。

### 5.3 ログ

| ファイル | 内容 |
|---|---|
| `~/Library/Logs/co-newbiz/<env>-tick.out.log` | ティックの JSON サマリー (1 分に 1 件) |
| `~/Library/Logs/co-newbiz/<env>-tick.err.log` | ティックの失敗: 環境拒否、DB/スキーマエラー、`docker exec` の失敗 (prod) |

便利な grep:

```bash
tail -20 ~/Library/Logs/co-newbiz/dev-tick.out.log
grep -c '"dispatched":\[\]' ~/Library/Logs/co-newbiz/dev-tick.out.log   # 何も発火しなかったティックの数
tail -20 ~/Library/Logs/co-newbiz/dev-tick.err.log
```

ティック自体はハンドラー処理を行わないため、err ログがクリーンでもジョブの成功は証明されません。実行結果は `job_run` (§9) を確認してください。

## 6. シード

`schedule_job` の行は**無効**で作成されます (オーナー判断 D3) — ジョブの有効化は別の意図的な管理操作です。シードは冪等です。既存の行は決して触れられないため、管理者が編集した cron や有効フラグが上書きされることはありません。

2 つの経路があり、どちらも登録されたすべてのハンドラーに対して同じレジストリ行を書き込みます:

**CLI (dev / オペレーター):**

```bash
CO_NEWBIZ_SCHEDULER_ENV=dev bun scripts/co-newbiz/schedule-seed.ts --dry-run   # プレビュー: 書き込みなし
CO_NEWBIZ_SCHEDULER_ENV=dev bun scripts/co-newbiz/schedule-seed.ts             # 欠けている行を挿入
```

出力は JSON です: `{"env":"dev","dryRun":false,"inserted":[...],"existing":[...],"note":"rows are created disabled"}`。特定のデータベースを対象にするには `--db-path <path>` を渡します。

**管理 API (prod / サーバー DB):** `POST /api/admin/schedule-jobs/seed` (管理者専用、本文 `{"dryRun": true}` は任意)。dry-run でない呼び出しはすべて監査されます (`schedule_job_seed`)。ジョブはその後 `/admin/schedule` ページ (または `PATCH /api/admin/schedule-jobs/[jobKey]`) から有効にします — シードエンドポイントがジョブを有効にすることは決してありません。

どの行が存在するかはハンドラーレジストリ (`scripts/co-newbiz/jobs/index.ts`) で決まります。11 個のハンドラーを登録します: `collect.dart` (平日 07:00)、`collect.ecos` (毎日 08:00)、`collect.kofia` (平日 18:45)、`collect.kosis` (月曜 09:00)、`collect.krx` (平日 18:30)、`collect.law` (毎日 06:00)、`gate_integrity.shadow_report` (月曜 08:00)、`notify.deliver` (毎分)、`notify.digest` (毎日 08:30)、`retention.cleanup` (毎日 03:00)、`watch.evaluate` (30 分ごと)。すべての時刻は KST です。新しいハンドラーを登録した後に再シードすると、既存の行に触れずに欠けている行を追加します。ジョブごとの目的と必要なキーは管理マニュアルのセクション 6.3 にあります。

**`collect.kofia` (ADR-0208 スライス 4)** - 平日 18:45 KST に KOFIA の格付別債券利回りを収集します。専用ハンドラーであり (`SOURCE_ADAPTERS` のエントリではないため、`fetch` / `md:sync` からは到達できません)、他のすべての行と同様に**無効**でシードされます。さらに環境スイッチ `CO_NEWBIZ_KOFIA_COLLECT=on` でゲートされます (dev ティックではリポジトリルートの `.env` から読み取ります。prod ティックではスイッチがコンテナ環境、つまり `.env.prod` にある必要があります)。スイッチがオフのまま行を有効にしても無害です — 各実行はネットワーク呼び出しなしで `skipped` (`kofia_collect_off`) で終了します。KOFIA の書面による確認後にのみ有効にしてください (ランブック `beta-series-collection.md`、"KOFIA grade yields")。スケジュール実行またはキャッチアップ実行はすでに保存されている日をスキップします。手動の今すぐ実行は最新日を再収集します (管理者による強制)。直近の実行は `sqlite3 db/data/co-newbiz.sqlite "SELECT started_at, status, \"trigger\", rows_written, detail_json FROM job_run WHERE job_key = 'collect.kofia' ORDER BY started_at DESC LIMIT 5;"` で確認します。

ジョブは行が**有効**なときのみスケジュールで発火します。手動の `run-job.ts` 呼び出しは無効なジョブでも実行します (`CO_NEWBIZ_SCHEDULER_ENV=dev bun scripts/co-newbiz/run-job.ts --job <job_key>`; actor のデフォルトは `operator:cli`) — 「無効」はティックが発火するのを止めるもので、ハードなオフスイッチではありません。

## 7. スリープ/ウェイクのキャッチアップ

LaunchAgent はホストがスリープしている間は発火しません。ウェイク後の最初のティックで、cron の分が 2 分より前に過ぎた発火は**逃した**と見なされ、各ジョブのキャッチアップポリシーが決めます (設計 §3.4、オーナー判断 D7):

| ジョブファミリー | ポリシー | スリープ後の動作 |
|---|---|---|
| `watch.evaluate` | スキップ | 逃した発火は実行なしで消費されます。次のスロットは最大 30 分後です |
| collect / retention / report | 1 回実行 | `trigger = 'catchup'` で 1 回のキャッチアップ実行。`gate_integrity.shadow_report` は逃した発火から 7 日以内のみ |

ウェイク後に確認する方法:

1. ウェイク後の最初のティックサマリーが何が起きたかを示します — `"trigger":"catchup"` の `dispatched` エントリと `skippedMissed` エントリ:

   ```bash
   tail -5 ~/Library/Logs/co-newbiz/dev-tick.out.log
   ```

2. または監査トレイルをクエリします:

   ```bash
   sqlite3 db/data/co-newbiz.sqlite "SELECT job_key, started_at, \"trigger\", status FROM job_run WHERE \"trigger\" = 'catchup' ORDER BY started_at DESC LIMIT 5;"
   ```

## 8. アンインストール

```bash
bun scripts/co-newbiz/scheduler-install.ts --env dev --uninstall
```

インストーラーはラベルに対して `launchctl bootout gui/$UID` を呼び出し (ベストエフォート。読み込まれていないラベルでもアンインストールは失敗しません)、**その環境の plist のみ**を削除します。他の LaunchAgent には決して触れません。必要なら先に `--dry-run` でプランをプレビューしてください。

これはその環境のグローバルなキルスイッチです。ティックなし → スケジュール実行も手動実行もなし → ハートビートは 3 分以内に古くなります。`schedule_job` の行、`job_run` 履歴、管理ページはそのままです。両方の環境が 1 つのホストに登録されている場合は、各環境を明示的にアンインストールしてください (`--env dev`、次に `--env prod`)。

systemd の場合: `--uninstall` は disable コマンドを出力し、共有テンプレートユニットを削除します。schtasks の場合: `--uninstall` は `schtasks /Delete` コマンドを出力します (Windows ホストで実行してください)。

## 9. トラブルシューティング

| 症状 | 考えられる原因 | 対応 |
|---|---|---|
| `launchctl print ... could not find service` | plist がブートストラップされていない、または削除された | インストーラーを再実行 (§2/§3)。`launchctl bootstrap` がラベルはすでに読み込まれていると報告する場合は、先に `--uninstall` |
| `last exit code` non-zero in `launchctl print` | ティックがクラッシュまたは拒否 | `<env>-tick.err.log` を読む。本番で `CO_NEWBIZ_SCHEDULER_ENV must be set` を伴う終了コード 2 = インストール済みエントリに `-e CO_NEWBIZ_SCHEDULER_ENV=prod` の exec フラグがない — `bun scripts/co-newbiz/scheduler-install.ts --env prod --print` で確認し、`--uninstall` して再インストール (§3) |
| Nothing in `out.log`, no new fires | launchd がまったく発火していない | plist が存在し `launchctl print` が `run interval = 60000` を示すことを確認する。ログアウト/ログインで LaunchAgent が再読み込みされる。`err.log` でスポーンエラーを確認する |
| Heartbeat `minutes_ago` > 3 | ティックが発火していない (高アラート、§6) | 上記の行を順に確認する。ハートビートはティックが実際に完了したときだけ進む |
| `bun: command not found` in `err.log` | bun が移動/削除された。plist の PATH はインストール時にキャプチャした bun ディレクトリを固定している | bun バイナリを再インストールし、`--uninstall` + ティック再インストールで PATH を再レンダリングする |
| Job rows stay idle, heartbeat fresh | ジョブはシードされたが有効でない (D3) | `/admin/schedule` から有効にする。`sqlite3 db/data/co-newbiz.sqlite "SELECT job_key, enabled, cron_expr FROM schedule_job;"` で検証する |
| A job fails or times out | ハンドラーエラー、タイムアウト、またはクラッシュ | `sqlite3 db/data/co-newbiz.sqlite "SELECT job_key, started_at, status, substr(COALESCE(error,''),1,200) FROM job_run WHERE env IS NOT NULL ORDER BY started_at DESC LIMIT 10;"` — `error` はスクラブされ (シークレット風のテキストは除去)、2 KB に切り詰められる。`status = 'timeout'` と `error = 'timeout_or_crash'` はプロセスが kill され、次のティックのスイープが行を閉じたことを意味する |
| Same job fails 3 times in a row | 再発する失敗 | 設計 §6 ではこれを高アラートとする。再有効化する前に原因 (認証情報、ネットワーク) を修正する。API キーが欠けている場合は実行が `failed` ではなく `credential_missing` で `skipped` 終了する |
| Prod: heartbeat stale, `docker exec` errors in `prod-tick.err.log` | コンテナがダウンまたは再起動中 | `docker ps` を実行し、`bun scripts/deploy-web.ts` で再デプロイする。ティックを無効にしない — コンテナダウン中の古いハートビートは設計されたアラート |

SRE の完全なアラートセット (ハートビート、ジョブ期限超過、3 回連続失敗) は設計 §6 に規定されています。「今すぐ実行」リクエストの経路 (エンキュー → 次のティックがクレーム) は Web プロセス内でジョブを実行することは決してありません (ADR-0019/ADR-0189)。

## 10. 関連

- `docs/runbooks/deployment.md` — デプロイパイプライン。§8 は prod ティックが実行される本番コンテナを説明し、§8 のポート公開プローブのサブセクションはこのインストーラーが登録する 2 つ目のジョブ (`--job port-probe`、ラベル `local.co-newbiz.prod.portprobe`) を説明しています
- `docs/runbooks/rag-host-scheduler.md` — ADR-0189 以前のホストレベルの RAG 鮮度ジョブ (このティックから独立)
- `docs/adr/0189-amend-adr-0019-launchd-and-docker-scheduler-model.md`、`docs/designs/2026-10-29-scheduled-jobs-design.md` — 決定 D1–D8 とインストーラー契約
- **承認済み設計、実装保留中** — `localization.drain` は単一の ADR-0189 分ティックの下で `schedule_job` ハンドラーとして登録されています (ADR-0237、`docs/designs/2026-12-19-multilingual-coverage-design.md`)。
