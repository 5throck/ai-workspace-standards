"use client";

// Split from components/stages/SynergyStage.tsx (Wave U-3 decomposition); behavior unchanged.
import { useRouter } from "next/navigation";
import { useAuth } from "../../../lib/auth-client.tsx";
import { canWriteBusiness } from "../../../lib/project-write-access.ts";
import { useState, useCallback, useEffect, useRef } from "react";
import { api } from "../../../lib/api.ts";
import { summarizeGap, type CapabilityGapRow } from "../../../lib/capability-gap.ts";
import { discardAiDrafts, mergeDraftResponse, mergeServerRows, pruneDrafts, type DraftMark } from "../../../lib/capability-gap-necessity-draft.ts";
import type { GapGetResponse, SynergyAnalysis } from "./types.ts";
import type { TabKey } from "./synergyFormat.ts";
import { useTranslations } from "next-intl";

export function useSynergyResult({ analysis, tab, onTab, onBack, onRerun, onRefresh }: {
  analysis: SynergyAnalysis;
  tab: TabKey;
  onTab: (k: TabKey) => void;
  onBack: () => void;
  onRerun: () => void;
  onRefresh: () => void;
}) {const t = useTranslations("stages.s3.useSynergyResult");

  const latest = analysis.versions?.[0] ?? null;
  const p = latest?.payload ?? null;
  const inProgress = analysis.status === "in_progress";
  const analysisDate = latest?.created_at?.slice(0, 10) ?? analysis.created_at.slice(0, 10);
  const router = useRouter();
  const { me } = useAuth();
  const canCurate = canWriteBusiness(me?.role);
  const [advancing, setAdvancing] = useState(false);
  const [advanceError, setAdvanceError] = useState<string | null>(null);

  // ADR-0125 — 연계 시너지 사람 추가 폼.
  const [showLinkageForm, setShowLinkageForm] = useState(false);
  const [linkageForm, setLinkageForm] = useState({ area: "", synergyType: "", rationale: "", opportunity: "", risk: "" });
  const [linkageSaving, setLinkageSaving] = useState(false);
  const [linkageError, setLinkageError] = useState<string | null>(null);

  async function addLinkageItem() {
    if (linkageSaving || !linkageForm.area.trim() || !linkageForm.synergyType.trim() || !linkageForm.rationale.trim()) return;
    setLinkageSaving(true); setLinkageError(null);
    try {
      await api.post(`/api/synergy/analyses/${encodeURIComponent(analysis.id)}/linkage-items`, {
        area: linkageForm.area.trim(), synergyType: linkageForm.synergyType.trim(), rationale: linkageForm.rationale.trim(),
        opportunity: linkageForm.opportunity.trim() || undefined, risk: linkageForm.risk.trim() || undefined,
      });
      setLinkageForm({ area: "", synergyType: "", rationale: "", opportunity: "", risk: "" });
      setShowLinkageForm(false);
      onRefresh();
    } catch (err) {
      setLinkageError(err instanceof Error ? err.message : t("failedToAddTheArea"));
    } finally {
      setLinkageSaving(false);
    }
  }

  // ADR-0125 — 우선 시너지 영역 판정/사유 사람 편집 + 새 영역 추가.
  const [editingArea, setEditingArea] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ verdict: "Short List", reason: "" });
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [showShortlistForm, setShowShortlistForm] = useState(false);
  const [shortlistForm, setShortlistForm] = useState({ area: "", verdict: "Short List", reason: "" });

  async function saveShortlistItem(area: string, verdict: string, reason: string) {
    if (editSaving || !reason.trim()) return;
    setEditSaving(true); setEditError(null);
    try {
      await api.put(`/api/synergy/analyses/${encodeURIComponent(analysis.id)}/shortlist-items`, { area, verdict, reason: reason.trim() });
      setEditingArea(null);
      setShowShortlistForm(false);
      setShortlistForm({ area: "", verdict: "Short List", reason: "" });
      onRefresh();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : t("failedToSaveTheJudgement"));
    } finally {
      setEditSaving(false);
    }
  }

  // S3 우선 시너지 영역 -> S4 route-decision handoff: mark the linked opportunity
  // "selected" and hand the synergy rationale to /route-decision as a
  // pre-fill starting point (editable, not locked).
  const opportunityId = p?.opportunity?.id ?? analysis.opportunity_id ?? null;

  // 시너지 점수 사람 확정 (경계 #2) — 파이프라인 권고를 사람이 직접 수정·확정/
  // 철회한다. 편집기는 접혀 있지 않고 항상 보인다 — 확정이 안 보이면 하지 않은
  // 것과 같다(2026-09-14 사용자 리포트). 확정 전 권고는 S4 트랙 어드바이저에서
  // 투표에 쓰이지 않는다(중립 정보).
  const [synState, setSynState] = useState<{ synergyScore: number | null; synergyRationale: string | null; confirmed: boolean; confirmedAt: string | null; confirmedBy: string | null } | null>(null);
  const [confirmForm, setConfirmForm] = useState({ score: "", rationale: "" });
  const [confirmSaving, setConfirmSaving] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const refreshSynState = useCallback(async () => {
    if (!opportunityId) return;
    try {
      const r = await api.get<{ synergyScore: number | null; synergyRationale: string | null; confirmed: boolean; confirmedAt: string | null; confirmedBy: string | null }>(`/api/opportunities/${encodeURIComponent(opportunityId)}/synergy-confirm`);
      setSynState(r.data);
    } catch { /* 기회 조회 실패 — 권고 표시로 폴백 */ }
  }, [opportunityId]);

  useEffect(() => { void refreshSynState(); setConfirmError(null); }, [refreshSynState]);
  const [gap, setGap] = useState<GapGetResponse | null>(null);
  const [gapRows, setGapRows] = useState<CapabilityGapRow[]>([]);
  const [gapBusy, setGapBusy] = useState(false);
  const [gapNote, setGapNote] = useState<string | null>(null);
  const [gapError, setGapError] = useState<string | null>(null);
  const [newGapCap, setNewGapCap] = useState("");
  // AI 초안 표식 — 행 id별로 아직 사람이 손대지 않은 초안 필드와 그 근거. 편집·저장 시 해당 필드부터 해제된다.
  const [gapDrafts, setGapDrafts] = useState<Record<string, DraftMark>>({});
  // 보유 판정 확인(AI) — 일괄(빈 칸만 초안으로 채움). 값을 갱신하려면 사람이 직접 수정한다.
  const [holdBusy, setHoldBusy] = useState(false);
  // 같은 그룹의 다른 계열사 프로필도 근거에 포함(기본 끔) / 마지막 확인에서 미판정으로 남은 행의 사유(저장하지 않는 임시 상태).
  const [includeGroup, setIncludeGroup] = useState(false);
  const [holdReasons, setHoldReasons] = useState<Record<string, string>>({});

  // The last register loaded from the server — the base for "unsaved" comparisons and for merging refetches.
  const gapBaseRef = useRef<CapabilityGapRow[]>([]);
  const gapLoadedFor = useRef<string | null>(null);
  // A refetch MERGES with unsaved edits and AI drafts (never overwrites them): see mergeServerRows.
  const loadGap = useCallback(() => {
    if (!opportunityId) return;
    api.get<GapGetResponse>(`/api/opportunities/${encodeURIComponent(opportunityId)}/capability-gap`)
      .then((r) => {
        const base = gapBaseRef.current;
        gapBaseRef.current = r.data.rows;
        setGap(r.data);
        setGapRows((prev) => mergeServerRows(prev, base, r.data.rows));
      })
      .catch(() => { /* keep what is on screen (including unsaved drafts) */ });
  }, [opportunityId]);
  useEffect(() => {
    // Only a DIFFERENT opportunity resets the screen state; the same id re-resolving keeps rows, chips and the note.
    if (opportunityId && gapLoadedFor.current !== null && gapLoadedFor.current !== opportunityId) {
      gapBaseRef.current = []; setGapRows([]); setGapDrafts({}); setGapError(null); setGapNote(null);
    }
    if (opportunityId) gapLoadedFor.current = opportunityId;
    loadGap();
  }, [loadGap, opportunityId]);

  // Marks never outlive their row (after a merge or a delete).
  useEffect(() => { setGapDrafts((d) => (Object.keys(d).length === 0 ? d : pruneDrafts(d, gapRows))); }, [gapRows]);

  const gapDirty = gapRows.length > 0 && (!gap?.stored || JSON.stringify(gapRows) !== JSON.stringify(gap.rows));

  function updateGapRow(idx: number, patch: Partial<CapabilityGapRow>) {
    setGapRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
    clearDraftMarks(gapRows[idx]?.id, Object.keys(patch));
  }
  function clearDraftMarks(id: string | undefined, keys: string[]) {
    if (!id) return;
    setGapDrafts((prev) => {
      const m = prev[id];
      if (!m) return prev;
      const fields = m.fields.filter((f) => !keys.includes(f) && !(f === "necessityScopeNote" && keys.includes("necessity")));
      const { [id]: _drop, ...rest } = prev;
      return fields.length > 0 ? { ...rest, [id]: { ...m, fields } } : rest;
    });
  }
  function updateGapHeld(idx: number, patch: Partial<CapabilityGapRow["held"]>) {
    clearDraftMarks(gapRows[idx]?.id, ["heldStatus"]);
    setGapRows((prev) => prev.map((r, i) => (i === idx ? { ...r, held: { ...r.held, ...patch } } : r)));
  }
  async function persistGap(): Promise<boolean> {
    if (!opportunityId || gapRows.length === 0) return false;
    try {
      const res = await api.put<GapGetResponse>(`/api/opportunities/${encodeURIComponent(opportunityId)}/capability-gap`, { rows: gapRows.map(({ resolution: _s5Owned, ...r }) => r) });
      setGap((prev) => ({
        opportunity: prev?.opportunity ?? { id: opportunityId, name: p?.opportunity?.name ?? "" },
        rows: res.data.rows,
        stored: true,
        sketchCapabilities: prev?.sketchCapabilities ?? [],
        internalAssessmentPending: true,
        internalAssessmentNote: res.data.internalAssessmentNote,
      }));
      gapBaseRef.current = res.data.rows;
      setGapRows(res.data.rows);
      setGapDrafts({});
      return true;
    } catch (err) {
      setGapError(err instanceof Error ? err.message : t("failedToSaveTheRequired"));
      return false;
    }
  }
  /** 저장하지 않은 AI 초안을 버린다 — 표시된 칸만 저장된 값으로 되돌리고, AI가 추가한 미저장 행은 제거한다. */
  function discardDrafts() {
    setGapRows((prev) => discardAiDrafts(prev, gapDrafts, gapBaseRef.current));
    setGapDrafts({});
    setGapNote(null);
  }
  async function saveGap() {
    if (!opportunityId || gapBusy || gapRows.length === 0) return;
    setGapBusy(true); setGapError(null);
    const okSaved = await persistGap();
    if (okSaved) setGapNote(t("theRequiredCapabilityLevelRegister"));
    setGapBusy(false);
  }
  // 표식은 실제로 빈 칸이 채워진 필드에만 단다(사람 값이 있던 칸은 제외).
  function addDraftMarks(drafts: Record<string, DraftMark> | undefined, before: Map<string, CapabilityGapRow>) {
    const marks: Record<string, DraftMark> = {};
    for (const [id, m] of Object.entries(drafts ?? {})) {
      const b = before.get(id);
      const fields = m.fields.filter((f) => {
        if (!b) return true;
        if (f === "requiredLevel") return !b.requiredLevel.trim();
        if (f === "currentLevel") return !b.currentLevel.trim();
        if (f === "heldStatus") return b.held.status === "unevaluated" && !b.held.evidence.trim();
        return !b.necessity;
      });
      if (fields.length > 0) marks[id] = { ...m, fields };
    }
    setGapDrafts((prev) => {
      const next = { ...prev };
      for (const [id, m] of Object.entries(marks)) {
        const old = next[id];
        next[id] = old ? { fields: [...new Set([...old.fields, ...m.fields])], basis: { ...old.basis, ...m.basis }, sources: m.sources ?? old.sources } : m;
      }
      return next;
    });
  }
  async function checkHolding() {
    if (!opportunityId || holdBusy || gapBusy || gapRows.length === 0) return;
    setHoldBusy(true); setGapError(null); setGapNote(null);
    try {
      const res = await api.post<{ rows: CapabilityGapRow[]; note: string; drafts?: Record<string, DraftMark>; unevaluatedReasons?: Record<string, string> }>(`/api/opportunities/${encodeURIComponent(opportunityId)}/capability-gap/holding-check`, { rows: gapRows, includeGroupMembers: includeGroup });
      setHoldReasons(res.data.unevaluatedReasons ?? {});
      const before = new Map(gapRows.map((r) => [r.id, r]));
      setGapRows((prev) => mergeDraftResponse(prev, res.data.rows));
      addDraftMarks(res.data.drafts, before);
      setGapNote(res.data.note);
    } catch (err) { setGapError(err instanceof Error ? err.message : t("heldJudgementCheckFailed")); }
    finally { setHoldBusy(false); }
  }
  async function draftGap() {
    if (!opportunityId || gapBusy) return;
    setGapBusy(true); setGapError(null);
    try {
      // 화면의 현재 행(저장 전 편집 포함)을 그대로 보낸다 — 서버는 DB에 쓰지 않고 초안만
      // 돌려주며, 응답은 빈 칸에만 병합한다(사람이 입력한 값은 덮어쓰지 않음).
      const res = await api.post<{ rows: CapabilityGapRow[]; source: string; note: string; drafts?: Record<string, DraftMark> }>(`/api/opportunities/${encodeURIComponent(opportunityId)}/capability-gap/llm-draft`, { rows: gapRows });
      const before = new Map(gapRows.map((r) => [r.id, r]));
      setGapRows((prev) => mergeDraftResponse(prev, res.data.rows));
      addDraftMarks(res.data.drafts, before);
      setGapNote(res.data.note);
    } catch (err) { setGapError(err instanceof Error ? err.message : t("failedToGenerateLlmDraft")); }
    finally { setGapBusy(false); }
  }
  function addGapRow() {
    const capability = newGapCap.trim();
    if (!capability) return;
    setGapRows((prev) => [
      ...prev,
      { id: `gap-manual-${Date.now().toString(36)}`, capability, source: "manual", requiredNote: "",
        necessity: "", necessityScopeNote: "",
        held: { status: "unevaluated", holders: [], evidence: "" }, resolution: null, note: "",
        requiredLevel: "", currentLevel: "" },
    ]);
    setNewGapCap("");
  }

  // 편집기 프리필 — 점수는 항상 기록값을 따라간다. 근거는 다르다: 미확정
  // 상태의 currentRationale은 파이프라인이 계산 과정을 그대로 서술한 AI
  // 초안("규칙 기반 산출(...) LLM 보정 +3p: ...")이다 — 이걸 입력란에 자동으로
  // 채워두면 사람이 아무것도 고치지 않고 "확정 저장"만 눌러도 그 계산 로그가
  // "사람이 확정한 근거"로 그대로 기록돼버린다(경계 #2 위반처럼 보임, 2026-09-15
  // 사용자 리포트). 이미 사람이 확정해 기록된 근거(synState.confirmed)만
  // 프리필하고, 미확정 권고는 입력란을 비워 사람이 직접 쓰게 한다 — AI 초안은
  // 아래 "AI 초안 근거" 버튼으로 필요할 때만 불러온다.
  const currentScore = synState ? synState.synergyScore : (typeof p?.synergyScore === "number" ? p.synergyScore : null);
  const currentRationale = synState ? synState.synergyRationale : (p?.synergyRationale ?? null);
  useEffect(() => {
    setConfirmForm({
      score: currentScore != null ? String(currentScore) : "",
      rationale: synState?.confirmed ? (currentRationale ?? "") : "",
    });
  }, [currentScore, currentRationale, synState?.confirmed]);

  async function confirmSynergyScore() {
    if (!opportunityId || confirmSaving || confirmForm.score === "") return;
    setConfirmSaving(true); setConfirmError(null);
    try {
      await api.post(`/api/opportunities/${encodeURIComponent(opportunityId)}/synergy-confirm`, {
        score: Number(confirmForm.score),
        rationale: confirmForm.rationale.trim() || undefined,
      });
      await refreshSynState();
      onRefresh();
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : t("failedToConfirmTheScore"));
    } finally {
      setConfirmSaving(false);
    }
  }

  async function retractSynergyScore() {
    if (!opportunityId || confirmSaving) return;
    setConfirmSaving(true); setConfirmError(null);
    try {
      await api.delete(`/api/opportunities/${encodeURIComponent(opportunityId)}/synergy-confirm`);
      await refreshSynState();
      onRefresh();
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : t("failedToWithdrawTheConfirmation"));
    } finally {
      setConfirmSaving(false);
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: advanceToRouteDecision is keyed on the opportunity/advancing guard/router; t only feeds the error text
  const advanceToRouteDecision = useCallback(async () => {
    if (!opportunityId || advancing) return;
    setAdvancing(true);
    setAdvanceError(null);
    try {
      await api.put(`/api/opportunities/${encodeURIComponent(opportunityId)}`, { status: "selected" });
      const rationale = p?.synergyRationale ?? "";
      router.push(`/route-decision?opportunity=${encodeURIComponent(opportunityId)}&rationale=${encodeURIComponent(rationale)}`);
    } catch (err) {
      setAdvanceError(err instanceof Error ? err.message : t("failedToProceedToS4"));
    } finally {
      setAdvancing(false);
    }
  }, [opportunityId, advancing, p?.synergyRationale, router]);
  const gapSummary = summarizeGap(gapRows);
  return { gapSummary, discardDrafts, dismissGapNote: () => setGapNote(null), analysis, analysisDate, latest, synState, onBack, canCurate, inProgress, onRerun, onRefresh, refreshSynState, p, tab, onTab, opportunityId, advanceToRouteDecision, advanceError, confirmError, currentScore, currentRationale, confirmForm, setConfirmForm, confirmSaving, confirmSynergyScore, retractSynergyScore, showLinkageForm, setShowLinkageForm, linkageForm, setLinkageForm, linkageError, setLinkageError, linkageSaving, addLinkageItem, gapRows, gapBusy, draftGap, saveGap, gap, gapNote, gapDrafts, gapDirty, holdBusy, checkHolding, includeGroup, setIncludeGroup, holdReasons, gapError, updateGapHeld, updateGapRow, setGapRows, newGapCap, setNewGapCap, addGapRow, editingArea, editForm, setEditForm, editSaving, setEditingArea, saveShortlistItem, editError, showShortlistForm, setShowShortlistForm, shortlistForm, setShortlistForm };
}

export type SynergyResultState = ReturnType<typeof useSynergyResult>;
