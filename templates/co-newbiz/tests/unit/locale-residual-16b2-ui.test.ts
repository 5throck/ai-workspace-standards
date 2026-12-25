// PR 16b (part 2) — UI chrome/view-helper locale catalogs + error-code catalog fixes
// (ADR-0230 / design 2026-12-16-llm-output-locale §8, §12 row 16 follow-up).
import { describe, expect, test } from "bun:test";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";

const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;

type Catalog = Record<string, unknown>;
function dot(cat: Catalog, key: string): unknown {
  return key
    .split(".")
    .reduce<unknown>((acc, k) => (acc && typeof acc === "object" ? (acc as Catalog)[k] : undefined), cat);
}

describe("error catalog — missing codes resolved and reconfirm_* moved under errors.codes", () => {
  const codes = [
    "baseline_empty",
    "cycle_exists",
    "findings_open",
    "needs_classification",
    "pending_approval",
    "disabled",
    "release_pending",
    "run_required",
    "tranche_exists",
    "reconfirm_clearer_is_maker",
    "reconfirm_exists",
    "reconfirm_items_unmet",
    "reconfirm_not_open",
    "reconfirmation_required",
  ];
  test("every code exists non-empty in both locales", () => {
    for (const code of codes) {
      expect(typeof dot(ko as Catalog, `errors.codes.${code}`)).toBe("string");
      expect(typeof dot(en as Catalog, `errors.codes.${code}`)).toBe("string");
      expect(String(dot(ko as Catalog, `errors.codes.${code}`)).trim()).not.toBe("");
    }
  });
  test("no reconfirm_* key remains directly under errors", () => {
    for (const key of Object.keys((ko as Catalog).errors as Catalog)) {
      expect(key.startsWith("reconfirm")).toBe(false);
    }
    for (const key of Object.keys((en as Catalog).errors as Catalog)) {
      expect(key.startsWith("reconfirm")).toBe(false);
    }
  });
  test("describeAuthError localized through a translator and preserves locked server detail", async () => {
    const authClientPath = "../../app/web-next/lib/auth-client.tsx";
    const { describeAuthError } = (await import(authClientPath)) as {
      describeAuthError: (err: unknown, tr?: (key: string, fallback: string) => string) => string;
    };
    const { ApiError } = await import("../../app/web-next/lib/api.ts");
    const tr = (key: string, fallback: string) => String(dot(en as Catalog, `errors.codes.${key}`) ?? fallback);
    expect(describeAuthError(new ApiError(401, "invalid_credentials", "x"), tr)).toBe(
      en.errors.codes.invalid_credentials,
    );
    expect(describeAuthError(new ApiError(403, "pending_approval", "x"), tr)).toBe(en.errors.codes.pending_approval);
    expect(describeAuthError(new ApiError(403, "disabled", "x"), tr)).toBe(en.errors.codes.disabled);
    expect(describeAuthError(new ApiError(423, "locked", "Locked until 10:00"), tr)).toBe("Locked until 10:00");
    expect(HANGUL.test(describeAuthError(new ApiError(401, "invalid_credentials", "x"), tr))).toBe(false);
  });
  test("invalid_request keeps the specific server detail instead of hiding it behind the generic code", async () => {
    const { resolveApiErrorText, setApiErrorTranslator } = await import("../../app/web-next/lib/error-messages.ts");
    setApiErrorTranslator((code) => (code === "invalid_request" ? String(en.errors.codes.invalid_request) : null));
    try {
      expect(resolveApiErrorText("invalid_request", "capture_rate must be a number greater than or equal to 0.")).toBe(
        `Invalid request. (capture_rate must be a number greater than or equal to 0.)`,
      );
      expect(resolveApiErrorText("no_such_code", "Server developer prose.")).toBe("Server developer prose.");
    } finally {
      setApiErrorTranslator(null);
    }
  });
});

describe("view helpers render in the requested locale", () => {
  test("entry-market-flow-state", async () => {
    const m = await import("../../app/web-next/lib/entry-market-flow-state.ts");
    const s = m.deriveFlowState(
      {
        linkProvenance: "manual",
        newerVersionAvailable: true,
        scopeSet: true,
        derivationSet: true,
        computed: { entry_market_krw_m: 20000, factor_product: 0.25 },
        legacyAnchor: null,
        s1: { version_no: 3, confidence_grade: "B" },
      },
      "en",
    );
    expect(HANGUL.test(s.chips.step1.label)).toBe(false);
    expect(HANGUL.test(s.header.anchorLine)).toBe(false);
    expect(HANGUL.test(s.header.s1Line ?? "")).toBe(false);
    expect(HANGUL.test(s.warnings.staleLine ?? "")).toBe(false);
    expect(HANGUL.test(m.marketBriefExample({ industryName: "Robotics", regionLabels: ["EU"] }, "en"))).toBe(false);
    expect(
      HANGUL.test(
        m.derivationFormError(
          [{ factor: "1.5", source: "a", as_of: "2026", note: "", region_tags: "", segment_tags: "", origin: null }],
          "en",
        ) ?? "",
      ),
    ).toBe(false);
  });

  test("business-goals-view", async () => {
    const m = await import("../../app/web-next/lib/business-goals-view.ts");
    expect(HANGUL.test(m.sourceView("project", "en").label)).toBe(false);
    expect(HANGUL.test(m.attainmentView("met", "en").label)).toBe(false);
    expect(HANGUL.test(m.bannerText({ kind: "none", standardsApply: true }, "en").message)).toBe(false);
    expect(HANGUL.test(m.goalsLoadErrorText({ code: "migration_pending" }, "f", "en"))).toBe(false);
    expect(HANGUL.test(m.s8PartView("financial", "en").purpose)).toBe(false);
  });

  test("checklist review badge", async () => {
    const m = await import("../../app/web-next/lib/checklist-review-status.ts");
    const b = m.reviewBadge({ review_status: "confirmed", reviewer: "Kim", verified_on: "2026-10-13" }, "en");
    expect(HANGUL.test(b.label)).toBe(false);
    expect(HANGUL.test(b.title)).toBe(false);
    expect(m.reviewBadge({}).label).toBe("AI 작성·검토 전");
  });

  test("greenfield structure view tranche helpers", async () => {
    const m = await import("../../app/web-next/lib/greenfield-structure-view.ts");
    const t = { created_by: "u1", pending_release: { requested_by: "u2", requested_at: "2026-01-01" } };
    const ra = m.releaseAction(t, "u2", "en");
    expect(HANGUL.test(ra.label)).toBe(false);
    expect(HANGUL.test(ra.stateText ?? "")).toBe(false);
    expect(HANGUL.test(m.trancheErrorText("second_person_required", "f", "en"))).toBe(false);
    expect(
      HANGUL.test(
        m.validateTrancheForm({ trancheNo: "0", amount: "1", currency: "KRW", releaseCondition: "x" }, [], "en") ?? "",
      ),
    ).toBe(false);
    expect(HANGUL.test(m.balanceView({ sources: 0, uses: 0, balanced: false }, "en")?.text ?? "")).toBe(false);
  });

  test("post-management view helpers", async () => {
    const m = await import("../../app/web-next/lib/post-management-view.ts");
    expect(HANGUL.test(m.scorecardErrorText("run_required", 409, "x", "en"))).toBe(false);
    expect(m.scorecardErrorText("invalid_request", 400, "field is required", "en")).toContain("field is required");
    expect(HANGUL.test(m.effectiveClassText(undefined, "driving", () => "Driving", "en"))).toBe(false);
  });

  test("stage tabs, stage handoff and sketch block labels expose en keys", async () => {
    const tabs = await import("../../app/web-next/lib/stage-tabs.ts");
    for (const group of tabs.STAGE_TAB_GROUPS) {
      expect(typeof group.nameKey).toBe("string");
      expect(HANGUL.test(String(dot(en as Catalog, group.nameKey!)))).toBe(false);
      for (const tab of [...group.tabs, ...group.more, ...(group.subtabs ?? [])]) {
        if (tab.labelKey) expect(HANGUL.test(String(dot(en as Catalog, tab.labelKey)))).toBe(false);
      }
    }
    const handoff = await import("../../app/web-next/lib/stage-handoff.ts");
    const h = handoff.stageHandoff("S8", "en");
    expect(h.inputs.length).toBeGreaterThan(0);
    expect(HANGUL.test([...h.inputs, h.output].join(" "))).toBe(false);
    const sketch = await import("../../app/web-next/lib/sketch-schema.ts");
    expect(HANGUL.test(sketch.sketchBlockLabel("channels", "en"))).toBe(false);
  });
});
