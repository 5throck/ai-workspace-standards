// 프롬프트 레지스트리 무결성 — SSOT(prompts.json)와 생성물(prompts.generated.ts)의
// 정합성, 에이전트 키 유효성, 프롬프트 최소 품질을 기계적으로 지킨다.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FRAGMENTS, PROMPTS, type PromptKey } from "../../app/web-next/lib/prompts.generated.ts";
import { AGENT_REGISTRY } from "../../app/web-next/lib/agent-registry.generated.ts";
import { promptAgent, promptParams, renderPrompt } from "../../app/web-next/lib/prompts.ts";

const SSOT = JSON.parse(readFileSync(join(import.meta.dir, "../../app/web-next/prompts/prompts.json"), "utf-8")) as {
  prompts: Array<{
    key: string;
    kind: string;
    agent?: string | null;
    purpose?: string;
    system?: string;
    userTemplate?: string;
    text?: string;
    localePolicy?: string;
    params?: unknown[];
  }>;
};

const promptEntries = SSOT.prompts.filter((p) => p.kind === "prompt");
const fragmentEntries = SSOT.prompts.filter((p) => p.kind === "fragment");

describe("prompt registry", () => {
  test("generated module is in sync with prompts.json SSOT", () => {
    expect(Object.keys(PROMPTS).sort()).toEqual(promptEntries.map((p) => p.key).sort());
    expect(Object.keys(FRAGMENTS).sort()).toEqual(fragmentEntries.map((p) => p.key).sort());
    for (const p of promptEntries) {
      const generated = PROMPTS[p.key as PromptKey];
      expect(generated as unknown).toEqual({
        key: p.key,
        kind: "prompt",
        agent: p.agent ?? null,
        purpose: p.purpose,
        system: p.system,
        ...(p.userTemplate !== undefined ? { userTemplate: p.userTemplate } : {}),
        localePolicy: p.localePolicy,
        params: p.params ?? [],
      });
    }
    for (const f of fragmentEntries) {
      expect(FRAGMENTS[f.key as keyof typeof FRAGMENTS] as unknown).toEqual({
        key: f.key,
        kind: "fragment",
        text: f.text,
        params: f.params ?? [],
      });
    }
  });

  test("every entry has non-empty key, purpose, system, and unique keys", () => {
    const keys = SSOT.prompts.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const p of promptEntries) {
      expect(p.purpose?.length).toBeGreaterThan(0);
      expect(p.system?.length).toBeGreaterThan(0);
    }
    for (const f of fragmentEntries) {
      expect(f.text?.length).toBeGreaterThan(0);
    }
  });

  test("static agent keys exist in the agents/ roster", () => {
    const roster = new Set(AGENT_REGISTRY.map((a) => a.key));
    for (const p of promptEntries) {
      if (p.agent !== null && p.agent !== undefined) expect(roster.has(p.agent)).toBeTrue();
    }
  });

  test("promptAgent rejects runtime-agent entries without an override key", () => {
    const dyn = promptEntries.find((p) => p.agent === null);
    if (!dyn) throw new Error("the SSOT has no runtime-agent prompt entry");
    expect(() => promptAgent(dyn.key as PromptKey)).toThrow();
    expect(promptAgent(dyn.key as PromptKey, { key: "risk-officer" }).key).toBe("risk-officer");
  });

  test("promptAgent keeps the SSOT purpose and allows purpose override", () => {
    expect(promptAgent("s2.discover").purpose).toBe(PROMPTS["s2.discover"].purpose);
    expect(promptAgent("s1.sizing_summarize", { purpose: "S1 시장규모 단계 요약 — 테스트" }).purpose).toContain(
      "테스트",
    );
  });

  test("S1 data-source acquisition prompts keep stable catalog purposes and forward detail/context", () => {
    for (const [key, purpose] of [
      ["s1.search_query_expand", "S1 데이터 출처 검색 — 질의 확장"],
      ["s1.search_excerpt_extract", "S1 데이터 출처 검색 — 웹 발췌 시장규모 추출"],
      ["s1.search_reference_verify", "S1 데이터 출처 검색 — 인용 원출처 검증"],
    ] as const) {
      expect(PROMPTS[key].purpose).toBe(purpose);
      const meta = promptAgent(key, {
        contextType: "market_sizing_analysis",
        contextId: "an-1",
        detail: { search_run_id: "01J", step: "anchor", round: 2 },
      });
      expect(meta.purpose).toBe(purpose);
      expect(meta.contextType).toBe("market_sizing_analysis");
      expect(meta.contextId).toBe("an-1");
      expect(meta.detail).toEqual({ search_run_id: "01J", step: "anchor", round: 2 });
    }
  });

  test("renderPrompt fills the directive from the registry template and the migration wrappers are gone", async () => {
    for (const p of promptEntries) {
      if (p.localePolicy === "none") continue;
      const params: Record<string, string | number | boolean> = {};
      for (const decl of promptParams(p.key as PromptKey)) {
        if ((decl.source ?? "caller") !== "caller") continue;
        if (decl.type === "boolean") params[decl.name] = false;
        else if (decl.type === "number") params[decl.name] = 1;
        else params[decl.name] = "sample";
      }
      const rendered = renderPrompt(p.key as PromptKey, { outputLocale: "ko", params });
      const system = rendered.messages[0].content;
      expect(rendered.messages[0].role).toBe("system");
      expect(system).not.toContain("{{> _shared.language_directive}}");
      expect(system).not.toContain("{{languageName}}");
      expect(system).toMatch(/Write every narrative value in (Korean|English|the search market language)/);
    }
    // fixed:en resolves English; search_market ignores the default ko output locale.
    expect(renderPrompt("s1.industry_name_translate", { outputLocale: "ko" }).messages[0].content).toContain(
      "Write every narrative value in English.",
    );
    expect(renderPrompt("s1.search_query_expand", { outputLocale: "ko" }).messages[0].content).toContain(
      "the search market language requested in the user message",
    );
    expect(renderPrompt("pm.query_classify", { outputLocale: "ko" }).messages[0].content).toContain(
      "No narrative output is produced",
    );
    expect(renderPrompt("pm.query_classify", { outputLocale: "ko" }).messages[0].content).not.toContain(
      "Write every narrative value",
    );
    const mod = (await import("../../app/web-next/lib/prompts.ts")) as Record<string, unknown>;
    expect("systemMessage" in mod).toBe(false);
    expect("promptSystem" in mod).toBe(false);
  });

  test("s6.universe_criteria_draft@3 output schema is the structured direction (design 2026-11-17)", () => {
    const s6 = promptEntries.find((p) => p.key === "s6.universe_criteria_draft");
    if (!s6) throw new Error("s6.universe_criteria_draft missing from prompts.json");
    expect(s6.system).toContain('{"direction":{"headline":{"text":"","refs":[]}');
    expect(s6.system).not.toContain("rationale");
  });
});
