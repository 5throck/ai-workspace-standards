---
id: Home
lang: ja
counterpart: Home
doc_type: explanation
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 7b1af8c4931f8534a8937f987a6d1adefea0c737c6b5bf667c179c99ab29b4e0
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# 新規事業レビュー ユーザーガイド

**目的:** 画面のどこで何を押すかを、ユーザーの旅の順序に沿って説明します。規程と手順の内容は `procedures/*.yaml` が基準で、このガイドは「どこを押して行うか」だけを扱います。役割中心の従来の説明は、[業務マニュアル](../../manuals/business-manual_ja.md)、[管理者マニュアル](../../manuals/admin-manual_ja.md)、[運用マニュアル](../../manuals/operations-manual_ja.md)にあります。

> [!NOTE]
> このシステムは意思決定支援ツールです。ゲートの承認、投資決定、進出方式(トラック)の決定は、人だけが記録します。AIは草案と提案のみを作成します。ガイドの画面画像はすべて**デモデータ**で撮影しています。名前や数字は、お手元の画面とは異なります。

## 旅の概要

共通ステップS1~S4を経て、S4で道が分かれ、S8から二つの道が再び合流してS12まで一緒に進みます。

<svg viewBox="0 0 908 150" width="100%" role="img" xmlns="http://www.w3.org/2000/svg">
  <title>旅の地図:S4で分かれ、S8で再び合流する</title>
  <defs>
    <marker id="wiki-ah" markerWidth="7" markerHeight="7" refX="5.5" refY="3" orient="auto">
      <path d="M0,0 L6,3 L0,6 z" fill="var(--border)"></path>
    </marker>
  </defs>
  <text x="64" y="31" text-anchor="end" font-size="12" fill="var(--muted-fg)">共通</text>
  <text x="64" y="73" text-anchor="end" font-size="12" fill="var(--muted-fg)">グリーンフィールド</text>
  <text x="64" y="117" text-anchor="end" font-size="12" fill="var(--muted-fg)">ブラウンフィールド</text>
  <rect x="72" y="14" width="54" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="99" y="31.5" text-anchor="middle" font-size="13" fill="var(--fg)">S1</text>
  <line x1="126" y1="27" x2="142" y2="27" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="148" y="14" width="54" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="175" y="31.5" text-anchor="middle" font-size="13" fill="var(--fg)">S2</text>
  <line x1="202" y1="27" x2="218" y2="27" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="224" y="14" width="54" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="251" y="31.5" text-anchor="middle" font-size="13" fill="var(--fg)">S3</text>
  <line x1="278" y1="27" x2="294" y2="27" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="287" cy="27" r="3.5" fill="var(--primary)"></circle>
  <rect x="300" y="14" width="54" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="327" y="31.5" text-anchor="middle" font-size="13" fill="var(--fg)">S4</text>
  <line x1="354" y1="27" x2="368" y2="27" stroke="var(--border)" stroke-width="1.2"></line>
  <line x1="368" y1="27" x2="368" y2="113" stroke="var(--border)" stroke-width="1.2"></line>
  <line x1="368" y1="69" x2="381" y2="69" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="375" cy="69" r="3" fill="var(--primary)"></circle>
  <line x1="368" y1="113" x2="381" y2="113" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="375" cy="113" r="3" fill="var(--primary)"></circle>
  <rect x="386" y="56" width="54" height="26" rx="6" fill="var(--primary)" fill-opacity="0.08" stroke="var(--border)"></rect>
  <text x="413" y="73.5" text-anchor="middle" font-size="13" fill="var(--fg)">S5</text>
  <line x1="440" y1="69" x2="556" y2="69" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <text x="501" y="52" text-anchor="middle" font-size="12" fill="var(--muted-fg)">S6・S7 はスキップ</text>
  <rect x="562" y="56" width="54" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="589" y="73.5" text-anchor="middle" font-size="13" fill="var(--fg)">S8</text>
  <rect x="386" y="100" width="54" height="26" rx="6" fill="var(--primary)" fill-opacity="0.08" stroke="var(--border)"></rect>
  <text x="413" y="117.5" text-anchor="middle" font-size="13" fill="var(--fg)">S6</text>
  <line x1="440" y1="113" x2="452" y2="113" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="458" y="100" width="54" height="26" rx="6" fill="var(--primary)" fill-opacity="0.08" stroke="var(--border)"></rect>
  <text x="485" y="117.5" text-anchor="middle" font-size="13" fill="var(--fg)">S7</text>
  <line x1="512" y1="113" x2="556" y2="113" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="537" cy="113" r="3" fill="var(--primary)"></circle>
  <rect x="562" y="100" width="54" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="589" y="117.5" text-anchor="middle" font-size="13" fill="var(--fg)">S8</text>
  <line x1="616" y1="69" x2="632" y2="69" stroke="var(--border)" stroke-width="1.2"></line>
  <line x1="616" y1="113" x2="632" y2="113" stroke="var(--border)" stroke-width="1.2"></line>
  <line x1="632" y1="69" x2="632" y2="113" stroke="var(--border)" stroke-width="1.2"></line>
  <line x1="632" y1="91" x2="644" y2="91" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="639" cy="91" r="3" fill="var(--primary)"></circle>
  <rect x="650" y="78" width="48" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="674" y="95.5" text-anchor="middle" font-size="13" fill="var(--fg)">S9</text>
  <line x1="698" y1="91" x2="710" y2="91" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="704" cy="91" r="3" fill="var(--primary)"></circle>
  <rect x="716" y="78" width="48" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="740" y="95.5" text-anchor="middle" font-size="13" fill="var(--fg)">S10</text>
  <line x1="764" y1="91" x2="776" y2="91" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="782" y="78" width="48" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="806" y="95.5" text-anchor="middle" font-size="13" fill="var(--fg)">S11</text>
  <line x1="830" y1="91" x2="848" y2="91" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <circle cx="839" cy="87" r="2.6" fill="var(--primary)"></circle>
  <circle cx="839" cy="95" r="2.6" fill="var(--primary)"></circle>
  <rect x="854" y="78" width="48" height="26" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="878" y="95.5" text-anchor="middle" font-size="13" fill="var(--fg)">S12</text>
  <text x="72" y="146" font-size="12" fill="var(--muted-fg)">小さな丸:ゲート記録の位置 (Screening · Pre-FS · Target Screening · FS · DD · 法人・グループ)</text>
</svg>

## はじめての方へ

| 状況 | 参照するページ |
|---|---|
| ログインからデモ案件を読むまで15分 | [01 はじめに](01-getting-started.md) |
| 自分の役割(アナリスト、プロジェクトリード、投資委員会委員、閲覧者、運用者)に合った読む順序 | [04 役割別スタートページ](04-role-quickstart.md) |
| 行き詰まったら | [81 トラブルシューティング](81-troubleshooting.md)、[80 よくある質問](80-faq.md) |

## グリーンフィールドとブラウンフィールドの比較

二つの道はS4で分かれ、S8で再び合流します。

| | グリーンフィールド(グリーンフィールド進出) | ブラウンフィールド(結合進出) |
|---|---|---|
| 意味 | 自社の能力で新たに立ち上げて進出する | 既存企業・資産と組み合わせて進出する |
| 道 | S1~S4 → **S5** → S8~S12 | S1~S4 → **S6~S7** → S8~S12 |
| S4で記録するもの | `トラック` をGreenfieldに(`ルート` は任意) | `トラック` をBrownfieldに + `ルート`(M&A、JVなど、必須) |
| 使わないステップ | S6、S7 | S5 |
| S5~S7で行うこと | 能力ギャップ、用地、許認可、インセンティブ | 候補群の基準、ロングリスト(`候補全体リスト`)、ショートリスト(`最終候補一覧`)、対象選定 |
| S8 事業性 | 対象は1つ(単一範囲) | 対象別の分析 + 人が対象を選定 |
| S9 デューデリジェンス | 指定会社なし、プロジェクト基準 | 選定対象が基準 + M&A 6大検証、特殊トピック |
| S10 投資構造 | `設立法人形態`、実行基準線、投資の分割実行 | `投資主体`、取引構造、`債務・借入` |
| S11 投資委員会後 | 設立実行 5 ステップ | PMIキックオフ(クロージング) |
| S12 投資後管理 | 実行基準線との差異 | PMI(主要人材、シナジー認証) |
| 旅のご案内 | [10 グリーンフィールドの旅](10-greenfield-journey.md) | [11 ブラウンフィールドの旅](11-brownfield-journey.md) |
| 最初から最後まで | [90 ウォークスルーチェックリスト グリーンフィールド](90-walkthrough-checklist-greenfield.md) | [91 ウォークスルーチェックリスト ブラウンフィールド](91-walkthrough-checklist-brownfield.md) |

ブラウンフィールドは、すなわち合併・買収(M&A)という意味ではありません。画面の案内文にも「Brownfield ≠ M&A」と書かれており、M&A、JV、戦略的投資などのルートタイプを別に選びます。

## 旅の順序で探す

### 0. 開始と画面に慣れる

- [01 はじめに](01-getting-started.md)、[02 役割と権限](02-roles-and-permissions.md)、[03 用語集リンク](03-glossary-links.md)、[04 役割別スタートページ](04-role-quickstart.md)
- [12 共通画面の見て回り](12-common-screen-tour.md):ボード、未処理の決定、連携アプリ、用語集

### 1. 共通ステップ(S1~S4)

| ステップ | 行うこと | ガイドページ |
|---|---|---|
| S1 市場分析 | どこに機会があるか | [20 共通 S1 市場分析](20-common-s1-market-analysis.md) |
| S2 機会発掘 | 何をするか | [21 共通 S2 機会発掘](21-common-s2-opportunity-discovery.md) |
| S3 シナジー・戦略的適合性 | 私たちがやるべきか | [22 共通 S3 シナジー・戦略的適合性](22-common-s3-synergy-strategic-fit.md) |
| S4 進出方式の決定 | どのように進出するか(分岐点) | [23 共通 S4 進出方式の決定](23-common-s4-entry-route-decision.md) |

### 2. グリーンフィールド

[10 グリーンフィールドの旅](10-greenfield-journey.md) → [40 S5 グリーンフィールド進出](40-greenfield-s5-own-entry.md) → [41 S8 事業性分析](41-greenfield-s8-feasibility-analysis.md) → [42 S9 デューデリジェンス](42-greenfield-s9-dd.md) → [43 S10 実行基準線](43-greenfield-s10-execution-baseline.md) → [44 S11 設立実行](44-greenfield-s11-establishment-execution.md) → [45 S12 投資後管理](45-greenfield-s12-post-management.md)

### 3. ブラウンフィールド

[11 ブラウンフィールドの旅](11-brownfield-journey.md) → [50 S6 対象候補の発掘](50-brownfield-s6-target-sourcing.md) → [51 S7 対象選定](51-brownfield-s7-target-selection.md) → [52 S8 事業性分析](52-brownfield-s8-feasibility-analysis.md) → [53 S9 デューデリジェンス](53-brownfield-s9-dd.md) → [54 S10 取引構造](54-brownfield-s10-deal-structure.md) → [55 S11 クロージング](55-brownfield-s11-closing.md) → [56 S12 統合PMI](56-brownfield-s12-integration-pmi.md)

### 4. 二つの道が再び合流するステップ(S8~S12共通)

| ステップ | 共通概要ページ |
|---|---|
| S8 事業性分析 | [30 共通 S8 事業性分析](30-common-s8-feasibility-analysis.md) |
| S9 デューデリジェンス | [31 共通 S9 デューデリジェンス](31-common-s9-dd.md) |
| S10 投資構造設計 | [32 共通 S10 投資委員会前](32-common-s10-pre-ic.md) |
| S11 投資委員会と実行 | [33 共通 S11 投資委員会と実行](33-common-s11-ic-and-execution.md) |
| S12 投資後管理 | [34 共通 S12 投資後管理](34-common-s12-post-management.md) |

### 5. プロジェクト補助画面と運用

- [60 プロジェクト画面ガイド](60-project-screen-guide.md):推進計画、WACC、財務分析、タイムライン、リスクヒートマップ、バリューチェーン連携、バックテスト、レポート、エージェント実行履歴、外部安全共有
- [70 管理画面ガイド](70-admin-screen-guide.md):運用者コンソール

### 6. ヘルプと記録

- [80 よくある質問](80-faq.md)、[81 トラブルシューティング](81-troubleshooting.md)、[82 変更履歴](82-change-history.md)

## 自分の役割で始める

| 私は | 最初に見る場所 |
|---|---|
| アナリスト(プロジェクトメンバー) | [20](20-common-s1-market-analysis.md)、[21](21-common-s2-opportunity-discovery.md)、[22](22-common-s3-synergy-strategic-fit.md)、続いて [31](31-common-s9-dd.md) |
| プロジェクトリード | [23 共通 S4 進出方式の決定](23-common-s4-entry-route-decision.md)、その後は自分のトラックの旅 |
| 投資委員会委員 | [02 役割と権限](02-roles-and-permissions.md)、[33 共通 S11 投資委員会と実行](33-common-s11-ic-and-execution.md) |
| 閲覧者 | [01 はじめに](01-getting-started.md)、[34 共通 S12 投資後管理](34-common-s12-post-management.md) |
| 運用者(管理者) | [70 管理画面ガイド](70-admin-screen-guide.md)、[管理者マニュアル](../../manuals/admin-manual_ja.md) |

## 研修で練習する

専用トレーニングインスタンスでシナリオを適用し、実際の流れを練習します。

- [95-training-getting-started](95-training-getting-started.md)
- [96-training-practice-brownfield](96-training-practice-brownfield.md)
- [97-training-practice-greenfield](97-training-practice-greenfield.md)
- [98-training-exceptions](98-training-exceptions.md)
- [99-training-setup](99-training-setup.md)

## 要点

- このガイドは「どこを押して行うか」だけを扱い、規程・手順の基準は `procedures/*.yaml` です。
- 二つの道はS4で分かれ、S8で再び合流します。
- ゲートの承認、投資決定、進出方式の決定は人だけが記録し、AIは草案と提案のみを作成します。
- GOは `このゲートの状態` を読み、項目ごとの理由を書いて初めて記録され、法人・グループのGOは、記録した人とは別のレビュアーが第二に確認して初めて効力を持ちます([33 共通 S11 投資委員会と実行](33-common-s11-ic-and-execution.md))。
- 行き詰まったら、[81 トラブルシューティング](81-troubleshooting.md) と [80 よくある質問](80-faq.md) を参照してください。

次へ: [01-getting-started](01-getting-started.md)
