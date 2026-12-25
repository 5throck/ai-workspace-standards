import { z } from "zod";

export const contractScenarios = ["downside", "base", "upside"] as const;
export const contractScheduleSchema = z.object({
  workingCapitalRatio: z.number().min(0).max(1),
  annualAdjustments: z
    .array(
      z.object({
        scenario: z.enum(contractScenarios),
        year: z.number().int().min(1).max(5),
        recognizedRevenueKrwM: z.number().min(0).max(1e12).optional(),
        cashReceiptsKrwM: z.number().min(0).max(1e12).optional(),
        workingCapitalEligibleRevenueKrwM: z.number().min(0).max(1e12).optional(),
        operatingCostKrwM: z.number().min(-1e12).max(1e12).optional(),
        cashOperatingCostKrwM: z.number().min(-1e12).max(1e12).optional(),
        capexKrwM: z.number().min(-1e12).max(1e12).optional(),
      }),
    )
    .max(15)
    .refine(
      (rows) => new Set(rows.map((row) => `${row.scenario}:${row.year}`)).size === rows.length,
      "Only one annual adjustment is allowed per scenario and year",
    )
    .optional(),
  rows: z
    .array(
      z.object({
        scenario: z.enum(contractScenarios),
        count: z.number().int().min(0).max(1_000_000),
        unitPriceKrwM: z.number().min(0).max(1_000_000_000),
        deliveryCostRatio: z.number().min(0).max(1).optional(),
        cashYear: z.number().int().min(1).max(5).optional(),
        excludeFromWorkingCapital: z.boolean().optional(),
        acceptanceYear: z.number().int().min(1).max(5),
      }),
    )
    .max(150),
});

export type ContractSchedule = z.infer<typeof contractScheduleSchema>;

export function contractCashflows(schedule: ContractSchedule, scenario: (typeof contractScenarios)[number]) {
  const revenue = Array<number>(5).fill(0);
  const cashReceipts = Array<number>(5).fill(0);
  const workingCapitalBasis = Array<number>(5).fill(0);
  const deliveryCosts = Array<number>(5).fill(0);
  for (const row of schedule.rows) {
    if (row.scenario !== scenario) continue;
    const index = row.acceptanceYear - 1;
    const acceptedRevenue = row.count * row.unitPriceKrwM;
    revenue[index] += acceptedRevenue;
    cashReceipts[(row.cashYear ?? row.acceptanceYear) - 1] += acceptedRevenue;
    if (!row.excludeFromWorkingCapital) workingCapitalBasis[index] += acceptedRevenue;
    deliveryCosts[index] += acceptedRevenue * (row.deliveryCostRatio ?? 0);
  }
  const annualAdjustments = (schedule.annualAdjustments ?? []).filter((row) => row.scenario === scenario);
  for (const row of annualAdjustments) {
    const index = row.year - 1;
    if (row.recognizedRevenueKrwM !== undefined) {
      revenue[index] = row.recognizedRevenueKrwM;
      cashReceipts[index] = row.recognizedRevenueKrwM;
      workingCapitalBasis[index] = row.recognizedRevenueKrwM;
    }
    if (row.cashReceiptsKrwM !== undefined) cashReceipts[index] = row.cashReceiptsKrwM;
    if (row.workingCapitalEligibleRevenueKrwM !== undefined)
      workingCapitalBasis[index] = row.workingCapitalEligibleRevenueKrwM;
  }
  return {
    annualAdjustments: new Map(annualAdjustments.map((row) => [row.year, row])),
    revenue,
    deliveryCosts,
    cashReceipts,
    workingCapitalBasis,
    workingCapital: workingCapitalBasis.map(
      (value, index) => (value - (workingCapitalBasis[index - 1] ?? 0)) * schedule.workingCapitalRatio,
    ),
  };
}

export const contractAnnualKeys = [
  "recognizedRevenueKrwM",
  "cashReceiptsKrwM",
  "workingCapitalEligibleRevenueKrwM",
  "operatingCostKrwM",
  "cashOperatingCostKrwM",
  "capexKrwM",
] as const;
