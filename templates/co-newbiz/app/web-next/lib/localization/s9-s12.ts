// S9–S12 localization read overlays (design 2026-12-19-multilingual-coverage
// §8 rows S9–S12). Row-backed manifest entities are overlaid through the
// generic localized_content read path; class-3 human-entered text keeps the
// stored value and gets honest metadata from its `content_locale` column (or
// the legacy ko default) instead of pretending it was translated.
import type { Database } from "bun:sqlite";
import type { Locale } from "../../i18n/config.ts";
import { loadCurrentLocalizedRows, overlayLocalized, type LocalizationMetadata } from "./read.ts";
import { storedTextLocalization } from "./stored-text.ts";

type Row = Record<string, unknown>;
type WithLocalization<T> = T & { _localization?: LocalizationMetadata };

function asRow<T extends object>(row: T): Row {
  return row as Row;
}

function localeOf(row: object | null | undefined): Locale | undefined {
  const value = asRow(row ?? {})?.content_locale;
  return typeof value === "string" && value.trim() !== "" ? (value as Locale) : undefined;
}

/** True when the entity already has localized_content rows (a source row or a
 * translation was explicitly written). */
function hasLocalizedRows(db: Database, entityType: string, entityId: string): boolean {
  try {
    return loadCurrentLocalizedRows(db, entityType, entityId).length > 0;
  } catch {
    return false;
  }
}

/** Overlay a manifest-backed table row with a copy; the stored row is never
 * mutated. Non-string ids are returned unchanged. */
export function overlayTableRow<T extends object>(
  db: Database,
  entityType: string,
  row: T,
  locale: Locale,
): WithLocalization<T> {
  const id = asRow(row).id;
  if (typeof id !== "string" || id === "") return row as WithLocalization<T>;
  return overlayLocalized(row, entityType, id, locale, {
    db,
    sourceLocaleHint: localeOf(row),
  }) as WithLocalization<T>;
}

/** Honest metadata for class-3 human-entered text: displayed as entered, with
 * the authoring locale (NULL -> ko) and human_edited provenance. */
export function humanTextRow<T extends object>(row: T, locale: Locale, paths: readonly string[]): WithLocalization<T> {
  return {
    ...row,
    _localization: storedTextLocalization(locale, localeOf(row) ?? "ko", paths, "human_edited"),
  } as WithLocalization<T>;
}

/** Hybrid row overlay: explicit localized_content rows win (model-generated /
 * reviewed translations), otherwise the text is shown as entered under the
 * class-3 human policy. Used for S10/S12 tables with no content_locale column
 * or mixed model/human narrative. */
export function overlayHumanOrLocalized<T extends object>(
  db: Database,
  entityType: string,
  row: T,
  locale: Locale,
  humanPaths: readonly string[],
): WithLocalization<T> {
  const id = asRow(row).id;
  if (typeof id !== "string" || id === "") {
    return humanTextRow(row, locale, humanPaths);
  }
  if (localeOf(row)) return humanTextRow(row, locale, humanPaths);
  if (hasLocalizedRows(db, entityType, id)) {
    return overlayLocalized(row, entityType, id, locale, {
      db,
      sourceLocaleHint: localeOf(row),
    }) as WithLocalization<T>;
  }
  return humanTextRow(row, locale, humanPaths);
}

function presentPaths(row: object, paths: readonly string[]): string[] {
  const record = asRow(row);
  return paths.filter((p) => typeof record[p.slice(1)] === "string" && String(record[p.slice(1)]).trim() !== "");
}

// ── S9 ──────────────────────────────────────────────────────────────────────

/** dd_finding: model-generated description overlays from the manifest;
 * human-authored rows (content_locale set) are displayed as entered. */
export function overlayDdFindingRow<T extends object>(db: Database, row: T, locale: Locale): WithLocalization<T> {
  if (localeOf(row)) return humanTextRow(row, locale, presentPaths(row, ["/description"]));
  return overlayTableRow(db, "dd_finding", row, locale);
}

/** project_checklist_item_state note: human judgement note under content_locale. */
export function overlayChecklistStateRow<T extends object>(db: Database, row: T, locale: Locale): WithLocalization<T> {
  const record = asRow(row);
  if (typeof record.note !== "string" || record.note.trim() === "") return row as WithLocalization<T>;
  if (localeOf(row)) return humanTextRow(row, locale, ["/note"]);
  return overlayTableRow(db, "project_checklist_item_state", row, locale);
}

/** risk_assessment_ledger mitigation (manifest field /mitigation). */
export function overlayRiskAssessmentRow<T extends object>(db: Database, row: T, locale: Locale): WithLocalization<T> {
  return overlayTableRow(db, "risk_assessment_ledger", row, locale);
}

/** dd_interview: class-3 human-entered narrative; never machine-translated. */
export function overlayInterviewRow<T extends object>(row: T, locale: Locale): WithLocalization<T> {
  const paths = presentPaths(row, ["/topic", "/response_summary", "/disagreement", "/follow_up", "/claim"]);
  return humanTextRow(row, locale, paths);
}

// ── S10 ─────────────────────────────────────────────────────────────────────

/** deal_structure_hypothesis: class-3 human notes (content_locale). */
export function overlayDealStructureHypothesis<T extends object>(
  db: Database,
  row: T,
  locale: Locale,
): WithLocalization<T> {
  return overlayHumanOrLocalized(db, "deal_structure_hypothesis", row, locale, [
    "/rationale",
    "/tax_structure_note",
    "/liability_isolation_note",
    "/financing_leverage_note",
    "/exit_structure_note",
  ]);
}

export function overlayFinancingEntry<T extends object>(db: Database, row: T, locale: Locale): WithLocalization<T> {
  return overlayHumanOrLocalized(db, "financing_sources_uses", row, locale, ["/name", "/note"]);
}

export function overlayIncentive<T extends object>(db: Database, row: T, locale: Locale): WithLocalization<T> {
  return overlayHumanOrLocalized(db, "incentive", row, locale, ["/clawback_rule"]);
}

export function overlaySite<T extends object>(db: Database, row: T, locale: Locale): WithLocalization<T> {
  return overlayHumanOrLocalized(db, "site", row, locale, ["/note", "/infra_notes", "/labor_notes"]);
}

export function overlayPermit<T extends object>(db: Database, row: T, locale: Locale): WithLocalization<T> {
  return overlayHumanOrLocalized(db, "permit", row, locale, ["/name", "/agency"]);
}

export function overlayCertification<T extends object>(db: Database, row: T, locale: Locale): WithLocalization<T> {
  return overlayHumanOrLocalized(db, "certification", row, locale, ["/name", "/agency"]);
}

// ── S11 ─────────────────────────────────────────────────────────────────────

/** gate_decision rationale/learning_capture are class-3 human text. The
 * stored rationale may wrap JSON (composeRationale), so it is never rewritten
 * by an overlay — only metadata is attached. */
export function overlayGateDecisionRow<T extends object>(row: T, locale: Locale): WithLocalization<T> {
  const paths = presentPaths(row, ["/rationale", "/learning_capture"]);
  return humanTextRow(row, locale, paths.length > 0 ? paths : ["/rationale"]);
}

/** ic_review_step_record latest row: overlay the parsed payload note when
 * localized rows exist, otherwise attach the human/legacy metadata. */
export function overlayIcReviewStepRow<T extends object>(db: Database, row: T, locale: Locale): WithLocalization<T> {
  const record = asRow(row);
  const rawPayload = typeof record.payload_json === "string" ? record.payload_json : null;
  let parsed: Row | null = null;
  if (rawPayload) {
    try {
      const candidate = JSON.parse(rawPayload) as unknown;
      if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) parsed = candidate as Row;
    } catch {
      parsed = null;
    }
  }
  if (hasLocalizedRows(db, "ic_review_step_record", String(record.id))) {
    const payload = {
      ...record,
      ...(parsed ? { payload: parsed } : {}),
      ...(parsed?.note ? { note: parsed.note } : {}),
    };
    const overlaid = overlayLocalized(payload, "ic_review_step_record", String(record.id), locale, {
      db,
      sourceLocaleHint: localeOf(row),
    }) as WithLocalization<Row>;
    const nextParsed = parsed
      ? { ...parsed, ...(typeof overlaid.note === "string" ? { note: overlaid.note } : {}) }
      : null;
    const nextPayload = (overlaid.payload as Row | undefined) ?? nextParsed;
    return {
      ...row,
      ...(nextPayload && nextPayload !== parsed ? { payload_json: JSON.stringify(nextPayload) } : {}),
      _localization: overlaid._localization,
    } as WithLocalization<T>;
  }
  const paths = parsed?.note ? ["/note"] : [];
  return humanTextRow(row, locale, paths);
}

// ── S12 ─────────────────────────────────────────────────────────────────────

export function overlayMilestoneRow<T extends object>(db: Database, row: T, locale: Locale): WithLocalization<T> {
  return overlayHumanOrLocalized(db, "project_milestone", row, locale, ["/title", "/notes"]);
}

export function overlayPartnerFindingRow<T extends object>(db: Database, row: T, locale: Locale): WithLocalization<T> {
  return overlayHumanOrLocalized(db, "partner_dd_finding", row, locale, ["/description"]);
}

export function overlayTransitionDecisionRow<T extends object>(
  db: Database,
  row: T,
  locale: Locale,
): WithLocalization<T> {
  return overlayHumanOrLocalized(db, "venture_transition_decision", row, locale, [
    "/rationale",
    "/learning_capture",
    "/tranche_condition",
    "/core_handoff",
    "/divest_plan",
  ]);
}
