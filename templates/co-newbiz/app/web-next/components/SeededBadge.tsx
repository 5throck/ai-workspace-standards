"use client";

// SeededBadge — ADR-0238 provenance marker for ledger-owned training scenario
// rows rendered on business and admin surfaces. Conveys the state with text +
// icon (never color alone) and explains the KPI exclusion in its hint.
import { useTranslations } from "next-intl";

export function SeededBadge({ className }: { className?: string }) {
  const t = useTranslations("common");
  const label = t("seededBadge");
  const hint = t("seededBadgeHint");
  return (
    <span
      className={`status-chip status-amber${className ? ` ${className}` : ""}`}
      data-testid="seeded-badge"
      title={hint}
    >
      <span aria-hidden="true">◆</span> {label}
      <span className="sr-only"> — {hint}</span>
    </span>
  );
}
