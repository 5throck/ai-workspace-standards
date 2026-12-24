// Table column sizing presets for the S1 market screens
// (2026-10-11-table-column-sizing-system, batch 2).

/**
 * 경쟁 구조 — 주요 기업 (SizingMarketTabs) — 산업 적응형 동적 컬럼 프리셋
 * (Amendment 2026-12-12: 콘텐츠 비중에 따른 폭 재조정).
 * 첫 열(기업)은 16% 고정. 가운데 열(포지션·기술유형·용량·진행상태·속성 컬럼)은
 * 중간 예산 (100−16−36=48)%를 열 수로 나눈 값에 12% 상한(cap)을 적용한다 —
 * 칩·용량 수치·짧은 열거값은 12%면 충분하다. 마지막 열(비고)은 AI 근거 문장이라는
 * 최장 콘텐츠를 담으므로 나머지 전부를 흡수하되 36% 하한(floor)을 보장한다.
 * 중간 열 4개까지는 상한 12%가 그대로 적용되고(비고 36–72%), 5개부터는 균등 분할값이
 * 상한 아래로 자연 압축된다(예: 5개 → 9.6%, 비고 36% 고정). extra ≤ 0 분기 [80, 20]은 변경 없음.
 */
export function competitiveColPct(extra: number): number[] {
  if (extra <= 0) return [80, 20]; // 중간 열이 없을 때 — 변경 없음
  const first = 16; // 기업 — 회사명, 변경 없음
  const notesFloor = 36; // 비고 — 기존 고정 20에서 상향
  const middleCap = 12; // 가운데 열 — 기존 64% 균등 분할에서 상한 도입
  const share = Math.min(middleCap, Math.floor(((100 - first - notesFloor) / extra) * 100) / 100);
  const middles = Array.from({ length: extra }, () => share);
  const notes = Math.round((100 - first - share * extra) * 100) / 100; // 나머지 + 반올림 오차 흡수
  return [first, ...middles, notes];
}

/**
 * 가치사슬 연계 링크 (SizingStructureTab) — 관계/산업/hop/계수β/시차/근거
 * (+관리 when curatable). n = 6 → [13, 18, 13, 18, 12, 26]; n = 7 → [12, 16, 12, 16, 10, 22, 12];
 * other counts fall back to an equal split (the sizing guard sweeps n = 1..20).
 */
export function chainLinkColPct(n: number): number[] {
  if (n === 6) return [13, 18, 13, 18, 12, 26];
  if (n === 7) return [12, 16, 12, 16, 10, 22, 12];
  return Array.from({ length: Math.max(n, 1) }, () => 100 / Math.max(n, 1));
}

/**
 * 4-B 수요 파이프라인 표 (GeographyTables) — 등급/프로젝트/상태/COD 목표/출처.
 * 권역별로 표가 나뉘어도 같은 열이 같은 x 위치에 오도록 모든 그룹 표가 이 프리셋을 공유한다
 * (design 2026-12-15-s1-geography-table-column-alignment). 등급 칩·COD 연도·출처 링크는 짧아 좁게,
 * 프로젝트·상태(긴 문장)가 남는 폭을 가져가며 줄바꿈한다.
 */
export const DEMAND_PIPELINE_COL_PCT = [11, 29, 32, 14, 14] as const;

/**
 * 5-B 규제 환경 표 (GeographyTables) — 관할권/항목/상태/1차 소스 확인/출처·시점.
 * 4-B와 같은 원칙: 관할권·항목·확인 칩·출처는 고정에 가까운 좁은 폭, 상태(긴 문장)가 가장 넓다.
 */
export const REGULATORY_COMPARISON_COL_PCT = [14, 18, 28, 14, 26] as const;

/**
 * S1 권역 배분 표 (SizingCharts RegionTable) — 권역 · [외부 prior] · 모델 추정 · [차이] · 세그먼트… · 2026 ($B) · 주요 조정.
 * 세그먼트 수가 분석마다 달라 n은 표의 **전체 열 수**(= 세그먼트 수 + 4, prior 열이 있으면 +2)다.
 * 권역 14%는 "폴백 값"·"대조 안 됨" 칩이 붙어도 들어가는 고정 폭, 2026 ($B) 14%는 "30.03 (앵커 $30)"가
 * 한 줄로 들어가는 폭, 그 사이 수치 열(모델 추정·prior·차이·세그먼트)은 열당 11% 상한의 균등 폭이다.
 * 마지막 열(주요 조정)은 나머지를 모두 흡수하되 24% 하한을 보장한다 — 긴 문장이 와도 수치 열이 눌리지 않고
 * 그 열 안에서 줄바꿈된다 (design 2026-12-15-s1-geography-table-column-alignment §7).
 * n < 4(수치 열이 없는 퇴화 입력)는 균등 분할로 대체한다.
 */
export function regionAllocationColPct(n: number): number[] {
  if (n < 4) return Array.from({ length: Math.max(n, 1) }, () => 100 / Math.max(n, 1));
  const region = 14;
  const total = 14;
  const notesFloor = 24;
  const numeric = n - 3; // 모델 추정 + (prior·차이) + 세그먼트
  const share = Math.min(11, Math.floor(((100 - region - total - notesFloor) / numeric) * 100) / 100);
  const notes = Math.round((100 - region - total - share * numeric) * 100) / 100;
  return [region, ...Array.from({ length: numeric }, () => share), total, notes];
}
