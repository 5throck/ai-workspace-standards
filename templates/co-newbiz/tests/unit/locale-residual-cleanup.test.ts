// PR 16 (Wave (e)) — remaining prompt migrations, wrapper removal, and
// deterministic residual rendering (ADR-0230 / design 2026-12-16-llm-output-locale
// §5.3–§5.4, §6.3, §8, §12 row 16).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { promptParams, renderPrompt } from "../../app/web-next/lib/prompts.ts";
import { PM_CATALOG } from "../../app/web-next/lib/pm-catalog.generated.ts";
import { promptGroupOf } from "../../app/web-next/lib/flow-prompt-groups.ts";
import { prose } from "../../app/web-next/lib/localization/prose.ts";
import { translateProseRef } from "../../app/web-next/lib/localization/server-prose.ts";
import { assertUsableWeights } from "../../app/web-next/lib/market-sizing-pipeline.ts";

const ROOT = join(import.meta.dirname, "../..");
const ko = JSON.parse(readFileSync(join(ROOT, "app/web-next/locales/ko.json"), "utf8")) as Record<string, unknown>;
const en = JSON.parse(readFileSync(join(ROOT, "app/web-next/locales/en.json"), "utf8")) as Record<string, unknown>;
const HANGUL = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/;

function flatKeys(o: unknown, prefix = ""): string[] {
  if (!o || typeof o !== "object" || Array.isArray(o)) return [prefix];
  return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => flatKeys(v, prefix ? `${prefix}.${k}` : k));
}

describe("PR 16 registry prompt migrations", () => {
  test("new registry prompts are visible in the Flow Console platform group and Hangul-free", () => {
    for (const key of ["pm.agent_query", "review.ai_second"] as const) {
      const catalogEntry = PM_CATALOG[key];
      expect(catalogEntry).toBeDefined();
      if (!catalogEntry) throw new Error(`${key} missing from PM_CATALOG`);
      expect(catalogEntry.agentKey).toBeNull();
      expect(promptGroupOf(catalogEntry)).toBe("platform");
      const params: Record<string, string | number | boolean> = {};
      for (const decl of promptParams(key)) {
        if ((decl.source ?? "caller") !== "caller") continue;
        if (decl.type === "boolean") params[decl.name] = false;
        else if (decl.type === "number") params[decl.name] = 1;
        else params[decl.name] = "sample";
      }
      const r = renderPrompt(key, { outputLocale: "en", params });
      expect(r.messages[0].content).not.toMatch(HANGUL);
    }
    const routeTemplate = PM_CATALOG["pm.query_classify.route"];
    const classifyPrompt = PM_CATALOG["pm.query_classify"];
    expect(routeTemplate).toBeDefined();
    expect(classifyPrompt).toBeDefined();
    if (!routeTemplate || !classifyPrompt) throw new Error("query classify catalog entries missing");
    expect(routeTemplate.purpose).toBe(classifyPrompt.purpose);
  });

  test("pm.agent_query renders persona/context/query data in ko and en and records outputLocale", () => {
    const base = {
      hasAgent: true,
      agentName: "Market Intelligence Agent",
      agentKey: "market-intelligence-agent",
      agentRole: "Market analysis",
      hasContext: true,
      contextLines: "Industry: Robotics",
      query: "What is the market size?",
    };
    const koR = renderPrompt("pm.agent_query", {
      outputLocale: "ko",
      agentKey: "market-intelligence-agent",
      params: base,
    });
    const enR = renderPrompt("pm.agent_query", {
      outputLocale: "en",
      agentKey: "market-intelligence-agent",
      params: base,
    });
    expect(koR.messages).toHaveLength(2);
    expect(koR.messages[0].content).toContain("Write every narrative value in Korean.");
    expect(enR.messages[0].content).toContain("Write every narrative value in English.");
    expect(enR.messages[1].content).toContain("Market Intelligence Agent");
    expect(enR.messages[1].content).toContain("Industry: Robotics");
    expect(enR.messages[1].content).toContain("What is the market size?");
    expect(enR.agent.key).toBe("market-intelligence-agent");
    expect(enR.agent.detail?.outputLocale).toBe("en");
    expect(enR.templateHash).toBe(koR.templateHash);
    const noPersona = renderPrompt("pm.agent_query", {
      outputLocale: "en",
      agentKey: "pm",
      params: {
        ...base,
        hasAgent: false,
        hasContext: false,
        contextLines: "",
        agentName: "",
        agentKey: "",
        agentRole: "",
      },
    });
    expect(noPersona.messages[1].content).not.toContain("[Agent persona]");
    expect(noPersona.messages[1].content).not.toContain("[Context]");
  });

  test("pm.query_classify.route renders query + roster as a user_template and records detail.template", () => {
    const r = renderPrompt("pm.query_classify.route", {
      outputLocale: "en",
      params: { query: "Evaluate this opportunity", roster: "pm: coordinator" },
    });
    expect(r.messages).toHaveLength(2);
    expect(r.messages[1].content).toContain("Evaluate this opportunity");
    expect(r.messages[1].content).toContain("pm: coordinator");
    expect(r.agent.detail?.template).toBe("pm.query_classify.route");
    expect(r.agent.detail?.outputLocale).toBe("en");
    expect(r.messages[0].content).toContain("No narrative output is produced");
  });

  test("review.ai_second renders registry prompt and user template with locale directive and stable hash", () => {
    const params = {
      reviewerAgent: "platform-lead",
      reviewerDomain: "technical",
      authorDomain: "functional",
      artifactKey: "gate:screening",
      artifact: '{"gate":"screening"}',
    };
    const koR = renderPrompt("review.ai_second", { outputLocale: "ko", params });
    const enR = renderPrompt("review.ai_second", { outputLocale: "en", params });
    expect(koR.messages).toHaveLength(2);
    expect(koR.messages[0].content).toContain("Write every narrative value in Korean.");
    expect(enR.messages[0].content).toContain("Write every narrative value in English.");
    expect(enR.messages[0].content).toContain("reviewer routing and agent assignment");
    expect(enR.messages[1].content).toContain("Reviewer persona: platform-lead (technical domain).");
    expect(enR.messages[1].content).toContain('{"gate":"screening"}');
    expect(enR.templateHash).toBe(koR.templateHash);
    expect(enR.agent.detail?.outputLocale).toBe("en");
  });

  test("the transitional allowlist field and migration wrapper exports are gone", async () => {
    const ssot = JSON.parse(readFileSync(join(ROOT, "app/web-next/prompts/prompts.json"), "utf8")) as Record<
      string,
      unknown
    >;
    expect(Object.hasOwn(ssot, "transitionalAllowlist")).toBe(false);
    const promptsModule = (await import("../../app/web-next/lib/prompts.ts")) as Record<string, unknown>;
    expect("systemMessage" in promptsModule).toBe(false);
    expect("promptSystem" in promptsModule).toBe(false);
  });
});

describe("PR 16 deterministic residual catalogs", () => {
  test("new payload key trees have ko/en parity and English values carry no Hangul", () => {
    for (const path of ["payload.s1.error", "payload.s1.search_assist", "payload.agent_query", "payload.flows"]) {
      const get = (o: Record<string, unknown>, p: string): unknown =>
        p
          .split(".")
          .reduce<unknown>(
            (cur, seg) => (cur && typeof cur === "object" ? (cur as Record<string, unknown>)[seg] : undefined),
            o,
          );
      const koTree = get(ko, path);
      const enTree = get(en, path);
      expect(koTree).toBeDefined();
      expect(enTree).toBeDefined();
      expect(flatKeys(enTree).sort()).toEqual(flatKeys(koTree).sort());
      const enText = JSON.stringify(enTree);
      expect(enText).not.toMatch(HANGUL);
    }
  });

  test("dry-run cost notes, fallback, export label, query fallback, search-assist note and S1 errors render in ko and en", () => {
    expect(translateProseRef(prose("payload.flows.dry_run.cost_note.unknown", { maxTokens: 1500 }), "ko")).toContain(
      "확인하세요",
    );
    expect(translateProseRef(prose("payload.flows.dry_run.cost_note.unknown", { maxTokens: 1500 }), "en")).toContain(
      "Confirm before running",
    );
    expect(translateProseRef(prose("payload.flows.dry_run.fallback"), "ko")).toContain("폴백");
    expect(translateProseRef(prose("payload.flows.dry_run.fallback"), "en")).toContain("Deterministic fallback");
    expect(translateProseRef(prose("payload.flows.dry_run.export.output_locale_label"), "ko")).toBe("출력 로케일");
    expect(translateProseRef(prose("payload.flows.dry_run.export.output_locale_label"), "en")).toBe("Output locale");
    expect(translateProseRef(prose("payload.flows.runs.include_dry_run_note"), "en")).toContain("excluded by default");
    expect(translateProseRef(prose("payload.agent_query.fallback"), "en")).toContain("LLM is not configured");
    expect(translateProseRef(prose("payload.agent_query.fallback"), "ko")).toContain("LLM이 구성되지 않았습니다");
    expect(translateProseRef(prose("payload.s1.search_assist.prefill_note"), "en")).toContain(
      "Not saved automatically",
    );
    expect(translateProseRef(prose("payload.s1.search_assist.prefill_note"), "ko")).toContain(
      "자동 저장되지 않았습니다",
    );
  });

  test("S1 deterministic error prose renders in the output locale (ko legacy text preserved, en English)", () => {
    expect(() => assertUsableWeights(0, "ko")).toThrow("기준선 구조가 모두 0 가중치로 해석되어");
    expect(() => assertUsableWeights(0, "en")).toThrow("zero weights across all regions");
    expect(() => assertUsableWeights(0)).toThrow("기준선 구조가 모두 0 가중치로 해석되어");
    const enLegacy = translateProseRef(
      prose("payload.s1.error.reference.legacy_incomplete", {
        code: "reference_legacy_incomplete",
        label: "OldRef",
        missing: "base_year, base_size_b",
      }),
      "en",
    );
    expect(enLegacy).toContain("Source pinning blocked (reference_legacy_incomplete)");
    expect(enLegacy).not.toMatch(HANGUL);
  });
});
