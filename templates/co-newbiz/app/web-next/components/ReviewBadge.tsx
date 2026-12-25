"use client";

import { useLocale, useTranslations } from "next-intl";
import { reviewBadge, type ReviewFields } from "../lib/checklist-review-status.ts";

/** Per-item review status badge (informational; never gates). Tone + text, not color alone. */
export function ReviewBadgeChip({ item }: { item: ReviewFields }) {
  const locale = useLocale();
  const t = useTranslations("components.reviewBadge");
  const b = reviewBadge(item, locale);
  return (
    <span className={`status-chip ${b.cls} ml-1`} title={b.title}>
      {b.status === "draft-AI" ? "△" : "✓"} {b.label}
      <span className="sr-only"> {t("statusAria", { title: b.title })}</span>
    </span>
  );
}
