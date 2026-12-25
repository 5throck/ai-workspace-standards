---
lang: ja
counterpart: rag-host-scheduler.md
---

# 運用手順書 — RAG 鮮度再計算 (ホストスケジューラ引き継ぎ)

担当: infra-automation-engineer。対象: 運用担当者。Wave F-5 (設計 `2026-10-08-wave-f-process-closure` §5)。

## 目的と理由

Web アプリは提案された RAG 判定を遅延計算します。IC ゲート向けのゲートブリーフ生成時と、IC パッケージの読み取りごとに計算します (`db/lib/rag-service.ts` `recomputeRag`)。そのため、誰も開かないプロジェクトは古い提案のままになります。本番コンテナには**設計上スケジューラがありません**。鮮度パスはホストレベルのジョブとして実行します。

## ジョブ

```
bun scripts/co-newbiz/rag.ts --stale [--db-path <path>]
```

すべてのプロジェクトを走査し、`recomputeRag(..., "stale_read")` を呼び出します。冪等です。入力セット (ステージゲート、S1 のデータ信頼度判定、引き継いだ次元判定、IRR マージン) が変わらなければ何も書き込まず、`unchanged` と報告します。出力は JSON で、プロジェクトごとに 1 エントリです (`assessed | unchanged | nothing_to_assess | error`)。実行は `cli:watch-cycle` に帰属します (アカウントではなくラベルです — エージェントはアカウントを持ちません)。

## 推奨頻度

毎日 (例: ローカル時刻 06:00) に launchd (macOS) または systemd タイマーで実行します。ヒステリシスにより判定は少なくとも 7 日間保持されるため、これより高頻度でも得られる情報は増えません。

## 受入確認

1. データベースのコピーに対して手動で 1 回実行し、`error` エントリがないことを確認します。
2. 2 回実行します。2 回目は `unchanged`/`nothing_to_assess` のみを報告します。
3. `gate_decision`、`approval`、`venture_transition_decision` のいずれの行も書き込まれていないことを確認します (このジョブは判定を提案するだけです)。

## 境界

判定は提案です。データ信頼度が上限を決めます (未検証の LLM 推定が Green になることはなく、統計ホップが 2 つのチェーンは Red になります)。評価が不完全な場合は総合判定を出さず、UI には「未判定」と表示されます。
