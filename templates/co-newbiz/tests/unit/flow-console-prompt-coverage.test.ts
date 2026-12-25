// @version 1.0.0
/**
 * Flow Console prompt coverage (design 2026-12-16-flow-console-prompt-coverage):
 * "every prompt used in the system must be visible in the Flow Console".
 *
 *  - FAILS when a key in prompts.json is absent from the console's blueprint data (an activity
 *    row or a promptGroup) — the only allowed gaps are prompt SOURCES that are not registry
 *    prompts yet (documented allowlist with reasons; each entry is pinned so migrating the
 *    source forces the allowlist entry out);
 *  - purposes are the ledger attribution key, so they must stay unique per group;
 *  - the PromptGroups component renders in ko and en: every prompt row, agent/tier or dynamic
 *    chip, dry-run action or exclusion reason, usage, ledger deep link, text viewer.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PM_CATALOG, type PmCatalogEntry } from "../../app/web-next/lib/pm-catalog.generated.ts";
import { SPEC_STAGES } from "../../app/web-next/lib/spec-activities.generated.ts";
import { buildPromptGroups, groupByPurpose, promptGroupOf } from "../../app/web-next/lib/flow-prompt-groups.ts";

const ROOT = join(import.meta.dirname, "../..");
const WEB = "../../app/web-next";

const registryEntries = (
  JSON.parse(readFileSync(join(ROOT, "app/web-next/prompts/prompts.json"), "utf8")) as {
    prompts: Array<{ key: string; kind?: string; system?: string; template?: string; text?: string }>;
  }
).prompts;
const registryKeys = registryEntries.filter((p) => (p.kind ?? "prompt") !== "fragment").map((p) => p.key);
const fragmentEntries = registryEntries.filter((p) => p.kind === "fragment");

/** Prompt sources that call an LLM but are NOT registry prompts yet, so the console cannot show
 *  them. PR 16 migrated the last exception (lib/review/ai-second.ts) into the registry, so the
 *  allowlist is empty and stays pinned empty. */
const KNOWN_UNREGISTERED_PROMPT_SOURCES: Array<{ file: string; reason: string }> = [];

/** Keys the blueprint payload would place on an activity row (mirrors GET /api/flows). */
function activityPromptKeys(): Set<string> {
  const known = new Set(SPEC_STAGES.flatMap((s) => (s.activities ?? []).map((a) => `${s.id}:${a.id}`)));
  const out = new Set<string>();
  for (const e of Object.values(PM_CATALOG)) {
    if (e.stageId && e.activityId && known.has(`${e.stageId}:${e.activityId}`)) out.add(e.promptKey);
  }
  return out;
}

describe("console prompt coverage — every registry prompt is visible", () => {
  test("every key in prompts.json is on an activity row or in a promptGroup (exactly once)", () => {
    const onActivity = activityPromptKeys();
    const inGroup = new Map<string, string>();
    for (const g of buildPromptGroups()) for (const p of g.prompts) inGroup.set(p.key, g.id);
    const missing = registryKeys.filter((k) => !onActivity.has(k) && !inGroup.has(k));
    expect(missing).toEqual([]);
    const both = registryKeys.filter((k) => onActivity.has(k) && inGroup.has(k));
    expect(both).toEqual([]);
  });

  test("user_template entries inherit parent agent/activity/purpose and map into the catalog", () => {
    const templates = registryEntries.filter((p) => p.kind === "user_template");
    expect(templates.length).toBeGreaterThan(0);
    for (const t of templates) {
      const entry = (PM_CATALOG as Record<string, PmCatalogEntry>)[t.key];
      const parent = (PM_CATALOG as Record<string, PmCatalogEntry>)[(t as { parent?: string }).parent ?? ""];
      expect(entry).toBeDefined();
      expect(parent).toBeDefined();
      expect(entry!.agentKey).toBe(parent!.agentKey);
      expect(entry!.purpose).toBe(parent!.purpose);
      expect(entry!.stageId).toBe(parent!.stageId);
      expect(entry!.activityId).toBe(parent!.activityId);
    }
  });

  test("fragments have no console row of their own and are covered through their includers", () => {
    // A fragment is covered either by a registry template include ({{> key}}) or
    // by a runtime renderFragment("key") call. Fragments defined ahead of their
    // first prompt migration are explicit, reasoned entries here.
    const UNINCLUDED_FRAGMENTS = new Set([
      "_shared.untrusted_source_notice", // inlined into prompt evidence-boundary sections in the PR 6+ prompt migration
    ]);
    const texts = registryEntries
      .filter((p) => (p.kind ?? "prompt") !== "fragment")
      .flatMap((p) => [p.system ?? "", p.template ?? ""]);
    const includeOf = (text: string): string[] =>
      [...text.matchAll(/\{\{>\s*([A-Za-z0-9_][A-Za-z0-9_.-]*)\s*\}\}/g)].map((m) => m[1]);
    const reachable = new Set<string>();
    let frontier = texts.flatMap(includeOf);
    while (frontier.length > 0) {
      const next: string[] = [];
      for (const key of frontier) {
        if (reachable.has(key)) continue;
        reachable.add(key);
        const fragment = fragmentEntries.find((f) => f.key === key);
        if (fragment) next.push(...includeOf(fragment.text ?? ""));
      }
      frontier = next;
    }
    const codeUsage = ["app/web-next/lib/llm.ts", "app/web-next/lib/llm-json.ts", "app/web-next/lib/dry-run.ts"]
      .map((f) => readFileSync(join(ROOT, f), "utf8"))
      .join("\n");
    for (const f of fragmentEntries) {
      const usedInCode = new RegExp(
        `renderFragment\\(\\s*["']${f.key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`,
      ).test(codeUsage);
      expect(reachable.has(f.key) || usedInCode || UNINCLUDED_FRAGMENTS.has(f.key)).toBe(true);
    }
  });

  test("an activity-mapped prompt must point at a real flow.spec activity (else the blueprint drops it)", () => {
    const onActivity = activityPromptKeys();
    for (const e of Object.values(PM_CATALOG)) {
      if (e.stageId && e.activityId) expect(onActivity.has(e.promptKey)).toBe(true);
    }
  });

  test("groups: committee.* -> committee, other no-activity prompts -> platform, nothing else", () => {
    for (const e of Object.values(PM_CATALOG)) {
      const g = promptGroupOf(e);
      if (e.activityId && e.stageId) expect(g).toBe("activity");
      else expect(g).toBe(e.promptKey.startsWith("committee.") ? "committee" : "platform");
    }
    const groups = buildPromptGroups();
    expect(groups.map((g) => g.id)).toEqual(["platform", "committee"]);
    expect(groups[1]!.prompts.every((p) => p.key.startsWith("committee."))).toBe(true);
  });

  test("no unregistered prompt sources remain and ai-second reads the registry", () => {
    expect(KNOWN_UNREGISTERED_PROMPT_SOURCES).toEqual([]);
    const src = readFileSync(join(ROOT, "app/web-next/lib/review/ai-second.ts"), "utf8");
    expect(src).toMatch(/renderPrompt\(\s*"review\.ai_second"/);
    expect(/systemMessage\(|promptSystem\(/.test(src)).toBe(false);
  });

  test("ledger attribution: purposes are unique per group (a shared purpose never spans groups)", () => {
    const owners = new Map<string, Set<string>>();
    for (const e of Object.values(PM_CATALOG)) {
      owners.set(e.purpose, (owners.get(e.purpose) ?? new Set()).add(promptGroupOf(e)));
    }
    const byPurpose = groupByPurpose();
    for (const [purpose, groups] of owners) {
      if (groups.size === 1) expect(byPurpose.get(purpose)).toBe([...groups][0] as never);
      else expect(byPurpose.has(purpose)).toBe(false);
    }
  });
});

describe("PromptGroups render (ko + en)", () => {
  const { renderToStaticMarkup } = require(`${WEB}/node_modules/react-dom/server.js`) as {
    renderToStaticMarkup: (el: unknown) => string;
  };
  const { createElement } = require(`${WEB}/node_modules/react/index.js`) as {
    createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
  };
  const { NextIntlClientProvider } = require(`${WEB}/node_modules/next-intl`) as { NextIntlClientProvider: unknown };
  const ko = require(`${WEB}/locales/ko.json`) as Record<string, any>;
  const en = require(`${WEB}/locales/en.json`) as Record<string, any>;
  const { PromptGroups, ledgerHrefForPurpose } = require(`${WEB}/app/flows/prompt-groups.tsx`) as {
    PromptGroups: unknown;
    ledgerHrefForPurpose: (purpose: string) => string;
  };

  const groups = buildPromptGroups();
  const systemByKey = new Map<string, string | null>(
    groups.flatMap((g) => g.prompts.map((p) => [p.key, `SYSTEM TEXT ${p.key}`] as const)),
  );
  const platformPurpose = PM_CATALOG["pm.query_classify" as keyof typeof PM_CATALOG].purpose;

  function render(locale: "ko" | "en", over: Record<string, unknown> = {}) {
    return renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale, messages: locale === "ko" ? ko : en, timeZone: "Asia/Seoul" },
        createElement(PromptGroups, {
          groups,
          systemByKey,
          usageByPurpose: {
            [platformPurpose]: {
              calls: 1234,
              errors: 1,
              catalogMatched: true,
              group: "platform",
              lastAt: "2026-12-10T03:04:05Z",
            },
          },
          creatingPromptKey: null,
          onDryRun: () => {},
          ...over,
        }),
      ),
    );
  }

  for (const locale of ["ko", "en"] as const) {
    const cat = (locale === "ko" ? ko : en).pages.flows.promptGroups as Record<string, any>;
    test(`${locale}: both groups, every prompt row, text viewer, ledger deep link, dry-run vs reason`, () => {
      const html = render(locale);
      expect(html).toContain(cat.platformTitle);
      expect(html).toContain(cat.committeeTitle);
      expect(html).not.toContain("pages.flows.promptGroups"); // no raw message ids
      for (const g of groups) {
        for (const p of g.prompts) {
          expect(html).toContain(`data-prompt-key="${p.key}"`);
          expect(html).toContain(`SYSTEM TEXT ${p.key}`);
          if (p.purpose) expect(html).toContain(`href="${ledgerHrefForPurpose(p.purpose).replace(/&/g, "&amp;")}"`);
        }
      }
      // static agent -> start button + tier chip; dynamic agent -> exclusion reason, no button.
      expect(html).toContain(cat.dryRunExcluded.dynamic_agent);
      expect(html).toContain((locale === "ko" ? ko : en).pages.flows.blueprint.dryRunStart);
      expect(html).toContain(cat.tier.medium);
      expect(html).toContain(cat.sharedPurpose);
      // usage from the ledger: count + date; others show 0 (ledger read) — never a guess.
      expect(html).toContain("1,234");
      expect(html).toContain(cat.ledgerLink);
    });
  }

  test("ledger link is the ledger tab filtered by exact purpose", () => {
    expect(ledgerHrefForPurpose("a b — c")).toBe("/flows?tab=ledger&purpose=a+b+%E2%80%94+c");
  });

  test("usage unavailable -> dash, not zero; creating state disables dry-run buttons", () => {
    const html = render("en", { usageByPurpose: null, creatingPromptKey: "pm.query_classify" });
    expect(html).not.toContain(">0</td>");
    expect(html).toContain("Creating...");
    expect(html).toContain("disabled");
  });

  test("ko and en catalogs carry the same promptGroups keys", () => {
    const flat = (o: Record<string, any>, p = ""): string[] =>
      Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? flat(v, `${p}${k}.`) : [`${p}${k}`]));
    expect(flat(ko.pages.flows.promptGroups).sort()).toEqual(flat(en.pages.flows.promptGroups).sort());
  });

  test("blueprint view renders the groups and the ledger offers the group buckets", () => {
    const bp = readFileSync(join(ROOT, "app/web-next/app/flows/blueprint-view.tsx"), "utf8");
    expect(bp).toContain("<PromptGroups");
    expect(bp).toContain("blueprint.promptGroups");
    const ledger = readFileSync(join(ROOT, "app/web-next/app/flows/ledger-view.tsx"), "utf8");
    expect(ledger).toContain("group:${g.id}");
  });
});
