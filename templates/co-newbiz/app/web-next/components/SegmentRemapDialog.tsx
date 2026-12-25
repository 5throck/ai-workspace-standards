"use client";

// SegmentRemapDialog — 세그먼트 축 변경 도구의 화면 (design
// 2026-12-12-s1-consistency §6.4 "세그먼트 변경의 종류별 대응" 분할·병합 행,
// §6.8 지연 조각 ⑥).
//
// 화면이 지키는 것:
//  - **자동 사상은 없다.** 사람이 옛 코드마다 새 코드를 고르거나, "매핑하지 않음"을
//    고른다. 이 화면은 어떤 코드가 어느 코드가 되어야 하는지 제안하지 않는다 —
//    같은 이름이 남아도 뜻이 바뀌었을 수 있고, 기계가 정하면 틀린 수치가 조용히
//    남는다.
//  - **미리보기 없이 적용하지 않는다.** 사람이 사상을 바꾸면 미리보기가 지워지고
//    적용 버튼이 다시 잠긴다(본 숫자가 방금 본 목록과 다를 수 없게).
//  - **버리기는 명시적 체크박스다.** 매핑하지 않은 옛 코드가 있으면 미리보기가
//    그 목록을 보여 주고, 사람이 "버린다"를 체크했을 때만 적용이 열린다.
//  - 매트릭스는 건드리지 않는다는 사실을 화면이 말한다(저장된 참조만 옮긴다).
import { useCallback, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { api } from "../lib/api.ts";

export interface SegmentRemapRow {
  opportunity_id: string;
  opportunity_name: string;
  field: string;
  position: number;
  from: string;
  to: string | null;
  action: "map" | "drop";
}

export interface SegmentRemapUnmappedRow {
  opportunity_id: string;
  opportunity_name: string;
  field: string;
  position: number;
  code: string;
}

export interface SegmentRemapLegacyRow {
  opportunity_id: string;
  opportunity_name: string;
  field: string;
  code: string;
}

export interface SegmentRemapPreview {
  analysis_id: string;
  from: { version_no: number };
  to: { version_no: number };
  rows: SegmentRemapRow[];
  unmapped: SegmentRemapUnmappedRow[];
  unmapped_codes: string[];
  dropped_codes: string[];
  legacy: SegmentRemapLegacyRow[];
  unchanged: number;
  unused_from: string[];
  affected: Array<{ opportunity_id: string; opportunity_name: string; rows: number }>;
  violations: Array<{ opportunity_id: string; code: string }>;
  can_apply: boolean;
  remap_id?: string;
  applied?: { affected_opportunities: number; rows: number };
}

export function SegmentRemapDialog({
  analysisId,
  suggestedFromVersionNo,
  versionOptions,
  toVersionNo,
  staleCodes,
  toAxis,
  onClose,
  onApplied,
}: {
  analysisId: string;
  /** 마지막으로 그 코드들이 유효했던 버전 — 서버의 last_valid_version_no. */
  suggestedFromVersionNo: number | null;
  /** 같은 분석의 완료 버전들(옛 축 후보). */
  versionOptions: Array<{ version_no: number }>;
  toVersionNo: number | null;
  staleCodes: string[];
  toAxis: Array<{ code: string; label: string }>;
  onClose: () => void;
  onApplied: () => void | Promise<void>;
}) {
  const t = useTranslations("components.segmentRemapDialog");
  const [fromVersionNo, setFromVersionNo] = useState<number | "">(suggestedFromVersionNo ?? "");
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [dropUnmapped, setDropUnmapped] = useState(false);
  const [preview, setPreview] = useState<SegmentRemapPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const body = useMemo(() => {
    const pairs = Object.entries(mapping)
      .filter(([, to]) => to !== "")
      .map(([from, to]) => ({ from, to }));
    return {
      from_version_no: fromVersionNo === "" ? null : fromVersionNo,
      to_version_no: toVersionNo,
      mapping: pairs,
      ...(dropUnmapped ? { unmapped_policy: "drop" as const } : {}),
    };
  }, [mapping, fromVersionNo, toVersionNo, dropUnmapped]);

  // 어떤 입력이든 바뀌면 미리보기는 무효다 — 화면이 보여 준 목록과 적용이 쓰는
  // 목록이 달라지면 사람은 자기가 확인하지 않은 변경을 승인하게 된다.
  const invalidate = useCallback(() => {
    setPreview(null);
    setNotice(null);
  }, []);

  async function runPreview() {
    if (fromVersionNo === "" || toVersionNo == null) {
      setError(t("chooseVersion"));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.post<SegmentRemapPreview>(
        `/api/market-overview/analyses/${encodeURIComponent(analysisId)}/segment-remap/preview`,
        body,
      );
      setPreview(res.data);
    } catch (err) {
      setPreview(null);
      setError(rejectionText(err) ?? t("previewFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function runApply() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<SegmentRemapPreview>(
        `/api/market-overview/analyses/${encodeURIComponent(analysisId)}/segment-remap`,
        body,
      );
      setPreview(res.data);
      setNotice(
        t("appliedP1P2", {
          references: res.data.applied?.rows ?? res.data.rows.length,
          opportunities: res.data.applied?.affected_opportunities ?? res.data.affected.length,
        }),
      );
      await onApplied();
    } catch (err) {
      setError(rejectionText(err) ?? t("applyFailed"));
    } finally {
      setBusy(false);
    }
  }

  /** A refusal's machine reason is the useful part (the envelope code is the
   *  generic `invalid_request`); the wording stays in the catalog. */
  function rejectionText(err: unknown): string | null {
    const code = (err as { code?: string }).code;
    const details = (err as { details?: Record<string, unknown> }).details;
    const reason = typeof details?.reason === "string" ? details.reason : null;
    if (reason) return t("failedWithReasonP1", { reason: reason });
    if (code) return t("failedWithCode", { code: code });
    return null;
  }

  const fieldLabel = (field: string): string =>
    field === "target_scope_segment.code" ? t("fieldTargetScope") : t("fieldStepTags");

  return (
    <section
      aria-label={t("title")}
      data-testid="segment-remap-dialog"
      className="border border-[color:var(--border)] rounded p-3 my-2"
    >
      <div className="flex items-start justify-between gap-2 mb-2">
        <h5 className="text-[length:var(--fs-body)] font-semibold">{t("title")}</h5>
        <button type="button" className="btn-ghost btn-sm" onClick={onClose} data-testid="segment-remap-close">
          {t("close")}
        </button>
      </div>
      <p
        className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2"
        data-testid="segment-remap-intro"
      >
        {t("intro")}
      </p>

      <label className="text-[length:var(--fs-caption)] block mb-2" data-testid="segment-remap-from">
        {t("fromVersion")}
        <select
          className="sizing-new-input sizing-new-input-sm ml-1"
          value={fromVersionNo === "" ? "" : String(fromVersionNo)}
          onChange={(e) => {
            setFromVersionNo(e.target.value === "" ? "" : Number(e.target.value));
            invalidate();
          }}
        >
          <option value="">{t("fromVersionPlaceholder")}</option>
          {versionOptions.map((v) => (
            <option key={v.version_no} value={String(v.version_no)}>
              v{v.version_no}
            </option>
          ))}
        </select>
      </label>

      <div className="mb-2" data-testid="segment-remap-mapping">
        <p className="text-[length:var(--fs-caption)] font-semibold mb-1">{t("mappingTitle")}</p>
        {staleCodes.length === 0 ? (
          <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("noStaleCodes")}</p>
        ) : (
          <ul className="space-y-1">
            {staleCodes.map((code) => (
              <li key={code} className="flex flex-wrap items-center gap-2 text-[length:var(--fs-caption)]">
                <code className="mono-num">{code}</code>
                <span aria-hidden="true">→</span>
                <select
                  aria-label={t("mapTo", { code: code })}
                  className="sizing-new-input sizing-new-input-sm"
                  value={mapping[code] ?? ""}
                  onChange={(e) => {
                    setMapping((cur) => ({ ...cur, [code]: e.target.value }));
                    invalidate();
                  }}
                >
                  <option value="">{t("mapNothing")}</option>
                  {toAxis.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.label} ({s.code})
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        )}
      </div>

      <label className="flex items-start gap-1 text-[length:var(--fs-caption)] mb-2" data-testid="segment-remap-drop">
        <input
          type="checkbox"
          checked={dropUnmapped}
          onChange={(e) => {
            setDropUnmapped(e.target.checked);
            invalidate();
          }}
        />{" "}
        <span>{t("dropUnmapped")}</span>
      </label>

      <div className="flex flex-wrap items-center gap-2 mb-2">
        <button
          type="button"
          className="btn-ghost btn-sm"
          disabled={busy}
          onClick={() => void runPreview()}
          data-testid="segment-remap-preview-button"
        >
          {t("preview")}
        </button>
        <button
          type="button"
          className="btn-ghost btn-sm"
          disabled={busy || preview == null || !preview.can_apply}
          onClick={() => void runApply()}
          data-testid="segment-remap-apply"
        >
          {t("apply")}
        </button>
      </div>

      {error && (
        <p role="alert" className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)] mb-1">
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="text-[color:var(--green-fg)] text-[length:var(--fs-caption)] mb-1"
          data-testid="segment-remap-applied"
        >
          {notice}
        </p>
      )}

      {preview && (
        <div data-testid="segment-remap-preview">
          <p className="text-[length:var(--fs-caption)] mb-1" data-testid="segment-remap-summary">
            {t("summaryP1P2P3P4", {
              references: preview.rows.length,
              opportunities: preview.affected.length,
              unchanged: preview.unchanged,
              fromVersion: preview.from.version_no,
            })}
          </p>
          {preview.rows.length > 0 && (
            <table className="text-[length:var(--fs-caption)] w-full mb-2" data-testid="segment-remap-rows">
              <thead>
                <tr>
                  <th scope="col" className="text-left">
                    {t("columnOpportunity")}
                  </th>
                  <th scope="col" className="text-left">
                    {t("columnField")}
                  </th>
                  <th scope="col" className="text-left">
                    {t("columnFrom")}
                  </th>
                  <th scope="col" className="text-left">
                    {t("columnTo")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((row) => (
                  // Key = the stored slot (opportunity + field + position) AND the old
                  // code: one step's tags can carry several stale codes, so the slot
                  // alone is not unique. An index key would re-use a row after a
                  // preview refresh and show the previous mapping's text.
                  <tr key={`${row.opportunity_id}-${row.field}-${row.position}-${row.from}`}>
                    <td>{row.opportunity_name}</td>
                    <td>{fieldLabel(row.field)}</td>
                    <td className="mono-num">{row.from}</td>
                    <td className="mono-num">{row.to ?? t("dropped")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {preview.unmapped_codes.length > 0 && (
            <p
              className="text-[color:var(--amber-fg)] text-[length:var(--fs-caption)] mb-1"
              data-testid="segment-remap-unmapped"
            >
              {t("unmappedP1", { codes: preview.unmapped_codes.join(", ") })}
            </p>
          )}
          {preview.legacy.length > 0 && (
            <p
              className="text-[color:var(--amber-fg)] text-[length:var(--fs-caption)] mb-1"
              data-testid="segment-remap-legacy"
            >
              {t("legacyP1", { codes: preview.legacy.map((l) => l.code).join(", ") })}
            </p>
          )}
          {preview.unused_from.length > 0 && (
            <p
              className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-1"
              data-testid="segment-remap-unused"
            >
              {t("unusedP1", { codes: preview.unused_from.join(", ") })}
            </p>
          )}
          {preview.violations.length > 0 && (
            <p
              className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)] mb-1"
              data-testid="segment-remap-violations"
            >
              {t("violationsP1", { codes: preview.violations.map((v) => v.code).join(", ") })}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
