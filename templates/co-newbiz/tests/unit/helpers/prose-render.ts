// Test helper — render ProseRef codes in the Korean master locale so legacy
// assertions about the default-locale text keep checking the same wording.
import { createProseTranslator } from "../../../app/web-next/lib/localization/server-prose.ts";
import { renderProseValue, renderSummaryValue, type ProseValue } from "../../../app/web-next/lib/localization/prose.ts";

const ko = createProseTranslator("ko");

export function proseKo(value: any): string {
  return renderProseValue(value ?? "", ko);
}

export function proseListKo(values: any, sep = ""): string {
  if (!Array.isArray(values)) return "";
  return (values as ReadonlyArray<any>).map((v) => proseKo(v)).join(sep);
}

export function summaryKo(
  s: { summary?: string; summaryCodes?: ReadonlyArray<ProseValue> } | undefined | null,
): string {
  return renderSummaryValue(s, ko);
}

export function pendingKo(s: { pendingInputs?: ReadonlyArray<ProseValue> } | undefined | null): string[] {
  return (s?.pendingInputs ?? []).map((p) => proseKo(p));
}
