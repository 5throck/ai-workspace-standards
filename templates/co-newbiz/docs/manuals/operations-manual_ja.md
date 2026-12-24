---
lang: ja
counterpart: operations-manual.md
---

# 運用マニュアル — システムオペレーター

> **言語**: [English](operations-manual.md) · [한국어](operations-manual_ko.md) · **日本語**

**対象**: dba、sre、release-engineer、infra-automation-engineer(またはその人間の担当者)
**対象外**: アナリスト(`business-manual_ja.md` 参照)、管理者(`admin-manual_ja.md` 参照)

## このマニュアルが扱う内容

バッチ運用、バックアップ/復旧、インシデント対応、デプロイ/ロールバック — システムを稼働し続けるための常時運用リズムであり、システムが実行するビジネスプロセスとは別物です。

## 1. 運用リズム(ミーティング M7 準拠)

| 担当 | 周期 | タスク |
|---|---|---|
| dba | 毎日 | バックアップ成功の確認 |
| dba | 毎週 | 容量とクエリ性能のレビュー |
| dba | 毎月 | **復旧訓練** — 一度も復元したことのないバックアップは検証済みバックアップではない。初回訓練:稼働開始の 1 か月後。 |
| sre | 毎日 | 取得失敗のトリアージ |
| sre | 常時 | 通知パイプライン — (project, trigger_type) ペアごとに 24 時間クールダウン、ヒステリシスは RAG の 7 日ホールドと一致 |
| sre | インシデント発生時 | インシデント対応 + 事後分析 |
| security-engineer | 毎週/四半期 | `docs/security/security-baseline.md` 参照 *(Stage 4)* |

## 2. デプロイとロールバック

1. すべてのマイグレーションは書き込み時点で**可逆かどうかがタグ付け**される — 事後に推測しない。
2. マイグレーションの直前にバックアップを実行する。
3. 直後にヘルスチェックを実行する。
4. ロールバックはリリースサイクルごとに少なくとも 1 回、可逆タグ付きマイグレーションでリハーサルする。
5. **不可逆マイグレーションは出荷前に release-engineer と dba の共同署名が必要** — 既定のレビューより意図的に高い基準です。

## 3. バッチ運用

予約処理は OS レベルで実行され、**インプロセスタイマーではない** — インプロセスタイマーはアプリとともに死に、予約監視の目的そのものを損なう。環境ごとに 1 つの OS エントリ(macOS では launchd LaunchAgent。systemd と Task Scheduler の変種は文書化されているが自動インストールはされない)が毎分スケジューラーティックを発火する(ADR-0189)。ティックは `schedule_job` 行(有効フラグと cron。`/admin/schedule` で編集)を読み、期限が来た各ジョブを開始する。インストールと検証は `docs/runbooks/scheduler.md`、ジョブ一覧は[管理者マニュアル](admin-manual_ja.md) 6.3 節にある。

パイプライン:`collect.*` ジョブが外部データを取得し(キャッシュファースト)、`watch.evaluate` ジョブが影響検出、自動再実行、RAG 再評価、通知を行い、`notify.deliver` と `notify.digest` が通知を送信する。`job_run` はこのパイプラインの運用監査証跡であり、予約実行が発火していないように見えるときは最初に確認する。

手動の代替:`bun scripts/co-newbiz/newbiz.ts watch:run` はティック外で監視サイクルを 1 回手動実行する。単発の確認に使い、スケジュールの代わりには使わない。

### 3.1 委員会の会議エンジン(`CO_NEWBIZ_COMMITTEE_ENGINE`)

委員会の事前検討エンジンは新しいセッションごとに選ばれる(ADR-0204)。2026-11-21 のオーナー決定以降、ターン方式の対話会議が既定です。

| 設定 | 新しいセッションへの効果 |
|---|---|
| 未設定または空(既定) | `turns` — ターン方式の対話会議 |
| `CO_NEWBIZ_COMMITTEE_ENGINE=turns` | 既定と同じ(明示的に指定) |
| `CO_NEWBIZ_COMMITTEE_ENGINE=rounds` | オプトアウト — 以前のラウンド方式(各席がラウンドごとに意見書を 1 通) |
| その他の値 | 会議招集がエラーで拒否される。値は強制変換されない |

- **オプトアウト**:サーバー環境に `CO_NEWBIZ_COMMITTEE_ENGINE=rounds` を設定し(`.env.sample` 参照)、再起動します。CLI では `scripts/co-newbiz/committee-deliberation.ts` に `--engine rounds` を渡します。明示的なフラグは環境変数より優先されます。
- **既存のセッション**はセッションメタに保存されたエンジンを維持します。変数を変えても既に招集されたセッションは移行せず、行も書き換えられません。
- **黙ったフォールバックなし**:LLM 障害は会議招集を停止します。`rounds` に落ちることはありません。LLM プロバイダーが未設定の場合、招集は `llm_required` で拒否されます。
- **ロールバック**:上記のように `rounds` を設定します。既に書き込まれたターン行は履歴として読めます。

### 3.2 外部データソースのキー

アプリ内収集と予約コレクターは、サーバー起動時にリポジトリ直下の `.env` からキー(`DART_API_KEY`、`KRX_API_KEY`、`ECOS_API_KEY`、`LAW_API_OC`、`KOSIS_API_KEY`、`DATA_GO_KR_API_KEY`)を読み込みます。変更後はサーバーを再起動してください。キーがない場合、アプリ内収集は `503 <source>_api_key_missing` を返し、予約ジョブは `credential_missing` でスキップします。キーがあってもソースがアカウントやデータセットを承認していなければ失敗することがあります。ソース別の申請手順、承認の注意、data.go.kr データセットレジストリは[管理者マニュアル](admin-manual_ja.md) 6 節にあります。

S1 検索はさらに、管理コンソールの `/admin/source-domains` で管理される信頼できるソースドメインレジストリを使います(環境変数キーではありません)。マイグレーション `0223` が `s1_source_domain` テーブルを作成し 101 件をシードします。管理者の変更はサーバー再起動なしで次回検索から反映され、レジストリはヒントのみで除外フィルターではありません。[管理者マニュアル](admin-manual_ja.md) 6.4 節を参照してください。

### 3.3 モンテカルロエンジンの GPU アクセラレーション(`CO_NEWBIZ_SIM_GPU`)

S8 のモンテカルロエンジン(`python/sim_engine`)は常に CPU(numpy)で動作します。GPU は任意で、大きなシミュレーションでのみ価値があります:エンジンは `iterations x cases` が **200,000**(`GPU_WORK_THRESHOLD`)に達したときのみ GPU を使い、それ未満では転送オーバーヘッドのため GPU ホストでも CPU の方が速い。そのため GPU が報われるのは `bc.iterations` を既定より大幅に上げたときだけです。

**セットアップは自動です。** `bun run setup:python`(`scripts/co-newbiz/setup-python-env.ts`)がリポジトリ直下の `.venv` を作成・更新し、`python/requirements.txt` をインストールし、アクセラレータを検出して対応する `python/requirements-gpu-<cuda|mps|rocm|xpu>.txt` をインストールします。アプリの `bun run dev` は開始時にまずこれを実行します(`predev`、ソフトモード:失敗しても開発サーバーをブロックせず、失敗した試行は 6 時間再試行しない)。変更がなければ Python を 1 回起動するだけの空操作です(`.venv/.co-newbiz-setup.json` のスタンプが要件ファイル、アクセラレータ、インタープリターをハッシュ化)。`sudo` は決して使わず、すべて `.venv` 内に収まります。

| ホストで検出 | アクセラレータ |
|---|---|
| Apple Silicon の macOS | `mps`(float32 のみ) |
| PATH 上の `nvidia-smi`(Linux/Windows) | `cuda` |
| Intel `xpu-smi` / `sycl-ls` / `ONEAPI_ROOT`(Linux/Windows) | `xpu` |
| PATH 上の `rocminfo` / `rocm-smi`(Linux) | `rocm` |
| 上記いずれもなし | CPU のみ |

優先順位はエンジン自身の順序:cuda、mps、xpu、rocm です。

- **強制または無効化**:`bun run setup:python --gpu=cuda|mps|rocm|xpu` は 1 つを強制し、`--gpu=none` は CPU パッケージのみをインストールします。`.env` に `CO_NEWBIZ_SIM_GPU=auto|none|cuda|mps|rocm|xpu` を設定すると選択が永続化します(フラグが変数より優先)。アクセラレータを切り替えるとインストール済みの torch ビルドが置き換わります。この変数は**インストールされる**ものだけを選び、実行時のデバイスを強制しません。エンジンはジョブごとに選択し(ジョブ仕様の `device`、および 200,000 超のときのみ GPU)、`none` や未設定の変数が、既に GPU 付き torch があるホストの GPU ジョブを阻むことはありません。
- **プレビュー/検証**:`--dry-run` は計画を出力し何も変えません。`--check` は何も変えず、選択したアクセラレータが `.venv` の torch で使えない場合に終了コード 1 を返し、最後にエンジン自身のプローブ(`python -m sim_engine --device-info`)を表示します。
- **設定ミスの警告**:`CO_NEWBIZ_SIM_GPU` が GPU を要求したのに torch がなくエンジンが CPU と報告した場合、サーバーは `bun run setup:python` を指す警告を 1 回ログに残します。
- **Docker**:本番イメージは既定で CPU 専用で Python を含みません。ビルド引数 `SIM_GPU`(既定 `none`、`cpu`、`cuda`、`rocm`、`xpu`)がエンジンレイヤーを追加します:`docker build -f docker/Dockerfile --build-arg SIM_GPU=cuda -t co-newbiz-web:cuda .`。GPU 変種は別イメージで、実行時に GPU を渡す必要があります。

### 3.4 予約ジョブ:日次チェック

スケジューラーティックは 11 個のジョブ(データ収集、通知、保持、監視評価)を実行します。ジョブ一覧、既定スケジュール、各ジョブに必要なキー、有効化手順は[管理者マニュアル](admin-manual_ja.md) 6.3 節にあります。OS 登録、ハートビート、障害トリアージは `docs/runbooks/scheduler.md` にあります。

`/admin/schedule` で毎日一度、次を確認します(リズム表の sre 取得失敗トリアージも同じ範囲をカバーします):

1. **バナー `The scheduler is not firing`。** ハートビートが 3 分より古いことを意味します。`docs/runbooks/scheduler.md` 9 節を順に確認します。本番ではティックが `co-newbiz-web` コンテナ内で動くため、コンテナ停止もここに現れます。
2. **失敗・タイムアウトした実行。** `N consecutive failures` と `Overdue` のチップを探し、そのジョブの `History` を開きます。3 回連続の失敗は高アラートです。
3. **スキップされた実行。** `Skipped` は常に障害とは限りません。理由は画面ではなく `job_run.detail_json` にあります:
   - `credential_missing`:そのジョブのソースキーがサーバーにありません。`.env` に設定し(キー一覧は管理者マニュアル 6.1 節)、再起動します。
   - `kofia_collect_off`:スイッチ `CO_NEWBIZ_KOFIA_COLLECT` が `on` ではありません。KOFIA が書面で自動収集を許可すると確認するまで `collect.kofia` の意図された既定値です。スキップを消すためにオンにしないでください。
   - 通知詳細(ジョブ実行ではない)の配信行に `skipped: channel_unconfigured` とある場合、そのチャネルの SMTP ホストまたは Webhook URL が未設定です。
4. **最近の非成功実行**、1 クエリで:

   ```bash
   sqlite3 db/data/co-newbiz.sqlite "SELECT job_key, started_at, status, substr(COALESCE(error,''),1,120) FROM job_run WHERE env IS NOT NULL AND status <> 'success' ORDER BY started_at DESC LIMIT 20;"
   ```

**承認済み設計、実装保留中** — 多言語カバレッジ設計(ADR-0237、`docs/designs/2026-12-19-multilingual-coverage-design.md`)は、単一の ADR-0189 分ティックの下で `localization.drain` を `schedule_job` ハンドラーとして登録します(開発では無効でシード)。まだ実装されていません。

### 3.5 デモデータのクリーンアップ

`scripts/co-newbiz/cleanup-demo-data.ts`(v1.0.0)はライブデータベースから S1〜S12 デモチェーン(`demo-s1-s12-*`)を削除します。リポジトリ直下で実行します:

```bash
bun scripts/co-newbiz/cleanup-demo-data.ts [--db-path <path>] [--apply] [--backup-dir <dir>] [--json]
```

- **既定はドライラン。** `--apply` なしでは CLI はデータベースを読み取り専用で開き、テーブル別の計画を出力します。`--apply` はトゥームストーン、削除、監査行の挿入を**1 トランザクション**で実行します。
- **先にバックアップ。** 適用前にバックアップを取ります(通常のバックアップ時期は `docs/runbooks/backup-restore.md` §2)。`--backup-dir <dir>` を指定すると、適用前にそのディレクトリへ `sqlite3 .backup` スナップショットを作成します。指定しない場合はバックアップの存在確認を促すメッセージを出力します。`--db-path <path>` は既定以外のデータベースを対象にします。
- **安全のための拒否。** 対象データベースに期待する正確な `demo-s1-s12-*` 識別子が含まれない場合、スクリプトは実行を拒否します。
- **変更内容。** `md_project` の `demo-s1-s12-project` をトゥームストーン化し(`deleted_at`、`deleted_by`、`delete_reason` を設定し、機会・会社リンクを切り離す)、可変のデモ行(機会、業界、分析・バージョン、会社と派生行)を削除します。2026-12-15 のライブ実行では 50 テーブルにわたり 502 行が削除されました。追記専用テーブル(`audit_log`、`gate_decision`、`gate_decision_snapshot`、`gate_brief_record`、`gate_decision_s1_reference`、`condition_precedent`、`s5_plan_pin`)とそれらが参照する行は保持されます。
- **検証と冪等性。** コミット前に `PRAGMA foreign_key_check` が空であることを確認し、違反があればロールバックします。監査行 `demo_cleanup` を 1 行書き込みます。2 回目の実行では変更対象がなく、追加の監査行なしで空操作として終了します。
- **ライブクリーンアップの記録。** ライブクリーンアップは 2026-12-15 に sqlite バックアップ `db/backups/co-newbiz.sqlite.2026-12-15T10-07-27-977Z.bak` とともに実行されました。`[시연] 발전소 OT 보안` 業界は意図的に残されました。バックアップからの復旧はバックアップ・復元ランブック(`docs/runbooks/backup-restore.md`)に従います。
- **シード CLI ガード。** v1.17.3 以降、`scripts/co-newbiz/seed-s1-s12-demo.ts` の CLI は `--db-path <path>` または `--allow-live` を渡さない限り既定のライブデータベースへのシードを拒否します。ライブラリ関数は変わりません。

**トレーニングシナリオの所有権台帳スライス実装済み(ショーケースのみ)** — `/admin/training` は、専用トレーニングプロファイル・データベース(`CO_NEWBIZ_DEPLOYMENT_PROFILE=training`)上で所有権台帳エンジン(ADR-0238、`docs/designs/2026-12-19-training-demo-scenarios-design.md`)を通じてショーケースシナリオ `bf-s1-s12` と `gf-s1-s12` を適用・削除・リセットします。標準/本番インスタンスはトレーニング操作を拒否します。削除はすべてのテキスト列を走査せず台帳所有行を対象とし、アクセス行を先に失効させ、不変行は保持します。上記の CLI コマンドは引き続き非トレーニングの開発データベース向け手動クリーンアップツールを説明しています。トレーニングプロファイルはスケジューラーティック・ジョブを抑止し(`training_profile_skipped`)、外部連携をフェイルクローズ(`training_blocked`)し、起動時は設定済み環境変数名のみを警告します。一部の間接的な低レベル経路では、キーを空にした手動隔離が引き続き多層防御として推奨されます。練習用チェックポイントシナリオ、ローカライズされたシナリオ内容/日本語ランタイム、wiki トレーニング投影、「Seeded」バッジ/適用管理者監査行為者の書き換えは保留中です。ランブック:[`docs/runbooks/training-environment.md`](../runbooks/training-environment.md)、セットアップ/ガイドライン:[`docs/training/`](../training/README.md)。

### 3.6 読み取り専用 S8 レビュー自動化

S8 レビューツールキットはオペレーターとレビュアー向けの読み取り専用意思決定支援です。各コマンドは SQLite データベースを読み取り専用で開き(DB を読む場合)、仮定・採用・ゲート判定・決済を書き込みません。リポジトリ直下で実行します:

| コマンド | 報告内容 |
|---|---|
| `bun scripts/co-newbiz/s8-compare.ts --project <id> --growth 0.094,0.128,0.179` | 決定的な NPV/IRR/割引回収期間、税、運転資本の行。`--sensitivity` は p05 を分解(成長分散と為替)、`--breakeven` は p05=0 のしきい値、`--reconcile` は保存済みシナリオ行と現在の入力を比較、`--iterations N` は同じシードで別のサンプルサイズを再確認。 |
| `bun scripts/co-newbiz/s5-staffing-check.ts --project <id>`(または `--opportunity <id>`) | 人員計画監査:給与・付帯費用・出処の欠落、価格未設定の人員、人員減少、重複ラベル、手作業人件費の重複。 |
| `bun scripts/co-newbiz/gate-precheck.ts --project <id> --gate <gate>` | ハードブロッカー、必要な人の確認事項、未評価のキルクライテリア、欠落バリデーター、未クローズの免除不可項目、WACC 状態。`--actor` を省略するとアクティブなプロジェクトメンバーを自動選択。 |
| `bun scripts/co-newbiz/wacc-tax-check.ts --project <id>` | WACC/ハードル確定、CAPM 構成要素の再導出差異、韓国法定税率区分の一致、WACC 税のシールド率。 |
| `bun scripts/co-newbiz/staleness-report.ts --project <id>` | S2 エントリー市場チェーンのハッシュ・ミラー整合、S5 固定参照の古さ、S8 シナリオ再計算の整合。 |
| `bun scripts/co-newbiz/execution-brief.ts --project <id>` | 読み取り専用プロジェクトスナップショットから明示的にマークされた実行ブリーフ草案。 |

監査で問題が見つかるとコマンドは非ゼロで終了します。出力は報告であり、自動修正ではありません。ゲート決定、採用、仮定変更は人が記録します。入力とシードが同一なら同じパーセンタイルが再現されるため、結果を引用するときはシードと反復回数を添えてください。

### 3.7 監査ログチェーンの検証

`audit_log` ハッシュチェーン(マイグレーション 0235、ADR-0240)は読み取り専用スクリプトで検証します。データベースを `{ readonly: true }` で開き、書き込みや作成は行いません:

```bash
bun scripts/co-newbiz/verify-audit-chain.ts [--db-path <path>] [--json] [--require-hmac]
```

- 既定の DB パス: `CO_NEWBIZ_DB_PATH` または `db/data/co-newbiz.sqlite`。
- 終了コード: `0` 検証済み(キーなしチェーンは情報メッセージを出力); `1` 整合性/改ざん/欠番/ヘッド/レガシー件数の失敗; `2` 使用方法/設定/キー/スキーマエラー(マイグレーション 0235 のスキーマ欠如や参照された HMAC キー ID の欠如を含む)。
- 出力にはレガシープレフィックス件数、チェーン行数、最初/最後の seq、ヘッドハッシュ、キーなし行数、不一致リストが含まれます。`--json` は 1 つの JSON オブジェクトを出力し、検証済み `head_hash`(`last_seq` + `last_hash`)をオフホストのログ/WORM ストアへコピーして外部アンカーにできます。自動 SIEM/WORM エクスポートは未実装です。
- **末尾切り捨てと外部アンカー**: ソフトウェア検証だけでは、`audit_log_chain_head` を整合的に書き直してチェーン末尾を削除したことを検出できません。`verify-audit-chain.ts --json` の `head_seq`/`head_hash` を定期的にオフホストへ保管しておくことで、後からの切り捨てを比較で検出できます。
- **HMAC キーの設定/ローテーション**: 本番では `CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY`(単一キー、既定 ID `k1`。`CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY_ID` で名前指定)を設定します。ローテーション時は `CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS` に旧・新シークレットを併記し(`{"k1":"<old>","k2":"<new>"}`)、新しい書き込みに `CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY_ID=k2` を使い、同じマップ全体で検証することで旧 `k1` 行も検証できます。不正または部分的な HMAC 設定はフェイルクローズします(append エラー、検証は終了 2)。キーが全くない場合は 1 回の警告付きでキーなし SHA-256 にフォールバックするため、本番ではキーを設定し `--require-hmac` で検証することを推奨します(キーなし行がある、またはキー未設定なら終了 2)。0235 以前の行は NULL のままで、件数によるレガシープレフィックス検証のみ行われます。

## 4. アクセス制御(オペレーター向け)

人が実行する CLI も実際の `project_member` コンテキストに解決されます(オペレーターアカウント、または監査される `--as-user` フラグ) — **need-to-know からの信頼されたオペレーター免除は存在しません**(ミーティング M7-1 D-M7-1... / M7 D-M7-1)。ローカル CLI アクセスをバイパスとして扱わないでください。

### 使い捨てアカウントでアカウントロックを検証する(T-20261208-012)

ロックアウトは**カウンターと監査マーカーであり、強制ロックではない**。5 回連続で誤ったパスワードを入力すると、アカウント行に `failed_attempts = 5` と 30 分の `locked_until` が記録され、監査ログには 5 回目の `login_failed` 行に**加えて** `account_locked` 行が 1 行増えます。認証経路は `locked_until` を読みません:ウィンドウ内でも正しいパスワードは認証に成功しカウンターをクリアします(`failed_attempts = 0`、`locked_until = NULL`、`status = 'active'`)。これが DoS 耐性です — ユーザー ID だけを知る攻撃者がカウンターを消費して所有者のサービスを妨害することはできません — そしてログインルートが 423 やロック解除時刻を返さない理由でもあります。

実際のアカウントをしきい値まで追い込まないでください。使い捨てアカウントで検証します:

1. **作成**は既知の使い捨てパスワードで行います(管理者セッションが必要。応答はパスワードを一度返します):

   ```bash
   BASE=http://127.0.0.1:7749          # または https://newbiz.example.org
   ADMIN_TOKEN=<管理者セッショントークン>
   PW=$(openssl rand -hex 16)

   curl -sS -X POST "$BASE/api/admin/users" \
     -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' \
     -d "{\"user_id\":\"lockout-probe\",\"display_name\":\"Lockout probe\",\"role\":\"viewer\",\"password\":\"$PW\"}"
   ```

   アカウントは `active` で作成され(1 回の呼び出しで `createUser` + `approveUser`)、`must_change_password = 1` です。

2. **誤ったパスワードを 5 回**同じクライアントから送ります:

   ```bash
   for i in 1 2 3 4 5; do
     curl -sS -o /dev/null -w "%{http_code}\n" -X POST "$BASE/api/auth/login" \
       -H 'Content-Type: application/json' \
       -d '{"userId":"lockout-probe","password":"wrong-password"}'
   done
   ```

   **401 が 5 回**、すべて同じ本文を期待します — `{"data":null,...,"error":{"code":"invalid_credentials","message":"Invalid credentials."}}`。423 もロックメッセージも解除時刻もありません。(5 回は呼び出し元識別子あたり 15 分に 10 回失敗というログインスロットルの下です。オリジンに直接つながるすべての呼び出し元は `untrusted-direct` バケットを共有するため、そのバケットが既に上限に近いと 5 回目の前に 429 が返ることがあります — 15 分のウィンドウが経過するのを待つか、エッジ経由で実行してください。)

3. **監査証跡を読む**(管理者 API。`action` は前方一致、`actor` は正確なユーザー ID):

   ```bash
   curl -sS "$BASE/api/admin/audit-log?action=account_locked&actor=lockout-probe" -H "Authorization: Bearer $ADMIN_TOKEN"
   curl -sS "$BASE/api/admin/audit-log?action=login_failed&actor=lockout-probe&limit=20" -H "Authorization: Bearer $ADMIN_TOKEN"
   ```

   `account_locked` 行が**ちょうど 1 行**、`login_failed` 行が**5 行**を期待します。行のアクターは `(anonymous)` で、試行された id は `attempted_user_id` と `target` にあります。`?actor=` フィルターは引き続き該当行を返します(`actor_user_id` または `attempted_user_id` と一致)。

4. **カウンター自体を読む**(API は公開しない。コンテナ内での読み取り専用クエリ):

   ```bash
   docker exec co-newbiz-web bun -e 'import { Database } from "bun:sqlite"; const db = new Database("/repo/db/data/co-newbiz.sqlite", { readonly: true }); console.log(JSON.stringify(db.query("SELECT user_id, failed_attempts, locked_until, status FROM app_user WHERE user_id=?").get("lockout-probe")));'
   ```

   `failed_attempts: 5` と約 30 分先の `locked_until` を期待します。

5. **ウィンドウが強制されないことを証明**:ウィンドウ内で正しい使い捨てパスワードでログインします。

   ```bash
   curl -sS -i -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
     -d "{\"userId\":\"lockout-probe\",\"password\":\"$PW\"}" | head -1
   ```

   `200` を期待します(本文には強制変更フローの `mustChangePassword: true` がありますがロックではありません)。手順 4 を再実行すると `failed_attempts` は `0`、`locked_until` は `NULL` になり、監査ログにはセッション発行による `login` 行があります。

6. **アカウントを削除**(記録済み履歴が削除を妨げる場合は無効化):

   ```bash
   curl -sS -X PUT "$BASE/api/admin/users/lockout-probe" \
     -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' -d '{"action":"delete"}'
   ```

   `account_delete` が監査されます。検証アカウントの `login_failed`/`account_locked` 行は残ります — `audit_log.actor_user_id` は FK のないテキストです — これが意図されたフォレンジック証跡です。

テスト専用のしきい値スイッチは意図的に存在しません:しきい値を下げることはもう 1 つの本番認証面になるからです。この境界付き手順は実際のしきい値に到達し、終了後に使い捨てアカウントを削除します。

## 5. インシデント対応

1. sre がトリアージし重大度を分類します。
2. インシデントが MNPI フラグ付きプロジェクトに及ぶ場合、`data_access_log` と `insider_list` の記録は付随情報ではなくインシデント記録の一部です。
3. 事後分析はすべての本番インシデントに必須で、運用固有のポストモーテムとともにガバナンス KPI セット(該当する場合は rework rate)に投入されます。

## 6. 関連

- `docs/governance/governance-operations.md` — *ビジネス*ガバナンス運用(コンプライアンス、免除)。本書の*システム*運用とは別物です。
- `docs/security/security-baseline.md` *(Stage 4)*。
- [`mcp-admin-guide_ja.md`](mcp-admin-guide_ja.md) — MCP パッケージリリースと 90 日ごとの `NPM_TOKEN` ローテーション。

- **トレーニング環境運用** — 専用トレーニングインスタンスのライフサイクルと管理手順は [トレーニングインスタンスマニュアル](training-instance-manual_ja.md) にあります。

## 7. 関連画面

- `/flows` — ステージフロー可視化とドライラン レーン(ADR-0183)。
- UI 言語切替 — クッキーベースのロケール交渉による ko/en メッセージカタログ(ADR-0184)。
- `/wiki` — ユーザーマニュアル wiki のアプリ内ビューア。
