---
id: 90-walkthrough-checklist-greenfield
lang: ja
counterpart: 90-walkthrough-checklist-greenfield
doc_type: tutorial
tracks:
- greenfield
personas:
- P2
- P1
- P3
source_verified_on: '2026-11-19'
verified_on: '2026-12-22'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: bd78b096c8773b5c8c8129f5579be3db70ee550bad8a9c8581da4cddc1ec0c2e
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# 実践チェックリスト: グリーンフィールドを最初から最後まで

**目的:** 人のレビュー担当者が、グリーンフィールド案件を一つ、S1からS12まで実際にたどり、ガイドどおりに画面が動作するかを確認します。

**誰が・いつ:** ガイドの検収担当者、初めて使うプロジェクトリード。一度に一項目ずつチェックします。

**前提条件:** ログインアカウント、デモ案件(`S1-S12 데모 Greenfield 기회`/プロジェクト`DEMO-GF`)または練習用の新規案件。

> [!NOTE]
> デモデータでたどるときは、**読み取り専用**で読むだけにします。ボタンを押したり値を入力したりする項目は、練習用の新規案件でのみ行います。行き詰まったら、項目の横に「ブロック」とメモを書き、[81-troubleshooting](81-troubleshooting.md) を参照します。ガイドと画面が異なる場合は、該当ページの名前と画面の文言を書いて知らせてください。

## 0. 開始([01-getting-started](01-getting-started.md))

- [ ] `ユーザーID`と`パスワード`でログインした。
- [ ] (初回ログインの場合)`パスワード変更`を完了した。
- [ ] レビュー/案件ボードでフィルター`グリーンフィールド`を押し、グリーンフィールドのカード(`DEMO-GF`)が表示されることを確認した。
- [ ] ボードのカードの下にある`事業機会を見る`で案件の概要を開いた。

## 1. 共通ステージ S1〜S3

- [ ] S1([20-common-s1-market-analysis](20-common-s1-market-analysis.md)): `分析対象産業`で産業を一件開き、`基準市場規模(2026)`と`データ信頼度等級`を読んだ。
- [ ] S2([21-common-s2-opportunity-discovery](21-common-s2-opportunity-discovery.md)): 機会ファネルで、`魅力度`と`シナジー`の表示(`提案`/`推奨(未確定)`/`確定`)を区別して読んだ。
- [ ] S3([22-common-s3-synergy-strategic-fit](22-common-s3-synergy-strategic-fit.md)): `この案件のみ`/`全体`を切り替えてみて、`グループ・関係会社プロファイル`を開いた。

## 2. 分岐点 S4([23-common-s4-entry-route-decision](23-common-s4-entry-route-decision.md))

- [ ] `進出方式の推奨`カードがAIの提案であることを確認した。
- [ ] `決定`タブで、`トラック`が`Greenfield — 自社能力で進出`になっていること、`ルート(任意)`が空でもよいことを確認した。
- [ ] `決定履歴`を開き、根拠と検討した代替案を読んだ。
- [ ] 練習用の新規案件で、**保存**と**決定**の違いを理解し、人(リード)だけが**決定**を押すことを確認した。
- [ ] 番号の帯で、6 `対象候補の探索`と7 `対象の選定`が使わないステージとして表示されることを確認した。

## 3. グリーンフィールドステージ S5([40-greenfield-s5-own-entry](40-greenfield-s5-own-entry.md))

- [ ] 能力ギャップ、範囲パネル、進出戦略の推奨を読んだ。
- [ ] 用地、許認可、インセンティブ、地域協力の画面([グリーンフィールドの流れ](10-greenfield-journey.md) を参照)を開いてみた。
- [ ] 許認可(運営を可能にする)と認証(販売を可能にする)が別のものであることを説明できる。

## 4. 事業性分析 S8([30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md)、[41-greenfield-s8-feasibility-analysis](41-greenfield-s8-feasibility-analysis.md))

- [ ] 上部のタブが`概要`、`事業目標`、`技術的実現可能性`、`財務的実現可能性`、`決定`であり、`対象比較・選定`がなく、対象が一つであることを確認した。
- [ ] `財務的実現可能性`を押して下の二段目が表示されることを確認し、`シナリオ比較`のサブタブで、`基準(Base)`、`上昇(Upside)`、`下落(Downside)`のNPV・IRRを読んだ。
- [ ] `WACC`サブタブで`現在の確定値`の出典(`default`など)を確認し、三つの項目を人が確定するまでは`暫定割引率`であり、`FS`のGOがブロックされることを説明できる。
- [ ] `NPV 下位5%`〜`NPV 上位5%`の幅の下にある`信頼区間は売上成長率の不確実性のみを反映しています`という文を見つけた。
- [ ] 採用は**決定記録(人)**で人が行うことを確認した。
- [ ] ゲート`FS`の決定ボタンが案件概要にあることを見つけた。

## 5. デューデリジェンス S9([31-common-s9-dd](31-common-s9-dd.md)、[42-greenfield-s9-dd](42-greenfield-s9-dd.md))

- [ ] `DD対象`の行が「指定された会社がありません … プロジェクト基準でデューデリジェンスします。」であることを確認した。
- [ ] 分野タブ七つと、`表示`の`判定待ちのみ`、`未充足のみ`を押してみた。
- [ ] 判定ボタン**充足**、**未充足**、**該当なし**、**免除申請・紐づけ**の意味を説明できる。
- [ ] `判定完了 · 必須未充足0件`が完了条件であることを確認した。

## 6. 投資構造 S10([32-common-s10-pre-ic](32-common-s10-pre-ic.md)、[43-greenfield-s10-execution-baseline](43-greenfield-s10-execution-baseline.md))

- [ ] 大見出しが`S10 投資構造設計`で、サブタイトルが`設立構造 — 設立法人形態・…`であることを確認した。
- [ ] `投資構造仮説`の四つの軸(節税、責任の隔離、財務レバレッジ、エグジット)と`4軸レビュー完了`の表示を読んだ。
- [ ] `設備投資の執行段階`タブと`資金調達計画`(調達先と使途の合計)を確認した。
- [ ] 実行基準線の確定は人が行うことを確認した。
- [ ] 借入がある場合、`債務・借入`タブの`コベナンツ余裕`が採用ケースの下落時キャッシュフロー基準であり、最低の元利金返済能力(DSCR)1.3倍以上がS10を終える基準であることを説明できる。

## 7. 投資審査と設立実行 S11([33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md)、[44-greenfield-s11-establishment-execution](44-greenfield-s11-establishment-execution.md))

- [ ] `投資委員会資料`と`総合等級`(`AI推奨(承認ではない)`)を読んだ。
- [ ] `法人投資委員会` → `グループ投資委員会`の順序と`決定履歴`を確認した。
- [ ] `設立実行 — 5ステップ`が何ステップ目まで終わっているか(例: `5/5`)を見つけた。
- [ ] ステップの完了と再開は人のみが行うことを確認した。
- [ ] GOを記録するときに`このゲートの状態`を読んで項目ごとの理由を書くこと、および法人・グループのGOは別のレビュー担当者による第二レビューがあってはじめて効力が生じることを説明できる。

## 8. 投資後管理 S12([34-common-s12-post-management](34-common-s12-post-management.md)、[45-greenfield-s12-post-management](45-greenfield-s12-post-management.md))

- [ ] 四半期ごとの`スコアカード推移`で、`目標達成`、`乖離`、`根拠不足`の件数を読んだ。
- [ ] `実行基準線との差異`を見つけた。
- [ ] **プロジェクト終了…**は、前提条件の確認後に人が記録することを確認した。

## まとめ

- [ ] 行き詰まった項目のページ名と画面の文言をまとめて知らせた。
- [ ] ガイド各ページ末尾の「自分で確認する」の質問に答えられる。
- [ ] ブラウンフィールドの流れは [91-walkthrough-checklist-brownfield](91-walkthrough-checklist-brownfield.md) で続けてたどる。

前へ: [82-change-history](82-change-history.md) | 次へ: [91-walkthrough-checklist-brownfield](91-walkthrough-checklist-brownfield.md)
