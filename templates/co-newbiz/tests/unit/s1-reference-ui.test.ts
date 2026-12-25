// S1 reference linkage Phase 1 UI/i18n seam (design
// 2026-12-15-s2-s1-version-linkage-design D-5/D-8/D-11, DEC-20261215-05):
// read-only S1ReferenceBanner states (current / stale / derivation_stale /
// inconsistent / legacy / unset) in ko and en, diff items, accessible
// semantics, Phase 1 read-only (no rebase button), catalog keys, and source
// wiring into EntryMarketFlow / GateDecisionPanel / BusinessCaseStage.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";

const WEB = "../../app/web-next";
const { renderToStaticMarkup } = (await import(`${WEB}/node_modules/react-dom/server.js`)) as {
  renderToStaticMarkup: (el: unknown) => string;
};
const { createElement } = (await import(`${WEB}/node_modules/react/index.js`)) as {
  createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
};
const { NextIntlClientProvider } = (await import(`${WEB}/node_modules/next-intl`)) as {
  NextIntlClientProvider: unknown;
};
const { S1ReferenceBanner, resolveS1ReferenceState } = (await import(`${WEB}/components/S1ReferenceBanner.tsx`)) as {
  S1ReferenceBanner: unknown;
  resolveS1ReferenceState: (data: unknown) => string | null;
};

const render = (el: unknown, locale: "ko" | "en" = "ko") =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      el,
    ),
  );

const PIN = {
  version_id: "v13",
  analysis_id: "a13",
  version_no: 13,
  resolution: "opportunity_pin",
  derived: false,
  pin_discarded: false,
  inconsistent: false,
  industry_id: "ind-1",
  data_confidence_grade: "B",
  chain_hops: 2,
};

const DIFF = {
  version_id: { old: "v13", new: "v14", changed: true },
  analysis_id: { old: "a13", new: "a13", changed: false },
  version_no: { old: 13, new: 14, changed: true },
  anchor_total_usd_b: { old: 39.88, new: 42.5, delta: 2.62, delta_pct: 6.57, changed: true },
  cagr_pct: { old: 8.1, new: 9.2, old_basis: null, new_basis: null, changed: true },
  market_geography: { old: "domestic", new: "global", changed: true },
  confidence_grade: { old: "B", new: "C", changed: true },
  chain_hops: { old: 2, new: 3, changed: true },
  unit_basis: { old: "krw_m_year", new: "krw_m_year", changed: false },
  segment_axis: {
    old_regions: ["kr"],
    new_regions: ["kr"],
    old_segments: ["a"],
    new_segments: ["a"],
    changed: false,
  },
  material: true,
  changed_fields: [
    "version_id",
    "version_no",
    "anchor_total_usd_b",
    "cagr_pct",
    "market_geography",
    "confidence_grade",
  ],
};

const currentData = () => ({
  opportunity_pin: { ...PIN },
  entry_market_mirror: { exists: true, version_id: "v13", sizing_version_id: "v13", consistent: true },
  consistent: true,
  latest: {
    version_id: "v13",
    analysis_id: "a13",
    version_no: 13,
    completed_at: "2026-12-15T00:00:00.000Z",
    industry_id: "ind-1",
    data_confidence_grade: "B",
  },
  stale: false,
  derivation_stale: false,
  derivation_stale_reasons: [] as string[],
  impact_diff: null,
  affected: [
    {
      kind: "opportunity",
      id: "opp-1",
      s1_sizing_version_id: "v13",
      stale: false,
      material: false,
      legacy: false,
      archived: false,
    },
  ],
  legacy: false,
});

const staleData = () => ({
  ...currentData(),
  latest: { version_id: "v14", analysis_id: "a14", version_no: 14, data_confidence_grade: "C" },
  stale: true,
  impact_diff: DIFF,
  affected: [
    {
      kind: "opportunity",
      id: "opp-1",
      s1_sizing_version_id: "v13",
      stale: true,
      material: true,
      legacy: false,
      archived: false,
    },
  ],
});

const derivationStaleData = () => ({
  ...currentData(),
  derivation_stale: true,
  derivation_stale_reasons: ["pin_changed", "market_geography_changed"],
  affected: [
    {
      kind: "entry_market",
      id: "opp-1",
      s1_sizing_version_id: "v13",
      stale: false,
      derivation_stale: true,
      material: false,
      legacy: false,
      archived: false,
    },
  ],
});

const inconsistentData = () => ({
  ...currentData(),
  consistent: false,
  entry_market_mirror: { exists: true, version_id: "v12", sizing_version_id: "v12", consistent: false },
  opportunity_pin: {
    ...PIN,
    resolution: "entry_market_mirror",
    inconsistent: true,
    entry_market_mirror_version_id: "v12",
  },
});

const legacyData = () => ({
  ...currentData(),
  opportunity_pin: {
    version_id: null,
    analysis_id: null,
    version_no: null,
    resolution: "unset",
    derived: false,
    pin_discarded: false,
    inconsistent: false,
    industry_id: "ind-1",
  },
  entry_market_mirror: { exists: false, version_id: null, consistent: true },
  consistent: true,
  latest: { version_id: "v14", analysis_id: "a14", version_no: 14 },
  stale: false,
  impact_diff: null,
  affected: [
    {
      kind: "opportunity_sketch_version",
      id: "sk-1",
      s1_sizing_version_id: null,
      stale: false,
      material: false,
      legacy: true,
      archived: false,
    },
  ],
  legacy: true,
});

const unsetData = () => ({
  ...legacyData(),
  legacy: false,
  latest: null,
  affected: [],
});

const states = {
  current: currentData(),
  stale: staleData(),
  derivation_stale: derivationStaleData(),
  inconsistent: inconsistentData(),
  legacy: legacyData(),
  unset: unsetData(),
} as const;

const renderBanner = (data: unknown, locale: "ko" | "en" = "ko") =>
  render(createElement(S1ReferenceBanner, { data }), locale);

describe("resolveS1ReferenceState", () => {
  test("derives all six states and null for missing data", () => {
    expect(resolveS1ReferenceState(null)).toBeNull();
    expect(resolveS1ReferenceState(undefined)).toBeNull();
    for (const [name, data] of Object.entries(states)) {
      expect([name, resolveS1ReferenceState(data)]).toEqual([name, name]);
    }
  });
});

describe("S1ReferenceBanner — ko states", () => {
  test("current renders a quiet read-only chip 'S1 vN 기준' as a polite status", () => {
    const html = renderBanner(states.current);
    expect(html).toContain('data-testid="s1-reference-banner"');
    expect(html).toContain('data-state="current"');
    expect(html).toContain('data-testid="s1-reference-chip"');
    expect(html).toContain("S1 v13 기준");
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-label="S1 기준선 상태"');
    expect(html).not.toContain('data-testid="s1-reference-diff"');
    expect(html).not.toContain("오래된 기준선");
  });

  test("stale renders the warning title, text label and all five diff summary items", () => {
    const html = renderBanner(states.stale);
    expect(html).toContain('data-state="stale"');
    expect(html).toContain("S1 최신 v14이 완료되었습니다 — 이 화면은 v13 기준입니다");
    expect(html).toContain("오래된 기준선");
    expect(html).toContain("S1 v13 기준");
    expect(html).toContain('data-testid="s1-reference-diff"');
    expect(html).toMatch(/<ul[^>]*class="sizing-note-list"[^>]*data-testid="s1-reference-diff"/);
    expect(html).toContain("기준 규모");
    expect(html).toContain("CAGR");
    expect(html).toContain("시장 범위");
    expect(html).toContain("신뢰도");
    expect(html).toContain("발행 버전");
    expect(html).toContain("39.88B → 42.50B (+6.6%)");
    expect(html).toContain("8.10% → 9.20%");
    expect(html).toContain("국내(한국) → 국외(세계)");
    expect(html).toContain("B → C");
    expect(html).toContain("v13 → v14");
    expect(html).toContain("영향 받는 산출물");
    expect(html).toContain("기회 S1 연결");
    expect(html).toContain("기준선 오래됨");
  });

  test("derivation_stale renders the entry-market derivation notice, reasons and affected artifact", () => {
    const html = renderBanner(states.derivation_stale);
    expect(html).toContain('data-state="derivation_stale"');
    expect(html).toContain("진입시장 도출 재확인 필요");
    expect(html).toContain("진입시장 도출을 다시 확인하기 전까지 새 사업성 케이스를 만들 수 없습니다.");
    expect(html).toContain("기준 버전이 바뀜");
    expect(html).toContain("시장 범위가 바뀜");
    expect(html).toContain("진입시장 도출");
    expect(html).toContain("도출 재확인 필요");
  });

  test("inconsistent renders the mirror mismatch warning naming pin and mirror versions", () => {
    const html = renderBanner(states.inconsistent);
    expect(html).toContain('data-state="inconsistent"');
    expect(html).toContain("진입시장 미러 불일치");
    expect(html).toContain("정본 기회 pin v13과 진입시장 연결 버전 v12이(가) 다릅니다.");
    expect(html).not.toContain("오래된 기준선");
  });

  test("legacy renders the neutral 'S1 기준선 미기록(레거시)' label and no stale determination", () => {
    const html = renderBanner(states.legacy);
    expect(html).toContain('data-state="legacy"');
    expect(html).toContain("S1 기준선 미기록(레거시)");
    expect(html).not.toContain("오래된 기준선");
    expect(html).not.toContain('data-testid="s1-reference-diff"');
  });

  test("legacy with a reference pin shows the current pin separately as reference only", () => {
    const legacyWithPin = {
      ...states.legacy,
      opportunity_pin: { ...states.legacy.opportunity_pin, version_id: "v14", version_no: 14 },
    };
    const html = renderBanner(legacyWithPin);
    expect(html).toContain("S1 기준선 미기록(레거시)");
    expect(html).toContain("참고: 현재 연결 v14");
    expect(html).not.toContain("오래된 기준선");
  });

  test("unset renders the honest unset label", () => {
    const html = renderBanner(states.unset);
    expect(html).toContain('data-state="unset"');
    expect(html).toContain("S1 기준선 미설정");
    expect(html).toContain('role="status"');
  });

  test("derived_latest labels are explicit (derived_latest / leftover pin discarded)", () => {
    const derived = {
      ...states.current,
      opportunity_pin: {
        ...PIN,
        resolution: "derived_latest",
        derived: true,
        pin_discarded: true,
      },
    };
    const html = renderBanner(derived);
    expect(html).toContain("최신 버전 참고(미고정) v13");
    expect(html).toContain("기록된 S1 고정 버전을 사용할 수 없어 현재 기준으로 다시 해석했습니다.");
  });
});

describe("S1ReferenceBanner — en parity for every state", () => {
  test("current/stale/derivation_stale/inconsistent/legacy/unset render English copy", () => {
    const current = renderBanner(states.current, "en");
    expect(current).toContain("Based on S1 v13");
    expect(current).toContain('aria-label="S1 baseline status"');

    const stale = renderBanner(states.stale, "en");
    expect(stale).toContain("S1 latest v14 is complete — this screen is based on v13");
    expect(stale).toContain("Stale baseline");
    expect(stale).toContain("Anchor size");
    expect(stale).toContain("CAGR");
    expect(stale).toContain("Market scope");
    expect(stale).toContain("Confidence");
    expect(stale).toContain("Published version");
    expect(stale).toContain("Domestic (Korea) → Global");
    expect(stale).toContain("Affected artifacts");

    const derivation = renderBanner(states.derivation_stale, "en");
    expect(derivation).toContain("Entry-market derivation needs reconfirmation");
    expect(derivation).toContain("Baseline version changed");
    expect(derivation).toContain("Market scope changed");

    const inconsistent = renderBanner(states.inconsistent, "en");
    expect(inconsistent).toContain("Entry-market mirror mismatch");
    expect(inconsistent).toContain("v13");
    expect(inconsistent).toContain("v12");

    const legacy = renderBanner(states.legacy, "en");
    expect(legacy).toContain("S1 baseline not recorded (legacy)");

    const unset = renderBanner(states.unset, "en");
    expect(unset).toContain("S1 baseline not set");

    for (const html of [current, stale, derivation, inconsistent, legacy, unset]) {
      expect(html).not.toMatch(/[가-힣]/);
      expect(html).toContain('role="status"');
      expect(html).toContain('aria-live="polite"');
    }
  });
});

describe("Phase 1 read-only contract", () => {
  test("no state renders a rebase button or any button/action", () => {
    for (const locale of ["ko", "en"] as const) {
      for (const data of Object.values(states)) {
        const html = renderBanner(data, locale);
        expect(html).not.toContain("<button");
        expect(html).not.toContain("최신 S1 버전으로 재기준화");
        expect(html).not.toContain("Rebase to latest S1 version");
      }
    }
  });

  test("S1ReferenceBanner source has no rebase action, no confirm modal and no Korean literal code", () => {
    const src = readFileSync(new URL(`${WEB}/components/S1ReferenceBanner.tsx`, import.meta.url), "utf8");
    expect(src).toContain('useTranslations("s1Reference")');
    expect(src).toContain('role="status"');
    expect(src).toContain('aria-live="polite"');
    expect(src).toContain('data-testid="s1-reference-banner"');
    expect(src).not.toContain("useConfirm");
    expect(src).not.toContain("s1-rebase");
    expect(src).not.toContain("api.post");
    expect(src).not.toContain("<button");
    expect(src).not.toContain('t("rebaseButton")');
    // Comments are allowed; strip line comments before checking for Hangul literals in code.
    const code = src
      .split("\n")
      .filter((line) => !line.trim().startsWith("//"))
      .join("\n");
    expect(code).not.toMatch(/[가-힣]/);
  });
});

describe("source wiring into Phase 1 mount surfaces", () => {
  const srcOf = (rel: string) => readFileSync(new URL(`${WEB}/${rel}`, import.meta.url), "utf8");

  test("EntryMarketFlow imports/renders S1ReferenceBanner and fetches /s1-reference", () => {
    const src = srcOf("components/EntryMarketFlow.tsx");
    expect(src).toContain('from "./S1ReferenceBanner.tsx"');
    expect(src).toContain("<S1ReferenceBanner");
    expect(src).toContain("/s1-reference");
    expect(src).toContain("loadS1Reference");
    expect(src).toContain("data={s1Reference}");
  });

  test("GateDecisionPanel imports/renders S1ReferenceBanner and fetches /s1-reference (opportunity and project via source opportunity)", () => {
    const src = srcOf("components/GateDecisionPanel.tsx");
    expect(src).toContain('from "./S1ReferenceBanner.tsx"');
    expect(src).toContain("<S1ReferenceBanner");
    expect(src).toContain("/s1-reference");
    expect(src).toContain("source_opportunity_id");
    expect(src).toContain("<S1ReferenceBanner data={effectiveS1Ref}");
  });

  test("BusinessCaseStage imports/renders S1ReferenceBanner, reads /s1-reference for the source opportunity and passes it to GateDecisionPanel", () => {
    const src = srcOf("components/stages/BusinessCaseStage.tsx");
    expect(src).toContain('from "../S1ReferenceBanner.tsx"');
    expect(src).toContain("<S1ReferenceBanner");
    expect(src).toContain("/s1-reference");
    expect(src).toContain("sourceOppId");
    expect(src).toContain("s1Reference={s1RefData}");
    expect(src).toContain("<S1ReferenceBanner data={s1RefData}");
  });
});

describe("s1Reference i18n catalog (ko/en)", () => {
  const lookup = (obj: unknown, path: string): unknown =>
    path
      .split(".")
      .reduce<unknown>(
        (acc, k) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined),
        obj,
      );

  test("design key list exists non-empty in both locales with required copy", () => {
    const required = [
      "s1Reference.staleTitle",
      "s1Reference.staleBody",
      "s1Reference.baseLabel",
      "s1Reference.latestLabel",
      "s1Reference.diffAnchor",
      "s1Reference.diffCagr",
      "s1Reference.diffGeography",
      "s1Reference.diffConfidence",
      "s1Reference.diffVersion",
      "s1Reference.rebaseButton",
      "s1Reference.rebaseConfirmTitle",
      "s1Reference.rebaseConfirmBody",
      "s1Reference.rebaseReasonLabel",
      "s1Reference.rebaseSuccess",
      "s1Reference.legacyLabel",
      "s1Reference.inconsistentLabel",
      "s1Reference.derivedLatestLabel",
      "s1Reference.derivationStaleTitle",
      "s1Reference.derivationStaleBody",
      "s1Reference.rederiveEntryMarket",
      "s1Reference.gateStaleAckTitle",
      "s1Reference.gateStaleAckReason",
      "s1Reference.gateStaleAckRequired",
      "s1Reference.generateNewCase",
      "s1Reference.readopt",
      "s1Reference.unsetLabel",
      "s1Reference.diffTitle",
      "s1Reference.staleBadge",
      "s1Reference.bannerLabel",
      "errors.codes.s1_stale_ack_required",
      "errors.codes.entry_market_derivation_stale",
    ];
    for (const key of required) {
      for (const cat of [ko, en]) {
        const v = lookup(cat, key);
        expect([key, typeof v]).toEqual([key, "string"]);
        expect(String(v).length).toBeGreaterThan(0);
      }
    }
    expect(lookup(ko, "s1Reference.baseLabel")).toBe("S1 v{version} 기준");
    expect(lookup(en, "s1Reference.baseLabel")).toBe("Based on S1 v{version}");
    expect(lookup(ko, "s1Reference.legacyLabel")).toBe("S1 기준선 미기록(레거시)");
    expect(lookup(en, "s1Reference.legacyLabel")).toBe("S1 baseline not recorded (legacy)");
    expect(lookup(ko, "s1Reference.derivationStaleTitle")).toBe("진입시장 도출 재확인 필요");
    expect(lookup(en, "s1Reference.derivationStaleTitle")).toBe("Entry-market derivation needs reconfirmation");
    expect(lookup(ko, "s1Reference.staleTitle")).toBe(
      "S1 최신 v{latest}이 완료되었습니다 — 이 화면은 v{base} 기준입니다",
    );
    expect(lookup(en, "s1Reference.staleTitle")).toBe(
      "S1 latest v{latest} is complete — this screen is based on v{base}",
    );
  });

  test("s1Reference key trees match between ko and en and every value is non-empty", () => {
    const keys = (o: unknown, prefix = ""): string[] =>
      Object.entries(o as Record<string, unknown>).flatMap(([k, v]) =>
        v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
      );
    const k = (ko as Record<string, unknown>).s1Reference as Record<string, unknown>;
    const e = (en as Record<string, unknown>).s1Reference as Record<string, unknown>;
    expect(keys(k).sort()).toEqual(keys(e).sort());
    for (const obj of [k, e]) {
      for (const key of keys(obj)) {
        const v = key.split(".").reduce<unknown>((acc, part) => (acc as Record<string, unknown>)[part], obj);
        expect(String(v).length).toBeGreaterThan(0);
      }
    }
  });

  test("ICU interpolation params match per key and no broken single-quoted braces", () => {
    const leaves = (o: unknown, prefix = ""): Array<[string, string]> =>
      Object.entries(o as Record<string, unknown>).flatMap(([k, v]) =>
        v && typeof v === "object" ? leaves(v, `${prefix}${k}.`) : typeof v === "string" ? [[`${prefix}${k}`, v]] : [],
      );
    const params = (v: string) => [...v.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]).sort();
    const enMap = new Map(leaves(en));
    for (const [key, value] of leaves(ko)) {
      if (
        !key.startsWith("s1Reference.") &&
        !key.startsWith("errors.codes.s1_stale") &&
        !key.startsWith("errors.codes.entry_market_derivation_stale")
      )
        continue;
      const enValue = enMap.get(key) ?? "";
      expect(params(enValue).join(",")).toBe(params(value).join(","));
      expect(/(?<!')'\{[^{}]*\}'(?!')/.test(value)).toBe(false);
      expect(/(?<!')'\{[^{}]*\}'(?!')/.test(enValue)).toBe(false);
    }
  });
});
