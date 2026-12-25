---
lang: ja
counterpart: beta-series-collection.md
---

**対象読者**: オペレーター、案件アナリスト
**オーナー**: backend-engineer
**画面**: /projects/[id]/wacc

## 目的

デイリークローズの時系列 (KOSPI/KOSDAQ 指数 + 対象/ターゲット企業の終値) は WACC ベータ回帰パネル ("`수집 데이터 불러오기`") に供給されます。系列は `scripts/co-newbiz/beta-series.ts` によって、`newbiz fetch` と同じ ensure_fresh 経路で `fact_market_observation` に収集されます。

## スケジュールの現状

ローカルで動作するホストスケジューラーはありません — ホスト cron ができるまで収集は**手動**です (同じパターンについては [rag-host-scheduler.md](rag-host-scheduler.md) を参照)。月次で、またはより頻繁に実行してください。ensure_fresh は再実行をキャッシュヒットにするため、過剰収集は API クォータを消費しますが、正確性は損ないません。

```bash
bun scripts/co-newbiz/beta-series.ts --project <md_project.id>            # last ~13 months
bun scripts/co-newbiz/beta-series.ts --project <id> --from 2025-10 --to 2026-10
bun scripts/co-newbiz/beta-series.ts --project <id> --ticker 회사명=000000   # pin an unresolved short code
```

## アプリ内収集 ("`수집 실행`")

アナリストは WACC ベータパネルから同じ収集を開始できます: ステップ 1 -> 収集済みソース -> "`수집 실행`" (利用可能な収集データがないときに表示されます。コピー可能なコマンドはフォールバックとして残ります)。ボタンは `POST /api/projects/<id>/wacc/beta-series/collect` を呼び出し、即座に `202` を返し、Web サーバー内で `runBetaCollection` (`scripts/co-newbiz/beta-series-core.ts`、CLI 自身のコア) を実行します。パネルは同じパスの `GET` をポーリングし、実行完了時にステータス/データを再読み込みします。コールド実行には数分かかります (サービスごとに平日 1 回、ペース調整された KRX 呼び出し。デフォルトは過去 13 か月)。

- サーバーに `KRX_API_KEY` が必要です (ない場合は `503 krx_api_key_missing`)。また、案件メンバーであるアナリストアカウントが必要です (viewer は 403、非メンバー/管理者は 404)。
- 案件ごとに 1 実行 (`409 already_running`)、サーバーごとに同時 1 実行 (`409 collection_busy`) — KRX アダプターの実行状態はプロセス全体です。
- 各実行は `job_run` 行 (`job_key = beta-series.collect`、trigger `manual`、actor = 呼び出しユーザー) と `audit_log` エントリ `beta_series.collect_requested` です。サーバーがダウンした実行は `running` のまま残り、60 分の古い実行スイープが失敗にするまで続きます。その後リトライしてください (再実行はキャッシュヒット)。
- 失敗は HTTP エラーではなく実行上 (status `failed` + 理由) に表示されます。

## アプリ内 ECOS 金利収集 ("`ECOS 금리 수집 실행`")

WACC 参照カードは、3 つの ECOS 系列が収集されるまでリスクフリーレートとクレジットスプレッドを欠落として報告します: 韓国国債 3 年 (ECOS `721Y001`、項目 `5020000`)、社債 3 年 AA- (項目 `7020000`)、社債 3 年 BBB- (項目 `7030000`、ADR-0208: 格付-スプレッドマップの下限アンカー。これがないとスプレッドは AA- の数値にフォールバックします)。アナリストは WACC パネルから "`ECOS 금리 수집 실행`" で収集でき、パネルはその後参照値を再読み込みします。ボタンは `POST /api/projects/<id>/wacc/ecos/collect` を呼び出し (ベータルートと同じモデル: 即座に `202`、パネルが `GET` をポーリング)、`fetch --source ecos` の背後にあるライブラリを通じて両系列の過去 12 か月を収集します。

- サーバーに `ECOS_API_KEY` が必要です (ない場合は `503 ecos_api_key_missing`)。また、案件メンバーであるアナリストアカウントが必要です (viewer は 403、非メンバー/管理者は 404)。
- ECOS 系列は市場共通であるため、実行スロットとステータスはグローバルです。実行中に 2 回目のリクエストを行うと `409 already_running` になり、`GET` はすべてのメンバーに最新実行を表示します。
- 各実行は `job_run` 行 (trigger `manual`、actor = 呼び出しユーザー) と `audit_log` エントリ `wacc_ecos.collect_requested` です。失敗は HTTP エラーではなく実行上 (status `failed` + 理由) に表示されます。
- パブリックデモキー `sample` はリクエストあたり 10 行に制限され、12 か月の収集には不十分です。サーバーキーは個人の ECOS キーでなければなりません。

## アプリ内信用格付収集 (開示格付、ADR-0208 スライス 2)

`credit_spread` 参照は対象企業の信用格付に従います。格付はまず DART から取得されます (`rating_source: "disclosed"`)。収集されるまで、カードはデフォルトの `BBB-` を理由 `rating_not_collected` と収集ヒント付きで表示し、"apply all" はその行をスキップします。`POST /api/projects/<id>/wacc/credit-rating/collect` (ショートリスト対象企業の場合は `?target_id=<id>` を追加) が収集します: 即座に `202`、クライアントは `GET` をポーリングし、その後 `GET .../wacc/suggestions` を再読み込みします。これはキャッシュのみを読み取り、DART を呼び出しません。

実行内容 (企業ごと): (1) 最新の事業報告書を見つける (まずキャッシュされた `dart_disclosure` リスト、キャッシュがないか約 13 か月より古いものが 1 つだけの場合は型付き `list.json` `pblntf_detail_ty=A001`)、(2) その報告書を `rcept_no` とパーサーバージョンごとに 1 回取得し、信用格付セクションと債務証券発行テーブルを解析する、(3) OpenDART `bdRs.json` (公募のみ) に過去 18 か月の登録とその `cdrt_int` 格付テキストを問い合わせる。各結果は 1 つの不変な `dart_credit_rating_snapshot` 行です (マイグレーション 0200)。

- サーバーに `DART_API_KEY` が必要です (ない場合は `503 dart_api_key_missing`)、案件メンバーのアナリスト (viewer は 403、非メンバー/管理者は 404)、および DART 法人コードを持つ企業 (ない場合は `400 no_dart_corp_code`。企業がない場合は `400 no_subject_company`)。
- 案件ごとに 1 実行、企業ごとに同時 1 実行 (`409 already_running`): DART 証拠はプロジェクト間で共有されます。
- 各実行は `job_run` 行 (`job_key = wacc-credit-rating.collect`、trigger `manual`、actor = 呼び出しユーザー) と `audit_log` エントリ `wacc_credit_rating.collect_requested` です。失敗は HTTP エラーではなく実行上 (status `failed` + 理由) に表示されます。実行が失敗するのはすべての DART ステップが失敗した場合のみで、部分的な失敗は成功した実行の `warnings` です。
- 結果の読み方: `report_status` は記録された解析ステータスです。格付の欠落は決して「格付なし」ではありません: `not_disclosed` (提出書類に該当なしと記載)、`section_present_no_bond_rating` (例えば商業手形のみ)、`section_absent`、`parse_failed` (レイアウトドリフト: パーサー修正を依頼) はいずれもデフォルト格付を残し、`disclosed_status` がどれであるかを示します。一時的な取得失敗は何も書き込まないため、次の実行が単純に再試行します。
- 新しいパーサーバージョン (`CREDIT_RATING_PARSER_VERSION`) は各提出書類を一度だけ再解析します。古いバージョンのスナップショットは読み取りで無視されます。
- マイグレーション 0200 のロールバックはキャッシュのみを削除します。DART から再取得可能です。

## インタレストカバレッジ推定と 1 回限りの財務再同期 (ADR-0208 スライス 3)

企業に新しい開示社債格付も新しい信用調査会社格付もない場合、`credit_spread` 参照は**合成**格付を使用します (`rating_source: "synthetic"`、チップ "interest-coverage estimate"): カバレッジ = 最新会計年度の営業利益 / 支払利息 (両方がある年度)、`region-profiles/KR.yaml` の公開カバレッジ対格付テーブル (`credit_rating_references.synthetic`) を通じてマッピングされます。これは推定であり格付会社の格付ではないため、"apply all" には含まれません (`credit_rating_synthetic_basis`)。独自の行から適用してください。同じ入力は負債コストのクロスチェックにも使われます (インプライドコスト = 支払利息 / 平均有利子負債、市場 Kd と比較。警告のみで、数値の変更は決してありません)。

入力はコレクターが以前読まなかった DART 勘定科目です: 支払利息 (`dart_AdjustmentsForInterestExpenses` / `ifrs-full_InterestExpense`)、財務費用、支払利息 (2 行)、税引前利益、借入金行 (マイグレーション `0201_md_account_interest_debt.sql`)。**このリリース以前に財務が同期された企業にはこれらの科目がありません**。そのためカードはデフォルト格付を `synthetic_interest_not_collected` 付きで表示し、"reference data collection" ブロックに "financial data" 行と **Run financial sync** ボタン (既存の `POST /api/companies/<id>/sync` を呼び出します) を表示します。

リリース後の 1 回限りの再同期:

1. 最初にマイグレーション 0201 を適用します (マイグレーションはコレクターリリースの前、ADR-0014)。通常のマイグレーションと同様にデータベースをバックアップします。ロールバックはファイル内の `ROLLBACK-SQL` ブロックです (新しい勘定科目とそのファクトのみを削除し、他は何もしません)。
2. マイグレーションは `dart_corp_sync_state.financial_checked_at` をクリアするため、次の**増分**同期 (ADR-0199、S6 一括評価) は同期済みのすべての企業の最新会計年度を再取得し、その年度の新しい勘定科目を埋めます。増分同期は閉じた過去年度を再取得しません。
3. **手動**企業同期 (`POST /api/companies/<id>/sync`、企業画面の "sync DART financials" ボタン、および WACC パネルの新しい行) は常に 5 年を取得し、すべての年度を埋めます。現在評価している企業に使用してください。クロスチェックは 2 年平均のために 2 会計年度の借入残高を必要とします (1 年しかない場合は年末残高を使用し、その旨を表示します)。
4. スキップしても何も失われません。新しい勘定科目のない企業はデフォルト格付と再同期ヒントを保持します。WACC 税率提案は税引前利益が保存されるまで営業利益を使い続け、その後は税引前利益を優先します。

結果の読み方: `synthetic.reason_code` は推定がない理由を示します: `synthetic_interest_not_collected` (再同期)、`synthetic_no_interest_expense` (最新年度に利息がない)、`synthetic_no_financials`、`synthetic_not_applicable_financial` (銀行、保険会社など。レジストリルール `synthetic.financial_sector` により企業名から検出)。利息のソース順序: 支払利息、支払利息 (営業活動 + 財務活動)、財務費用 (利息を過大計上するプロキシ)。クロスチェックの理由は `crosscheck_unavailable_*` と `crosscheck_unreliable_non_positive_debt` です。`crosscheck_implied_far_below_market` の警告は、実際のコストが市場 Kd をはるかに下回ることを意味します (政策金融または低金利借入?)。インプライドコストがリスクフリーレートを下回る場合にも発生します。

## KOFIA 格付利回り: 自動収集はデフォルトでオフ (ADR-0208 スライス 4)

信用スプレッドは、2 つの ECOS アンカー間で補間する代わりに、韓国金融投資協会 (KOFIA) が公開する格付別社債利回り (`kofiabond.or.kr`、メニュー `시가평가 > 채권시가평가수익률 > 일자별`; 評価会社平均、公募無担保社債 AAA から BBB-、3 年列) から直接構築できます。提案には `spread_basis: "kofia_grade"` (チップ "grade yield (KOFIA)") が付きます: スプレッド = その格付の 3 年利回りから**同じ日付**の KOFIA KTB 3 年を差し引いたもの。補間なし。提案の Rf は ECOS のリスクフリーエントリのままです。

**ゲート。** KOFIA はこのための API を公開しておらず、自動収集が許可されていることも確認していません (設計セクション 4.1: 利用規約の条項は見つからず、`robots.txt` は存在せず、2022-08-05 の Q&A は利回りが単純な情報提供のみで責任を負わないと述べており、自動化や再配布については何も述べていません)。したがって:

- 自動収集はリポジトリルートの `.env` で **`CO_NEWBIZ_KOFIA_COLLECT=on` の場合のみ**実行されます (変更後にサーバーを再起動してください)。デフォルトおよびその他の値は**オフ**です。KOFIA がこれらの利回りの自動収集が許可されていることを**書面で**確認するまでオフのままにします。有効にする前にその確認を ADR-0208 記録と一緒に保管してください。
- オフ: `POST /api/projects/<id>/wacc/kofia/collect` は `503 kofia_collect_disabled` を返します (実行なし、監査行なし、ネットワーク呼び出しなし)。コレクター自体が拒否し (スクリプトやテストが誤って取得できないように)、WACC パネルは "reference data collection" に KOFIA 行を**表示しません**。スプレッドは従来どおり ECOS ベースを使用します。
- オン: アナリストは "reference data collection" に "grade yields" 行を表示します。1 回の実行は 3 回の POST (最新公開日、列ヘッダー、その日) で、順次実行、汎用クライアント User-Agent、Cookie なし、ログインなしです。その日の KTB 3 年と 10 格付を日グレインの観測値 (`kofia:ktb:3y`、`kofia:corp-public-unsecured:<GRADE>:3y`、ソース `kofia`、単位 percent) として保存します。必要なだけ何度でも実行してください (毎回最新日。同じ日の再実行は何も書き込みません)。各実行は `job_run` (`wacc-kofia.collect`) と監査行 `wacc_kofia.collect_requested` です。
- **保存済みデータはスイッチの状態に関係なく常に読み取られます**: スイッチをオフにすると取得は止まりますが、収集済みのものを隠すことはありません。KOFIA データの使用を完全に停止するには、何も削除せず、まず決定 (ADR) を求めてください。

**スケジュール収集 (データ経路) と手動ボタン (フォールバック)。** 提案は決して取得しません: `GET .../wacc/suggestions` は保存済みの観測値のみ (および保存データとスケジュール行からの下記ステータス) を読み取ります。ストアはスケジューラージョブ **`collect.kofia`** (ADR-0019/ADR-0189、`docs/runbooks/scheduler.md`) によって最新に保たれ、デフォルトは**平日 18:45 KST** ( `collect.krx` の 15 分後。KOFIA は公開時刻を述べていないため、その日の利回りは 18:30 KST から公開済みと仮定し、より遅い公開は翌日に拾われます)。必要なら管理スケジュールページで cron を編集してください (OS 再登録は不要)。

- 同じゲート: `CO_NEWBIZ_KOFIA_COLLECT` が `on` でない場合、ジョブ実行はネットワーク呼び出しなしで **skipped** 終了します (`job_run.detail_json` の `kofia_collect_off`)。ジョブは専用ハンドラーであり、コレクターは意図的に `SOURCE_ADAPTERS` エントリでは**ありません**。そのため汎用の `fetch` / `md:sync` / `collect.*` 経路は KOFIA に到達できません。
- 各実行はサービスの最新公開日を尋ねます (1 POST)。その日が保存済みならそこで停止します (休日の平日は 1 POST のコスト)。それ以外の場合は取得して保存し (3 POST)、その後、最新保存日以降でまだ欠けている営業日を過去 10 暦日以内でバックフィルします (1 日あたり 2 POST、新しい順。行のない日、つまり祝日はスキップされ、失敗したバックフィル日は実行詳細にリストされバックフィルを終了しますが実行は失敗しません)。1 日は 1 トランザクションで保存されるため、その日は完全か存在しないかのどちらかです。実行詳細には `max_published_date`、`days_stored`、`days_already_stored`、`backfill_no_data`、`backfill_failed` が含まれます。レイアウト変更は実行を失敗させます (終端、`batch_failure` 通知)。5xx/タイムアウトはリトライされます (最大 2)。
- **手動ボタンは不必要に取得しません。** 保存データが最新である間 (最新保存日が、18:30 KST の公開が過ぎた最も最近の平日に達している、またはその時刻以降の成功したチェックが新しいものを見なかった場合。これで祝日が確定します) は、クリックは `200 up_to_date` ("already up to date"、最新日を表示) を返します: ネットワーク呼び出しなし、実行なし、監査行なし。データが古い場合は、任意のアナリストのクリックが最新日を収集します (バックフィルなし)。プロジェクトルートに強制フラグはありません: 管理者はプロジェクトルートに到達できません (FR-SEC-03)。管理者は管理スケジュールページの `collect.kofia` の **Run now** で再収集を強制します (手動実行は最新日を再取得します。変更のない値は何も書き込まず、変更された値はリビジョンになります)。
- パネル行は最新保存日、このスプレッドに格付利回りが使用されているかどうか、および**次回スケジュール実行** (KST) — またはジョブがオフ/まだ未登録であることを表示します。

既知のことと未確認のこと (2026-11-27 に、ページ自身のクライアントファイルを読み、3 回の呼び出しをそれぞれ 1 回ずつプローブして検証。ログインなし): ページは 1 つの非文書化 XML サービス (`POST https://www.kofiabond.or.kr/proframeWeb/XMLSERVICES/`、アプリ `BIS-KOFIABOND`、サービス `BISBndSrtPrcSrchSO`、関数 `getExistMaxDate`、`getHeadList`、`selectDay`) を呼び出し、応答は期待どおりの行を含んでいました。**未確認**: サービスが安定していること (内部サービスであり契約ではない)、および KOFIA の自動化許可に関するすべてのこと。レイアウト変更は実行を**失敗**させ (`not a service response`、`no 3-year column`、`no KTB row` など)、何も書き込みません。ゼロとして読まれることは決してありません。新しいフィクスチャ (`tests/fixtures/kofia/`) に対してパーサー (`db/lib/kofia-grade-yield.ts`、`KOFIA_PARSER_VERSION`) を修正してください。

結果の読み方: WACC カードの信用行はチップ、格付利回り、同日の KTB、日付、および KOFIA ページへのリンクを表示します。確認監査は、引用月でのサーバー再導出から `spread_basis=kofia_grade`、`kofia_date=<date>`、`kofia_series=<id>` を記録します。KOFIA データは同じまたはより古い ECOS 月に対して ECOS より優先されます。より新しい ECOS 月 (まだ KOFIA データと一致しない) が優先されます。KOFIA が公開しない格付 (BB+ 以下) は ECOS ベースを使用します。

## FSC 債券クロスチェック (data.go.kr、ADR-0208 スライス 4)

信用スプレッドの隣で、WACC カードは **Look up outstanding bonds** を提供します: 企業の未償還債券 (クーポン、満期、残高) と最大 5 件の最新価格インプライド利回りを、data.go.kr の FSC 債券 API `금융위원회_채권기본정보` (`getBondBasiInfo_V2`) と `금융위원회_채권시세정보` (`getBondPriceInfo_V2`) から取得します。これは**参照証拠のみ**です: 適用値になることはなく、"apply all" にも含まれず、保存されず、監査行の入力にもなりません。`GET /api/projects/<id>/wacc/bond-evidence` (任意の `?target_id=`)。

- キー: `DATA_GO_KR_API_KEY`、データセットごとに 1 回の `활용신청` (両方とも開発アカウントで承認済み。2028-11-26 より前に更新。レジストリ `docs/runbooks/data-go-kr-datasets.yaml`)。キーがない場合: `503 data_go_kr_api_key_missing`。`SERVICE_KEY_IS_NOT_REGISTERED_ERROR` (新しい承認がまだ反映されていない、未承認のデータセット) は HTTP エラーでは**ありません**: 応答は `200` で `evidence.status: "unavailable"`、`reason_code: "service_key_not_registered"`、パネルはしばらくして再照会するよう表示します。クォータ (`quota_exceeded`) と期限切れの承認 (`service_expired`) も同じように表示されます。
- キーの形式: `.env` のキーは **Encoding** 形式 (パーセントエスケープ) です。クライアントはそれを一度デコードし一度エスケープします。`curl --data-urlencode` や `URLSearchParams` を通して変更せずに渡されたキーは二重にエスケープされ、有効であっても `SERVICE_KEY_IS_NOT_REGISTERED_ERROR` を返します。
- 発行体マッチング: **名前**で一致させます (`md_company.name_ko`、企業形態の語と空白を無視)。`md_company` は 10 桁の事業者登録番号 (`biz_reg_no`) を保存しており、この API が使う 13 桁の法人登録番号 (`crno`) ではありません。`crno` のみの照会は信頼できません (30,422 行を返した)。応答の `crno` は証拠として表示されます。1 つの名前に複数の `crno` がある場合は `ambiguous_issuer` で何も表示されません。
- コスト: 1 回の基本情報呼び出しと最大 5 回の価格照会 (価格 API には発行体フィルターがなく、取引のある日のみをリストする。ウィンドウは 12 か月) を押すごとに実行し、プロセス内で 15 分キャッシュします。開発アカウントはトラフィック上限があります。
- 条項 (`공공누리`): 基本情報は **タイプ 2** (出典表示、商用利用不可。商用利用者は `한국예탁결제원` と契約)。価格情報は **タイプ 4** (出典表示、商用利用不可、**改変不可**、再配布不可。商用利用は KRX から購入)。パネルは両方のデータセットへのリンク付きで通知を表示します。価格利回りは公開どおりに取引日とともに表示され、保存またはエクスポートされません。内部評価業務が「商用利用」に当たるかどうかは、ここでは**確定していない** legal-counsel の判断です (設計セクション 4.2)。
- 2026-11-27 にリポジトリキーでライブ検証済み: 両操作は HTTP 200 / `resultCode 00` とレジストリノートにリストされたフィールド名を返しました。未検証: 数千の債券を持つ発行体の挙動 (クライアントは最大 3 ページ × 100 を読む)、およびページング順序の保証 (仮定していません)。

## 指数の選択 (上場市場)

ベータ回帰はデフォルトで、株式をその**上場市場**の指数とペアにします: KOSDAQ 上場企業は KOSDAQ 指数に対して回帰され、KOSPI 上場企業は KOSPI に対して回帰されます。もう一方の指数はパネル ("`수집 데이터 불러오기`" の隣の "`시장 지수`" セレクト) および `GET .../wacc/beta-series?index=KOSPI|KOSDAQ` で選択可能のままです。

- コレクターは解決済みの短縮コードと市場を DB の raw レイヤー (`raw_payload`、id `krx:stock-master:<md_company.id>`) に記録します。Web ルートはそこから読み取ります (ローカルの `krx-stock-code-cache.json` は Web アプリからは見えません)。
- 不明な市場 (このレコードが存在する前に収集されたもの) -> 従来どおり KOSPI デフォルト。
- デフォルト指数に収集された行がないが他方にはある場合、API は他方にフォールバックし `hint_code: index_fallback` を報告します。空の系列と黙ってペアになることは決してありません。

v1.2.0 より前に収集された企業のバックフィル (1 回限り、冪等、KRX 呼び出しなし、API キー不要 — ローカルキャッシュのみを読み取ります):

```bash
bun scripts/co-newbiz/beta-series.ts --project <md_project.id> --backfill-market
```

## 前提条件: KRX サービス承認

KRX Data Marketplace キーには 6 つのサービスが承認されている必要があります (idx/kospi_dd_trd、idx/kosdaq_dd_trd、sto/stk_bydd_trd、sto/ksq_bydd_trd、sto/stk_isu_base_info、sto/ksq_isu_base_info — ポータル `마이페이지` → API `사용 신청` で再申請)。それまではすべての呼び出しが `respCode 401 — Unauthorized API Call` を返し、スクリプトは 0 観測値で終了コード 1 で終了します。再申請し、承認を待ち、再実行してください。解決済みの `단축코드` は `db/data/krx-stock-code-cache.json` にキャッシュされます。

## リクエスト形状: (サービス、平日) ごとに 1 呼び出し

すべての KRX 日次サービスは単一の参照日 `basDd=YYYYMMDD` を取り、その日のすべての行 (ファミリーのすべての指数、または市場のすべての上場株式) を返します。日付範囲 (`bgnDd`/`endDd`) はサポートされません: KRX は HTTP 200 で空の `OutBlock_1` を返します。リクエスト名とフィールド名は 2026-10-12 にライブで検証されました。

- コレクターは各月の平日を反復し (土曜、日曜、未来日はスキップ)、サービスごとに 1 日 1 回呼び出します。2 つの並行ワーカーが少なくとも 250 ms 間隔を開け、ネットワークエラー、5xx、スロットリング (403/429、より長いバックオフ) で 1 回リトライします。
- 1 日のペイロードは (サービス、日) ごとにプロセス内でキャッシュされるため、KOSDAQ 指数とすべての KOSDAQ 上場企業は 1 日 1 呼び出しを共有します。
- 平日に空の `OutBlock_1` は休日/非取引日です。スキップされカウントされます。
- 指数行は正確な `IDX_NM` (`코스피`、`코스닥`) と数値の `CLSPRC_IDX` で選択されます。`코스피 (외국주포함)` (空の終値) のような行は決して使用されません。株式行は `ISU_CD` (6 桁短縮コード) と終値 `TDD_CLSPRC` で選択されます。
- 株式マスター (`sto/*_isu_base_info`) は最も最近の空でない平日の `basDd` で呼び出され、`ISU_ABBRV`/`ISU_NM` で一致させます (完全一致、次に前方一致、次に部分一致。曖昧さは推測されず報告されます)。

**呼び出し量**: およそ平日 × 異なるサービスです。13 か月は約 280 平日で、KOSPI 指数、KOSDAQ 指数、1 つの株式サービスでは約 850 呼び出し、さらに企業ごとに 1–2 回のマスター呼び出しです。デフォルトの実行あたり呼び出し予算は 2000 です (`--budget N` で変更)。スクリプトは呼び出し、キャッシュヒット、空日カウントを出力します。

## トラブルシューティング

| 症状 | 意味 | 対応 |
|---|---|---|
| `0 observations` と "every KRX payload was empty" | 誤ったパラメータ (範囲を `basDd` の代わりに指定) または範囲内の非取引日のみ | スクリプトのバージョンを確認する。`--from/--to` を広げる |
| `respCode 401 ... re-apply` | キーは有効だがサービスが未承認/期限切れ | ポータル `마이페이지` → API `사용 신청` で再申請 |
| `HTTP 403` / `5xx` / リトライ後のタイムアウト | KRX のバーストスロットリング (並行度 4 で確認) または障害 | 待って再実行する (再実行はキャッシュヒット) |
| `not found in KOSDAQ master` / `ambiguous` | 名前が上場略称と一致しない | `--ticker 회사명=<6-digit code>` で固定する |
| `call budget exhausted` | 範囲が予算に対して大きすぎる | `--budget` を上げるか範囲を狭める |
