---
id: 11-brownfield-journey
lang: ja
counterpart: 11-brownfield-journey
doc_type: explanation
tracks:
- brownfield
personas:
- P2
- P1
source_verified_on: '2026-11-22'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: c4e8336e7c256ed2ef4339b10a31d498f745b911f56dced6cc2b569f33cf2161
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# ブラウンフィールドの道筋(既存企業・資産と組み合わせる)

**目的:** 既存企業や資産と組み合わせて参入する案件が、S1 から S12 までどのような道をたどるか、どこで人が決定するかを一目で把握します。

**対象者・タイミング:** プロジェクトリードとアナリスト。S4 で `Brownfield` を選んだ後に読みます。

**前提条件:** S1–S3 の成果物、プロジェクトの `lead` または `member` 権限。

> [!NOTE]
> **Brown Field のみ:** この道筋は、S4 で `トラック` を `Brownfield — 既存企業・資産と組み合わせる` として記録した案件だけが進みます。新規に立ち上げる道筋は [10-greenfield-journey](10-greenfield-journey.md) を見てください。ブラウンフィールドは M&A と同義ではありません。下の 7 種類の中から `ルート` を別途選びます。

> [!NOTE]
> このページの画面キャプチャは、試験用の仮想資料(デモ)で撮影しています。画面に表示される会社名や数字は、皆さんの資料とは異なります。

![ステップ帯:ブラウンフィールド案件では 5 グリーンフィールド進出が該当なしと表示される](images/s7-03-target-selection.png)
*キャプション:デモのブラウンフィールド案件の `7 対象選定` 画面。ステップ帯で `5 グリーンフィールド進出` に `該当なし` の表示が付き、現在の表示は 1 か所だけに付きます(図では `7 対象選定`)。*

## 道筋の概要

<svg viewBox="0 0 860 90" width="100%" role="img" xmlns="http://www.w3.org/2000/svg">
  <title>ブラウンフィールドの道筋:S5 を飛ばし、S6・S7 で対象を絞り込む</title>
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
  <path d="M 284,26 Q 325,6 366,26" fill="none" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></path>
  <circle cx="325" cy="16.5" r="3" fill="var(--primary)"></circle>
  <rect x="296" y="20" width="58" height="26" rx="6" fill="none" stroke="var(--border)" stroke-dasharray="4 3"></rect>
  <text x="325" y="37.5" text-anchor="middle" font-size="13" fill="var(--muted-fg)">S5</text>
  <rect x="366" y="20" width="58" height="26" rx="6" fill="var(--primary)" fill-opacity="0.08" stroke="var(--border)"></rect>
  <text x="395" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S6</text>
  <line x1="426" y1="33" x2="434" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="436" y="20" width="58" height="26" rx="6" fill="var(--primary)" fill-opacity="0.08" stroke="var(--border)"></rect>
  <text x="465" y="37.5" text-anchor="middle" font-size="13" fill="var(--fg)">S7</text>
  <line x1="496" y1="33" x2="504" y2="33" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="500" cy="33" r="3" fill="var(--primary)"></circle>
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
  <text x="16" y="82" font-size="12" fill="var(--muted-fg)">小さな円:ゲート (Screening · Pre-FS · Target Screening · FS · DD · 法人・グループ) · 点線の枠:グリーンフィールド専用ステップ S5 (スキップ)</text>
</svg>

| ステップ | 使うか | 一行説明 | 案内 |
|---|---|---|---|
| S1–S3 | はい(共通) | 市場、機会、シナジー・戦略適合性 | [20-common-s1-market-analysis](20-common-s1-market-analysis.md), [21-common-s2-opportunity-discovery](21-common-s2-opportunity-discovery.md), [22-common-s3-synergy-strategic-fit](22-common-s3-synergy-strategic-fit.md) |
| S4 参入方式の決定 | はい | ここで `トラック` と `ルート` を記録する | [23-common-s4-entry-route-decision](23-common-s4-entry-route-decision.md) |
| S5 グリーンフィールド進出 | スキップ | グリーンフィールド専用。ステップ帯に `該当なし` と表示される | なし |
| S6 対象候補の発掘 | はい | 目標市場を決めて候補リスト(`候補全体リスト`)を埋め、人が `Pre-FS` ゲートに `GO` を記録して閉じる | [50-brownfield-s6-target-sourcing](50-brownfield-s6-target-sourcing.md) |
| S7 対象選定 | はい | S6 が `Pre-FS` GO で終わった後に開く。候補審査を終えて最終候補一覧を作り、参入形態の評価と `Target Screening` ゲートを記録する | [51-brownfield-s7-target-selection](51-brownfield-s7-target-selection.md) |
| S8 事業性分析 | はい | 候補グループの対象別の事業性を比較し、人が対象を選ぶ | [52-brownfield-s8-feasibility-analysis](52-brownfield-s8-feasibility-analysis.md) |
| S9 デューデリジェンス・検証 | はい | 取引形態に合ったチェックリストと M&A 必須検証 6 項目 | [53-brownfield-s9-dd](53-brownfield-s9-dd.md) |
| S10 投資構造設計 | はい | 投資主体、`債務・借入`、合弁条件 | [54-brownfield-s10-deal-structure](54-brownfield-s10-deal-structure.md) |
| S11 投資審査・実行 | はい | 法人投資委員会 → グループ投資委員会、キックオフ | [55-brownfield-s11-closing](55-brownfield-s11-closing.md) |
| S12 投資後管理 | はい | 統合(PMI)とポートフォリオ点検 | [56-brownfield-s12-integration-pmi](56-brownfield-s12-integration-pmi.md) |

グリーンフィールドと共通で使うページの説明は [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md) ~ [34-common-s12-post-management](34-common-s12-post-management.md) にあります。

## S4 で分かれる点

S4 の `決定` タブで `トラック` を `Brownfield — 既存企業・資産と組み合わせる` に選ぶと、`ルート * (Brownfield)` も必ず一緒に選びます。この選択が、S9 でどのチェックリストと範囲が適用されるかを決めます。そのため S4 以降で最も重い選択です。

### 7 種類のルートと選ぶ場面

| `ルート` | こんなときに選ぶ | S9 で変わる点 |
|---|---|---|
| `M&A` | 対象会社の経営権を買って取得するとき | 基準となる全体範囲。除外される項目はない |
| `JV(合弁)` | パートナーと新しい合弁会社を共同で設立するとき | 合弁に合わせて読む項目と除外項目が生じ、パートナー用チェックリストが加わる |
| `戦略投資` | 経営権なしで持分を買い、事業連携を狙うとき | 企業結合届出と外国人投資審査の項目が加わる |
| `少数株主投資` | 少数持分のみを取得するとき | 上と同じ届出・審査項目とパートナー用チェックリストが加わる |
| `戦略提携` | 持分なしで契約により協力するとき | パートナー用チェックリストが加わり、持分取得を前提とした項目は除外されるか読み方が変わる(7 種類の中で変化が最も大きい) |
| `R&BD(共同研究)` | 技術中心に共同研究や技術確保を行うとき | 技術チェックリストが加わる |
| `社内ベンチャー(CVC)` | 自社のベンチャー投資組織で投資するとき | 企業結合届出と外国人投資審査の項目が加わる |

選びにくいときは、S4 画面の `進出方式の推奨` を参考にします。推奨は提案にすぎず、記録はプロジェクトリードが行います。

> [!NOTE]
> 7 種類のうち `M&A` だけが基準範囲をそのまま使います。残りの 6 つは S9 で範囲が調整されます。どの項目がどう変わるかは [53-brownfield-s9-dd](53-brownfield-s9-dd.md) で見ます。

## S5 を飛ばす理由

S5 は能力ギャップと用地を検討するステップです。自社の力で新規に立ち上げるときに必要なものです。ブラウンフィールドはすでにある企業・資産と組み合わせるため、このステップを飛ばして S6 で「誰と組み合わせるか?」を問います。

> [!NOTE]
> 画面の見え方:ステップ帯で `5 グリーンフィールド進出` に `該当なし` の表示が付きます(上の図)。空のステップではなく、使わないステップです。

## 人が決定する場面

AI は草案と提案を作るだけです。以下はすべて人が記録します。

| 場面 | ステップ | 記録する人 |
|---|---|---|
| 参入方式(`トラック`・`ルート`)の決定 | S4 | プロジェクトリード |
| `Pre-FS` ゲート決定(このステップを閉じる GO・HOLD・KILL) | S6 | プロジェクトリード(ゲート承認は人) |
| 候補審査の終了(最終候補一覧の登録)と順位調整、参入形態の評価記録、`Target Screening` ゲート決定 | S6–S7 | アナリスト以上(審査終了は人のみ) |
| プロジェクトに昇格(案件がプロジェクトになる転換) | S7 → S8 | アナリスト以上 |
| 対象選定(根拠の記録が必須) | S8 | 人(根拠を残す) |
| `fs`、`dd` ゲート決定 | S8、S9 | レビュアー |
| 法人投資委員会、グループ投資委員会の決定 | S11 | 委員会メンバー |
| PMIキックオフの記録 | S11 | 人(エージェントは記録できない) |

## S4 以降で変わる点

| 領域 | 変わる点 |
|---|---|
| S6–S7 | 候補を探して絞り込み、対象選定は S8 で人が根拠とともに記録する |
| S9 デューデリジェンスの範囲 | 選定された対象が必須で、対象別のデューデリジェンスは任意 |
| M&A 必須検証 | 必須検証 6 項目がすべて記録されている必要がある。1 つでも欠けると免除の経路がなく、`DD`、法人審議、グループ審議の GO が止まる |
| S11・S12 の PMI | `PMIキックオフ` と `PMI` タブは `M&A`、`JV(合弁)`、`戦略投資` にのみ使われる。それ以外の `ルート` では表示されない |
| 認証 | 支配権の変更時に承継されるかを認証機関の規定で確認する必要があり、推定は認められない。主要な認証が確認できないと `Pre-FS` GO が止まる |

## よくある間違い

| 誤解 | 正しい読み方 |
|---|---|
| ブラウンフィールドを M&A と同じ意味で読む | `ルート` はほかに 6 種類ある |
| S6 と S7 を 1 つの画面で探す | 2 つのステップは画面が分かれている。ステップ帯で各ステップを押して移動し、S7 は S6 が `Pre-FS` GO で終わった後に開く([50-brownfield-s6-target-sourcing](50-brownfield-s6-target-sourcing.md) を参照) |
| S5 が空だと心配する | 飛ばすステップである |

## 既知の不一致

S6–S7 画面の入力・出力チップと完了基準の行には、`Long List` のような英語表記が残っています。このページも画面に表示されるとおりに記載しました。

## 自分で確認する

デモのブラウンフィールド案件の `7 対象選定` 画面のステップ帯で、`5 グリーンフィールド進出` に `該当なし` が付いているか、`現在` の表示が `7 対象選定` の 1 か所だけに付いているかを確認します。どのボタンも押さないでください。

## 要点

- ブラウンフィールドは S5 を飛ばし、S6 で対象を探して人の `Pre-FS` GO で閉じた後、S7 で絞り込み、S8 で人が対象を選びます。
- S4 で `トラック` とともに `ルート` を必ず選びます。ブラウンフィールドは M&A と同義ではありません。
- `M&A` だけが基準のデューデリジェンス範囲をそのまま使い、M&A 必須検証 6 項目には免除の経路がありません。
- 参入方式の決定、対象選定、ゲート、2 つの投資委員会の決定、PMIキックオフは人だけが記録します。

前へ: [23-common-s4-entry-route-decision](23-common-s4-entry-route-decision.md) | 次へ: [50-brownfield-s6-target-sourcing](50-brownfield-s6-target-sourcing.md)
