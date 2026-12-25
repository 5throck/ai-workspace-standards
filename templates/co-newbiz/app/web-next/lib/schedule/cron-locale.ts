// cronstrue human-preview locale: map the registry UI locale to cronstrue's
// i18n locale key without hard-coded `locale === "en" ? ...` branches in
// every schedule component.
import { defaultLocale, getLocaleEntry } from "../../i18n/config.ts";

export function cronstrueLocale(locale: string): string {
  const entry = getLocaleEntry(locale);
  if (entry && entry.status !== "retired") return entry.code;
  const base = typeof locale === "string" ? locale.split("-")[0] : "";
  const baseEntry = base ? getLocaleEntry(base) : undefined;
  if (baseEntry && baseEntry.status !== "retired") return baseEntry.code;
  return defaultLocale;
}
