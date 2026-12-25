"use client";

// 일괄 반영 (design 2026-12-12-s1-consistency §6.6 "병렬 처리", §6.8 지연 조각 ①②).
//
// 두 가지만 한다:
//   1. 열린 `반영 필요` 항목을 골라 **한 번에 제출**한다(작업 단위는 산업 하나 — 서버가
//      항목을 분석별로 묶어 작업 1건씩 낸다).
//   2. 제출한 배치의 **산업별 진행**을 보여준다: `대기/진행/완료/실패`, 그 행이 처리하는
//      항목, 실패 사유(`last_error`/작업 오류). 읽기 전용이다 — 여기서 어떤 수치도 다시
//      쓰지 않는다(숫자를 쓰는 경로는 각 산업의 재분석 하나뿐).
//
// 폴링: 새 기법을 만들지 않는다. 이 앱은 "분석이 진행 중이면 3초 간격으로 다시 읽는다"를
// 이미 쓴다(`useMarketData`). 배치 행에 대기·진행이 남아 있는 동안 같은 3초 간격으로 이
// 배치만 다시 읽는다(끝나면 멈춘다).
//
// 문구는 전부 카탈로그가 소유한다(`stages.s1.propagationBatch`).
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { api } from "../../../lib/api.ts";
import type { PropagationBatch, PropagationBatchRowState, PropagationItem } from "./types.ts";

/** 서버와 같은 상한(산업 수) — 연계 산업 대기 큐의 기존 선택 상한(5). 화면은 제출 전에
 *  같은 수를 보여줄 뿐이고, 강제는 서버가 한다(`batch_too_large`). */
const MAX_BATCH_INDUSTRIES = 5;

const TERMINAL: PropagationBatchRowState[] = ["done", "failed"];

export function PropagationBatchPanel({
  items,
  batch,
  canAct,
}: {
  items: PropagationItem[] | null | undefined;
  batch: PropagationBatch | null | undefined;
  canAct: boolean;
}) {
  const t = useTranslations("stages.s1.propagationBatch");
  const [selected, setSelected] = useState<string[]>([]);
  const [current, setCurrent] = useState<PropagationBatch | null>(batch ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCurrent(batch ?? null);
  }, [batch]);

  const candidateItems = (items ?? []).filter((i) => i.kind === "action_needed" && i.state === "open");
  const selectedIndustries = new Set((items ?? []).filter((i) => selected.includes(i.id)).map((i) => i.analysis_id));
  const overCap = selectedIndustries.size > MAX_BATCH_INDUSTRIES;

  // 진행 중인 행이 남아 있는 동안만 다시 읽는다(앱의 기존 3초 주기와 같은 간격).
  const batchId = current?.id ?? null;
  const stillRunning = (current?.rows ?? []).some((r) => !TERMINAL.includes(r.state));
  useEffect(() => {
    if (!batchId || !stillRunning) return;
    const timer = setInterval(() => {
      void api
        .get<PropagationBatch>(`/api/market-overview/propagation-batches/${encodeURIComponent(batchId)}`)
        .then((r) => setCurrent(r.data))
        .catch(() => {
          /* 다음 틱이 다시 시도한다 — 폴링 실패로 배치 화면을 지우지 않는다. */
        });
    }, 3000);
    return () => clearInterval(timer);
  }, [batchId, stillRunning]);

  async function submit() {
    if (selected.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ batch_id: string; jobs: Array<{ analysis_id: string }> }>(
        "/api/market-overview/propagation-batches",
        { item_ids: selected },
      );
      const fresh = await api.get<PropagationBatch>(
        `/api/market-overview/propagation-batches/${encodeURIComponent(res.data.batch_id)}`,
      );
      setCurrent(fresh.data);
      setSelected([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("requestFailed"));
    } finally {
      setBusy(false);
    }
  }

  const stateLabel = (state: PropagationBatchRowState): string =>
    state === "waiting"
      ? t("stateWaiting")
      : state === "running"
        ? t("stateRunning")
        : state === "done"
          ? t("stateDone")
          : t("stateFailed");

  if (candidateItems.length === 0 && !current) return null;

  return (
    <section aria-label={t("title")} className="market-section sizing-step" data-testid="propagation-batch">
      <h3 className="sizing-step-title text-[length:var(--fs-body)]">{t("title")}</h3>
      <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]" data-testid="propagation-batch-cap">
        {t("capNote", { max: MAX_BATCH_INDUSTRIES })}
      </p>
      {error && (
        <p role="alert" className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)]">
          {error}
        </p>
      )}

      {canAct && candidateItems.length > 0 && (
        <>
          <ul className="market-section sizing-note-list" style={{ listStyle: "none", padding: 0 }}>
            {candidateItems.map((item) => (
              <li key={item.id} className="py-1">
                <label className="flex items-baseline gap-2 text-[length:var(--fs-caption)]">
                  <input
                    type="checkbox"
                    checked={selected.includes(item.id)}
                    disabled={busy}
                    onChange={(e) =>
                      setSelected((cur) => (e.target.checked ? [...cur, item.id] : cur.filter((id) => id !== item.id)))
                    }
                  />
                  <span>{item.industry_name ?? item.industry_id}</span>
                  <span className="text-[color:var(--muted-fg)]">
                    {item.relation} · {item.depth}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <button
              type="button"
              className="btn-primary btn-sm"
              disabled={busy || selected.length === 0 || overCap}
              onClick={() => void submit()}
            >
              {t("submit", { count: selected.length })}
            </button>
            {overCap && (
              <span className="text-[length:var(--fs-caption)] text-[color:var(--red-fg)]" role="alert">
                {t("overCap", { max: MAX_BATCH_INDUSTRIES })}
              </span>
            )}
          </div>
        </>
      )}

      {current && (
        <div className="mt-2" data-testid="propagation-batch-status">
          <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
            {t("progress", {
              waiting: current.states.waiting,
              running: current.states.running,
              done: current.states.done,
              failed: current.states.failed,
            })}
          </p>
          <ul className="market-section sizing-note-list" style={{ listStyle: "none", padding: 0 }}>
            {current.rows.map((row) => (
              <li key={row.analysis_id} className="py-1" data-testid={`propagation-batch-row-${row.state}`}>
                <div className="flex flex-wrap items-baseline gap-2">
                  <span
                    className={`status-chip ${
                      row.state === "failed"
                        ? "status-red"
                        : row.state === "done"
                          ? "status-green"
                          : row.state === "running"
                            ? "status-info"
                            : "status-not-started"
                    }`}
                  >
                    {stateLabel(row.state)}
                  </span>
                  <strong>{row.industry_name ?? row.industry_id}</strong>
                </div>
                {/* 이 행이 처리하는 알림 — 어느 산업의 변경이 어떤 관계로 왔는지. */}
                {row.items.some((notice) => notice.relation) && (
                  <p
                    className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
                    data-testid="propagation-batch-notices"
                  >
                    {row.items
                      .filter((notice) => notice.relation)
                      .map((notice) =>
                        t("noticeLine", {
                          origin: notice.origin_industry_name ?? notice.origin_industry_id,
                          relation: notice.relation,
                          depth: notice.depth,
                        }),
                      )
                      .join(" · ")}
                  </p>
                )}
                {row.last_error && (
                  <p
                    className="text-[length:var(--fs-caption)] text-[color:var(--red-fg)]"
                    role="alert"
                    data-testid="propagation-batch-error"
                  >
                    {row.last_error}
                  </p>
                )}
              </li>
            ))}
          </ul>
          <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
            {t("costCeiling", {
              estimated: current.estimated_llm_calls,
              cap: current.cost_cap_llm_calls,
            })}
          </p>
        </div>
      )}
    </section>
  );
}
