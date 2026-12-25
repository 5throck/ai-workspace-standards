---
lang: ja
counterpart: execution-plan-templates.md
---
# Execution Plan Templates — 運用リファレンス

> 実行計画の作成に関する、プロジェクトに適用される運用ガイダンス —
> 標準計画テンプレート、Row 0 Design Gate、免除コード、および実例。
> L1(templates/common)で管理され、スキャフォールドされたすべての
> プロジェクトに提供される。これは
> [`AGENTS.md`](../../../AGENTS.md)(§5)のthin-dispatcherセクションに付随するガイダンスであり、ワークスペースルートの文書のコピーではない。
> ワークスペースルートでは、独自のL0-authoredの相当文書を次の場所で管理している:
> `docs/governance/agents/execution-plan-templates.md`。
> 両者の相違は意図的なものである(DEC-20261028-05、設計 2026-10-28-l0-only-governance-doc-cleanup)。

**読み込み契約**:PMと専門担当者は、このファイルに記述されたワークフローを実行する前に、このファイルを必ずReadしなければならない。そのルールを定めるファイルを読まずにルールを引用することは、プロセス違反である。

---

## §5: 実行計画テンプレート

### §5.1 標準実行計画テンプレート

> **設計ゲート(Row 0)**: ADR-0074 に従い、すべての tier(L0–L3)に共通 — すべてのコード変更には
> 仕様に関する作業(設計ドキュメント + レジストリエントリ)が必要であり、sync-time spec-check によって強制される
> (`audit.ts --spec-check`、dev-sync ステップ 3.9、FATAL)。完全な Row 0 の手続き(execution-plan
> の定型文、アーキテクトの責任)は L0/L1 に適用され、L2/L3 は
> `scripts/spec-register.ts` による one-design-doc の慣例でゲートを満たす。

| # | タスク | エージェント | 階層 | モデル | 仕様 |
|---|------|-------|------|-------|------|
| 0 | 設計文書を作成/更新 → `docs/designs/<spec-id>-design.md` | architect | High | [model] | NEW |
| 1 | [task description] | [specialist] | High/Medium/Low | [model] | <spec-id> |
| N | `/sync "type(scope): message"` — ライフサイクル + 監査 + コミット + プッシュ + PR | automation-engineer | Medium | sonnet | |
| N+1 | ランディングを確認 — PR URL、ブランチ、CI状態、コミットされたファイル一式 | pm | Medium | 継承 (<session model alias>) | — |

**実行順序**: [Parallel | Sequential]

**要点**:
- **Row 0(Design Gate)はすべてのティアで必須(ADR-0074)** — 実装前に設計ドキュメントを作成または更新する必要がある。L2/L3では単一の設計ドキュメントと`spec-register.ts`エントリで満たされる(完全な手続きはL0/L1に限る)
- ADR-0065に従い、**ユーザー向け機能の設計ドキュメントにはAccessibilityセクションを必ず含める**(目標レベル、影響を受ける操作領域、検証方法) — アクセシビリティはweb/app/CLI/documentの機能開発における必須の考慮事項(WCAG 2.1 AAを基準とする)。バックエンドまたは非UIの作業は、明示的に記載した場合にのみ免除される
- ADR-0070に従い、**ユーザー向けweb/app UIの設計ドキュメントにはPreview Verificationの注記を必ず含める**(宣言された≥ 2のブレークポイントでの描画確認、≥ 1の主要な操作、証拠の添付) — UIの変更は描画された状態を確認するまで完了しない。純粋なバックエンドまたは非UIの作業は、明示的に記載した場合にのみ免除される
- Tier列は必須(High/Medium/Low)
- すべての実行計画は次の一行で始まる: "PM running on: <model>"。この行は現在のセッションのモデルを記録する。PMティアはセッション上で稼働するエージェントに求められる能力の下限であり、[AGENTS.md §3.6](../../../AGENTS.md#36-3-tier-strategy)を参照(上位モデルは使用可能。ティア未満のモデルは警告となる)。
- **すべての実行計画テーブルにPM行が必須であり、すべての列を埋める。** AgentがPMである行 — デザインゲートの判断、検証ステップ、ランディング検証、その他計画のフローに含まれるPM担当のステップ — はテーブルに記載し、決して省略してはならない。PM行のすべての列を埋める必要がある:
  - **Agent**: `pm`
  - **Tier**: `Medium` — `agents/pm.md`のfrontmatterで宣言されたティア。セッションモデルは上位でもよい(PM Tier Semantics、AGENTS.md §3.6)。下位の場合は警告となる。
  - **Model**: `inherit (<session model alias>)` — PMはセッション上で稼働し、モデルパラメータを介してディスパッチされることはないため、Modelセルにはセッション上で稼働するエイリアスを記録する。括弧内のエイリアスは`PM running on:`ヘッダー行と一致しなければならない。Claude Codeでの例: `inherit (sonnet)`。
  - **Platform**: Platform列を持つすべてのテーブルで記入する(§5.2形式)。

  `—`を持つPM行、空のTier/Modelセル、または欠落したPM担当行があると、実行計画は無効になる。Agent/Tier/Modelを空欄(`—`)にできるのはE1–E5の免除マーカー行(§5.1.1)だけであり、免除行ではどのエージェントも作業を行わない。`Spec`列は既存の意味を維持する。`/sync`行のその列は空欄のままとし、PM行には`—`を記載する。
- **`/sync`行は`automation-engineer`が担当する(Claude CodeではMedium、`sonnet`。それ以外ではMediumティアのモデルIDをそのまま使用)。PMは`/sync`を実行しない。** `automation-engineer`への指示には、コミットメッセージ、worktreeパス、明示的なステージ済みファイルのリスト、PR本文ファイルのパスを含める。Bashまたはgitへのアクセスが拒否された場合、PMはPermission Denial Protocol(Type C)に従い、正確な`/sync`コマンドをユーザーに提示する。PMはそれを実行しない。
- `/sync`は最後の実装行であり、ライフサイクルの更新、完全な監査、コミット、プッシュ、PRの作成を担当する。その後に続くのはPMのランディング検証行のみである。PMは読み取り専用のチェック(`git log -1 --stat`、`git show`、`gh pr view`、`gh pr checks`)を実行し、コミットされたファイルを指示に記載されたステージ済みファイルのリストと比較する。
- PRはユーザーの明示的な要求がある場合にのみ、別個の`automation-engineer`行としてマージする(`gh pr merge`、`--admin`なし、バイパスなし)。PMは`gh pr merge`を実行しない。
- Lifecycle UpdateまたはFinal QA Auditの行を別途設ける必要はない — `/sync`が両方を担当する
- テーブルの下に並列か逐次かの実行順序を明記する
- "pm (direct)"は禁止 — PMは直接実行しない
- **計画が複数のPRにまたがる場合**: [docs/context.md](../../context.md)に従い、次の行の作業用にブランチを作成する前に各PRをマージする — `dev-sync.ts`はすべてのコミットで共有パイプラインファイル(CHANGELOG.md、メモリログ、VERSION_MANIFEST.md、生成されたREADME)を変更するため、未マージの並列ブランチは通常競合する。並列ブランチが本当に必要な場合は、この計画のTrade-offsセクションにその理由を記載しなければならない。

### §5.1.1 Design Gateの免除

タスクが免除カテゴリに該当する場合、Row 0を免除マーカーに置き換える:

| カテゴリ | ID | 説明 | Row 0の形式 |
|----------|----|-------------|--------------|
| memory-log | E1 | `memory/YYYY-MM-DD.md`内のセッションログエントリ | `── EXEMPT: memory-log ──` |
| changelog | E2 | `CHANGELOG.md`の更新のみ | `── EXEMPT: changelog ──` |
| hotfix-typo | E3 | タイプミスの修正、単一行の変更、軽微な修正 | `── EXEMPT: hotfix-typo ──` |
| pure-readme | E4 | README.md の本文テキストのみ(構造や設計の変更なし) | `── EXEMPT: pure-readme ──` |
| sync-only | E5 | `/sync` の実行のみ(ライフサイクルの最終処理)。行 1 は `automation-engineer` `/sync` 行、行 2 は PM の着地確認 | `── EXEMPT: sync-only ──` |

**ルール**:
- 免除行 0: Agent/Tier/Model 列は空欄のままにする(`—`)
- Agent/Tier/Model の空欄(`—`)は免除マーカー行にのみ適用される。免除対象でない PM 行は決して空欄にしない(§5.1 の PM 行ルールを参照)
- 使用できるのは E1–E5 カテゴリのみ。PM は場当たり的な免除を作り出せない
- 免除の悪用はガバナンス違反である
- これらのコードは `audit.ts --spec-exempt=E1..E5` / `SYNC_SPEC_EXEMPT` によって機械的に処理される(ADR-0055 Stage 2 のゲート判定。無効なコードは必ず Fail となる)

### §5.2 プラットフォームのパリティに関する考慮事項

CLAUDE.md と GEMINI.md の両方に影響するファイルを変更する場合:

| # | タスク | Agent | Tier | Model | 仕様 | プラットフォーム |
|---|------|-------|------|---------|----------|
| 1 | [タスク] | [スペシャリスト] | [tier] | [model] | 両方 |
| N | `/sync "type(scope): message"` | automation-engineer | Medium | sonnet | | 両方 |
| N+1 | 着地を確認 — PR URL、ブランチ、CI の状態、コミット済みファイルセット | pm | Medium | inherit (<session model alias>) | — | 両方 |

**プラットフォーム列**: `Claude` / `Antigravity` / `Both` / `L0-only`

**注**: プラットフォーム列の定義については、CLAUDE.md("### 5. Agent Dispatch Rules" および "## Execution Plan Boilerplate")、GEMINI.md(同じ見出し)、agents/pm.md の実行計画の定型文を参照。

### §5.3 実行計画の例

#### 例 1: マルチエージェントのプラットフォームパリティ更新

<!-- WORKSPACE-MANAGED: tier-model-mapping -->
> **注**: 以下の `Model` 列は、`Agent()` ツールの `model` パラメータに実際に渡される Claude Code の短いエイリアス(`sonnet`/`opus`/`haiku`/`fable`)を示しており、レジストリ ID(例: `claude-sonnet-5-5`)ではない。レジストリ ID → エイリアスの変換表は [CLAUDE.md — Execution Plan Boilerplate](../../../CLAUDE.md#execution-plan-boilerplate) を参照。Gemini/Antigravity では、代わりにモデル ID をそのまま使用する(GEMINI.md の対応する例を参照)。Hermes は claude のモデル ID に対応し(claude 列に照らして検証される)、Z.AI (zai) モデルは推論レベル low/high/max を受け付ける(デフォルトは max)。ワークスペースのディスパッチ方針では、すべての tier で推論レベルを **high** とする。ディスパッチされた行には `Agent()` ツールに渡されたエイリアスを記載し、PM 行には `inherit (<alias>)` を記載する。これは PM がセッション上で実行され、モデルパラメータを取らないためである。
<!-- /WORKSPACE-MANAGED -->

PM の実行環境: <model>

| # | タスク | Agent | Tier | Model | 仕様 |
|---|------|-------|------|-------|------|
| 0 | 設計文書を作成・更新 → `docs/designs/<spec-id>-design.md` | architect | High | sonnet | NEW |
| 0a | Design Gate の判定 — 設計文書を提示し、判定を記録して、ユーザーの承認を待つ | pm | Medium | inherit (sonnet) | — |
| 1 | agents/pm.md を更新 | `[docs specialist]` | Medium | sonnet | <spec-id> |
| 2 | scripts/audit.ts を更新 | `[implementation specialist]` | Low | haiku | <spec-id> |
| 3 | CLAUDE.md §5を更新 | `[docs specialist]` | Medium | sonnet | <spec-id> |
| 4 | GEMINI.md §5を更新 | `[docs specialist]` | Medium | sonnet | <spec-id> |
| 5 | 成果物を受け入れ基準に照らして検証 | pm | Medium | inherit (sonnet) | — |
| 6 | `/sync "docs(agents): update pm.md and platform dispatch rules"` | automation-engineer | Medium | sonnet | |
| 7 | 反映状況を確認 — PR URL、ブランチ、CIの状態、コミットされたファイル一式 | pm | Medium | inherit (sonnet) | — |

**実行順序**:逐次実行(プラットフォーム間の同等性を保つため、CLAUDE.mdとGEMINI.mdを同時に更新する必要がある)

#### 例 2:単一の専門家タスク

PMの実行環境:<model>

| # | タスク | エージェント | 階層 | モデル | 仕様 |
|---|------|-------|------|-------|------|
| 0 | 設計ドキュメントを作成/更新 → `docs/designs/<spec-id>-design.md` | architect | High | sonnet | NEW |
| 0a | 設計ゲートの判定 — 設計ドキュメントを提示し、判定を記録し、ユーザーの承認を待つ | pm | Medium | inherit (sonnet) | — |
| 1 | プロジェクトのREADMEの導入部分を更新 | `[docs specialist]` | Medium | sonnet | <spec-id> |
| 2 | 成果物を受け入れ基準に照らして検証 | pm | Medium | inherit (sonnet) | — |
| 3 | `/sync "docs: update project README introduction"` | automation-engineer | Medium | sonnet | |
| 4 | 反映状況を確認 — PR URL、ブランチ、CIの状態、コミットされたファイル一式 | pm | Medium | inherit (sonnet) | — |

**実行順序**:逐次実行

---

