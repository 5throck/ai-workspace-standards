---
lang: ja
governance_doc_id: gov-legal-signoff-protocol
layer: guideline
title: 法務顧問による承認手順
owner_agent: process-governance-manager
version: 1.0.0
status: approved
approved_by: human decider, chat 2026-10-13
counterpart: legal-signoff-protocol.md
---
# 法律顧問による承認手順

## 目的

法律を引用するチェックリスト項目は、AIによる草案(`draft-AI`)として開始されます。この手順は、指名された弁護士によるレビューの記録方法を定め、
項目を証拠とともに`counsel-reviewed`または`confirmed`に移行できるようにします。これは情報提供のみを目的とし、ゲートや作業を妨げることはありません。
`memory/meeting-2026-10-13-residual-items.md`の法律顧問によるラウンド 2で提案され、2026-10-13にチャットで人間の決定者によって承認されました。

## 成果物

`legal-signoff/<checklist>@<version>.yaml`(チェックリスト = `checklists/<stem>.yaml`のステム、バージョン = レビューされたチェックリストのバージョン)。
テンプレート:`legal-signoff/_template.yaml`。

項目ごと:`item_id`、`authority`(法律名、MST、条文)、`verdict`(`confirm` | `revise` | `hold`)、署名者の氏名と資格
(ファイル単位)、`signed_on`の日付、任意の注記。

## 役割

- 指名された一人の弁護士が署名します(署名者)。**署名者:人間の決定者が指名予定** - まだ指名されていないため、現時点ではどの項目も法律顧問によるレビュー済みとしてマークできません。
- 一人の人間の承認者(署名者とは別人)が記録を承認します。承認者は必ず人間であり、エージェントではありません。
- エージェントはファイルを草案として準備できますが、署名や承認はできません(エージェントは独自のアカウントを保有していません)。

## 粒度

項目単位。チェックリスト単位の署名は、引用のみの修正(条文番号、表記、確認日。同じ義務、同じ人物)に限り認められます。

## チェックリストYAMLへの対応

| 承認判定 | チェックリスト項目 |
|---|---|
| `confirm` | `review_status: counsel-reviewed`(人間の承認者も承認した後は`confirmed`)、`reviewer` = 署名者の氏名、`verified_on` = `signed_on` |
| `revise` | 担当者がテキストを修正し、新しいバージョンとして再提出します。ステータスは`draft-AI`のままです。 |
| `hold` | ステータスは`draft-AI`のままで、項目は"needs judgement"として一覧表示されます。 |

`checklists/_validate.ts`(v1.5.0)は、項目IDが存在すること、判定のenum、署名者、資格、承認者、日付が存在すること、
および`counsel-reviewed`または`confirmed`を持つすべての項目に、レビュー担当者と日付が一致する`confirm`のエントリがあることを強制します。

## 30日ルール

承認依頼から30日後も署名されていない項目は、ゲートの証拠から外され、レビュー画面上で"needs judgement"に移行します。
これは情報提供のみを目的とし、作業やゲートを妨げることはありません。

## 暫定マーカー

署名されるまで、項目には`"AI 작성 · 법령 원문 일부 확인 · 변호사 검토 전 — 확정 아님"`(引用された韓国語のマーカー)が表示されます。

## 限界

意思決定支援であり、法的意見ではありません。認証の移転可能性などに関する結論には、設計上の要件に従い、引き続き認証機関または法律顧問が必要です。
