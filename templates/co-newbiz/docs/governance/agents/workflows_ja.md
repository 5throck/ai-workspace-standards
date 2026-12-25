---
lang: ja
counterpart: workflows.md
---
# その他のワークフロー — バリアントのライフサイクルガイダンス

> このプロジェクトのエージェントオーケストレーション、
> ライフサイクルの最終処理、およびスキルレビューに関するバリアント固有の運用ガイダンス。L1 (templates/common) で管理され、
> スキャフォールドされたすべてのプロジェクトに配布される。これは
> [`AGENTS.md`](../../../AGENTS.md) (§4、§8、§9、§10) の thin-dispatcher セクションを補完するガイダンスであり、
> ワークスペースルートの文書のコピーではない。
> このプロジェクトのエージェント構成、フェーズ、およびガバナンスの対象は、
> ワークスペースルートのものとは異なる。ルートにのみ適用される概念を避けられない場合は、
> "(L0 workspace root — applies to the root roster)" と明記する。

**読み込み契約**:PM と専門エージェントは、このファイルが記述するワークフローを実行する前に、必ずこのファイルを Read しなければならない。ルールの管理元ファイルを読まずにそのルールを引用することは、プロセス違反である。

---

## §4: その他のワークフロー

### §4.1 PM サブエージェント派遣プロトコル

このプロジェクトの PM エージェントは L0→L1→L2 継承モデルに従う。プロジェクトの PM 定義は共通レイヤーを拡張し、共通レイヤーはワークスペースルートを拡張する。

> **PM エージェントアーキテクチャについて**:プロジェクトのガバナンスワークフロー、extends チェーンの解決、およびバリアント固有の設定については、[docs/context.md](../../context.md) を参照すること。

#### 派遣の判断

```
Request received
  │
  ├─▶ Read-only? (research, analysis, inspect)
  │   └─▶ PARALLEL - dispatch multiple agents in a single message
  │
  └─▶ Write? (create/edit files, run tests)
       └─▶ SERIAL - one agent at a time to prevent file lock conflicts
```

> **なぜ書き込みを直列化するのか?** 同じファイルへの同時書き込みは、マージの競合やロックの競合を引き起こす。
> 次のエージェントを派遣する前に、必ず書き込みエージェントの完了を待つこと。

#### コスト最適化 (3-Tier 戦略)

PM は、コストと品質を最適化するため、プロジェクトの `AGENTS.md §3.6` で定義された 3-tier モデル戦略を使用する。このサブセクションでは、その基本定義に加えて派遣時の調整ルールを定める。

**Tier 調整ルール:**
- PM はコストを節約するため、単純なタスクについてエージェントの Tier を動的に引き下げることができる (Assigned <= Baseline)。
- PM は Tier をベースラインより上に引き上げてはならない。
- 引き下げられたタスクが失敗した場合、PM は再試行のためにエージェントの Tier を必ずベースラインに戻さなければならない。

> **3-Tier 戦略モデルに関する注記:**
> 正確なモデル設定とプロンプト引数は、プロジェクトのプラットフォーム指示ファイル (`CLAUDE.md`、`GEMINI.md`) で管理される。使用するツールの正確なモデルマッピングと tier 戦略については、該当ファイルを参照すること。

#### 派遣ルール

1. **エージェント間の自律的な引き継ぎ** - 定型ワークフローでは、エージェントは PM の介入なしに JSON 契約を介して互いを直接派遣できる。
2. **PM オーケストレーションフェーズ** - PM は、このプロジェクトの `AGENTS.md §3` と [docs/phase-definitions.md](../../phase-definitions.md) で定義されたフェーズを統括する。ワークスペースルートのフェーズスキーマ (`docs/workspace-schema.json`) はルートのパイプラインを記述している (L0 workspace root — applies to the root roster)。ここではプロジェクト独自のフェーズ定義が適用される。
3. **QA Gate Ownership** - このプロジェクトでは PM が QA gate を所有し、`bun scripts/qa-gate.ts` を実行する。ルートの自律監査ゲートは L0-only の取り決めである (L0 workspace root — applies to the root roster)。
4. **並列エージェントの派遣** - 調査および分析フェーズでは、すべての並列エージェントを一度のターンで派遣すること。
5. **エラー処理** - 並列エージェントが失敗した場合、担当エージェントが失敗を解決してから先に進むこと。スキップしてはならない。
6. **QA の最大反復回数** - ユーザーにエスカレーションする前に、レビューサイクルごとに 2 回。

#### プロジェクトのエージェント構成 (SSOT)

このプロジェクトのサブエージェント構成は、**権威の優先順に次の二か所**で定義されている。

1. `AGENTS.md §1` (Agent Roster) — 人間向けのエージェント構成表。
2. `variant.json` `agents[]` (`agent_manifest` を含む) — 配信パイプラインが検証に使用する機械可読マニフェスト。

派遣で指定するすべてのエージェントは、これら二つの情報源のいずれかで必ず解決できなければならない。エージェントファイルは `agents/` に置かれ、[docs/context.md](../../context.md) で指定された YAML フロントマターを必ず含まなければならない。ワークスペースルートの九エージェント構成 (`agents/pm.md`、`agents/auditor.md`、`agents/lifecycle-manager.md`、および同系列のエージェント) はここには適用されない (L0 workspace root — applies to the root roster)。

---

### §4.2 ハーネスエンジニアリングワークフロー

[docs/context.md](../../context.md) で定義された PM ガバナンスワークフローと、このプロジェクトのフェーズ定義に従う。

```
Phase 0 - Project Initiation (PM-owned)
  PM assesses project requirements against the variant's scope
  PM assembles the team from the project roster (AGENTS.md §1 + variant.json)
  PM keeps AGENTS.md and the skill registry current

Phase 1-2 - Planning & Architecture (PM-owned design validation; specialist-autonomous planning work)
  PM classifies the request; the design specialist produces the implementation plan
  PM dispatches read-only agents in parallel (analysis, research)
  PM synthesizes findings → acceptance criteria
  PM validates the design approach and obtains explicit user approval → GATE

Phase 3 - Design Handoff
  The design specialist hands the approved plan to execution agents
  Agents can dispatch each other directly for routine handoffs

Phase 4 - Execution (specialist-autonomous)
  Implementation specialists implement per the approved plan
  Documentation specialists update docs as needed
  Agents can dispatch each other directly for routine handoffs

Phase 5 - Lifecycle Finalization (PM-owned)
  PM updates the governance records for every changed artifact (see §8 below)
  PM logs decisions to memory/YYYY-MM-DD.md

Phase 6 - Quality Assurance & Finalization (PM-owned in this project)
  PM executes bun scripts/qa-gate.ts
  Validates: project audit, project tests, documentation consistency
  Maximum 2 iterations before PM escalation → GATE
  Gate passed → PM closes out (not a phase): dispatches /sync "type: description" to automation-engineer → PR opened → PM verifies the landing → hand-off to user
```

---

### §4.3 役割境界マトリックス

複数のエージェントがリクエストを処理できる場合に、曖昧さを解消するために使用する。以下の汎用行はすべてのプロジェクトに適用される。役割のプレースホルダーを、`AGENTS.md §1` に記載されたこのプロジェクトの実際のエージェント名に対応付けること。

| シナリオ | 使用する | 使用しない |
|----------|-----|------------|
| 実装アプローチと構造を設計する | プロジェクトの設計専門エージェント | 実装専門エージェント |
| 承認された計画に従って自動化スクリプトを作成または変更する | プロジェクトの実装専門エージェント | 設計専門エージェント |
| ドキュメントファイルを更新する | プロジェクトのドキュメント専門エージェント | 設計専門エージェント |
| 複数ステップのタスクをエージェント間で統括する | `pm` | 任意の実行エージェント |

<!-- VARIANT-ROLE-BOUNDARY-START -->
<!-- ここにプロジェクト固有の役割境界ルールを追加する。例:
     | 実装アプローチを設計する | `[design specialist]` | `[implementation specialist]` |
     | ドキュメントを作成または変更する | `[docs specialist]` | `[design specialist]` | -->
<!-- VARIANT-ROLE-BOUNDARY-END -->

---

## §8: ライフサイクル管理

### Phase 5 ライフサイクル最終処理

**Phase 5 (ライフサイクル最終処理)** では、セッション中に以下のいずれかが発生した場合、PM は必ず最終処理を実行しなければならない。

| トリガー | 最終処理が必要か? |
|---------|---------------------------|
| エージェントが追加、変更、または非推奨化された (`agents/`、`AGENTS.md §1`、`variant.json`) | ✅ はい |
| スキルが追加、変更、または非推奨化された (`skills/`、`variant.json`) | ✅ はい |
| `scripts/SCRIPTS.md` でスクリプトのステータスが変更された | ✅ はい |
| プロジェクトバリアントのステータスフィールドが変更された (`variant.json` `status` / `promotionChecklist`) | ✅ はい |
| ガバナンスツールが更新された (プロジェクトの `scripts/audit.ts`、`scripts/validate-templates.ts`、および同系列のツール) | ✅ はい |
| プラットフォームのコマンドまたはスキルのミラーが変更された (`.claude/`、`.gemini/`、`.agents/`、`.codex/` のコマンドとスキル) | ✅ はい |
| READMEまたはドキュメントのみの変更 | ❌ いいえ |
| メモリログへの記録のみ | ❌ いいえ |

**実行者**: プロジェクト自身のPMが最終化更新を実施し、このプロジェクトの`docs/lifecycle/`ツリー(`docs/lifecycle/agents/<name>.md`、`docs/lifecycle/skills/<name>.md`)に記録します。ルート専用のlifecycle-managerエージェントはvariantの名簿には存在しません(L0ワークスペースルート — ルートの名簿に適用)。

PMは、**"no drift"の確認**または**ドリフト報告とガバナンス文書の更新**のいずれかを作成します。PMは、ドキュメントのみの変更、READMEの更新、メモリログへの記録、またはライフサイクル追跡対象の成果物に影響しない変更については、最終化更新を実行しません。

> **フロントマターと記録形式について**: [docs/context.md](../../context.md)を参照してください。

### Variantステータスの承認

テンプレートvariantのステータス昇格には、文書化された二つの経路があります。**新規(移行されていない)variant**はbeta優先の経路をたどります。draft → beta → stableの順に進み、PROMOTION_CHECKLISTの基準を満たす証拠を示します。**移行されたvariant**(実績のあるプロジェクトから変換されたもの)は、移行の早期承認手続きによりstableで直接開始できます。この場合、ソースプロジェクトの変換適格性がbeta期間の基準に代わり、その基準はPROMOTION_CHECKLISTで免除("N/A per the migration admission policy"と記録し、"met"とはしない)として記録され、Review Historyに承認行を追加します。用語の対応: variantの`stable` ≡ ライフサイクル記録の`production`、variantの`beta` ≡ `review`。昇格の判断はワークスペースルートでvariantテンプレートに対して行われます。プロジェクト内では、ワークスペース側のレビューが最新の事実を参照できるよう、`variant.json`のステータスと`promotionChecklist`を正確に保ってください。

---

## §9: メンテナンスルール

このプロジェクトで新しい`agents/<name>.md`を作成する場合、担当の開発者またはAIエージェントは次を実施する必要があります。

1. [docs/context.md](../../context.md)で指定されたYAMLフロントマターを持つエージェントファイルを作成します。
2. `AGENTS.md §1`のAgent Rosterテーブルに行を追加します。
3. 配信パイプラインと検証ツールが認識できるよう、エージェントを`variant.json`(`agents[]`と`agent_manifest`)に登録します。
4. `docs/lifecycle/agents/<name>.md`にライフサイクル記録を作成します。

このプロジェクトの`skills/`(または`.claude/skills/`などのプラットフォームミラー)に新しいスキルを作成する場合:

1. [docs/context.md](../../context.md)に従い、標準フロントマターを持つ`skills/<name>/SKILL.md`を作成します。
2. スキルを`variant.json`(`skills[]`と`skill_manifest`)に登録します。
3. `docs/lifecycle/skills/<name>.md`にライフサイクル記録を作成します。
4. プロジェクトの検証ツール(`bun scripts/validate-skills.ts`、`bun scripts/audit.ts`)を実行し、指摘事項を修正します。

> **同期の義務**: すべてのAIツールが同じ名簿を読み取れるよう、`AGENTS.md`を`docs/context.md ## Agents`と同期させてください。

ワークスペースルートは、自身の名簿とスキルに対して、より大規模なメンテナンスパイプラインを実行します(ライフサイクルスキル、レジストリの一斉点検 — L0ワークスペースルート — ルートの名簿に適用)。variantプロジェクトには、このセクションの義務が適用されます。

---

## §10: 定期スキルレビュースケジュール

**頻度**: 四半期ごと(3か月ごと)
**担当者**: このプロジェクトのPM
**対象**: このプロジェクトの`skills/`セットとプラットフォームスキルのミラー

### レビュー頻度

| 四半期 | 対象月 | 対象 |
|---------|-------------|-------|
| Q1 | 三月 | すべてのアクティブなスキル — 完全な健全性レポート |
| Q2 | 六月 | すべてのアクティブなスキル — 完全な健全性レポート |
| Q3 | 九月 | すべてのアクティブなスキル — 完全な健全性レポート |
| Q4 | 十二月 | すべてのアクティブなスキル — 完全な健全性レポートと非推奨化の一斉点検 |

### レビュー手順

1. **健全性レポートを生成する**
   ```
   bun scripts/validate-skills.ts
   bun scripts/generate-skill-graph.ts
   bun scripts/verify-skill-graph.ts
   ```
   ワークスペースルート専用の依存関係分析ツールはvariantには同梱されません(L0ワークスペースルート — ルートの名簿に適用)。上記のプロジェクト自身の検証ツールが健全性の確認手段となります。

2. **蓄積されたセッション証拠をトリアージする** — セッション証拠ループによって作成された`memory/skill-review/*.md`の記録をレビューします([docs/context.md](../../context.md) → "Session-Evidence Skill Review Loop"を参照)。トリアージ時に`diagnosis`/`candidate`ブロックを記入し、承認された改訂を通常のPM Gateway経路(`AGENTS.md §3`)で処理します。

3. **指摘事項を重要度別にトリアージする**:
   - 🔴 破損した依存関係または循環参照 → 四半期末までに修正
   - 🟡 非推奨の依存関係の使用 → 2週間以内に修正
   - 🟢 表現や例の改善 → 次のリリースサイクルでまとめて対応

4. レビューとトリアージの決定に従って**変更を適用する**。

5. 変更したすべてのスキルについて、`docs/lifecycle/skills/<name>.md`の**ガバナンス記録を更新する**。

6. **非推奨化の一斉点検**(Q4のみ): `last_updated`が12か月より古いスキルをレビューし、それぞれが引き続き適切か、非推奨にすべきかを評価します。

7. 四半期メモリログの`memory/YYYY-MM-DD.md`に、`## Skill Review Q[N] YYYY`の見出しを付けて**結果を記録する**。

### 実行条件(四半期ごとの定期実施以外)

次の場合は、四半期スケジュール外にスキルの健全性チェックを実行します。
- いずれかのスキルが参照するツール、エージェント、またはスクリプトの名前が変更または削除された場合
- 依存関係の循環を生じさせる可能性のある新しいスキルが追加された場合
- プロジェクトの検証ツールがいずれかのブランチでスキルの不具合を報告した場合

---
