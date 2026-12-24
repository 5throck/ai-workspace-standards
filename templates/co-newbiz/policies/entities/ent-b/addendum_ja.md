---
governance_doc_id: pol-ent-b-addendum
layer: policy
title: エンティティ補遺 — ent-b
scope: entity
entity_id: ent-b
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
# エンティティ補遺 — ent-b

**ステータス**: Active(仮のエンティティ — 未解決事項 O-1 を参照)
**拡張元**: [`policies/group/neb-policy.md`](../../group/neb-policy.md)

> `ent-b` は、単一のケースで検証するのではなく、二つの異なるエンティティを対象にスキーマと手順のオーバーライド機構を動作確認できるよう、設計の O-1 デフォルトに従って `ent-a` とともに設定された仮のエンティティです。

## グループポリシーへの追加事項

1. **最低案件規模のオーバーライドなし** — ent-b は内部事前審査を行わず、グループポリシーのデフォルトの Screening 項目に従います(オーバーライド機構がエンティティごとに実際に異なることを証明するため、意図的に別の設定にしている ent-a とは対照的です)。
2. **Green Field の優先セクター**: ent-b の Green Field 審査では、`industry-profiles/shipbuilding-adjacent.yaml` と整合するよう、Stage 1 M1 のデフォルト業種に従って造船関連の製造業を優先します。

## 手順のオーバーライド

ent-b は現在、共有の `greenfield-screening` または `brownfield-screening` 手順をオーバーライドしていません。共有手順をそのまま使用します(`overrides:` キーのない最小限の `references:` ブロック)。これは、参照オーバーライド機構がサポートしなければならないもう一つの有効なケースです(設計 §6.3 "minimal form")。
