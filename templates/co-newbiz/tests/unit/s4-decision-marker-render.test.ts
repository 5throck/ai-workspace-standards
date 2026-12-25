// S4 route-decision screen — stored decision rationale, alternatives, scoring
// evidence and staging recommendation can carry marker tokens
// (`[[needs_verification]]`, `[[estimate_needs_verification]]`,
// `[[insufficient_evidence]]`) from the AI draft. DecisionTab and the
// DecisionHistory section must render them as localized chips; the editable
// form keeps the raw tokens.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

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
const ko = (await import(`${WEB}/locales/ko.json`)).default as Record<string, unknown>;
const en = (await import(`${WEB}/locales/en.json`)).default as Record<string, unknown>;
const { DecisionTab } = (await import(`${WEB}/components/stages/route-decision/DecisionTab.tsx`)) as {
  DecisionTab: unknown;
};

const catalogs = { ko, en } as const;
const RAW_TOKENS = ["[[needs_verification]]", "[[estimate_needs_verification]]", "[[insufficient_evidence]]"];

const renderWithLocale = (locale: "ko" | "en", element: unknown): string =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: catalogs[locale], now: new Date(), timeZone: "Asia/Seoul" },
      element as never,
    ),
  );

const markerLabel = (locale: "ko" | "en", code: string): string =>
  (catalogs[locale].common as { markers: Record<string, string> }).markers[code] ?? "";

const decision = {
  id: "dec-1",
  track: "greenfield" as const,
  sub_track: null,
  rationale: "결정 근거 [[needs_verification]] [[estimate_needs_verification]]",
  alternatives_considered: "검토 대안 [[insufficient_evidence]]",
  decided_by: "user-1",
  decided_at: "2026-12-18T01:00:00.000Z",
  intent: "integration",
  override_flagged: null,
  staging_recommended: "단계적 추진 [[estimate_needs_verification]]",
  total_score: 2.4,
  scores: [{ criterion: "fit", score: 2.4, evidence_note: "점수 근거 [[needs_verification]]" }],
  is_current: 1,
  superseded_by: null,
};

const selected = {
  id: "opp-1",
  name: "Test opportunity",
  market_scope: "KR",
  value_chain_node: null,
  attractiveness_score: null,
  synergy_score: null,
  rationale: "발굴 근거 [[needs_verification]]",
  synergy_rationale: null,
  market_size_krw_m: 100,
  growth_rate: 5,
  status: "selected" as const,
  project_id: null,
  deleted_at: null,
};

const baseCtx = () => ({
  tab: "decision" as const,
  decisions: [decision],
  saveDecision: () => {},
  canAct: false,
  track: "greenfield" as const,
  setTrack: () => {},
  intent: "" as const,
  setIntent: () => {},
  setSubTrack: () => {},
  subTrack: "",
  subs: [] as string[],
  overrideBlocked: false,
  intentStage: null,
  stagingHint: null,
  rationale: "",
  setRationale: () => {},
  alternatives: "",
  setAlternatives: () => {},
  draftSaving: false,
  performSaveDraft: () => {},
  saving: false,
  canSubmit: false,
  draftSavedAt: null,
  totalScore: null,
  allScored: true,
  setTab: () => {},
  historyYear: "",
  historyMonth: "",
  historyOpen: false,
  setHistoryOpen: () => {},
  setHistoryYear: () => {},
  setHistoryMonth: () => {},
  sessions: [],
});

describe("S4 route-decision marker rendering", () => {
  for (const locale of ["ko", "en"] as const) {
    test(`DecisionTab renders stored decision prose as localized chips (${locale})`, () => {
      const html = renderWithLocale(locale, createElement(DecisionTab, { ctx: baseCtx(), selected }));
      for (const token of RAW_TOKENS) expect(html).not.toContain(token);
      expect(html).toContain('data-marker="needs_verification"');
      expect(html).toContain('data-marker="estimate_needs_verification"');
      expect(html).toContain('data-marker="insufficient_evidence"');
      expect(html).toContain(markerLabel(locale, "needs_verification"));
      expect(html).toContain(markerLabel(locale, "insufficient_evidence"));
      expect(html).toContain(markerLabel(locale, "estimate_needs_verification"));
      // Surrounding prose survives.
      expect(html).toContain("결정 근거");
      expect(html).toContain("검토 대안");
      expect(html).toContain("발굴 근거");
    });
  }

  test("ordinary decision text renders unchanged with no marker chip", () => {
    const plainDecision = {
      ...decision,
      rationale: "근거가 확인된 문장입니다.",
      alternatives_considered: "대안 검토 완료",
      staging_recommended: null,
      scores: [{ criterion: "fit", score: 2.4, evidence_note: "점수 근거" }],
    };
    const plainSelected = { ...selected, rationale: "발굴 근거 문장" };
    const html = renderWithLocale(
      "ko",
      createElement(DecisionTab, { ctx: { ...baseCtx(), decisions: [plainDecision] }, selected: plainSelected }),
    );
    expect(html).not.toContain("data-marker=");
    expect(html).toContain("근거가 확인된 문장입니다.");
  });

  test("the editable form keeps the raw marker tokens in its textareas", () => {
    const html = renderWithLocale(
      "ko",
      createElement(DecisionTab, {
        ctx: { ...baseCtx(), rationale: "초안 [[needs_verification]]", alternatives: "대안 [[insufficient_evidence]]" },
        selected,
      }),
    );
    expect(html).toContain("초안 [[needs_verification]]");
    expect(html).toContain("대안 [[insufficient_evidence]]");
  });
});

describe("project overview, charter and S8 part header marker wiring", () => {
  const read = (rel: string) => readFileSync(join(import.meta.dirname, "../..", "app/web-next", rel), "utf8");

  test("project overview page renders charter prose fields through renderTextMarkers", () => {
    const src = read("app/projects/[id]/page.tsx");
    expect(src).toContain("renderTextMarkers(latest.purpose, tr)");
    expect(src).toContain("renderTextMarkers(latest.marketScope, tr)");
    expect(src).toContain("renderTextMarkers(latest.entryScope, tr)");
  });

  test("charter page renders purpose, scope and value-chain prose through renderTextMarkers", () => {
    const src = read("app/projects/[id]/charter/page.tsx");
    expect(src).toContain("renderTextMarkers(latest.purpose, tr)");
    expect(src).toContain("renderTextMarkers(latest.marketScope, tr)");
    expect(src).toContain("renderTextMarkers(latest.valueChainNode, tr)");
    expect(src).toContain("renderTextMarkers(latest.entryScope, tr)");
  });

  test("S8PartHeader renders its purpose line through renderTextMarkers", () => {
    const src = read("components/stages/S8PartHeader.tsx");
    expect(src).toContain("renderTextMarkers(v.purpose, tr)");
  });
});

describe("raw stored-prose JSX interpolation guard", () => {
  const WEB_ROOT = join(import.meta.dirname, "../..", "app/web-next");
  // Fields that may carry prompt marker tokens in stored prose. A JSX text
  // interpolation of one of these must go through a marker renderer (plain
  // attribute values use renderMarkersPlain/renderProsePlain).
  const FIELD = "(rationale|rationale_draft|alternatives_considered|marketScope|entryScope|valueChainNode|purpose)";
  const RAW_EXPR = new RegExp(`>\\s*\\{[^{}]*\\.${FIELD}\\b[^{}]*\\}`, "g");
  const SAFE_HELPER = /renderMarkers|renderTextMarkers|renderProse|renderMarkersPlain/;
  const EXEMPT_FRAGMENTS = [
    ".length",
    'tr("', // translation-key lookup or key-name string, not user-facing prose
    "promptPurposeText", // prompt-registry purpose keys (not model output)
    "entryDirty.current", // event handler statement, not a rendered value
  ];

  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return walk(full);
      return full.endsWith(".tsx") ? [full] : [];
    });

  test("every rendered rationale/purpose/scope field passes through a marker renderer", () => {
    const violations: string[] = [];
    for (const root of ["components", "app"]) {
      for (const file of walk(join(WEB_ROOT, root))) {
        const src = readFileSync(file, "utf8");
        for (const match of src.matchAll(RAW_EXPR)) {
          const fragment = match[0].replace(/\s+/g, " ");
          if (SAFE_HELPER.test(fragment)) continue;
          if (EXEMPT_FRAGMENTS.some((ex) => fragment.includes(ex))) continue;
          const line = src.slice(0, match.index ?? 0).split("\n").length;
          violations.push(`${file.slice(WEB_ROOT.length + 1)}:${line}: ${fragment.slice(0, 140)}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
