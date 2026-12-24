// Korean display catalog for the M&A sub-track DD checklists (UX round 2, R2-B item 5).
// Display only: the checklist yaml files, item ids and every stored judgement stay untouched.
// The English source text remains available (tooltip / developer detail) so a reviewer can
// always check a translation against the governing text. Unlisted items fall back to the source.

import { catalogText } from "./localization/prose.ts";

/** Display text for a checklist item in the viewer locale; falls back to the source text. */
export function checklistDisplayText(
  checklistId: string,
  itemId: string,
  source: string,
  locale = "ko",
): { text: string; translated: boolean } {
  const text = catalogText(locale, `components.ddChecklist.items.${checklistId}.${itemId}`);
  if (text && text !== `components.ddChecklist.items.${checklistId}.${itemId}`) {
    return { text, translated: true };
  }
  return { text: source, translated: false };
}

/** Korean display text for a checklist item; the source text when no translation exists. */
export function koChecklistText(
  checklistId: string,
  itemId: string,
  source: string,
): { text: string; translated: boolean } {
  return checklistDisplayText(checklistId, itemId, source, "ko");
}

/** Why an item has no waiver path (shown on the row, not only in a tooltip). */
export function nonWaivableReason(checklistId: string, itemId: string, locale = "ko"): string {
  if (itemId === "bf-01") return catalogText(locale, "components.ddChecklist.noWaiver.bf01");
  if (itemId === "bf-02") return catalogText(locale, "components.ddChecklist.noWaiver.bf02");
  if (itemId === "bf-03") return catalogText(locale, "components.ddChecklist.noWaiver.bf03");
  return catalogText(locale, "components.ddChecklist.noWaiver.generic", { checklistId, itemId });
}
