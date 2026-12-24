---
lang: ja
counterpart: deployment.md
---

# 運用手順書 — デプロイとリリース

**担当**: release-engineer、platform-lead
**根拠設計**: ADR-0014、`docs/security/security-baseline.md` §2 (デプロイ前ゲート)
**状態**: カットオーバー後 (ADR-0069/0070、フェーズ 5/6、2026-08-26)。今日実際に存在する構成 — `app/web-next/` (Next.js。`/api/**` の REST API と Web UI の両方を提供します) と `mcp/co-newbiz/` (stdio MCP サーバー) を対象とします。`app/server/` (Hono) と旧 `app/web/` (Vite SPA) はフェーズ 6 で廃止しました — 移行記録は `docs/designs/2026-08-25-web-stack-migration-nextjs-prisma_ko.md` を参照してください。2026-09-21 時点で、本番は運用担当者ワークステーション上の Docker コンテナとして動作し (§9)、開発はホスト上の直接プロセスとして動作します (§2–§4)。

## 1. デプロイ前ゲート (`docs/security/security-baseline.md` §2)

リリースのたびに例外なく実行します:

1. **シークレット/依存関係スキャン**: `gitleaks detect -v --source .` — リーク 0 件が必須です。週次のケイデンスでもこれを実施していますが、週次スキャンを最近実行したからといってリリースで省略することはありません。
2. **テストスイート**: `bun test` — 失敗 0 件が必須です。
3. **監査ゲート**: `bun scripts/audit.ts` — エラー 0 件が必須です (警告は確認しますが、必ずしもブロックしません)。
4. **脅威モデルの最新性確認**: 今回のリリースが信頼境界に触れる場合 (新しい API エンドポイント、新しい MCP ツール、新しい認証経路)、`docs/security/security-model.md` §2 の STRIDE マトリクスと §8 の検証状態表が今も正確であることを確認し、後追いの別 PR ではなく同じ PR で更新します。
5. **リリース前 DB チェック (条件付き)**: リリースにガードまたはプリフック付きのマイグレーションが含まれる場合、`bun run db:prerelease-check --db <path> --source backup-copy|live` を実行します (設計 `docs/designs/2026-12-09-prerelease-db-checks-design.md` D3/D6)。このチェックは読み取り専用です: 指定されたデータベースファイルとそのサイドカーをプライベートな一時ディレクトリにコピーし、コピーのみを開きます。`--source` と `--db` は両方とも必須です。保留中のマイグレーションを判定できるよう `--expect-target <NNNN>` (今回のリリースが追加する最大のマイグレーション番号) を付けます。まず最新のバックアップコピーに対して (`--source backup-copy`)、カットオーバー直前にライブデータベースに対して (`--source live`。この実行にはユーザーの明示的な承認が必要で、PR に記録します) 実行します。集計 JSON を PR に貼り付けます — 集計値のみで、行 ID は決して載せません。終了コード: `0` は go、`1` は hold、`2` は実行不能 (証拠がないことは合格ではありません)、`64` は引数が不正です。`ship_0204: go` のとき、または指摘された項目について記録された人間の承認決定があるときだけ出荷します。デプロイスクリプトでこのステップを強制するには、JSON をファイルに保存し `bun scripts/deploy-web.ts --require-prerelease-evidence <file>` に渡します (セクション 8 の「オプトイン証拠ゲート」を参照)。

   **静穏な WAL データベースには `-shm` がない。** クリーンに停止したコンテナは先行書き込みログをチェックポイントし、`-shm` 調整ファイルを削除します。そのため運用担当者がコピーするデータベースはサイドカーなしの WAL モードファイルとなり、SQLite でそのようなコピーを読み取り専用オープンすると `SQLITE_CANTOPEN` で失敗します。`prerelease-db-check.ts` 1.2.0 以降、チェッカーはこれを自ら処理します。`--verified-standalone-backup` のときだけでなく、あらゆる source モードで、自身の**使い捨てコピー**上で調整ファイルを初期化します (短い書き込み可能オープンの後、読み取り専用チェックの前にクローズ)。指定したソースファイル、そのサイドカー、そのバイト列は一切変更されません — チェッカーはコピー前後でソースのデバイス、inode、サイズ、タイムスタンプ、SHA-256 を比較し、何かが動いていれば fail-closed します。1.2.0 より前は `--source live` と `--source backup-copy` の両方がこの影響を受け、運用担当者がコピー上のサイドカーを手動で初期化する必要がありました (2026-12-12 の本番デプロイ)。`--verified-standalone-backup` はより厳しい意味を維持します: 空でないソース WAL も拒否します。

## 2. ビルド (開発/直接プロセス)

```bash
cd app/web-next && bun install && bun run build
```

Next.js 自身のビルドが `/api/**` (Route Handlers) と App Router ページの両方を単一プロセスから提供します — 別途の静的配信ステップや dist ディレクトリの存在チェックは不要です (それは `app/server/index.ts` の Hono 時代の仕組みで、フェーズ 6 で廃止しました)。

## 3. データベース

0. **リリース前 DB チェック** - セクション 1 ステップ 5 が該当する場合、下記のバックアップより先に実行します。これにより、保留になったリリースはマイグレーションが走る前に停止します。クリーンに停止したコンテナは **`-shm` サイドカーを持たない** WAL モードデータベースを残しますが、スクリプト 1.2.0 以降、チェッカーは自身の使い捨てコピー上で SQLite の調整ファイルを初期化するため、`--source live` と `--source backup-copy` はどちらも手動配置のサイドカーなしでその形状で動作し、指定したソースは決して変更されません (コピー前後でソースのフィンガープリントを比較します)。
1. **マイグレーション直前にバックアップする** (`docs/runbooks/backup-restore.md` §2-3) — これはリリースのロールバック計画であり、時間に追われて省略されうる別個のステップではありません。
2. `bun scripts/co-newbiz/newbiz.ts db:migrate` — 保留中の `db/migrations/*.sql` をファイル名順に適用します。
3. 今回のリリースの新しいマイグレーションがすべて `@reversible: true|false` でタグ付けされていることを確認します (`db-migration-governance`) — 不可逆のものは release-engineer と dba の共同承認が必要で、このステップの後ではなく前に取得します。

**リリースノート — マイグレーション 0221–0223。** マイグレーション `0221` (`market_sizing_analysis.extra_search_queries` を追加)、`0222` (`llm_call_log.detail_json` とその purpose インデックスを追加)、`0223` (`s1_source_domain` を作成し 101 行のソースドメイン seed を投入) は追加的かつ可逆です。マイグレーション実行以外の追加デプロイ手順は不要です: マイグレーション後、`s1_source_domain` テーブルが存在することを確認し、マイグレーション `0223` 適用後は期待どおり 101 行の seed 行が入っていること (`SELECT COUNT(*) FROM s1_source_domain;`) を確認します。管理コンソール (`/admin/source-domains`) で行ったソースドメイン編集は、再デプロイなしで次回の検索時に実行時反映されます。

### マイグレーション先、コード後 (コンテナリリース)

`bun scripts/deploy-web.ts` は順序を保証できません。イメージをビルド (またはプル) してから `docker compose up -d` を実行し、コンテナ自身の起動が保留中のマイグレーションを適用するためです。新しいコードがトラフィックを処理する**前に**マイグレーションする必要があるリリースでは、本番ホストで次のシーケンスをこの順序で実行します:

```bash
# 1. Stop the writers: nothing writes to the volume database afterwards
docker compose stop web

# 2. Rollback artifact: the quiescent database AND its sidecars.
#    --entrypoint sh keeps the service entrypoint (and its own backup) out of
#    this one-off container, so exactly one artifact is produced.
ts=$(date +%Y%m%d-%H%M%S)
docker compose run --rm --no-deps --entrypoint sh -w /repo web -c "
  cp /repo/db/data/co-newbiz.sqlite /backups/pre-deploy-$ts.db
  cp /repo/db/data/co-newbiz.sqlite-wal /backups/pre-deploy-$ts.db-wal 2>/dev/null
  cp /repo/db/data/co-newbiz.sqlite-shm /backups/pre-deploy-$ts.db-shm 2>/dev/null
  exit 0"

# 3. Pre-release check on the backup, then on a copy of the live database
bun run db:prerelease-check --db backups/pre-deploy-$ts.db --source backup-copy --expect-target <NNNN> > <backup-report.json>
bun run db:prerelease-check --db db/data/co-newbiz.sqlite --source live --expect-target <NNNN> > <live-report.json>

# 4. Apply the migrations with the NEW image, in a one-off container
CO_NEWBIZ_REVISION=$(git rev-parse HEAD) docker compose build web
docker compose run --rm --no-deps -w /repo web bun scripts/co-newbiz/newbiz.ts db:migrate

# 5. Verify with read-only queries before the new code serves
#    (new tables/indexes present, PRAGMA integrity_check, expected row counts)

# 6. Deploy the code and let the health gate decide
bun scripts/deploy-web.ts --build --require-prerelease-evidence <live-report.json>
curl -s http://127.0.0.1:7749/api/health
```

ステップ 4 の `-w /repo` は必須です。サービス自身の作業ディレクトリは `/repo/app/web-next` で、マイグレーション CLI と `db/migrations` はリポジトリルートにあるためです。ステップ 4 には新しいイメージが存在する必要があり、それがビルドがマイグレーションより先に来る理由です。ステップ 6 の `--build` はキャッシュから同じタグを再ビルドします。ステップ 4 のコンテナはサービスのエントリポイントを実行するため、マイグレーション前に独自の `backups/pre-deploy-<stamp>.db` も作成します — そのコピーもマイグレーション前ですが、リリース記録に記載する成果物はステップ 2 のファイルです。

警告が 2 つあります。どちらも 2026-12-12 のデプロイから得たものです:

- **新コンテナのエントリポイントによるバックアップはロールバック成果物ではありません。** `docker/entrypoint.sh` はコンテナ起動時にデータベースをコピーしますが、このシーケンスではステップ 4 の後に起動するため、そのコピーはすでにマイグレーション済みです。それをリストアすると旧コードに新しいスキーマを渡すことになります。ロールバック成果物はステップ 2 のコピーです。マイグレーション後に取得した `backups/pre-deploy-<stamp>.db` ファイルをマイグレーション前のものと説明してはなりません。
- **コードのロールバックには再ビルドが必要になる場合があります。** 成功時 `deploy-web.ts` は置き換えられたイメージ世代を整理します (実行中のものと 1 つ前を保持)。同じタグをローカルで `--build` すると世代が 1 つ増えるため、以前デプロイしたイメージが失われていることがあります。まずラベルを確認します (`docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' ghcr.io/5throck/co-newbiz-web:latest`、§8)。前の世代がなければ、前のコミットを再ビルドします (`git switch --detach <previous-sha>`、`CO_NEWBIZ_REVISION=<previous-sha> docker compose build web`)。

## 4. サーバーの起動

```bash
cd app/web-next && bun --bun run start
```

既定ではポート 7748 で動作します (`package.json` の `dev`/`start` スクリプト。2026-09-20 までは 8787、その後 7749、そして 2026-10-11 に 7748 へ入れ替えました。7749 を Cloudflare トンネルが向く Docker 本番コンテナに使えるようにするためです)。`bun run` ではなく `bun --bun` が必須です — そうしないと Next の dev/start スクリプトが Node のもとで実行され、`bun:sqlite` (`db/client.ts` の import) を解決できません (フェーズ 2 の実測で判明)。

ヘルスチェック: `GET /api/health` が `{"status":"ok"}` を返す必要があります。これが ADR-0014 が要求する「直後のヘルスチェック」ステップです — プロセスがクラッシュせずに起動したことだけでなく、これを確認してからリリース完了とみなします。

## 5. MCP サーバー (クライアントごと)

MCP サーバーは各 AI クライアント自身の設定でクライアントごとに起動されます (Claude Code は `.mcp.json`。その他の 3 クライアントの設定場所は `docs/architecture/mcp-integration.md` §4 を参照) — 別個にデプロイされるサービスではなく、各クライアントが stdio 経由で独自の `bun run mcp/co-newbiz/index.ts` プロセスを起動します。REST API の表面を変更するリリースでは、`dispatch()` レベルのテストだけでなく、`tests/unit/mcp.test.ts` の実際の stdio トランスポートテストも MCP ツール層が合格することを確認する必要があります。実クライアントが使う JSON-RPC ワイヤプロトコルを実際に検証するのはそのテストだからです。

**npm パッケージチャネル (チェックアウト不要)** — リポジトリのクローン外の利用者向けに、同じサーバーが `@co-newbiz/co-newbiz-mcp` として**1 つのタグで 2 つのレジストリ**に公開されます (設計 `docs/designs/2026-11-18-mcp-package-distribution-design.md`)。リリース操作: `mcp/co-newbiz/package.json` のバージョンと一致するタグ `mcp-vX.Y.Z` をプッシュします。`.github/workflows/mcp-package.yml` はまず tarball 境界 (ADR-0011) を 1 回検証し、その同じタグ付きコミットから 2 つの並列パブリッシュジョブを実行します — `publish-npmjs` → `registry.npmjs.org` (`NPM_TOKEN` シークレット、主要チャネル)、`publish` → `npm.pkg.github.com` (`MCP_PACKAGES_PAT` シークレット、副次チャネル。前提: 内部組織向けの `co-newbiz` GitHub org が存在すること) — そして最後にインストールした tarball を実際の stdio でスモークテストします。両ジョブが同じタグから同じマニフェストバージョンを公開するため、レジストリ間で構造上乖離できません。両者に順序依存はありません (スモークはレジストリの往復を待たず、パック済み tarball をインストールします)。主要経路の利用者前提は `bun` だけです。エントリは `bunx @co-newbiz/co-newbiz-mcp` で、**`.npmrc` も PAT も不要**です。npmjs は公開パッケージを匿名で配信するためです (`1.0.1` 以降が npmjs 系列で、`1.0.0` は GitHub Packages にのみ存在します)。GitHub Packages からのインストールには引き続き PAT 経路が必要です — `~/.npmrc` の `@co-newbiz:registry=https://npm.pkg.github.com` スコープマッピングと、`read:packages` PAT を保持する `//npm.pkg.github.com/:_authToken=` 行です。これは公開インストールでも認証しますが、任意の GitHub アカウント自身の PAT で動作します (org メンバーシップやパッケージ単位のアクセス許可は不要)。どちらのレジストリも同じ環境契約 (`CO_NEWBIZ_API_BASE_URL` / `CO_NEWBIZ_API_TOKEN`) を使います。認証モデルは変わりません — これは配信チャネルであり、信頼境界ではありません。**`NPM_TOKEN` のローテーション (90 日ごと):** npmjs のシークレットは `@co-newbiz/*` に対する Read and write を持ち、2FA バイパスが有効で、有効期限が最長 90 日の granular access token でなければなりません。期限切れ前に 90 日ごとにローテーションします。2026-11-18 に設定したトークンはおよそ 2027-02-16 に失効します (正確な日付は npmjs.com で確認してください)。期限切れや権限不足のトークンだと `publish-npmjs` が E403 で失敗しますが、GitHub Packages の `publish` ジョブは合格します。手順とローテーション記録表は `docs/manuals/mcp-admin-guide.md` §4 にあります。`mcp-v*` タグを切る前にその記録を確認してください。

## 6. ロールバック

ヘルスチェックが失敗する、またはデプロイ後の問題が表面化した場合は、`docs/runbooks/backup-restore.md` §3 のロールバック手順に従います — 上記ステップ 3.1 で取得したマイグレーション前のバックアップをリストアし、次に前回リリースのコードを再デプロイします。データベースのロールバックとコードのロールバックは、順序付きの 2 つの別個の操作です。新しいコードに対して DB だけをリストアする (またはその逆) のは有効なロールバック状態ではありません。

ガード付きマイグレーションで保留または失敗したリリース (たとえば `0204` が起動時に中断する一方、`/api/health` は green のまま) は、設計 `docs/designs/2026-12-09-prerelease-db-checks-design.md` D8 と `docs/runbooks/backup-restore.md` セクション 3 の復旧順序に従います。リストアは最後の手段であり、ユーザーの承認が必要です。リストアと前のイメージの再デプロイは、引き続き順序付きの 2 つの別個の操作です。

## 7. デプロイ後

1. デプロイ後もスケジュールジョブが OS スケジューラに登録されていることを確認します (`batch-scheduling-operations`) — OS レベルのスケジューラ登録を保持しないデプロイプロセスは実在するリスクであり、この確認はそれを捕捉するために存在します。
2. `observability-and-alerting` のジョブ実行監視が、デプロイ自体の成功だけでなく、デプロイ後に期待どおりのジョブがスケジュールどおり動いていることを示しているか確認します。

## 8. コンテナ本番デプロイ (Docker)

2026-09-21 時点で、本番サーバーは `docker/Dockerfile` からビルドされ運用担当者ワークステーションにデプロイされた Docker コンテナです。開発は引き続きホスト上の直接プロセスです (§2–§4)。CI/CD の分担: **CI** — GitHub Actions の請求が正常な間は、`main` へのプッシュごとにイメージをビルドして `ghcr.io/5throck/co-newbiz-web` にプッシュします (`latest` と `sha-<commit>` タグ。`.github/workflows/docker.yml`)。アプリに触る PR はビルドのみでプッシュしないため、Dockerfile の破損はマージ前に検出されます。**CD** — 本番コンテナへのイメージのデプロイは `bun scripts/deploy-web.ts` による意図的な手動操作です。公開イメージがある間はプルが推奨され、CI パブリッシュが請求でブロックされている間は `--build` (作業ツリーからのローカルビルド) がサポートされる経路です — どちらが該当するかは下記の「プル経路とローカルビルド経路」を参照してください。

デプロイは ADR-0014 の規律に 1 対 1 で対応します:

1. **マイグレーション前のバックアップ** - セクション 1 ステップ 5 が該当する場合はまずリリース前 DB チェックを実行します (コピーを読むだけなので、エントリポイントのバックアップを乱しません)。次に `docker/entrypoint.sh` が、既存データベースを見つけたコンテナ起動のたびに SQLite ファイル (および WAL/SHM サイドカー。サーバーはまだ動いていないため単純コピーでも一貫しています) を `backups/pre-deploy-<timestamp>.db` にコピーします。新しいコードがトラフィックを処理する前にマイグレーションする必要があるリリースでは、代わりに §3 のマイグレーション先シーケンスを使ってください。そこではエントリポイントのコピーはマイグレーションの**後**に取得されるため、ロールバック成果物ではありません。
2. **マイグレーション** — サーバー起動が保留中のマイグレーションを自動適用します (`CO_NEWBIZ_BOOTSTRAP_MIGRATIONS=auto`、`app/web-next/instrumentation.ts`)。空のボリュームでは初回管理アカウントもブートストラップします (ランダムパスワードが `<data-dir>/bootstrap-admin-password.txt` に 1 回だけ書き出され、権限は 0600 — コンテナ内から読みます: `docker exec co-newbiz-web cat /repo/db/data/bootstrap-admin-password.txt`。初回ログイン後にファイルを削除してください。コンテナログには決して出力されません)。
3. **事後のヘルスチェック** — `bun scripts/deploy-web.ts` が `http://127.0.0.1:7749/api/health` をポーリングし、合格しなければ大きな音を上げます (ロールバックのヒント付き)。失敗時は前のイメージをタグ付けし直し (スクリプトが正確な `docker tag` コマンドを出力します)、データベース側は §6 に従います — コードのロールバックと DB のロールバックは引き続き順序付きの別個の操作です。

   **ヘルスチェックが green であることは、マイグレーションが適用された証拠ではありません。** 起動時に中断したガード付きマイグレーションはコンテナを起動状態のまま残し、`/api/health` も 200 を返します。セクション 1 ステップ 5 が該当した場合は、`/api/health` が合格した後に次を確認します:

   - `--post-deploy` を付けて (同じ `--expect-target` で。live 実行と同様に承認が必要です)、チェックを再実行し、保留中のマイグレーションがないことを要求します。
   - 最低限、`docker logs co-newbiz-web | grep "database bootstrap failed"` が何も返さないことを確認します。

   デプロイ後に保留中のガード付きマイグレーションが残っている場合は失敗したリリースステップであり、そのように報告します。

#### オプトイン証拠ゲート (`--require-prerelease-evidence`)

`bun scripts/deploy-web.ts --require-prerelease-evidence <file>` は、`<file>` が `ship_0204: go` を含み、その `checked_at` が 24 時間以内である読み取り専用実行の JSON を持っていなければデプロイを拒否します。このフラグは既定でオフです。付けない場合、スクリプトはリマインダーを出力するだけです。デプロイスクリプトは本番データベースを決して開かず、チェック自体も実行しません — 人間が以前に作成したファイルを検証するだけです。CI はチェックを決して実行せず、本番データも見ません。承認された実行の後に `bun run db:prerelease-check ... > <file>` でファイルを生成します。

配置: ホストポート **7749** → コンテナ 7749 (compose は `127.0.0.1:7749:7749` — ループバック限定です。これは TRUST_PROXY_HEADERS の前提条件で、インターフェース全体へのバインドだと LAN 上のピアが 7749 に直接到達して CF-Connecting-IP を偽装できるためです。開発サーバーは 7748 で動き、8787 は無関係なローカル Docker サービスが使用しています)。データベースはアプリ自身の `<repo>/db/data` ディレクトリにマウントされた `co-newbiz-data` 名前付きボリュームにあります — `CO_NEWBIZ_DB_PATH` を別の場所に向けないでください。`db/client.ts` は DB パスの祖父ディレクトリからマイグレーションの場所を導出するためです — これによりコンテナの差し替えがデータに触れることはありません。シークレットはホストローカルの `.env.prod` にのみ存在します (`.env.sample` の Production セクションから作成。gitignore 対象で、イメージには決して焼き込みません)。イメージは public です (オーナー決定 2026-11-20。デプロイホストで匿名プルを検証済み) ので `docker login` は不要です — PAT ログインはイメージ可視性を private に戻した場合にのみ必要になります。Actions の請求ブロックが有効な間は匿名プルも失敗することがあります。下記の「プル経路とローカルビルド経路」を参照してください。

§7 のデプロイ後確認は変わらず適用されます: スケジュールジョブは ADR-0019 に従い**ホスト OS スケジューラ** (launchd) に登録されたままであり、コンテナはインプロセスのタイマーを動かさず、コンテナの差し替えがホストスケジューラ登録を乱してはなりません。

**デプロイ名 (2026-12-23)。** このデプロイのイメージ名とコンテナ名は `docker-compose.override.yml` にあり、Compose が自動でマージします。このファイルがない場合、Compose はプロジェクトのディレクトリ名から両方を作ります。1 台のホストの 2 つ目のインストールでは `CO_NEWBIZ_HOST_PORT`、`CO_NEWBIZ_DEV_PORT`、`CO_NEWBIZ_INSTANCE_SLUG`(スケジューラのエントリ名とログディレクトリ名)を指定します。CI がイメージを公開するのは、override ファイルがこのリポジトリの ghcr イメージをデプロイする場合か、リポジトリ変数 `CO_NEWBIZ_PUBLISH_IMAGE` が `true` の場合だけです。

### プル経路とローカルビルド経路 (CI パブリッシュがブロックされている場合)

プルが推奨経路です: `bun scripts/deploy-web.ts` は CI がビルドした `ghcr.io/5throck/co-newbiz-web:latest` をデプロイします。この経路は GitHub Actions がパブリッシュしている前提です。本アカウントの Actions 請求がブロックされている間はそうではありません:

- `.github/workflows/docker.yml` はジョブ開始から数秒で失敗し (`The job was not started because recent account payments have failed or your spending limit needs to be increased`)、`latest` は進まなくなります — 2026-12-08 時点の実測では、ローカルの `:latest` は 3 週間古いままでした。
- `docker compose pull web` は `error from registry: unauthorized` で失敗します。パッケージはオーナー決定 (2026-11-20) で public ですが、請求ブロックは匿名プル経路も奪いました。

その状態では **`bun scripts/deploy-web.ts --build` がサポートされるデプロイ経路です。** 同じ ADR-0014 の順序 (エントリポイントのバックアップ → 起動時マイグレーション → `/api/health` ゲート) を実行します。違うのは、イメージをプルする代わりに作業ツリーからビルドする点だけで、デプロイ時間はおよそ 2 倍になります。請求が正常になり `docker.yml` が再びパブリッシュするようになったらプル経路に戻せます — スクリプトの既定 ( `--build` なし) が今もプルなので、手順書の変更は不要です。

#### デプロイされたコミットの確認

ローカルビルドは `org.opencontainers.image.revision` に `git rev-parse HEAD` を刻印します (`deploy-web.ts --build` が環境変数をエクスポートし、`docker-compose.yml` がビルド引数として転送します。CI は PR ビルドとパブリッシュジョブの両方で `GITHUB_SHA` を渡します)。読み戻すには:

```bash
docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' ghcr.io/5throck/co-newbiz-web:latest
```

スクリプト外での手動ビルドは引数を自身で渡す必要があります:

```bash
CO_NEWBIZ_REVISION=$(git rev-parse HEAD) docker compose build web
# or: docker build -f docker/Dockerfile --build-arg CO_NEWBIZ_REVISION=$(git rev-parse HEAD) -t ghcr.io/5throck/co-newbiz-web:latest .
```

ラベルが `unknown` または何も出力しない場合、そのイメージは 2026-12-08 より前のものです。内容で識別します — デプロイ済みコミットの区別に使われてきた 3 ファイルの sha256 を、ツリーとイメージで比較します:

```bash
for f in client-identity.ts request-path.ts security-headers.ts; do
  printf '%-22s tree  %s\n' "$f" "$(shasum -a 256 "app/web-next/lib/$f" | cut -d' ' -f1)"
  printf '%-22s image %s\n' "$f" "$(docker run --rm --entrypoint sha256sum ghcr.io/5throck/co-newbiz-web:latest "/repo/app/web-next/lib/$f" | cut -d' ' -f1)"
done
```

3 ファイルすべてのハッシュが一致すれば、そのイメージはチェックアウト中のツリーを保持しています。不一致があれば、そのイメージはツリーより古い (または新しい) ものです。

### オプションのモンテカルロエンジン層 (`SIM_GPU` ビルド引数)

本番イメージは既定で Python を含みません。その場合 S8 シミュレーションはアプリ内のインプロセス TypeScript シミュレータで実行され、デプロイは変わりません。Python エンジン (`python/sim_engine`) をイメージに焼き込むには、`SIM_GPU` ビルド引数でビルドします (`docker/Dockerfile`):

| `SIM_GPU` | イメージ内容 |
|---|---|
| `none` (既定) | Python なし。CI が `ghcr.io/5throck/co-newbiz-web` にプッシュし、`bun scripts/deploy-web.ts` / `docker compose` が使用する内容で、どちらも引数を渡しません |
| `cpu` | Python と numpy エンジン。torch なし |
| `cuda`、`rocm`、`xpu` | `cpu` に該当するアクセラレータパッケージを加えたもの (`python/requirements-gpu-<x>.txt`) |

```bash
docker build -f docker/Dockerfile --build-arg SIM_GPU=cuda -t co-newbiz-web:cuda .
```

- この層はビルド内で `scripts/co-newbiz/setup-python-env.ts --gpu=<x>` を実行します (apt がまずインタープリタをインストールします。`sudo` はありません)。venv は `/repo/.venv` に置かれ、`app/web-next/lib/sim-engine.ts` がそこを探します。未知の値はビルドを失敗させます (`invalid SIM_GPU`)。
- GPU バリアントは運用担当者が手動でビルドして実行する別イメージです: `mps` は macOS 専用で Linux イメージにはビルドできず、GPU は実行時にパススルーする必要があります (たとえば `cuda` なら `docker run --gpus all`。compose は独自のデバイスエントリが必要です)。デバイスが見えない場合、エンジンは CPU にフォールバックします。
- エンジンは `iterations x cases` が 200,000 に達したときだけ GPU を使うため、GPU イメージが有利になるのは大きな実行だけです。ロールバックは変わりません: 前のイメージをタグ付けし直します (§8 ステップ 3)。
- ホスト側のセットアップと `CO_NEWBIZ_SIM_GPU` 変数: `docs/manuals/operations-manual.md` §3.3。

### `next.config.ts` のランタイムステージ規則

`next.config.ts` は実行時に `next start` が読み込み、`.next` にはバンドルされません。そのため、直接または推移的に持つローカル (相対) import はすべて `docker/Dockerfile` のランタイムステージで明示的にコピーする必要があります。コピーが漏れるとコンテナは `Cannot find module` でクラッシュループします (2026-10-13 の障害: `./lib/dev-origins.ts`)。`tests/unit/dockerfile-next-config-imports.test.ts` は、相対 import に対応する `COPY` がないときに失敗します。

デプロイ後の規則: ヘルスチェックが失敗したら、他の診断やロールバックより先にまず `docker logs co-newbiz-web` を実行し、実際の起動エラーを読みます。

### 運用担当者カットオーバー手順 (2026-10-11 ポート入れ替え)

Cloudflare トンネル (`cloudflared`、運用担当者マシン上の docker コンテナで、このリポジトリの外で設定) は `https://newbiz.example.org` 向けにホストポート 7749 を指します。入れ替え前は 7749 が開発サーバーで、以降は本番コンテナです。順番に実行します:

```bash
# 1. stop the dev server that currently holds 7749 (Ctrl-C in its terminal, or)
lsof -ti tcp:7749 | xargs kill
# 2. start dev on the new dev port
cd app/web-next && bun run dev            # http://localhost:7748
# 3. start production (pull when a published image is available; use --build while CI publish is blocked)
docker compose pull web && docker compose up -d
bun scripts/deploy-web.ts                 # alternative: pull + up + health check in one step
curl -s http://127.0.0.1:7749/api/health  # expect {"status":"ok"}
curl -sI https://newbiz.example.org/ | head -1
```

組み込みの開発サーバーホストはありません。localhost 以外で開発サーバーの前段に立つすべてのホスト (LAN IP、Tailscale アドレス、`dev-newbiz.example.org` のような Cloudflare ホスト名) は、ルート `.env` の `CO_NEWBIZ_ALLOWED_DEV_ORIGINS` に列挙する必要があります (カンマまたは空白区切りのベアホスト名または IP。スキームとポートは不要。コード変更も不要です)。後で開発サーバーを再起動します。`next.config` は起動時に評価され、ルート `.env` は監視されないためです。そうしないと開発サーバーは `/_next/webpack-hmr` と開発チャンクに対して 403 を返し、ページがハイドレートできません。本番ビルドはこの変数を無視します。

`.env.prod` に `CO_NEWBIZ_PUBLIC_ORIGIN=https://newbiz.example.org` も設定します (`.env.sample` の Production セクションを参照)。ローカルの MCP クライアント設定は `CO_NEWBIZ_API_BASE_URL=http://localhost:7748` (または公開 URL) に更新します。本番コンテナは `co-newbiz-data` が既に存在しない限り空のボリュームで起動します。初回起動時は管理パスワードを `docker exec co-newbiz-web cat /repo/db/data/bootstrap-admin-password.txt` で 1 回だけ読みます (権限 0600 で書き出され、ログには出ません — 初回ログイン後にファイルを削除してください)。

ロールバック: `docker compose down` を実行し、7749 で開発サーバーをもう一度起動します (`cd app/web-next && bun --bun next dev -p 7749`)。これでトンネルは以前どおりに配信します。スクリプトを元に戻すにはポート入れ替えのコミットをリバートします。

### 本番環境設定

コンテナは `.env.prod` (compose の `env_file`) を読み、ルートの `.env` は**読みません**。追跡されている `.env.sample` の Production セクションのコメント行をコピーして作成します (プレースホルダーのみ。実ファイルは引き続き gitignore 対象です)。変更は `docker compose up -d --force-recreate` の後にのみ反映されます。

| 変数 | 目的 | 形式 | 既定値 | 設定するタイミング |
|---|---|---|---|---|
| `CO_NEWBIZ_PUBLIC_ORIGIN` | OAuth 発行者と MCP リソース識別子を固定します。設定しないと origin はリクエストの Host ヘッダーから取られ、偽装された Host で変更できてしまいます。 | `https://host[:port]`、パスなし | 未設定 | 本番では常に (未設定または不正な形式なら起動時に警告をログ出力) |
| `CO_NEWBIZ_MCP_ALLOWED_ORIGINS` | `/api/mcp` の呼び出しと、パブリック OAuth エンドポイント (`/api/oauth/register`、`/api/oauth/token`、`/api/oauth/revoke`) および `/.well-known` メタデータからの CORS ヘッダー受信を許可される追加のブラウザ Origin。固定したパブリック origin は常に許可されます。パブリック origin 以外のブラウザベース MCP クライアントの origin を含めます。非ブラウザクライアント (`Origin` ヘッダーなし) は影響を受けず、プリフライト `OPTIONS` は `Access-Control-Allow-Origin: *` や資格情報を決して送出しません。 | origin のカンマ区切りリスト | 空 | 別 origin のブラウザアプリが `/api/mcp` またはパブリック OAuth エンドポイントを呼ぶ場合のみ |
| `CO_NEWBIZ_OAUTH_REDIRECT_HOST_ALLOWLIST` | OAuth クライアントのリダイレクト先として許可するホスト。 | ホストのカンマ区切りリスト | 空 (https またはループバックのみ) | 別ホストへリダイレクトする OAuth クライアントがある場合のみ |
| `CO_NEWBIZ_TRUST_PROXY_HEADERS` | `CF-Connecting-IP` をレート制限とロックアウト (認証、OAuth 登録、共有リンク検索) の信頼されたクライアント ID にします。**前提条件**: origin のポートがループバック限定 (`127.0.0.1:7749`) のままで、Cloudflare トンネル経由でのみ到達可能であること。そうでないと直接の呼び出し元がヘッダーを偽装できます。`CO_NEWBIZ_EDGE_SECRET` が必要です — シークレットが未設定、またはエッジヘッダーが欠けている場合、全呼び出し元が 1 つの fail-closed バケットを共有します (制限は維持されますが、正当な呼び出し元も一緒にスロットリングされます)。 | `cloudflare` \| 未設定 | 未設定 | トンネルの後段にある本番では常に (`.env.prod` に設定) |
| `CO_NEWBIZ_EDGE_SECRET` | Cloudflare エッジを認証します。ゾーンの Transform Rule がプロキシされるすべてのリクエストに `X-Co-Newbiz-Edge: <this value>` を付加し、`CF-Connecting-IP` はこのヘッダーが一致するときだけ (タイミング安全な比較で) 尊重されます。**デプロイ前提条件**: Transform Rule が有効で、その値がこのシークレットと等しいこと。**満たさない場合**: アプリは単一の `untrusted-direct` バケットに fail-closed します — バイパスはありませんが、全クライアントが制限を共有します。ルールとこの値を一緒にローテーションします。 | 64 桁の 16 進文字 (`openssl rand -hex 32`) | 未設定 | トンネルの後段にある本番で、`CO_NEWBIZ_TRUST_PROXY_HEADERS=cloudflare` のときは常に |
| `CO_NEWBIZ_ALLOWED_DEV_ORIGINS` | 開発サーバーの HMR ホスト名。 | ベアホスト名/IP | 空 (localhost のみ) | 開発のみ (ルート `.env`)。本番では無視 |
| `CO_NEWBIZ_REQUEST_TIMEOUT_MS` | 停滞したアップロードに対するリクエスト受信タイムアウト上限。`node:http` プリロード (`app/web-next/lib/http-timeout-preload.cjs`、`BUN_OPTIONS` で有効化) が強制します。この上限内に受信できないリクエストボディには `408` JSON レスポンス、`Connection: close`、ソケットの切断を返します。 | 正の整数 (ms) | `15000` | 任意 — 遅いアップロード経路に別の上限が必要な場合のみ調整。不正な値は既定値にフォールバック |
| `CO_NEWBIZ_HEADERS_TIMEOUT_MS` | 対応環境でネイティブの `server.headersTimeout` に渡される HTTP ヘッダー受信タイムアウト (プリロードのリクエスト受信タイマーは `CO_NEWBIZ_REQUEST_TIMEOUT_MS` を使用)。 | 正の整数 (ms) | `10000` | 任意 — 必要な場合のみ調整。不正な値は既定値にフォールバック |

クッキーセッションの CSRF チェックはリクエスト Origin のホストを Host ヘッダーと比較するだけなので、新しいパブリックホスト名はブラウザから `/api/mcp` を呼ぶ場合を除きアプリ設定を必要としません。

### 信頼されたクライアント ID (T-20261208-006、T-20261208-007 で強化)

未認証の表面 (`/api/auth/*`、`/api/oauth/register`、`/api/share/[token]`) におけるレート制限とアカウントロックアウトは、呼び出し元の ID を `CF-Connecting-IP` から導出し、**決して** `X-Forwarded-For` や `X-Real-IP` からは導出しません。ヘッダーの存在だけでは信頼になりません: ヘッダーは**両方**の条件が成立するときだけ尊重されます:

1. `CO_NEWBIZ_TRUST_PROXY_HEADERS=cloudflare` が設定されている。かつ
2. リクエストが `CO_NEWBIZ_EDGE_SECRET` に等しい `X-Co-Newbiz-Edge` を運んでいる (タイミング安全な比較)。

2 つ目の条件は T-20261208-007 項目 1 が追加したものです。Cloudflare ゾーンには Transform Rule (Rules → Transform Rules → Modify Request Header) があり、このホスト名へのすべてのリクエストに同じシークレットを `X-Co-Newbiz-Edge` として設定する必要があります。これが、リクエストがエッジを通ったことを認証します。origin に直接到達した呼び出し元はシークレットなしには偽装できません。

**仕組みと、ループバック/ピアチェックを採用しない理由。** ピアアドレスによるゲートは却下されました。本番アプリは Docker コンテナ (`127.0.0.1:7749:7749`) なので、コンテナ内のソケットピアは Docker ブリッジゲートウェイでありループバックではなく、Next.js の Route Handler はソケットピア自体を公開しません。ループバックチェックは常に失敗するか、別の偽装可能なヘッダーが必要になるだけです。ループバックバインドも、運用担当者ワークステーション上のローカルプロセスが `127.0.0.1:7749` を直接呼ぶのを止められません。エッジが注入するシークレットは、ループバックを含むすべてのピアを覆います。

**fail-closed の対象。** シークレットが未設定、Transform Rule が欠けている、またはヘッダー値が違う場合、`CF-Connecting-IP` は無視され、全呼び出し元が単一の `untrusted-direct` バケットを共有します。レート制限とロックアウトは維持されます (偽装したヘッダーで新しいバケットを作れません)。代償は、正当な呼び出し元も一緒にスロットリングされ、OAuth 動的登録が共有上限で動作することです。起動時/実行時の警告 (`edge_secret_missing`) が本番での設定不備を記録します。

シークレットをローテーションするには、Cloudflare のルールと `.env.prod` を一緒に更新し、コンテナを再作成します。部分的なローテーションは fail-closed になり、open に倒れることはありません。

### パブリック CORS 許可リスト、ページレート制限、画像エンドポイント (2026-12-18)

- **CORS 許可リスト。** パブリック OAuth エンドポイント (`/api/oauth/register`、`/api/oauth/token`、`/api/oauth/revoke`) と `/.well-known` メタデータ経路は、リクエストを意識した許可リストを使います: `CO_NEWBIZ_PUBLIC_ORIGIN` と `CO_NEWBIZ_MCP_ALLOWED_ORIGINS` です。許可されたブラウザ `Origin` は `Access-Control-Allow-Origin` に (正規化され末尾スラッシュを除いた形で) エコーされ、`Vary: Origin` が付きます。プリフライト `OPTIONS` は許可された origin に対してのみ許可メソッド/ヘッダー/max-age を付けて 204 を返し、`Access-Control-Allow-Origin: *` や `Access-Control-Allow-Credentials` を決して送出しません。`CO_NEWBIZ_MCP_ALLOWED_ORIGINS` には、固定したパブリック origin 以外のブラウザベース MCP クライアントの origin をすべて含める必要があります。非ブラウザクライアント (`Origin` ヘッダーなしのリクエスト) は影響を受けません。`.env.prod` とルート `.env` の両方がすでに `CO_NEWBIZ_PUBLIC_ORIGIN` を固定しています (値はここに再掲しません)。
- **パブリックページレート制限。** プロキシは、信頼されたクライアント ID ごとに 2 つのスライディングウィンドウで、API 以外のすべてのページ/RSC `GET`/`HEAD` リクエストを制限します (`resolveClientIdentity`。エッジの信頼が欠けている場合は fail-closed の共有 `untrusted-direct` バケット): バースト 10 秒あたり 120 リクエスト、サステイン 60 秒あたり 1200 リクエストです。リクエストヘッダーは検査されません (`RSC`/`Next-Router-Prefetch` はプロキシ前に剥がされるため、偽装したヘッダーでバイパスできません)。いずれかの上限を超えると `Retry-After` と `Cache-Control: no-store` を付けて 429 を返します。`/_next/static/*`、`/favicon.ico`、`/_next/image*`、`/api/health` はカウントされません。
- **画像オプティマイザー。** `/_next/image*` (エンコードされたバリアントを含む接頭一致) はプロキシで 404 を返し、`next.config.ts` は `images.unoptimized: true` を設定するので Next のオプティマイザーハンドラーも最適化前に 404 を返します。このアプリケーションに `next/image` の使用はありません。

**確認 (開発 `127.0.0.1:7748` と本番 `127.0.0.1:7749`):**

```bash
# Plain document page burst over 120/10 s or sustained 1200/60 s per identity -> 429 + Retry-After; headers are not inspected (no RSC/prefetch exemption).
for base in http://127.0.0.1:7748 http://127.0.0.1:7749; do
  # image optimizer blocked: expect 404
  curl -s -o /dev/null -w "$base /_next/image -> %{http_code}\n" \
    "$base/_next/image?url=%2F%5Chost.docker.internal%3A7749%2Fapi%2Fhealth&w=640&q=75"
  # denied browser origin: expect no access-control-allow-origin (never *)
  curl -s -i -X OPTIONS -H "Origin: https://evil.example" "$base/api/oauth/register" \
    | grep -i "^access-control-allow-origin:" || echo "$base denied origin: no ACAO"
  # allowed origin: expect access-control-allow-origin echo + vary: Origin
  curl -s -i -X OPTIONS -H "Origin: https://newbiz.example.org" \
    "$base/api/oauth/register" | grep -iE "^(access-control-allow-origin|vary):"
  # framework banner absent: expect no output
  curl -s -I "$base/" | grep -i "^x-powered-by:" || echo "$base x-powered-by absent"
done
```

両方の対象でのチェックリスト:

1. `/_next/image?url=%2F%5Chost.docker.internal%3A7749%2Fapi%2Fhealth...` が `404` を返します。
2. `Origin: https://evil.example` を持つ OAuth の `OPTIONS` と `POST` は `Access-Control-Allow-Origin: *` を持ちません (allow-origin ヘッダーなし)。許可リストの origin は (正規化して) エコーされ `Vary: Origin` が付きます。`Access-Control-Allow-Credentials` はありません。
3. レスポンスに `X-Powered-By` がありません。
4. 1 つの ID から 10 秒間に 120 を超える平文ドキュメントの `GET` リクエストのバーストを送ると、`Retry-After` 付きの `429` が返り、`GET /api/health` は `200` のままです (60 秒間に 1200 を超えるサステイン通信でも `429` が返ります)。偽装した `RSC`/`Next-Router-Prefetch` ヘッダーはバイパスできず、通常の単一ユーザーナビゲーション (RSC/プリフェッチのファンアウトを含む) は両方のウィンドウ内に収まります。

### AI アプリの動的登録 (DCR) が Cloudflare から 403 を返す場合 (2026-11-19 に確認)

症状: ChatGPT でカスタムコネクタを追加すると動的クライアント登録の段階で失敗し、`registration endpoint returned 403` (表面には `Some app settings were rejected` と表示) になります。一方、Claude.ai の DCR は同じエンドポイントに正常登録されます。

診断 (確認結果): サーバーアプリは `/api/oauth/register` から 201·400·429 しか返しません (許可リスト違反も 400 です)。Next の開発時クロスオリジンチェック (`blockCrossSiteDEV`) は `/_next` と `/__nextjs` パスにのみ適用されるため `/api` には無関係です。同じ ChatGPT の UA·Origin ヘッダーと同じボディを別の IP から送ると 201 が返ります。したがって 403 は **Cloudflare エッジの IP/TLS フィンガープリントによるボットスコアリング**が OpenAI 発のリクエストをフラグ付けしていることから来ています。Anthropic 発のリクエストは通過します。アプリ側の変更は不要です。

修正 (Cloudflare ダッシュボード、`example.org` ゾーン — このリポジトリの外で設定):

1. Security → Bots を確認します: **Bot Fight Mode** または **Block AI Scrapers and Crawlers** がオンではありませんか。どちらかがオンだと、AI ベンダーの ASN (OpenAI、Anthropic) からの自動 POST を 403 にします。
2. 有料プラン (Super Bot Fight Mode) の場合: Allow に切り替えるか、OAuth·MCP パスにスコープした WAF のカスタム Skip ルールを追加します:

   ```text
   (http.request.uri.path contains "/api/oauth/") or (http.request.uri.path eq "/api/mcp")
   or (startswith(http.request.uri.path, "/.well-known/")) or (http.request.uri.path eq "/oauth/authorize")
   ```

   スキップ対象: ボット防御とマネージドルール。無料プランの Bot Fight Mode はルールでスキップできない点に注意してください — ゾーン全体でオフにするか、下記の代替手段を使います。
3. ダッシュボードを触れない場合のフォールバック: Cloudflare プロキシをバイパスするパブリックアドレスでコネクタを配信します。`CO_NEWBIZ_PUBLIC_ORIGIN` を Tailscale Funnel の URL に固定し、その URL をコネクタのアドレスとして配布します (トンネルのホスト名では DNS-only のグレークラウドレコードは作れません)。これは発行者を変えるため、既に接続済みのアプリは再接続が必要です。

確認: 変更後、既定設定で ChatGPT のカスタムコネクタを再追加します (DCR)。`Some app settings were rejected` なしで作成され、そのルートの 403 は Cloudflare Security → Events から消えるはずです。アプリは登録をすでに IP あたり 1 時間 20 件に制限しているため、濫用対策は維持されます。

### ホスト側ポート公開不変条件プローブ (`prod-port-probe`、2026-11-28 追補)

compose のヘルスチェックは**コンテナ内**で `fetch` を実行するため、2026-11-28 に観測された 1 つの障害クラスを見えません。Docker Desktop (macOS) がホストのポートフォワードを失い、コンテナは動き続けて内部的に `/api/health` に応答していたという事例です — `NetworkSettings.Ports["7749/tcp"]` が空で、ホストの 127.0.0.1:7749 を待ち受けるものはなく、Cloudflare トンネルは暗転していました。`docker restart` では**直りませんでした** (同じコンテナオブジェクトが死んだ状態を再現)。直ったのは `docker compose up -d --force-recreate web` だけでした。このプローブ (設計 `docs/designs/2026-09-21-docker-prod-cicd-design.md` の追補 REQ-P8–P11) は読み取り専用の**ホスト**プロセスです — `docker inspect co-newbiz-web` を 1 回、`GET http://127.0.0.1:7749/api/health` を 1 回 (`CO_NEWBIZ_HEALTH_URL` で上書き可)、DB 書き込みゼロ、シークレットなし — 5 分ごとに実行され、不変条件を先に判定します:

| 結果 | 意味 | 終了コード |
|---|---|---|
| `OK` | 実行中のコンテナでポートが公開されており、かつ `/api/health` が 200 を返す | 0 |
| `DEGRADED` | `sub_reason` が `app_down` (公開されているがヘルスチェック失敗) または `docker_down` (inspect 失敗/不正形式/コンテナ非実行) | 1 |
| `PUBLISH_DEAD` | コンテナは実行中だが `NetworkSettings.Ports["7749/tcp"]` が空または欠落 — 障害のシグネチャ。最初に検査され、HTTP より優先される | 2 |

非 OK の結果では macOS 通知を出し、出力するのと同じ JSON 行を `~/Library/Logs/co-newbiz/prod-port-probe.log` に追記します (launchd 自身の stdout ログ `prod-portprobe.out.log` はすべての実行を記録します)。

**インストール** (インストーラーが唯一サポートされる登録経路です):

```bash
bun scripts/co-newbiz/scheduler-install.ts --job port-probe --dry-run   # preview, no writes
bun scripts/co-newbiz/scheduler-install.ts --job port-probe             # install
```

この節のラベル接頭辞は `local` です。接頭辞は `CO_NEWBIZ_LABEL_PREFIX` から取得します。未設定の場合、インストーラーはホストに導入済みのエージェントの接頭辞を引き継ぎ、新しいホストでのみ `local` を使います。以下のコマンドの `local` は自分の接頭辞に置き換えてください。

これは `~/Library/LaunchAgents/local.co-newbiz.prod.portprobe.plist` (`StartInterval 300`、`RunAtLoad true` — 前のセッションから残った死んだ公開はロード時に通知されます、`ProcessType Background`) を書き出し、`~/Library/Logs/co-newbiz/` の下にログファイルを作成します。アンインストール: `bun scripts/co-newbiz/scheduler-install.ts --job port-probe --uninstall`。

**確認**:

```bash
launchctl list | grep portprobe                                            # label + PID (or "-" between fires) + last exit code
launchctl print gui/$UID/local.co-newbiz.prod.portprobe           # state = waiting, run interval = 300000 milliseconds
bun scripts/co-newbiz/prod-port-probe.ts                                   # manual run; expect {"outcome":"OK",...} and exit 0
```

**ログを読む**:

```bash
tail -5 ~/Library/Logs/co-newbiz/prod-port-probe.log      # alerts only — empty is normal (non-OK runs only)
tail -5 ~/Library/Logs/co-newbiz/prod-portprobe.out.log   # every run, one JSON line each
```

各行は 1 つの JSON オブジェクトです (`ts`、`outcome`、`sub_reason`、`publish_binding`、`http`、`detail`)。`"outcome":"PUBLISH_DEAD"` が障害のシグネチャです。`publish_binding` はどの修正が当てはまるかを示します — `present` は望ましいバインディングがまだ設定されていること (Docker バックエンドの同期ずれ → 下記の force-recreate)、`absent` はバインディング自体が消えていること (compose/設定のドリフト) です。

**復旧** (文書化済みで、自動化はされていません — プローブは自己修復しません):

```bash
docker compose up -d --force-recreate web   # plain docker restart replays the dead state (2026-11-28 incident)
```

### 停滞したリクエストボディの上限 (`body-timeout-probe`、T-20261208-011 追補)

**2026-12-19 更新:** リクエスト受信タイムアウトのプリロードが、開発と本番で停滞したアップロードを制限するようになりました (次のサブセクションを参照)。下記の 2026-12-09 の計測は修正前のベースラインとして保存しています。

公開ルートガード (`app/web-next/lib/public-route-guards.ts`) はボディ読み取りを `DEFAULT_READ_TIMEOUT_MS = 5_000` とレースさせ、`408 request_timeout` を返すと文書化されています。デプロイ済みコンテナではこのガードが停滞したアップロードを制限できません: Next のミドルウェアが Route Handler の実行**前**にリクエストボディを実体化するため、送信を止めたクライアントに対して `readJsonBodyWithinLimits` / `readForm` のタイマーが始まりません。2026-12-09 にデプロイ済みビルドに対して計測した結果:

| 対象 | リクエスト形状 | 実際に起きること | 何が上限にするか |
|---|---|---|---|
| `http://127.0.0.1:7749/api/auth/login` | `Content-Length: 500` を宣言し、11 バイトだけ送って停滞 | 7 秒間バイトが返らず、20 秒でも同じ。クライアントが半クローズ (FIN) した瞬間に素の **400** が届く | クライアント自身の半クローズ。ソケットを開いたままにしている間は何もない |
| `https://newbiz.example.org/api/auth/login` | 同上、完全に停滞 | **約 15.2 秒**で接続リセット (`read ECONNRESET`)、HTTP ステータスなし。4/4 回で再現 | エッジ自身 (仕組みは推定: エッジのアイドル上限。アプリコードは動いていない) |
| 同上、`--drip-ms 1000` 付き | 1 バイト/秒でアップロードを目に見える形で生かしておく | **150 秒**経っても保持されたまま、応答なし | 150 秒以内に観測されず |

以前の再テストで得たエッジの値 (約 100 秒 → `524`) は、停滞アップロードの形状では再現しません。`524` は origin の応答が遅い**完了済み**リクエストを制限するもので、進行中のアップロードではありません。ミドルウェアを含むデプロイでは、5 秒ガードを遅いアップロード対策として挙げないでください — Next の前段のソケットレベルの上限は別の決定です (T-20261208-011)。そのソケットレベルの上限は、2026-12-19 のリクエスト受信プリロードによりインプロセスで実装されました (次のサブセクションを参照)。

**再現** (読み取り専用: ボディは完結しないため、ハンドラーは動かず行も書き込まれません):

```bash
bun scripts/co-newbiz/body-timeout-probe.ts                      # origin, 7 s stall
bun scripts/co-newbiz/body-timeout-probe.ts --stall-ms 20000     # historical pre-fix: still no 408
bun scripts/co-newbiz/body-timeout-probe.ts --url https://newbiz.example.org/api/auth/login
bun scripts/co-newbiz/body-timeout-probe.ts --url https://newbiz.example.org/api/auth/login --drip-ms 1000 --stall-ms 150000
```

1 回の実行につき JSON 1 行 (`ts`、`target`、`declared_body_bytes`、`sent_body_bytes`、`stall_ms`、`grace_ms`、`drip_ms`、`outcome`、`http_status`、`elapsed_ms`、`detail`)。結果の値: `guard_408` (文書化されたガードが実際に発火)、`early_response`、`bare_400_after_half_close`、`response_after_half_close`、`peer_reset`、`peer_closed_no_response`、`no_response`、`connect_failed`。計測が完了した場合は常に終了コード 0、使用法エラーは終了コード 2 (JSON 行なし)。

### リクエスト受信タイムアウト上限とクライアントバージョンの伏字化 (2026-12-19)

最後の残存ハードニング (設計 `2026-12-19-web-assessment-final-residuals-design`) が追加するもの:

- **停滞アップロードの上限。** `app/web-next/lib/http-timeout-preload.cjs` が `node:http` のサーバー生成をプロセス全体でパッチします。`CO_NEWBIZ_REQUEST_TIMEOUT_MS` (既定 `15000`) と `CO_NEWBIZ_HEADERS_TIMEOUT_MS` (既定 `10000`) はサポートされる環境ではネイティブのサーバープロパティにも設定されます。Bun は停滞したボディについてはこれらを無視するため、`request` イベントのタイマー (リクエストボディの受信フェーズが完了したときだけクリアされる — レスポンス完了ではなく `end`/`aborted`/`error`/`close`) が上限を強制し、`408` JSON と `Connection: close`、ソケットの切断で応答します。リクエストボディの受信後は、長いストリーミングレスポンスを打ち切りません。プリロードは `app/web-next` の `dev`/`start` スクリプトの `BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs"`、`docker/Dockerfile` の `ENV BUN_OPTIONS="--preload /repo/app/web-next/lib/http-timeout-preload.cjs"`、およびシナリオハーネスの生成サーバー環境で有効化されます。
- **クライアントフレームワークバージョンの伏字化。** `app/web-next/lib/next-version-scrub-loader.cjs` は `next.config.ts` の `turbopack.rules` に `node_modules/{next,react,react-dom}` 配下のブラウザーモジュール向けに登録され、開発と本番のクライアントチャンクで Next/React/React-canary の正確なバージョン文字列を `0.0.0` に置き換えます (シンボルキーは一貫させ、`16.5.10`、`116.5.1`、`v16.5.1` のようなより大きい数値は保持されます)。開発ソースマップ (`.js.map`) は `sourcesContent` に元のバージョンをまだ含む場合があります (開発専用の残存。本番出力には該当するマップが出ませんでした)。`/.well-known` の発行者ホスト名は OAuth 仕様が要求するため引き続き残ります。

**確認**:

```bash
# Stalled upload must now yield a bounded outcome (not no_response past the bound)
bun scripts/co-newbiz/body-timeout-probe.ts --url http://127.0.0.1:7748/api/auth/login --stall-ms 20000
bun scripts/co-newbiz/body-timeout-probe.ts --url http://127.0.0.1:7749/api/auth/login --stall-ms 20000
# Exact Next/React versions in built client chunks: expect no matches
grep -rE '16\.5\.1|19\.3\.1|19\.3\.0-canary' app/web-next/.next/static app/web-next/.next/dev/static 2>/dev/null || echo "no exact version literals"
```

`--stall-ms 20000` は既定の 15000 ms 上限を超えるため、開発/本番のプローブは上限付きの結果 (`408`/ピアクローズ/リセット) を返す必要があり、上限を超えて `no_response` になることはありません。開発ソースマップは `sourcesContent` に元のバージョンをまだ含む場合があります。

## 9. スケジューラ (分刻みティック)

定期ジョブはホスト OS スケジューラから環境ごとに 1 つの launchd エントリ (`local.co-newbiz.<env>.tick`、ADR-0189) で発火します。開発ティックは開発 DB に対して `schedule-tick.ts` をホストプロセスとして実行します。本番ティックは `docker exec -e CO_NEWBIZ_SCHEDULER_ENV=prod ...` 経由で **`co-newbiz-web` コンテナ内**で実行します — したがって本番ティックにはコンテナが起動している必要があり、インストーラーが環境フラグ自体を注入します (コンテナの環境設定は不要)。インストール、確認 (ハートビート)、seed、アンインストール、トラブルシューティング: `docs/runbooks/scheduler.md`。§7 は変わらず適用されます: コンテナの差し替えがホストスケジューラ登録を乱してはなりません。

## 10. 関連

- `docs/runbooks/backup-restore.md` — この手順書が依存するロールバックの仕組み
- `docs/security/security-baseline.md` — この手順書が実行するデプロイ前ゲート
- `skills/SKILLS.md` の `deployment-and-release` 行、`skills/SKILLS.md` の `db-migration-governance` 行 — この手順書が実装する運用規律
