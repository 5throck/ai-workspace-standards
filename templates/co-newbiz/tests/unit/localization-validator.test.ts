// Translation validator (ADR-0230 / design §9.3, §11.2) and the
// i18n.localize_fields prompt policy (design §9.3, §12 row 8).
import { describe, expect, test } from "bun:test";
import { validateTranslation } from "../../app/web-next/lib/localization/validator.ts";
import { promptAgent, renderPrompt, renderSystemPrompt } from "../../app/web-next/lib/prompts.ts";
import { buildPromptGroups, promptGroupOf } from "../../app/web-next/lib/flow-prompt-groups.ts";
import { PM_CATALOG } from "../../app/web-next/lib/pm-catalog.generated.ts";

const SOURCE = {
  "/matrix/limitations/0":
    "시장 규모는 12.5% 성장했습니다 [U1] [[needs_verification]] (https://example.com/a) — KSIC 2611, prompt_improvement.",
};
const GOOD_EN =
  "Market size grew 12.5% [U1] [[needs_verification]] (https://example.com/a) — KSIC 2611, prompt_improvement.";

describe("validateTranslation — deterministic checks", () => {
  test("accepts a faithful translation preserving the machine contract", () => {
    const result = validateTranslation({
      source: SOURCE,
      target: { "/matrix/limitations/0": GOOD_EN },
      targetLocale: "en",
    });
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
    expect(result.target).toEqual({ "/matrix/limitations/0": GOOD_EN });
  });

  test("rejects missing/extra keys and non-string values", () => {
    const missing = validateTranslation({ source: SOURCE, target: {}, targetLocale: "en" });
    expect(missing.ok).toBe(false);
    expect(missing.violations.map((v) => v.code)).toContain("key_set");
    const extra = validateTranslation({
      source: SOURCE,
      target: { "/matrix/limitations/0": GOOD_EN, "/extra": "added" },
      targetLocale: "en",
    });
    expect(extra.violations.map((v) => v.code)).toContain("key_set");
    const type = validateTranslation({
      source: SOURCE,
      target: { "/matrix/limitations/0": 12 },
      targetLocale: "en",
    });
    expect(type.violations.map((v) => v.code)).toContain("value_type");
    const notObject = validateTranslation({ source: SOURCE, target: "nope", targetLocale: "en" });
    expect(notObject.violations[0]?.code).toBe("invalid_json");
  });

  test("rejects dropped/changed numbers, marker tokens, URLs, citation tags and contract code tokens", () => {
    const cases: Array<{ target: string; code: string }> = [
      { target: GOOD_EN.replace("12.5%", "13%"), code: "numbers" },
      { target: GOOD_EN.replace("[[needs_verification]]", ""), code: "markers" },
      { target: GOOD_EN.replace("https://example.com/a", "https://example.com/b"), code: "urls" },
      { target: GOOD_EN.replace("[U1]", ""), code: "citations" },
      { target: GOOD_EN.replace("prompt_improvement", "프롬프트 개선"), code: "code_tokens" },
    ];
    for (const { target, code } of cases) {
      const result = validateTranslation({
        source: SOURCE,
        target: { "/matrix/limitations/0": target },
        targetLocale: "en",
      });
      expect(result.ok, code).toBe(false);
      expect(
        result.violations.map((v) => v.code as string),
        code,
      ).toContain(code);
    }
  });

  test("rejects text added outside the source (length and sentence heuristics) and empty values", () => {
    const long = validateTranslation({
      source: SOURCE,
      target: { "/matrix/limitations/0": `${GOOD_EN} ${"extra commentary ".repeat(80)}` },
      targetLocale: "en",
    });
    expect(long.violations.map((v) => v.code)).toContain("added_text");
    const sentences = validateTranslation({
      source: { "/x": "One sentence." },
      target: { "/x": "One sentence. Two. Three. Four. Five. Six." },
      targetLocale: "en",
    });
    expect(sentences.violations.map((v) => v.code)).toContain("added_text");
    const empty = validateTranslation({
      source: { "/x": "Source text." },
      target: { "/x": "   " },
      targetLocale: "en",
    });
    expect(empty.violations.map((v) => v.code)).toContain("empty");
  });

  test("en target-script plausibility rejects long Hangul runs but tolerates a short proper noun", () => {
    const korean = validateTranslation({
      source: SOURCE,
      target: {
        "/matrix/limitations/0":
          "시장 규모는 12.5% 성장했습니다 [U1] [[needs_verification]] (https://example.com/a) — KSIC 2611, prompt_improvement.",
      },
      targetLocale: "en",
    });
    expect(korean.ok).toBe(false);
    expect(korean.violations.map((v) => v.code)).toContain("script_plausibility");
    const properNoun = validateTranslation({
      source: { "/x": "삼성전자 시장은 5% 성장." },
      target: { "/x": "The 삼성전자 market grew 5%." },
      targetLocale: "en",
    });
    expect(properNoun.ok).toBe(true);
  });
});

describe("i18n.localize_fields prompt", () => {
  test("renders the target locale as the fixed output language for mo and en", () => {
    const fields = JSON.stringify({ "/matrix/limitations/0": "한계 설명" });
    const toEn = renderPrompt("i18n.localize_fields", { outputLocale: "en", params: { fields } });
    const toKo = renderPrompt("i18n.localize_fields", { outputLocale: "ko", params: { fields } });
    expect(toEn.messages[0].role).toBe("system");
    expect(toEn.messages[0].content).toContain("Write every narrative value in English.");
    expect(toKo.messages[0].content).toContain("Write every narrative value in Korean.");
    expect(toEn.messages[1]?.role).toBe("user");
    expect(toEn.messages[1]?.content).toContain('"/matrix/limitations/0"');
    expect(toEn.agent.key).toBe("i18n-specialist");
    expect(toEn.agent.detail?.outputLocale).toBe("en");
    expect(toKo.agent.detail?.outputLocale).toBe("ko");
    expect(toEn.templateHash).toBe(toKo.templateHash);
    expect(renderSystemPrompt("i18n.localize_fields", "en")).not.toMatch(/[\uAC00-\uD7A3]/);
    const system = renderSystemPrompt("i18n.localize_fields", "en");
    expect(system).toContain("never spell a source digit out as a word");
    expect(system).toContain("If the source writes a number as a word");
    expect(system).toContain("Keep every date component as a separate digit");
    expect(promptAgent("i18n.localize_fields").key).toBe("i18n-specialist");
  });

  test("is visible in the Flow Console platform prompt group and dry-runnable", () => {
    const entry = (PM_CATALOG as Record<string, { activityId: string | null; stageId: string | null }>)[
      "i18n.localize_fields"
    ];
    expect(entry).toBeDefined();
    expect(promptGroupOf(entry as never)).toBe("platform");
    const platform = buildPromptGroups().find((group) => group.id === "platform");
    const row = platform?.prompts.find((p) => p.key === "i18n.localize_fields");
    expect(row).toBeDefined();
    expect(row?.agentKey).toBe("i18n-specialist");
    expect(row?.dryRun.eligible).toBe(true);
  });
});
