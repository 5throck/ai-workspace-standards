---
lang: ja
counterpart: route-decision-currency.md
---
# 共有ノート:ルート決定の現行性(S4)

**レイヤー**:共有ノート(手順ではありません。手順を定めるものではなく、それ自体でゲートを阻止するものでもありません)。S4 진출방식 の決定を参照するすべての手順に、Green Field と Brown Field のいずれについても適用されます(`greenfield-screening`、`greenfield-pre-fs`、`brownfield-screening`、`brownfield-pre-fs`、およびトラックに基づくすべての後続ステージ)。

**根拠**:ADR-0135、マイグレーション `db/migrations/0101_route_decision_current.sql`。

## ルール

**ルート決定が改定されると、以前の決定は削除されずに差し替えられ、ゲート/ステージのロジックでは `is_current = 1` を持つ行のみが正となります。**

具体的には:

- ルートは、そのトラック自体のゲートが閉じる前であれば、いつでも再決定できます。例えば、Greenfield→Brownfield の再分類、サブトラックの変更(例:`m_and_a` → `jv`)、または記録された参入ルートのその他の変更です。
- 以前の決定行は、`is_current = 0` を持ち、その `superseded_by` に置き換えた決定の id が設定された状態で `route_decision` に残ります。決정 이력 タブで引き続き表示され、監査記録にも残ります。**新しいルート決定のために既存のルート決定が削除されることはありません。**
- 各案件につき、`is_current = 1` を持つことができるのはちょうど一行です。これはレビューの規律ではなく、データベース(`idx_route_decision_current`、部分一意インデックス)によって強制されます。
- 下書き(`status = 'draft'`)は決して現行ではありません。下書きは作業途中の保存であり、決定ではありません。確定されて初めて正となります。

## レビュアーにとっての意味

- ゲートの判定を記録する際は、**現行の**決定を引用してください。エビデンスパックのトラックが `is_current = 1` と一致しない場合、そのパックは再分類前のものです。手動で整合させず、ゲート前に更新してください。
- 差し替えられた決定は*その時点で何が決定されたか*を示す証拠であり、履歴として引用することは正当です(例:"the Greenfield route was assessed and superseded on <date> for these reasons")。現在有効なルートの証拠には決してなりません。
- ルートを再決定しても、以前のトラックの下ですでに完了した作業が遡って有効または無効になることはありません。以前のトラックの成果物が引き続き有効かどうかは、ゲートで記録される人間の判断であり、スキーマが決めることではありません。

## 実装者にとっての意味

- 正となる決定は、新たな `ORDER BY decided_at DESC LIMIT 1` ではなく、`getCurrentRouteDecision()`(`db/repositories/route-decision.repository.ts`)を通じて読み取ってください。
- 決定を確定する書き込みパスでは、必ず挿入/更新と同じ書き込みパス内で `finalizeRouteDecisionCurrency(opportunityId, newDecisionId, db)` を呼び出してください。これを省略すると、その案件には現行の決定がなくなり、順序を誤ると一意インデックスに違反します。
