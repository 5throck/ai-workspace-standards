// S1 write-path prompt locale tests (ADR-0230 / design
// 2026-12-16-llm-output-locale §5.1-5.3, §6.1-6.3, §11.1, §12 row 6).
//
// Every S1 instruction lives in the English registry; the system directive is
// filled from the resolved output locale (ko default, en, fixed:en,
// search_market, none). These tests pin the ko/en render split, template
// metadata/hash stability, data fencing and the tightened Hangul allowlist.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  FRAGMENTS,
  PROMPTS,
  TEMPLATES,
  type PromptKey,
  type TemplateKey,
} from "../../app/web-next/lib/prompts.generated.ts";
import { promptParams, renderPrompt, SEARCH_MARKET_LANGUAGE_NAME } from "../../app/web-next/lib/prompts.ts";

const HANGUL_RE = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/;

function sampleParams(key: PromptKey | TemplateKey): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const decl of promptParams(key)) {
    if ((decl.source ?? "caller") !== "caller") continue;
    if (decl.type === "boolean") out[decl.name] = false;
    else if (decl.type === "number") out[decl.name] = 1;
    else out[decl.name] = "sample";
  }
  return out;
}

const S1_REQUEST_PROMPT_KEYS = [
  "s1.sizing_summarize",
  "s1.search_reference_verify",
] as const satisfies readonly PromptKey[];

const S1_REQUEST_TEMPLATE_KEYS = [
  ...Object.keys(TEMPLATES).filter(
    (key) => key.startsWith("s1.sizing_ask_json.") || key.startsWith("s1.search_excerpt_extract."),
  ),
] as TemplateKey[];

const SYSTEM_ONLY_PARENTS = ["s1.sizing_ask_json", "s1.search_excerpt_extract"] as const satisfies readonly PromptKey[];

describe("S1 prompt registry entries render English instructions per localePolicy", () => {
  test("request-policy S1 keys keep the English user instruction identical in ko and en while the directive switches language", () => {
    for (const key of [...S1_REQUEST_PROMPT_KEYS, ...S1_REQUEST_TEMPLATE_KEYS]) {
      const params = sampleParams(key);
      const ko = renderPrompt(key, { outputLocale: "ko", params });
      const en = renderPrompt(key, { outputLocale: "en", params });
      expect(ko.messages).toHaveLength(2);
      expect(en.messages).toHaveLength(2);
      expect(ko.messages[0].role).toBe("system");
      expect(ko.messages[1].role).toBe("user");
      expect(ko.messages[0].content).toContain("Write every narrative value in Korean.");
      expect(en.messages[0].content).toContain("Write every narrative value in English.");
      expect(en.messages[1].content).toBe(ko.messages[1].content);
      expect(ko.messages[1].content).not.toMatch(HANGUL_RE);
      expect(ko.messages[1].content.length).toBeGreaterThan(20);
      expect(ko.messages[1].content).not.toContain("{{");
    }
  });

  test("parent system prompts render their English instruction with either output locale", () => {
    for (const key of SYSTEM_ONLY_PARENTS) {
      const params = sampleParams(key);
      const ko = renderPrompt(key, { outputLocale: "ko", params });
      const en = renderPrompt(key, { outputLocale: "en", params });
      expect(ko.messages).toHaveLength(1);
      expect(en.messages[1] ?? ko.messages[0]).toBeDefined();
      expect(ko.messages[0].content).toContain("Write every narrative value in Korean.");
      expect(en.messages[0].content).toContain("Write every narrative value in English.");
      expect(en.messages[0].content.replace("English", "LANG")).toBe(ko.messages[0].content.replace("Korean", "LANG"));
    }
  });

  test("fixed:en (s1.industry_name_translate) renders English for both locales", () => {
    for (const locale of ["ko", "en"]) {
      const r = renderPrompt("s1.industry_name_translate", { outputLocale: locale });
      expect(r.messages[0].content).toContain("Write every narrative value in English.");
      expect(r.agent.detail?.outputLocale).toBe(locale);
    }
  });

  test("search_market (s1.search_query_expand) ignores outputLocale and uses the search-market directive", () => {
    const ko = renderPrompt("s1.search_query_expand", { outputLocale: "ko" });
    const en = renderPrompt("s1.search_query_expand", { outputLocale: "en" });
    for (const r of [ko, en]) {
      expect(r.messages[0].content).toContain(SEARCH_MARKET_LANGUAGE_NAME);
      expect(r.messages[0].content).not.toContain("Write every narrative value in Korean.");
      expect(r.messages[0].content).not.toContain("Write every narrative value in English.");
    }
    expect(ko.messages[1].content).toBe(en.messages[1].content);
  });

  test("none (s1.ksic_classify) omits the directive in both locales", () => {
    for (const locale of ["ko", "en"]) {
      const r = renderPrompt("s1.ksic_classify", { outputLocale: locale });
      expect(r.messages[0].content).toContain("No narrative output is produced.");
      expect(r.messages[0].content).not.toContain("Write every narrative value");
      expect(r.messages[1].content).toContain("Industry name:");
    }
  });
});

describe("S1 templates, hashing, fencing and allowlist", () => {
  test("every user_template records detail.template + outputLocale and hashes identically across locales", () => {
    for (const key of Object.keys(TEMPLATES) as TemplateKey[]) {
      const params = sampleParams(key);
      const ko = renderPrompt(key, { outputLocale: "ko", params });
      const en = renderPrompt(key, { outputLocale: "en", params });
      expect(ko.templateHash).toBe(en.templateHash);
      expect(ko.templateHash).toMatch(/^[0-9a-f]{16}$/);
      expect(ko.agent.detail?.template).toBe(key);
      expect(ko.agent.detail?.outputLocale).toBe("ko");
      expect(en.agent.detail?.outputLocale).toBe("en");
    }
  });

  test("data interpolation is fenced for long/multiline params and prompts pin the marker token", () => {
    const longContext = "x".repeat(200);
    const rendered = renderPrompt("s1.sizing_summarize", {
      outputLocale: "ko",
      params: { industry: "수소 연료전지", step: 2, title: "기준 시장규모", context: longContext },
    });
    expect(rendered.messages[1].content).toContain('<data name="context">');
    expect(rendered.messages[1].content).toContain(longContext);

    const withMarker = renderPrompt("s1.sizing_ask_json", { outputLocale: "en" });
    expect(withMarker.messages[0].content).toContain('"[[needs_verification]]"');
    expect(withMarker.messages[0].content).not.toContain("unverifiedMarker");
    expect(withMarker.messages[0].content).not.toContain("검증 필요");
  });

  test("the transitional Hangul allowlist field is gone and S1 prompt entries are Hangul-free", () => {
    const ssot = JSON.parse(
      readFileSync(join(import.meta.dirname, "../../app/web-next/prompts/prompts.json"), "utf8"),
    ) as { transitionalAllowlist?: unknown; prompts: Array<{ key: string; system?: string; template?: string }> };
    expect(ssot.transitionalAllowlist).toBeUndefined();
    for (const key of ["s1.sizing_ask_json", "s1.sizing_summarize", "market.related_candidates"]) {
      const entry = ssot.prompts.find((p) => p.key === key);
      expect(entry).toBeDefined();
      expect(`${entry?.system ?? ""}${entry?.template ?? ""}`).not.toMatch(/[\uAC00-\uD7A3]/);
    }
  });

  test("shared structured tool description fragment is registered", () => {
    expect(FRAGMENTS["_shared.structured_tool_description"]).toBeDefined();
    expect(PROMPTS["s1.sizing_ask_json"].purpose).toBe("S1 시장규모 산정 — 근거 기반 도출");
  });
});
