---
id: 10-greenfield-journey
lang: ja
counterpart: 10-greenfield-journey
doc_type: explanation
tracks:
- greenfield
personas:
- P2
- P1
source_verified_on: '2026-10-13'
verified_on: '2026-12-22'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 8485dfc2ca7d09e115b17bd307255d65a4a012e94bc38f304933313115a9c9a9
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# グリーンフィールドの流れ(グリーンフィールド進出)

**目的:** 自社の能力で新たに立ち上げて進出する案件が、S1からS12までどのような道をたどるかを一目で把握します。

**対象者・タイミング:** プロジェクトリードとアナリスト。

**前提条件:** なし。このページは読むためのガイドであり、入力する画面ではありません。

> [!NOTE]
> **Green Fieldのみ:** このページはグリーンフィールドの流れです。ブラウンフィールド(既存の企業・資産との結合)は[11-brownfield-journey](11-brownfield-journey.md)を参照してください。ブラウンフィールドのステップ別ガイドは[50-brownfield-s6-target-sourcing](50-brownfield-s6-target-sourcing.md)から[56-brownfield-s12-integration-pmi](56-brownfield-s12-integration-pmi.md)までです。

> [!NOTE]
> このページの画面キャプチャは練習用のデモデータで撮影しています。案件名、数値、担当者名はお使いのデータと異なる場合があります。

## 流れの概要

<svg viewBox="0 0 860 90" width="100%" role="img" xmlns="http://www.w3.org/2000/svg">
  <title>グリーンフィールドの流れ: S6・S7をスキップし、S5からS8へ直接進む</title>
  <defs>
    <marker id="wiki-ah" markerWidth="7" markerHeight="7" refX="5.5" refY="3" orient="auto">
      <path d="M0,0 L6,3 L0,6 z" fill="var(--border)"></path>
    </marker>
  </defs>
  <rect x="16" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="45" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S1</text>
  <line x1="76" y1="33" x2="84" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="86" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="115" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S2</text>
  <line x1="146" y1="33" x2="154" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="156" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="185" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S3</text>
  <line x1="216" y1="33" x2="224" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="220" cy="33" r="3" fill="var(--primary)"></circle>
  <rect x="226" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="255" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S4</text>
  <line x1="286" y1="33" x2="294" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="290" cy="33" r="3" fill="var(--primary)"></circle>
  <rect x="296" y="20" width="58" height="26" rx="6" fill="var(--primary)" fill-opacity="0.08" stroke="var(--border)"></rect>
  <text x="325" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S5</text>
  <path d="M 354,26 Q 430,4 506,26" fill="none" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></path>
  <rect x="366" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)" stroke-dasharray="4 3"></rect>
  <text x="395" y="37.5" text-anchor="middle" font-size="13" fill="var(--muted-fg)">S6</text>
  <rect x="436" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)" stroke-dasharray="4 3"></rect>
  <text x="465" y="37.5" text-anchor="middle" font-size="13" fill="var(--muted-fg)">S7</text>
  <rect x="506" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="535" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S8</text>
  <line x1="566" y1="33" x2="574" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="570" cy="33" r="3" fill="var(--primary)"></circle>
  <rect x="576" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="605" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S9</text>
  <line x1="636" y1="33" x2="644" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="640" cy="33" r="3" fill="var(--primary)"></circle>
  <rect x="646" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="675" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S10</text>
  <line x1="706" y1="33" x2="714" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="716" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="745" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S11</text>
  <line x1="776" y1="33" x2="784" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="780" cy="29.5" r="2.6" fill="var(--primary)"></circle>
  <circle cx="780" cy="36.5" r="2.6" fill="var(--primary)"></circle>
  <rect x="786" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="815" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S12</text>
  <text x="16" y="82" font-size="12" fill="var(--muted-fg)">小さな丸: ゲート (Screening · Pre-FS · FS · DD · 法人・グループ) · 点線の枠: ブラウンフィールド専用ステップ S6·S7 (スキップ)</text>
</svg>

ゲート名は画面に表示されるとおりに記載しています(`Screening`、`Pre-FS`、`FS`、`DD`)。S11では`法人投資委員会`と`グループ投資委員会`が順に開かれます。

![グリーンフィールド案件のプロジェクト段階の帯](images/gf-05-process.png)
*グリーンフィールドプロジェクトの`プロジェクト段階`。S6、S7の行に`該当なし`が付いています。デモプロジェクト`DEMO-GF`。*

## ステップ別の概要

| ステップ | 使用するか | 内容 | 終了時に開かれるゲート | ガイド |
|---|---|---|---|---|
| S1 市場分析 | はい(共通) | 市場の規模と構造を確認する | `Screening` | [20-common-s1-market-analysis](20-common-s1-market-analysis.md) |
| S2 機会発掘 | はい(共通) | シグナルをスコア付きの機会にする | `Screening` | [21-common-s2-opportunity-discovery](21-common-s2-opportunity-discovery.md) |
| S3 シナジー・戦略的適合性 | はい(共通) | 自社と合うか、必要能力は何かを確認する | `Screening` | [22-common-s3-synergy-strategic-fit](22-common-s3-synergy-strategic-fit.md) |
| S4 進出方式の決定 | はい(分岐点) | `トラック`を`Greenfield`に選び、サブルートを記録する | `Pre-FS` | [23-common-s4-entry-route-decision](23-common-s4-entry-route-decision.md) |
| S5 グリーンフィールド進出 | はい(グリーンフィールドのみ) | 能力ギャップ、進出戦略、投資費のレビュー要件 | `Pre-FS` | [40-greenfield-s5-own-entry](40-greenfield-s5-own-entry.md) |
| S6 対象候補の発掘 | スキップ | ブラウンフィールド専用 | なし | |
| S7 対象の選定 | スキップ | ブラウンフィールド専用 | なし | |
| S8 事業性分析 | はい(単一範囲) | 対象が1つの事業ケースと加重平均資本コスト | `FS` | [41-greenfield-s8-feasibility-analysis](41-greenfield-s8-feasibility-analysis.md)、共通の説明 [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md) |
| S9 デューデリジェンス・検証 | はい | グリーンフィールドのデューデリジェンス点検表の判定 | `DD` | [42-greenfield-s9-dd](42-greenfield-s9-dd.md)、共通の説明 [31-common-s9-dd](31-common-s9-dd.md) |
| S10 投資構造の設計 | はい | 設立法人形態、4軸レビュー、資金調達、投資の分割執行 | なし | [43-greenfield-s10-execution-baseline](43-greenfield-s10-execution-baseline.md)、共通の説明 [32-common-s10-pre-ic](32-common-s10-pre-ic.md) |
| S11 投資審査・実行 | はい | 投資委員会資料、法人・グループ審議、設立実行5段階、実行基準線 | `法人投資委員会`、`グループ投資委員会` | [44-greenfield-s11-establishment-execution](44-greenfield-s11-establishment-execution.md)、共通の説明 [33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md) |
| S12 投資後管理 | はい | 四半期点検、移行決定、実行基準線との差異 | なし | [45-greenfield-s12-post-management](45-greenfield-s12-post-management.md)、共通の説明 [34-common-s12-post-management](34-common-s12-post-management.md) |

この表の「終了時に開かれるゲート」は、`process/flow.spec.yaml`に記載されたステップごとのゲートです。プロセス仕様にはステップごとの所要期間は記載されていません。期間は案件によって異なるため、このガイドでは約束しません。代わりに、前のステップが終わらないと次のステップが開かないという前後関係だけを前提に計画してください(下の「ステップ間の依存」節を参照)。

> [!NOTE]
> **S10のゲート:** S10はゲートを開きません。4軸レビューと資金調達条件が完了してはじめてS11に進みます(下の「ステップ間の依存」節)。

## S4で道が分かれます

S4の`決定`タブで`トラック *`に`Greenfield — 自社能力で進出`を選ぶと、以降の道はこのページの流れになります。このとき`ルート (任意)`欄がグリーンフィールドのサブルートです。このサブルートが、後のS9、S10、S12の画面を変えます。

| `ルート (任意)`の選択 | 意味 | 以降への影響 |
|---|---|---|
| (空欄のまま、`選択...`) | 新規用地に新たに設立する。画面上は`新規用地設立(サブトラックなし)`と表示される | S9で用地の現地デューデリジェンスなど用地ステップが既定で適用される |
| `既存事業 R&BD 拡張` | すでに行っている事業の上に研究開発を重ねる | S9で`用地が必要か`の確認と`人員・組織計画`タブが表示される |
| `社内ベンチャー(CVC)` | 社内ベンチャーとして育てる | 上と同じで、`法人設立準備`の点検表が追加される |

入力手順の詳細は[23-common-s4-entry-route-decision](23-common-s4-entry-route-decision.md)を参照してください。`決定`は不変の記録なので、一度記録したら修正せず、新しい決定として残します。

> [!NOTE]
> サブルートを空欄のまま決定を記録しても、ブロックはされません。ただし、`既存事業 R&BD 拡張`や`社内ベンチャー(CVC)`に該当する案件であれば、S4で選択してください。後でS9が開いたときに、この値を見て点検表の範囲が決まります。

## スキップするステップ: S6とS7

グリーンフィールドは対象会社を探さないため、S6`対象候補の発掘`とS7`対象の選定`を経由せず、S5からS8へ直接進みます。画面で確認できる様子は次のとおりです。

- 番号の帯で、6、7に取り消し線と`該当なし`が付きます。
- `プロジェクト段階`の一覧のS6、S7の行に`該当なし`が付き、ゲート`対象選定`はグレーのまま残ります。
- S8の上部タブは`概要`、`事業目標`、`技術的実現可能性`、`財務的実現可能性`、`決定`です。`対象比較・選定`タブはありません(対象が1つだけのためです)。

![グリーンフィールド案件でS6のアドレスを直接開いたとき](images/gf-06-s6-not-applicable.png)
*グリーンフィールド案件でS6のアドレスを直接開くと、ブラウンフィールドの画面の代わりに`Green Fieldには適用されないステップです`という案内と`Green Fieldトラックの次のステップ: グリーンフィールド進出へ移動`ボタンが表示されます。デモ案件。*

> [!NOTE]
> **注意:** 番号の帯では`該当なし`ですが、アドレスを直接入力してS6を開いても、ブラウンフィールドの画面は開かず、適用されないステップの案内だけが表示されます。画面の`グリーンフィールド進出へ移動`ボタンを押すと、番号の帯の`5 グリーンフィールド進出`に戻ります。

## 人が直接決めるポイント

AIは草案と提案だけを作成します。以下は人だけが記録できます。

| 場所 | 人が行うこと | 担当 |
|---|---|---|
| S4 `決定`タブ | `トラック`と`ルート`の決定(`決定`ボタン) | プロジェクトリード |
| S5 `Pre-FS`ゲート | GO、HOLD、KILLの決定記録、その後`プロジェクトに昇格` | プロジェクトリード(ゲートの承認は人) |
| S8 | 事業ケースの`採択`、加重平均資本コストの確認、`FS`ゲートの決定 | プロジェクトリード、アナリストは提案まで |
| S9 | 点検項目の判定、`用地の必要性を確認`、`DD`ゲートの決定 | アナリストが判定、ゲートはリード |
| S10 | 投資構造の仮説の記録、投資の分割執行の承認(申請者と承認者は別の2人) | アナリストが記録、承認は別の人 |
| S11 | 法人・グループ投資委員会の決定、設立実行の完了処理と再開、実行基準線の確定 | 委員会の決定は人、基準線の確定はプロジェクトリード |
| S11 | 法人・グループGOの第二レビュー、条件の解消 | GOを記録した人とは別の委員会レビュアー |
| S12 | 四半期の`移行決定`の記録 | 人(決定主体はベンチャーポートフォリオ投資審議) |

GOを記録するときに確認する事項(`このゲートの状態`、項目別の理由、AIの推奨と異なる場合の理由)は、どのゲートでも同じです。詳しくは[33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md)を参照してください。関連ページ: [02-roles-and-permissions](02-roles-and-permissions.md)。

## ステップ間の依存

| 境界 | 次に進む条件 |
|---|---|
| S5の終了 | `Pre-FS`ゲートがGOで記録されて、はじめて`プロジェクトに昇格`を押せる。ここで案件がプロジェクトになり、S8へ進む |
| S8の終了 | `FS`ゲート。事業ケースが`採択`されている必要がある |
| S9の終了 | `DD`ゲート。適用される点検表のすべての項目が判定され、必須未充足が0件である必要がある |
| S10の終了 | 4軸レビューが完了し、資金調達の調達と使途が一致している必要がある |
| S11の終了 | 2つの投資委員会がともにGOで、設立実行5段階が5/5(該当するプロジェクト)であり、実行基準線をプロジェクトリードが確定している必要がある |
| S12 | ゲートはなく、四半期ごとに点検と移行決定を記録する |

## 既知の不一致

- 番号の帯はS6、S7を`該当なし`と表示しますが、アドレスで直接開くとブラウンフィールドの画面が開きます(上の注意を参照)。
- 練習用データのグリーンフィールド案件のS4画面には`推奨: Brownfield`が表示されます。実際の案件では推奨が異なる場合があり、推奨はあくまで提案です。

## 要点

- グリーンフィールドはS5からS8へ直接進み、S6・S7はスキップします。
- S4で`トラック`を`Greenfield`として記録し、`ルート (任意)`のサブルートがS9・S10・S12の画面範囲を変えます。
- ゲート決定と進出方式の記録は人だけが行い、AIは草案と提案だけを作成します。
- `決定`は不変の記録です。
- プロジェクト画面の`用地`、`許認可`、`インセンティブ`、`地域協力`の補助画面のガイドは、まだ作成予定です。

前へ: [23-common-s4-entry-route-decision](23-common-s4-entry-route-decision.md) | 次へ: [40-greenfield-s5-own-entry](40-greenfield-s5-own-entry.md)
