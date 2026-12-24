"use client";

// 보정 미리보기의 순수 표시 계층 (design 2026-12-12-s1-consistency §5.5) —
// 상태도 fetch도 없다. 사람이 저장 전에 보는 네 가지: 전체 요약 · 권역 배분
// (전 → 후) · 셀 (전 → 후) · 정합 점검. 계산은 서버(같은 도출 함수)가 했고 이
// 컴포넌트는 그 결과만 그린다 — 미리보기와 저장이 다른 수를 낼 수 없게 하는
// 구조의 화면 쪽 절반이다.
import type { CorrectionPreview } from "../../../lib/market-sizing.ts";
// Project percentage standard (lib/format.ts PCT_DECIMALS, 2026-12-14) — the band
// pairs, the allocation share and the cell CAGRs are fractions below.
import { formatPct } from "../../../lib/format.ts";
import { useTranslations } from "next-intl";
import { describeCorrectionChange } from "./CorrectionHistory.tsx";
import { StoredCagrValue } from "./StoredCagrValue.tsx";

const mono = "tabular-nums";

export function CorrectionPreviewView({
  preview,
  segments,
}: {
  preview: CorrectionPreview;
  segments: ReadonlyArray<{ code: string; label: string }>;
}) {
  const t = useTranslations("stages.s1.sizingCorrection");
  const tc = useTranslations("common");
  // 변경 목록은 이력 화면과 **같은 문장**으로 그린다 — 한쪽이 "밴드 2%~12%"라고
  // 적고 다른 쪽이 "밴드 제거"라고 적으면 사람이 같은 결정을 다르게 확인한다.
  const th = useTranslations("stages.s1.correctionHistory");
  const labelOf = (code: string) => segments.find((s) => s.code === code)?.label ?? code;
  const kindLabel: Record<string, string> = {
    anchor: th("kindAnchor"),
    weight: th("kindWeight"),
    mix: th("kindMix"),
    cagr: th("kindCagr"),
    band: th("kindBand"),
    band_remove: th("kindBandRemove"),
  };
  const regionLabelOf = (code: string) => preview.regions.find((r) => r.code === code)?.label ?? labelOf(code);
  /** 밴드 오버라이드 열 — 한 셀이든 오버라이드를 가지면 표에 열이 생긴다. */
  const hasBand = preview.cells.some((c) => c.band !== undefined);
  /** 밴드 한 쌍의 표기(%) — 오버라이드가 없는 쪽은 "기본"이다(제거 뒤도 여기다). */
  const bandText = (b: { down: number; up: number } | null | undefined): string =>
    b ? `${formatPct(b.down)} ~ ${formatPct(b.up)}` : t("bandDefault");
  return (
    <>
      <div className="summary-cards">
        <div className="summary-card glass">
          <span className="summary-value mono-num">
            {preview.summary.total2026From} → {preview.summary.total2026To}
          </span>
          <span className="text-label">{t("summaryTotal2026")}</span>
        </div>
        <div className="summary-card glass">
          <span className="summary-value mono-num">
            {preview.summary.total2030From} → {preview.summary.total2030To}
          </span>
          <span className="text-label">{t("summaryTotal2030")}</span>
        </div>
        <div className="summary-card glass">
          <span className="summary-value mono-num">
            <StoredCagrValue
              consistency={{
                bottomUpCagr: preview.summary.bottomUpCagrFrom,
                ...(preview.summary.bottomUpCagrFromBasis
                  ? { bottomUpCagrBasis: preview.summary.bottomUpCagrFromBasis }
                  : {}),
                ...(preview.summary.bottomUpCagrFromLegs
                  ? { bottomUpCagrLegs: preview.summary.bottomUpCagrFromLegs }
                  : {}),
              }}
            />{" "}
            →{" "}
            <StoredCagrValue
              consistency={{
                bottomUpCagr: preview.summary.bottomUpCagrTo,
                ...(preview.summary.bottomUpCagrToBasis
                  ? { bottomUpCagrBasis: preview.summary.bottomUpCagrToBasis }
                  : {}),
                ...(preview.summary.bottomUpCagrToLegs ? { bottomUpCagrLegs: preview.summary.bottomUpCagrToLegs } : {}),
              }}
            />
          </span>
          <span className="text-label">{t("summaryBottomUp")}</span>
        </div>
        <div className="summary-card glass">
          <span className="summary-value mono-num">
            {preview.summary.externalGapFrom ?? "—"} → {preview.summary.externalGapTo ?? "—"}
          </span>
          <span className="text-label">{t("summaryExternalGap")}</span>
        </div>
      </div>

      {preview.summary.loopStateChanged && (
        <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-2">{t("loopStateChanged")}</p>
      )}

      {/* 권역 배분 — 전 → 후. 재정규화로 움직인 권역은 다른 표식으로 보인다. */}
      <h5 className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-3 mb-1">{t("allocationTitle")}</h5>
      {/* biome-ignore lint/a11y/useSemanticElements: keyboard-scroll affordance shared by every table-scroll region */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-focusable */}
      <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
        <table className="data-table" aria-label={t("allocationTitle")}>
          <thead>
            <tr>
              <th scope="col">{tc("region")}</th>
              <th scope="col">{t("colWeight")}</th>
              <th scope="col">{t("colTotal2026")}</th>
              <th scope="col">{t("colShare")}</th>
            </tr>
          </thead>
          <tbody>
            {preview.regions.map((r) => (
              <tr key={r.code}>
                <td className="font-semibold">
                  {r.label}
                  {r.renormalized && <span className="status-chip status-amber ml-1">{t("renormalizedChip")}</span>}
                </td>
                <td className={mono}>
                  {r.weightFrom} → <strong>{r.weightTo}</strong>
                </td>
                <td className={mono}>
                  {r.total2026From.toFixed(3)} → <strong>{r.total2026To.toFixed(3)}</strong>
                </td>
                <td className={mono}>{formatPct(r.shareTo, { unit: "percent" })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 셀 — 권역 × 세그먼트. 바뀐 칸은 굵게. CAGR·밴드는 전 → 후(§5.7 조각 2). */}
      <h5 className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-3 mb-1">{t("cellsTitle")}</h5>
      {/* biome-ignore lint/a11y/useSemanticElements: keyboard-scroll affordance shared by every table-scroll region */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-focusable */}
      <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
        <table className="data-table" aria-label={t("cellsTitle")}>
          <thead>
            <tr>
              <th scope="col">{tc("region")}</th>
              <th scope="col">{t("colSegment")}</th>
              <th scope="col">{t("colCell2026")}</th>
              <th scope="col">{t("colCagr")}</th>
              {hasBand && <th scope="col">{t("colBand")}</th>}
              <th scope="col">{t("colCell2030")}</th>
            </tr>
          </thead>
          <tbody>
            {preview.cells.map((c) => (
              <tr key={`${c.region}|${c.segment}`}>
                <td>{c.region}</td>
                <td>{labelOf(c.segment)}</td>
                <td className={mono}>
                  {c.from.toFixed(3)} →{" "}
                  <strong className={c.from === c.to ? "" : "text-[color:var(--accent)]"}>{c.to.toFixed(3)}</strong>
                </td>
                <td className={mono}>
                  <strong className={c.cagr === c.cagrFrom ? "" : "text-[color:var(--accent)]"}>
                    {formatPct(c.cagr)}
                  </strong>
                  {(c.cagrFrom ?? c.cagr) !== c.cagr && ` (← ${formatPct(c.cagrFrom ?? c.cagr)})`}
                </td>
                {hasBand && (
                  <td className={mono}>
                    {c.band ? (
                      <>
                        <strong className="text-[color:var(--accent)]">{bandText(c.band.to)}</strong>
                        <span className="text-[color:var(--muted-fg)]"> (← {bandText(c.band.from)})</span>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                )}
                <td className={mono}>
                  {c.proj2030From.toFixed(3)} → <strong>{c.proj2030To.toFixed(3)}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 변경 목록 — 사람이 확인하는 "무엇이 바뀌나". 제거는 제거라고 적는다. */}
      {preview.changes.length > 0 && (
        <>
          <h5 className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-3 mb-1">
            {t("changesTitle")}
          </h5>
          <ul className="sizing-note-list text-[length:var(--fs-caption)]">
            {preview.changes.map((c, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a preview's change list is static per render and has no id
              <li key={`${c.kind}-${c.region ?? ""}-${c.segment ?? ""}-${i}`}>
                <strong>{kindLabel[c.kind] ?? c.kind}</strong>{" "}
                {describeCorrectionChange(c, regionLabelOf, th("bandDefault"), th("bandRemoved"))}
              </li>
            ))}
          </ul>
        </>
      )}

      {/* 정합 점검 — 비어 있으면 "정합" 한 줄, 아니면 위반 목록. */}
      <h5 className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-3 mb-1">
        {t("consistencyTitle")}
      </h5>
      {preview.consistency.length === 0 ? (
        <p className="text-[length:var(--fs-caption)]">{t("consistentLine")}</p>
      ) : (
        <ul className="sizing-note-list text-[length:var(--fs-caption)] text-[color:var(--red-fg)]">
          {preview.consistency.map((v) => (
            <li key={`${v.code}-${v.region ?? ""}-${v.segment ?? ""}-${v.detail}`}>
              {v.code}
              {v.region ? ` ${v.region}` : ""}
              {v.segment ? `/${v.segment}` : ""}: {v.detail}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
