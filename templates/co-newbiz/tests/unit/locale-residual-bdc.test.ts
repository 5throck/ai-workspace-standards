// Residual class B/D deterministic prose, UI labels and class C error strings
// (ADR-0230 / design 2026-12-16-llm-output-locale §6.3-§6.4, §8). Covers
// catalog parity/English rendering for this wave's namespaces and re-asserts
// the prior A-fixes that must stay intact.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";
import { catalogText } from "../../app/web-next/lib/localization/prose.ts";
import {
  MODE_LABEL,
  modeLabel,
  s11Title,
  modeBadgeText,
  modeErrorText,
  validateModeChange,
  modeEventSummary,
  modeOptions,
  businessUnitFormLabel,
  type ModeState,
} from "../../app/web-next/lib/establishment-mode-view.ts";
import {
  statusLabel,
  originLabel,
  notApplicableNote,
  validateStatusForm,
  validateReopenReason,
  establishmentErrorText,
  eventSummary,
  assigneeView,
  reopenWarningText,
} from "../../app/web-next/lib/establishment-view.ts";
import {
  attainabilityGradeLabel,
  heldStatusLabel,
  necessityLabel,
  resolutionExpectedLevelHint,
  resolutionLabel,
  gapSourceLabel,
  gapCautions,
  HELD_STATUS_LABEL,
  NECESSITY_LABEL,
} from "../../app/web-next/lib/capability-gap.ts";
import { capabilityDdCoverageLabel, validateCapabilityDdInput } from "../../app/web-next/lib/capability-dd.ts";
import { s3Changes } from "../../app/web-next/lib/capability-linkage.ts";
import { judgementFieldLabel, JUDGEMENT_FIELD_LABEL } from "../../app/web-next/lib/capability-judgement-ai-merge.ts";
import {
  CAPABILITY_BLOCK_TITLE,
  MILESTONE_BLOCK_TITLE,
  SUB_CATEGORY_LABEL,
  capabilityBlockTitle,
  categoryLabel,
  subCategoryLabel,
  subCategoryHint,
  subCategoryS8Note,
  deriveCapabilityCostLines,
  reflectionSummary,
  unifiedFooter,
  unifiedInvestmentRows,
  validateLineYears,
  validateSimOverrides,
} from "../../app/web-next/lib/capability-cost-lines.ts";
import {
  goalDirectionText,
  pmiHiddenNote,
  validateMigrationNote,
  evidenceRefHint,
  buildScorecardPayload,
} from "../../app/web-next/lib/post-management-view.ts";
import { stageArtifactLabel, stageArtifactTabs } from "../../app/web-next/lib/review/stage-artifact-labels.ts";
import { recommendedLabel, executionBaselineS11Check } from "../../app/web-next/lib/greenfield-execution.ts";
import { resolveApiErrorText, setApiErrorTranslator } from "../../app/web-next/lib/error-messages.ts";

const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;
type Catalog = Record<string, unknown>;
const dot = (cat: Catalog, key: string): unknown =>
  key.split(".").reduce<unknown>((acc, k) => (acc && typeof acc === "object" ? (acc as Catalog)[k] : undefined), cat);

const NEW_NAMESPACES = [
  "components.stageArtifactLabels",
  "components.establishmentModeView",
  "components.establishmentView",
  "components.capabilityGap",
  "components.capabilityDd",
  "components.capabilityCostLines",
  "components.capabilityAttainability",
  "components.postManagementView",
  "components.greenfieldExecution",
] as const;

function leafKeys(obj: unknown, prefix = ""): string[] {
  if (typeof obj === "string") return [prefix];
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return [];
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) => leafKeys(v, prefix ? `${prefix}.${k}` : k));
}

describe("new catalogs have ko/en parity and English values carry no Hangul", () => {
  for (const ns of NEW_NAMESPACES) {
    test(ns, () => {
      const koObj = dot(ko as Catalog, ns);
      const enObj = dot(en as Catalog, ns);
      expect(koObj).toBeDefined();
      expect(enObj).toBeDefined();
      const koKeys = leafKeys(koObj).sort();
      const enKeys = leafKeys(enObj).sort();
      expect(enKeys).toEqual(koKeys);
      expect(koKeys.length).toBeGreaterThan(0);
      for (const key of enKeys) {
        const k = dot(ko as Catalog, `${ns}.${key}`);
        const e = dot(en as Catalog, `${ns}.${key}`);
        expect(typeof k).toBe("string");
        expect(typeof e).toBe("string");
        expect(String(k).trim().length).toBeGreaterThan(0);
        expect(String(e).trim().length).toBeGreaterThan(0);
        expect(HANGUL.test(String(e)), `${ns}.${key}`).toBe(false);
      }
    });
  }
});

describe("establishment mode/view helpers localize; Korean defaults stay exact", () => {
  test("mode labels, titles, badges, options and errors", () => {
    expect(MODE_LABEL.new_entity).toBe("신규 법인 설립");
    expect(modeLabel("business_unit")).toBe("신규 사업부 추진");
    expect(modeLabel(null, "en")).toBe("Not decided");
    expect(s11Title("new_entity", "en")).toBe("Establishment execution — 5 steps (New Legal Entity Formation)");
    expect(modeBadgeText("business_unit", "en")).toBe("Establishment mode: New business unit");
    expect(modeBadgeText(null, "en")).toBe("Establishment mode not decided");
    expect(modeErrorText("human_only", "fallback", "en")).toBe(
      "A person must confirm the establishment type. Agents can only propose.",
    );
    expect(modeErrorText("unknown", "raw", "en")).toBe("raw");
    expect(validateModeChange("new_entity", "new_entity", "", "en")).toBe(
      "This is the current establishment type. Choose a different type.",
    );
    expect(validateModeChange(null, "new_entity", "", "en")).toBeNull();
    const state = { allowed_modes: ["new_entity"] } as Pick<ModeState, "allowed_modes">;
    const opts = modeOptions(state, "internal", "en");
    expect(opts[1]?.disabled).toBe(true);
    expect(opts[1]?.disabledReason).toContain("new business unit");
    expect(modeEventSummary({ kind: "change", from_mode: "new_entity", to_mode: "business_unit" }, "en")).toBe(
      "Establishment mode changed New Legal Entity Formation → New business unit",
    );
    expect(businessUnitFormLabel("cic", "en")).toBe("Corporate independent company (CIC)");
  });

  test("establishment execution view helpers", () => {
    expect(statusLabel("in_progress")).toBe("진행 중");
    expect(statusLabel("done", "en")).toBe("Done");
    expect(originLabel("joint", "en")).toBe("Joint venture");
    expect(originLabel("weird", "en")).toBe("weird");
    expect(originLabel(null, "en")).toBe("Unclassified");
    expect(notApplicableNote("acquisition", "en")).toContain("Acquisition");
    expect(notApplicableNote("acquisition")).toContain("PMI");
    expect(validateStatusForm({ status: "done", evidence_url: " ", note: "" }, "en")).toContain("evidence URL");
    expect(validateReopenReason("short", "en")).toContain("at least 10");
    expect(validateReopenReason("long enough reason", "en")).toBeNull();
    expect(establishmentErrorText("reopen_required", "x", "en")).toContain("reopened");
    expect(establishmentErrorText("weird", "server message", "en")).toBe("server message");
    expect(assigneeView(undefined, "en").name).toBe("Unassigned");
    expect(
      eventSummary(
        {
          id: "e1",
          step_no: 1,
          kind: "status_change",
          from_status: "pending",
          to_status: "done",
          from_assignee: null,
          to_assignee: null,
          reason: null,
          evidence_url: null,
          actor_name: null,
          actor_user_id: "u1",
          via: "mcp",
          created_at: "2026-12-17T00:00:00Z",
        },
        "en",
      ),
    ).toBe("Status changed → Done · MCP");
    expect(reopenWarningText({ steps: [4, 5], count: 2, since: "2026-12-17" }, "en")).toContain("steps 4·5");
  });
});

describe("capability helpers localize; Korean defaults stay exact", () => {
  test("labels and helper maps", () => {
    expect(HELD_STATUS_LABEL.leading).toBe("업계 리딩");
    expect(NECESSITY_LABEL.partial_essential).toBe("부분 필수");
    expect(attainabilityGradeLabel("high")).toBe("높음");
    expect(attainabilityGradeLabel("high", "en")).toBe("High");
    expect(attainabilityGradeLabel(null, "en")).toBe("Unjudged");
    expect(heldStatusLabel("none", "en")).toBe("Not held");
    expect(heldStatusLabel("bad" as never, "en")).toBe("Unjudged");
    expect(necessityLabel("optional", "en")).toBe("Optional");
    expect(necessityLabel("", "en")).toBe("Not set");
    expect(resolutionLabel("partner", "en")).toBe("Strategic partnership");
    expect(resolutionLabel(null, "en")).toBe("");
    expect(resolutionExpectedLevelHint("build", "en")).toContain("after building it");
    expect(gapSourceLabel("synergy_area", true, "en")).toBe("Derived from synergy area");
    expect(gapSourceLabel("manual", false, "en")).toBe("Manual entry");
    expect(judgementFieldLabel("expectedLevel", "en")).toBe("Expected level");
    expect(JUDGEMENT_FIELD_LABEL.rationale).toBe("근거·증빙");
    expect(capabilityDdCoverageLabel("resolved")).toBe("해소 (대상 보유)");
    expect(capabilityDdCoverageLabel("unresolved", "en")).toBe("Unresolved (own investment needed)");
    const cautions = gapCautions(
      { necessity: "essential", requiredLevel: "", currentLevel: "", held: { status: "none" } as never },
      "en",
    );
    expect(cautions.map((c) => c.label)).toContain("Required level not described");
    expect(cautions.map((c) => c.label)).toContain("Current level not described");
    const changes = s3Changes(
      {
        id: "r1",
        capability: "c",
        source: "manual",
        requiredNote: "",
        necessity: "essential",
        necessityScopeNote: "",
        held: { status: "none", holders: [], evidence: "" },
        resolution: null,
        note: "",
        requiredLevel: "",
        currentLevel: "",
        attainability: {
          closingCostKrwM: null,
          monthsToAttain: null,
          grade: null,
          rationale: "",
          evidence: [],
          draftedBy: null,
          confirmedBy: null,
          confirmedAt: null,
          s3Snapshot: {
            capability: "c",
            requiredNote: "",
            heldStatus: "none",
            requiredLevel: "",
            currentLevel: "",
            necessity: "",
          },
        },
      } as never,
      "en",
    );
    expect(changes.map((c) => c.label)).toContain("Necessity");
  });

  test("capability-dd validation errors are English developer prose", () => {
    const known = new Set(["gap-1"]);
    expect(() => validateCapabilityDdInput({ rowId: "gap-1", capability: "c", coverage: "met" }, known)).toThrow(
      /coverage must be one of/,
    );
    expect(() => validateCapabilityDdInput({ rowId: "gap-x", capability: "c", coverage: "partial" }, known)).toThrow(
      /Unknown required capability row/,
    );
  });
});

describe("capability cost lines catalog + English rendering", () => {
  test("static labels keep Korean defaults and render in English", () => {
    expect(CAPABILITY_BLOCK_TITLE).toBe("역량 해소 비용 (S5 판정에서 연동)");
    expect(MILESTONE_BLOCK_TITLE).toBe("마일스톤 후보 (사후관리 연동 예정)");
    expect(SUB_CATEGORY_LABEL.land_building).toBe("토지·건물");
    expect(categoryLabel("capex")).toBe("설비투자");
    expect(categoryLabel("capex", "en")).toBe("Capital expenditure");
    expect(capabilityBlockTitle("en")).toContain("Capability closing cost");
    expect(subCategoryLabel("rnd_development", "en")).toBe("Research and development");
    expect(subCategoryHint("it_software", "en")).toContain("SaaS");
    expect(subCategoryHint("land_building", "en")).toBe("");
    expect(subCategoryS8Note("en")).toContain("s5_plan_full");
  });

  test("derived lines, summaries and footers render in the requested locale", () => {
    const rows = [
      {
        id: "k1",
        capability: "Precision machining",
        resolution: "build" as const,
        category: "capex" as const,
        closing_cost_krw_m: 3000,
        months_to_attain: 12,
        grade: "high",
        confirmed_at: "2026-12-17T00:00:00.000Z",
        stale: false,
        period: null,
      },
    ];
    const view = deriveCapabilityCostLines(rows, [], "en");
    const line = view.lines[0]!;
    expect(line.line).toBe("Precision machining capability closing");
    expect(line.resolutionLabel).toBe("Build in-house");
    expect(line.stateLabel).toBe("Can reflect");
    const totals = {
      reflectedCount: 1,
      reflectedKrwM: 3000,
      grandKrwM: 3000,
      manualExcludedNeedsConfirm: 0,
    } as never;
    expect(reflectionSummary(totals, "en")).toContain("1 item reflected");
    expect(reflectionSummary(totals)).toContain("1건 반영");
    expect(
      unifiedFooter([{ kind: "capability", capabilityKey: "k1", pendingRemoval: false } as never], totals, "en").text,
    ).toContain("1 item");
    const unified = unifiedInvestmentRows([], [line], {}, {}, "en")[0];
    expect(unified && unified.kind === "capability" ? unified.note : "").toContain("Linked from S5 judgement");
  });

  test("class C validation strings are English developer text", () => {
    expect(validateSimOverrides({ bogus: 1 })).toContain("Invalid simulation override shape");
    expect(validateLineYears({ startYear: 0, category: "labor", period: "lumpsum" }, 5)).toContain(
      "Pre-launch investment",
    );
    expect(validateLineYears({ startYear: 6 }, 5)).toContain("review horizon");
  });
});

describe("post-management helpers localize; Korean defaults stay", () => {
  test("directions, migration note, evidence hint, scorecard errors", () => {
    expect(goalDirectionText("gte")).toBe("이상");
    expect(goalDirectionText("gte", "en")).toBe("or more");
    expect(pmiHiddenNote("en")).toContain("read-only");
    expect(validateMigrationNote("", 2000, "en")).toBe("Enter a migration note.");
    expect(validateMigrationNote("note")).toBeNull();
    expect(evidenceRefHint("en")).toContain("doc:[id]");
    const built = buildScorecardPayload(
      {
        review_cycle: "2026-Q5",
        venture_class: "",
        note: "",
        measures: [
          {
            uid: "1",
            measure_key: "",
            custom_goal: "",
            value: "x",
            target_value: "y",
            status: "",
            evidence_ref: "",
            observed_at: "",
          },
        ],
      },
      null,
      "en",
    );
    expect(built.ok).toBe(false);
    if (!built.ok) {
      expect(built.errors[0]).toContain("YYYY-Q1~Q4");
      expect(built.errors.join(" ")).toContain("Measure 1:");
    }
  });
});

describe("review artifact labels and greenfield execution diagnostics", () => {
  test("stage artifact labels localize and keep Korean default", () => {
    expect(stageArtifactLabel("stage:S6:1")).toBe("S6 평가 대상 방향성(Target Universe)");
    expect(stageArtifactLabel("stage:S6:1", "en")).toBe("S6 Evaluation Target Direction (target universe)");
    expect(stageArtifactLabel("unknown:key")).toBe("unknown:key");
    expect(stageArtifactTabs("S6").every((t) => typeof t.labelKey === "string")).toBe(true);
    expect(stageArtifactTabs("S6")[0]?.label).toBe("S6 평가 대상 방향성(Target Universe)");
  });

  test("recommended label and baseline blocker keep Korean default; English helper is English", () => {
    expect(recommendedLabel()).toContain("권장");
    expect(recommendedLabel("en")).toContain("Recommended");
    expect(
      catalogText("en", "components.greenfieldExecution.finding.trancheTotalDiffers", { trancheTotal: 1 }),
    ).toContain("million KRW");
    expect(typeof executionBaselineS11Check).toBe("function");
  });
});

describe("class C error catalog additions and prior A-fix invariants", () => {
  test("new error codes exist in ko and en", () => {
    for (const code of ["invalid_cost", "stale_requires_rejudge"]) {
      expect(typeof (ko as Catalog).errors).toBe("object");
      expect(dot(ko as Catalog, `errors.codes.${code}`)).toBeString();
      expect(dot(en as Catalog, `errors.codes.${code}`)).toBeString();
      expect(HANGUL.test(String(dot(en as Catalog, `errors.codes.${code}`)))).toBe(false);
    }
  });

  test("prior A-fix codes stay present and reconfirm keys live under errors.codes", () => {
    for (const code of [
      "baseline_empty",
      "cycle_exists",
      "findings_open",
      "needs_classification",
      "pending_approval",
      "disabled",
      "release_pending",
      "run_required",
      "tranche_exists",
      "reconfirmation_required",
      "internal_error",
    ]) {
      expect(dot(ko as Catalog, `errors.codes.${code}`), code).toBeString();
      expect(dot(en as Catalog, `errors.codes.${code}`), code).toBeString();
    }
    expect(dot(ko as Catalog, "errors.reconfirm_exists")).toBeUndefined();
    expect(dot(en as Catalog, "errors.reconfirm_exists")).toBeUndefined();
    expect(dot(en as Catalog, "errors.codes.reconfirm_exists")).toBeString();
    expect(dot(en as Catalog, "errors.codes.reconfirmation_required")).toBeString();
  });

  test("invalid_request keeps its specific server detail; unknown codes passthrough", () => {
    setApiErrorTranslator((code) =>
      code === "invalid_request" ? String(dot(en as Catalog, "errors.codes.invalid_request")) : null,
    );
    try {
      expect(resolveApiErrorText("invalid_request", "field X is required.")).toContain("field X is required.");
      expect(resolveApiErrorText("no_such_code", "Developer detail.")).toBe("Developer detail.");
    } finally {
      setApiErrorTranslator(null);
    }
  });

  test("prompt-literal baseline stays empty and allowlist empty", () => {
    const root = join(import.meta.dirname, "../..");
    const baseline = JSON.parse(
      readFileSync(join(root, "scripts/co-newbiz/prompt-literal-lint.baseline.json"), "utf8"),
    ) as Record<string, number>;
    const allow = JSON.parse(
      readFileSync(join(root, "scripts/co-newbiz/prompt-literal-lint.allow.json"), "utf8"),
    ) as unknown[];
    expect(Object.keys(baseline)).toEqual([]);
    expect(allow).toEqual([]);
  });
});
