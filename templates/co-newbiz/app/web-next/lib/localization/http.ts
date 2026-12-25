// Shared HTTP refusal responses for localization routes (design
// 2026-12-21-localization-request-workflow-design §3/§5/§7).
import { fail } from "../envelope.ts";
import type { LocalizationBudgetStatus } from "./budget.ts";
import type { LocalizationPolicyReason } from "./scope.ts";

export function localizationPolicyRefusal(reason: LocalizationPolicyReason | null, details?: Record<string, unknown>) {
  if (reason === "mnpi_refused") {
    return fail(403, "localization_mnpi_refused", "MNPI-flagged project content is not machine-translated.", details);
  }
  return fail(
    403,
    "localization_membership_required",
    "You must be an active member of this project to request localization.",
    details,
  );
}

export function localizationBudgetRefusal(status: LocalizationBudgetStatus, details?: Record<string, unknown>) {
  return fail(
    429,
    "localization_budget_exhausted",
    "The monthly localization budget is exhausted; no translation call was made.",
    {
      reason: status.reason,
      month: status.month,
      usd_spent: status.usdSpent,
      usd_cap: status.usdCap,
      unpriced_tokens: status.unpricedTokens,
      token_cap: status.tokenCap,
      ...(details ?? {}),
    },
  );
}
