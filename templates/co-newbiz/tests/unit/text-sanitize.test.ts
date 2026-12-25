import { describe, expect, test } from "bun:test";
import { escapeRegExp, stripTags } from "../../app/web-next/lib/text-sanitize.ts";
import { quoteWindowsArg } from "../../app/web-next/lib/windows-arg.ts";

/** Every string up to `length` over the characters that matter for tag removal. */
function* strings(length: number, prefix = ""): Generator<string> {
  yield prefix;
  if (prefix.length === length) return;
  for (const c of ["<", ">", "a", " "]) yield* strings(length, prefix + c);
}

describe("stripTags", () => {
  test("matches the regular expressions it replaces on all short inputs", () => {
    for (const s of strings(7)) {
      expect(stripTags(s)).toBe(s.replace(new RegExp("<[^>]*>", "g"), ""));
      expect(stripTags(s, " ")).toBe(s.replace(new RegExp("<[^>]*>", "g"), " "));
      expect(stripTags(s, "", 1)).toBe(s.replace(new RegExp("<[^>]+>", "g"), ""));
    }
  });
});

describe("escapeRegExp", () => {
  test("makes every metacharacter literal", () => {
    const raw = "a.b*c+d?e^f$g{h}i(j)k|l[m]n\\o";
    expect(new RegExp(`^${escapeRegExp(raw)}$`).test(raw)).toBe(true);
  });
});

describe("quoteWindowsArg", () => {
  test("wraps plain paths and keeps inner backslashes", () => {
    expect(quoteWindowsArg("C:\\data\\my file.yaml")).toBe('"C:\\data\\my file.yaml"');
    expect(quoteWindowsArg("--locale")).toBe('"--locale"');
    expect(quoteWindowsArg("")).toBe('""');
  });
  test("doubles backslashes before a quote and before the closing quote", () => {
    expect(quoteWindowsArg('a"b')).toBe('"a\\"b"');
    expect(quoteWindowsArg('a\\"b')).toBe('"a\\\\\\"b"');
    expect(quoteWindowsArg("C:\\dir\\")).toBe('"C:\\dir\\\\"');
  });
});
