---
translated_from_hash: 61d47eda0446a75da3aa0ced1b7d85dcb66e234ed99ca92d886f359eaf255a62
sync_version: 4
---

**言語**: [English](README.md) · [한국어](README_ko.md) · [Español](README_es.md) · [日本語](README_ja.md)

---

# AI ワークスペース標準 (AI Workspace Standards)

> **すべてのAIコーディングツールにおけるVibe CodingおよびHarness Engineeringのマスター設定。**

このリポジトリは、ワークスペースルート以下のすべてのプロジェクトで使用される共有ワークスペース標準を定義します。ワークスペースルート（Windows: `C:\git` · macOS/Linux: `~/git`）として直接クローンするよう設計されており、すべてのプロジェクトが同じAI動作、ワークフロー、品質ルールを自動的に継承します。

## 🎥 動画概要

[![co-workspace — 動画概要](https://i.ytimg.com/vi/q_creOFes7I/maxresdefault.jpg)](https://www.youtube.com/watch?v=q_creOFes7I)

[SungHyuk Park](https://www.youtube.com/@SungHyukPark1997) による **co-workspace** の動画紹介です。

---

## これは何ですか？

現代のAI支援開発では、単なるプロンプト以上のものが必要です。すべてのAIツールがすべてのプロジェクトで従うべき**一貫性のある、強制可能な動作契約**が必要です。このリポジトリは以下を提供します：

| 関心事 | ファイル | 対象 |
|---------|---------|------|
| 共有ワークスペース標準 | [`CONSTITUTION.md`](CONSTITUTION.md) | すべてのAIツール |
| 共有エージェントインデックス（薄いディスパッチャー） | [`AGENTS.md`](AGENTS.md) | すべてのAIツール — Hermes Agentはこのファイルをネイティブに読み込みます |
| Claude Codeの動作 | [`CLAUDE.md`](CLAUDE.md) | Claude Code (CLI + Desktop) |
| Gemini / Antigravityの動作 | [`GEMINI.md`](GEMINI.md) | Gemini CLI + Antigravityエンジン |
| Codexの動作 | [`CODEX.md`](CODEX.md) | Codex (CLI + Desktop App) |
| 運用ワークフローリファレンス | [`docs/governance/agents/`](docs/governance/agents/) | すべてのAIツール（AGENTS.mdのポインターターゲット、ADR-0090） |
| 変更履歴 | [`CHANGELOG.md`](CHANGELOG.md) | すべて |

### 2つの哲学、1つの標準

**Vibe Coding** - AIが運転を握ります。開発者が意図を説明し、AIエージェント（PM → アーキテクト → デザイナー → コーダー → テスト実行者）がワークフロー全体を自律的に実行します。これらの標準は、自律的な実行を安全で監査可能に保つガードレールを定義します。

**Harness Engineering** - 開発者がループに留まります。AIツールは精密機器：外科的な編集、明示的な計画、必須のレビューゲートです。これらの標準は、AIの出力を予測可能でレビュー可能に保つハーネスを定義します。

---

### 同梱の国プロファイル (Built-in Country Profiles)

韓国管轄サポートはワークスペースに同梱されています：**KR国プロファイル**（サンプルは[`templates/co-news/docs/countries/KR.md`](templates/co-news/docs/countries/KR.md)を参照）、6つの**KRスコープの`k-*`データスキル**（法令検索`k-law`、開示`k-dart`、統計`k-kosis`、市場データ`k-krx`、マクロ金融`k-ecos`、公的データ`k-opendata`）、およびプロジェクトごとの国設定（`variant.json`の`country_config`）。プロジェクトは対象国を宣言し、KRプロジェクトはk-*スキル、韓国の規制アンカー、`.env.sample`内の国別APIキーブロックを自動的に受け取ります。国プロファイルはワークスペースルートではなくバリアント/プロジェクトごとに同梱されます — 共有リファレンスは[`templates/common/docs/country-profiles.md`](templates/common/docs/country-profiles.md)を参照してください。現在KRプロファイルを同梱しているバリアント：co-abap、co-architect、co-consult、co-deck、co-export、co-hr、co-newbiz、co-news、co-price、co-safety、co-work。

---

## 前提条件 (Prerequisites)

**このワークスペースを使用する前に**、必要なソフトウェアがインストールされていることを確認してください：

> **📖 詳細ガイド**: 完全なインストール手順とトラブルシューティングについては [Getting Started](docs/guides/getting-started.md) を参照してください。

### 必須ツール

| ツール | バージョン | 目的 | インストール |
|------|---------|---------|---------|
| **Git** | 2.x+ | バージョン管理、フック自動化 | [git-scm.com](https://git-scm.com/downloads) |
| **Bun** ⭐ | 1.x+ | TypeScriptスクリプト、プロジェクト作成（必須） | `curl -fsSL https://bun.sh/install \| bash` |

**破壊的変更**: Bunはプロジェクト作成に**必須**になりました（Python/PowerShellインラインコードに置き換え）。

### オプションツール

| ツール | 目的 | インストール |
|------|---------|---------|
| **GitHub CLI (gh)** | PR自動化 | [cli.github.com](https://cli.github.com/) |

### クイック確認

```bash
# 必須ツールの確認
git --version    # 2.x.xが表示されるはず
bun --version    # 1.x.xが表示されるはず
gh --version     # オプショナル: PR自動化
```

**ツールのインストール**: 詳細なインストール手順については [Getting Started](docs/guides/getting-started.md#-essential-software-must-have) を参照してください。

---

## クイックスタート (Quick Start)

### 0. 前提条件のインストール（未インストールの場合）

```bash
# Bunのインストール（必須）— https://bun.sh/docs/installation
curl -fsSL https://bun.sh/install | bash   # Unix/Linux/macOS
powershell -c "irm bun.sh/install.ps1 | iex"  # Windows

# インストールの確認
git --version
bun --version
```

> **注意**: `scripts/install-bun.sh`および`install-bun.ps1`は削除されました。ワークスペーススクリプトを使用する前に、[bun.sh](https://bun.sh)から直接Bunをインストールしてください。

### 1. ワークスペースルートとしてクローン

```bash
# Windows
git clone https://github.com/5throck/ai-workspace-standards.git C:\git

# macOS / Linux
git clone https://github.com/5throck/ai-workspace-standards.git ~/git
```

### 2. Claude Codeを起動

```bash
claude
```

> Gitフック（`.githooks/`）は、最初のClaudeセッション開始時に`.claude/settings.json`の`SessionStart`フックを通じて自動的に設定されます — 手動の`git config`は不要です。

### 3. 最初のプロジェクトを作成

```bash
# デフォルト（最新テンプレート、co-developバリアント）— すべてのプラットフォーム
bun scripts/new-project.ts "my-project-name"

# バリアントを指定
bun scripts/new-project.ts "my-project-name" --variant co-develop

# 特定のテンプレートバージョンを使用（利用可能: bun scripts/list-template-versions.ts）
bun scripts/new-project.ts "my-project-name" --version 0.6.0
```

#### 対応プラットフォーム（ツール8種、プロファイル4つ）

8つのAIツールは4つのプラットフォームプロファイルに対応します。`--platform`でプロファイルを選択します（ADR-0100）。

| ツール | プロファイル | 指示ファイル |
|--------|--------------|--------------|
| Claude Code CLI、Claude Code Desktop App | `claude` | `CLAUDE.md` |
| Gemini CLI、Antigravity IDE、Antigravity CLI | `antigravity` | `GEMINI.md` |
| Codex CLI、Codex Desktop App、Codex IDE extension | `codex` | `CODEX.md`、`.codex/` |
| Hermes Agent | `hermes` | `HERMES.md`、`.hermes/` |

Orcaはこれらのツールを実行するホストです。ティア固定の起動は`bun scripts/orca-dispatch.ts`を使用します（ガイド: [`docs/guides/orca-platform-integration.md`](docs/guides/orca-platform-integration.md)）。

```bash
# すべてのプロファイル（デフォルト）
bun scripts/new-project.ts "my-project-name" --platform all

# 単一のプロファイル
bun scripts/new-project.ts "my-project-name" --platform claude

# カンマ区切りのリストは、選択したプロファイルのファイルの和集合を残します
bun scripts/new-project.ts "my-project-name" --platform claude,codex
```

- `--platform`には`all`（デフォルト）、単一のプロファイル、またはカンマ区切りのリストを指定できます。`all`は他の値と併用できません。
- 選択したプロファイルのファイルはすべて残り、選択しなかったプロファイルのファイルは削除されます。共有ファイル（`AGENTS.md`、`skills/`、`.agents/`）は常に残ります。
- 旧値`both`は`all`として扱われ、警告が表示されます。
- `--platform codex`単独では`CLAUDE.md`と`GEMINI.md`も削除されるようになりました。従来の結果が必要な場合は`--platform codex,claude,antigravity`を使用してください。
- `adopt-project`と`migrate-project`も`hermes`を受け付けます。選択したリストはプロジェクトルートの`template-version.txt`に`platform=<リスト>`として記録されます（旧パス`.claude/template-version.txt`も許容）。

> **[破壊的変更 — 2026-06-11]**: `bash scripts/new-project.sh`および`.\scripts\new-project.ps1`は`bun scripts/new-project.ts`に置き換えられました（ADR-0036）。それに応じてエイリアスやCIパイプラインを更新してください。

各新規プロジェクトは、選択したテンプレートバリアントから`docs/context.md`、`AGENTS.md`、`agents/pm.md`、および必要なすべての設定ファイルとともにスキャフォールドされます。テンプレートのバージョンとバリアントはプロジェクトルートの`template-version.txt`に記録され、納品された`docs/<variant>.context.md`のフッターが同じ出典情報（`Template-Version` / `Template-Variant`）を保持してトレーサビリティを担います。

### 4. 新規プロジェクトに移動してPMキックオフを開始

**重要**: 現在のAIセッションを終了し、新しく作成されたプロジェクトディレクトリ内で新しいセッションを開始する必要があります。ワークスペースルートに留まると、AIはプロジェクト固有の設定を読み込まず、キックオフミーティングをスキップします。

**より良い結果のためのコンテキスト提供**

PMエージェントは、明確なコンテキストを提供すると最もよく機能します：
1. **プロジェクト目標** - 何を構築するか
2. **エージェントチームのヒント**（オプショナル） - 推奨される専門エージェント
3. **期待される出力** - 実装計画、デザイン、コード

```bash
# 1. 現在のAIセッションを終了（実行中の場合）
# 2. 新しく作成したプロジェクトフォルダに移動
cd "my-project-name"

# 3. 新しいAIセッションを開始してプロジェクトコンテキストを読み込む
claude
# または
agy
```

**例：テトリスゲームの構築**

```
> "TypeScriptでテトリスゲームを構築してください。専門エージェントチームを設定
> し（メカニクス用のgame-design、衝突検出用のgame-logic、レンダリング用の
>  graphics、テスト用のqa）、キックオフミーティングを開始して実装計画を
>  作成してください。"
```

これにより、PMエージェントは以下の明確なコンテキストを得られます：
- 特定の要件を理解する
- 適切なエージェントチームを設定する（デフォルトまたはカスタム）
- 集中されたキックオフアジェンダを生成する
- 承認のための具体的な計画を提示する



---

## リポジトリ構造 (Repository Structure)

```
C:\git\ (ワークスペースルート - このリポジトリ)
├── CONSTITUTION.md          # マスター標準 - 毎セッションで最初に読む
├── AGENTS.md                # 共有エージェントインデックス（薄いディスパッチャー） - すべてのAIツール
├── CLAUDE.md                # Claude Codeワークスペース動作
├── GEMINI.md                # Gemini CLI / Antigravityワークスペース動作
├── CODEX.md                 # Codex CLI / Desktop Appワークスペース動作
├── SECURITY.md              # 標準GitHub脆弱性報告ポリシー
├── CHANGELOG.md             # ワークスペースレベルの変更履歴
├── README.md                # このファイル（英語）
├── README_ko.md             # このファイル（韓国語）
├── README_es.md             # このファイル（スペイン語）
├── README_ja.md             # このファイル（日本語）
├── memory/                  # ワークスペースレベルのメモリログ
├── agents/                  # ワークスペースレベルの専門エージェント
├── skills/                  # ワークスペースレベルの再利用可能スキル
├── tests/                   # 統合および単体テストスイート
├── scripts/                 # コア自動化および監査スクリプト
├── .githooks/               # PRポリシーとルールを強制するGitフック
├── .claude/ .gemini/ .agents/ .codex/ .hermes/   # AIツールプラットフォームディレクトリ（設定、スキルミラー、スラッシュコマンド）
├── Handbooks/               # 公開学習ハンドブックのローカルソース
├── .trail/                  # リポジトリコンテキストグラフのインデックス/キャッシュ（Trail, ADR-0076）
├── schemas/                 # 共有JSONスキーマ
├── tickets/                 # ガバナンス決定チケット
├── docs/                    # ガバナンス文書 — マニフェスト: docs/README.md
│   ├── governance/agents/   #   運用ワークフローリファレンス
│   └── standards/           #   標準 (LLMインタラクション標準, ADR-0098)  # 運用ワークフローリファレンス（AGENTS.mdのポインターターゲット）
└── templates/               # バージョン管理されたAIプロジェクトテンプレート (co-develop, co-design, etc.)
    ├── common/              # すべてのバリアントで共有されるスクリプト、フック、スキル
    ├── co-develop/          # ✅ 安定 — フルソフトウェア開発エージェントチーム
    ├── co-design/           # ✅ 安定 — UI/UXデザイン専門エージェントチーム
    ├── co-work/             # ✅ 安定 — 一般コラボレーション・ドキュメントエージェントチーム
    ├── co-security/         # ✅ 安定 — レッドチーム・脅威モデリングエージェントチーム
    ├── co-consult/          # ✅ 安定 — 戦略コンサルティング・分析エージェントチーム（KR国プロファイル同梱）
    ├── co-deck/             # ✅ 安定 — 講義・プレゼン資料制作エージェントチーム
    ├── co-game/             # ✅ 安定 — HTML5 Canvasゲーム開発エージェントチーム
    ├── co-export/           # 🔶 ベータ — 輸出入貿易コンプライアンスエージェントチーム（KR国プロファイル同梱）
    ├── co-news/             # 🔶 ベータ — 経済・金融ジャーナリズムエージェントチーム（KR国プロファイル同梱）
    ├── co-abap/             # ✅ 安定 — SAP ABAP開発エージェントチーム
    ├── co-hr/               # 🔶 ベータ — 労務・HRコンサルティングエージェントチーム（KR国プロファイル同梱）
    ├── co-safety/           # 🔶 ベータ — EHS/GxPコンプライアンスプラットフォームエージェントチーム（KR国プロファイル同梱）
    ├── co-price/            # 🔶 ベータ — 多業種対応の価格管理・コンサルティングシミュレータ（KR国プロファイル同梱）
    ├── co-newbiz/           # 🔶 ベータ — 実行可能なWebアプリケーションを備えた新規事業レビューチーム（KR国プロファイル同梱）
    ├── co-architect/        # 🔶 ベータ — 建築設計事務所向けコラボレーションエージェントチーム（KR国プロファイル同梱）
    ├── co-learning/         # 🔶 ベータ — 学習・評価ワークフローエージェントチーム（co-develop派生）
    └── co-utility/          # 🔶 ベータ — スタンドアロン ユーティリティ/ツールアプリエージェントチーム（adoption-only; QuickDL案件由来）
```

各サブプロジェクトは独自のディレクトリとGitリポジトリに存在します：

```
C:\git\
├── my-project\              # 独立したGitリポジトリ
│   ├── docs/context.md      # プロジェクトナレッジ（すべてのAIツール）
│   ├── AGENTS.md            # エージェントインデックス
│   ├── CLAUDE.md            # プロジェクトレベルのClaude Codeオーバーライド
│   └── GEMINI.md            # プロジェクトレベルのGeminiオーバーライド
└── another-project\         # 別の独立したGitリポジトリ
```

> **`Projects/` ディレクトリ（存在する場合）**: 一部のワークスペースのクローンでは、ローカルの
> 利便性のためだけに、サンプル/参照用プロジェクトをこのリポジトリの作業ツリー内
> `Projects/<name>/` に配置しています。各プロジェクトは `templates/co-*/` からスキャフォールド
> された、独自の `.git/`・リモート・履歴を持つ完全に独立したGitリポジトリです — ここに配置されて
> いるからといって、このリポジトリの一部になるわけではありません。これらはこのリポジトリ自体の
> ツールの対象外です。ワークスペースレベルのスクリプト・テスト・監査は `Projects/*` を読み書き
> したり再帰的に走査したりしてはいけません（例: ワークスペースルートでスコープ指定なしの
> `bun test` を実行すると、ネストされたすべてのプロジェクトのテストスイートまで巻き込まれます —
> スコープ指定のない再帰グロブではなく、`bun run test` → `tests/` のようにこのリポジトリ自体の
> ディレクトリにスコープを絞ったコマンドを使用してください）。

---

## セッション開始チェックリスト (Session Start Checklist)

すべてのAIセッションは、このチェックリストを実行することから始まります（`CONSTITUTION.md`で定義）：

0. `git config core.hooksPath .githooks`
1. `CONSTITUTION.md`を読む（このワークスペース標準）
2. プロジェクトの`docs/context.md`を読む（ワークスペースルートではスキップ — `CONSTITUTION.md`がカバーします。）
3. `AGENTS.md`を読む（共有エージェントインデックス — 薄いディスパッチャー; ガバナンスリファレンスへのポインターテーブルに従う）
4. `memory/MEMORY.md`で最近の変更を確認
5. `docs/context.md ## Session Start Skills`からスキルを読み込む（ワークスペースルートではスキップ — `CONSTITUTION.md`がカバーします。）

> **Hermes Agentユーザー向け**: `hermes config set context_file_max_chars 100000`を一度実行してください（AGENTS.mdはデフォルトの20kコンテキスト上限を超えます）。また、プロジェクトルートを`skills.trusted_project_dirs`に追加してください — ADR-0088/0090を参照。

---

## マルチエージェントワークフロー (Multi-Agent Workflow)

このワークスペースの各テンプレートバリアントは、その目的に特化して高度に最適化された**マルチエージェントワークフローとエージェントチーム**を提供します。

- **co-develop**: ソフトウェア開発と検証のための6フェーズ線形ガバナンスパイプライン
- **co-learning**: 学習・評価ワークフロー — バイアス監査済みの問題バンク作成、是正台帳レビュー、試験運用（ベータ、co-developから派生）
- **co-utility**: スタンドアロンユーティリティ/ツールアプリケーション向けワークフロー — 1つのコアサービスを共有するマルチインターフェース（Web UI + デスクトップシェル + CLI）、ランタイム出力の分離、ロケールマトリクスi18n、外部入力のセキュリティ監査（ベータ、QuickDLの運用から導出）
- **co-newbiz**: 新規事業レビューのワークフロー（Green FieldとBrown Field）。人が各ゲートを判断する12段階のチェーンに加え、Webアプリケーション、MCPサーバー、Dockerファイルを備えます（これらは新規プロジェクトの作成時に一度だけ配布されます）。[`templates/co-newbiz/README.md`](templates/co-newbiz/README.md) を参照してください。
- **co-design**: 迅速なプロトタイピングと継続的なユーザー検証に焦点を当てた5フェーズのイテレティブデザインネイティブワークフロー
- **co-work**: 並列ドラフトと継続的なステークホルダーレビューに焦点を当てた6フェーズの非同期コラボレーションワークフロー
- **co-security**: レッドチームオペレーション、脅威モデリング、Ansibleベースのパッチ自動化をカバーする6フェーズのセキュリティエンゲージメントワークフロー
- **co-consult**: リサーチ、分析、成果物作成、クライアント納品をカバーする7フェーズの戦略コンサルティングワークフロー。管轄固有のリサーチアンカーはdocs/countries/配下の国プロファイル経由で付加されます（KRプロファイル同梱）
- **co-deck**: リサーチから印刷可能PDFまでの11ステージの講義資料制作ワークフロー（5つの承認ゲート付き）
- **co-game**: Vanilla TypeScriptを使用したHTML5 Canvasゲーム開発ワークフロー（ゲームデザイン、アーケード/パズルジャンル、ビジュアルアート、サウンド、エンジン実装、デバッグ、テスト用の専門エージェント）
- **co-export**: HS分類、輸出管理・制裁スクリーニング、FTA原産地判定、関税還付、物流調整、市場参入戦略、外国規制モニタリング、貿易書類を網羅する貿易コンプライアンスワークフロー。管轄コンテンツはdocs/countries/配下の国プロファイル経由で付加されます（KRプロファイル同梱）
- **co-news**: 上場企業を担当する経済記者向けの経済・金融ジャーナリズムワークフロー — 金融開示リサーチ（DART、KR国プロファイルのk-dart経由）、商法リサーチ（k-law、KRプロファイル）、引用台帳ベースのファクトチェック、AIっぽさの低減、金融インフォグラフィック生成。管轄固有のデータソース・法令はdocs/countries/配下の国プロファイル経由で付加されます（KRプロファイル同梱、他国はプロファイル追加）
- **co-abap**: PM主導のオーケストレーション、6つのSAPモジュールアナリスト（SD、MM、FI、CO、PP、LE）、技術実行エージェント、自動化QAチェーン（SyntaxCheck → RunUnitTests → GetCodeCoverage → RunATCCheck）を備えた6段階のSAP ABAP開発ワークフロー
- **co-hr**: 案件インテーク、対象管轄の労働法コンプライアンス監査（docs/countries/配下の国プロファイル — KRプロファイル同梱）、HRM/HRD設計、組織再編・変革管理を網羅する4段階の労務・HRコンサルティングワークフロー（k-law/k-kosis規制リサーチ連携 — KRスコープのスキルでKR対象プロジェクトのみに付加、12エージェントロスター）
- **co-safety**: 韓国の労働安全（OSHA-KR、SAPA）、プロセス安全管理（PSM）、GxP医薬品品質（GMP/GLP/GDP/GCP/GVP）、医療機器安全（KGMP-MD、ISO 13485）、15の業界ドメイン（化学、建設、半導体、電池、造船、製鉄など）を40名以上の専門エージェントでカバーする6フェーズのEHS/GxPコンプライアンスワークフロー。管轄コンテンツはdocs/countries/配下の国プロファイル経由で付加されます（KRプロファイル同梱）
- **co-price**: 15人の専門エージェント（財務戦略、コスト管理、P&L監査、価格戦略、市場インテリジェンス、エンゲージメント・ディレクション等）を備えた多業種対応の価格管理・コンサルティングシミュレータ — 複数製品・複数チャネルの価格管理、複式簿記P&L予測、市場調査分析（Van Westendorp / Gabor-Granger）、コストショック感応度、流通トレードライン管理をカバー。管轄コンテンツはdocs/countries/配下の国プロファイル経由で付加されます（KRプロファイル同梱）
- **co-architect**: 設計（UI/UX、サービスデザイン、プロトタイピング）、リサーチ（分析、コンテンツ）、プロジェクト調整（スケジューリング、受注）、エンジニアリング（SketchUp 3Dモデリング、ZWCAD 2D作図、構造/MEPレビュー）を統合する建築設計事務所向けコラボレーションワークフロー — 5チーム24エージェントのロスターと6つの名前付きワークフロー（market-research、design-exploration、project-acquisition、design-delivery、permit-compliance、interior-execution）を備え、管轄固有の内容はdocs/countries/配下の国プロファイル（KRプロファイル同梱）で追加されます

**💡 ワークフローの詳細確認方法**
特定のエージェントロスターとガバナンスフェーズは、各生成プロジェクトのドキュメント内で管理されます。プロジェクトをスキャフォールド後、以下を確認してください：
1. `AGENTS.md`: 共有エージェントインデックス（薄いディスパッチャー） — ロスターと`docs/governance/agents/`へのポインターテーブル（ADR-0090）
2. `docs/context.md`: 初期セッションキックオフのためのプロジェクト目標とワークフローコンテキスト

---

## テンプレートバリアント (Template Variants)

新規プロジェクトはバージョン管理されたテンプレートバリアントからスキャフォールドされます。テンプレートはGitで`template-vX.Y.Z`としてタグ付けされています。

| バリアント | ステータス | 説明 |
|---------|--------|-------------|
| `co-develop` | ✅ 安定 | フルソフトウェア開発ワークフロー — PM、アーキテクト、デザイナー、コーダー、テスト実行者、セキュリティモニター |
| `co-design` | ✅ 安定 | UI/UXデザインワークフロー — PM、デザインリード、UXリサーチャー、ビジュアルデザイナー、プロトタイプエンジニア、ストーリーテラー、サービスデザイナー、タイポグラフィエキスパート |
| `co-work` | ✅ 安定 | 一般コラボレーションワークフロー — PM、アナリスト、テクニカルライター、コンテンツライター、プロジェクトコーディネーター、ストーリーテラー、MS365エキスパート |
| `co-security` | ✅ 安定 | セキュリティエンゲージメントワークフロー — PM、レッドチームリード、ペンテスター、脅威モデラー、パッチエンジニア、レポートライター |
| `co-consult` | ✅ 安定 | 戦略コンサルティングワークフロー — エンゲージメントリーダー、ストラテジーアナリスト、業界エキスパート、チェンジマネジメントパートナー、コミュニケーションリード、ソリューションアーキテクトなど。管轄リサーチアンカーは国プロファイル経由（KRプロファイル同梱） |
| `co-deck` | ✅ 安定 | 講義資料制作ワークフロー — PM、バージョン管理、リサーチ、ストーリーライン、デザイン、ビルド、測定、エクスポート |
| `co-game` | ✅ 安定 | HTML5 Canvasゲーム開発ワークフロー — PM、ゲームデザイナー、アーケード/パズルデザイナー、ビジュアルアーティスト、サウンドデザイナー、ゲームデベロッパー、ゲームデバッガー、テスト実行者、セキュリティモニター |
| `co-export` | 🔶 ベータ | 輸出入貿易コンプライアンス — HS分類、輸出管理・制裁スクリーニング、FTA原産地、関税還付、物流、市場参入、規制モニタリング、貿易書類。管轄コンテンツは国プロファイル経由（KRプロファイル同梱） |
| `co-news` | 🔶 ベータ | 経済・金融ジャーナリズム — PM、リポーター、ファクトチェッカー、財務アナリスト、法務リサーチャー、スタイル編集者、ビジュアル編集者。管轄データは国プロファイル経由（KRプロファイル同梱） |
| `co-abap` | ✅ 安定 | SAP ABAP開発ワークフロー — PM、アーキテクト、コーダー、テスト実行者、DBA、DevOps管理者、SAP調査担当、モジュールアナリスト（SD、MM、FI、CO、PP、LE）、Interface/Fiori/Form専門家、セキュリティモニター |
| `co-hr` | 🔶 ベータ | 労務・HRコンサルティングワークフロー — PM、労務コンプライアンスアナリスト、労働関係スペシャリスト、安全衛生担当、採用スペシャリスト、報酬・給与アナリスト、人事評価コンサルタント、L&Dスペシャリスト、キャリア・後継コンサルタント、組織設計コンサルタント、変革管理パートナー、データアナリスト。労働法の適用範囲は国プロファイル経由（KRプロファイル同梱） |
| `co-safety` | 🔶 ベータ | EHS/GxPコンプライアンスプラットフォーム — PM/CSO、40名以上の専門エージェント（緊急対応、コンプライアンス、法務、研修、PSM、リスク、監査、15の業界ドメイン、5つのGxPドメイン）、k-law規制リサーチ連携（KRスコープ）。管轄コンテンツは国プロファイル経由（KRプロファイル同梱） |
| `co-price` | 🔶 ベータ | 多業種対応の価格管理・コンサルティングシミュレータ — PM、リードアーキテクト、コアエンジン開発、CPA監査、財務戦略リード、コスト・資産管理、UX、L10N監査、QA、DevOps、セキュリティ監査/モニター、価格戦略ストラテジスト、市場インテリジェンスアナリスト、エンゲージメントディレクター。KR国プロファイル同梱 |
| `co-newbiz` | 🔶 ベータ | 新規事業レビュー — PM、4名のドメインリードと専門エージェント、実行可能なWebアプリケーション付き |
| `co-architect` | 🔶 ベータ | 建築設計事務所向けコラボレーションワークフロー — 5チーム（デザイン、リサーチ、プロジェクト調整、エンジニアリング、プラットフォームエンジニアリング）24エージェントで、UI/UXデザイン、SketchUp 3Dモデリング、ZWCAD 2D作図、構造/MEPレビュー、市場調査からインテリア施工までの6つの名前付きワークフローをカバー。KR国プロファイル同梱 |

### バージョンとバリアントの選択

```bash
# 利用可能なテンプレートバージョンを一覧表示
bun scripts/list-template-versions.ts

# 最新テンプレートを使用（デフォルト）
bun scripts/new-project.ts my-project

# 特定のバージョンを使用
bun scripts/new-project.ts my-project --version 0.6.0

# 特定のバリアントを使用
bun scripts/new-project.ts my-project --variant co-develop
```

### テンプレートの検証

テンプレートファイルを変更する場合、構造的問題を検出するためにライフサイクルバリデーターを実行してください：

```bash
bun scripts/validate-templates.ts
```

チェック内容：エージェントフロントマターの完全性、必須セクション（`## Meeting Participation`、`## Dispatch Protocol`）、AGENTS.mdロスターパリティ、共有ファイル同期警告。また、`templates/`ファイルがステージングされるとプレコミットフックで自動的に実行されます。

---

## 設計原則 (Design Principles)

- **`docs/context.md`は唯一の信頼源 (Single Source of Truth)** — すべてのプロジェクトにおいて、すべてのAIツールが共有します。
- **`CLAUDE.md` / `GEMINI.md`（プロジェクトレベル）にはプラットフォーム固有のオーバーライドのみが含まれます。**
- **PRのみのワークフロー** — すべての変更はPull Requestを通じて`main`に到達します。直接プッシュは`.githooks/pre-push`でブロックされます。
- **Conventional Commits** — `feat:` / `fix:` / `docs:` / `refactor:` / `chore:` / `test:` / `perf:` / `ci:` / `style:` / `revert:`
- **TypeScriptのみのスクリプト** — すべての`scripts/`は`bun`で実行される`.ts`ファイル（ADR-0036）。`.sh/.ps1`のペアはありません。
- **コーディングガイドラインは監査されます** — `audit.ts`は`docs/context.md`に`## Coding Guidelines`がない場合、ビルドを失敗させます。
- **セキュリティファーストのスキャフォールド** — プロジェクトには自動的にシークレット検出（`.gitleaks.toml`）、`SECURITY.md`、クレデンシャルリークを防ぐ安全なプレコミットフックが装備されます。

---

## 📚 学習リソース (Learning Resources)

このワークスペースが初めての方は、初心者向けの入門コースから始めてください：

**[Claude Code and Multi-Agent Harness](https://5throck.github.io/intro-to-ai-harness/)**

AI初心者およびClaude Desktop Appユーザー（macOS、Windows、Linux）向けの実践的なハンズオンガイドです。4パート・全13章で構成され、基礎概念、2つの実践プロジェクト（co-consult、co-deck）、カスタムエージェント/スキル/チームの構築、ワークフロー自動化をステップバイステップの演習とともに扱います。

さらに深く学びたい実践者向けには、包括的な教育ハンドブックもあります：

**[Multi-Agent Harness Engineering ハンドブック](https://5throck.github.io/multi-agent-harness-handbook/)**

このハンドブックは2日間の集中プログラムで、以下の内容をカバーします：
- **Day 1 — 一般ユーザー**: AIの基礎概念、Vibe Coding vs. Harness Engineeringの原則、ガードレール、権限モデル、基本的なマルチエージェント操作
- **Day 2 — IT専門家**: アーキテクチャの詳細解説（SSOT階層 L0→L1→L2）、エンタープライズ展開戦略、カスタムバリアントエンジニアリング（フェーズA/B）、総合演習プロジェクト

すべての概念は、サポート対象のプラットフォームセット — 5つのプラットフォームディレクトリ上の7サーフェス（Claude Code CLI + Claude Desktop App、Gemini CLI、Antigravity、Codex CLI + Codex Desktop、Hermes Agent；CONSTITUTION.md §11 参照）— でデモンストレーションされます。

---

## コントリビューション (Contributing)

これは**パブリックリポジトリ**です。Pull Requestを通じてコントリビューションを歓迎します。

1. `main`から命名規則に従ってブランチを作成：`feat/<slug>`、`fix/<slug>`、または`docs/<slug>`
2. すべてのPRは`bun scripts/audit.ts`にパスする必要があります
3. マージ前に`CHANGELOG.md`の`[Unreleased]`にエントリを追加
4. `CONSTITUTION.md §8 - Coding Behavior Guidelines`に従う
5. マージ前に**1件以上の承認レビュー**が必要です

---

## プロジェクト利用統計の任意共有

これらのテンプレートで作成したプロジェクトの週次利用統計を、希望するユーザーが共有できるようにする予定です。各自がクローンしたリポジトリから作成したプロジェクトも対象です。集計した統計は、テンプレート、スキル、エージェントの改善に役立てます。

収集と送信は既定で無効です。参加するユーザーは、共有する前にローカルで集計結果を確認できます。共有レポートには、スキルとエージェントの利用回数、タスクの完了回数と再試行回数、計測した所要時間やトークン使用量の合計を含めることができます。プロンプト、ソースコード、ファイルパス、Git リモートリポジトリの URL は対象外です。

---

## ライセンス (License)

AGPL-3.0 - [LICENSE](LICENSE)を参照

---

*Maintained by [@5throck](https://github.com/5throck) · Last Updated: 2026-12-26*
