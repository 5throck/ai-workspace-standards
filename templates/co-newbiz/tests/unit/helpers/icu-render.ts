// Test helper — render a catalog ICU message through the same IntlMessageFormat
// engine next-intl uses, so plural/select assertions check rendered text.
import { IntlMessageFormat } from "../../../app/web-next/node_modules/intl-messageformat";

export function renderIcuMessage(template: string, locale: string, values: Record<string, unknown> = {}): string {
  return new IntlMessageFormat(template, locale).format(values) as string;
}
