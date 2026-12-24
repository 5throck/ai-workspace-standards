"use client";

// 사람 보정 입력 상태 (design 2026-12-12-s1-consistency §5.2·§5.5). 편집 표면은
// 두 개다 — (1) 앵커·가중치·믹스(SizingCorrectionPanel의 첫 폼), (2) 셀별 CAGR과
// 밴드 오버라이드(SizingCorrectionCellEditor, §5.7 조각 2). 둘은 **같은 본문**을
// 만든다: 요청 하나에 모든 변경이 실리고, 서버는 입력만 받아 전체를 재유도한다.
//
// 미리보기와 저장은 **같은 본문**을 두 라우트로 보낸다. 저장 버튼은 미리보기의
// 정합 점검 결과가 비지 않으면 비활성이다(§5.5 규칙 3) — 서버가 422/400으로
// 거부할 요청을 화면이 먼저 막는다(서버 판정이 최종이다).
//
// §5.5 규칙 "미리보기와 저장이 다른 수를 낼 수 없다"의 화면 쪽 집행 두 겹:
//  1. 초안을 고치는 모든 변경자는 미리보기를 버린다(`clearPreview`) — 낡은
//     표를 계속 보여주면 사람이 보지 않은 수를 저장하게 된다.
//  2. 저장은 **미리 본 그 본문**일 때만 열린다(`canSaveCorrection`의 본문 비교).
//     1번을 나중에 누가 빠뜨려도 2번이 막는다 — 불변식이 상태에 붙어 있다.
//
// 단위: 화면은 %(CAGR·밴드), 요청 본문은 소수(0–0.25). 변환은 `buildCorrectionChanges`
// 한 곳에서만 일어나고 1e-6로 접는다(8.1% → 0.081, 부동소수 잔재 없음).
import { useState } from "react";
import { api, ApiError } from "../../../lib/api.ts";
import {
  bandFor,
  segmentsOf,
  type CorrectionPreview,
  type CorrectionRequestChange,
  type SizingMatrix,
} from "../../../lib/market-sizing.ts";
import { useTranslations } from "next-intl";
import { type CellDraftValues, cellKey } from "../../../lib/sizing-correction-cell-draft.ts";

export interface CorrectionDraft {
  anchor: string;
  weights: Record<string, string>;
  mix: Record<string, Record<string, string>>;
  reason: string;
  /** 셀 표면의 초안 — `${region}|${segment}` 키, 화면 % 문자열. */
  cells: CellDraftValues;
}

const emptyCells = (): CellDraftValues => ({ cagr: {}, bandDown: {}, bandUp: {} });

/**
 * 저장 가능 판정 — 순수 함수로 빼서 테스트가 상태 없이 고정한다.
 * `previewedBody === body`가 §5.5의 "미리 본 그대로" 조건이다: 초안을 고치면
 * 본문이 달라지므로 미리보기가 낡은 것이고, 저장은 열리지 않는다.
 */
export function canSaveCorrection(input: {
  ready: boolean;
  reason: string;
  changeCount: number;
  preview: CorrectionPreview | null;
  previewedBody: string | null;
  body: string;
}): boolean {
  return (
    input.ready &&
    input.reason.trim().length > 0 &&
    input.changeCount > 0 &&
    input.preview !== null &&
    input.preview.consistency.length === 0 &&
    input.previewedBody === input.body
  );
}

/** 화면 문자열 → 수(빈 문자열·비유한 값은 `null` = 변경 없음). 가중치·믹스·앵커는 단위 그대로. */
const toNumber = (raw: string | undefined): number | null => {
  if (raw === undefined || raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 1e6) / 1e6;
};

/** 화면 % 문자열 → 저장 단위(성장률 소수). 8.1% → 0.081 — 1e-6로 접어 부동소수 잔재를 남기지 않는다. */
const toFraction = (raw: string | undefined): number | null => {
  const n = toNumber(raw);
  return n === null ? null : Math.round((n / 100) * 1e6) / 1e6;
};

const sameFraction = (a: number, b: number): boolean => Math.abs(a - b) < 5e-7;

/**
 * 사람이 실제로 바꾼 값만 보낸다 — 바꾸지 않은 입력은 `changes`에 실리지 않는다.
 * 순수 함수다(상태 없음): 미리보기와 저장이 같은 본문을 만들고, 테스트가 % 변환과
 * "바뀐 칸만" 규칙을 실행 없이 고정한다.
 *
 * 오버라이드 제거(design §10.8, DEC-20261214-02): 초안에 제거가 서 있고 **그 셀에
 * 저장된 오버라이드가 있을 때만** `band_remove`를 보낸다. 오버라이드가 없는 칸의
 * 제거 표식은 실리지 않는다 — 서버가 400으로 거부할 요청을 화면이 만들지 않는다.
 * 제거가 서면 그 칸의 경계 입력은 보내지 않는다(한 칸에 두 결정을 섞지 않는다 —
 * 서버도 같은 칸의 set+remove를 400으로 거부한다).
 */
export function buildCorrectionChanges(matrix: SizingMatrix, d: CorrectionDraft): CorrectionRequestChange[] {
  const changes: CorrectionRequestChange[] = [];
  const anchor = toNumber(d.anchor);
  if (anchor !== null && !sameFraction(anchor, matrix.anchor.total)) {
    changes.push({ kind: "anchor", to: anchor });
  }
  const segs = segmentsOf(matrix);
  for (const r of matrix.regions) {
    const weight = toNumber(d.weights[r.code]);
    if (weight !== null && !sameFraction(weight, r.weight)) {
      changes.push({ kind: "weight", region: r.code, to: weight });
    }
    for (const s of segs) {
      const key = cellKey(r.code, s.code);
      const mix = toNumber(d.mix[r.code]?.[s.code]);
      const currentMix = r.mix?.[s.code] ?? 0;
      if (mix !== null && !sameFraction(mix, currentMix)) {
        changes.push({ kind: "mix", region: r.code, segment: s.code, to: mix });
      }
      // 셀 CAGR — 요청 값이 저장 값과 다를 때만.
      const cagr = toFraction(d.cells.cagr[key]);
      const currentCagr = matrix.cagrBase?.[r.code]?.[s.code] ?? 0;
      if (cagr !== null && !sameFraction(cagr, currentCagr)) {
        changes.push({ kind: "cagr", region: r.code, segment: s.code, to: cagr });
      }
      // 밴드 — 제거가 서면 제거 하나, 아니면 **두 경계가 다 있을 때만** set.
      if (d.cells.bandRemove?.[key] === true && matrix.bandOverrides?.[key]) {
        changes.push({ kind: "band_remove", region: r.code, segment: s.code });
        continue;
      }
      const down = toFraction(d.cells.bandDown[key]);
      const up = toFraction(d.cells.bandUp[key]);
      if (down !== null && up !== null) {
        const band = bandFor(matrix, r.code, s.code);
        if (!sameFraction(down, band.down) || !sameFraction(up, band.up)) {
          changes.push({ kind: "band", region: r.code, segment: s.code, down, up });
        }
      }
    }
  }
  return changes;
}

/** 밴드 거부 위반 한 건을 화면 문장으로 — 숫자는 %로 보이고 문구는 카탈로그가 만든다. */
function bandViolationText(
  v: { code?: string; region?: string; segment?: string; down?: number; up?: number; base?: number; detail?: string },
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  if ((v.code === "BAND_RANGE" || v.code === "BAND_ORDER") && v.region && v.segment) {
    const values = {
      region: v.region,
      segment: v.segment,
      down: Math.round((v.down ?? 0) * 10000) / 100,
      up: Math.round((v.up ?? 0) * 10000) / 100,
      base: Math.round((v.base ?? 0) * 10000) / 100,
    };
    return t(v.code === "BAND_RANGE" ? "bandViolationRange" : "bandViolationOrder", values);
  }
  return `${v.code ?? ""} ${v.detail ?? ""}`.trim();
}

export function useSizingCorrection(props: {
  analysisId: string | null;
  versionNo: number | null;
  matrix: SizingMatrix;
  canCurate: boolean;
}) {
  const t = useTranslations("stages.s1.sizingCorrection");
  const tc = useTranslations("common");
  const { analysisId, versionNo, matrix, canCurate } = props;
  const segs = segmentsOf(matrix);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<CorrectionDraft>({
    anchor: "",
    weights: {},
    mix: {},
    reason: "",
    cells: emptyCells(),
  });
  const [preview, setPreview] = useState<CorrectionPreview | null>(null);
  /** 미리보기를 만든 본문 — 지금 본문과 같을 때만 저장이 열린다(§5.5). */
  const [previewedBody, setPreviewedBody] = useState<string | null>(null);
  const [busy, setBusy] = useState<"preview" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const apiErrorText = (e: unknown): string => {
    if (e instanceof ApiError) {
      const violations = (e.details as { violations?: Array<Record<string, unknown>> } | undefined)?.violations;
      if (Array.isArray(violations) && violations.length) {
        const lines = violations.map((v) => bandViolationText(v, t));
        return `${e.message} ${lines.join(" / ")}`;
      }
      return e.message;
    }
    return e instanceof Error ? e.message : t("requestFailed");
  };

  const changes = buildCorrectionChanges(matrix, draft);
  const ready = Boolean(analysisId) && versionNo !== null && canCurate;
  const requestBody = () => ({
    base_version_no: versionNo as number,
    reason: draft.reason.trim(),
    changes,
  });
  const body = JSON.stringify(requestBody());
  const canSave = canSaveCorrection({
    ready,
    reason: draft.reason,
    changeCount: changes.length,
    preview,
    previewedBody,
    body,
  });

  /** 초안 변경 — 미리보기는 이 초안에서 나온 것이 아니므로 버린다. */
  function clearPreview() {
    setPreview(null);
    setPreviewedBody(null);
  }

  const setAnchor = (value: string) => {
    clearPreview();
    setDraft((d) => ({ ...d, anchor: value }));
  };
  const setReason = (value: string) => {
    clearPreview();
    setDraft((d) => ({ ...d, reason: value }));
  };
  const setWeight = (code: string, value: string) => {
    clearPreview();
    setDraft((d) => ({ ...d, weights: { ...d.weights, [code]: value } }));
  };
  const setMix = (code: string, seg: string, value: string) => {
    clearPreview();
    setDraft((d) => ({ ...d, mix: { ...d.mix, [code]: { ...(d.mix[code] ?? {}), [seg]: value } } }));
  };
  const setCellField = (field: keyof CellDraftValues, key: string, value: string) => {
    clearPreview();
    setDraft((d) => ({ ...d, cells: { ...d.cells, [field]: { ...d.cells[field], [key]: value } } }));
  };
  const setCagr = (key: string, value: string) => setCellField("cagr", key, value);
  const setBandDown = (key: string, value: string) => setCellField("bandDown", key, value);
  const setBandUp = (key: string, value: string) => setCellField("bandUp", key, value);
  /**
   * 오버라이드 제거 표식 (design §10.8, DEC-20261214-02). 제거를 세우면 그 칸의
   * 경계 입력을 지운다 — "값을 넣으면서 제거"는 한 칸에 두 결정이고, 그런 요청은
   * 서버가 400으로 거부한다(화면이 그 요청을 만들지 않는다).
   */
  const setBandRemove = (key: string, remove: boolean) => {
    clearPreview();
    setDraft((d) => {
      const bandRemove = { ...(d.cells.bandRemove ?? {}) };
      if (remove) bandRemove[key] = true;
      else delete bandRemove[key];
      if (!remove) return { ...d, cells: { ...d.cells, bandRemove } };
      const bandDown = { ...d.cells.bandDown };
      const bandUp = { ...d.cells.bandUp };
      delete bandDown[key];
      delete bandUp[key];
      return { ...d, cells: { ...d.cells, bandDown, bandUp, bandRemove } };
    });
  };

  async function runPreview() {
    // 재진입 금지 — 두 번 눌러 두 요청이 서로의 상태를 덮어쓰지 않게 한다.
    if (busy || !ready) return;
    setBusy("preview");
    setError(null);
    const sent = requestBody();
    try {
      const res = await api.post<CorrectionPreview>(
        `/api/market-overview/analyses/${encodeURIComponent(analysisId as string)}/corrections/preview`,
        sent,
      );
      setPreview(res.data);
      setPreviewedBody(JSON.stringify(sent));
    } catch (e) {
      setError(apiErrorText(e));
      clearPreview();
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    // 저장은 미리 본 본문일 때만(§5.5) — 그리고 재진입도 막는다.
    if (busy || !canSave) return;
    setBusy("save");
    setError(null);
    try {
      await api.post<{ version_no: number }>(
        `/api/market-overview/analyses/${encodeURIComponent(analysisId as string)}/corrections`,
        requestBody(),
      );
      // 저장된 버전은 분석 화면의 별도 조회(MarketReport의 analyses GET)가 그리므로,
      // 형제 폼(CompetitiveInputForm)과 같은 방식으로 화면을 다시 읽는다 — 방금 저장한
      // 버전이 곧 "최신 버전"이고 보정 입력의 base_version_no도 그 값이어야 한다.
      window.location.reload();
    } catch (e) {
      setError(apiErrorText(e));
    } finally {
      setBusy(null);
    }
  }

  return {
    t,
    tc,
    open,
    setOpen,
    draft,
    setAnchor,
    setReason,
    setWeight,
    setMix,
    setCagr,
    setBandDown,
    setBandUp,
    setBandRemove,
    preview,
    busy,
    error,
    changes,
    ready,
    canSave,
    runPreview,
    save,
    segs,
  };
}

export type SizingCorrectionState = ReturnType<typeof useSizingCorrection>;
