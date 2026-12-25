"use client";

// 가치사슬 전파 패널 (design 2026-12-12-s1-consistency-design §6.3, 결정 5 조각 1 ②).
//
// A 산업의 보정·재분석이 B 산업의 숫자와 관련된다는 사실을 B의 소유자에게 알린다.
// **A의 보정은 B의 저장 버전을 다시 쓰지 않는다** — 여기서 하는 일은 보여주기와
// 두 가지 사람 행동뿐이다:
//   - 반영: 기존 `/rerun`(+ `propagation_item_id`)으로 재분석을 시작한다(자동 아님),
//   - 무시: 사유를 적어야 닫힌다(사유 없는 무시는 서버가 400으로 거절한다).
// 방향: 원점이 B의 고객이면 "반영 필요"(노란 칩), 공급자면 "참고"(회색 칩 — 흐르는
// 수치가 없는 안내). 참고 항목에도 **무시는 있다**: 서버는 열린 항목이면 방향과 무관하게
// 닫으므로, 무시를 반영 필요 쪽에만 붙이면 참고 알림은 영영 닫히지 않는다(재분석 버튼만
// 방향에 따라 다르다).
// 상태: `open`(열림) / `rerun_started`(재분석 중, `last_error`가 있으면 실패) /
// `done`(반영됨) / `dismissed`(무시됨). 마지막 둘은 살아 있는 목록에서 빠지되 사라지지는
// 않는다 — 접힌 "정리된 알림" 안에 남아 상태를 볼 수 있다(설계: 상태가 보여야 한다).
// 문구는 전부 카탈로그가 소유한다(`stages.s1.propagationPanel`).
import { useEffect, useState } from "react";
import { api } from "../../../lib/api.ts";
import { formatPct } from "../../../lib/format.ts";
import { useTranslations } from "next-intl";
import type { PropagationCounts, PropagationItem, PropagationPairView, PropagationSummaryView } from "./types.ts";

export type { PropagationCounts, PropagationItem, PropagationPairView, PropagationSummaryView };

const fmt = (v: number | string | null | undefined, digits = 2): string =>
  typeof v === "number" ? v.toFixed(digits) : "—";

/** A CAGR pair — the unit rides on the last number only ("4.00 → 6.00%").
 *  Percentages (not fractions) here: the builder already scaled them, and precision
 *  is the project standard (lib/format.ts PCT_DECIMALS). */
const pctPairText = (p: PropagationPairView | undefined): string =>
  `${formatPct(p?.from ?? null, { unit: "percent", suffix: "" })} → ${formatPct(p?.to ?? null, { unit: "percent" })}`;

/** 목록 행의 칩 — 순수 표시 컴포넌트(테스트가 두 로케일로 렌더한다).
 *  도구 설명은 대표 항목의 숫자까지 말한다(설계 §6.3: `A 산업 보정(깊이 1) — 앵커 12.00 →
 *  12.40B, CAGR 6.1 → 7.0%`). 숫자가 하나라도 없으면 일반 문구로 돌아간다 — 지어내지 않는다. */
export function PropagationChip({ counts }: { counts?: PropagationCounts | null }) {
  const t = useTranslations("stages.s1.industryTable");
  if (!counts || counts.open <= 0) return null;
  if (counts.needs_action > 0) {
    const top = counts.top ?? null;
    const numbers =
      top && top.anchor_from != null && top.anchor_to != null && top.cagr_from != null && top.cagr_to != null
        ? t("propagationNeededTitleNumbers", {
            origin: top.origin_name ?? "—",
            depth: top.depth,
            anchorFrom: fmt(top.anchor_from),
            anchorTo: fmt(top.anchor_to),
            cagrFrom: formatPct(top.cagr_from, { unit: "percent", suffix: "" }),
            cagrTo: formatPct(top.cagr_to, { unit: "percent", suffix: "" }),
          })
        : null;
    return (
      <span
        className="status-chip status-amber"
        data-testid="propagation-chip"
        title={numbers ?? t("propagationNeededTitle")}
      >
        {t("propagationNeeded")}
        {counts.needs_action > 1 ? ` ${counts.needs_action}` : ""}
      </span>
    );
  }
  return (
    <span
      className="status-chip status-not-started"
      data-testid="propagation-chip-reference"
      title={t("propagationReferenceTitle")}
    >
      {t("propagationReference")}
    </span>
  );
}

const pairText = (p: PropagationPairView | undefined, digits = 2): string =>
  `${fmt(p?.from ?? null, digits)} → ${fmt(p?.to ?? null, digits)}`;

const sameOrigin = (item: PropagationItem): boolean =>
  !item.changed_industry_id || item.changed_industry_id === item.root_industry_id;

/**
 * 순수 패널 — 데이터와 콜백만 받는다(렌더 테스트가 이 컴포넌트를 쓴다).
 * 컨테이너(`PropagationPanel`)가 서버 호출과 로컬 상태를 맡는다.
 */
export function PropagationPanelView({
  items,
  canAct,
  busyId,
  error,
  dismissCandidate,
  dismissReason,
  onStartDismiss,
  onCancelDismiss,
  onReasonChange,
  onRerun,
  onDismiss,
  title,
  actionNeededLabel,
  referenceLabel,
  rerunLabel,
  dismissLabel,
  confirmDismissLabel,
  cancelLabel,
  reasonLabel,
  reasonPlaceholder,
  anchorLabel,
  bottomUpLabel,
  weightedLabel,
  stateOpenLabel,
  stateRerunStartedLabel,
  stateFailedLabel,
  stateDoneLabel,
  stateDismissedLabel,
  closedHeading,
  originTrace,
  gapEstimate,
}: {
  items: PropagationItem[];
  canAct: boolean;
  busyId: string | null;
  error: string | null;
  dismissCandidate: string | null;
  dismissReason: string;
  onStartDismiss: (id: string) => void;
  onCancelDismiss: () => void;
  onReasonChange: (value: string) => void;
  onRerun: (id: string) => void;
  onDismiss: (id: string) => void;
  title: string;
  actionNeededLabel: string;
  referenceLabel: string;
  rerunLabel: string;
  dismissLabel: string;
  confirmDismissLabel: string;
  cancelLabel: string;
  reasonLabel: string;
  reasonPlaceholder: string;
  anchorLabel: string;
  bottomUpLabel: string;
  weightedLabel: string;
  stateOpenLabel: string;
  stateRerunStartedLabel: string;
  stateFailedLabel: string;
  stateDoneLabel: string;
  stateDismissedLabel: string;
  /** 접힌 "정리된 알림" 제목 — 건수를 받아 문장을 만든다(카탈로그 ICU). */
  closedHeading: (count: number) => string;
  /** 사슬 항목에서 원점을 따로 밝히는 문장(원점 이름). */
  originTrace: (originName: string) => string;
  /** 격차 예측은 추정이라는 표시(§6.3). */
  gapEstimate: string;
}) {
  const live = items.filter((i) => i.state === "open" || i.state === "rerun_started");
  const closed = items.filter((i) => i.state === "done" || i.state === "dismissed");
  if (live.length === 0 && closed.length === 0) return null;

  /** 상태 칩 — 실패는 `rerun_started` + `last_error`다(별도 상태가 아니다). */
  const stateChip = (item: PropagationItem) => {
    const failed = item.state === "rerun_started" && !!item.last_error;
    const label = failed
      ? stateFailedLabel
      : item.state === "open"
        ? stateOpenLabel
        : item.state === "rerun_started"
          ? stateRerunStartedLabel
          : item.state === "done"
            ? stateDoneLabel
            : stateDismissedLabel;
    const tone = failed ? "status-red" : item.state === "open" ? "status-not-started" : "status-info";
    return (
      <span className={`status-chip ${tone}`} data-testid={`propagation-state-${failed ? "failed" : item.state}`}>
        {label}
      </span>
    );
  };

  return (
    <section aria-label={title} className="market-section sizing-step" data-testid="propagation-panel">
      <h3 className="sizing-step-title text-[length:var(--fs-body)]">{title}</h3>
      {error && (
        <p role="alert" className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)]">
          {error}
        </p>
      )}
      <ul className="market-section sizing-note-list" style={{ listStyle: "none", padding: 0 }}>
        {live.map((item) => {
          const actionNeeded = item.kind === "action_needed";
          const open = item.state === "open";
          const changedName = item.changed_industry_name ?? item.changed_industry_id;
          return (
            <li key={item.id} className="py-2" data-testid={`propagation-item-${item.kind}`}>
              <div className="flex flex-wrap items-baseline gap-2">
                <span className={actionNeeded ? "status-chip status-amber" : "status-chip status-not-started"}>
                  {actionNeeded ? actionNeededLabel : referenceLabel}
                </span>
                {stateChip(item)}
                {/* 숫자의 주인을 이름으로 밝힌다 — 사슬(깊이 2) 항목의 앞뒤 값은 원점이
                    아니라 중간 산업의 것이다. */}
                <strong data-testid="propagation-changed">{changedName}</strong>
                <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                  {item.relation} · {item.depth}
                </span>
              </div>
              {!sameOrigin(item) && (
                <p
                  className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
                  data-testid="propagation-origin"
                >
                  {originTrace(item.root_industry_name ?? item.root_industry_id)}
                </p>
              )}
              {item.summary && (
                <p className="text-[length:var(--fs-caption)] tabular-nums" data-testid="propagation-summary">
                  {`${anchorLabel} ${pairText(item.summary.anchor)} · ${bottomUpLabel} ${pctPairText(item.summary.bottomUpCagr)} · ${weightedLabel} ${pctPairText(item.summary.weightedCagr)}`}
                </p>
              )}
              {actionNeeded && (
                <p
                  className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
                  data-testid="propagation-gap-estimate"
                >
                  {gapEstimate}
                </p>
              )}
              {item.last_error && (
                <p className="text-[length:var(--fs-caption)] text-[color:var(--red-fg)]" role="alert">
                  {item.last_error}
                </p>
              )}
              {canAct && open && (
                <div className="flex flex-wrap items-center gap-2 mt-1">
                  {/* 재분석만 방향에 달렸다 — 참고 항목은 흐르는 수치가 없어 권고하지 않는다. */}
                  {actionNeeded && (
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      disabled={busyId !== null}
                      onClick={() => onRerun(item.id)}
                    >
                      {rerunLabel}
                    </button>
                  )}
                  {dismissCandidate === item.id ? (
                    <>
                      <label className="text-[length:var(--fs-caption)]">
                        {reasonLabel}{" "}
                        <input
                          value={dismissReason}
                          onChange={(e) => onReasonChange(e.target.value)}
                          placeholder={reasonPlaceholder}
                          className="sizing-new-input sizing-new-input-sm"
                        />
                      </label>
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        disabled={busyId !== null || dismissReason.trim().length === 0}
                        onClick={() => onDismiss(item.id)}
                      >
                        {confirmDismissLabel}
                      </button>
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        disabled={busyId !== null}
                        onClick={onCancelDismiss}
                      >
                        {cancelLabel}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      disabled={busyId !== null}
                      onClick={() => onStartDismiss(item.id)}
                    >
                      {dismissLabel}
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {closed.length > 0 && (
        <details className="mt-2" data-testid="propagation-closed">
          <summary className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
            {closedHeading(closed.length)}
          </summary>
          <ul className="market-section sizing-note-list" style={{ listStyle: "none", padding: 0 }}>
            {closed.map((item) => (
              <li key={item.id} className="py-1" data-testid={`propagation-closed-${item.state}`}>
                <div className="flex flex-wrap items-baseline gap-2">
                  {stateChip(item)}
                  <strong>{item.changed_industry_name ?? item.changed_industry_id}</strong>
                  <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                    {item.relation} · {item.depth}
                  </span>
                </div>
                {item.dismissed_reason && (
                  <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                    {item.dismissed_reason}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/** 서버 호출 + 로컬 상태 — 리포트에 마운트되는 컨테이너. */
export function PropagationPanel({
  analysisId,
  items,
  canAct,
  onRequestRerun,
}: {
  analysisId: string | null;
  items: PropagationItem[] | null | undefined;
  canAct: boolean;
  onRequestRerun?: (analysisId: string, opts?: { propagationItemId?: string }) => void;
}) {
  const t = useTranslations("stages.s1.propagationPanel");
  const [current, setCurrent] = useState<PropagationItem[]>(items ?? []);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dismissCandidate, setDismissCandidate] = useState<string | null>(null);
  const [dismissReason, setDismissReason] = useState("");

  useEffect(() => {
    setCurrent(items ?? []);
  }, [items]);

  function rerun(id: string) {
    if (!analysisId) return;
    // Every single-analysis rerun goes through the shared modal (geography step
    // included), carrying the propagation item id into the submit payload. The
    // server marks the item rerun_started; refreshOverview() after submit updates it.
    setError(null);
    onRequestRerun?.(analysisId, { propagationItemId: id });
  }

  async function dismiss(id: string) {
    const reason = dismissReason.trim();
    if (!reason) return;
    setBusyId(id);
    setError(null);
    try {
      await api.patch(`/api/market-overview/propagation/${encodeURIComponent(id)}`, { reason });
      setCurrent((cur) => cur.map((i) => (i.id === id ? { ...i, state: "dismissed", dismissed_reason: reason } : i)));
      setDismissCandidate(null);
      setDismissReason("");
    } catch (e) {
      setError(e instanceof Error ? e.message : t("requestFailed"));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <PropagationPanelView
      items={current}
      canAct={canAct}
      busyId={busyId}
      error={error}
      dismissCandidate={dismissCandidate}
      dismissReason={dismissReason}
      onStartDismiss={(id) => {
        setDismissCandidate(id);
        setDismissReason("");
      }}
      onCancelDismiss={() => setDismissCandidate(null)}
      onReasonChange={setDismissReason}
      onRerun={rerun}
      onDismiss={(id) => void dismiss(id)}
      title={t("title")}
      actionNeededLabel={t("actionNeeded")}
      referenceLabel={t("reference")}
      rerunLabel={t("rerun")}
      dismissLabel={t("dismiss")}
      confirmDismissLabel={t("confirmDismiss")}
      cancelLabel={t("cancel")}
      reasonLabel={t("reasonLabel")}
      reasonPlaceholder={t("reasonPlaceholder")}
      anchorLabel={t("anchorLabel")}
      bottomUpLabel={t("bottomUpLabel")}
      weightedLabel={t("weightedLabel")}
      stateOpenLabel={t("stateOpen")}
      stateRerunStartedLabel={t("stateRerunStarted")}
      stateFailedLabel={t("stateFailed")}
      stateDoneLabel={t("stateDone")}
      stateDismissedLabel={t("stateDismissed")}
      closedHeading={(count) => t("closedHeading", { count })}
      originTrace={(originName) => t("originTrace", { origin: originName })}
      gapEstimate={t("gapEstimate")}
    />
  );
}
