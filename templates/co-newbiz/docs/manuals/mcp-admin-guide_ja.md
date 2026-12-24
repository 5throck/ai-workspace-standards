---
lang: ja
counterpart: mcp-admin-guide.md
---

# MCP 管理者ガイド — トークンポリシーとパッケージリリース

> **言語**: [English](mcp-admin-guide.md) · [한국어](mcp-admin-guide_ko.md) · **日本語**

**対象**: システム管理者とリリースオーナー(release-engineer、sre)
**対象外**: AI クライアントを接続したいだけのユーザー(`mcp-user-guide_ja.md` 参照)

## このガイドが扱う内容

個人用 API トークンのポリシー、`@co-newbiz/co-newbiz-mcp` パッケージの 2 つのレジストリへのリリース、そのリリースに必要なシークレット、`NPM_TOKEN` の 90 日ごとのローテーション。出典:`docs/architecture/mcp-integration.md`、`.github/workflows/mcp-package.yml`、`docs/designs/2026-11-18-mcp-package-distribution-design.md`、Connected Apps 画面のソース。

## 1. 個人用 API トークンポリシー

| ルール | 値 |
|---|---|
| 発行できる者 | アナリストとビューア。**管理者はトークンを発行できない**(読み取りスコープでも `POST /api/tokens` は 403 `role_forbidden` を返す) |
| スコープ | `read-only`(既定)または `read-write`。ビューアは `write` を持たず、保持できるのはアナリストのみ |
| 有効期限の選択肢 | 7、30、90、180 日。既定 30 日 |
| アクティブトークン上限 | ユーザーあたり 5 個。6 回目の申請は拒否される |
| ロール継承(ADR-0146) | MCP サーバーはベアラートークンを中継するため、各ツールはトークン所有者のロールで実行される。書き込みツールと `propose_*` ツールにはアナリストトークンが必要 |
| 既存の管理者トークン | ルール前に発行されたトークンは有効期限まで有効。管理者トークンはビジネスルートで 403 `role_forbidden` を受け取る |
| MNPI | `mnpi_flag=true` のプロジェクトは既定でツール応答から除外される |
| 発行と失効 | 人の Web セッションでのみ。トークンやエージェントはトークンを発行・失効できない |
| 保存 | 保存時にハッシュ化。シークレットは発行時に一度だけ表示される |
| 監査 | 各ツール呼び出しは REST 呼び出しと `audit_log` 行になる(読み取り専用呼び出しも含む) |
| レート制限 | トークン単位の制限で、Web セッションの制限とは独立。書き込みツールはより厳しい予算 |

管理コンソール機能 — ユーザー管理、データベース・スケジュール管理、ルール作成、マスターデータ訂正、S1 ソースドメインレジストリ(`/admin/source-domains`)を含む — は**MCP に決して公開されません**。管理者はトークンを発行できず、既存の管理者トークンはビジネスルートで 403 `role_forbidden` で拒否されます。

## 2. パッケージリリース

リリースオーナーはタグでパッケージを公開します。周辺のリリースチェックは `docs/runbooks/deployment.md` に従ってください。

1. `mcp/co-newbiz/package.json` のバージョンを上げます。
2. タグ `mcp-vX.Y.Z` をプッシュします。タグのバージョンはマニフェストのバージョンと**一致しなければなりません**。
3. `guard` ジョブは、タグとマニフェストが異なる場合、または tarball が許可リスト(`mcp/co-newbiz` サブツリー。`db/`、`app/`、`scripts/` のコードは含まない。ADR-0011)外のファイルを含む場合に実行を失敗させます。
4. その後、同じタグ付きコミットから 2 つの公開ジョブが並行して実行されます(3 節)。
5. `smoke` ジョブはパック済み tarball をインストールし、スタブ REST サーバーに対して stdio ハンドシェイク(`initialize`、続いて `tools/list`)を実行します。

## 3. 二重公開とシークレット

| ジョブ | レジストリ | シークレット | 役割 |
|---|---|---|---|
| `publish-npmjs` | `registry.npmjs.org` | `NPM_TOKEN` | 主チャネル。利用者は匿名でインストールできる |
| `publish` | `npm.pkg.github.com` | `MCP_PACKAGES_PAT` | 副チャネル |

- `MCP_PACKAGES_PAT` は **`write:packages` を持つ classic PAT** で、`co-newbiz` GitHub 組織のメンバーが所有します。`co-newbiz` 組織が存在する必要があります。
- 両ジョブは同じタグから同じマニフェストバージョンを公開するため、レジストリ間でずれが生じません。
- `1.0.1` 以降が npmjs の系列で、`1.0.0` は GitHub Packages にのみ存在します。
- どちらのシークレットもドキュメントに書きません。利用者はどちらも不要です:匿名の npmjs インストールが機能します(2026-11-18 確認、tarball は HTTP 200)。

## 4. NPM_TOKEN のローテーション(90 日ごと)

**要件。** `NPM_TOKEN` は npm の**granular access token** で、`@co-newbiz/*` に対する**Read and write** 権限持ち、**bypass 2FA** が有効で、作成から最大 90 日後に失効するものでなければなりません。**90 日ごとに、失効前に**ローテーションしてください。

**現在の状態。** 現在のトークンは 2026-11-18 に設定されたため、**2027-02-16** 頃に期限切れになります。正確な失効日は npmjs.com(Access Tokens ページ)で確認し、下の表に記録してください。

**失敗のシグネチャ。** 期限切れまたは権限不足のトークンは、`publish-npmjs` を E403 で失敗させますが、GitHub Packages の `publish` ジョブ(別のシークレット)は通過します。2026-11-18 の最初の npmjs 公開も、トークンに 2FA バイパスがなかったため同じ E403 で失敗しました。トークンが期限切れでないことを確認した後、bypass-2FA 設定を確認してください。

**ローテーション手順。**

1. npmjs.com で新しい granular token を作成します:`@co-newbiz/*` に Read and write、bypass 2FA、有効期限 90 日以下。
2. リポジトリシークレット `NPM_TOKEN` を置き換えます(GitHub リポジトリ Settings、Secrets and variables、Actions)。
3. 新しい失効日と次回期限日を下のローテーション記録に記録します。期限日の数日前にリマインダーを設定します。
4. npmjs.com で古いトークンを失効させます。
5. 次の `mcp-v*` リリースで `publish-npmjs` がグリーンであることを確認します。直近にリリースがない場合は、次のリリースを検証とし、その旨を記録に書きます。

**ローテーション記録。** ローテーションのたびにこの表を更新します。トークンの値は決してここに書きません。

| トークン作成日 | 失効日 | 次回ローテーション期限 | ローテーション担当 | リリースでの検証 |
|---|---|---|---|---|
| 2026-11-18 | 約 2027-02-16(npmjs.com で確認) | 失効前(日付確認後に設定) | 記録予定 | 次の `mcp-v*` リリース |

## 5. 障害時の症状

| 症状 | 想定原因 | 最初に確認すること |
|---|---|---|
| `guard` がバージョンステップで失敗 | タグが `mcp/co-newbiz/package.json` のバージョンと一致しない | マニフェストのバージョンを上げ、タグを付け直す |
| `guard` が tarball ステップで失敗 | 許可リスト外のファイルがパッケージに入った | 列挙された問題ファイルを読み、パッケージをサブツリー内に保つ(ADR-0011) |
| `publish-npmjs` が E403 で失敗し `publish` は成功 | `NPM_TOKEN` の期限切れまたは権限不足 | npmjs.com で失効日、次に bypass-2FA と `@co-newbiz/*` read-write 設定を確認し、ローテーション(4 節) |
| `publish` が失敗 | `MCP_PACKAGES_PAT` が無効または期限切れ、または `co-newbiz` 組織の前提を満たさない | PAT の所有者、`write:packages` スコープ、組織を確認 |
| `smoke` が失敗 | tarball 内容またはスタブとのハンドシェイクが壊れた | ジョブログを読む。ワークフローは `smoke` を `publish` の後に実行する |
| 利用者が公開直後のバージョンをインストールできない | 初回公開直後はレジストリ読み取りが遅れることがある。2026-11-18 は数分間 404 が返った。一度の観測で保証ではない | 数分後に再試行し、ジョブ結果を確認 |

## 6. ホスト型コネクタ:DCR が 403 を返す(Cloudflare)

**症状。** ChatGPT または Claude.ai のコネクタ作成が、動的クライアント登録(`POST /api/oauth/register`)で HTTP 403 で失敗します。アプリの公開 OAuth パスに 403 はないため、想定される原因は Cloudflare エッジです。Cloudflare を変更できるのは管理者であり、アプリではありません。

### 6.1 エッジかアプリかを切り分ける

1. Cloudflare で Security、次に Events を開きます。Host(`<APP_HOST>`、その環境が配信されるホスト。その環境の `CO_NEWBIZ_PUBLIC_ORIGIN` の値を使う)、Path `/api/oauth/register`、action block または challenge で絞り込みます。一致するイベントが、作用したサービスとルール ID を示します。
2. アプリ側で同じ時刻の `oauth_dcr_refused` 監査行を探します。アプリは自己の拒否ごとに `reason`、`status`、`ip_hash`、`request_id`、`cf_ray` を書き込みます。
3. アプリ監査行のない 403 はエッジから来ています。監査行の `cf_ray` と Cloudflare イベントの Ray ID を照合して紐付けます。

### 6.2 Skip ルールを追加する

カスタムルールを作成し、順序の**最初**に置きます。ホストは環境ごとに異なり、環境のホストは変わることがあります。ホスト型コネクタを提供するホストごとに 1 ルールを追加し、下の `<DEV_HOST>` や `<PROD_HOST>` はその環境自身のホストに置き換えます。その環境の `CO_NEWBIZ_PUBLIC_ORIGIN` の値で確認してください。

ルール 1、名前 `Allow OAuth DCR and discovery (<ENV>)`、`<ENV>` を `dev`、ホストを `<DEV_HOST>` に設定:

```text
(http.host eq "<DEV_HOST>" and (http.request.uri.path in {"/api/oauth/register" "/api/oauth/token" "/api/oauth/revoke" "/.well-known/openid-configuration"} or starts_with(http.request.uri.path, "/.well-known/oauth-")))
```

ルール 2、名前 `Allow OAuth DCR and discovery (<ENV>)`、`<ENV>` を `prod`、ホストを `<PROD_HOST>` に設定。その環境がホスト型コネクタを提供する場合のみ追加します:

```text
(http.host eq "<PROD_HOST>" and (http.request.uri.path in {"/api/oauth/register" "/api/oauth/token" "/api/oauth/revoke" "/.well-known/openid-configuration"} or starts_with(http.request.uri.path, "/.well-known/oauth-")))
```

アクション(両ルールとも):All managed rules、Super Bot Fight Mode ルール(プラン依存)、Browser Integrity Check に対して **Skip**。まず 6.1 の Events エントリが示すサービスだけをスキップしてください。ホスト型クライアントは非ブラウザの User-Agent を送り、チャレンジを解決できません。

`/api/mcp` と `/oauth/authorize` は保護を維持してください:ルールに追加しないでください。これらのパスは設計上未認証(クライアント登録、ディスカバリ)であり、補償統制はアプリ内の IP 単位リミッター、リダイレクトホスト許可リスト、拒否監査です。

### 6.3 Cloudflare クライアント IP を信頼する

まずオリジンポートをバインドし(6.7)、次に本番環境で `CO_NEWBIZ_TRUST_PROXY_HEADERS=cloudflare` を設定します。登録レート制限(1 IP あたり 1 時間 20 回、メモリ内、再起動でリセット)が `CF-Connecting-IP` をキーとするようになります。これがないと、トンネル背後のすべてのクライアントが 1 つのバケットを共有することがあります。

### 6.4 リダイレクトホスト許可リスト

`CO_NEWBIZ_OAUTH_REDIRECT_HOST_ALLOWLIST` はカンマ区切りのホスト一覧です。ループバックホストは常に許可されます。ブロックされたホストは 403 ではなく 400 `invalid_redirect_uri` を返します。

- 本番で設定してください。これがないと任意の `https` リダイレクトホストがクライアントを登録でき、フィッシング同意のリスクが生じます。
- 候補ホスト:`chatgpt.com`、`claude.ai`、`claude.com`。設定前に実際に使うコネクタに対して各自確認してください。
- 管理者がデプロイ環境で設定します。アプリケーションは設定しません。

例(先にホストを確認):

```text
CO_NEWBIZ_OAUTH_REDIRECT_HOST_ALLOWLIST=chatgpt.com,claude.ai,claude.com
```

サーバーは予約済みクライアント名も拒否します。`client_name` が ChatGPT や OpenAI、Claude や Anthropic、Gemini や Google、または co-newbiz を含む場合は、すべてのリダイレクトホストがそのブランドに属するときに限り受け付けます:

| ブランド | 許可するリダイレクトホスト |
|---|---|
| ChatGPT / OpenAI | `chatgpt.com`、`openai.com` |
| Claude / Anthropic | `claude.ai`、`claude.com`、`anthropic.com` |
| Gemini / Google | `gemini.google.com`、`google.com` |
| co-newbiz | アプリケーション自身のホスト |

拒否は 400 `invalid_client_metadata` と監査理由 `reserved_client_name` を返します。実際の ChatGPT と Claude.ai の登録は影響を受けません。

### 6.5 拒否理由コード

各拒否は `oauth_dcr_refused` 行を書き、次の理由のいずれかを持ちます:

| 理由 | 意味 |
|---|---|
| `rate_limited` | IP 単位の登録上限に達した(HTTP 429) |
| `body_not_json` | リクエスト本文が有効な JSON でない |
| `body_not_object` | JSON 本文がオブジェクトでない(配列、文字列、null) |
| `response_type_unsupported` | `response_types` が `["code"]` 以外 |
| `grant_unsupported` | `grant_types` に `authorization_code` が含まれない |
| `redirect_host_not_allowed` | リダイレクト URI のホストが許可リストにない(6.4) |
| `reserved_client_name` | `client_name` が予約ブランド名を使い、リダイレクトホストがそのブランドに属さない(6.4) |
| `invalid_client_metadata` | 登録エンジンがクライアントメタデータを拒否した |
| `invalid_redirect_uri` | 登録エンジンがリダイレクト URI を拒否した |

### 6.6 提供されるディスカバリ URL

- `/.well-known/oauth-authorization-server`(`/api/mcp` サフィックス付きも)
- `/.well-known/openid-configuration`
- `/.well-known/oauth-protected-resource/api/mcp`

### 6.7 プロキシヘッダーを信頼する前にオリジンポートをバインドする

アプリのポートを全インターフェースに公開するデプロイ(`docker-compose.yml` の公開ポートを参照)は露出しています。ポートに直接到達できる呼び出し元は `X-Forwarded-For`、`CF-Connecting-IP`、`X-Forwarded-Proto`、`cf-ray` を偽造できます。次の順序で対応します:

1. ポートをループバックのみで公開する(`127.0.0.1:<APP_PORT>:<APP_PORT>`)、または `cloudflared` を compose ネットワークに置きポート公開をやめます。これは管理者の変更です。オーナーの承認なしにポートを変更しないでください。
2. その後でのみ `CO_NEWBIZ_TRUST_PROXY_HEADERS=cloudflare` を設定します(6.3)。
3. LAN 上の別のホストから `http://<host>:<APP_PORT>` が拒否されることを確認します。

監査行の `cf_ray` 値が信頼できる証拠になるのは手順 1 の後だけです。

### 6.8 監査仮名キー

本番環境で `CO_NEWBIZ_AUDIT_IP_HMAC_KEY` を設定します。シークレットなので git にコミットしないでください。これがないと `oauth_dcr_refused` 行に `ip_hash` が入りません。これがあると `ip_hash` はクライアント IP のキー付き仮名となり、キーなしでは復元できません。

## 関連画面

- `연결된 앱` / Connected Apps(`/settings`) — ユーザーが自分のトークンを発行・失効する場所。
- `연결된 앱 관리` / Connected apps (admin)(`/admin/connected-apps`) — 登録済み OAuth クライアントの管理コンソールによるフリート一括停止/開始。[管理者マニュアル](admin-manual_ja.md) 7 節を参照。
- `docs/runbooks/deployment.md` — ローテーション要件のためにここへリンクするリリース手順。
- `docs/architecture/mcp-integration.md` — アーキテクチャとクライアント登録。
- `mcp-user-guide_ja.md` — このガイドのユーザー向け対応版。
