// @version 1.0.0
/**
 * Quotes one argument for a Windows command line (MSVC argv rules): backslashes are literal
 * except before a double quote, so a run before a quote or before the closing quote is doubled.
 * Does not stop cmd.exe `%VAR%` expansion; pass only paths and flags the program itself built.
 */
export function quoteWindowsArg(value: string): string {
  const body = value.replace(/(\\*)("|$)/g, (_match, slashes: string, quote: string) => {
    return `${slashes}${slashes}${quote ? '\\"' : ""}`;
  });
  return `"${body}"`;
}
