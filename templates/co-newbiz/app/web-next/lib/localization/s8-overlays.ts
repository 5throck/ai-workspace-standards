// S8 localization read overlays (design 2026-12-19-multilingual-coverage §8
// S8). The S8 stored artifacts are row-backed (`table_row` manifest entities)
// and nested inside the business-case read model, so these helpers apply the
// manifest read path to each case/line/simulation/component row without
// mutating the stored records.
import type { Database } from "bun:sqlite";
import type { Locale } from "../../i18n/config.ts";
import type { BusinessCaseView, LineRow, SimulationRow } from "../business-case.ts";
import type { TargetCostRow } from "../target-costing.ts";
import { overlayLocalized, type OverlaidPayload } from "./read.ts";

type WithLocalization = { _localization?: unknown };

function overlayNested<T extends object>(
  db: Database,
  entityType: string,
  row: T & { id: string },
  locale: Locale,
): T & WithLocalization {
  if (!row || typeof row.id !== "string" || row.id === "") return row as T & WithLocalization;
  return overlayLocalized(row, entityType, row.id, locale, { db }) as T & WithLocalization;
}

/** Overlay a business-case view: the model name, each line's name/note and
 * each simulation's note. Lines/simulations keep their own `_localization`. */
export function overlayBusinessCaseView(
  db: Database,
  view: BusinessCaseView,
  locale: Locale,
): BusinessCaseView & WithLocalization {
  const model = overlayLocalized(view, "business_case_model", view.id, locale, { db }) as BusinessCaseView &
    WithLocalization;
  const lines = view.lines.map((line) =>
    overlayNested(db, "business_case_line", line as LineRow & { id: string }, locale),
  );
  const simulations = view.simulations.map((sim) =>
    overlayNested(db, "valuation_simulation", sim as SimulationRow & { id: string }, locale),
  );
  return { ...model, lines, simulations };
}

export function overlayBusinessCaseViews<T extends BusinessCaseView>(
  db: Database,
  views: readonly T[],
  locale: Locale,
): Array<T & WithLocalization> {
  return views.map((view) => overlayBusinessCaseView(db, view, locale) as T & WithLocalization);
}

/** Overlay one target-costing analysis row (rationale + lever items). */
export function overlayTargetCostRow<T extends TargetCostRow>(
  db: Database,
  row: T | null,
  locale: Locale,
): (T & WithLocalization) | null {
  if (!row) return null;
  return overlayLocalized(row, "target_costing_analysis", row.id, locale, { db }) as T & WithLocalization;
}

interface WaccComponentLike {
  key: string;
  rationale: string | null;
  assumption_id?: string | null;
  _localization?: unknown;
}

/** Overlay stored CAPM component rationales. Rows without an assumption id
 * (derived UI-only components) are returned unchanged. */
export function overlayWaccComponents<T extends WaccComponentLike>(
  db: Database,
  components: readonly T[],
  locale: Locale,
): T[] {
  return components.map((component) => {
    const id = component.assumption_id;
    if (typeof id !== "string" || id === "" || component.rationale == null) return component;
    return overlayLocalized(component as unknown as Record<string, unknown>, "wacc_component", id, locale, {
      db,
    }) as unknown as T;
  });
}

export type { OverlaidPayload };
