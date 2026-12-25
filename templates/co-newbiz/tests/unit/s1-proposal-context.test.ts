import { describe, expect, test } from "bun:test";
import { currentProposalDetail } from "../../app/web-next/components/stages/market/proposal-context.ts";
import type { IndustryDetail } from "../../app/web-next/components/stages/market/types.ts";

describe("proposal context selection", () => {
  const data = {
    proposalContext: { industryId: "industry-a", analysisId: "analysis-a", versionNo: 1 },
  } as IndustryDetail;

  test("exposes only the displayed industry, analysis and version", () => {
    expect(currentProposalDetail(data, "industry-a", "analysis-a", 1)).toBe(data);
    expect(currentProposalDetail(data, "industry-b", "analysis-a", 1)).toBeNull();
    expect(currentProposalDetail(data, "industry-a", "analysis-b", 1)).toBeNull();
    expect(currentProposalDetail(data, "industry-a", "analysis-a", 2)).toBeNull();
    expect(currentProposalDetail(data, "industry-a", null, 1)).toBeNull();
    expect(currentProposalDetail(data, "industry-a", "analysis-a", null)).toBeNull();
    expect(currentProposalDetail(null, "industry-a", "analysis-a", 1)).toBeNull();
  });
});
