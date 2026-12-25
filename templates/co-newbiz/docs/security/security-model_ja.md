---
lang: ja
counterpart: security-model.md
---
# セキュリティモデル — co-newbiz

**担当者**: security-engineer(legal-counsel、compliance-officerと共同)
**正式設計**: design v1.0 §4-9-1(タスク 4.5)、ADR-0038/0039/0040/0012
**ステータス**: Stage 5 — コントロールを実装済み(Waves 5.5-5.7)で、下記の信頼境界図に照らして再検証済み(Wave 5.9、`docs/security/security-baseline.md` §1に基づく四半期ごとの脅威モデル更新の初回)。図の作成時(Stage 4)以降、新たな信頼境界は導入されていない。REST API層(Wave 5.6A)、web SPA(Wave 5.6B)、MCPサーバー(Wave 5.7A)はすべて、図のとおりリポジトリ層に集約される。下記§9に、各コントロールの再検証の証拠を記録する。

## 1. 信頼境界

```
[AI Client (Claude/Antigravity/Codex)] --stdio--> [MCP server] --REST--> [API layer] --repo layer--> [DB]
[Web Browser] --HTTPS--> [API layer] --repo layer--> [DB]
[CLI] --direct or REST--> [API layer / DB via repo layer]
```

**単一の適用ポイント**: 上記のすべての経路は、プロジェクトメンバーシップによるフィルタリングのためにリポジトリ層(`db/repositories/*.ts`)に集約される(FR-SEC-03)。そのポイントより上位の信頼境界が、リポジトリ層と乖離し得る独自の認可ロジックを持つことは許されない。

## 2. STRIDE脅威マトリクス

| 脅威 | 攻撃経路 | コントロール |
|---|---|---|
| **なりすまし** | 盗まれたセッションCookie / APIトークン | トークンのハッシュ化保存、`httpOnly`+`secure`+`SameSite=Lax` Cookie、パスワードリセット時のセッション失効(FR-SEC-09) |
| **なりすまし** | エージェントサービスアカウントへのなりすまし | エージェントサービスアカウントは一切存在しない — エージェントは呼び出し元ユーザーのセッションを継承する(設計上譲れない境界 #1、FR-SEC-08) |
| **改ざん** | リポジトリ層を迂回するDBへの直接書き込み | すべてのアクセスは`db/repositories/*.ts`を経由し、迂回クエリ経路をコードレビューと静的スキャンで確認する(FR-SEC-03) |
| **改ざん** | 監査ログの削除または正規の経路外での行の書き換え | 追記専用の`audit_log`、adminを含むいかなるDBロールにもDELETE権限を付与しない(FR-SEC-07、ADR-0012)。さらに、改ざんを検出できるハッシュチェーン(migration 0235、ADR-0240、HMAC-SHA256は任意)を読み取り専用の`verify-audit-chain.ts`で検証する。末尾の切り詰め(行を削除し、headを整合するように書き換えること)は、ホスト外に固定されたheadのダイジェストと照合する場合にのみ検出可能 |
| **否認** | ユーザーが機密性の高い操作を行ったことを否認する | 機密テーブルへの読み取りアクセス時に`data_access_log`(書き込み時だけではない)、すべての書き込み時に`audit_log` |
| **情報漏えい** | 非メンバーがプロジェクトの存在を列挙・発見する | メンバーシップはデフォルトで拒否し、非メンバーには403ではなく404を返すことで、存在自体を漏らさない(FR-SEC-01) |
| **情報漏えい** | メンバーでないまま`admin`ロールを使って取引データを閲覧する | 二軸モデル(ロール × メンバーシップ)— adminはシステム管理権限のみを付与する(FR-SEC-02) |
| **情報漏えい** | 個人の報酬データの露出 | `comp_benchmark`に個人レベルの行はなく、`executive_ref`はロールベースのキーであり、実名は決して使用しない(FR-SEC-05、FR-MA-06) |
| **情報漏えい** | MNPIプロジェクトデータが権限のないAIクライアントに渡る | `mnpi_flag`はデフォルトのMCPレスポンスからプロジェクトを除外し、スコープを限定したトークンによる明示的な上書き自体も監査される(FR-SEC-06) |
| **情報漏えい** | 管理コンソールを通じたAPIキー値の露出 | コンソールには存在の有無と最終成功時刻のみが表示される — UIにはキー値を表示できるフィールドが存在しない(design §4-9) |
| **情報漏えい** | Wall-groupによって除外されたユーザーが、間接的な経路(レポートリンクなど)を介してプロジェクトにアクセスする | `wall_group` 除外は、プライマリプロジェクトエンドポイントだけでなく、メンバーシップと同じリポジトリ層で適用される(FR-SEC-04) |
| **サービス拒否** | 制御されていないアウトバウンド取得ループ | `ensure_fresh()`のキャッシュ優先設計 + すべてのアウトバウンド呼び出しに対する`safeFetch()`のSSRFガード(FR-DATA-05/06) |
| **サービス拒否** | 無制限のMCP書き込みツール呼び出し | ✱印のツールには、読み取りツールの制限より厳しいトークン単位のレート制限を適用(`docs/architecture/mcp-integration.md` §5) |
| **権限昇格** | 免除承認ロールの混同 | 承認ロール表は層ごとに固定(regulation=Group IC、procedure=process-governance-manager、checklist item=domain lead) — より低い権限の主体は設定を変更できない(`docs/governance/governance-operations.md` §2) |
| **権限昇格** | MCPツールのスコープ拡大 | OpenAPI SSOTの乖離チェック(`docs/architecture/mcp-integration.md` §6) — 対応するRESTエンドポイントのないツールが公開されるとCIが失敗する |

## 3. データの分類と取り扱い

| 機密性 | 例 | 管理策 |
|---|---|---|
| 制限対象(MNPI) | `mnpi_flag=true` プロジェクトデータ | `insider_list`、完全なアクセスログ記録、MCPのデフォルト除外、アクセス時の通知バナー |
| Confidential | 役員報酬、個々の従業員の給与 | 可能な場合は集計データのみを保存、ロールベースの代替キー、APIアクセスには昇格されたロールが必要 |
| Internal | 案件の財務情報、DDの調査結果、MNPI以外のプロジェクトデータ | プロジェクトのメンバーシップによるアクセス制御 |
| Public(ワークスペース内) | 用語集、解釈レジストリ | プロジェクト単位のスコープ設定は不要 |

## 4. 認証とセッションのセキュリティ

- PBKDF2-HMAC-SHA256、210,000回の反復、16-byteのソルト、32-byteのキー(OWASP 2023)— `scripts/lib/auth.ts`(ADR-0009)から再利用。
- 平文のパスワードは、エラーメッセージや監査ログのペイロードを含め、一切ログに記録されない。
- パスワードのリセット:管理者が一時パスワードを設定 — `must_change_password=1` + 既存のセッションを失効 — ユーザーは他の操作を行う前に、全画面の変更フローを必ず通過 — 新しいパスワードを`password_history`に照らして確認。
- N回の失敗後にアカウントをロックアウト:30-minuteのクールダウン期間は監査されるが、正しいパスワードでは引き続き認証され、すべての失敗に対して一律の`invalid_credentials`が返される(T-20261208-006 class 2)— 未認証の第三者が既知のアカウントをロックアウトして利用不能にすることはできず、ロック状態やロック解除時刻を知ることもできない。セッションはサーバー側(DB)に保存され、強制終了が可能。
- レート制限とロックアウトの識別情報:Cloudflareが設定する`CF-Connecting-IP`は、`CO_NEWBIZ_TRUST_PROXY_HEADERS=cloudflare` **かつ** リクエストに、`CO_NEWBIZ_EDGE_SECRET`と一致するエッジが注入した`X-Co-Newbiz-Edge`シークレットが含まれる場合にのみ使用される(タイミングセーフ)。それ以外の場合は、フェイルクローズする共通の単一バケットを使用 — X-Forwarded-Forは一切信頼しない(T-20261208-006 class 1、T-20261208-007 item 1、デプロイの前提条件は`docs/runbooks/deployment.md` §8)。
- 認証イベントの監査元情報と匿名センチネル(migration 0234、設計`2026-12-21-auth-audit-findings-remediation-design`):認証イベントの`audit_log`行には、信頼できる元情報メタデータを含める(`ip`は信頼できるエッジ識別情報からのみ取得、`user_agent`、`route`、長さを制限した`detail`、サニタイズされた`attempted_user_id`)。認証前の失敗(`login_failed` / `account_locked` / `auth_denied.unauthorized`)には固定の`(anonymous)`アクターセンチネルを使用する。呼び出し元が選択したユーザーIDは、サニタイズされたデータとして`target` / `attempted_user_id`にのみ記録し、`actor_user_id`としては決して記録しない。中央ゲートでの拒否(スコープ、CSRF、パスワード変更必須、人間のみ、管理者および業務ロールの各チェック)は`auth_denied.<code>`行として監査され、60 sの時間枠内で信頼できる識別情報バケット + ルートプレフィックス + コードごとに重複排除される。ヘッダー、cookie、ベアラートークン、パスワードは一切記録されない。ルート固有の認可拒否(ロール、セッション、エージェント境界、インサイダー、権限付与、リード、メンバーシップの各チェック)は、外部へのレスポンスをバイト単位で同一に保ちながら、同じ重複排除・失敗処理経路を通じて`auth_denied.<code>`行を追加する。
- 改ざんを検知できる`audit_log`ハッシュチェーン(migration 0235、ADR-0240、設計`2026-12-22-audit-followups-design` §4):追記専用トリガーは引き続き基本的な制御となる。migration 0235以降に`appendAudit`を通じて書き込まれるすべての行は、直前の行の完全な`row_hash`(デフォルトでは`sha256:<hex>`、`CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY` / `CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS`が設定されている場合は`hmac-sha256:<keyId>:<hex>`)にリンクされ、シングルトンの`audit_log_chain_head`は同じ直列化されたトランザクション/セーブポイント内で更新される。0235より前の行はNULLのまま残り、検証不能なレガシープレフィックス(`legacy_prefix_rows`)として正直に報告され、書き換えられることはない。HMACの設定は、キーがまったく設定されていない場合にのみ、一度だけ警告を出してキーなしのSHA-256にフォールバックする。不正または不完全な設定ではフェイルクローズし、キーローテーション時には古いIDをキーマップに残すことで、古い行も引き続き検証可能にする。読み取り専用の`verify-audit-chain.ts`は、行の改ざん、シーケンスの欠落、リンクの断絶、ヘッドの不一致、レガシープレフィックスの件数変更を検出し(終了コード1)、スキーマ/キーの設定エラーを報告する(終了コード2)。キーなしのチェーンでも単純な編集による改ざんは検知できる。本番環境ではHMACを設定し、`--require-hmac`を指定して実行すべきである。制限:データベースファイルへの書き込みアクセス権を持つ攻撃者は、チェーンの末尾部分を削除し、`audit_log_chain_head`を整合するように書き換えることができる。末尾の切り詰めは、外部に固定されたヘッドダイジェストとの照合によってのみ検出できるため、運用者は`verify-audit-chain.ts --json` `head_seq`/`head_hash`を定期的にホスト外に記録すべきである。
- 動的パス上の不正なパーセントエンコーディングは、ルートマッチングが`params`をデコードする前に、`app/web-next/proxy.ts`によって400で拒否される。プロキシはまた、エラーレスポンスを含むすべてのレスポンスにセキュリティヘッダーのベースラインを付与する(T-20261208-007 items 2–3)。
- パブリックエッジとブラウザーの制御(設計 `2026-12-18-web-assessment-residual-remediation-design`):
  - `/_next/image*` はプロキシで 404 JSON エンベロープを返してブロックされる(プレフィックス一致は `/_next/imageX`、サブパス、エンコードされた変種を対象とする)。`images.unoptimized: true` により、Next 自体のオプティマイザーハンドラーは最適化前に 404 を返す(FIND-0031)。`next/image` の使用箇所はない。
  - パブリック OAuth/well-known エンドポイント(`/api/oauth/register`、`/api/oauth/token`、`/api/oauth/revoke`、`/.well-known/*`)は、明示的な CORS オリジン許可リスト(`CO_NEWBIZ_PUBLIC_ORIGIN` および `CO_NEWBIZ_MCP_ALLOWED_ORIGINS`)を使用する。許可されたリクエストの `Origin` は正規化された形式でエコーされ、すべてのレスポンスに `Vary: Origin` が付与され、`Access-Control-Allow-Origin: *` と `Access-Control-Allow-Credentials` は出力されない。ブラウザー以外のクライアント(`Origin` なし)は影響を受けない(FIND-0032)。
  - API 以外のすべてのページ/RSC の `GET`/`HEAD` リクエストは、信頼されたクライアント識別情報ごとに二つのスライディングウィンドウを用いてプロキシでレート制限される(`resolveClientIdentity`、エッジの信頼がない場合はフェイルクローズの共有バケット):10 s あたり 120 リクエスト、60 s あたり 1200 リクエスト。いずれかの制限を超えると、`Retry-After` と `Cache-Control: no-store` を伴う 429 が返される。リクエストヘッダーは検査されない(`RSC`/`Next-Router-Prefetch` はプロキシの前で除去され、偽装されたヘッダーでは回避できない)。静的アセット、`favicon.ico`、`/_next/image*`、`/api/health` は対象外となる(FIND-0015 の SSR 部分)。
- リクエスト受信とクライアントバージョンの制御(設計 `2026-12-19-web-assessment-final-residuals-design`):
  - プロセス全体の `node:http` プリロードは、`CO_NEWBIZ_REQUEST_TIMEOUT_MS`(デフォルト 15000 ms)と `CO_NEWBIZ_HEADERS_TIMEOUT_MS`(デフォルト 10000 ms)でリクエスト受信フェーズに制限を設ける。その `request` イベントタイマーはリクエストボディの受信フェーズが完了したときにのみ解除される(レスポンス完了時ではない)。そのため、停滞したアップロードには 408 JSON + `Connection: close` + ソケットの切断が行われる一方、長時間のストリーミングレスポンスは中断されない(FIND-0015 の停滞したアップロードに関する部分)。
  - クライアントチャンクは Turbopack ローダーを介して Next/React フレームワークの正確なバージョンを `0.0.0` に置き換える(シンボルキーの整合性は維持され、より大きな数値リテラルは保持される)。開発用ソースマップの `sourcesContent` には元のバージョンが残る場合がある(開発時のみの残存事項)。`/.well-known` の発行者ホスト名は、仕様上必要な許容済みの残存事項として残る(FIND-0018)。

## 5. 個人データの最小化(ADR-0039)

- 集計情報で足りる場合、個人識別子は収集しない。
- 保持期間:取引の終了/完了からNか月間 — `retention_policy`によって自動削除。
- 越境移転:海外M&Aでは、文書化された移転の根拠が必要であり、該当する`region-profiles/<ISO2>.yaml`のエントリに記録する。
- 報酬データに関わるすべての分析/統計クエリには仮名化されたビュー(`v_comp_anonymized`)を使用する — その目的でのテーブルへの直接アクセスは、権限を持つロールであっても許可されない。

## 6. MNPIの取り扱い(ADR-0040)

- `mnpi_flag=true`はプロジェクトの分類時に`legal-counsel`によって設定され、推定されない。
- `insider_list`は自動生成され、維持される。メンバーシップの付与/取り消し自体も監査ログに記録される。
- MNPIのフラグが付いたすべてのプロジェクト画面/レスポンスにアクセスバナーを表示する。
- MCPはデフォルトで除外し、監査対象のスコープ付きトークンによる上書きを認める(上記§2)。
- MNPIフラグが設定されたプロジェクトでは、共有リンクの作成が拒否される — POST `/api/projects/:id/share-links`は403 `mnpi_share_blocked`を返す(レビュー F-11、2026-11-22):共有リンクは認証なしで外部に配信する手段であるため、インサイダーであるかどうかにかかわらず、MNPIが共有リンクを通じて外部に出ることはない。

## 7. 検証(設計§12の前方参照 —「One Gap and It Fails」)

1. 非メンバーとしてログインし、対象プロジェクトが一覧、検索、直接のAPI呼び出し、レポート、MCPツールの応答の**いずれにも**表示されないことを確認する。
2. プロジェクトのメンバーシップを持たない`admin`としてログインし、案件データに引き続きアクセスできないことを確認する。
3. 細工したクエリを使ってリポジトリ層のバイパスを試み、それが拒否されるか、そのようなコードパスが存在しないことを確認する。
4. テストプロジェクトに`mnpi_flag=true`を設定し、`insider_list`が自動入力され、すべてのアクセスがログに記録され、スコープのないMCPトークンへの応答にそのプロジェクトが含まれないことを確認する。
5. `comp_benchmark`に個人単位で行を挿入し、スキーマまたは制約によって拒否されることを確認する(単なるlint警告ではないこと)。
6. `management_package.executive_ref`に実名を入力し、拒否されることを確認する。
7. admin/DB-ownerを含む任意のロールで`audit_log`の削除を試み、どの経路でも成功しないことを確認する。
8. DBの直接ダンプからパスワードを復元し、不可能であることを確認する(ハッシュのみを保存し、正しいアルゴリズムを使用)。

## 8. Wave 5.9 検証状況(初回の四半期脅威モデル更新)

`docs/security/security-baseline.md` §1の四半期ごとの実施頻度に従い、前回のレビュー以降のスキーマ/API変更について、信頼境界図(§1)に照らして再確認した。この文書を読み直しただけではなく、ビルドとテストが完了したコードを対象に実際に実施した。

| # | §7 検証項目 | 証拠 |
|---|---|---|
| 1 | 非メンバーには、どのサーフェス上でもプロジェクトが見えない | `tests/unit/security.test.ts` §7-1(リポジトリ層);`tests/unit/mnpi-mcp-exclusion.test.ts` (a) — 稼働中のREST + MCPによる制御:実際のプロセス内MCP/REST経路において、プロジェクトはマシンプリンシパルの一覧に表示されず、その詳細ディスパッチは`not_found`に解決される(REST + MCP層;エビデンスは2026-11-22に再生成。前の行が参照していたapi.test.ts/mcp.test.tsのアンカーは、ADR-0094/ADR-0069によるサーフェスの変更後は存在しない) |
| 2 | メンバーではない管理者には案件データが一切見えない | `tests/unit/security.test.ts` §7-2(リポジトリ層);`tests/unit/admin-business-read-guard.test.ts` "admin -> 403 role_forbidden"(稼働中のビジネスルートに対するADR-0146の中央ガード — 現在のツリーに対して2026-11-22にエビデンスを再生成) |
| 3 | リポジトリ層のバイパス経路は存在しない | `tests/unit/security.test.ts` §7-3は`project.repository.ts`のエクスポート関数の集合が正確に`createProject`/`getProjectIfVisible`/`listVisibleProjects`であることを検証する — バイパス用のエクスポートが追加されると、このテストは失敗する |
| 4 | MNPI:`insider_list`は自動入力され、アクセスは記録され、スコープ指定のないMCP応答から除外される | `tests/unit/security.test.ts` §7-4(リポジトリ層);`tests/unit/mnpi-mcp-exclusion.test.ts` — プリンシパルに応じて組み込まれた除外に対する、稼働中のMCP/REST制御(lib/project-visibility.ts、FR-SYS-02):(a) フラグ付きプロジェクトはデフォルトでbearer/MCPの一覧と詳細に表示されない、(b) 明示的な`include_mnpi`によるオーバーライドの下では表示され、`mnpi_scope_override`の監査行が記録される、(c) Webセッションは変更されない(エビデンスは2026-11-22に再生成、レビューF-2 — 前の行が参照していたapi.test.ts/mcp.test.tsのアンカーは稼働中のツリーに存在しない) |
| 5 | `comp_benchmark`の個人単位の粒度はスキーマによって拒否される | `tests/unit/security.test.ts` §7-5(`PRAGMA table_info`はlint警告ではなく、k-匿名性のCHECKを確認する) |
| 6 | `management_package.executive_ref`の実名は拒否される | `tests/unit/security.test.ts` §7-6(バイトベースの代理キーCHECK) |
| 7 | `audit_log`はいかなるロールでも削除できず、改ざんは検出される | `tests/unit/security.test.ts` §7-7(DBトリガーによる拒否);API層にも削除ルートはない — `app/web-next/app/api/admin/audit-log/route.ts`はGETのみを提供し(読み取り専用のコンソールサーフェス)、ルート監査スキャン(audit-variant.ts、FR-SEC-07)は追記を伴わない状態変更型の監査ログルートを検出する。強制レイヤーは一つではなく二つ独立している(エビデンスパスは2026-11-22に再生成;`app/server/`はADR-0069によって削除された)。チェーンの改ざん/欠落/先頭/レガシー件数の検出:`tests/unit/audit-chain.test.ts`、`tests/unit/verify-audit-chain.test.ts`、`tests/unit/migration-0235-audit-log-chain.test.ts` |
| 8 | DBダンプからパスワードを復元できない | `tests/unit/security.test.ts` §7-8(ハッシュのみを保存し、単に「ハッシュが存在する」だけでなくPBKDF2-HMAC-SHA256を確認) |

上記の番号付きリストに含まれないコードに対するSTRIDE行の抜き取り確認:

- **DoS / 無制限のMCP書き込みツール呼び出し**:`mcp/co-newbiz/shared/rest-client.ts`には読み取り(60/min)と書き込み(10/min)で別々のトークンバケットがあり、`tests/unit/mcp.test.ts`のスコープ強制テストで確認されている
- **権限昇格 / MCPツールのスコープ拡大**:MCP層はRESTクライアントにすぎない(ADR-0011 — DBへの直接アクセスはなく、ADR-0070に従い強制ポイントはNext.js内にある) — すべてのツールハンドラーはRestPortの接続部を通じてRoute Handlerサーフェスに到達する(`mcp/co-newbiz/shared/rest-port.ts`、ADR-0154):`/api/mcp`のInProcessRestPortは、stdioサーバーのHttpRestPortがbearer認証されたREST経由で到達するのと同じ`app/web-next/app/api/**`ハンドラーを呼び出す(`app/server/`はADR-0069によって削除された)。そのため、権限チェック、監査、MNPIの除外は単一のREST強制層に留まる(エビデンスパスは2026-11-22に再生成)。ADR-0234は、信頼境界やDB経路を追加せずにMCP契約を拡張する(記述のみの型付き本文スキーマ、MCPアノテーション、スコープを考慮する`tools/list`、abort/TTLを備えた所有者スコープのインメモリ非同期ジョブ)。ジョブのメタツールはRESTルートを持たない読み取り種別であり、対象ツール自体のスコープ、検証、人間専用の拒否処理は引き続き`callTool`を通じて実行される
- **改ざん / 監査ログの削除**:上記項目7のとおり二重に確認済み(DBトリガー + APIルートなし)

今回の再確認では、§2に記載された制御に退行や未実装は見つからなかった。Waves 5.6-5.9の実際の実装によって、新たなSTRIDE行を必要とする信頼境界は導入されなかった。

## 9. 関連事項

- `docs/security/security-baseline.md` — 定期的な運用セキュリティのサイクル(スキャン、パッチ適用、アクセスレビュー)
- `docs/architecture/api-spec.md` §1 — このモデルが根拠を示すアクセス制御ルール
- `docs/architecture/db-schema.md` §9 — このモデルが管理する情報保護表
- `docs/runbooks/backup-restore.md` — この四半期ごとの更新に対応するDR訓練
