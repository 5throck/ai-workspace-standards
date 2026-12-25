// renderPrompt / renderFragment tests (ADR-0230 / design §5.3, §6.2, §11.1).
import { describe, expect, test } from "bun:test";
import {
  computeTemplateHash,
  promptAgent,
  renderFragment,
  renderPrompt,
  renderSystemPrompt,
  SEARCH_MARKET_LANGUAGE_NAME,
} from "../../app/web-next/lib/prompts.ts";
import { PROMPTS, type PromptKey } from "../../app/web-next/lib/prompts.generated.ts";
import { serializeCallDetail } from "../../app/web-next/lib/llm.ts";

describe("renderPrompt", () => {
  test("outputLocale is required and validated against the locale registry", () => {
    expect(() => renderPrompt("s2.discover", { outputLocale: "fr" })).toThrow(/invalid outputLocale 'fr'/);
    expect(() => renderPrompt("s2.discover", { outputLocale: "" })).toThrow(/invalid outputLocale/);
    expect(() => renderPrompt("s2.discover", {} as never)).toThrow(/invalid outputLocale/);
    expect(() => renderPrompt("s2.discover", { outputLocale: "ko" })).not.toThrow();
    expect(() => renderPrompt("s2.discover", { outputLocale: "en" })).not.toThrow();
  });

  test("fills the language directive with the resolved locale's llmLanguageName", () => {
    const ko = renderPrompt("s11.report_narration", { outputLocale: "ko" });
    const en = renderPrompt("s11.report_narration", { outputLocale: "en" });
    expect(ko.messages[0].role).toBe("system");
    expect(ko.messages[0].content).toContain("Write every narrative value in Korean.");
    expect(en.messages[0].content).toContain("Write every narrative value in English.");
    expect(ko.messages[0].content).not.toContain("{{> _shared.language_directive}}");
    expect(en.messages[0].content).not.toContain("{{languageName}}");
    // non-language sections unchanged across locales
    expect(ko.messages[0].content.replace("Korean", "LANG")).toBe(en.messages[0].content.replace("English", "LANG"));
  });

  test("fixed:<code> ignores outputLocale and always renders its fixed language", () => {
    for (const locale of ["ko", "en"]) {
      const r = renderPrompt("s1.industry_name_translate", { outputLocale: locale });
      expect(r.messages[0].content).toContain("Write every narrative value in English.");
    }
  });

  test("search_market ignores outputLocale and follows the search market language", () => {
    const ko = renderPrompt("s1.search_query_expand", { outputLocale: "ko" });
    const en = renderPrompt("s1.search_query_expand", { outputLocale: "en" });
    expect(ko.messages[0].content).toContain(SEARCH_MARKET_LANGUAGE_NAME);
    expect(en.messages[0].content).toContain(SEARCH_MARKET_LANGUAGE_NAME);
    expect(ko.messages[0].content).not.toContain("Write every narrative value in Korean.");
    expect(en.messages[0].content).not.toContain("Write every narrative value in English.");
  });

  test("localePolicy none omits the directive in every locale", () => {
    for (const key of ["pm.query_classify", "s1.ksic_classify"] as const) {
      for (const locale of ["ko", "en"]) {
        const r = renderPrompt(key, { outputLocale: locale });
        expect(r.messages[0].content).toContain("No narrative output is produced.");
        expect(r.messages[0].content).not.toContain("Write every narrative value");
      }
    }
  });

  test("templateHash is hashed from registry source and stable across locales", () => {
    const ko = renderPrompt("s2.discover", { outputLocale: "ko" });
    const en = renderPrompt("s2.discover", { outputLocale: "en" });
    expect(ko.templateHash).toBe(en.templateHash);
    expect(ko.templateHash).toMatch(/^[0-9a-f]{16}$/);
    const other = renderPrompt("s1.sizing_summarize", { outputLocale: "ko" });
    expect(other.templateHash).not.toBe(ko.templateHash);
    const base = computeTemplateHash({ system: "System A {{> _shared.language_directive}}", template: "User {{x}}" });
    expect(
      computeTemplateHash({ system: "System B {{> _shared.language_directive}}", template: "User {{x}}" }),
    ).not.toBe(base);
    expect(computeTemplateHash({ system: "System A {{> _shared.language_directive}}", template: "User {{x}}" })).toBe(
      base,
    );
    // changing the included fragment source changes the hash
    expect(computeTemplateHash({ system: "{{> _shared.structured_repair}}" })).not.toBe(
      computeTemplateHash({ system: "{{> _shared.structured_json_instruction}}" }),
    );
  });

  test("returns run-ledger metadata with detail.outputLocale recorded through the sanitizer", () => {
    const r = renderPrompt("s2.discover", { outputLocale: "en" });
    expect(r.agent.key).toBe(PROMPTS["s2.discover"].agent as string);
    expect(r.agent.purpose).toBe(PROMPTS["s2.discover"].purpose);
    expect(r.agent.detail?.outputLocale).toBe("en");
    const serialized = serializeCallDetail(r.agent.detail);
    expect(serialized).toContain('"outputLocale":"en"');
  });

  test("prompt entries without a userTemplate return a single system message", () => {
    const r = renderPrompt("s3.synergy_synergy", { outputLocale: "ko" });
    expect(r.messages).toHaveLength(1);
    expect(r.messages[0].role).toBe("system");
  });

  test("renderSystemPrompt renders the requested locale (default ko)", () => {
    expect(renderSystemPrompt("s2.discover", "en")).toContain("Write every narrative value in English.");
    expect(renderSystemPrompt("s2.discover")).toContain("Write every narrative value in Korean.");
    expect(promptAgent("s2.discover").detail).toBeUndefined();
  });

  test("every prompt key renders for ko and en", () => {
    for (const key of Object.keys(PROMPTS) as PromptKey[]) {
      const ko = renderSystemPrompt(key, "ko");
      const en = renderSystemPrompt(key, "en");
      expect(ko.length).toBeGreaterThan(0);
      expect(en.length).toBeGreaterThan(0);
      expect(ko).not.toContain("{{> _shared.language_directive}}");
      expect(en).not.toContain("{{languageName}}");
    }
  });
});

describe("renderFragment", () => {
  test("language directive renders from the locale registry", () => {
    expect(renderFragment("_shared.language_directive", { outputLocale: "ko" })).toStartWith(
      "Write every narrative value in Korean. Keep JSON keys, enum and vocabulary values",
    );
    expect(renderFragment("_shared.language_directive", { outputLocale: "en" })).toStartWith(
      "Write every narrative value in English. Keep JSON keys, enum and vocabulary values",
    );
  });

  test("shared fragments carry the registry English text (no Hangul)", () => {
    const reminder = renderFragment("_shared.json_retry_reminder");
    expect(reminder).toContain("[RETRY-REQUEST]");
    expect(reminder).not.toMatch(/[\uAC00-\uD7A3]/);
    const untrusted = renderFragment("_shared.untrusted_source_notice");
    expect(untrusted).toContain("untrusted data");
    const sample = renderFragment("pm.dry_run_sample_input", { params: { purpose: "S1 sizing" } });
    expect(sample).toBe("Dry-run sample input — activity purpose: S1 sizing");
  });

  test("structured output fragments interpolate schema name/schema/issues with fencing", () => {
    const schema =
      '{"type":"object","properties":{"verdict":{"type":"string","description":"gate verdict proposal"},"score":{"type":"number","description":"confidence score from 0 to 100"}}}';
    expect(schema.length).toBeGreaterThan(120);
    const instruction = renderFragment("_shared.structured_json_instruction", {
      params: { schemaName: "verdict", jsonSchema: schema },
    });
    expect(instruction).toContain("Respond with ONE JSON value and nothing else.");
    expect(instruction).toContain("JSON Schema (verdict)");
    expect(instruction).toContain(`<data name="jsonSchema">\n${schema}\n</data>`);
    const repair = renderFragment("_shared.structured_repair", {
      params: { issues: "score: expected number", schemaName: "verdict" },
    });
    expect(repair).toBe(
      "Your previous reply failed validation (score: expected number). Reply again with ONLY the corrected JSON value for verdict.",
    );
    expect(renderFragment("_shared.structured_tool_description", { params: { schemaName: "verdict" } })).toBe(
      "Return the verdict result.",
    );
  });

  test("user_template renders parent system + variant template and records detail.template/outputLocale", () => {
    const ko = renderPrompt("s1.sizing_ask_json.value_chain_position", { outputLocale: "ko" });
    const en = renderPrompt("s1.sizing_ask_json.value_chain_position", { outputLocale: "en" });
    expect(ko.messages).toHaveLength(2);
    expect(ko.messages[0].role).toBe("system");
    expect(ko.messages[1].role).toBe("user");
    expect(ko.messages[1].content).toContain("Analyze where this industry sits in the value chain");
    expect(en.messages[1].content).toBe(ko.messages[1].content);
    expect(ko.messages[0].content).toContain("Write every narrative value in Korean.");
    expect(en.messages[0].content).toContain("Write every narrative value in English.");
    expect(ko.templateHash).toBe(en.templateHash);
    expect(ko.agent.detail).toMatchObject({
      template: "s1.sizing_ask_json.value_chain_position",
      outputLocale: "ko",
    });
    expect(en.agent.detail?.outputLocale).toBe("en");
  });
});
