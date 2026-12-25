// Sizing step-3 region allocation — the ONE reader of the LLM's region table
// (design 2026-12-12-s1-consistency Amendment 2026-12-14 §11, DEC-20261214-04).
//
// Why this module exists: the pipeline used to fill every gap in the step-3
// reply with a uniform prior — a missing / non-finite / negative region weight
// became `Math.round(100 / REGIONS.length)`, a missing segment-mix entry became
// `Math.round(100 / segs.length)`, and a region whose mix summed to zero became
// the uniform mix. In production that stored six equal weights
// (16.67 / 16.66 across the six regions) as an ordinary completed version, so a
// manufactured structure read as a model estimate. A missed field is now a FACT
// about the reply ("the model did not address this region"), never a number
// this code invents.
//
// Contract:
//  - An explicit `0` weight or `0` mix entry is VALID — the model saying "this
//    region / segment is not addressed". It is preserved as 0 (design
//    2026-12-12-step3-4-reconciliation always said so; this module keeps it).
//  - Any other missing / non-finite / negative value, a missing region, or a mix
//    that cannot form a distribution (sum ≤ 0) makes the WHOLE allocation
//    unusable. The caller retries once and then stops the run — no matrix is
//    stored. A partially manufactured matrix is not a smaller defect than a
//    fully manufactured one: every cell is weight × mix × anchor, so one
//    invented field moves every number in that row.
//  - Nothing is normalized here. The returned weights are the reply's raw
//    numbers; `deriveStructure` remains the single normalization point.
//
// The reasons are machine codes, not prose: the Korean sentence a person reads
// is built by the pipeline (the step that owns the failure record), so this
// module carries no UI text and stays reusable by the correction path.

export type AllocationUnusableCode = "no_regions" | "region_absent" | "weight_invalid" | "mix_invalid" | "mix_zero_sum";

export interface AllocationUnusable {
  ok: false;
  code: AllocationUnusableCode;
  /** 권역 코드 — `no_regions`에는 없다. */
  region?: string;
  /** `mix_invalid`에서 문제의 세그먼트 키(믹스 자체가 없으면 생략). */
  segment?: string;
}

export interface AllocationRegion {
  code: string;
  /** Reply weight in percent — the raw number, never a manufactured value. */
  weight: number;
  /** Reply mix in percent per segment code — raw numbers, explicit zeros kept. */
  mix: Record<string, number>;
  /** The model's one-sentence rationale, or the caller's "not provided" marker. */
  adjustment: string;
}

export interface AllocationRead {
  ok: true;
  regions: AllocationRegion[];
  /** Regions the reply weighted at exactly 0 — legitimate, reported not repaired. */
  zeroWeightRegions: string[];
}

export type AllocationResult = AllocationRead | AllocationUnusable;

const isUsablePercent = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/**
 * Read the step-3 reply's `regions` table against the required axes.
 * `regionCodes` / `segmentCodes` are the axes the run declared (the pipeline's
 * REGIONS and the step-1 segment codes) — a code absent from the reply is
 * `region_absent`, never a uniform weight.
 */
export function readRegionAllocation(
  raw: Record<string, unknown> | null,
  regionCodes: ReadonlyArray<string>,
  segmentCodes: ReadonlyArray<string>,
  adjustmentFallback: string,
): AllocationResult {
  const table = raw?.regions;
  if (!Array.isArray(table) || table.length === 0) return { ok: false, code: "no_regions" };
  const entries = table.filter(
    (x): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x),
  );

  const regions: AllocationRegion[] = [];
  const zeroWeightRegions: string[] = [];
  for (const code of regionCodes) {
    const found = entries.find((x) => x.code === code);
    if (!found) return { ok: false, code: "region_absent", region: code };

    const weight = found.weight;
    if (!isUsablePercent(weight)) return { ok: false, code: "weight_invalid", region: code };

    const rawMix = found.mix;
    if (typeof rawMix !== "object" || rawMix === null || Array.isArray(rawMix)) {
      return { ok: false, code: "mix_invalid", region: code };
    }
    const mixTable = rawMix as Record<string, unknown>;
    const mix: Record<string, number> = {};
    for (const seg of segmentCodes) {
      const v = mixTable[seg];
      if (!isUsablePercent(v)) return { ok: false, code: "mix_invalid", region: code, segment: seg };
      mix[seg] = v;
    }
    const mixSum = segmentCodes.reduce((a, seg) => a + mix[seg], 0);
    // 0으로 나눈 정규화는 구조가 아니라 붕괴다 — 분포를 이루지 못하는 믹스는
    // 균등 믹스로 대체하지 않고 사용 불가로 보고한다.
    if (!(mixSum > 0)) return { ok: false, code: "mix_zero_sum", region: code };

    if (weight === 0) zeroWeightRegions.push(code);
    const adjustment =
      typeof found.adjustment === "string" && found.adjustment.trim() ? found.adjustment : adjustmentFallback;
    regions.push({ code, weight, mix, adjustment });
  }
  return { ok: true, regions, zeroWeightRegions };
}
