// Checklist item review status (informational only — it never blocks a gate).
// Items in checklists/*.yaml may carry optional `review_status`, `reviewer`,
// `verified_on`; a missing status reads as draft-AI. Pure module: safe to import
// from both server routes and client components.

import { catalogText } from "./localization/prose.ts";

export const REVIEW_STATUSES = ["draft-AI", "counsel-reviewed", "confirmed"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export interface ReviewFields {
  review_status?: ReviewStatus;
  reviewer?: string;
  verified_on?: string;
}

/** Marker shown as tooltip / aria text on the draft-AI badge (ko master). */
export const DRAFT_AI_MARKER = catalogText("ko", "payload.review_badge.title_draft");

export function reviewStatusOf(item: ReviewFields | null | undefined): ReviewStatus {
  const s = item?.review_status;
  return s === "counsel-reviewed" || s === "confirmed" ? s : "draft-AI";
}

export interface ReviewBadge {
  status: ReviewStatus;
  label: string;
  /** Existing status-chip tone class. */
  cls: string;
  /** Tooltip and aria text. */
  title: string;
}

export function reviewBadge(item: ReviewFields | null | undefined, locale = "ko"): ReviewBadge {
  const status = reviewStatusOf(item);
  const by = [item?.reviewer, item?.verified_on].filter(Boolean).join(", ");
  if (status === "confirmed") {
    return {
      status,
      label: catalogText(locale, "payload.review_badge.label_confirmed", { by }),
      cls: "status-green",
      title: catalogText(locale, "payload.review_badge.title_confirmed", { by }),
    };
  }
  if (status === "counsel-reviewed") {
    return {
      status,
      label: catalogText(locale, "payload.review_badge.label_counsel", { by }),
      cls: "status-green",
      title: catalogText(locale, "payload.review_badge.title_counsel", { by }),
    };
  }
  return {
    status,
    label: catalogText(locale, "payload.review_badge.label_draft"),
    cls: "status-amber",
    title: catalogText(locale, "payload.review_badge.title_draft"),
  };
}

export interface DraftAiSummary {
  in_scope: number;
  draft_ai: number;
}

interface WorkspaceLike {
  domains: Array<{ items: Array<ReviewFields & { scope?: { judgeable: boolean } }> }>;
}

/** Counts in-scope checklist items (excluded-by-track items skipped) that are still draft-AI. */
export function draftAiSummary(view: WorkspaceLike): DraftAiSummary {
  let inScope = 0;
  let draft = 0;
  for (const d of view.domains) {
    for (const i of d.items) {
      if (i.scope && !i.scope.judgeable) continue;
      inScope++;
      if (reviewStatusOf(i) === "draft-AI") draft++;
    }
  }
  return { in_scope: inScope, draft_ai: draft };
}
