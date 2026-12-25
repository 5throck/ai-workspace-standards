// Locale batch F (design 2026-12-17-locale-f-catalog-quality): plural/ICU
// catalog quality, allowlist shrink, and shrink-only lint baseline pins.
// Proves English/Korean plural rendering at 1 vs N through the same
// IntlMessageFormat engine next-intl uses, the removal of "(s)" placeholders,
// the primaryCagr leftover, and the post-batch baselines.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import en from "../../app/web-next/locales/en.json";
import ko from "../../app/web-next/locales/ko.json";
import { renderIcuMessage } from "./helpers/icu-render.ts";

type Catalog = Record<string, unknown>;

const ROOT = join(import.meta.dirname, "../..");

function flatten(obj: Catalog, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object") Object.assign(out, flatten(v as Catalog, key));
    else out[key] = String(v);
  }
  return out;
}

const EN = flatten(en as Catalog);
const KO = flatten(ko as Catalog);

interface AllowlistEntry {
  key: string;
  reason: string;
}
const PARITY_ALLOWLIST = JSON.parse(
  readFileSync(join(ROOT, "scripts/co-newbiz/i18n-parity-allowlist.json"), "utf8"),
) as { hangulNonMaster: AllowlistEntry[]; identicalValues: AllowlistEntry[]; icuShape: AllowlistEntry[] };

function argNames(message: string): string[] {
  return [...new Set([...message.matchAll(/\{([A-Za-z0-9_]+)(?:,|\})/g)].map((m) => m[1]))];
}

function valuesFor(message: string, n: number): Record<string, number> {
  return Object.fromEntries(argNames(message).map((name) => [name, n]));
}

describe("batch F — plural and (s) catalog quality", () => {
  test("no catalog value uses the legacy English '(s)' suffix", () => {
    const offenders = [...Object.entries(EN), ...Object.entries(KO)]
      .filter(([, v]) => v.includes("(s)"))
      .map(([k]) => k);
    expect(offenders).toEqual([]);
  });

  test("every ICU plural key renders in both locales and differs at 1 vs 2 in English", () => {
    const pluralKeys = Object.keys(EN).filter((k) => EN[k].includes(", plural"));
    expect(pluralKeys.length).toBeGreaterThan(150);
    for (const key of pluralKeys) {
      const msgEn = EN[key] as string;
      const msgKo = KO[key] as string;
      const enOne = renderIcuMessage(msgEn, "en", valuesFor(msgEn, 1));
      const enTwo = renderIcuMessage(msgEn, "en", valuesFor(msgEn, 2));
      expect(enOne.length, key).toBeGreaterThan(0);
      expect(enTwo.length, key).toBeGreaterThan(0);
      expect(enOne, `${key}: 1 vs 2 should change English plural wording`).not.toBe(enTwo);
      for (const n of [1, 2]) {
        const koOut = renderIcuMessage(msgKo, "ko", valuesFor(msgKo, n));
        expect(koOut.length, `${key} ko n=${n}`).toBeGreaterThan(0);
        expect(koOut, `${key} ko n=${n}`).not.toContain("{");
      }
    }
  });

  test("representative keys render 1 vs 2 with proper English/Korean plural forms", () => {
    const keys: Array<[string, string, string, string, string, string]> = [
      ["admin.connectedApps.userCount", "count", "1 user", "2 users", "1명", "2명"],
      [
        "stages.s5.tabs.unsavedCount",
        "count",
        "1 tab with unsaved changes",
        "2 tabs with unsaved changes",
        "저장하지 않은 변경 1곳",
        "저장하지 않은 변경 2곳",
      ],
      [
        "stages.s67.discoveryPanels.ignoredCountChip",
        "count",
        "Ignored 1 time",
        "Ignored 2 times",
        "무시 1회",
        "무시 2회",
      ],
      [
        "payload.s1.pending.step4.band_override_reask",
        "count",
        "Band override re-proposal required (1 item)",
        "Band override re-proposal required (2 items)",
        "밴드 오버라이드 재제안 필요(1건)",
        "밴드 오버라이드 재제안 필요(2건)",
      ],
      [
        "stages.s5.stage.p1ItemSSavedTotal",
        "count",
        "1 item saved · total 10",
        "2 items saved · total 10",
        "1건 저장 · 합계 10",
        "2건 저장 · 합계 10",
      ],
    ];
    for (const [key, arg, en1, en2, ko1, ko2] of keys) {
      const extra = arg === "count" && key.endsWith("p1ItemSSavedTotal") ? { total: "10" } : {};
      expect(renderIcuMessage(EN[key] as string, "en", { [arg]: 1, ...extra }), key).toBe(en1);
      expect(renderIcuMessage(EN[key] as string, "en", { [arg]: 2, ...extra }), key).toBe(en2);
      expect(renderIcuMessage(KO[key] as string, "ko", { [arg]: 1, ...extra }), key).toBe(ko1);
      expect(renderIcuMessage(KO[key] as string, "ko", { [arg]: 2, ...extra }), key).toBe(ko2);
    }
  });

  test("segment and web-result plurals cover their count placeholders too", () => {
    const msg =
      "Domestic single region (KR, weight 100) × {segmentCount, plural, one {# segment} other {# segments}} — {mode}. Source {label} split adopted directly";
    expect(msg).toBe(EN["payload.s1.step3.domestic.with_source"]);
    expect(renderIcuMessage(EN["payload.s1.section_note.cagr.verified"] as string, "en", { count: 1 })).toBe(
      "Based on 1 web search result — not yet checked against the original",
    );
    expect(renderIcuMessage(EN["payload.s1.section_note.cagr.verified"] as string, "en", { count: 3 })).toBe(
      "Based on 3 web search results — not yet checked against the original",
    );
    expect(renderIcuMessage(KO["payload.s1.section_note.cagr.verified"] as string, "ko", { count: 3 })).toBe(
      "웹 검색 3건 기반 — 원문 확인 전",
    );
  });

  test("neutral suffix keys are invariant for 1 and N and carry no '(s)'", () => {
    for (const key of [
      "common.countUnit",
      "common.countSuffixParen",
      "common.peopleUnit",
      "common.timesUnit",
      "components.gateDecision.panel.itemS",
      "stages.s67.useBrownfieldUniverse.itemSPartiallyMet",
    ]) {
      expect(EN[key], key).toBeDefined();
      expect(EN[key], key).not.toContain("(s)");
      expect(EN[key], key).not.toContain("{count}");
      expect(EN[key] as string).not.toBe(KO[key]);
    }
    expect(EN["common.countUnit"]).toBe(" total");
    expect(EN["common.countSuffixParen"]).toBe(" total)");
  });

  test("legacy identical-English allowlist is resolved and primaryCagr no longer carries English-only Korean", () => {
    expect(PARITY_ALLOWLIST.hangulNonMaster).toHaveLength(2);
    expect(PARITY_ALLOWLIST.identicalValues.length).toBeLessThanOrEqual(7);
    expect(PARITY_ALLOWLIST.icuShape).toEqual([]);
    const keys = PARITY_ALLOWLIST.identicalValues.map((e) => e.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        "admin.connectedApps.colClientId",
        "common.locale.en",
        "pages.library.langEn",
        "pages.projects.milestones.colDday",
      ]),
    );
    expect(KO["market.sizing.pinning.primaryCagr"]).toBe("기본 CAGR");
    expect(EN["market.sizing.pinning.primaryCagr"]).toBe("Primary CAGR");
    expect(KO["market.sizing.pinning.primaryCagr"]).not.toBe(EN["market.sizing.pinning.primaryCagr"]);
    expect(KO["market.sizing.pinning.primaryCagr"]).toMatch(/[\uAC00-\uD7A3]/);
  });

  test("shrink-only lint baselines stay at or below batch E/F ceilings", () => {
    const read = (name: string): Record<string, number> =>
      JSON.parse(readFileSync(join(ROOT, "scripts/co-newbiz", name), "utf8")) as Record<string, number>;
    const korean = read("i18n-lint.baseline.json");
    const english = read("i18n-lint.english-baseline.json");
    const union = read("locale-union-lint.baseline.json");
    const format = read("locale-format-lint.baseline.json");
    const prompt = read("prompt-literal-lint.baseline.json");
    const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
    expect(sum(korean)).toBeLessThanOrEqual(1035);
    expect(Object.keys(korean).length).toBeLessThanOrEqual(140);
    expect(sum(english)).toBeLessThanOrEqual(1);
    expect(Object.keys(english).length).toBeLessThanOrEqual(1);
    expect(sum(union)).toBeLessThanOrEqual(1);
    expect(Object.keys(union).length).toBeLessThanOrEqual(1);
    expect(format).toEqual({});
    expect(prompt).toEqual({});
  });
});
