// S1 legacy incomplete external-reference retirement UI + flow seam
// (design 2026-12-15-s1-reference-horizon-legacy-retirement §4-§5, D-7/D-9).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";

const WEB = "../../app/web-next";
const {
  isLegacyReferenceFailureMessage,
  parseLegacyReferenceFailureMessage,
  joinLegacyMissingFields,
  legacyReferenceDetailsFromError,
  legacyAlertState,
  emptyLegacyRefAction,
} = (await import(`${WEB}/components/stages/market/legacy-reference.ts`)) as {
  isLegacyReferenceFailureMessage: (message: string | null | undefined) => boolean;
  parseLegacyReferenceFailureMessage: (message: string | null | undefined) => {
    label: string | null;
    missingFields: Array<"base_year" | "base_size_b" | "market_geography">;
  };
  joinLegacyMissingFields: (
    fields: Array<"base_year" | "base_size_b" | "market_geography">,
    translate: (key: string) => string,
  ) => string;
  legacyReferenceDetailsFromError: (err: unknown) => {
    referenceId: string | null;
    referenceLabel: string;
    missingFields: Array<"base_year" | "base_size_b" | "market_geography">;
  } | null;
  legacyAlertState: (
    details: { referenceId: string | null; referenceLabel: string; missingFields: string[] },
    target: { primaryName: string; analysisId: string; industryId: string | null },
  ) => Record<string, unknown>;
  emptyLegacyRefAction: () => Record<string, unknown>;
};
const { renderToStaticMarkup } = (await import(`${WEB}/node_modules/react-dom/server.js`)) as {
  renderToStaticMarkup: (el: unknown) => string;
};
const { createElement } = (await import(`${WEB}/node_modules/react/index.js`)) as {
  createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
};
const { NextIntlClientProvider } = (await import(`${WEB}/node_modules/next-intl`)) as {
  NextIntlClientProvider: unknown;
};
const { LegacyReferenceAlertDialog } = (await import(
  `${WEB}/components/stages/market/LegacyReferenceAlertDialog.tsx`
)) as { LegacyReferenceAlertDialog: unknown };
const { IndustryTable } = (await import(`${WEB}/components/stages/market/IndustryTable.tsx`)) as {
  IndustryTable: unknown;
};

const render = (el: unknown, locale: "ko" | "en" = "ko") =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      el,
    ),
  );

const MISSING = ["base_year", "base_size_b", "market_geography"] as const;
const STORED_ERROR =
  "출처 고정 차단(reference_legacy_incomplete) — 사람이 기록한 활성 외부 참조(DataM Intelligence)에 기준 연도·기준 규모·시장 범위가 없어 재분석할 수 없습니다(누락: base_year, base_size_b, market_geography). 기준값을 추정해 채우지 않으며, 레거시 참조를 폐기한 뒤 재분석하세요.";

describe("legacy-reference pure helpers", () => {
  test("detects the shared failure code and parses label + missing fields from the stored message", () => {
    expect(isLegacyReferenceFailureMessage(STORED_ERROR)).toBe(true);
    expect(isLegacyReferenceFailureMessage("some other failure")).toBe(false);
    expect(isLegacyReferenceFailureMessage(null)).toBe(false);
    expect(parseLegacyReferenceFailureMessage(STORED_ERROR)).toEqual({
      label: "DataM Intelligence",
      missingFields: [...MISSING],
    });
    expect(parseLegacyReferenceFailureMessage("no code")).toEqual({ label: null, missingFields: [] });
  });

  test("maps missing fields in stable order through the caller's translator", () => {
    const translated = joinLegacyMissingFields([...MISSING], (key) => `[${key}]`);
    expect(translated).toBe(
      "[legacyReferenceMissingFieldBaseYear], [legacyReferenceMissingFieldBaseSize], [legacyReferenceMissingFieldGeography]",
    );
  });

  test("extracts 409 reference_legacy_incomplete details and ignores other errors", () => {
    expect(
      legacyReferenceDetailsFromError({
        code: "reference_legacy_incomplete",
        details: {
          reference_id: "mer-1",
          reference_label: "DataM Intelligence",
          missing_fields: ["base_year", "market_geography", "bogus"],
        },
      }),
    ).toEqual({
      referenceId: "mer-1",
      referenceLabel: "DataM Intelligence",
      missingFields: ["base_year", "market_geography"],
    });
    expect(legacyReferenceDetailsFromError({ code: "something_else", details: {} })).toBeNull();
    expect(legacyReferenceDetailsFromError(null)).toBeNull();
  });

  test("legacyAlertState builds the alert state and emptyLegacyRefAction is idle/closed", () => {
    const state = legacyAlertState(
      { referenceId: "mer-1", referenceLabel: "DataM", missingFields: [...MISSING] },
      { primaryName: "산업", analysisId: "a1", industryId: "i1" },
    );
    expect(state).toMatchObject({
      phase: "alert",
      open: true,
      referenceId: "mer-1",
      referenceLabel: "DataM",
      missingFields: [...MISSING],
      busy: false,
      error: null,
    });
    expect(emptyLegacyRefAction()).toMatchObject({ phase: "idle", open: false, busy: false, error: null });
  });
});

describe("LegacyReferenceAlertDialog accessibility + i18n", () => {
  const props = {
    open: true,
    referenceLabel: "DataM Intelligence",
    missingFields: [...MISSING],
    busy: false,
    error: null as string | null,
    onConfirm: () => {},
    onCancel: () => {},
  };

  test("renders an alertdialog with modal semantics, labelled title/description and both actions", () => {
    const html = render(createElement(LegacyReferenceAlertDialog, props));
    expect(html).toContain('role="alertdialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("aria-labelledby=");
    expect(html).toContain("aria-describedby=");
    expect(html).toContain('data-testid="legacy-reference-alert-dialog"');
    expect(html).toContain("레거시 참조를 폐기해야 재분석할 수 있습니다");
    expect(html).toContain("DataM Intelligence");
    expect(html).toContain("기준 연도, 기준 규모, 시장 범위");
    expect(html).toContain("레거시 참조 폐기 후 재분석");
    expect(html).toContain("취소");
    expect(html).toContain('tabindex="-1"');
  });

  test("en locale parity for title, body, missing fields and actions", () => {
    const html = render(createElement(LegacyReferenceAlertDialog, props), "en");
    expect(html).toContain("The legacy reference must be retired before re-analysis");
    expect(html).toContain("base year, base size, market geography");
    expect(html).toContain("Retire legacy reference and re-analyze");
    expect(html).toContain(">Cancel<");
  });

  test("busy state disables both buttons, exposes aria-busy and shows the retiring label", () => {
    const html = render(createElement(LegacyReferenceAlertDialog, { ...props, busy: true }));
    expect(html).toContain("참조 폐기 중…");
    expect(html).toContain('aria-busy="true"');
    expect(html.match(/disabled/g)?.length).toBeGreaterThanOrEqual(2);
    const enHtml = render(createElement(LegacyReferenceAlertDialog, { ...props, busy: true }), "en");
    expect(enHtml).toContain("Retiring reference…");
  });

  test("error renders inline role=alert and closed state renders nothing", () => {
    const html = render(
      createElement(LegacyReferenceAlertDialog, { ...props, error: "레거시 참조 폐기 실패: network" }),
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("레거시 참조 폐기 실패: network");
    expect(render(createElement(LegacyReferenceAlertDialog, { ...props, open: false }))).toBe("");
  });
});

describe("IndustryTable legacy-reference error state", () => {
  const analysis = (over: Record<string, unknown> = {}) => ({
    id: "ana-1",
    status: "failed",
    current_step: 0,
    latest_version: null,
    created_at: "2026-12-15T00:00:00.000Z",
    completed_at: null,
    error_message: STORED_ERROR,
    ...over,
  });
  const row = (id: string, name: string, over: Record<string, unknown> = {}) => ({
    id,
    name_ko: name,
    name_en: null,
    ksic_code: null,
    driver_count: 0,
    analysis: analysis(over),
  });
  const buildCtx = (rows: unknown[], over: Record<string, unknown> = {}) => ({
    overview: {
      industries: rows,
      drivers: [],
      stats: { value_chain_links: 0, proxy_links: 0, series_count: 0, observation_count: 0 },
    },
    editing: null,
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
    ...over,
  });

  test("failed row with reference_legacy_incomplete renders inline alert + retire button with parsed context", () => {
    const rows = [row("ind-1", "데이터센터 비상전원 시험서비스")];
    const html = render(createElement(IndustryTable, { ctx: buildCtx(rows), rows: buildCtx(rows).flatRows }));
    expect(html).toContain('data-testid="legacy-reference-error-ana-1"');
    expect(html).toContain('role="alert"');
    expect(html).toContain("DataM Intelligence");
    expect(html).toContain("기준 연도, 기준 규모, 시장 범위");
    expect(html).toContain("레거시 참조 폐기 후 재분석");
    expect(html).toContain("btn-danger");
  });

  test("completed row keeping a prior version + legacy error also shows the inline action", () => {
    const rows = [
      row("ind-1", "산업", {
        status: "completed",
        latest_version: 13,
        completed_at: "2026-12-14T00:00:00.000Z",
      }),
    ];
    const html = render(createElement(IndustryTable, { ctx: buildCtx(rows), rows: buildCtx(rows).flatRows }));
    expect(html).toContain('data-testid="legacy-reference-error-ana-1"');
    expect(html).toContain("레거시 참조 폐기 후 재분석");
  });

  test("unrelated failures do not get the legacy-reference action", () => {
    const rows = [row("ind-1", "산업", { error_message: "analysis failed: timeout" })];
    const html = render(createElement(IndustryTable, { ctx: buildCtx(rows), rows: buildCtx(rows).flatRows }));
    expect(html).not.toContain('data-testid="legacy-reference-error-ana-1"');
    expect(html).not.toContain("레거시 참조 폐기 후 재분석");
  });

  test("busy row disables the button with aria-busy; row error renders as an alert", () => {
    const rows = [row("ind-1", "산업")];
    const action = {
      ...emptyLegacyRefAction(),
      phase: "error",
      busy: true,
      error: "레거시 참조 폐기 실패: boom",
      target: { primaryName: "산업", analysisId: "ana-1", industryId: "ind-1" },
    };
    const ctx = buildCtx(rows, { legacyRefAction: action });
    const html = render(createElement(IndustryTable, { ctx, rows: ctx.flatRows }));
    expect(html).toContain("참조 폐기 중…");
    expect(html).toContain('aria-busy="true"');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>참조 폐기 중…<\/button>/);
    expect(html).toContain("레거시 참조 폐기 실패: boom");
  });
});

describe("i18n catalog — new legacy-reference keys and errors.codes entry", () => {
  const lookup = (obj: unknown, path: string): unknown =>
    path
      .split(".")
      .reduce<unknown>(
        (acc, k) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined),
        obj,
      );
  const required = [
    "stages.s1.useMarketLinking.legacyReferenceAlertTitle",
    "stages.s1.useMarketLinking.legacyReferenceAlertBody",
    "stages.s1.useMarketLinking.legacyReferenceRetireAndRerun",
    "stages.s1.useMarketLinking.legacyReferenceRetiring",
    "stages.s1.useMarketLinking.legacyReferenceRetiredNotice",
    "stages.s1.useMarketLinking.legacyReferenceRetireFailed",
    "stages.s1.useMarketLinking.legacyReferenceMissingFieldBaseYear",
    "stages.s1.useMarketLinking.legacyReferenceMissingFieldBaseSize",
    "stages.s1.useMarketLinking.legacyReferenceMissingFieldGeography",
    "stages.s1.useMarketLinking.legacyReferenceInlineAlert",
    "stages.s1.useMarketLinking.scopeChangeReasonRequired",
    "errors.codes.reference_legacy_incomplete",
  ];
  test("all design keys exist non-empty in ko and en with ko/en parity", () => {
    for (const key of required) {
      for (const cat of [ko, en]) {
        const v = lookup(cat, key);
        expect([key, typeof v]).toEqual([key, "string"]);
        expect(String(v).length).toBeGreaterThan(0);
      }
    }
    const koNs = (ko as { stages: { s1: { useMarketLinking: Record<string, unknown> } } }).stages.s1.useMarketLinking;
    const enNs = (en as { stages: { s1: { useMarketLinking: Record<string, unknown> } } }).stages.s1.useMarketLinking;
    expect(Object.keys(koNs).sort()).toEqual(Object.keys(enNs).sort());
    for (const ns of [koNs, enNs]) {
      for (const k of Object.keys(ns)) expect(String(ns[k]).length).toBeGreaterThan(0);
    }
  });

  test("literal quotes around placeholders keep the repo ICU doubled-quote discipline", () => {
    for (const cat of [ko, en]) {
      expect(lookup(cat, "stages.s1.useMarketLinking.legacyReferenceAlertBody")).toContain("''{reference}''");
      expect(lookup(cat, "stages.s1.useMarketLinking.legacyReferenceRetiredNotice")).toContain("''{reference}''");
      expect(lookup(cat, "stages.s1.useMarketLinking.legacyReferenceInlineAlert")).toContain("''{reference}''");
    }
    expect(lookup(ko, "stages.s1.useMarketLinking.legacyReferenceRetireAndRerun")).toBe("레거시 참조 폐기 후 재분석");
    expect(lookup(en, "stages.s1.useMarketLinking.legacyReferenceRetireAndRerun")).toBe(
      "Retire legacy reference and re-analyze",
    );
  });
});

describe("component wiring source checks", () => {
  const srcOf = (rel: string) => readFileSync(new URL(`${WEB}/${rel}`, import.meta.url), "utf8");
  const linkingSrc = srcOf("components/stages/market/useMarketLinking.ts");

  test("openLinkModal rerun branch pre-checks GET external-reference and blocks on legacy_incomplete", () => {
    const start = linkingSrc.indexOf("async function openLinkModal(");
    const end = linkingSrc.indexOf("function nextFromGeographyStep(", start);
    const open = linkingSrc.slice(start, end);
    expect(open).toContain("/api/market-overview/analyses");
    expect(open).toContain("industry_id");
    expect(open).toContain("/external-reference");
    expect(open).toContain("reference?.legacy_incomplete");
    expect(open.indexOf("/external-reference")).toBeLessThan(
      open.indexOf("const step = initialLinkModalStep(rerunAnalysisId"),
    );
    // Every rerun opens at the geography step with no immediate candidate fetch (D-3).
    const rerunOpen = open.slice(open.indexOf("const step = initialLinkModalStep(rerunAnalysisId"));
    expect(rerunOpen).toContain("candidatesLoaded: false");
    expect(rerunOpen).not.toContain("fetchCandidates");
    expect(open).toContain("return;");
    expect(linkingSrc).toContain("if (epochRef.current !== epoch) return;");
  });

  test("retire handler re-checks GET, DELETEs with { id }, shows notice, refreshes and then calls openLinkModal", () => {
    const start = linkingSrc.indexOf("async function runLegacyRetire(");
    const end = linkingSrc.indexOf("function cancelLegacyReferenceRetire(", start);
    const handler = linkingSrc.slice(start, end);
    expect(handler).toContain("fetchActiveExternalReference(industryId)");
    expect(handler).toContain("if (active?.legacy_incomplete)");
    const getIdx = handler.indexOf("fetchActiveExternalReference(");
    const deleteIdx = handler.indexOf("api.delete(");
    expect(deleteIdx).toBeGreaterThan(getIdx);
    expect(handler).toContain("/external-reference");
    expect(handler).toContain("id: active.id");
    expect(handler.indexOf("legacyReferenceRetiredNotice")).toBeGreaterThan(deleteIdx);
    expect(handler.indexOf("await refreshOverview()")).toBeGreaterThan(handler.indexOf("legacyReferenceRetiredNotice"));
    expect(handler.indexOf("await openLinkModal(")).toBeGreaterThan(handler.indexOf("await refreshOverview()"));
    expect(handler).toContain("legacyReferenceRetireFailed");
    expect(handler).toContain("busy: false");
    expect(handler).toContain('phase: "error"');
  });

  test("DELETE is only in the explicit retire flow (no automatic DELETE) and 409 converges to the same alert path", () => {
    expect(linkingSrc.match(/api\.delete\(/g)?.length).toBe(1);
    const openStart = linkingSrc.indexOf("async function openLinkModal(");
    const openEnd = linkingSrc.indexOf("function nextFromGeographyStep(", openStart);
    expect(linkingSrc.slice(openStart, openEnd)).not.toContain("api.delete(");
    expect(linkingSrc).toContain("legacyReferenceDetailsFromError(err)");
    expect(linkingSrc).toContain("setLegacyRefAction(legacyAlertState(legacyDetails, target))");
    expect(linkingSrc).toContain("retireLegacyReferenceAndRerun");
    expect(linkingSrc).toContain("cancelLegacyReferenceRetire");
    expect(linkingSrc).toContain("legacyRefAction");
  });

  test("LegacyReferenceAlertDialog uses modal focus trap, alertdialog semantics, busy gating and error alert", () => {
    const src = srcOf("components/stages/market/LegacyReferenceAlertDialog.tsx");
    expect(src).toContain('role="alertdialog"');
    expect(src).toContain('aria-modal="true"');
    expect(src).toContain("aria-labelledby={titleId}");
    expect(src).toContain("aria-describedby={descriptionId}");
    expect(src).toContain("useModalFocus");
    expect(src).toContain("if (busy) return;");
    expect(src).toContain("disabled={busy}");
    expect(src).toContain("aria-busy={busy || undefined}");
    expect(src).toContain('role="alert"');
    expect(src).toContain("titleRef.current?.focus");
    expect(src).toContain("legacyReferenceAlertTitle");
    expect(src).toContain("legacyReferenceAlertBody");
    expect(src).toContain("legacyReferenceRetireAndRerun");
    expect(src).toContain("legacyReferenceRetiring");
  });

  test("IndustryTable renders the inline alert/button and delegates to the shared handler", () => {
    const src = srcOf("components/stages/market/IndustryTable.tsx");
    expect(src).toContain("isLegacyReferenceFailureMessage");
    expect(src).toContain("parseLegacyReferenceFailureMessage");
    expect(src).toContain("legacyReferenceInlineAlert");
    expect(src).toContain('role="alert"');
    expect(src).toContain("legacyReferenceRetireAndRerun");
    expect(src).toContain("legacyReferenceRetiring");
    expect(src).toContain("retireLegacyReferenceAndRerun({");
    expect(src).toContain("legacyRefAction");
    expect(src).toContain("aria-busy={legacyRowBusy || undefined}");
  });

  test("MarketAnalysisStage mounts the alert dialog in both list and detail branches", () => {
    const src = srcOf("components/stages/market/MarketAnalysisStage.tsx");
    expect(src.match(/<LegacyReferenceAlertDialog/g)?.length).toBe(2);
    expect(src).toContain("open={legacyRefAction.open}");
    expect(src).toContain("retireLegacyReferenceAndRerun()");
    expect(src).toContain("cancelLegacyReferenceRetire");
    expect(src).toContain('role="status"');
  });
});
