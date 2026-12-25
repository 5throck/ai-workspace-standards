// @version 1.0.0
/** Small string helpers for text that goes into regular expressions or plain-text views. */

/** Escapes every regular-expression metacharacter, so `value` matches literally. */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Removes `<...>` tags in one linear pass: same result as replacing `/<[^>]*>/g`, without
 * rescanning the rest of the input for every `<` that is never closed.
 * `minInner` 1 keeps an empty `<>`, as `/<[^>]+>/g` does.
 */
export function stripTags(value: string, replacement = "", minInner: 0 | 1 = 0): string {
  let out = "";
  let copied = 0;
  let open = value.indexOf("<");
  while (open !== -1) {
    const close = value.indexOf(">", open + 1);
    if (close === -1) break;
    if (close - open - 1 >= minInner) {
      out += value.slice(copied, open) + replacement;
      copied = close + 1;
    }
    open = value.indexOf("<", close + 1);
  }
  return out + value.slice(copied);
}
