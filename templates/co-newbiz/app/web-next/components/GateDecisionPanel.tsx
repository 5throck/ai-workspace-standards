"use client";

// GateDecisionPanel — 진행 상태 표시 + 인간 의사결정 기록 (ADR-0094).
// 경계 #2: 에이전트는 진행 출력을 '권고'할 뿐, GO/HOLD/KILL 기록은 사람의 행위다.
// 이 패널은 그 기록 행위의 표준 UI이며 /route-decision·/greenfield·/brownfield에
// 마운트된다. HOLD는 missing_artifacts 없이 기록할 수 없다(soft-pass 방지).
import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../lib/api.ts";
import { reconfirmErrorText } from "../lib/reconfirm-view.ts";
import { useAuth } from "../lib/auth-client.tsx";
import { canWriteBusiness, canWriteProject } from "../lib/project-write-access.ts";
import { GATE_LABEL_KEY } from "../lib/label-keys.ts";
import type { GateMetaId } from "../lib/stage-meta.ts";
import { ReviewBuckets } from "./ReviewBuckets.tsx";
import { PrimaryAction, useToast } from "./ui.tsx";
import { useConfirm } from "./crud.tsx";
import { useModalFocus } from "../lib/use-modal-focus.ts";
import { currentTurn, gateSequenceBlocker, gateState } from "../lib/gate-sequence-view.ts";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { renderMarkers } from "../lib/markers.ts";
import { ConditionsEditor, GateCountersign, KillOverridePanel } from "./GateIntegrity.tsx";
import { LocalizedContentStatus } from "./LocalizedContentStatus.tsx";
import { RequestAllTranslationsButton } from "./RequestAllTranslationsButton.tsx";
import { SeededBadge } from "./SeededBadge.tsx";
import {
  KNOWN_HARD_BLOCKS,
  conditionsPayload,
  integrityErrorList,
  isAwaitingCountersign,
  recordedDecisionOf,
  type ConditionDraft,
} from "../lib/gate-integrity-view.ts";
import { WaccStatusBadge, type WaccStatusLike } from "./WaccStatusBadge.tsx";
import { S1ReferenceBanner, type S1ReferenceData } from "./S1ReferenceBanner.tsx";
import type { S8Staleness } from "../lib/business-case.ts";
import { STALE_TARGET_GO_GATES, staleTargetBlocksGo } from "../lib/s8-stale-target-view.ts";
import { GateAckBlock, GateSnapshotSummary, useGateSnapshot } from "./GateSnapshotAck.tsx";
import {
  ACK_NOT_REACHED_CODE,
  EMPTY_ACK_STATE,
  ackNotReachedKeys,
  ackProblemsFromError,
  buildAckPayload,
  divergenceMode,
  dropAckKeys,
  isDivergenceError,
  mergedDivergenceReason,
  reconcileAckState,
  type AckProblems,
  type AckState,
  type GateSnapshotEnvelope,
} from "../lib/gate-ack-view.ts";

const IC_GATES: readonly string[] = ["entity_ic", "group_ic"];

interface GateLatest {
  gate: string;
  /** EFFECTIVE verdict: an IC GO awaiting its second review is not yet a GO. */
  decision: "go" | "hold" | "kill" | "pending" | null;
  /** What was recorded (use this wherever the recorded decision is shown). */
  recorded_decision?: "go" | "hold" | "kill" | null;
  decision_id?: string;
  decided_by?: string;
  countersign_state?: string | null;
  awaiting_countersign?: boolean;
  rationale: string;
  missing_artifacts: string[] | null;
  /** R2-B item 3 - the typed rationale an IC GO carried despite missing artifacts. */
  gap_override?: { items: string[]; rationale: string } | null;
  /** ADR-0182 §5 — 판단 필요 claims confirmed with this decision. */
  judgement_confirmations?: string[];
  /** ADR-0238 provenance: ledger-owned seeded training-scenario row. */
  seeded?: boolean;
  seeded_run_id?: string | null;
  _localization?: {
    requested?: string | null;
    served?: Record<string, string>;
    fallbacks?: string[];
    stale?: string[];
    provenance?: Record<string, string>;
  };
}
interface GateHistoryRow extends Omit<GateLatest, "decision"> {
  decision: "go" | "hold" | "kill";
  countersign_state?: string | null;
  countersign?: { status: string; by: string | null; at: string | null; conditions: string | null } | null;
  legacy?: boolean;
  snapshot_hash?: string | null;
  acknowledgements?: Array<{ key: string; kind: string; reason: string }>;
  ai_recommended_decision?: string | null;
  divergence_reason?: string | null;
  id: string;
  decided_by: string;
  decided_at: string /** ADR-0182 §5 — needs_judgement claims the human marked as reviewed. */;
  judgement_confirmations?: string[];
}

/** Scroll to a gate decision panel and focus its first field (the "결정 기록" primary of gate stages). */
export function focusGateDecision(gate?: string, attempts = 12): void {
  if (typeof document === "undefined") return;
  const el = document.querySelector<HTMLElement>(gate ? `[data-gate-form~="${gate}"]` : "[data-gate-form]");
  if (!el) {
    if (attempts > 0) window.setTimeout(() => focusGateDecision(gate, attempts - 1), 50);
    return;
  }
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  const field = el.querySelector<HTMLElement>("form select, form input, form textarea");
  (field ?? el).focus({ preventScroll: true });
}

/** The gate stages' Primary Action: jump to (and focus) the decision form, which sits at the end of the page. */
export function GateDecisionJump({
  gate,
  entityType = "project",
  beforeJump,
  inline,
}: {
  gate: string;
  entityType?: "opportunity" | "project";
  beforeJump?: () => void;
  inline?: boolean;
}) {
  const t = useTranslations("components.gateDecision.panel");
  const { me } = useAuth();
  const can = entityType === "project" ? canWriteProject(me?.role) : canWriteBusiness(me?.role);
  return (
    <PrimaryAction
      inline={inline}
      label={t("decisionRecordHuman")}
      onClick={() => {
        beforeJump?.();
        window.setTimeout(() => focusGateDecision(gate), 0);
      }}
      disabled={!can}
      disabledReason={t("recordingDecisionsRequiresTheAnalyst")}
    />
  );
}

/** Warning dialog for an IC GO that lacks artifacts: lists each gap and requires a typed rationale.
    It never blocks the person (boundary #2) - it asks them to own the exception in writing. */
function GapDialog({
  gateLabel,
  gaps,
  onCancel,
  onSubmit,
}: {
  gateLabel: string;
  gaps: string[];
  onCancel: () => void;
  onSubmit: (rationale: string) => void;
}) {
  const t = useTranslations("components.gateDecision.panel");
  const tc = useTranslations("common");
  const [text, setText] = useState("");
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const { panelRef, onKeyDown } = useModalFocus(onCancel);
  const reasonId = useId();
  if (!mounted) return null;
  const blocked = !text.trim();
  return createPortal(
    // biome-ignore lint/a11y/noStaticElementInteractions: modal-backdrop pattern shared with crud.tsx (Esc/Tab handled by useModalFocus)
    <div className="modal-backdrop" role="presentation" onKeyDown={onKeyDown} onClick={onCancel}>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: click only stops propagation to the backdrop; keyboard handled on the backdrop */}
      <div
        ref={panelRef}
        className="modal-panel"
        role="alertdialog"
        aria-modal="true"
        aria-label={t("missingArtifactWarning")}
        style={{ maxWidth: "32rem", width: "100%" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2 style={{ fontSize: "0.95rem" }}>
            {gateLabel} {t("goSomeArtifactsAreMissing")}
          </h2>
        </div>
        <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-2 mb-2">
          {t("youAreRecordingAGo")}
        </p>
        <ul className="sizing-note-list mb-2" aria-label={t("missingItems")}>
          {gaps.map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ul>
        <label className="block text-[length:var(--fs-caption)]">
          <span className="block mb-1">{t("exceptionEvidenceRequired")}</span>
          <textarea
            className="sizing-new-input w-full"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-describedby={blocked ? reasonId : undefined}
          />
        </label>
        {blocked && (
          <p id={reasonId} className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-1 mb-0">
            {t("recordingTheGoUnlocksOnce")}
          </p>
        )}
        <div className="flex justify-end gap-2 mt-4">
          <button type="button" className="btn-ghost btn-sm" onClick={onCancel}>
            {tc("cancel")}
          </button>
          <button type="button" className="btn-danger btn-sm" disabled={blocked} onClick={() => onSubmit(text.trim())}>
            {t("recordGoAnyway")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export interface GateBriefData {
  /** Stored brief record id (gate_brief_record); sent with the decision. */
  brief_id?: string;
  source: "llm" | "synthesis";
  provider: string | null;
  note: string | null;
  manifest: string[];
  gate: string;
  wacc_status?: WaccStatusLike;
  brief: {
    recommendation: "go" | "hold" | "kill" | null;
    confidence: string | null;
    rationale_draft: string;
    key_evidence: string[];
    cautions: string[];
  };
}

/** ADR-0118 gate brief content (proposal only). Shared by the standalone brief and the S8 "AI 판단 지원" section. */
export function GateBriefBody({
  briefData,
  currentGate,
  onApply,
  projectId,
}: {
  briefData: GateBriefData;
  currentGate: string;
  onApply: (text: string) => void;
  projectId?: string;
}) {
  const t = useTranslations("components.gateDecision.panel");
  const tc = useTranslations("common");
  // U1 (design 2026-11-21-s67-completion-visibility § Defect Remediation): the brief-mismatch
  // caption names the OTHER gate through the label catalog — the raw id never renders
  // (GATE_LABEL_KEY via the root translator, the same resolution as labelOf below).
  const tr = useTranslations();
  return (
    <>
      {briefData.gate !== currentGate && (
        <p className="text-[length:var(--fs-caption)] text-[color:var(--amber-fg, var(--accent))] mt-1 mb-0">
          {t("briefGateMismatch", { gate: tr(GATE_LABEL_KEY[briefData.gate] ?? briefData.gate) })}
        </p>
      )}
      <p className="mt-2 mb-1 flex flex-wrap items-center gap-1">
        <span className={`status-chip ${briefData.source === "llm" ? "status-in-progress" : "status-not-started"}`}>
          {briefData.source === "llm"
            ? t("llmProposalP1", { provider: briefData.provider ? ` · ${briefData.provider}` : "" })
            : tc("deterministicFallback")}
        </span>
        {briefData.brief.recommendation && (
          <span
            className={`status-chip ${briefData.brief.recommendation === "go" ? "status-green" : briefData.brief.recommendation === "hold" ? "status-amber" : "status-red"}`}
          >
            {tc("recommendation")} {briefData.brief.recommendation.toUpperCase()}
          </span>
        )}
        {briefData.brief.confidence && (
          <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
            {t("confidence")} {briefData.brief.confidence}
          </span>
        )}
      </p>
      <WaccStatusBadge status={briefData.wacc_status} projectId={projectId} className="mb-1" />
      {briefData.note && (
        <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-1">
          {renderMarkers(briefData.note, tr)}
        </p>
      )}
      {briefData.brief.rationale_draft && (
        <p className="text-[length:var(--fs-caption)] mb-1">
          <span className="font-semibold">{t("evidenceDraft")}</span>{" "}
          {renderMarkers(briefData.brief.rationale_draft, tr)}
        </p>
      )}
      {briefData.brief.key_evidence.length > 0 && (
        <ul className="sizing-note-list mb-1">
          {briefData.brief.key_evidence.map((e, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: evidence strings have no id and the list is static per brief
            <li key={i}>{renderMarkers(e, tr)}</li>
          ))}
        </ul>
      )}
      {briefData.brief.cautions.length > 0 && (
        <p className="text-[length:var(--fs-caption)] text-[color:var(--amber-fg, var(--accent))] mb-1">
          ⚠ {renderMarkers(briefData.brief.cautions.join(" / "), tr)}
        </p>
      )}
      <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-1">
        {tc("proposalArtifactColon")} {briefData.manifest.join(" · ")}
      </p>
      <button
        type="button"
        className="btn-ghost btn-sm"
        onClick={() => onApply(briefData.brief.rationale_draft)}
        disabled={!briefData.brief.rationale_draft}
      >
        {t("reflectedInEvidence")}
      </button>
    </>
  );
}

/** Recorded decision chip; an IC GO awaiting its second review also says so (icon + label, never colour alone). */
function DecisionChip({ row }: { row: GateLatest }) {
  const ti = useTranslations("components.gateIntegrity");
  const rec = recordedDecisionOf(row);
  if (!rec) return null;
  return (
    <>
      <span className={`status-chip ${rec === "go" ? "status-green" : rec === "hold" ? "status-amber" : "status-red"}`}>
        {rec.toUpperCase()}
      </span>
      {isAwaitingCountersign(row) && (
        <span className="status-chip status-amber ml-1" data-testid="awaiting-countersign">
          <span aria-hidden="true">◐</span> {ti("awaiting")}
        </span>
      )}
    </>
  );
}

/**
 * ADR-0202: translate the machine-readable gate-gap tokens that gateGoPrerequisiteGaps
 * (lib/process-flow.ts) emits. `ai_draft_review:<n>` maps to the locale JSON key
 * `components.gateIntegrity.gapAiDraftReview` ({count}); anything else (the existing
 * Korean stage-name gaps) renders raw as before. Local literal: the lib cannot be
 * imported into a client component (it pulls the DB client into the bundle).
 */
const AI_DRAFT_REVIEW_GAP_PREFIX = "ai_draft_review:";

function formatGap(g: string, ti: ReturnType<typeof useTranslations>): string {
  if (!g.startsWith(AI_DRAFT_REVIEW_GAP_PREFIX)) return g;
  const count = Number(g.slice(AI_DRAFT_REVIEW_GAP_PREFIX.length)) || 0;
  return ti("gapAiDraftReview", { count });
}

function condText(raw: string): string {
  try {
    const v = JSON.parse(raw) as unknown;
    if (Array.isArray(v))
      return v
        .map((c) => (typeof c === "string" ? c : ((c as { text?: string })?.text ?? "")))
        .filter(Boolean)
        .join("; ");
  } catch {
    /* plain text */
  }
  return raw;
}

export function GateDecisionPanel({
  opportunityId,
  gates,
  killHint,
  entityType = "opportunity",
  showReview = true,
  nextStage,
  goGaps,
  onRecorded,
  sequence = false,
  hideBrief = false,
  rationalePrefill = null,
  carrierStage,
  s1Reference,
}: {
  opportunityId: string;
  gates: GateMetaId[];
  killHint?: string | null;
  entityType?: "opportunity" | "project";
  /** Optional pre-fetched S1 reference (parent owns the read) — omit to let the panel fetch it. */
  s1Reference?: S1ReferenceData | null;
  /** Default true. Stage screens that already show the 3-stage review above pass false: one review block per gate. */
  showReview?: boolean;
  /** Where to go after a GO is recorded (link in the "recorded" summary). An href starting with "#" focuses that gate panel. */
  nextStage?: { label: string; href: string } | null;
  /** IC gates only: artifacts missing right now. A GO with gaps asks for a typed rationale first (never blocks). */
  goGaps?: string[];
  onRecorded?: (decision: "go" | "hold" | "kill", gate: GateMetaId) => void;
  /** Multi-gate only: gates are ordered committees. Shows a step indicator, defaults the form to the current turn, and opens a later gate only after the earlier ones are GO. */
  sequence?: boolean;
  /** The parent renders the AI brief itself (S8 "AI 판단 지원"): hide the standalone brief block. */
  hideBrief?: boolean;
  /** Parent-driven rationale prefill (proposal only; the person still records). A new nonce applies the text. */
  rationalePrefill?: { text: string; nonce: number } | null;
  /** The stage screen hosting this panel (e.g. "S3"); scopes later unfinished stages out of the embedded review. */
  carrierStage?: string;
}) {
  const tr = useTranslations();
  const t = useTranslations("components.gateDecision.panel");
  const tc = useTranslations("common");
  const ts = useTranslations("components.gateSnapshot");
  const te = useTranslations("errors.rationale");
  const { me } = useAuth();
  const { toast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const [gapAsk, setGapAsk] = useState(false);
  const [recorded, setRecorded] = useState<{
    gate: GateMetaId;
    decision: "go" | "hold" | "kill";
    rationale: string;
    at: string;
    gap: string | null;
  } | null>(null);
  const canRecord = entityType === "project" ? canWriteProject(me?.role) : canWriteBusiness(me?.role);
  const [latest, setLatest] = useState<GateLatest[] | null>(null);
  const [history, setHistory] = useState<GateHistoryRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const formId = `gate-decision-${useId().replace(/:/g, "")}`;
  const seq = sequence && gates.length > 1;
  const gatePicked = useRef(false);
  const turn = seq ? currentTurn(gates, latest) : gates[0];
  const labelOf = (g: string) => tr(GATE_LABEL_KEY[g] ?? g);
  const [form, setForm] = useState<{
    gate: GateMetaId;
    decision: "go" | "hold" | "kill";
    rationale: string;
    missing: string;
    learning: string;
  }>({
    gate: gates[0],
    decision: "go",
    rationale: "",
    missing: "",
    learning: "",
  });
  // ADR-0182 §5 — needs_judgement 항목의 "사람 확인" 체크. ReviewBuckets가
  // 렌더링하고, 여기서 상태를 소유해 결정 기록 POST에 함께 실린다(부속
  // 스냅샷). 2026-10-21(decider)부터 체크는 review_claim_ack 원장에도 즉시
  // 저장된다 — 페이지를 떠나도 검토 작업이 남는다(ADR-0182 §5 addendum).
  const [judgementChecks, setJudgementChecks] = useState<Record<string, boolean>>({});
  const [ackMeta, setAckMeta] = useState<Record<string, { by: string; at: string }>>({});
  const acksPath = `/api/${entityType === "project" ? "projects" : "opportunities"}/${encodeURIComponent(opportunityId)}/review-acks`;
  useEffect(() => {
    let alive = true;
    for (const g of gates) {
      api
        .get<{ acks: Array<{ claim: string; acked: boolean; by: string; at: string }> }>(
          `${acksPath}?gate=${encodeURIComponent(g)}`,
        )
        .then((r) => {
          if (!alive) return;
          setJudgementChecks((m) => {
            const next = { ...m };
            for (const a of r.data.acks) if (a.acked) next[a.claim] = true;
            return next;
          });
          setAckMeta((m) => {
            const next = { ...m };
            for (const a of r.data.acks) if (a.acked) next[a.claim] = { by: a.by, at: a.at };
            return next;
          });
        })
        .catch(() => {
          /* acks are optional review state — the decision flow never depends on them */
        });
    }
    return () => {
      alive = false;
    };
  }, [acksPath, gates]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `t` is a stable translator and `me` is read once per call; the callback must keep its identity per path/toast
  const toggleJudgement = useCallback(
    (claim: string, checked: boolean, gate: string) => {
      setJudgementChecks((m) => ({ ...m, [claim]: checked }));
      if (checked) setAckMeta((m) => ({ ...m, [claim]: { by: me?.userId ?? "", at: new Date().toISOString() } }));
      api
        .post(acksPath, { gate, claim, acked: checked })
        .catch((e) =>
          toast(
            e instanceof Error
              ? t("failedToSaveConfirmationP1", { error: e.message })
              : t("failedToSaveTheConfirmation"),
          ),
        );
    },
    [acksPath, toast],
  );
  // 판단 필요 항목 중 이미 결정과 함께 "사람 확인"으로 기록된 것들 — 버킷은
  // 미확인 항목에만 체크박스를 두고 확인된 항목은 기록 상태를 보여준다.
  const confirmedJudgements = useMemo(() => {
    const out = new Set<string>();
    for (const g of gates) {
      for (const claim of latest?.find((l) => l.gate === g)?.judgement_confirmations ?? []) out.add(claim);
    }
    return out;
  }, [gates, latest]);
  // ADR-0118 — LLM 진행 브리프(제안). 권고·근거 초안만 제공하며 결정 select는
  // 건드리지 않는다. "근거에 반영"은 rationale 프리필일 뿐, 기록은 사람이다.
  const [briefData, setBriefData] = useState<GateBriefData | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  // Acknowledged-GO state: snapshot, entered reasons, server problems. The AI-divergence reason is the rationale field itself (one field).
  const [ackState, setAckState] = useState<AckState>(EMPTY_ACK_STATE);
  const [ackProblems, setAckProblems] = useState<AckProblems | null>(null);
  const [rationaleProblem, setRationaleProblem] = useState<string | null>(null);
  const [staleNotice, setStaleNotice] = useState<string | null>(null);
  const [condDrafts, setCondDrafts] = useState<ConditionDraft[]>([]);
  const ti = useTranslations("components.gateIntegrity");
  const [viewed, setViewed] = useState<{
    id: string;
    data: {
      legacy: boolean;
      snapshot: unknown;
      acknowledgements?: Array<{ key: string; kind: string; reason: string }>;
    } | null;
  } | null>(null);

  // Project-entity carrier (S8+, ADR-0095/0098) records through the project
  // route; the default stays the S1~S7 opportunity route.
  const basePath = `/api/${entityType === "project" ? "projects" : "opportunities"}/${encodeURIComponent(opportunityId)}/gate-decisions`;
  const entityBase = `/api/${entityType === "project" ? "projects" : "opportunities"}/${encodeURIComponent(opportunityId)}`;
  const briefPath = `/api/${entityType === "project" ? "projects" : "opportunities"}/${encodeURIComponent(opportunityId)}/gate-brief`;

  const [s1RefData, setS1RefData] = useState<S1ReferenceData | null>(null);
  // Design 2026-12-15 D-5/D-11: Phase 1 read-only S1 baseline status in the gate panel.
  // Opportunity gates read /s1-reference directly; project gates resolve the source
  // opportunity through the project business-case read first. A parent-supplied value wins.
  useEffect(() => {
    if (s1Reference !== undefined) return;
    let alive = true;
    const load = async () => {
      try {
        let oppId = opportunityId;
        if (entityType === "project") {
          const proj = await api.get<{ source_opportunity_id?: string | null }>(`${entityBase}/business-case`);
          oppId = proj.data.source_opportunity_id ?? "";
          if (!oppId) {
            if (alive) setS1RefData(null);
            return;
          }
        }
        const r = await api.get<S1ReferenceData>(`/api/opportunities/${encodeURIComponent(oppId)}/s1-reference`);
        if (alive) setS1RefData(r.data);
      } catch {
        if (alive) setS1RefData(null);
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, [entityType, opportunityId, entityBase, s1Reference]);
  const effectiveS1Ref = s1Reference !== undefined ? s1Reference : s1RefData;
  const snap = useGateSnapshot(entityBase, form.gate, briefData?.brief_id ?? null, canRecord);
  const snapshot = snap.env?.snapshot ?? null;
  const localizationReadiness = snap.env?.localization_readiness ?? null;
  const localizationRequestTargets = (localizationReadiness?.items ?? [])
    .filter(
      (item) =>
        item.fields.length > 0 && (item.state === "idle" || item.state === "failed" || item.state === "succeeded"),
    )
    .map((item) => ({
      entityType: item.entityType,
      entityId: item.entityId,
      locale: item.locale,
      fields: item.fields,
    }));
  const aiRec = snapshot?.ai?.recommended ?? null;
  const divergence = divergenceMode(aiRec, form.decision);
  // A different gate or entity starts a fresh acknowledgement list.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the gate and entity ids are the reset triggers, not values read in the body
  useEffect(() => {
    setAckState(EMPTY_ACK_STATE);
    setAckProblems(null);
    setStaleNotice(null);
    setRationaleProblem(null);
    setCondDrafts([]);
  }, [form.gate, opportunityId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `t` is a stable translator; reloading on locale-object identity is not wanted
  const load = useCallback(() => {
    api
      .get<{ latest: GateLatest[]; history: GateHistoryRow[] }>(basePath)
      .then((r) => {
        setLatest(r.data.latest);
        setHistory(r.data.history);
      })
      .catch((e) => setError(e instanceof Error ? e.message : t("failedToLoadTheProgress")));
  }, [basePath]);

  useEffect(() => {
    load();
  }, [load]);

  // ADR-0206: the server answers 409 target_not_shortlisted for a GO while the selected/adopted S8 target is off the
  // Short List. The panel reads the server's `staleness` (never recomputes it) only where such a GO gate is offered.
  const staleGateOffered = entityType === "project" && gates.some((g) => STALE_TARGET_GO_GATES.includes(g));
  const [staleness, setStaleness] = useState<S8Staleness | null>(null);
  const loadStaleness = useCallback(() => {
    if (!staleGateOffered) return;
    api
      .get<{ staleness?: S8Staleness }>(`${entityBase}/business-case`)
      .then((r) => setStaleness(r.data.staleness ?? null))
      .catch(() => setStaleness(null)); // additive: the server still refuses the GO, so a failed read only loses the early reason
  }, [staleGateOffered, entityBase]);
  useEffect(() => {
    loadStaleness();
  }, [loadStaleness]);
  const goStaleBlocked = staleTargetBlocksGo(staleness, form.gate);
  // REQ-W10-5 (DEC-20261128-01): round supersession is not an exclusion — the adopted case was
  // archived with its regeneration round — so the GO block names re-adoption, not the Short List.
  // The server's 409 code is target_not_shortlisted for EVERY stale reason; the payload's
  // `staleness.adoption` is what distinguishes them (the UI never recomputes it).
  const goStaleReasonKey =
    staleness?.adoption === "adopted_superseded"
      ? "stages.s8.staleTarget.goBlockedAdoptionSuperseded"
      : "stages.s8.staleTarget.goBlocked";
  // A blocked GO cannot stay the selected decision: fall back to HOLD (the person can still pick KILL).
  useEffect(() => {
    if (goStaleBlocked) setForm((f) => (f.decision === "go" ? { ...f, decision: "hold" } : f));
  }, [goStaleBlocked]);

  // Sequence mode: until the person picks a committee, the form targets the current turn.
  useEffect(() => {
    if (seq && latest && !gatePicked.current)
      setForm((f) => (f.gate === turn ? f : { ...f, gate: turn as GateMetaId }));
  }, [seq, latest, turn]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the entity ids are the reset triggers, not values read in the body
  useEffect(() => {
    setBriefData(null);
    setBriefError(null);
  }, [opportunityId, entityType]);

  const applyBriefRationale = (text: string) => setForm((f) => ({ ...f, rationale: text || f.rationale }));
  const prefillNonce = rationalePrefill?.nonce;
  // biome-ignore lint/correctness/useExhaustiveDependencies: applies once per prefill request (nonce), not on every text/identity change
  useEffect(() => {
    if (rationalePrefill?.text) applyBriefRationale(rationalePrefill.text);
  }, [prefillNonce]);

  async function generateBrief() {
    if (briefLoading) return;
    setBriefLoading(true);
    setBriefError(null);
    try {
      const r = await api.post<GateBriefData>(briefPath, { gate: form.gate });
      setBriefData(r.data);
      setStaleNotice(null);
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : t("failedToGenerateBrief"));
    } finally {
      setBriefLoading(false);
    }
  }

  const killNeedsLearning = form.decision === "kill" && !form.learning.trim();

  const decisionOf = (gate: string): GateLatest | undefined => latest?.find((g) => g.gate === gate);

  const holdNeedsMissing = form.decision === "hold" && !form.missing.split(/[\n,]/).some((x) => x.trim());
  const gateBlocker = seq ? gateSequenceBlocker(gates, form.gate, latest) : null;
  // Owner decision 2026-11-08: the empty-rationale reason is exposed to assistive tech only (sr-only),
  // never as visible text; every other submit reason stays visible.
  const rationaleMissing =
    !saving && !gateBlocker && !(goStaleBlocked && form.decision === "go") && !form.rationale.trim();
  const submitReason = saving
    ? t("recording")
    : gateBlocker
      ? tr("common.gate.lockedReason", {
          blockerGate: tr(GATE_LABEL_KEY[gateBlocker] ?? gateBlocker),
          gate: tr(GATE_LABEL_KEY[form.gate] ?? form.gate),
        })
      : goStaleBlocked && form.decision === "go"
        ? tr(goStaleReasonKey) // INTERIM-WORDING (goBlockedAdoptionSuperseded added by REQ-W10-5)
        : !form.rationale.trim()
          ? t("theDecisionCanBeRecorded")
          : killNeedsLearning
            ? t("aKillRequiresCapturingThe")
            : holdNeedsMissing
              ? t("aHoldRequiresTheList")
              : null;
  const lockedReason = gateBlocker
    ? tr("common.gate.lockedReason", {
        blockerGate: tr(GATE_LABEL_KEY[gateBlocker] ?? gateBlocker),
        gate: tr(GATE_LABEL_KEY[form.gate] ?? form.gate),
      })
    : null;
  const icGo = entityType === "project" && form.decision === "go" && IC_GATES.includes(form.gate);
  const gapsForGo = form.decision === "go" && IC_GATES.includes(form.gate) ? (goGaps ?? []) : [];

  /** Step 1 of the shared flow: confirm (or, for an IC GO with gaps, the warning dialog). Nothing is sent before this. */
  function requestRecord() {
    if (saving || submitReason) return;
    if (gapsForGo.length > 0) {
      setGapAsk(true);
      return;
    }
    const verb = form.decision.toUpperCase();
    const readiness = snap.env?.localization_readiness;
    const missingLocalization = Boolean(readiness && readiness.items.length > 0);
    const localizationNote =
      missingLocalization && readiness
        ? ` ${tc("localeFallback.translationReadinessSummary", {
            entities: readiness.totals.entities,
            fields: readiness.totals.missing_fields,
          })}`
        : "";
    confirm(
      t("recordTheP1P2Decision", { gate: tr(GATE_LABEL_KEY[form.gate] ?? form.gate), decision: verb }),
      () => void record(),
      {
        // ADR-0205 §4 consequence disclosure: HOLD after a recorded Pre-FS GO revokes it (S6 reopens, S7 relocks) — state it before submit.
        body: `${t("evidenceP1TheDecisionIs", { rationale: form.rationale.trim() })}${
          entityType === "opportunity" &&
          form.gate === "pre_fs" &&
          form.decision === "hold" &&
          gateState(latest, "pre_fs") === "go"
            ? ` ${tc("gate.preFsHoldRevokesGo")}`
            : ""
        }${localizationNote}`,
        confirmLabel: tc("record"),
        tone: form.decision === "kill" ? "danger" : "neutral",
      },
    );
  }

  async function record(gapRationale?: string) {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const judgementConfirmations = Object.entries(judgementChecks)
        .filter(([, v]) => v)
        .map(([k]) => k);
      await api.post(basePath, {
        gate: form.gate,
        decision: form.decision,
        rationale: form.rationale.trim(),
        gap_rationale: gapRationale,
        missing_artifacts:
          form.decision === "hold"
            ? form.missing
                .split(/[\n,]/)
                .map((s) => s.trim())
                .filter(Boolean)
            : undefined,
        // ADR-0152: every KILL carries learning capture (the route answers 422 without it).
        learning_capture: form.decision === "kill" ? form.learning.trim() : undefined,
        // ADR-0182 §5: checked 판단 필요 claims ride with the decision.
        judgement_confirmations: judgementConfirmations.length > 0 ? judgementConfirmations : undefined,
        // Conditions ride with an IC GO (the server creates the rows).
        conditions: icGo && conditionsPayload(condDrafts).length > 0 ? conditionsPayload(condDrafts) : undefined,
        // Gate integrity: the snapshot the person reviewed, their acknowledgements and the AI-divergence reason.
        ...(snap.env
          ? {
              snapshot_hash: snap.env.snapshot_hash,
              acknowledgements:
                form.decision === "go" ? buildAckPayload(snap.env.snapshot.required_acks, ackState) : undefined,
              brief_id: briefData?.brief_id ?? snap.env.snapshot.ai?.brief_id,
              divergence_reason: mergedDivergenceReason(aiRec, form.decision, form.rationale),
            }
          : {}),
      });
      // Step 2-4: toast, the form collapses into a "recorded" summary (no resubmission), next-stage prompt.
      setRecorded({
        gate: form.gate,
        decision: form.decision,
        rationale: form.rationale.trim(),
        at: new Date().toISOString(),
        gap: gapRationale ?? null,
      });
      toast(
        t("recordedTheP1P2Decision", {
          gate: tr(GATE_LABEL_KEY[form.gate] ?? form.gate),
          decision: form.decision.toUpperCase(),
        }),
      );
      setForm((f) => ({ ...f, rationale: "", missing: "", learning: "" }));
      setJudgementChecks({});
      setAckState(EMPTY_ACK_STATE);
      setAckProblems(null);
      setRationaleProblem(null);
      setStaleNotice(null);
      setCondDrafts([]);
      void snap.reload();
      load();
      onRecorded?.(form.decision, form.gate);
    } catch (err) {
      handleRecordError(err);
    } finally {
      setSaving(false);
    }
  }

  /** 409 snapshot_stale swaps in the fresh snapshot (entered reasons kept for keys that still exist); 422s land next to their fields. */
  function handleRecordError(err: unknown) {
    if (!(err instanceof ApiError)) {
      setError(err instanceof Error ? err.message : t("failedToRecordTheDecision"));
      return;
    }
    setAckProblems(null);
    setRationaleProblem(null);
    setStaleNotice(null);
    const d = err.details as Record<string, unknown>;
    if (err.code === "snapshot_stale" && d.snapshot && typeof d.snapshot_hash === "string") {
      const fresh: GateSnapshotEnvelope = {
        gate: form.gate,
        snapshot_hash: d.snapshot_hash,
        snapshot: d.snapshot as GateSnapshotEnvelope["snapshot"],
      };
      const r = reconcileAckState(ackState, snap.env?.snapshot.required_acks ?? [], fresh.snapshot.required_acks);
      setAckState(r.state);
      snap.replace(fresh);
      setStaleNotice(ts("staleChanged", { added: r.added.length, dropped: r.dropped.length }));
      setError(null);
      return;
    }
    if (err.code === "ack_required" || (err.code === "rationale_insufficient" && d.field === "acknowledgements")) {
      setAckProblems(ackProblemsFromError(err.code, d));
      setError(err.message);
      return;
    }
    // ADR-0193: the client asked to acknowledge a criterion the server classifies not reached - a stale view. Reload and say so plainly.
    if (err.code === ACK_NOT_REACHED_CODE) {
      const keys = ackNotReachedKeys(d);
      setAckState((s) => dropAckKeys(s, keys));
      void snap.reload();
      setError(ts("ackNotReached", { count: keys.length }));
      return;
    }
    // The divergence reason is the rationale field's text (one merged field): its 422s land on that field.
    if (isDivergenceError(err.code, d)) {
      setRationaleProblem(
        err.code === "rationale_insufficient" && typeof d.reason === "string" ? te(d.reason as never) : err.message,
      );
      setError(null);
      return;
    }
    // ADR-0206: GO refused for a selected/adopted target that left the Short List. Localized text, and a fresh
    // staleness read so the GO option disables right away (HOLD and KILL stay recordable).
    if (err.code === "target_not_shortlisted") {
      // REQ-W10-5: the reason-aware copy — round supersession is named as re-adoption, not exclusion.
      setError(tr(goStaleReasonKey)); // INTERIM-WORDING
      loadStaleness();
      return;
    }
    if ((KNOWN_HARD_BLOCKS as readonly string[]).includes(err.code)) {
      void snap.reload();
      const list = integrityErrorList(err.code, d);
      // The ADR-0193 blocks have catalog text (the lineage one names its repair); the server text stays the fallback for the older ones.
      const text =
        err.code.startsWith("kill_carry_") || err.code === "kill_lineage_missing" || err.code === "kill_enforce_unsafe"
          ? `${ti(`hardBlock.${err.code}.title` as never)} ${ti(`hardBlock.${err.code}.body` as never)}`
          : err.message;
      setError(list.length > 0 ? `${text} (${list.join(", ")})` : text);
      return;
    }
    if (err.code === "reconfirmation_required") {
      setError(reconfirmErrorText(err.message, d, (k) => tr(`components.reconfirm.item.${k}` as never)));
      return;
    }
    if (err.code === "gate_prerequisites_incomplete" && d.awaiting_countersign) {
      void load();
      setError(`${err.message} ${ti("priorAwaiting")}`);
      return;
    }
    if (err.code === "gate_prerequisites_incomplete" && Array.isArray(d.gaps) && d.gaps.length > 0) {
      // Name what is missing, not only that something is (the localized code text alone is generic).
      // ADR-0202: `ai_draft_review:<n>` gap tokens translate via the locale JSON; other gap
      // strings (existing Korean stage names) render raw as before.
      const gaps = (d.gaps as unknown[]).map(String).map((g) => formatGap(g, ti));
      setError(`${err.message} ${gaps.join(" · ")}`);
      return;
    }
    setError(err.message);
  }

  async function viewSnapshot(id: string) {
    if (viewed?.id === id) {
      setViewed(null);
      return;
    }
    try {
      const r = await api.get<{
        legacy: boolean;
        snapshot: unknown;
        acknowledgements?: Array<{ key: string; kind: string; reason: string }>;
      }>(`${basePath}/${encodeURIComponent(id)}/snapshot`);
      setViewed({ id, data: r.data });
    } catch (e) {
      setViewed({ id, data: null });
      setError(e instanceof Error ? e.message : t("failedToLoadTheProgress"));
    }
  }

  /** History cell: legacy label, or acknowledgement count with a way to open the stored snapshot. */
  function snapshotCell(h: GateHistoryRow) {
    return (
      <span className="block">
        {h.legacy ? (
          <span className="status-chip status-not-started">{ts("legacy")}</span>
        ) : (
          <button
            type="button"
            className="btn-ghost btn-sm"
            aria-expanded={viewed?.id === h.id}
            onClick={() => void viewSnapshot(h.id)}
          >
            {ts("viewSnapshot", { count: h.acknowledgements?.length ?? 0 })}
          </button>
        )}
        {h.countersign_state && h.countersign_state !== "not_applicable" && (
          <span className="block" data-testid="history-countersign">
            <span
              className={`status-chip ${h.countersign_state === "countersigned" ? "status-green" : h.countersign_state === "countersign_rejected" ? "status-red" : "status-amber"}`}
            >
              <span aria-hidden="true">
                {h.countersign_state === "countersigned"
                  ? "●"
                  : h.countersign_state === "countersign_rejected"
                    ? "✕"
                    : "◐"}
              </span>{" "}
              {ti(`state.${h.countersign_state}` as never)}
            </span>
            {h.countersign?.status && h.countersign.by && (
              <span className="block">
                {ti("countersign.resultBy", {
                  by: h.countersign.by,
                  date: (h.countersign.at ?? "").slice(0, 10),
                  state: ti(`countersign.choice.${h.countersign.status}` as never),
                })}
              </span>
            )}
            {h.countersign?.conditions && <span className="block">{condText(h.countersign.conditions)}</span>}
          </span>
        )}
        {h.divergence_reason && (
          <span className="block">
            {ts("divergenceRecorded", {
              ai: (h.ai_recommended_decision ?? "").toUpperCase(),
              reason: h.divergence_reason,
            })}
          </span>
        )}
        {viewed?.id === h.id && viewed.data && (
          // biome-ignore lint/a11y/useSemanticElements: inline region inside a table cell; <section> is not phrasing content
          <span className="block" role="region" aria-label={ts("storedSnapshot")}>
            {(viewed.data.acknowledgements ?? []).length === 0 ? (
              ts("noAcks")
            ) : (
              <ul className="sizing-note-list">
                {(viewed.data.acknowledgements ?? []).map((a) => (
                  <li key={a.key}>
                    <strong>{a.key}</strong>: {a.reason}
                  </li>
                ))}
              </ul>
            )}
            <details>
              <summary className="cursor-pointer text-[color:var(--accent)]">{ts("rawSnapshot")}</summary>
              <pre className="whitespace-pre-wrap text-[length:var(--fs-caption)]">
                {JSON.stringify(viewed.data.snapshot, null, 2)}
              </pre>
            </details>
          </span>
        )}
      </span>
    );
  }

  const panelKey = gates.length === 1 ? gates[0] : gates.join(",");
  const nextGate = seq && recorded ? gates[gates.indexOf(recorded.gate) + 1] : undefined;
  // Sequence mode: an entity-level GO keeps the form open (now targeting the next committee) instead of collapsing it.
  const summaryOnly = !!recorded && recorded.decision !== "hold" && !(seq && recorded.decision === "go" && nextGate);
  return (
    <section
      aria-label={tc("decisionMaking")}
      className="market-section sizing-step"
      data-gate-form={panelKey.replace(/,/g, " ")}
      id={`gate-decision-${panelKey.replace(/,/g, "-")}`}
      tabIndex={-1}
    >
      <h3 className="sizing-step-title text-[length:var(--fs-body)]">
        <span className="sizing-step-badge">🚦</span> {t("approvalRecordBoundary")}
      </h3>
      <p className="mb-2 text-[color:var(--muted-fg)] text-[length:var(--fs-caption)]">
        {t("regardlessOfTheAgentRecommendation")}
      </p>
      <S1ReferenceBanner data={effectiveS1Ref} className="mb-2" />
      {killHint && (
        <p className="sizing-note-list mb-2 text-[length:var(--fs-caption)] text-[color:var(--red-fg)]" role="note">
          ⛔ {killHint}
        </p>
      )}
      {seq && (
        <ol
          className="mb-3 flex flex-wrap items-center gap-2 list-none p-0 text-[length:var(--fs-caption)]"
          aria-label={t("icProgressOrder")}
        >
          {gates.map((g, i) => {
            const st = gateState(latest, g);
            const gateRow = decisionOf(g);
            return (
              <li
                key={g}
                className="flex items-center gap-2"
                aria-current={g === turn && st !== "go" ? "step" : undefined}
              >
                {i > 0 && <span aria-hidden="true">→</span>}
                <span className="font-semibold">
                  {"①②③④"[i]} {tr(GATE_LABEL_KEY[g] ?? g)}
                </span>
                {gateRow && isAwaitingCountersign(gateRow) ? (
                  <DecisionChip row={gateRow} />
                ) : (
                  <span
                    className={`status-chip ${st === "go" ? "status-green" : st === "hold" ? "status-amber" : st === "kill" ? "status-red" : "status-not-started"}`}
                  >
                    {st === "pending" ? tr("common.stageStatus.waiting") : st.toUpperCase()}
                  </span>
                )}
                {g === turn && st !== "go" && <span className="text-[color:var(--muted-fg)]">{t("nowDue")}</span>}
              </li>
            );
          })}
        </ol>
      )}
      {gates.length === 1 ? (
        // 진행이 하나뿐이면 표 대신 한 줄 상태로 보여준다 — 바로 아래 기록
        // 폼과 진행/결정/근거 레이블이 겹쳐 보이는 걸 피하기 위함.
        (() => {
          const g = gates[0];
          const d = decisionOf(g);
          return (
            <p className="mb-2 text-[length:var(--fs-caption)] flex flex-wrap items-center gap-1">
              <span className="font-semibold">
                {tr(GATE_LABEL_KEY[g] ?? g)} {t("currentDecision")}
              </span>
              {d ? (
                recordedDecisionOf(d) ? (
                  <DecisionChip row={d} />
                ) : (
                  <span className="status-chip status-not-started">{t("undecided")}</span>
                )
              ) : (
                <span className="status-chip status-not-started">{t("undecided")}</span>
              )}
              {d?.missing_artifacts && d.missing_artifacts.length > 0 && (
                <span
                  className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
                  title={d.missing_artifacts.join(", ")}
                >
                  {t("incomplete")} {d.missing_artifacts.length}
                  {tc("countUnit")}
                </span>
              )}
              {d?.rationale && (
                <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                  — {renderMarkers(d.rationale, tr)}
                  <LocalizedContentStatus localization={d._localization} />
                </span>
              )}
            </p>
          );
        })()
      ) : (
        // biome-ignore lint/a11y/useSemanticElements: keyboard-scroll affordance shared by every table-scroll region
        // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-focusable
        <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
          <table className="data-table" aria-label={t("currentDecisionByStage")}>
            <caption className="sr-only">{t("currentDecisionByStage2")}</caption>
            <thead>
              <tr>
                <th scope="col" className="w-[9rem]">
                  {tc("inProgress")}
                </th>
                <th scope="col" className="w-[7rem]">
                  {tc("decision")}
                </th>
                <th scope="col">{tc("evidence")}</th>
              </tr>
            </thead>
            <tbody>
              {gates.map((g) => {
                const d = decisionOf(g);
                return (
                  <tr key={g}>
                    <td className="font-semibold">{labelOf(g)}</td>
                    <td>
                      {d && recordedDecisionOf(d) ? (
                        <DecisionChip row={d} />
                      ) : (
                        <span className="status-chip status-not-started">{t("undecided2")}</span>
                      )}
                      {d?.missing_artifacts && d.missing_artifacts.length > 0 && (
                        <span
                          className="block text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
                          title={d.missing_artifacts.join(", ")}
                        >
                          {t("incomplete2")} {d.missing_artifacts.length}
                          {tc("countUnit")}
                        </span>
                      )}
                    </td>
                    <td className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      {d?.rationale ? renderMarkers(d.rationale, tr) : "—"}
                      <LocalizedContentStatus localization={d?._localization} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {entityType === "project" &&
        gates.map((g) => {
          const d = decisionOf(g);
          if (!d || !isAwaitingCountersign(d) || !d.decision_id) return null;
          return (
            <div key={`cs-${g}`} data-testid="awaiting-countersign-block">
              <p className="text-[length:var(--fs-caption)] mt-2 mb-0" role="status">
                <span className="status-chip status-amber">
                  <span aria-hidden="true">◐</span> {ti("awaiting")}
                </span>{" "}
                {ti("awaitingNote", { gate: labelOf(g) })}
              </p>
              {canRecord && (
                <GateCountersign
                  projectId={opportunityId}
                  decisionId={d.decision_id}
                  gate={g}
                  gateLabel={labelOf(g)}
                  recordedBy={d.decided_by}
                  onDone={() => {
                    load();
                    void snap.reload();
                    onRecorded?.("go", g as GateMetaId);
                  }}
                />
              )}
            </div>
          );
        })}

      {/* ADR-0153 — 3단계 검토(확인됨 / 확인하지 못함 / 판단 필요). PASS 표시 없음.
          ADR-0182 §5 — 판단 필요 항목에 "사람 확인" 체크(결정 POST에 동봉)와
          결정 폼으로의 이동 링크를 심는다. */}
      {showReview && (
        <ReviewBuckets
          entityType={entityType}
          entityId={opportunityId}
          gates={gates}
          carrierStage={carrierStage}
          variant="expanded"
          judgementChecks={judgementChecks}
          onToggleJudgement={canRecord ? toggleJudgement : undefined}
          ackMeta={ackMeta}
          onDecisionJump={canRecord ? () => focusGateDecision(gates[0]) : undefined}
          confirmedJudgements={confirmedJudgements}
        />
      )}

      {/* ADR-0118 — LLM 진행 브리프(제안): 권고·근거 초안 제공, 기록은 사람 */}
      {canRecord && !hideBrief && (
        // biome-ignore lint/a11y/useSemanticElements: a div group; <fieldset> would add form-control semantics to a read-only brief
        <div
          className="mt-3 border border-[color:var(--border)] rounded-lg px-3 py-2"
          role="group"
          aria-label={t("aiProgressBrief")}
        >
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn-ghost btn-sm"
              disabled={briefLoading}
              onClick={() => void generateBrief()}
            >
              {briefLoading ? tc("creating") : briefData ? tc("regenerate") : t("generateAiBrief")}
            </button>
            <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
              {tr(GATE_LABEL_KEY[form.gate] ?? form.gate)} {t("progressBasisProposalsDoNot")}
            </span>
          </div>
          {briefError && (
            <p role="alert" className="text-[length:var(--fs-caption)] text-[color:var(--red-fg)] mt-1 mb-0">
              {briefError}
            </p>
          )}
          {briefData && (
            <GateBriefBody
              briefData={briefData}
              currentGate={form.gate}
              onApply={applyBriefRationale}
              projectId={entityType === "project" ? opportunityId : undefined}
            />
          )}
          {!briefData && !briefLoading && !briefError && (
            <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-1 mb-0">
              {t("theAiDraftsTheRecommendation")}
            </p>
          )}
        </div>
      )}

      {canRecord && recorded && recorded.decision !== "hold" && !summaryOnly && !!nextGate && (
        <div className="gate-recorded" role="status" aria-label={tc("recordedDecision")}>
          <p className="mb-1">
            <span className="status-chip status-green">
              ● {labelOf(recorded.gate)} {t("goRecorded")}
            </span>
            <span className="ml-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] tabular-nums">
              {recorded.at.slice(0, 16).replace("T", " ")}
            </span>
          </p>
          <p className="text-[length:var(--fs-caption)] mb-1">
            {tc("evidenceColon")} {renderMarkers(recorded.rationale, tr)}
          </p>
          {recorded.gap && (
            <p className="text-[length:var(--fs-caption)] mb-1">
              {tc("missingArtifactExceptionColon")} {recorded.gap}
            </p>
          )}
          <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">
            {t("nextDue")} {labelOf(nextGate ?? "")} {t("recordTheDecisionBelow")}
          </p>
        </div>
      )}
      {canRecord && summaryOnly ? (
        <div className="gate-recorded" role="status" aria-label={tc("recordedDecision")}>
          <p className="mb-1">
            <span className={`status-chip ${recorded.decision === "go" ? "status-green" : "status-red"}`}>
              ● {labelOf(recorded.gate)} {recorded.decision.toUpperCase()} {t("recorded")}
            </span>
            <span className="ml-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] tabular-nums">
              {recorded.at.slice(0, 16).replace("T", " ")}
            </span>
          </p>
          <p className="text-[length:var(--fs-caption)] mb-1">
            {tc("evidenceColon")} {renderMarkers(recorded.rationale, tr)}
          </p>
          {recorded.gap && (
            <p className="text-[length:var(--fs-caption)] mb-1">
              {tc("missingArtifactExceptionColon")} {recorded.gap}
            </p>
          )}
          <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-1">
            {t("theSameDecisionCannotBe")}
          </p>
          {recorded.decision === "go" &&
            nextStage &&
            !nextGate &&
            (nextStage.href.startsWith("#") ? (
              <a
                className="btn-ghost btn-sm"
                href={nextStage.href}
                onClick={(e) => {
                  e.preventDefault();
                  focusGateDecision(nextStage.href.slice(1).replace("gate-decision-", ""));
                }}
              >
                {t("next")} {nextStage.label} →
              </a>
            ) : (
              <Link className="btn-ghost btn-sm" href={nextStage.href}>
                {t("next2")} {nextStage.label} →
              </Link>
            ))}
          {recorded.decision === "kill" && (
            <p className="text-[length:var(--fs-caption)] mb-0">{t("theProjectClosureProcedureContinues")}</p>
          )}
        </div>
      ) : canRecord ? (
        <form
          id={formId}
          className="sizing-new-form"
          aria-label={t("decisionRecord")}
          onSubmit={(e) => {
            e.preventDefault();
            requestRecord();
          }}
        >
          {seq && (
            <p className="mb-2 text-[length:var(--fs-body)]" data-testid="gate-target">
              <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mr-2">
                {t("recordSubject")}
              </span>
              <strong>
                {"①②③④"[gates.indexOf(form.gate)]} {labelOf(form.gate)}
              </strong>
              {form.gate === turn && gateState(latest, form.gate) !== "go" && (
                <span className="ml-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                  {t("nowDue2")}
                </span>
              )}
            </p>
          )}
          {lockedReason && (
            <p className="mb-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]" role="note">
              {lockedReason}
            </p>
          )}
          {goStaleBlocked && (
            <p
              id={`${formId}-go-blocked`}
              className="mb-2 text-[length:var(--fs-caption)] text-[color:var(--amber-fg)]"
              role="note"
              data-testid="go-stale-target-reason"
            >
              <span aria-hidden="true">▲</span> {tr(goStaleReasonKey) /* INTERIM-WORDING (REQ-W10-5) */}
            </p>
          )}
          <div className="flex flex-wrap items-end gap-2">
            {gates.length > 1 && (
              <label className="text-[length:var(--fs-caption)]">
                <span className="block mb-1">{seq ? t("changeToAnotherCommittee") : tc("inProgress")}</span>
                <select
                  value={form.gate}
                  onChange={(e) => {
                    gatePicked.current = true;
                    setForm({ ...form, gate: e.target.value as GateMetaId });
                  }}
                  className="sizing-new-input sizing-new-input-sm"
                >
                  {gates.map((g) => (
                    <option key={g} value={g} disabled={seq && !!gateSequenceBlocker(gates, g, latest)}>
                      {labelOf(g)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="text-[length:var(--fs-caption)]">
              <span className="block mb-1">{tc("decision")}</span>
              <select
                value={form.decision}
                onChange={(e) => setForm({ ...form, decision: e.target.value as "go" | "hold" | "kill" })}
                className="sizing-new-input sizing-new-input-sm"
                aria-describedby={goStaleBlocked ? `${formId}-go-blocked` : undefined}
              >
                <option value="go" disabled={goStaleBlocked}>
                  GO
                </option>
                <option value="hold">HOLD</option>
                <option value="kill">KILL</option>
              </select>
            </label>
            <div className="flex-1 min-w-[14rem]">
              <label htmlFor={`${formId}-rationale`} className="block text-[length:var(--fs-caption)]">
                <span className="block mb-1">
                  {divergence && aiRec
                    ? ts(
                        divergence === "required"
                          ? "rationaleLabelDivergentRequired"
                          : "rationaleLabelDivergentOptional",
                        { ai: aiRec.toUpperCase() },
                      )
                    : tc("evidenceAsterisk")}
                </span>
              </label>
              <input
                id={`${formId}-rationale`}
                value={form.rationale}
                onChange={(e) => {
                  setForm({ ...form, rationale: e.target.value });
                  if (rationaleProblem) setRationaleProblem(null);
                }}
                className="sizing-new-input w-full"
                required
                aria-invalid={rationaleProblem ? true : undefined}
                aria-describedby={rationaleProblem ? `${formId}-rationale-msg` : undefined}
              />
              {rationaleProblem && (
                <p
                  id={`${formId}-rationale-msg`}
                  role="alert"
                  className="text-[length:var(--fs-caption)] text-[color:var(--red-fg)] m-0 mt-1"
                >
                  ✕ {rationaleProblem}
                </p>
              )}
            </div>
          </div>
          {form.decision === "hold" && (
            <label className="block mt-2 text-[length:var(--fs-caption)]">
              <span className="block mb-1">{t("incompleteArtifactsRequiredForHold")}</span>
              <textarea
                value={form.missing}
                onChange={(e) => setForm({ ...form, missing: e.target.value })}
                className="sizing-new-input w-full"
                rows={2}
                placeholder={t("eGScoreCheck")}
              />
            </label>
          )}
          {form.decision === "kill" && (
            <label className="block mt-2 text-[length:var(--fs-caption)]">
              <span className="block mb-1">{t("learningCaptureRequiredForKill")}</span>
              <textarea
                value={form.learning}
                onChange={(e) => setForm({ ...form, learning: e.target.value })}
                className="sizing-new-input w-full"
                rows={2}
                required
              />
            </label>
          )}
          {icGo && <ConditionsEditor gate={form.gate} value={condDrafts} onChange={setCondDrafts} />}
          {snapshot && (
            // biome-ignore lint/a11y/useSemanticElements: a div group; <fieldset> would add form-control semantics and a legend to a read-only summary
            <div className="mt-3" aria-label={ts("summaryHeading")} role="group">
              <h4 className="text-[length:var(--fs-body)] mb-1">{ts("summaryHeading")}</h4>
              <GateSnapshotSummary snapshot={snapshot} gateLabel={labelOf} />
              {localizationReadiness && localizationReadiness.items.length > 0 && (
                <div className="mt-2" data-testid="gate-localization-readiness" role="note">
                  <h5 className="text-[length:var(--fs-caption)] mb-1">{tc("localeFallback.translationReadiness")}</h5>
                  <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] m-0">
                    {tc("localeFallback.translationReadinessSummary", {
                      entities: localizationReadiness.totals.entities,
                      fields: localizationReadiness.totals.missing_fields,
                    })}
                  </p>
                  <ul className="sizing-note-list text-[length:var(--fs-caption)]">
                    {localizationReadiness.locales.map((summary) => (
                      <li key={summary.locale}>
                        {summary.locale.toUpperCase()} —{" "}
                        {tc("localeFallback.translationMissingCount", { count: summary.missing_fields })}
                        {summary.queued > 0 ? ` · ${summary.queued} ${tc("localeFallback.translationQueued")}` : ""}
                        {summary.running > 0
                          ? ` · ${summary.running} ${tc("localeFallback.translationInProgress")}`
                          : ""}
                        {summary.failed > 0 ? ` · ${summary.failed} ${tc("localeFallback.translationFailed")}` : ""}
                      </li>
                    ))}
                  </ul>
                  <details className="text-[length:var(--fs-caption)]">
                    <summary>{tc("localeFallback.translationReadiness")}</summary>
                    <ul className="sizing-note-list">
                      {localizationReadiness.items.map((item) => (
                        <li key={`${item.entityType}:${item.entityId}:${item.locale}`}>
                          {item.label} · {item.locale.toUpperCase()} ·{" "}
                          {item.state === "source_missing"
                            ? tc("localeFallback.translationSourceMissing")
                            : item.state === "queued"
                              ? tc("localeFallback.translationQueued")
                              : item.state === "running"
                                ? tc("localeFallback.translationInProgress")
                                : item.state === "failed"
                                  ? tc("localeFallback.translationFailed")
                                  : tc("localeFallback.translationMissingCount", { count: item.pendingFields })}
                        </li>
                      ))}
                    </ul>
                  </details>
                  {localizationRequestTargets.length > 0 && (
                    <RequestAllTranslationsButton
                      items={localizationRequestTargets}
                      onDone={() => void snap.reload()}
                    />
                  )}
                </div>
              )}
              <GateAckBlock
                snapshot={snapshot}
                state={ackState}
                onChange={setAckState}
                problems={ackProblems}
                decision={form.decision}
                notice={staleNotice}
                projectId={entityType === "project" ? opportunityId : undefined}
                dealId={opportunityId}
                divergence={null}
              />
            </div>
          )}
          {snap.loading && !snapshot && (
            <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-2" role="status">
              {ts("loading")}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2 mt-2">
            <button
              type="submit"
              className="btn-ghost btn-sm"
              disabled={saving || !!submitReason}
              aria-describedby={submitReason ? `${formId}-reason` : undefined}
            >
              {saving ? tc("recording") : tc("decision")}
            </button>
            {submitReason && (
              <span
                id={`${formId}-reason`}
                className={
                  rationaleMissing ? "sr-only" : "text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
                }
              >
                {submitReason}
              </span>
            )}
          </div>
          {recorded && recorded.decision === "hold" && (
            <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-2 mb-0" role="status">
              ● {tr(GATE_LABEL_KEY[recorded.gate] ?? recorded.gate)} {t("holdRecordedAfterCompletingThe")}
            </p>
          )}
        </form>
      ) : (
        <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
          {t("recordingDecisionsRequiresTheAnalyst2")}
        </p>
      )}
      {canRecord && snapshot && snapshot.kill.triggered.length > 0 && (
        <KillOverridePanel
          entityType={entityType}
          entityId={opportunityId}
          triggered={snapshot.kill.triggered}
          canAct={canRecord}
          onChanged={() => void snap.reload()}
        />
      )}
      {confirmDialog}
      {gapAsk && (
        <GapDialog
          gateLabel={tr(GATE_LABEL_KEY[form.gate] ?? form.gate)}
          gaps={gapsForGo}
          onCancel={() => setGapAsk(false)}
          onSubmit={(text) => {
            setGapAsk(false);
            void record(text);
          }}
        />
      )}

      {error && (
        <p role="alert" className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)]">
          {error}
        </p>
      )}

      {history.length > 0 && seq && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[length:var(--fs-caption)] text-[color:var(--accent)]">
            {tc("decisionHistoryOpen")}
            {history.length}
            {t("itemSPerCommittee")}
          </summary>
          {gates.map((g) => {
            const rows = history.filter((h) => h.gate === g);
            return (
              <div key={g} className="mt-2">
                <h4 className="text-[length:var(--fs-body)] mb-1">
                  {labelOf(g)} ({rows.length}
                  {tc("countSuffixParen")}
                </h4>
                {rows.length === 0 ? (
                  <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                    {t("noRecordedDecisions")}
                  </p>
                ) : (
                  // biome-ignore lint/a11y/useSemanticElements: keyboard-scroll affordance shared by every table-scroll region
                  // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-focusable
                  <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
                    <table className="data-table" aria-label={t("p1DecisionHistory", { gate: labelOf(g) })}>
                      <caption className="sr-only">
                        {labelOf(g)} {t("decisionHistory")}
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">{tc("decision")}</th>
                          <th scope="col">{tc("evidence")}</th>
                          <th scope="col">{tc("recordedBy")}</th>
                          <th scope="col">{tc("timestamp")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((h) => (
                          <tr key={h.id}>
                            <td>
                              <span
                                className={`status-chip ${h.decision === "go" ? "status-green" : h.decision === "hold" ? "status-amber" : "status-red"}`}
                              >
                                {h.decision.toUpperCase()}
                              </span>
                            </td>
                            <td className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                              {renderMarkers(h.rationale, tr)}
                              <LocalizedContentStatus localization={h._localization} />
                              {h.gap_override && (
                                <span className="block">
                                  {tc("missingArtifactExceptionColon")} {renderMarkers(h.gap_override.rationale, tr)}{" "}
                                  {t("missing")} {h.gap_override.items.join("; ")})
                                </span>
                              )}
                              {!!h.judgement_confirmations?.length && (
                                <span className="block">
                                  <span className="status-chip status-in-progress">
                                    {t("humanConfirmation")} {h.judgement_confirmations.length}
                                    {tc("countUnit")}
                                  </span>
                                </span>
                              )}
                              {snapshotCell(h)}
                            </td>
                            <td className="text-[length:var(--fs-caption)]">
                              {h.decided_by} {h.seeded && <SeededBadge className="ml-1" />}
                            </td>
                            <td className="text-[length:var(--fs-caption)] tabular-nums">
                              {h.decided_at.slice(0, 10)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </details>
      )}
      {history.length > 0 && !seq && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[length:var(--fs-caption)] text-[color:var(--accent)]">
            {tc("decisionHistoryOpen")}
            {history.length}
            {t("itemS")}
          </summary>
          {/* biome-ignore lint/a11y/useSemanticElements: keyboard-scroll affordance shared by every table-scroll region */}
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-focusable */}
          <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
            <table className="data-table mt-2" aria-label={t("decisionHistory2")}>
              <caption className="sr-only">{t("decisionHistory3")}</caption>
              <thead>
                <tr>
                  <th scope="col">{tc("inProgress")}</th>
                  <th scope="col">{tc("decision")}</th>
                  <th scope="col">{tc("evidence")}</th>
                  <th scope="col">{tc("recordedBy")}</th>
                  <th scope="col">{tc("timestamp")}</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}>
                    <td>{tr(GATE_LABEL_KEY[h.gate] ?? h.gate)}</td>
                    <td>
                      <span
                        className={`status-chip ${h.decision === "go" ? "status-green" : h.decision === "hold" ? "status-amber" : "status-red"}`}
                      >
                        {h.decision.toUpperCase()}
                      </span>
                    </td>
                    <td className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      {renderMarkers(h.rationale, tr)}
                      <LocalizedContentStatus localization={h._localization} />
                      {h.gap_override && (
                        <span className="block">
                          {tc("missingArtifactExceptionColon")} {renderMarkers(h.gap_override.rationale, tr)}{" "}
                          {t("missing2")} {h.gap_override.items.join("; ")})
                        </span>
                      )}
                      {!!h.judgement_confirmations?.length && (
                        <span className="block">
                          <span className="status-chip status-in-progress">
                            {t("humanConfirmation2")} {h.judgement_confirmations.length}
                            {tc("countUnit")}
                          </span>
                        </span>
                      )}
                      {snapshotCell(h)}
                    </td>
                    <td className="text-[length:var(--fs-caption)]">
                      {h.decided_by} {h.seeded && <SeededBadge className="ml-1" />}
                    </td>
                    <td className="text-[length:var(--fs-caption)] tabular-nums">{h.decided_at.slice(0, 10)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
