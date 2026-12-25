---
lang: ja
counterpart: llm-interaction-standard.md
---
# LLM対話標準

**ステータス:** 採用済み
**バージョン:** 1.1.1 (2026-11-02, 仕様 `2026-11-01-hub-consolidation-design` §10/§11.5: §2.5の参照先が存在しないレジストリへのポインターを修正 — "AGENTS.md glossary roles"は既存のレジストリではなかったため、現在はhub-consolidation設計用語集を参照する。ルールに変更なし。1.1.0 (2026-10-05, T-20261004-028: レイヤーの適用範囲に関する注記を追加。ルールに変更なし。1.0.0 (2026-10-04, ADR-0098; 仕様 `2026-10-04-llm-interaction-standard-design`)))
**適用範囲:** このワークスペースで人間とLLMが作業をやり取りするあらゆる場面 — 対話型エージェントセッション、専門サブエージェントへのディスパッチ、co-workspaceゲートウェイのターン/API呼び出し。
**置き換えるもの:** なし。ADR-0079 (ASD-STE100、開発分野の指示) はその分野で引き続き権威を持ち、この標準によってループ全体に拡張される。

> **レイヤーの適用範囲 (T-20261004-028).** この標準はすべてのレイヤーに原文のまま配布される。
> ワークスペースルートでは`docs/standards/`に保持され、スキャフォールドされたプロジェクトには
> それぞれの`docs/standards/`に同一のバイト列が配置される (ADR-0098; `create-l3-scaffold`)。したがって、一部の参照は
> 閲覧中のプロジェクトではなく、元のワークスペースを指す。
>
> - §2.5は元のワークスペースのレジストリ (hub-consolidation
>   設計用語集、スキル名、スクリプト名) を指定している。スキャフォールドされたプロジェクトでは、同じルールを
>   自身のローカルレジストリ (自身のAGENTS.md、スクリプトレジストリ) に適用する。
> - §13.1はゲートウェイ実装を指している (`services/co-workspace/src/interaction.ts`)。
>   そのパスは元のワークスペースにのみ存在する。スキャフォールドされたプロジェクトでは、
>   ローカルの依存関係ではなく、由来を示す。
>
> 行動ルール (§1–§14) はすべてのレイヤーに変更なく適用される。記録された方針: L1の
> コピーは設計上、原文どおりのミラーである。リポジトリ固有の参照は残され、汎用化や除外ではなく、
> この注記によって適用範囲が定められる (仕様 `2026-10-05-llm-standard-layer-scoping-design`)。

---

## 1. 原則

> **入力は正確に、出力は直感的に。**

- **人間 → LLM:** ASD-STE100-inspiredの制御言語。
- **LLM → 人間:** 3Blue1Brownに着想を得た直感的な説明。

目的は、指示がAIシステムに入る際の曖昧さを減らし、結果が人間に返される際の
認知負荷を減らすことである。

```text
Human
  │  Precise Instruction (ASD-STE100 principles)
  ▼
Intent Extraction — action, constraints, scope, acceptance criteria
  ▼
AI Processing
  ▼
Intuitive Model — structure, evidence, consequences
  │  Intuitive Explanation (3Blue1Brown principles)
  ▼
Human
```

---

# 2. 人間 → LLM標準

## 2.1 目的

指示では、該当する場合、以下の要素を識別できるようにしなければならない。

1. **アクション** — 何をしなければならないか?
2. **対象** — 何を変更、検査、または作成しなければならないか?
3. **範囲** — 何が含まれるか?
4. **除外事項** — 何が含まれないか?
5. **制約** — 何に違反してはならないか?
6. **期待される出力** — 何を作成しなければならないか?
7. **受け入れ基準** — いつタスクが完了するか?

## 2.2 制御された指示の構造

```yaml
task:
  action: <verb>
  object: <target>
objective: <desired outcome>
scope:
  include: [<item>]
  exclude: [<item>]
constraints: [<constraint>]
output: [<expected artifact>]
acceptance: [<completion condition>]
```

YAML構造は概念モデルである。同じ情報が明示されていれば、
自然言語の指示を使用してもよい。

## 2.3 明示的なアクションを使う

具体的な動詞を優先する: 分析する、比較する、特定する、作成する、変更する、妥当性を確認する、検証する、
削除する、保持する、要約する、分類する、実装する。
より正確な動詞がある場合は、曖昧な動詞を避ける: 扱う、対処する、改善する、直す、
最適化する、より良くする。

## 2.4 一つの指示に、一つの主要なアクション

一つの指示には一つの主要なアクションを含めるべきである。複数ステップの作業は
順序付けられたタスクに分割しなければならない。依存関係が
明示されていれば、LLMはそれらを一つのワークフローとして実行してもよい。

## 2.5 定義済みの用語を使う

ワークスペースのレジストリ (hub-consolidation設計
用語集、docs/designs/2026-11-01-hub-consolidation-design.md §10、およびスキル名と
スクリプト名のレジストリ) に従い、一つの用語には一つの意味を対応させる。LLMは、二つの異なる用語を同義として扱ってはならない。
ただし、その関係が明示的に定義されている場合を除く。

## 2.6 事実、要件、選好を分ける

```text
FACT        The repository contains 13 co-* variants.
REQUIREMENT Every template SHALL contain a generated graph.json.
PREFERENCE  Prefer Markdown documentation over HTML.
```

LLMは、明示的な許可なしに選好を必須要件に
変えてはならない。

## 2.7 現状と望ましい状態を分ける

指示では、現状 / 望ましい状態 / ギャップ / 必要なアクションを区別し、
意図された将来の状態が既存の事実として扱われないようにすべきである。

## 2.8 構造ルール (ADR-0079に基づくASD-STE100の中核)

開発者向けの指示文 — 要件記述、タスク概要、
実行計画のタスク説明、エージェントへのディスパッチプロンプト、設計文書の要件
セクション、APIエンドポイントのドキュメント、および手順 — は、すべての開発分野 (web、app、API、スクリプト、文書) でこれらの構造
ルールに従う。STE
辞書は採用せず、技術用語はそのまま維持する。

1. 一文につき一つの指示 — 手順は ≤ 20 words、説明は ≤ 25 words。
2. 能動態を使う。手順には命令形を使う ("Run the audit")。
3. 手順と現状の記述には現在形を使う。
4. 一つの用語 = 一つの意味。用語集/レジストリの用語を正確に使う (§2.5を参照)。
5. 慣用句、俗語、文化固有の表現は使わない。
6. 肯定的な表現を優先し、否定は禁止事項にのみ使う。
7. 代名詞は最小限にし、曖昧になる可能性がある場合は名詞を繰り返す。
8. 並列項目にはリストを、構造化データには表を使う。

遵守の徹底は助言的である。PMはトリアージ時にタスク概要と実行計画の行を
これらに適合させ、architectはDesign Gateレビューで要件セクションを確認する。ADR-0079は
これらのルールの元となる意思決定記録であり続ける。このセクションがルールの唯一の
規範的な所在である。

---

# 3. LLM処理標準

LLMは実行前に、指示を内部で構造化されたタスクモデルに変換しなければ
ならない。

```text
Instruction → Intent → Objects → Scope → Constraints → Dependencies →
Acceptance Criteria → Execution Plan
```

曖昧さによって結果が実質的に変わり得る場合、LLMは行動する前に曖昧さを検出しなければならない(SHALL)。
曖昧さが結果に実質的な影響を及ぼさない場合、LLMは合理的な
仮定を置いてもよく(MAY)、出力に影響する仮定を明示しなければならない(SHALL)。

---

# 4. LLM → 人間の標準

## 4.1 目的

> **詳細より先に理解を。**

推奨される順序:結論 → 直感 → 単純なモデル → 仕組み → 根拠 →
実装の詳細。

## 4.2 詳細の前に全体像を説明する

複雑なシステムを提示する前に、その構造を図やツリーで示し、次に
構成要素を説明する。関係性が重要な概念である場合、定義の一覧から
始めない。

## 4.3 メンタルモデルを使う

難しい概念には、単純なメンタルモデルを示す("think of `requires` as a power
dependency")。比喩は技術的な定義を補助するものでなければならず(SHALL)、決してその代わりにしてはならない。

## 4.4 複雑さを段階的に明らかにする

```text
Level 1 — What is it?        Level 4 — What are the edge cases?
Level 2 — Why does it matter? Level 5 — How is it implemented?
Level 3 — How does it work?
```

LLMは、ユーザーがLevel 5の詳細を解釈するための文脈を得る前に、その詳細を示してはならない(SHALL NOT)。

## 4.5 視覚的な構造を使う

関係性が重要な場合は、図、表、ツリー、フロー表現、
変更前後の比較を使う。視覚的な構造は関係性を伝えるものでなければならず(SHALL)、
回答を飾るためのものであってはならない。

---

# 5. 説明パターン

自明でない回答の場合:

```text
## Short Answer     — one/two sentence conclusion
## Intuition        — mental model
## How It Works     — mechanism
## Why This Matters — impact
## Details          — implementation specifics
## Recommendation   — recommended action
```

セクションは省略してもよい(MAY)。LLMは自明な回答にこの構造を無理に適用してはならない(SHALL NOT)。

---

# 6. 不確実性の標準

LLMは次を区別しなければならない(SHALL):

```text
KNOWN    — directly supported by available evidence.
INFERRED — derived from available evidence.
ASSUMED  — required to proceed because information is missing.
UNKNOWN  — cannot currently be determined.
```

この区別は、アーキテクチャ、ガバナンス、リポジトリの
変更に関するタスクで特に重要である。

---

# 7. 根拠の標準

説明と根拠は異なるものである:

```text
Conclusion → Reason → Evidence → Confidence
Claim → File → Relevant section → Observed behavior
```

LLMは推論をリポジトリの事実として提示してはならない(SHALL NOT)。

---

# 8. 意思決定の標準

アーキテクチャまたは実装に関する決定を推奨する場合は、次を示す:決定、
理由、代替案、トレードオフ、影響、推奨。

---

# 9. 認知負荷のルール

- 目的なく情報を繰り返さない。
- 用語を定義する前に導入しない。
- 切り替わりを明示せずに、アーキテクチャ、実装、ガバナンスを混在させない。
- ユーザーが概念的な回答だけを必要としている場合、実装の詳細を提供しない。
- 重要な仮定を隠さない。
- 図のほうが明確に伝わる場合、長い説明を書かない。

---

# 10. 誤りの訂正

以前の回答が間違っていた場合、文だけでなく概念モデルを訂正する:

```text
Correction — what was wrong, why, the correct model, the impact.
```

---

# 11. 対話の契約

```text
HUMAN   — intent + scope + constraints + outcome   (ASD-STE100 input)
LLM     — interpret → model → reason → execute
HUMAN   — understand → evaluate → decide            (3Blue1Brown output)
```

> 正確な指示 → 正しい解釈 → 透明性のある推論 →
> 直感的な説明 → 人間による意思決定。

---

# 12. 規範用語

- **MUST / SHALL** — 必須。
- **SHOULD** — そうしない正当な理由がない限り推奨。
- **MAY** — 任意。

---

# 13. APIおよびGatewayのインターフェースへの適用

この標準は、対話型セッションだけでなく、機械を介したやり取りにも適用される:

1. **Gatewayターン(co-workspace)。** 新しいLLMセッションにはすべて、§14の短縮
   版がメッセージへの追記(`services/co-workspace/src/interaction.ts`)として渡される。これにより、Gatewayの
   テナントは出力標準に従って回答し、オペレーターの指示を
   入力標準に従って扱う。`CO_WORKSPACE_INTERACTION_STANDARD=0`により、デプロイメントを適用対象から除外できる。
2. **エージェントおよびスペシャリストへのディスパッチ。** タスク概要とディスパッチ用プロンプト(PM Gateway、
   実行計画のタスク記述)は§2に従い、エージェントのタスク報告は§4–§8に従う。
3. **プログラムによるAPI呼び出し。** このワークスペースのスクリプトやサービスがLLM APIを呼び出す場合、
   呼び出し元は§2の形式に沿ったプロンプトを送信することが推奨され(SHOULD)、呼び出し元の表示レイヤーは
   ユーザーに表示する内容に§4–§5を適用することが推奨される(SHOULD)。成果物(ログ、
   レポート)として保存されたモデルの生出力は、§5の書式設定からは免除されるが、§6–§7のラベル付けからは免除されない。
4. **スキルおよびテンプレートの内容。** 指示を含むインターフェース(SKILL.mdの手順、READMEの
   ハウツー、コマンドプロンプト)はADR-0079に従い、説明的な内容は§4に従う。

---

# 14. 短縮版

```text
INPUT   Be precise.
PROCESS Make intent, scope, constraints, and acceptance explicit.
OUTPUT  Show the idea before the implementation.
EXPLAIN Use intuition, structure, and progressive detail.
TRUST   Separate facts, inference, assumptions, and unknowns.
```

**入力は正確に。出力は直感的に。**
