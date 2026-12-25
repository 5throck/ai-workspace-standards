import type { IndustryDetail } from "./types.ts";

/** Return proposals only when their source is the currently rendered analysis. */
export function currentProposalDetail(
  detail: IndustryDetail | null,
  industryId: string,
  analysisId: string | null,
  versionNo: number | null,
): IndustryDetail | null {
  const context = detail?.proposalContext;
  return analysisId &&
    versionNo !== null &&
    context?.industryId === industryId &&
    context.analysisId === analysisId &&
    context.versionNo === versionNo
    ? detail
    : null;
}
