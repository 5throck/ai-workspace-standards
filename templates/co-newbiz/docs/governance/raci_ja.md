---
lang: ja
counterpart: raci.md
---
# RACI — ステージゲート審査プロセス

**オーナー**: process-governance-manager
**正式設計**: design v1.0 §2-3 / `docs/governance/process-map.md`
**凡例**: R = 実行責任者(作業を行う) · A = 説明責任者(意思決定に責任を持ち、各行に一者) · C = 相談先 · I = 情報共有先

## ゲートレベルのRACI

| ゲート | アナリスト | Entity IC | Group IC | process-governance-manager | compliance-officer | legal-counsel | risk-officer |
|---|---|---|---|---|---|---|---|
| Screening | R | I | — | C | I | C(許認可の取得経路) | C(Kill Criteriaの事前確認) |
| Pre-FS | R | I | — | C | I | C | C |
| FS | R | I | — | C | C(チェックリストの完全性) | C | C |
| DD | R | I | — | I | C | R(法的リスク登録簿) | C |
| Entity IC | R(メモの準備) | A | I | I | C | C | C(Kill Criteriaの確認) |
| Group IC | C(支援) | R(順位付けへの情報提供) | A | I | I | I | C |

## 領域リードのRACI(横断的)

| 活動 | process-governance-manager | platform-lead | industry-lead | region-lead | PM |
|---|---|---|---|---|---|
| 手順の改定 | R | C | C | C | A |
| RAGルール/閾値の変更 | R | C | — | — | A |
| システムスキーマの変更 | C | R | — | — | A |
| 地域プロファイルの更新 | C | I | — | R | A |
| 業界プロファイルの更新 | C | I | R | — | A |
| ADRの作成 | C | C | C | C | A |

## ガバナンス・運用RACI

| 活動 | compliance-officer | process-governance-manager | ドメインリード(該当する場合) |
|---|---|---|---|
| コンプライアンス監視 | R | I | I |
| 適用除外の承認 — 規程層 | C | C | A = Group IC(表示なし、この表の対象外) |
| 適用除外の承認 — 手順層 | C | A | I |
| 適用除外の承認 — チェックリスト項目 | I | C | A |
| 解釈に関する回答 | C | C | A(当該文書の`owner_agent`) |
| ガバナンスKPIの報告 | R | A | I |

## 注記

- **Entity ICは自らのゲートにおいてAccountableであり、単にConsultedではない** — これが「each entity has structurally different questions from the group」の運用上の意味である(設計 §2-3)。グループが審査を強く望んでいる場合でも、Entity ICを迂回することはできない。
- **Group ICのAccountableとしての役割は、はい・いいえの判断よりも順位付けの判断であることが多い**(ADR-0029) — `group_agenda`の順位付けへの入力に関する「R」は、実際には競合する各エンティティにある。順位付けの計算に用いられる比較可能な入力を各エンティティが作成するためである。
- Entity/Group ICの行に記入がないゲート(スクリーニングからDDまで)には、設計上、アナリスト/ドメインの体制外にAccountableとなる当事者はいない。これらは実務レベルのゲートであり、意思決定ゲートではない。最初の意思決定ゲートはEntity ICである。
- この表は`docs/governance/process-map.md`および`docs/manuals/business-manual.md`から参照されており、複製はされていない — 複製すると内容に食い違いが生じるためである。
