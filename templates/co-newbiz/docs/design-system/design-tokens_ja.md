---
governance_doc_id: gov-des-02
layer: docs-content
title: デザインガイド — トークン、タイポグラフィ、スペーシング
scope: co-newbiz
owner_agent: design-system-agent
version: 1.0.0
effective_from: 2026-09-05
lang: ja
counterpart: design-tokens.md
---
# 画面コードに色、タイポグラフィ、余白をハードコードしない理由

画面コードに色の値を直接書き込むと("this button is blue")、後からブランドカラーが変わったり、ダークモードへの対応が必要になったりした際に、何百もの画面を探し出して一つずつ修正しなければなりません。そのため、co-newbizでは色、余白、フォントサイズなどの値を**デザイントークン**と呼ばれるラベル付きの変数としてあらかじめ定義し、画面コードはそのラベルだけを参照します。

これらのトークンの唯一の信頼できる情報源は`app/styles.css`で、実際のプロダクト画面(`app/web-next`)で使用されています。また、`docs/design-system/design-guide.md`はそのデザイン意図を文章で記録したものです。今お読みのこの`/library`画面も、他のすべてのアプリ画面とまったく同じように、同じ`app/styles.css`を直接読み込んでいます(ADR-0108 — 別途構築されたドキュメントポータルは廃止され、アプリ自体が唯一の描画先です)。そのため、別途"color matching"を行う必要はまったくありません。そもそも同じ画面が同じCSSを参照しているからです。

## カラートークン

トークン名は"what color it is."ではなく、"where the value is used,"を表します。たとえば、`--accent`は"blue"ではなく、"the color used wherever emphasis is needed"を意味します。そのため、後からブランドカラーが変わっても名前は変わらず、値だけを変更すればすべての画面に反映されます。

| トークン | 用途 |
|---|---|
| `--bg`, `--fg`, `--surface`, `--surface-2`, `--surface-elevated` | ベース背景、本文テキスト、3段階のサーフェスの高さ(panel / subtle-fill / elevated) |
| `--muted-bg`, `--muted-fg` | 控えめな塗りつぶしと補足説明テキスト |
| `--border`, `--border-subtle`, `--border-bright` | ボーダー色 — デフォルト / 控えめな区切り線 / 強調された輪郭 |
| `--primary`(+ `--primary-h/s/l` チャネル、`--primary-dim/-bg/-border`) | ブランド/強調色。HSLチャネルで定義され、動的な不透明度を使ってバリアントが生成される |
| `--accent`, `--accent-fg` | ユーザーが操作する要素(リンク、現在選択されているタブ)の強調色。`--accent-fg`はアクセント背景の**上**で使用される前景色で、ライトテーマでは`#ffffff`。これにより、アクセント色で塗りつぶされたボタンは4.5:1のコントラストを維持する |
| `--success`, `--warning`, `--danger`(+ `-bg` バリアント) | 承認/注意/リスクを示すステータス色。これらは塗りつぶし/ボーダー色であり、テキストには`--green-fg`/`--amber-fg`/`--red-fg`を使用する。 |
| `--green-bg/-fg/-border`, `--amber-*`, `--red-*` | RAGグレードのチップ色(ライト用とダーク用に調整された組) |
| `--input-bg`, `--hover-bg`, `--sidebar-bg` | テーマごとに設定された操作対象のサーフェス(白/黒のハードコーディングなし) |

画面を構築する際、色はこれらのトークンでのみ指定し、`#0000FF`のような生の色値をコードに直接記述することはありません。製品画面では`[data-theme="dark"]`属性でlight/darkを切り替えますが、このドキュメントポータルでは`:root`(デフォルト)→ `prefers-color-scheme`(デバイスの設定を自動検出)→ `.dark`(ユーザーが手動で有効化)の三段階で切り替えます。二つの画面では切り替えのきっかけは異なりますが、結果として得られる色値自体は同一に保たれます。

## フォントサイズと余白

> Wave U-2:`--fs-body` 0.875rem(下限14px)、`--fs-caption` 0.8125rem(13px、キャプション・出典・単位のみ)、`--lh-body` 1.55(デザインガイドの≥1.55との差を解消するため1.5から引き上げ、2026-10-22レビュー)、`--lh-table` 1.35。余白の`--space-1..4,6,8` = 4/8/12/16/24/32px。`design:lint`はこれらのトークン以外で14px未満のfont-sizeを拒否します。

- 見出しスケール(2026-10-29):`--fs-h1` 1.375rem / 800(ページごとに一つ)、`--fs-h2` 1.0625rem / 700、`--fs-h3` 1rem / 700。`app/web-next/app/styles.css`の`@layer base`見出しルールで一度だけ設定します(そうしないとTailwind preflightが見出しを継承された本文サイズにリセットします)。スコープ付きの見出しルールと`.sizing-step-title`スタイルのクラスはこれらを上書きします。各ページでユーティリティクラスを使って見出しのサイズを指定してはいけません。
- 本文は14px(`--fs-body`、0.875rem)、行の高さは1.55×です(表は1.35×、`--lh-table`)。長文の読書用テキストには15–16pxを使用できます。キャプション、出典、単位は13px(`--fs-caption`、0.8125rem)で、これは補助的なメタデータの下限であり、値には使用しません。13px未満のマイクロサイズはありません(従来の12pxのマイクロテキストはWave U-2で削除されました)。ステッパーのラベル、タブのラベル、表のセルは14pxです。これらのサイズの違いによって、画面は「見出し、本文、または補足のどれか」を伝えられます。
- 余白は`--space-1..8`トークンのスケール(4/8/12/16/24/32px。`--space-5`と`--space-7`は意図的に使用しません)に従います。新しいCSSでは場当たり的なrem値の代わりにこれらのトークンを使うため、画面間で余白のリズムが一定に保たれます。任意の数値(例:13px、17px)は避けます。
- 角丸にはトークンのスケールを使用します。`--radius-sm`、`--radius-md`(0.625rem)、`--radius-lg`、`--radius-full`(ピル形・円形)を使い、生のpx値は使用しません。`--radius-md`はインタラクティブなコントロール(ボタン、入力欄、チップ)のデフォルトです。
- トップバーの高さは`--topbar-h`トークンです(`primitive.size.topbarH` 3.2rem、880px以下では`topbarHPhone` 3.9rem)。トップバーの下に収まるすべてのstickyオフセットはこのトークンから導出し(`top: var(--topbar-h)`または`calc(var(--topbar-h) + var(--space-8))`)、2.7rem、3.2rem、5.2remのようなリテラル値は使用しません。
- タッチターゲット:`--touch-target`(44px、`primitive.size.touchTarget`)は、880px以下で粗いポインターを使用する場合の、インタラクティブなコントロールの最小の高さ(アイコンのみのコントロールでは幅も)です。粗いポインターでのフォームコントロールには`--fs-input`(1rem、`primitive.font.sizeInput`)を使用し、iOSでフォーカス時にズームされないようにします。`design:lint`の下限14pxには影響しません。
- 金額は百万KRW単位で小数を使わず整数で表記し、三桁ごとにカンマを入れます(例:9,000)。この表記はすべての画面で統一されています。

## 🌐 外部参考資料 — 業界におけるデザイントークンの管理方法

As of 2026, the industry standard is the W3C-defined common format (the specification that solved the problem of design tools and code exporting tokens in incompatible formats) together with a three-tier structure of **raw value → semantic name → component-specific value**. For example, layering `blue-500` (raw value) → `action-color` (semantic name) → `button-bg-primary` (button-specific value) means changing a single value propagates cleanly to every screen that references it. co-newbiz's `--bg`/`--fg`/`--border`/`--accent` system already follows the "purpose-based semantic naming" tier and is in line with this trend. The industry also recommends starting small, with roughly 30–50 tokens, and treating token changes with the same weight as a breaking shared-API change. For sources and details, see [docs/research/design-token-architecture.md] (surveyed 2026-09-05).

## ソースマッピング

| 主張 | 根拠 |
|---|---|
| トークン一覧 | app/web-next/app/styles.css, docs/design-system/design-guide.md |
| 金額表記 | ADR-0061(dd value_impact 単位)、2026-09-05 のデザイン整理 PR #219 |
| トークンアーキテクチャの実践 | docs/research/design-token-architecture.md |
| 単一のレンダリングサーフェス(別途テーマの同期は不要) | ADR-0108, app/web-next/app/library/page.tsx |
