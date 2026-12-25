"use client";

// 변경 이력 화면 (design 2026-12-12-s1-consistency §5.4·§5.7 조각 2) — **읽기
// 전용**이다. 저장소를 새로 만들지 않는다: 보정 기록은 이미 매트릭스 페이로드의
// `corrections`에 있고(§5.4 — 새 테이블·마이그레이션 없음), 분석 GET이 모든 버전의
// 페이로드를 돌려주므로 이 화면은 그 값을 그대로 읽어 그린다.
//
// 누적 목록의 성질: 첫 보정 버전을 만들 때 직전 버전의 `corrections`를 이어받고
// 하나를 덧붙인다(§5.4). 그래서 **최신 버전 하나의 목록이 곧 전체 역사**다. 다만
// 레거시·부분 페이로드에서도 잃지 않도록 버전들의 기록을 `version_no`로 합쳐
// 보여준다(같은 version_no는 한 번만).
//
// "무엇이 재계산되었나": 기록이 담는 재계산 정보는 `renormalized`(비례 재정규화로
// 함께 움직인 값)뿐이다. 그 밖의 파생 수치(바텀업 CAGR·2030 규모·외부 격차·권역
// 점유율·퇴화 그룹)는 **모든 보정에서** 다시 계산되는 고정 집합이므로(§5.3a)
// 버전마다 한 줄로 적는다 — 지어내지 않고 설계가 정한 목록을 그대로 보인다.
import type { MatrixCorrectionRecord, SizingMatrix } from "../../../lib/market-sizing.ts";
import { formatPct } from "../../../lib/format.ts";
import { useTranslations } from "next-intl";

export interface CorrectionHistoryVersion {
  version_no: number;
  payload: { matrix?: SizingMatrix } | null;
}

/** 버전들의 기록을 `version_no` 기준으로 합친다 — 최신이 먼저. 순수 함수(테스트 가능). */
export function collectCorrectionRecords(versions: CorrectionHistoryVersion[]): MatrixCorrectionRecord[] {
  const byVersion = new Map<number, MatrixCorrectionRecord>();
  for (const v of versions) {
    const records = v.payload?.matrix?.corrections;
    if (!Array.isArray(records)) continue;
    for (const r of records) {
      if (!r || typeof r !== "object" || typeof r.version_no !== "number") continue;
      if (!byVersion.has(r.version_no)) byVersion.set(r.version_no, r);
    }
  }
  return [...byVersion.values()].sort((a, b) => b.version_no - a.version_no);
}

/**
 * 기록 하나의 변경을 사람이 읽는 한 줄로 — 종류에 따라 값의 뜻이 다르다.
 * `band_remove`(design §10.8, DEC-20261214-02)는 **뒤 값이 없다**: 오버라이드가
 * 없어지고 그 칸의 밴드는 모델이 유도한 기본 밴드로 돌아갔다. 그래서 화살표 뒤에
 * 숫자를 지어내지 않고 "제거(기본 밴드로)"라고 적는다.
 */
export function describeCorrectionChange(
  c: MatrixCorrectionRecord["changes"][number],
  labelOf: (code: string) => string,
  bandDefault: string,
  bandRemoved: string,
): string {
  if (c.kind === "band_remove" && c.band) {
    return `${labelOf(c.region ?? "")}/${labelOf(c.segment ?? "")}: ${pct(c.band.from.down)} ~ ${pct(c.band.from.up)} → ${bandRemoved}`;
  }
  if (c.kind === "band" && c.band?.to) {
    // 앞이 문서화된 오버라이드가 아니었으면 기본 밴드에서 출발했다는 사실을 함께 적는다
    // (숫자를 감추지 않는다 — "무엇에서 무엇으로"가 기록의 쓸모다).
    const before = `${c.band.fromOverride ? "" : `${bandDefault} `}${pct(c.band.from.down)} ~ ${pct(c.band.from.up)}`;
    return `${labelOf(c.region ?? "")}/${labelOf(c.segment ?? "")}: ${before} → ${pct(c.band.to.down)} ~ ${pct(c.band.to.up)}`;
  }
  const where = c.kind === "anchor" ? "" : `${labelOf(c.region ?? "")}${c.segment ? `/${labelOf(c.segment)}` : ""}: `;
  return `${where}${String(c.from)} → ${String(c.to)}`;
}

// 밴드 값은 소수(fraction)로 저장된다 — 표시 정밀도는 lib/format.ts가 소유한다.
const pct = (fraction: number): string => formatPct(fraction);

export function CorrectionHistory({ versions }: { versions: CorrectionHistoryVersion[] }) {
  const t = useTranslations("stages.s1.correctionHistory");
  const records = collectCorrectionRecords(versions);
  if (records.length === 0) return null;
  // 이름은 최신 보정 버전의 매트릭스에서 읽는다 — 기록은 코드만 담는다(§5.4).
  const source = versions.find((v) => Array.isArray(v.payload?.matrix?.corrections))?.payload?.matrix;
  const labels = new Map<string, string>();
  for (const r of source?.regions ?? []) labels.set(r.code, r.label);
  for (const s of source?.segments ?? []) labels.set(s.code, s.label);
  const labelOf = (code: string) => labels.get(code) ?? code;
  const kindLabel: Record<string, string> = {
    anchor: t("kindAnchor"),
    weight: t("kindWeight"),
    mix: t("kindMix"),
    cagr: t("kindCagr"),
    band: t("kindBand"),
    band_remove: t("kindBandRemove"),
  };

  return (
    <section className="market-section" aria-label={t("sectionAria")} data-testid="correction-history">
      <details>
        <summary className="cursor-pointer text-[length:var(--fs-caption)]">
          {t("summary", { count: records.length })}
        </summary>
        <p className="mt-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("readOnlyNote")}</p>
        <ol className="mt-2">
          {records.map((r) => (
            <li key={`${r.version_no}-${r.seq}`} className="sizing-grade-card mb-2">
              <p className="mb-1 text-[length:var(--fs-caption)]">
                <strong>
                  v{r.version_no} · {t("sequence", { seq: r.seq })}
                </strong>{" "}
                <span className="tabular-nums text-[color:var(--muted-fg)]">{r.at.slice(0, 16).replace("T", " ")}</span>{" "}
                <span className="text-[color:var(--muted-fg)]">
                  {t("who")} {r.by}
                </span>
              </p>
              <p className="mb-1 text-[length:var(--fs-caption)]">
                <strong>{t("reason")}</strong> <span data-i18n-exempt="user-data">{r.reason}</span>
              </p>
              <ul className="sizing-note-list text-[length:var(--fs-caption)]">
                {r.changes.map((c, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a record's change list is static per render and has no id
                  <li key={`${c.kind}-${c.region ?? ""}-${c.segment ?? ""}-${i}`}>
                    <strong>{kindLabel[c.kind] ?? c.kind}</strong>{" "}
                    {describeCorrectionChange(c, labelOf, t("bandDefault"), t("bandRemoved"))}
                    {c.renormalized && c.renormalized.length > 0 && (
                      <span className="text-[color:var(--muted-fg)]">
                        {" "}
                        {t("renormalized")}{" "}
                        {c.renormalized
                          .map(
                            (x) =>
                              `${labelOf(x.region)}${x.segment ? `/${labelOf(x.segment)}` : ""} ${x.from} → ${x.to}`,
                          )
                          .join(", ")}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              <p className="mb-0 mt-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                {t("recomputed")} {t("recomputedList")}
              </p>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
