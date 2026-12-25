"use client";

// 파이프라인 상태 위젯 (ADR-0102 §4) — 기회 행/카드에 붙는 작은 배지.
// 상태: 자동 진행 중(running) / 확인 대기(paused, 딥링크 제공) / 완료 / 실패 /
// 중단(kill). 렌더링은 GET /api/opportunities/[id]/pipeline/status 단일 소스.
// 표현은 디자인 가이드의 공용 .status-chip 어휘(icon + text, 색 단독 금지).
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

interface PipelineStatusData {
  pipeline_run_id: string | null;
  status: "none" | "running" | "paused_for_human" | "completed" | "failed" | "killed" | "withdrawn";
  current_stage: string | null;
  paused_reason: string | null;
  deep_link: string | null;
}

/** paused_reason machine key → human-readable check item key. */
function reasonLabel(reason: string, t: (key: string, params?: Record<string, string>) => string): string {
  if (reason.startsWith("gate_decision:"))
    return t("reason.gateDecision", { gate: (reason.split(":")[1] ?? "").toUpperCase() });
  if (reason.startsWith("route_confirmation")) return t("reason.routeConfirmation");
  if (reason.startsWith("case_adoption")) return t("reason.caseAdoption");
  if (reason.startsWith("checklist_approval")) return t("reason.checklistApproval");
  if (reason.startsWith("manual_input")) return t("reason.manualInput");
  if (reason.startsWith("no_automation:")) return t("reason.noAutomation", { stage: reason.split(":")[1] ?? "" });
  if (reason.startsWith("promotion")) return t("reason.promotion");
  return t("reason.check");
}

const STATE_CHIP: Record<PipelineStatusData["status"], { chip: string; icon: string }> = {
  none: { chip: "status-not-started", icon: "·" }, // 실행 이력 없음 — 렌더 전에 null 반환으로 가려짐
  running: { chip: "status-not-started", icon: "▶" },
  paused_for_human: { chip: "status-amber", icon: "⏸" },
  completed: { chip: "status-green", icon: "✓" },
  failed: { chip: "status-red", icon: "!" },
  killed: { chip: "status-not-started", icon: "■" },
  withdrawn: { chip: "status-not-started", icon: "■" },
};

export function PipelineStatus({ opportunityId }: { opportunityId: string }) {
  const tr = useTranslations("components.pipelineStatus");
  const t = (key: string, params?: Record<string, string>) => tr(key, params);
  const [status, setStatus] = useState<PipelineStatusData | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/opportunities/${opportunityId}/pipeline/status`)
      .then((res) => (res.ok ? res.json() : null))
      .then((res) => {
        if (alive && res?.data) setStatus(res.data as PipelineStatusData);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [opportunityId]);

  // 파이프라인 실행 이력이 없으면(status "none" 또는 응답 없음) 아무것도 렌더링하지 않는다
  if (!status || status.status === "none") return null;

  const { chip, icon } = STATE_CHIP[status.status];
  const label =
    status.status === "running"
      ? t("status.running")
      : status.status === "paused_for_human"
        ? t("status.paused", { reason: reasonLabel(status.paused_reason ?? "", t) })
        : status.status === "completed"
          ? t("status.completed")
          : status.status === "killed"
            ? t("status.killed")
            : status.status === "withdrawn"
              ? t("status.withdrawn")
              : t("status.failed");

  const chipNode = (
    <span className={`status-chip ${chip}`}>
      <span aria-hidden="true">{icon}</span> {label}
    </span>
  );

  // 확인 대기 상태에서는 사람이 결정해야 할 화면으로 딥링크한다.
  if (status.status === "paused_for_human" && status.deep_link) {
    return (
      <a href={status.deep_link} className="inline-flex" title={t("linkTitle")}>
        {chipNode}
      </a>
    );
  }
  return chipNode;
}
