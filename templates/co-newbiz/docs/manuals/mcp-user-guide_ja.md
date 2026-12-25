---
lang: ja
counterpart: mcp-user-guide.md
---

# MCP ユーザーガイド — AI クライアントの接続

> **言語**: [English](mcp-user-guide.md) · [한국어](mcp-user-guide_ko.md) · **日本語**

**対象**: AI クライアント(Claude Code、Claude Desktop、Gemini CLI、Codex、Claude.ai、ChatGPT)から co-newbiz を使いたいアナリストとビューア
**対象外**: 管理者とリリース担当者(`mcp-admin-guide.md` を参照)

## このガイドが扱う内容

MCP を通じて AI クライアントを co-newbiz に接続する方法 — どの経路を選ぶか、個人用 API トークンをどう発行するか、設定スニペットをどう登録するか、ツールで何ができるか、接続に失敗したとき何を確認するか。アーキテクチャの詳細は `docs/architecture/mcp-integration.md` にあり、このガイドは使い方のみを扱います。

## 1. 経路を選ぶ

| 経路 | 用途 | 認証情報 |
|---|---|---|
| ホスト型アプリのコネクタ(OAuth) | Claude.ai や ChatGPT などのホスト型 AI アプリ | Connected Apps 画面に表示されるコネクタアドレス。個人用トークン不要 |
| 個人用 API トークン | ローカルの stdio MCP サーバー(Claude Code、Claude Desktop、Gemini CLI、Codex)または自前のスクリプト | Connected Apps 画面で発行するトークン |

**個人用 API トークンをホスト型 AI アプリに貼り付けないでください。** 個人用トークンは自分のコンピュータ上で動くソフトウェア向けです。

## 2. トークンを発行する

1. 左メニューの `연결된 앱` / Connected Apps を開きます(`/settings` はそこへリダイレクトされます)。
2. 個人用 API トークンのフォームに**ラベル**(`Label (required)`)を入力します。
3. **権限**を選びます:`read-only`(既定)または `read-write`。
4. **有効期限**を選びます:7、30、90、180 日(既定 30)。
5. **トークン発行**(Issue token)を押します。

アプリケーションが適用する制限:

- 保持できるアクティブなトークンは最大 **5 個**です。枠を空けるには 1 つ失効させます。
- **管理者はトークンを発行できません。** アナリストとビューアは発行できます。
- **ビューアには読み取り専用トークンのみ**です。`read-write` トークンにはアナリストロールが必要です。
- 発行と失効は**サインイン済みの Web セッションでのみ**行えます。トークンやエージェントがトークンを作成・失効することはできません。

トークン一覧にはステータスチップ(active、expired、revoked)と、失効までの残り日数を示す `D-n` バッジが表示されます。

## 3. 一度きりの表示

1. トークンを発行すると、ダイアログにシークレットが**一度だけ**表示されます。ダイアログを閉じると消え、二度と表示できません。
2. 今すぐコピーしてください。コピー操作は 2 つあります:トークン本体をコピーするか、設定スニペットをコピーするか(`Copy config example`、韓国語 UI では `설정 예시 복사`)。
3. 設定スニペットは `mcpServers` ブロックで、`command: bunx` と `args: ["-y", "@co-newbiz/co-newbiz-mcp"]` を持ちます。`CO_NEWBIZ_API_BASE_URL` と `CO_NEWBIZ_API_TOKEN` はあらかじめ埋め込まれています。

あなたのコンピュータに必要な前提は **bun** のみです。`.npmrc` もインストールトークンも不要です。発行したトークンは API 呼び出しを認証しますが、パッケージをダウンロードするためのものではありません。パッケージは npmjs から匿名でインストールされます:`npm view @co-newbiz/co-newbiz-mcp` は `1.0.1` を返し、tarball は認証情報なしでダウンロードできました(HTTP 200、2026-11-18 確認)。

## 4. スニペットを AI クライアントに登録する

`mcpServers` エントリをクライアントの設定ファイルに貼り付けます:

| クライアント | 設定ファイルの場所 |
|---|---|
| Claude Code | プロジェクトの `.mcp.json` |
| Claude Desktop | `claude_desktop_config.json` の `mcpServers` 配下 |
| Antigravity / Gemini CLI | `.gemini/settings.json` |
| Codex App / CLI | `~/.codex/config.toml` の `[mcp_servers.*]` 配下 |

Codex は TOML を使うため、同じ command・args・env 値を持つ `[mcp_servers.co-newbiz]` テーブルへ変換してください。ファイルを保存したあとクライアントを再起動します。このファイルにはトークンが含まれるため、シークレットとして扱ってください。

## 5. ツールにできること・できないこと

- **ツールはあなたのロールを継承します**(ADR-0146)。サーバーはあなたのトークンを REST API へ中継するだけなので、ツールはあなたができることを、あなたの権限の範囲で実行します。書き込みツールと `propose_*` ツールにはアナリストトークンが必要です。
- **`propose_*` ツールは提案の下書きのみ**を行います。提案は確認リンク(`/proposals/{id}/confirm`)を返します。人が自分の Web セッションでそれを開き、確認して確定します。正式な決定は常に人のものです。提案は 72 時間で失効します。
- **`update_market_industry`(書き込みツール)**は、部分的な `PATCH /api/market-overview/industry/{industryId}` を通じて業界の `name_ko`、`name_en`、`ksic_code`、`pinned` フラグを更新します。`read-write` スコープのアナリストトークンが必要です。変更するフィールドだけを送ります — KSIC のみの更新は `{"industryId":"<id>","body":{"ksic_code":"28121"}}` です(`name_ko` は省略)。`ksic_code` を省略すると現在のコードを維持し、`null` または空文字列でクリアします。`pinned` は真偽値です。`name_en` は S1 が英語で検索するときに使う英語名です:文字列(1〜120 文字、韓国語文字なし)を渡すとそのまま保存され常に優先されます。`null` は韓国語名からサーバーに提案を求めます。また `name_ko` を変更して `name_en` を送らない場合、保存済みの英語名が人が設定したものではない(空、旧韓国語名と同じ、韓国語文字を含む、以前の自動提案のいずれか)ときに限り、サーバーが英語名を再提案します。提案が得られない場合は名前をそのままにします。不正な英語名は 400 `invalid_name_en` を返します。不正な KSIC 形式は 400 `invalid_ksic_code`(不正な本文形式は 400 `invalid_request`)、既に使用中のコードは 409 `code_in_use` を返します。この呼び出しは MCP ツール呼び出しとして監査されます。
- **`record_market_external_reference`(書き込みツール)**は、あなたが提供する市場データソース(数値付きのレポートや統計)を、`PUT /api/market-overview/industry/{industryId}/external-reference` を通じて業界の外部参照として登録します。`read-write` スコープのアナリストトークンが必要です。本文例:`{"industryId":"<id>","body":{"source_label":"Publisher - Report title","source_url":"https://...","market_geography":"global","target_year":2030,"external_cagr_pct":6.5,"base_year":2024,"base_size_b":90}}`。`source_label`(300 文字以内)、`market_geography`(`domestic` または `global`)、`target_year`(2026 より後)は必須で、`source_url` は `http://` または `https://` で始まる必要があり(2048 文字以内)、正の `external_cagr_pct`、`external_size_b`、`base_size_b` のうち少なくとも 1 つが必要です。この記録はサインイン中のユーザーに帰属する参照であり、エージェントの調査結果ではないため、自分で確認した数値を渡してください。業界の現在のアクティブ参照を置き換え(以前のものは保持)、監査されます。必須・不正フィールドには 400、記載した CAGR とサイズ数値が年 1.5 パーセントポイント超食い違う場合は 422 `reference_incoherent` を返します。次の手順:`rerun_market_analysis` を呼び、新しい分析バージョンが参照を使うようにします。参照の廃止は Web アプリで行い、MCP からは行えません。
- **`seed_market_analysis`(書き込みツール)**は任意の `sourced_regional_model` を受け取り、新しい S1 バージョンを保存します。採用した世界アンカーを 1 つ使い、すべての出処の処遇を記録し、地域の基準値・予測値と残差を文書化します。ソース台帳とモデル化した配分は `get_market_analysis` で読みます。[ADR-0232](../adr/0232-s1-evidence-based-regional-sizing.md)
- **出版者シリーズの証拠ツール(ADR-0233)。** `inspect_market_publisher_series`(アナリスト以上の書き込み)は、境界を定めた supported publisher report の世界または地域 URL を検査し、バージョン単位の証拠実行を保存します。`get_market_publisher_evidence`(読み取り)は保存済みの実行を一覧表示するか、下書き付きで 1 件を読みます。`draft_market_publisher_model`(アナリスト以上の書き込み)は、人がレビューするためのダイジェスト紐付け済みのソース付き地域モデルプレビューを作成します。下書きの承認・却下は意図的にブラウザ専用で、MCP には公開しません。Discovery は既存の S1 バージョンとアクティブ参照を変更しません。
- **補助ソースツール(ADR-0231/0232)。** `record_market_supporting_source`(アナリスト以上の書き込み)は、URL・年・地域・市場範囲・指標基準・制約を備えた独立スコープの補助ソースを記録しますが、アクティブな外部参照は置き換えません。同一の提出は重複排除されます。`list_market_supporting_sources`(読み取り)はそれらと来歴を一覧表示します。
- **MNPI フラグ付きプロジェクトは既定で除外**され、ツールの応答に含まれません。
- **管理機能は決して公開されません**:ユーザー管理、データベース管理、バッチ・スケジュール管理、規制・手続の作成、マスターデータの訂正、S1 ソースドメインレジストリ(`/admin/source-domains`)。
- 各ツール呼び出しは REST 呼び出しと `audit_log` 行(読み取り専用呼び出しも含む)になります。

これらのツールによる AI 出力は意思決定支援です。投資助言や法的意見ではありません。

## 6. トラブルシューティング

| 症状 | 確認すること |
|---|---|
| クライアントに認証エラーが表示される | トークン一覧を開きます。ステータスチップが expired または revoked、あるいは `D-n` バッジが期限間近を示している場合は、新しいトークンを発行してクライアント設定を更新します |
| トークンを発行できない | アクティブなトークンを既に 5 個保持している、ロールが admin である(管理者はトークンを発行できない)、または Web セッションが終了している |
| 書き込みツールが 403 `role_forbidden` で失敗する | トークンまたはロールに書き込み権限がありません。ビューアは読み取り専用で、書き込みには `read-write` 権限のアナリストトークンが必要です |
| `bunx` が見つからない | bun をインストールし、クライアントを再起動します |
| ツールがデータを返さない、または接続エラーになる | `CO_NEWBIZ_API_BASE_URL` が Web アプリで使うアドレスと一致するか確認します |
| 公開直後のパッケージバージョンが見つからない | レジストリの読み取りは初回公開直後に遅れることがあります。2026-11-18 には数分間 404 を返しました。これは一度観測された事象で保証ではありません。数分後に再試行します |
| GitHub Packages の副経路が必要 | `~/.npmrc` にスコープマッピング `@co-newbiz:registry=https://npm.pkg.github.com` と、`read:packages` PAT を持つ `//npm.pkg.github.com/:_authToken=` 行を追加します。任意の GitHub アカウントの自身の PAT が使えます |

### ChatGPT / Claude.ai の接続(ホスト型コネクタ)

- **既定の動的クライアント登録を使うとコネクタ作成が HTTP 403 で失敗する。** リクエストはアプリに届く前にブロックされます。管理者に `mcp-admin-guide.md` の「Hosted connectors: DCR returns 403 (Cloudflare)」の節の対応を依頼してください。変更できるのは管理者だけで、アプリケーションは対応できません。
- **回避策として個人用 API トークンをホスト型アプリに貼り付けないでください。**
- **クライアントシークレットは空にします。** サーバーは、クライアントが要求する認証方式に関わらず、ホスト型クライアントをパブリッククライアントとして登録します(PKCE、クライアントシークレットなし)。

問題が続く場合は、トークン行のメニュー(`Copy identifier`)からマスク済みトークン識別子を管理者に送ってください。識別子はシークレットではありませんが、トークン本体はシークレットです。

## 関連画面

- `연결된 앱` / Connected Apps(`/settings`) — トークンの発行、一覧、失効。ホスト型アプリ用のコネクタアドレス。
- `/wiki` — ユーザーマニュアル wiki のアプリ内ビューア。接続アプリのウォークスルーは `docs/wiki/ko/12-공통-화면-둘러보기.md` §6 にあります。
- `docs/architecture/mcp-integration.md` — アーキテクチャ、ツールカタログ、クライアント登録。
