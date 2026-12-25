// @version 1.0.0
/**
 * /admin/training console — pure helper behavior + client-component source pins
 * (connected-apps/admin-source-domains UI test pattern) and ko/en catalog parity.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { ApiError } from "../../app/web-next/lib/api.ts";
import { getTrainingDoc, resolveTrainingDocLocale, trainingDocHref } from "../../app/web-next/lib/training-docs.ts";
import {
  apiErrorText,
  buildCredentialsCsv,
  credentialsCsvFilename,
  parseRunCounts,
  parseRunRetained,
  scenarioStatus,
  sortedCountEntries,
  sumCounts,
} from "../../app/web-next/lib/training/admin-ui.ts";
import type { TrainingCredential } from "../../app/web-next/lib/training/types.ts";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";

const ROOT = "app/web-next";
const PAGE = readFileSync(`${ROOT}/app/admin/training/page.tsx`, "utf8");
const LAYOUT = readFileSync(`${ROOT}/app/admin/training/layout.tsx`, "utf8");
const SECTION = readFileSync(`${ROOT}/components/admin/training/TrainingSection.tsx`, "utf8");
const CARD = readFileSync(`${ROOT}/components/admin/training/TrainingScenarioCard.tsx`, "utf8");
const PLAN = readFileSync(`${ROOT}/components/admin/training/TrainingPlanDialog.tsx`, "utf8");
const SUMMARY = readFileSync(`${ROOT}/components/admin/training/TrainingPlanSummary.tsx`, "utf8");
const ACTION = readFileSync(`${ROOT}/components/admin/training/TrainingActionDialog.tsx`, "utf8");
const CREDENTIALS = readFileSync(`${ROOT}/components/admin/training/TrainingCredentialsDialog.tsx`, "utf8");
const HISTORY = readFileSync(`${ROOT}/components/admin/training/TrainingHistoryPanel.tsx`, "utf8");
const LABELS = readFileSync(`${ROOT}/components/admin/training/useTrainingLabels.ts`, "utf8");
const NAV = readFileSync(`${ROOT}/lib/navigation.ts`, "utf8");
const APP_SHELL = readFileSync(`${ROOT}/components/AppShell.tsx`, "utf8");

const squash = (s: string) => s.replace(/\s+/g, " ");

type Catalog = Record<string, unknown>;

function catOf(catalog: Catalog, key: string): unknown {
  return key
    .split(".")
    .reduce<unknown>(
      (acc, k) => (acc !== null && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined),
      catalog,
    );
}

function leafPaths(node: unknown, prefix = ""): string[] {
  if (typeof node === "string") return [prefix];
  if (node && typeof node === "object") {
    return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) =>
      leafPaths(v, prefix ? `${prefix}.${k}` : k),
    );
  }
  return [];
}

function paramsOf(value: string): string[] {
  return [...value.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
}

const credentials: TrainingCredential[] = [
  {
    user_id: "trn-bf-s1-s12-lead",
    persona_key: "lead",
    account_kind: "learner",
    learner_no: null,
    role: "analyst",
    temporary_password: "Abc,123",
  },
  {
    user_id: "trn-bf-s1-s12-admin",
    persona_key: "admin",
    account_kind: "admin",
    learner_no: null,
    role: "admin",
    temporary_password: 'Quote"Pass',
  },
];

const CSV_HEADERS = {
  persona: "persona",
  userId: "user_id",
  role: "role",
  learnerNo: "learner_no",
  password: "password",
};

describe("training admin UI helpers", () => {
  test("parseRunCounts handles valid counts and malformed or empty json", () => {
    expect(
      parseRunCounts(
        JSON.stringify({
          rows_by_table: { gate_decision: 2, project_member: 3 },
          rows_total: 5,
          accounts_created: 6,
          accounts_reset: 0,
          localized_rows: 0,
        }),
      ),
    ).toEqual({
      rows_by_table: { gate_decision: 2, project_member: 3 },
      rows_total: 5,
      accounts_created: 6,
      accounts_reset: 0,
      localized_rows: 0,
    });
    expect(parseRunCounts(JSON.stringify({ rows_by_table: { a: 2 } }))?.rows_total).toBe(2);
    expect(parseRunCounts("not json")).toBeNull();
    expect(parseRunCounts("")).toBeNull();
    expect(parseRunCounts("[]")).toBeNull();
  });

  test("parseRunRetained totals the retained maps and tolerates bad json", () => {
    const retained = parseRunRetained(
      JSON.stringify({
        immutable_retained: { audit_log: 2, gate_decision: 3 },
        revoked_retained: { project_member: 4 },
      }),
    );
    expect(retained?.immutable_total).toBe(5);
    expect(retained?.revoked_total).toBe(4);
    expect(parseRunRetained(null)).toBeNull();
    expect(parseRunRetained("{bad")).toBeNull();
  });

  test("count sorting is descending by count then alphabetical; status derives from active/latest", () => {
    expect(sortedCountEntries({ b: 1, a: 1, c: 3 })).toEqual([
      ["c", 3],
      ["a", 1],
      ["b", 1],
    ]);
    expect(sumCounts({ a: 1, b: 2 })).toBe(3);
    expect(scenarioStatus({ active_run: {} as never, latest_run: null })).toBe("active");
    expect(scenarioStatus({ active_run: null, latest_run: { status: "removed" } as never })).toBe("removed");
    expect(scenarioStatus({ active_run: null, latest_run: null })).toBe("never");
  });

  test("credentials CSV escapes commas/quotes and uses localized headers + safe filename", () => {
    const csv = buildCredentialsCsv(credentials, CSV_HEADERS);
    expect(csv.split("\r\n")).toEqual([
      "persona,user_id,role,learner_no,password",
      'lead,trn-bf-s1-s12-lead,analyst,,"Abc,123"',
      'admin,trn-bf-s1-s12-admin,admin,,"Quote""Pass"',
    ]);
    expect(credentialsCsvFilename("bf-s1-s12", 3)).toBe("training-bf-s1-s12-run-3-credentials.csv");
    expect(credentialsCsvFilename("../bad/id", 1)).toBe("training-bad-id-run-1-credentials.csv");
  });

  test("apiErrorText prefers a catalog translation, then the server message, then the fallback", () => {
    const err = new ApiError(409, "plan_stale", "The plan is stale.", {}, { plan_hash: "abc" });
    const seen: Array<{ code: string; values: Record<string, string | number> }> = [];
    const localized = apiErrorText(err, "fallback", (code, values) => {
      seen.push({ code, values });
      return code === "plan_stale" ? "Plan is stale (localized)" : null;
    });
    expect(localized).toBe("Plan is stale (localized)");
    expect(seen[0]?.values.plan_hash).toBe("abc");
    expect(apiErrorText(err, "fallback", () => null)).toBe("The plan is stale.");
    expect(apiErrorText(new Error("boom"), "fallback", () => null)).toBe("boom");
    expect(apiErrorText("weird", "fallback", () => null)).toBe("fallback");
  });
});

describe("admin /admin/training route + navigation registration", () => {
  test("page and layout exist; page renders within main with PageHeader and TrainingSection", () => {
    expect(existsSync(`${ROOT}/app/admin/training/page.tsx`)).toBe(true);
    expect(existsSync(`${ROOT}/app/admin/training/layout.tsx`)).toBe(true);
    expect(squash(PAGE)).toContain(
      '<main> <PageHeader title={t("title")} description={t("intro")} /> <TrainingSection /> </main>',
    );
    expect(PAGE).toContain('useTranslations("admin.training")');
    expect(LAYOUT).toContain('getTranslations("pages.titles")');
    expect(LAYOUT).toContain('t("adminTraining")');
  });

  test("ADMIN_NAV lists /admin/training immediately after /admin/users with nav.admin.training", () => {
    const block = NAV.match(/export const ADMIN_NAV[\s\S]*?\n\];/)?.[0] ?? "";
    const usersIdx = block.indexOf('{ href: "/admin/users", label: "nav.admin.users" }');
    const trainingIdx = block.indexOf('{ href: "/admin/training", label: "nav.admin.training" }');
    const auditIdx = block.indexOf('{ href: "/admin/audit", label: "nav.admin.audit" }');
    expect(usersIdx).toBeGreaterThan(-1);
    expect(trainingIdx).toBeGreaterThan(usersIdx);
    expect(auditIdx).toBeGreaterThan(trainingIdx);
    expect(APP_SHELL).toContain('"/admin/training": <GraduationCap size={18} />');
  });

  test("catalog includes nav/title/section/pageIntro keys in both ko and en", () => {
    for (const key of [
      "nav.admin.training",
      "pages.titles.adminTraining",
      "admin.section.training",
      "admin.pageIntro.training",
    ]) {
      for (const [loc, catalog] of [
        ["ko", ko as Catalog],
        ["en", en as Catalog],
      ] as const) {
        const value = catOf(catalog, key);
        expect([loc, key, typeof value]).toEqual([loc, key, "string"]);
        expect((value as string).length).toBeGreaterThan(0);
      }
    }
  });
});

describe("training console behavior pins", () => {
  test("loads the scenarios endpoint and refreshes after mutations", () => {
    expect(section(SECTION)).toContain('api .get<TrainingScenariosOverview>("/api/admin/training/scenarios")');
    expect(SECTION).toContain("setReloadKey((value) => value + 1)");
    expect(section(SECTION)).toContain("onApplied={onApplied}");
  });

  test("training-profile guard explains the env gate and disables card actions read-only", () => {
    expect(SECTION).toContain("!isTrainingProfile");
    expect(SECTION).toContain('t("profile.warningTitle")');
    expect(SECTION).toContain('t("profile.warningBody")');
    expect(CARD).toContain("disabled={!isTrainingProfile}");
    expect(CARD).toContain("isTrainingProfile");
  });

  test("scenario cards show track/mode/status, active/latest run details, counts/retained, accounts, locales", () => {
    for (const token of [
      "labels.track(scenario.track)",
      "labels.mode(scenario.mode)",
      "catalog_outdated",
      "activeRun.run_seq",
      "activeRun.applied_by",
      "parseRunCounts",
      "parseRunRetained",
      "scenario.accounts",
      "scenario.locales",
    ]) {
      expect(CARD).toContain(token);
    }
    expect(CARD).toContain('t("scenario.countsLabel"');
    expect(CARD).toContain('t("scenario.retainedLabel"');
    expect(CARD).toContain('t("scenario.statusNever")');
  });

  test("plan dialog posts plan/apply with planHash, typed scenario id and password; blocks when blockers exist", () => {
    expect(PLAN).toContain('api.post<TrainingPlan>("/api/admin/training/plan"');
    expect(PLAN).toContain('api.post<TrainingApplyResult>("/api/admin/training/apply"');
    for (const field of [
      "scenarioId: plan.scenario_id",
      "locale: plan.locale",
      "learners: plan.learners",
      "planHash: plan.plan_hash",
      "confirm_scenario_id: confirmText",
      "password",
    ]) {
      expect(PLAN).toContain(field);
    }
    expect(PLAN).toContain('name="confirm_scenario_id"');
    expect(PLAN).toContain('name="password"');
    expect(PLAN).toContain('type="password"');
    expect(PLAN).toContain("plan?.allowed");
    expect(SUMMARY).toContain("plan.blockers");
    expect(SUMMARY).toContain("plan.warnings");
    expect(SUMMARY).toContain("plan.rows_by_table");
    expect(SUMMARY).toContain("plan.accounts.planned");
    expect(PLAN).toContain("confirmText === plan.scenario_id");
    expect(PLAN).toContain('err.code === "plan_stale"');
  });

  test("plan dialog learns count is fixed/disabled for showcase scenarios", () => {
    expect(PLAN).toContain('scenario?.mode === "showcase"');
    expect(PLAN).toContain("disabled={busy || isShowcase}");
    expect(PLAN).toContain('t("plan.learnersShowcaseHint")');
  });

  test("remove/reset dialog requires typed scenario id + password, shows remove summary, hands reset credentials up", () => {
    expect(ACTION).toContain('api.post<TrainingRemoveSummary>("/api/admin/training/remove"');
    expect(ACTION).toContain('api.post<TrainingResetResult>("/api/admin/training/reset"');
    expect(ACTION).toContain("confirm_scenario_id: confirmText");
    expect(ACTION).toContain('type="password"');
    expect(ACTION).toContain("removeSummary.deleted_total");
    expect(ACTION).toContain("removeSummary.retained.immutable_total");
    expect(ACTION).toContain("removeSummary.retained.revoked_total");
    expect(ACTION).toContain("removeSummary.accounts_disabled");
    expect(ACTION).toContain("onResetSuccess(res.data)");
  });

  test("credentials dialog warns shown-once, supports copy/CSV download, never logs or persists", () => {
    for (const token of [
      't("credentials.warning")',
      't("credentials.adminRotated")',
      't("credentials.noStoreNote")',
      "navigator.clipboard.writeText(csv)",
      "buildCredentialsCsv",
      "credentialsCsvFilename",
      "URL.createObjectURL",
      "onClose",
    ]) {
      expect(CREDENTIALS).toContain(token);
    }
    expect(CREDENTIALS).not.toContain("localStorage");
    expect(CREDENTIALS).not.toContain("sessionStorage");
    expect(CREDENTIALS).not.toContain("console.");
    expect(CREDENTIALS).not.toContain("document.cookie");
    // Parent clears credentials state when the modal closes.
    expect(SECTION).toContain("setCredentials(null)");
  });

  test("dialogs are accessible: dialog role, aria-modal, labelled heading, focus trap + Escape", () => {
    for (const src of [PLAN, ACTION, CREDENTIALS]) {
      expect(src).toContain('role="dialog"');
      expect(src).toContain('aria-modal="true"');
      expect(src).toContain("aria-labelledby={titleId}");
      expect(src).toMatch(/useModalFocus\((?:close|onClose)\)/);
      expect(src).toContain("createPortal");
      expect(src).toContain("onKeyDown={onKeyDown}");
    }
  });

  test("history and accounts summary render tables with captions, ColGroup, scroll regions and empty/loading states", () => {
    expect(HISTORY).toContain("runs.map((run)");
    expect(HISTORY).toContain("accountsSummary.map((row)");
    expect(HISTORY).toContain("parseRunCounts(run.counts_json)");
    expect(HISTORY).toContain("parseRunRetained(run.retained_json)");
    expect(HISTORY).toContain("HISTORY_COL_PCT");
    expect(HISTORY).toContain("ACCOUNTS_COL_PCT");
    expect(HISTORY).toContain('<caption className="sr-only">');
    expect(HISTORY).toContain("<ColGroup widths={");
    expect(HISTORY).toContain('className="table-scroll"');
    expect(SECTION).toContain('state="loading"');
    expect(SECTION).toContain('state="error"');
    expect(HISTORY).toContain('state="empty"');
  });

  test("docs note links to in-app training setup and guidelines documents with locale fallback", () => {
    const flat = section(SECTION);
    expect(flat).toContain('t("docsNote")');
    expect(flat).toContain("resolveTrainingDocLocale(uiLocale)");
    expect(flat).toContain('trainingDocHref(docsLocale, "setup")');
    expect(flat).toContain('trainingDocHref(docsLocale, "guidelines")');
    expect(flat).toContain('t("docsSetupLink")');
    expect(flat).toContain('t("docsGuidelinesLink")');
    for (const locale of ["ko", "en", "ja"]) {
      for (const slug of ["setup", "guidelines"]) {
        expect(getTrainingDoc(locale, slug), `${locale}/${slug}`).not.toBeNull();
        expect(trainingDocHref(locale, slug)).toBe(`/wiki/training/${locale}/${slug}`);
      }
      expect(resolveTrainingDocLocale(locale)).toBe(locale);
    }
    expect(resolveTrainingDocLocale("fr")).toBe("ko");
  });

  test("error copy resolves through errors.codes catalog keys with fallback", () => {
    expect(LABELS).toContain("useAdminLabel");
    expect(CARD).toContain("useTrainingLabels");
    const trainingErrors = [
      "training_profile_required",
      "scenario_not_found",
      "plan_stale",
      "plan_hash_required",
      "scenario_already_active",
      "run_not_active",
      "account_collision",
      "locale_not_registered",
      "reauth_failed",
      "reauth_rate_limited",
      "confirmation_mismatch",
      "apply_failed",
      "remove_failed",
      "reset_failed",
    ];
    for (const code of trainingErrors) {
      for (const [loc, catalog] of [
        ["ko", ko as Catalog],
        ["en", en as Catalog],
      ] as const) {
        const value = catOf(catalog, `errors.codes.${code}`);
        expect([loc, code, typeof value]).toEqual([loc, code, "string"]);
      }
    }
  });
});

describe("training catalog parity (ko master, en mirror)", () => {
  test("admin.training key trees mirror each other and every value is non-empty", () => {
    const koNs = catOf(ko as Catalog, "admin.training");
    const enNs = catOf(en as Catalog, "admin.training");
    const koKeys = leafPaths(koNs, "admin.training").sort();
    const enKeys = leafPaths(enNs, "admin.training").sort();
    expect(koKeys.length).toBeGreaterThan(100);
    expect(enKeys).toEqual(koKeys);
    for (const key of koKeys) {
      expect(typeof catOf(ko as Catalog, key)).toBe("string");
      expect((catOf(ko as Catalog, key) as string).length).toBeGreaterThan(0);
      expect(typeof catOf(en as Catalog, key)).toBe("string");
      expect((catOf(en as Catalog, key) as string).length).toBeGreaterThan(0);
    }
  });

  test("ICU placeholders match between ko and en for every admin.training key", () => {
    const koNs = catOf(ko as Catalog, "admin.training") as Catalog;
    const enNs = catOf(en as Catalog, "admin.training") as Catalog;
    for (const key of leafPaths(koNs)) {
      const koVal = catOf(koNs, key) as string;
      const enVal = catOf(enNs, key) as string;
      expect(paramsOf(enVal), `param mismatch: ${key}`).toEqual(paramsOf(koVal));
    }
  });

  test("every static t() key in training components resolves in both catalogs", () => {
    const sources = [
      { src: PAGE, ns: "admin.training" },
      { src: SECTION, ns: "admin.training" },
      { src: CARD, ns: "admin.training" },
      { src: PLAN, ns: "admin.training" },
      { src: SUMMARY, ns: "admin.training" },
      { src: ACTION, ns: "admin.training" },
      { src: CREDENTIALS, ns: "admin.training" },
      { src: HISTORY, ns: "admin.training" },
      { src: LABELS, ns: "admin.training" },
    ];
    for (const { src, ns } of sources) {
      for (const m of src.matchAll(/(?<![\w.])(t)\(\s*"([^"]+)"/g)) {
        const full = `${ns}.${m[2]}`;
        expect(typeof catOf(ko as Catalog, full), `ko missing: ${full}`).toBe("string");
        expect(typeof catOf(en as Catalog, full), `en missing: ${full}`).toBe("string");
      }
    }
  });
});

function section(src: string): string {
  return squash(src);
}
