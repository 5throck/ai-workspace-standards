---
lang: ja
counterpart: security-baseline.md
---
# セキュリティベースライン — co-newbiz

**担当**: security-engineer
**正式採用された設計**: design v1.0 §4-12(タスク 4.5)、`docs/security/security-model.md`
**ステータス**: Stage 5 — Wave 5.9で実行可能となり、初回実行済み。§1の週次の依存関係・シークレットスキャン(`gitleaks detect`、98コミット中漏えい0件)と§1の四半期ごとの脅威モデル更新(`docs/security/security-model.md` §8、Wave 5.7Aまでのすべてのスキーマ/API変更に照らして再検証)は、どちらも意図として文書化されただけでなく、このwaveで実際に実行された。Stage-5と記された残りの行(月次・年次の項目で、スケジューラに依存)は、`docs/governance/ops-cadence.md`に従ってそれぞれの予定日に開始され、初回の実行期日はまだ到来していない。

## 1. 定期的な実施サイクル(`docs/governance/ops-cadence.md` §1の表構造を再利用)

| 頻度 | タスク | 担当 |
|---|---|---|
| 毎週 | 依存関係の脆弱性スキャン(`security-scan`スキル)、シークレットスキャン(gitleaks)、誤検知アラートのレビュー | security-engineer |
| 毎月 | アクセス権限のレビュー(誰がどのプロジェクトのメンバーであるか、その権限が引き続き正当か) | security-engineer、compliance-officer |
| 四半期ごと | 脅威モデルの更新(前回のレビュー以降のスキーマ/API変更に照らして`docs/security/security-model.md` STRIDEマトリクスを再検証)、DR訓練 | security-engineer、platform-lead |
| 依存関係のバージョン引き上げのたび | マージ前にCVEを確認 | release-engineer |
| §9のテーブルに関わるスキーマ変更のたび(`docs/architecture/db-schema.md`) | マージ前のセキュリティレビューが必要 — 特に情報保護テーブルについては任意ではない | security-engineer + data-architectによる共同承認 |

## 2. デプロイ前ゲート

- `security-scan` — 先に進むにはCriticalの検出結果が0件であることが必要(設計§12の検証項目)。
- `stride-threat-matrix` — 信頼境界に関わる変更については、`docs/security/security-model.md` §2のSTRIDEマトリクスに照らして再実行する。
- `sarif-exporter` — 追跡のため、検出結果をSARIFでエクスポートする。
- シークレット: APIキーは一切コミットしない。ワークスペースの既存のpre-commitフックによって`.env`/`.env.sample`の分離を強制する。

## 3. 脆弱性管理

- 依存関係の更新はワークスペースの`update-bun-packages`ツールで追跡し、上記の週次サイクルで適用する。
- 利用可能なパッチがないCritical/HighのCVEについては、security-engineerが直ちにリスク受容の判断を行い、記録する(黙って先送りしない)。

### 3.1 依存関係の鮮度: Dependabotなし(明示的な決定、2026-11-22)

このリポジトリではDependabotを意図的に有効化して**いない**(オーナーの決定、レビュー指摘F-30)。
依存関係の鮮度はCIの`dependency-audit`ジョブ(`.github/workflows/ci.yml`、
`scripts/dependency-audit.ts`)が担う。このジョブはすべてのpush/PRで実行され、適用除外を考慮し
(`.github/dependency-waivers.toml` — アドバイザリごとのREVIEWED適用除外には必須の
再確認期限が付く)、フェイルクローズである(期限切れの適用除外や消失したアドバイザリがあるとジョブは再び失敗するため、
適用除外が放置され、黙って無視される状態になることはない)。頻度: 依存関係の鮮度レビューは
**毎月**、security-engineerが適用除外の期限レビューと併せて実施する。上記の週次の行は
脆弱性スキャンを対象とし、月次の確認では、未解決のCVEがないことだけでなく、バージョンが実際に更新されているか
(バージョン引き上げの機会、古くなった固定バージョン)を確認する。GitHub側の自動
更新PR(Dependabot)は、適用除外の管理規律を迂回しながらこのパイプラインと重複することになる。
リポジトリに外部コントリビューターが加わった場合は、この決定を再検討する。

## 4. アクセス制御のレビュー

- 毎月: 有効な`project_member`の各行について、その人が引き続き必要としているか照合する。不要になったメンバーシップは、自然に期限切れになるのを待たずに取り消す。
- `wall_group`の割り当てが引き続き適切かをレビューする(例: その後解消された利益相反)。
- 管理者ロール保有者の一覧を四半期ごとにレビューする。管理者数は成り行きで増えるのではなく、設計上最小限に保つべきである。

## 5. インシデント対応

1. `sre`がトリアージを行い、重大度を分類する(インシデント対応は運用とセキュリティの両方に関わるため、`docs/governance/ops-cadence.md`の文脈から再利用)。
2. インシデントが`mnpi_flag=true`プロジェクトに関わる場合、`data_access_log`と`insider_list`の記録をインシデント記録の一部とする。後回しにはしない。
3. 本番環境でのセキュリティインシデントでは、例外なくインシデント後の分析を必須とし、その結果を四半期ごとの脅威モデル更新に反映する。
4. 監査ログの整合性に影響するセキュリティインシデントは、ログがシステムの説明責任を支える中核であることを踏まえ、デフォルトで重大度Criticalとして扱う(追記のみの強制により発生の可能性がどれほど低くても同様)。

## 6. Webhookと送信ペイロードのレビュー

- Webhookペイロード(RAG-transitionアラート、バッチ失敗通知)をレビューし、機密性の高い財務数値や報酬データが含まれないようにする。内容は概要レベルに限り、詳細には認証済みの追加API呼び出しが必要となる。

## 7. 関連項目

- `docs/security/security-model.md` — このベースラインが運用面で維持する脅威モデル
- `docs/governance/ops-cadence.md` — このベースラインの実施サイクルが組み込まれている、より広範な運用サイクル
