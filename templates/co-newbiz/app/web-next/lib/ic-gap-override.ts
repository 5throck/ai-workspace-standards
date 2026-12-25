// IC GO with missing artifacts (UX round 2, R2-B item 3).
// Boundary #2: the human decides. A missing business-case adoption, an ungraded
// RAG or pending establishment steps are EVIDENCE for the IC, not prerequisites -
// so the system never blocks a recorded GO. The screen warns, lists each gap and
// requires a typed rationale; the rationale is stored with the decision and shown
// in the IC package. No schema change: the override rides in the existing
// gate_decision.rationale text behind a stable marker and is parsed on read.
import { getDb } from "../../../db/client.ts";
import { readRagView, recomputeRag } from "../../../db/lib/rag-service.ts";
import { findAdoptedCase, listBusinessCases } from "./business-case.ts";
import { establishmentProgress } from "./establishment.ts";
import { icStepGapItems } from "./ic-review-steps.ts";
import { defaultLocale, isLocale } from "../i18n/config.ts";
import { prose } from "./localization/prose.ts";
import { translateProseRef } from "./localization/server-prose.ts";

export const IC_GAP_GATES = ["entity_ic", "group_ic"] as const;
export const GAP_MARKER = "[누락 산출물 예외 근거]";

export interface GapOverride {
  items: string[];
  rationale: string;
}

/** The artifacts an IC GO is missing right now, as localized labels (empty = none). */
export function icGoGapItems(projectId: string, actor?: string, locale?: string | null): string[] {
  const loc = isLocale(locale) ? locale : defaultLocale;
  const gapText = (suffix: string, params: Record<string, string | number | boolean> = {}): string =>
    translateProseRef(prose(`payload.s11.ic_gaps.${suffix}`, params), loc);
  const db = getDb();
  const gaps: string[] = [];
  // ADR-0206: an adoption whose target left the Short List (or differs from the selection) is a gap of its own;
  // the stale line replaces the misleading "none adopted" line, never both. One line keeps the i18n-lint count.
  const bcList = listBusinessCases(projectId);
  const bcStale = bcList.staleness.adoption !== null;
  if (bcStale || !findAdoptedCase(bcList)) gaps.push(gapText(bcStale ? "bc_stale" : "bc_missing"));
  if (actor) {
    try {
      recomputeRag(db, projectId, "ic_package", { actor });
    } catch {
      /* the read below reports not graded */
    }
  }
  if (!readRagView(db, projectId).overall?.grade) gaps.push(gapText("rag_missing"));
  const origin = (
    db.query("SELECT origin FROM md_project WHERE id = ?").get(projectId) as { origin: string | null } | undefined
  )?.origin;
  if (origin === "internal" || origin === "joint") {
    const p = establishmentProgress(projectId);
    if (p.mode === null) gaps.push(gapText("establishment_mode_missing"));
    else if (!p.complete)
      gaps.push(
        gapText(p.mode === "business_unit" ? "establishment_business_unit" : "establishment_new_company", {
          done: p.done,
          total: 5,
          pending: p.total - p.done,
        }),
      );
  }
  // 2026-10-21 (decider: proceed with the remaining work) — the S11 procedure
  // steps (Kill Criteria check, IC memo, certainty of funds) join the same
  // contract: evidence the IC reads, a typed rationale when missing, never a block.
  gaps.push(...icStepGapItems(db, projectId, loc));
  return gaps;
}

/** Appends the override block to the human rationale (the stored form). */
export function composeRationale(rationale: string, override: GapOverride | null): string {
  if (!override) return rationale;
  return `${rationale}\n\n${GAP_MARKER}\n누락: ${override.items.join("; ")}\n근거: ${override.rationale}`;
}

/** Splits a stored rationale into the human rationale and its gap override (if any). */
export function parseRationale(stored: string): { rationale: string; gap_override: GapOverride | null } {
  const at = stored.indexOf(`\n\n${GAP_MARKER}\n`);
  if (at < 0) return { rationale: stored, gap_override: null };
  const block = stored.slice(at + 2 + GAP_MARKER.length + 1);
  const m = block.match(/^누락: ([\s\S]*?)\n근거: ([\s\S]*)$/);
  if (!m) return { rationale: stored, gap_override: null };
  return { rationale: stored.slice(0, at), gap_override: { items: m[1].split("; ").filter(Boolean), rationale: m[2] } };
}
