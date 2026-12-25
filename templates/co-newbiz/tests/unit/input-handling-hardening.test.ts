import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseCalibrateItems } from "../../app/web-next/lib/calibrate-request.ts";
import { reliabilityForSource } from "../../app/web-next/lib/dd-checklist-tailor.ts";
import { findPositionMeta, removePositionMeta, stripCommentDelimiters } from "../../app/web-next/lib/position-meta.ts";
import { stripCitationMarkers } from "../../app/web-next/lib/value-chain-proposals.ts";
import { parseDdgLiteResults, parseDdgResults } from "../../app/web-next/lib/web-research.ts";

const ITEM = {
  from_industry_id: "01JNOINDUSTRY00000000000",
  to_industry_id: "demo-gf-industry",
  from_series_id: "ecos:721Y001:5020000",
  to_series_id: "kofia:corp-public-unsecured:A:3y",
  period_from: "2024-01",
  period_to: "2025-12",
};

describe("calibrate request fields", () => {
  test("accepts the stored id shapes and an optional free-text reference", () => {
    expect(parseCalibrateItems([ITEM])).toEqual([ITEM]);
    expect(parseCalibrateItems([{ ...ITEM, evidence_ref: "보고서 2025 (p.3)" }])?.[0].evidence_ref).toBe(
      "보고서 2025 (p.3)",
    );
    expect(parseCalibrateItems([{ ...ITEM, evidence_ref: "" }])).toEqual([ITEM]);
  });

  test("rejects values outside the allowed shapes", () => {
    for (const bad of [
      { from_series_id: "a b" },
      { from_series_id: "a&b" },
      { to_industry_id: "-x" },
      { to_industry_id: 1 },
      { period_from: "2024" },
      { period_to: "2024-13" },
      { evidence_ref: "-x" },
      { evidence_ref: "a\nb" },
      { evidence_ref: ["a"] },
    ]) {
      expect(parseCalibrateItems([{ ...ITEM, ...bad }])).toBeNull();
    }
    expect(parseCalibrateItems([null])).toBeNull();
    expect(parseCalibrateItems("abc")).toBeNull();
  });

  test("API route child-process options", () => {
    for (const route of ["proxy-chain/calibrate", "reports"]) {
      const source = readFileSync(
        join(import.meta.dir, "../../app/web-next/app/api/projects/[id]", route, "route.ts"),
        "utf8",
      );
      expect(source.match(/shell:[^,\n]*/g)).toEqual(["shell: false"]);
    }
  });
});

describe("position text handling", () => {
  test("statement text is normalized", () => {
    const out = stripCommentDelimiters("<!<!----a---->>");
    expect(out).not.toContain("<!--");
    expect(out).not.toContain("-->");
    expect(stripCommentDelimiters("a -> b - c! <d>")).toBe("a -> b - c! <d>");
  });

  test("the last tail is the one read", () => {
    const text = 'x <!--position-meta:{"n":1}-->\ny\n<!--position-meta:{"n":2}-->';
    expect(findPositionMeta(text)?.json).toBe('{"n":2}');
    expect(removePositionMeta(text)).toBe('x <!--position-meta:{"n":1}-->\ny');
  });

  test("a payload string that contains the opener still parses", () => {
    const meta = { error: "<!--position-meta:{}-->" };
    const tail = findPositionMeta(`x\n<!--position-meta:${JSON.stringify(meta)}-->`);
    expect(JSON.parse(tail?.json ?? "")).toEqual(meta);
  });

  test("text after the tail does not hide it", () => {
    expect(findPositionMeta('<!--position-meta:{"n":1}-->\nthanks')?.json).toBe('{"n":1}');
    expect(findPositionMeta("no tail")).toBeNull();
  });
});

describe("text processing", () => {
  test("citation markers are removed", () => {
    expect(stripCitationMarkers("배터리 [1] [2] 소재[3]")).toBe("배터리 소재");
    const started = performance.now();
    stripCitationMarkers(`a${" ".repeat(80_000)}b`);
    expect(performance.now() - started).toBeLessThan(500);
  });

  test("source grades match whole domains or their subdomains", () => {
    expect(reliabilityForSource("https://kosis.kr/x")).toBe("A");
    expect(reliabilityForSource("https://opendart.fss.or.kr/x")).toBe("A");
    expect(reliabilityForSource("https://www.ft.com/x")).toBe("B");
    expect(reliabilityForSource("https://ey.com/x")).toBe("B");
    for (const url of ["https://microsoft.com", "https://honey.com", "https://kosis.example.com"]) {
      expect(reliabilityForSource(url)).toBe("C");
    }
  });

  test("entities are decoded once", () => {
    const full = parseDdgResults('<a class="result__a" href="https://example.com/a">&amp;lt;b</a>');
    expect(full[0].title).toBe("&lt;b");
    const lite = parseDdgLiteResults('<a class="result-link" href="https://example.com/a">&amp;quot;</a>');
    expect(lite[0].title).toBe("&quot;");
  });
});
