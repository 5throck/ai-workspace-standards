"use client";

// 사람 보정 패널 (design 2026-12-12-s1-consistency §5.2·§5.5) — 분석 화면의
// 배분 탭에서 열린다. 편집 표면 둘: 앵커·가중치·믹스(이 폼)와 셀별 CAGR·밴드
// 오버라이드(SizingCorrectionCellEditor, §5.7 조각 2). 미리보기는
// SizingCorrectionPreview(순수 표시 계층)가 그린다. 저장은 미리보기의 정합
// 점검이 비었고 **초안이 미리 본 그대로일 때만** 열린다(§5.5 — 초안을 고치면
// 미리보기가 버려지므로 낡은 표를 보고 저장할 수 없다).
import { useSizingCorrection } from "./useSizingCorrection.ts";
// Input hints print percentages at the project standard precision (lib/format.ts PCT_DECIMALS).
import { formatPct } from "../../../lib/format.ts";
import { CorrectionCellEditor } from "./SizingCorrectionCellEditor.tsx";
import { CorrectionPreviewView } from "./SizingCorrectionPreview.tsx";
import type { SizingReportState } from "./useSizingReport.ts";
import { CorrectionUnpinControls } from "./PinningViews.tsx";

export function SizingCorrectionPanel({ ctx }: { ctx: SizingReportState }) {
  const h = useSizingCorrection({
    analysisId: ctx.analysisId,
    versionNo: ctx.versionNo,
    matrix: ctx.matrix,
    canCurate: ctx.canCurate,
  });
  const { t, tc, preview } = h;
  const matrix = ctx.matrix;
  if (!h.ready) return null;

  return (
    <section className="mt-4" aria-label={t("sectionAria")} data-testid="sizing-correction">
      <button type="button" className="btn-ghost" aria-expanded={h.open} onClick={() => h.setOpen(!h.open)}>
        {h.open ? t("closeForm") : t("openForm")}
      </button>
      {h.open && (
        <form
          className="sizing-new-form mt-2"
          aria-label={t("formAria")}
          onSubmit={(e) => {
            e.preventDefault();
            void h.runPreview();
          }}
        >
          <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">{t("intro")}</p>
          <label className="block text-[length:var(--fs-caption)] mb-2">
            <span className="block mb-1">{t("anchorLabel")}</span>
            <input
              type="number"
              step="0.01"
              min="0.01"
              className="sizing-new-input sizing-new-input-sm"
              value={h.draft.anchor}
              placeholder={String(matrix.anchor.total)}
              onChange={(e) => h.setAnchor(e.target.value)}
            />
          </label>

          {matrix.regions.map((r) => (
            <fieldset key={r.code} className="mb-2">
              <legend className="text-[length:var(--fs-caption)]">{r.label}</legend>
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-[length:var(--fs-caption)]">
                  <span className="block mb-1">{t("weightLabel")}</span>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    max="100"
                    className="sizing-new-input sizing-new-input-sm"
                    // 가중치·믹스 입력 힌트 — 표시 정밀도는 lib/format.ts PCT_DECIMALS를 따른다.
                    value={h.draft.weights[r.code] ?? ""}
                    placeholder={formatPct(r.weight, { unit: "percent", suffix: "" })}
                    onChange={(e) => h.setWeight(r.code, e.target.value)}
                  />
                </label>
                {h.segs.map((s) => (
                  <label key={s.code} className="text-[length:var(--fs-caption)]">
                    <span className="block mb-1">
                      {s.label} {t("mixLabel")}
                    </span>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      max="100"
                      className="sizing-new-input sizing-new-input-sm"
                      value={h.draft.mix[r.code]?.[s.code] ?? ""}
                      placeholder={formatPct(r.mix?.[s.code] ?? 0, { unit: "percent", suffix: "" })}
                      onChange={(e) => h.setMix(r.code, s.code, e.target.value)}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          ))}

          <CorrectionCellEditor
            matrix={matrix}
            values={h.draft.cells}
            onChangeCagr={h.setCagr}
            onChangeBandDown={h.setBandDown}
            onChangeBandUp={h.setBandUp}
            onToggleBandRemove={h.setBandRemove}
          />

          <label className="block text-[length:var(--fs-caption)] mb-2">
            <span className="block mb-1">{t("reasonLabel")}</span>
            <textarea
              rows={2}
              className="sizing-new-input w-full"
              value={h.draft.reason}
              placeholder={t("reasonPlaceholder")}
              onChange={(e) => h.setReason(e.target.value)}
            />
          </label>

          {h.changes.length > 0 && (
            <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">
              {t("changeCount", { count: h.changes.length })}
            </p>
          )}
          {h.error && (
            <p role="alert" className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)]">
              {h.error}
            </p>
          )}
          <div className="flex flex-wrap gap-2 mt-1">
            <button type="submit" className="btn-ghost" disabled={h.busy !== null || h.changes.length === 0}>
              {h.busy === "preview" ? tc("loading") : t("previewAction")}
            </button>
          </div>
        </form>
      )}

      <CorrectionUnpinControls analysisId={ctx.analysisId} baseVersionNo={ctx.versionNo} canCurate={ctx.canCurate} />

      {preview && h.open && (
        <section className="mt-4" aria-label={t("previewAria")}>
          <h4 className="text-[length:var(--fs-body)] mb-1">{t("previewTitle")}</h4>
          <CorrectionPreviewView preview={preview} segments={h.segs} />
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <button
              type="button"
              className="btn-primary"
              disabled={!h.canSave || h.busy !== null}
              onClick={() => void h.save()}
            >
              {h.busy === "save" ? tc("saving") : t("saveAction")}
            </button>
            {!h.canSave && (
              <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("saveDisabledHint")}</p>
            )}
          </div>
        </section>
      )}
    </section>
  );
}
