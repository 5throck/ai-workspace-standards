// English-name field in the inline S1 industry editor (design 2026-12-15-industry-name-en-auto,
// Accessibility + Preview sections): render with the field, a11y wiring, ko/en catalog parity,
// and the PATCH body the editor sends.
import { describe, expect, test } from "bun:test";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";
import { buildIndustryEditPatch } from "../../app/web-next/components/stages/market/industry-edit.ts";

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
const { IndustryTable } = (await import(`${WEB}/components/stages/market/IndustryTable.tsx`)) as {
  IndustryTable: unknown;
};
const { emptyLegacyRefAction } = (await import(`${WEB}/components/stages/market/legacy-reference.ts`)) as {
  emptyLegacyRefAction: () => Record<string, unknown>;
};

const render = (el: unknown, locale: "ko" | "en" = "ko") =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      el,
    ),
  );

const industry = (nameEn: string | null) => ({
  id: "ind-1",
  name_ko: "산업용 센서",
  name_en: nameEn,
  ksic_code: null,
  driver_count: 0,
  analysis: null,
});

function ctxFor(editing: unknown, rows: unknown[]) {
  return {
    overview: {
      industries: rows,
      drivers: [],
      stats: { value_chain_links: 0, proxy_links: 0, series_count: 0, observation_count: 0 },
    },
    editing,
    selectedIndustry: null,
    setEditing: () => {},
    canCurate: true,
    pinBusyId: null,
    togglePin: async () => {},
    loadDetail: () => {},
    savingEdit: false,
    visibleIndustries: rows,
    flatRows: rows.map((ind) => ({ ind, relation: null, childCount: 0, expanded: false, onToggle: null })),
    saveEdit: async () => {},
    deleteIndustry: () => {},
    STALE_DAYS: 90,
    relDate: () => "2026-12-15",
    rerunAnalysis: async () => {},
    legacyRefAction: emptyLegacyRefAction(),
    retireLegacyReferenceAndRerun: async () => {},
  };
}

describe("IndustryTable — inline editor English name field", () => {
  const editing = {
    id: "ind-1",
    name: "산업용 센서",
    code: "",
    nameEn: "Operational technology (OT) security",
    nameEnOriginal: "Operational technology (OT) security",
  };

  test("the editor shows the current English name in a labelled, described, length-limited input (ko)", () => {
    const rows = [industry("Operational technology (OT) security")];
    const html = render(
      createElement(IndustryTable, { ctx: ctxFor(editing, rows), rows: ctxFor(editing, rows).flatRows }),
    );
    expect(html).toContain('value="Operational technology (OT) security"');
    expect(html).toContain("영문명");
    expect(html).toContain('lang="en"');
    expect(html).toContain('maxLength="120"');
    // The hint is wired to the input through aria-describedby.
    expect(html).toContain('aria-describedby="industry-name-en-hint-ind-1"');
    expect(html).toContain('id="industry-name-en-hint-ind-1"');
    expect(html).toContain("한글 산업명을 바꾸면 영문명이 자동으로 제안됩니다");
  });

  test("the English locale renders the English label and hint", () => {
    const rows = [industry("Operational technology (OT) security")];
    const ctx = ctxFor(editing, rows);
    const html = render(createElement(IndustryTable, { ctx, rows: ctx.flatRows }), "en");
    expect(html).toContain("English name");
    expect(html).toContain("Suggested automatically when the Korean name changes");
  });

  test("without an editing session the English field is not rendered", () => {
    const rows = [industry("Operational technology (OT) security")];
    const ctx = ctxFor(null, rows);
    const html = render(createElement(IndustryTable, { ctx, rows: ctx.flatRows }));
    expect(html).not.toContain("industry-name-en-hint-ind-1");
  });

  test("ko/en catalogs carry the same non-empty English-name keys", () => {
    for (const [ns, keys] of [
      ["industryTable", ["englishNameHint", "englishNameLabel", "englishNamePlaceholder"]],
      ["useMarketList", ["theEnglishNameMustUseLatinLetters"]],
    ] as const) {
      for (const key of keys) {
        const k = (ko.stages.s1 as unknown as Record<string, Record<string, string>>)[ns][key];
        const e = (en.stages.s1 as unknown as Record<string, Record<string, string>>)[ns][key];
        expect(k?.length).toBeGreaterThan(0);
        expect(e?.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("buildIndustryEditPatch — what the editor sends", () => {
  const base = { name: " 산업용 센서 솔루션 ", code: " 26299 ", nameEn: "X", nameEnOriginal: "X" };
  test("an untouched English name is omitted so the server can follow a Korean rename", () => {
    expect(buildIndustryEditPatch(base)).toEqual({ name_ko: "산업용 센서 솔루션", ksic_code: "26299" });
  });
  test("a typed English name is sent, trimmed", () => {
    expect(buildIndustryEditPatch({ ...base, nameEn: "  industrial sensor suite " })).toEqual({
      name_ko: "산업용 센서 솔루션",
      ksic_code: "26299",
      name_en: "industrial sensor suite",
    });
  });
  test("a cleared English name sends null (request a fresh suggestion); an empty KSIC sends null", () => {
    expect(buildIndustryEditPatch({ ...base, code: "", nameEn: "  " })).toEqual({
      name_ko: "산업용 센서 솔루션",
      ksic_code: null,
      name_en: null,
    });
  });
  test("an originally empty English name left empty is not sent", () => {
    expect(buildIndustryEditPatch({ ...base, nameEn: "", nameEnOriginal: "" })).not.toHaveProperty("name_en");
  });
});
