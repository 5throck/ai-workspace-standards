// @version 1.0.0
/**
 * sanitize-strings.ts — shared fixed-point HTML stripping + quoted-string escaping
 * helpers (CodeQL fleet-wide sanitization fixes, 2026-12-05).
 *
 * Idempotent HTML-comment removal (CodeQL js/incomplete-multi-character-sanitization).
 * A single `.replace(/<!--[\s\S]*?-->/g, "")` pass can leave a comment marker behind
 * when the input nests delimiters (e.g. "<!<!---->-->" reduces to "<!---->" in one
 * pass, which still contains "<!--"). Looping to a fixed point closes that gap.
 */
/** Apply `re` repeatedly until a pass makes no further change (fixed point). */
function replaceUntilStable(input: string, re: RegExp, replacement: string | ((match: string) => string)): string {
  let previous: string;
  let current = input;
  do {
    previous = current;
    current = previous.replace(re, replacement as never);
  } while (current !== previous);
  return current;
}

export function stripHtmlComments(input: string): string {
  return replaceUntilStable(input, /<!--[\s\S]*?-->/g, "");
}

/**
 * Strip `<script>...</script>` (and optionally other) blocks (CodeQL
 * js/incomplete-multi-character-sanitization: a single pass can leave a tag behind on
 * nested/overlapping input, e.g. "<scr<script>ipt>payload</script>t>" reduces to
 * "<script>payload</script>t>" in one pass). Also tolerates whitespace before the
 * closing `>` (js/bad-tag-filter: `</script >` is valid HTML and a strict `</script>`
 * literal won't match it). `tags` defaults to just `script`; pass e.g. `["script","style"]`
 * to strip both in one call.
 */
/**
 * Strip all HTML tags (CodeQL js/incomplete-multi-character-sanitization: a single
 * `.replace(/<[^>]+>/g, "")` pass can leave a tag behind on nested/overlapping input).
 */
export function stripAllTags(input: string, replacement = ""): string {
  return replaceUntilStable(input, /<[^>]+>/g, replacement);
}

export function stripTagBlocks(
  input: string,
  tags: string[] = ["script"],
  replacement: string | ((match: string) => string) = "",
): string {
  const alt = tags.join("|");
  return replaceUntilStable(input, new RegExp(`<(${alt})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`, "gi"), replacement);
}

/**
 * Escape a string for embedding inside a double-quoted YAML/JSON-ish string literal
 * (CodeQL js/incomplete-sanitization: escaping `"` without first escaping `\` lets an
 * input ending in a backslash swallow the closing quote and break out of the string —
 * e.g. input `a\` embedded naively as `"a\"` no longer closes).
 */
export function escapeQuotedString(input: string): string {
  return input.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}
