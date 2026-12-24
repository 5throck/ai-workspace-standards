"use client";

// 셀별 CAGR·밴드 오버라이드 편집 (design 2026-12-12-s1-consistency §5.7 조각 2,
// §4.7). 보정 입력의 두 번째 표면이다 — 앵커·가중치·믹스는 SizingCorrectionPanel의
// 첫 표이고, 여기는 18–36개 칸을 다루므로 가중치 폼과 섞지 않는다(화면 읽기 순서).
//
// 이 컴포넌트는 **입력만** 그린다. 값 검증의 최종 판정은 서버다(§4.7의
// `0 ≤ down ≤ c ≤ up ≤ 0.25`, 거부이지 고정이 아니다) — 미리보기가 그 판정을
// 그대로 보여주고, 위반이 있으면 저장 버튼이 닫힌다(§5.5 규칙 3).
//
// 단위: 화면은 %(CAGR·밴드 모두), 요청 본문은 소수(0–0.25). 변환은
// useSizingCorrection이 한다 — 화면 어디에도 소수 성장률을 보이지 않는다.
import { bandFor, segmentsOf, type SizingMatrix } from "../../../lib/market-sizing.ts";
import { type CellDraftValues, cellKey, pctOf } from "../../../lib/sizing-correction-cell-draft.ts";
import { useTranslations } from "next-intl";

export function CorrectionCellEditor({
  matrix,
  values,
  onChangeCagr,
  onChangeBandDown,
  onChangeBandUp,
  onToggleBandRemove,
}: {
  matrix: SizingMatrix;
  values: CellDraftValues;
  onChangeCagr: (key: string, value: string) => void;
  onChangeBandDown: (key: string, value: string) => void;
  onChangeBandUp: (key: string, value: string) => void;
  /**
   * 오버라이드 제거 (design §10.8, DEC-20261214-02). `remove: true`는 "이 칸을
   * 모델의 밴드로 되돌린다"는 뜻이다. 기본 밴드와 같은 두 경계를 보내는 길은
   * "변경 없음"으로 접히므로 되돌림을 표현할 수 없다 — 그래서 별도 동작이다.
   */
  onToggleBandRemove: (key: string, remove: boolean) => void;
}) {
  const t = useTranslations("stages.s1.sizingCorrection");
  const tc = useTranslations("common");
  const segs = segmentsOf(matrix);
  return (
    <details className="mt-2" data-testid="sizing-correction-cells">
      <summary className="cursor-pointer text-[length:var(--fs-caption)]">{t("cellsEditorTitle")}</summary>
      <p className="mt-1 mb-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("cellsEditorHint")}</p>
      {/* biome-ignore lint/a11y/useSemanticElements: keyboard-scroll affordance shared by every table-scroll region */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-focusable */}
      <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
        <table className="data-table" aria-label={t("cellsEditorTitle")}>
          <caption className="sr-only">{t("cellsEditorCaption")}</caption>
          <thead>
            <tr>
              <th scope="col">{tc("region")}</th>
              <th scope="col">{t("colSegment")}</th>
              <th scope="col">{t("cagrLabel")}</th>
              <th scope="col">{t("bandDownLabel")}</th>
              <th scope="col">{t("bandUpLabel")}</th>
            </tr>
          </thead>
          <tbody>
            {matrix.regions.map((r) =>
              segs.map((s) => {
                const key = cellKey(r.code, s.code);
                const current = matrix.cagrBase?.[r.code]?.[s.code] ?? 0;
                const band = bandFor(matrix, r.code, s.code);
                const isOverride = Boolean(matrix.bandOverrides?.[key]);
                const staged = values.bandRemove?.[key] === true;
                return (
                  <tr key={key}>
                    <td>{r.label}</td>
                    <td>{s.label}</td>
                    <td>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="25"
                        aria-label={`${r.label} ${s.label} ${t("cagrLabel")}`}
                        className="sizing-new-input sizing-new-input-sm"
                        value={values.cagr[key] ?? ""}
                        placeholder={pctOf(current)}
                        onChange={(e) => onChangeCagr(key, e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="25"
                        aria-label={`${r.label} ${s.label} ${t("bandDownLabel")}`}
                        className="sizing-new-input sizing-new-input-sm"
                        value={values.bandDown[key] ?? ""}
                        placeholder={pctOf(band.down)}
                        onChange={(e) => onChangeBandDown(key, e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="25"
                        aria-label={`${r.label} ${s.label} ${t("bandUpLabel")}`}
                        className="sizing-new-input sizing-new-input-sm"
                        value={values.bandUp[key] ?? ""}
                        placeholder={pctOf(band.up)}
                        onChange={(e) => onChangeBandUp(key, e.target.value)}
                      />
                      {isOverride && <span className="status-chip status-amber ml-1">{t("bandOverrideChip")}</span>}
                      {isOverride && (
                        <button
                          type="button"
                          className="btn-ghost btn-sm ml-1"
                          aria-pressed={staged}
                          onClick={() => onToggleBandRemove(key, !staged)}
                        >
                          {staged ? t("bandRemoveCancel") : t("bandRemoveAction")}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              }),
            )}
          </tbody>
        </table>
      </div>
    </details>
  );
}
