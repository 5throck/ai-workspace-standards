---
governance_doc_id: pol-ent-a-addendum
layer: policy
title: エンティティ補遺 — ent-a
scope: entity
entity_id: ent-a
level: entity
version: 1.0.0
enforceability: mandatory
owner_agent: process-governance-manager
approver_role: entity-ic
effective_from: 2026-08-20
review_cycle_months: 12
lang: ja
counterpart: addendum.md
---
# エンティティ補遺 — ent-a

**ステータス**: Active(仮のエンティティ — 未解決事項 O-1 を参照)
**拡張元**: [`policies/group/neb-policy.md`](../../group/neb-policy.md)

> `ent-a` は、実際のエンティティ一覧が確定するまで、設計の O-1 デフォルトに従って初期登録された仮のエンティティです(設計 §15.2、会議 M8 D-M8-3)。この補遺は補遺の形式を示すものであり、そのしきい値は例示であって、実際の子会社のリスク許容度に合わせて設定されたものではありません。

## グループポリシーへの追加事項

この補遺はグループポリシーに事項を**追加**するものであり、いかなる必須条項も緩和しません。

1. **Brown Field レビューの最低案件規模**: KRW 10 十億。このしきい値を下回る案件は、簡易スクリーニング手順に従います(別途定義、まだ起草されていません — Stage 2 のフォローアップ事項)。
2. **追加の社内事前審査**: ent-a では、Screening-gate への移行前に社内の戦略室による事前審査が必要です。これは当面、このシステム外で記録されます(手動承認とし、後のシステム改修で統合予定)。

## 手順の上書き

対応する手順レベルの `references:` + `overrides:` 宣言については、[`procedures/entities/ent-a/brownfield-screening/schema.yaml`](../../../procedures/entities/ent-a/brownfield-screening/schema.yaml) を参照してください(設計 §6.3)。
