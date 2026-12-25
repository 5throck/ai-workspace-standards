---
lang: ja
counterpart: process-map.md
---
# プロセスマップ — co-newbiz 新規事業審査

**オーナー**: process-governance-manager
**正式な設計**: [`docs/designs/2026-08-19-co-newbiz-design_ko.md`](https://github.com/5throck/ai-workspace-standards/blob/main/docs/designs/2026-08-19-co-newbiz-design_ko.md) のセクション 6。[Stage 1 meetings](../../memory/archive/meeting-2026-08-20-m1-process-skeleton.md) の M1/M2/M6 で詳細化。

> **これをプロダクト構築の Phase 0–6 と混同しないこと**(設計セクション 4/10)。この文書は、チームのシステムが実装する*事業審査プロセス*を図示したものです。プロダクト構築フェーズはチームがそのシステムを構築・出荷するためのものであり、このマップは構築後にシステムが実際に実行するものです。

## ステージ・ゲートの順序

```
Screening → Pre-FS → Target Screening (brownfield) → FS → DD → Entity IC → Group IC
```

**ステージの連鎖(flow.spec v2.13.0、ADR-0106)**: S1 市場分析 → S2 機会発掘 → S3 シナジー/適合性 → S4 参入方式の決定 → S5 能力評価と参入戦略(GF)/S6–S7 ターゲットの特定とスクリーニング(BF) → S8 事業性分析 → S9 DD と検証 → **S10 ディール・ストラクチャリング** → S11 投資審査と実行 → S12 投資後管理。(韓国語のステージ名は韓国語版を参照。)ステージは作業期間であり、ゲート(Screening~Group IC、id は変更なし)はその間に位置します。ステージ ≠ ゲート。過去の ADR は v2.2.0 より前の番号付けを維持しています(ADR-0106 が正式な対応付けです)。

**エージェント割り当ての権威**: `process/flow.spec.yaml` `activities[].agent` は**ステージレベルのパイプライン派遣**(ステージの作業のために PM が誰を派遣するか)について権威を持ち、各手順の `agent_key` はその**内部ステップ**について権威を持ちます。同じ作業について両者に相違がある場合は、選択肢ではなく解消すべき欠陥です(AGENTS.md の「Process authority layering」を参照)。Harness の派遣メカニズムは `deal-pipeline-orchestration` スキルです。

**ディール・ストラクチャリングのステージ(S10、ADR-0045/0106)**: DD ゲートと Entity IC の間で、`procedures/_shared/deal-structuring/` においてディール構造を設計します。ビークル(直接/SPC/holdco/社内ベンチャーのスピンオフ/JV)と四つの必須軸(税務構造、責任の隔離、資金調達レバレッジ、出口構造)を、成果物を参照する四軸レビューとともに `deal_structure_hypothesis` に記録し、資金調達計画(`financing_sources_uses`、migration 0075)は均衡している必要があります(sources == uses > 0)。S11 の IC パッケージにはこの構造を組み込み、委員会が S10 の成果を承認できるようにします。Pre-FS のステップ 2 の仮説は、このステージで成熟させる初期案として引き続き位置付けられます。**トラックに応じたステップ(deal-structuring v1.1.0、ADR-0160 Accepted)**: ステップ 1(資産/株式、持分、金融商品構成 — brownfield-agent)は `project.case_type = brownfield` の場合に適用されます。greenfield では代わりにステップ 4-7 を使用します。設立ビークル(greenfield-agent。エンティティを設立する場合は ef-01/ef-03 にリンク)、プロジェクトファイナンス、政府資金、補助金を含む資金源、および賃借と建設の比較(financing-agent)、段階的な capex トランシェと実行条件(greenfield-agent と valuation-agent。R&BD については rbd-15)、返還請求条件付きのインセンティブ(incentive-agent)です。四軸レビューと sources == uses > 0 は引き続き共通です。この改訂では flow.spec の S10 アクティビティ一覧は変更されていません。アクティビティレベルの `applicableTracks` は flow.spec スキーマでサポートされていません(ADR-0160 のフォローアップを参照)。

**ランタイム実行面(ADR-0183)**: ステージ面でのランタイム LLM 呼び出しは、必須の PM ゲートウェイ(アクティビティカタログ、全プラットフォーム間の同等性)を経由します。また、`/flows` コンソール(`app/web-next/app/flows`)は上記のステージの連鎖を可視化し、ドライラン用レーンを提供します。範囲と境界については ADR-0183 を参照。

## ゲートごとの成果物、承認者、RACI

| ゲート | 成果物 | 阻止条件(Kill Criteria 候補) | 承認者 | R | A | C | I |
|---|---|---|---|---|---|---|---|
| **Screening** | GF: 市場規模 + 立地候補のショートリスト。BF: ターゲットのロングリスト(起点に基づくゲート制御 — 内部起点の場合、ロングリストのステップのみを免除)+ 暫定 HHI スクリーニング(`target.has_external_market_presence` の事実に基づくゲート制御であり、起点ラベルには決して基づかない — 2026-08-22 設計 Decision 5e。`applies_when` の両方の述語を `db/lib/applies-when.ts` が評価)。 | GF: 必須のインフラ最低要件を満たす立地候補がゼロ(排水処理能力が代表例 — 電力より先に確認)。 | process-governance-manager | greenfield-agent / brownfield-agent | pm | industry-lead, region-lead | risk-officer |
| **Pre-FS** | GF: インフラのリードタイム/コスト見積もり + インセンティブ NPV による立地比較。BF: ディール構造の仮説。WACC/ハードル IRR は `kind=user` で確認済み。 | WACC/ハードル IRR が依然として `assumed` — 暫定的な割引率では FS を開始できません。BF の投資仮説を支える上で不可欠な場合に、認証の移転可能性が未確認。 | process-governance-manager | valuation-agent, quant-methodologist | pm | certification-agent, legal-counsel | risk-officer |
| **FS** | GF: 許認可のクリティカルパスを含む完全な capex スケジュール。BF: 完全なバリュエーション、六方向の M&A クロスチェックに*着手済み*。 | risk-officer の承認なしに、成長予測が上位十分位のベースレートを超えている。 | process-governance-manager | financial-analyst, market-intelligence-agent | pm | quant-methodologist | risk-officer |
| **DD** | 商業 DD と技術 DD が完了。BF: 六つの M&A 検証項目をすべてカバー — コンプライアンス行が完了しているか、適用可能性レジストリが適用対象外とする検証項目について有効な `not_applicable` スキップ行があること(brownfield-dd ステップ 6-11、ADR-0048)。 | 六つの BF 検証項目(antitrust、hr-comp、customer、incentive、contingent-liability、certification)のうち、APPLICABLE なものが DD 終了時に一つでも欠けている場合 — **免除の道はありません**。これは完全性チェックです。記録は 6 宣言済み / N 適用対象 / M 完了です。 | process-governance-manager | commercial-dd-agent, technical-dd-agent | pm | brownfield-agent | risk-officer |
| **Entity IC** | IC メモ、RAG 評価(エージェントが提案し、人間のレビュアーが確認)。 | いずれかの必須成果物で `analysis_task.reviewed_by` が NULL。 | Entity IC(人間) | process-governance-manager | Entity IC | valuation-agent, risk-officer | group-review-agent |
| **Group IC** | `group_agenda` ランキングへの登録。完了した Entity IC 承認が `approval_chain` に記録されている必要があります。 | Entity IC 承認がまだ記録されていない — Group レベルの手続きには進めず、システムによって強制されます。 | Group IC(人間) | group-review-agent | Group IC | process-governance-manager | pm |

## Green Field と Brown Field の相違

| | Green Field | Brown Field |
|---|---|---|
| 主なリスク軸 | インフラ、許認可、人材、コミュニティ | ディール構造、偶発債務、六つの検証項目の完全性を 6 宣言済み / N 適用対象 / M 完了として記録(分類を考慮、ADR-0048) |
| Screening ステージの必須フィルター | インフラの最低要件(排水処理を電力より先に確認) | 暫定的な独占禁止法スクリーニング(概算 HHI) |
| 固有の必須検証項目 | site-infrastructure-assessment, talent-pipeline-planning, community-partnership-planning | antitrust、hr-comp(経営幹部の CoC 報酬)、customer(CoC 後の顧客維持)、インセンティブの返還請求、contingent-liability、certification-transferability — ステップ 6-11 の六項目(分類ごとにどれが適用されるかは ADR-0048 レジストリが決定) |
| 立地/ターゲットの比較 | 二段階: 必須事前フィルター → 加重スコア(インフラ 30 / インセンティブ NPV 25 / 物流 15 / 労働力 15 / 許認可のクリティカルパス 15%) | 取引構造の仮説 → 個別論点を順次連携させたバリュエーション |

## 認証・許認可トラック(並行、統合なし)

許認可(`permit`/`permit_edge`)と認証(`certification`/`certification_edge`)は、**それぞれ独立したクリティカルパスを持つ別々のDAG**として進行する。許認可は操業を可能にし、認証は販売を可能にする。`glossary/industry.yaml`の用語集項目*seon-geup (type approval)*および設計セクション8.8-1を参照。

## RACI凡例
R = 実行責任者(作業を行う)、A = 説明責任者(結果に責任を持ち、単独で指定)、C = 相談先(意思決定前に双方向で意見を交わす)、I = 報告先(意思決定後に通知を受ける)。

## ゲート手順

上記の一連の各ゲートには、正式な`procedures/_shared/*/schema.yaml`が設けられている(2026-08-20にクローズ、パイロット001-004の調査結果を反映 — `docs/pilots/`を参照):

| ゲート | Green Field | Brown Field |
|---|---|---|
| Screening | `procedures/_shared/greenfield-screening/` | `procedures/_shared/brownfield-screening/` |
| Pre-FS | `procedures/_shared/greenfield-pre-fs/` | `procedures/_shared/brownfield-pre-fs/` |
| FS | `procedures/_shared/greenfield-fs/` | `procedures/_shared/brownfield-fs/` |
| DD | `procedures/_shared/greenfield-dd/`(v1.1.0、ADR-0160承認済み:サブトラックを考慮 — nullサブトラックは変更なし。`existing_business_rbd` / `intra_venture`は人材パイプラインをコアチームの準備状況に置き換え、rbd-technology + 市場計画の検証を追加。`intra_venture`は事業体の準備状況ef-01/ef-03/ef-07を追加。現地訪問、コミュニティおよび排水の中止基準は、人が確認した`site_required`がtrueの場合のみ適用。バリュエーション・ブリッジの中止基準はすべてのサブトラックに適用) | `procedures/_shared/brownfield-dd/`(六つのバリデーターによる免除なしの完全性チェック、ステップ14。ADR-0051に従いステップ6-11でバリデーターを使用) |
| Entity IC | `procedures/_shared/entity-ic-review/`(共通 — 両方とも同じ形式) | |
| Group IC | `procedures/_shared/group-investment-review/`(共通 — 両方とも同じ形式) | |

**Greenfield S9ワークスペーススコープオーバーレイ(ADR-0160追補2026-10-12 b、承認済み)**:greenfield S9は自社の計画の検証であり、他社のデューデリジェンスではない。`checklists/_overlays/greenfield-workspace-scope.yaml`(`ovl-greenfield-workspace-scope` v1.1.0、決定記録DEC-20261012-01、責任者process-governance-manager)は、ADR-0148の七つのワークスペースチェックリストの各項目、計77項目を、greenfieldのサブトラックごとに、そのまま適用(A)、greenfield向けに読み替えて適用(R)、参照先に置換(X)、ユーザー向けの理由を付して適用対象外(N)、または人間が確認した`site_required`を条件とする(C)に分類する。件数(2026-10-12のrisk-officerレビュー後、ADR-0160は2026-10-13に人間の決定者が承認)— nullサブトラック A14/R42/X2/N19/C0(判定可能56件)、`existing_business_rbd` A13/R47/X1/N13/C3(判定可能60件、サイトを対象に含めると63件)、`intra_venture` A11/R44/X4/N15/C3(55 +3)。このスコープ内のgreenfieldプロジェクトでは、2026-10-01より前に作成された場合でもhrタブをS9完了に算入し、step 6(コアチームの準備状況)ではhr項目hdd-01を参照する。チェックリスト本文は編集せず、brownfieldも変更しない。オーバーレイは各`greenfield-dd`ステップを、その判定に用いるタブと項目に対応付け(`steps`キー)、暫定的なgreenfieldタブラベルも保持する。承認済みの人間の承認記録がない行と、オーバーレイにない項目は、フェイルクローズでAとなる。唯一の拘束力のある項目(fin-09)は全サブトラックでAであり、バリデーターは拘束力のある項目のA以外のコードを拒否する。`checklists/_validate.ts`は件数を再計算し、不一致を拒否する。オーバーレイの変更は`policies/**`/`procedures/**`のライフサイクル行(影響分析、ポリシーのピン留め、ADR追補)に従う。オーバーレイはライブラリプロジェクション(`scripts/co-newbiz/sync-library-projection.ts`)に組み込まれ、実行時に読み込まれ(`app/web-next/lib/library.ts` `getWorkspaceOverlay`、`app/web-next/lib/greenfield-subtrack.ts`が使用)、オーバーレイ、項目、または未承認の行がある場合はフェイルクローズでAとなる。

**Brownfield S9ワークスペーススコープオーバーレイ(ADR-0162、承認済み)**:`checklists/_overlays/brownfield-workspace-scope.yaml`(`ovl-brownfield-workspace-scope` v1.1.0、決定記録DEC-20261012-01、責任者process-governance-manager)は同じオーバーレイスキーマを使用し、取引形態に応じてbrownfieldのサブトラックごとに77のワークスペース項目のスコープを定める。コードはA/R/X/Nのみを使用する(brownfieldではCは拒否される)。`m_and_a`がベースラインで、全行がAであり、その追加項目にはスコープが設定されない。判定可能なワークスペース項目数 — `m_and_a` 77、`jv` 75、`strategic_investment` 71、`minority_investment` 71、`partnership` 52(fdd-01/fdd-07をpt-03で置換)、`rbd` 77、`corporate_venture` 71。`extra_checklists`ブロックは、どの追加項目を付加するかを変えずに、付加された追加項目のスコープをセクションごとに定める。deal-shape-presigningは`jv`にjvd、`minority_investment`にmin、`partnership`にlicとcdvを残し、pt-06は`jv`以外ではNとなる。ワークスペースと追加項目の合計は102 / 93 / 71 / 87 / 78 / 92 / 71(2026-10-12のlegal-counselレビュー後に改訂)。拘束力のある項目(fin-09、bf-01..bf-03)はN、X、または除外にすることはできず、fin-09は全列でAである(risk-officerレビュー2026-10-12、判定可能件数に変更なし)。`checklists/_validate.ts`は`track`に基づいてディスパッチし、ベースライン、拘束力のある項目のガード、付加されたXの置換先、理由、読み替え、承認を検証し、全件数を再計算する。各行には、設計に対するユーザーのチャットでの承認(2026-10-12)が記録されている。設計セクション11の相互レビューはまだ保留中である。brownfieldオーバーレイのローダーは実行時に接続されている。オーバーレイはライブラリプロジェクション(`scripts/co-newbiz/sync-library-projection.ts`)に組み込まれ、`app/web-next/lib/library.ts` `getBrownfieldWorkspaceOverlay`を通じて読み込まれ、`app/web-next/lib/brownfield-subtrack.ts`が使用する。オーバーレイや項目の欠落、または未承認の行がある場合はフェイルクローズでAとなる。

**S9のディスパッチは七つすべてのDDドメインを網羅(flow.spec v2.7.0、ADR-0160追補c、承認済み)**:S9は`commercial-dd`、`technical-dd`、`legal-dd`、`dd-waiver-review`に加え、`financial-dd`(financial-analyst)、`hr-dd`(hr-integration-agent)、`market-dd`(market-intelligence-agent)、`financing-dd`(financing-agent)を宣言し、それぞれ両トラックの`[greenfield-dd, brownfield-dd]`を対象とする。各アクティビティには、その担当エージェント自身が所有するスキルのみを列挙する(`financing-plan-review`はvaluation-agentに属するため、`financing-dd`にはない)。これらはステージレベルのディスパッチエントリにすぎず、手順の内部ステップは引き続き各手順の`agent_key`値が担当し、ゲートと完了基準に変更はない。

Entity ICとGroup ICの決定モデルはいずれも、pilot 003の指摘事項F-2に基づいて追加された第四の状態`withdrawn_pending_resubmission`を持つ。これは、元の三状態(承認/却下/条件付き)モデルでは表現できなかった、実際の案件における撤回と再提案のパターンである。

**並行エントリーチェーン — 取引形態の選択(ADR-0052 §A)**:`procedures/_shared/deal-shape-chain/`は、買収の前に、または買収に代えてパートナーを求めるケイパビリティギャップの解消に向けた、上記の市場を起点とするチェーンと並ぶ第二のエントリールートである。P0 ニーズとファネル → P1 パートナーシップ審査 → P2 パートナーDD → P3 取引形態の選択 → P4 契約締結(取引形態をキーとする署名前ゲート、`checklists/deal-shape-presigning-checklist.yaml`)→ P5 立ち上げ後レビュー。完全なM&Aとなった場合は、変更のないbrownfieldチェーンへ移行する。P3の決定が分類軸を書き込む(ADR-0047 §A.5)ため、チェーン自体は`applies_when`を持たない。分類が存在する前に実行されるからである。

**クロージング後のチェーン — PMI(ADR-0052 §B)**:Brown Fieldの買収が完了した場合、`procedures/_shared/pmi-integration-execution/`はGroup IC後の新しい`post_close`ゲート枠で、署名 → クロージング → 統合 → BAUを担当する。クロージング前(IMO、統合仮説、クリーンチーム、段階的なシナジー目標)→ day-1(継続性、支配権の引き継ぎ)→ 最初の100日間(定期運営、約束値と実績のシナジー比較、30/60/90の離職)→ BAUへの移行完了 — 人間によるFinance認証(`bau-exit-certifier`)。シナジーのランレートが認証されない場合、引き継ぎは停止する。非支配持分の買収では、ADR-0045の持分軸に従い、縮小されたフェーズ(クロージング前 + day-1 + モニタリングのみ)を実施する。

**設立後のライフサイクル — JVガバナンス(ADR-0052 §C)**:`procedures/_shared/jv-lifecycle-governance/`(`applies_when: origin = joint`)は、`entity-establishment-execution`が意図的に終了する地点(そのstep-5完了確認、JV追補ef-13..17)から、設立とエグジットの間の十年間を担当する。運営(取締役会承認のガバナンス枠組み、留保事項マップ、三種類のCoIプロトコル、独立企業間価格)→ モニタリング(七次元の健全性スコアカード、親会社側の規律を含む年次戦略資産レビュー — 指定された経営責任、ポートフォリオゲームボード、振り返り)→ 再編(指標に連動したトリガー、六項目のメニュー、期限を区切ったデッドロック解消の段階的手順)→ エグジット(設立時に設計し、ここで実行するef-16のエグジット条項を行使する五段階の実務)。Steps 1–2は定常的な頻度で、3は年次で、4–5はトリガーに応じて実施する。一度限りのゲートではなくフェーズである。スコアカードの保存(スキーマ追加)はADR-0052の未解決事項(e)であり、Section Eのポートフォリオスクリプトの前提条件である。

**FSの定量分析ディスパッチとR&BDゲート管理(ADR-0052 §D)**:現在、両FS手順でディスパッチが行われる`quant-methodologist`。バリュエーション時には`monte-carlo-simulation`(初期値を設定したP50/P95 NPVとvalue-at-risk、`distributional_valuation`。proxy-chainの信頼性は需要ドライバーのばらつきとして反映)、リスク評価時には`scenario-planning`(downside/base/upsideと金利ショック時の財務制限条項テスト、`scenario_risk_assessment`)をディスパッチし、両トラックでエージェントのディスパッチがゼロだった状態を解消する。R&BDトラックのゲートごとのTRL/MRLエビデンスマトリクス(閾値に関する会議まではカットオフはILLUSTRATIVE)、GAO-20-48Gのエビデンス品質ルール(テスト・環境・成果物を明記し、推進役以外がレビュー)、リアルオプションとしての段階的資金供給の規律は`checklists/rbd-technology-checklist.yaml` v1.3.0(rbd-08..rbd-15)に定められている。pre-FS/DDでは参照する手順を通じ、その他のゲートでは`gate_pass_record`の完全性チェックを通じて適用される。技術投資のゲート用語にはGo/Killに加えてHold/Recycleが追加される。

**ポートフォリオ監視 — ベンチャーセル(ADR-0052 §E)**:`procedures/_shared/portfolio-venture-monitoring/`(グループレベル、`applies_when: origin in [internal, hybrid, joint]`)により、ベンチャー特性を持つセル(5/6/7/8/9/10)のIC後の状況が可視化される。レビューサイクルごとに財務・戦略の二系統のスコアカード集計、ステージ移行エビデンスパック(トランシェの前提条件、拠出責任の義務、期限付き期間、六つの選択肢による出口経路評価:統合/独立運営/スピンアウト/持分削減/売却/中止)、および人によるトランシェと中止/卒業の判断(`venture-portfolio-ic`。中止は学びの記録を伴う管理された判断であり、ひそかに資金供給を断つことではない)が行われる。スクリプト化されたビュー(ステージ進行台帳、資本とマイルストーンの比較)はスコアカード保存スキーマを待っている。これはADR-0052の未解決事項(e)であり、最もリードタイムの長い依存関係である。

**トラック別のS11/S12実行と実行後管理(flow.spec v2.10.1、ADR-0161、Accepted;Q1-Q7は2026-10-12にチャットでユーザーが決定)**:greenfieldとbrownfieldは`track`/`case_type`で区別し、`origin`では決して区別しない。
- **S11 greenfield実行ベースライン**:新手順`procedures/_shared/greenfield-execution-baseline/`(`project.case_type = greenfield`の場合に適用、ゲート枠はEntity IC、オーナーはgreenfield-agent)とS11アクティビティ`greenfield-execution-baseline`。六つのステップは次のとおり。(1) 現行の`capex_tranche`行(migration 0136)とS10条件に紐づく設備投資トランシェのスケジュール。読み取りと照合のみを行い、トランシェの状態は決して書き込まず、ギャップは指摘事項として報告する。(2) 許認可と認証のマイルストーンを別々に管理する。(3) 採用計画の集約。(4) S8採用ケースに対する立ち上げKPI目標。ADR-0159の目標は参照のみとする。(5) インセンティブ義務台帳。(6) 一人による確認と理由の必須記録(`execution-baseline-confirmer`)。新しい事業体が設立される場合、`entity-establishment-execution`を変更せず並行して実行する。チェックリストのエビデンスは`entity-formation-checklist` gx-01..gx-03。このS11での使用において、`financing-plan-checklist` fin-04..fin-08はbrownfieldを対象とする。これらの項目に関する承認済みのS9オーバーレイ分類は変更しない。
- **investment-structuring(Q6)**:アクティビティは一つのidとオーナーbrownfield-agentを維持する。greenfieldのオーナーは手順レイヤーで規定される。`entity-ic-review` v1.3.0のステップ3(ICメモ)はbrownfieldに適用され、ステップ3.1はgreenfield-agentによるgreenfieldのICメモで、financing-agentが共同レビューする。
- **S12の対象範囲**:`portfolio-venture-monitoring` v1.2.0は`origin in [internal, hybrid, joint]` OR `case_type = greenfield`の場合に適用されるため、originがnullのgreenfield行も対象となる。greenfieldの立ち上げ指標キーと、変更されていない五つの用語からなる移行用語のgreenfieldにおける解釈を文書化している。デフォルトの`venture_class`はサブトラックに応じてdriving / enabling / emergentであり、記録者が変更できる。外部brownfield案件には`integration-monitoring`(`pmi-integration-execution` v1.1.0ステップ6、クロージング後のモニタリング、m_and_aおよびstrategic_investment;ステップ1-5は変更なし)と`partnership-monitoring`(`jv-lifecycle-governance` v1.1.0ステップ2、パートナーシップ版;ステップ1, 3-5は引き続き共同起点のみ)が適用される。
- **非対応**:アクティビティレベルの`applicableTracks`。対象範囲は手順の`applies_when`とdesign row 2のUI/APIガードによって適用される。アプリエンジンが文言をそのまま反映するため、S11の目的と`requiredArtifacts`の文言はv2.8.0で変更されていない。
- **遡及適用(Q2)**:進行中のプロジェクトに述語に基づいて適用し、再ピン留めは行わない。人がプロジェクトごとに`policy_migration`の監査エントリを一件記録する。既に完了したステージでは、新しいステップは推奨されるが、進行を妨げない。何も削除せず、ゲートも再開しない。
- **記録**:決定記録DEC-20261012-02。


## 関連
- `skills/stage-gate-governance/SKILL.md` — 運用スキルとしてのゲート順序と拘束力のある6項目のKill Criteriaリスト
- `docs/stage-gates.md` *(この文書の補完文書 — 未作成 — Stage 2.4)*
- `docs/audits/2026-08-23-readiness-audit.md` — 上記の手順に関する四軸の準備状況監査(判定結果 + 残余リスク登録簿 R1–R10)
- `docs/pilots/` — 上記のゲート手順の策定に役立てられた、実事例による四件の手作業の試行
- [会議 M1](../../memory/archive/meeting-2026-08-20-m1-process-skeleton.md), [M2](../../memory/archive/meeting-2026-08-20-m2-entity-group-boundary.md), [M6](../../memory/archive/meeting-2026-08-20-m6-site-selection-criteria.md)
