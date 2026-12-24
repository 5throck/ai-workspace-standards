// R2-A wayfinding (spec 2026-10-09-ux-r2-design): the board's "new review" reaches a
// working market-analysis form in a bounded click path (4 clicks since ADR-0197 added
// the mandatory client-request intake modal — the record IS the ruling, DEC-20261111-03),
// every deal/stage/opportunity page offers a breadcrumb back, the S8+ rail links resolve
// to the promoted project, picker pages obey the page contract, and redirects of retired
// routes are announced.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startApp, type TestApp } from "./_support/harness.ts";
import {
  axeScan,
  formatAxe,
  launchBrowser,
  loginThroughUi,
  visit,
  type AxeResult,
  type Session,
} from "./_support/browser.ts";
import { BROWNFIELD, seedBrownfieldDeal } from "./_support/deals.ts";
import { getDb } from "../../db/client.ts";
import { see } from "./_support/ui.ts";
import type { Browser } from "./_support/playwright.ts";

let app: TestApp;
let browser: Browser;
let s: Session;
const O = BROWNFIELD.opportunityId;
const P = BROWNFIELD.projectId;
const FRESH = "e2e-fresh-opportunity";
const SECOND = "e2e-second-selected";

beforeAll(async () => {
  app = await startApp("wayfinding", {
    seed: ({ dbPath, analystId }) => {
      seedBrownfieldDeal(dbPath, analystId);
      const db = getDb(dbPath);
      const now = new Date().toISOString();
      // Bootstrap fixtures only: a brand-new (identified, unpromoted) opportunity and a second
      // selected one so the flat routes render their picker instead of redirecting.
      db.run(
        "INSERT INTO opportunity (id, name, status, created_by, created_at) VALUES (?, '신규 로봇 기회', 'identified', ?, ?)",
        [FRESH, analystId, now],
      );
      db.run(
        "INSERT INTO opportunity (id, name, status, attractiveness_score, synergy_score, created_by, created_at) VALUES (?, '두 번째 선별 기회', 'selected', 70, 66, ?, ?)",
        [SECOND, analystId, now],
      );
      // S1 rerun geography fixtures (design 2026-12-15-s1-region-total-label-and-rerun-geography-design §5.3):
      // one analysis with NULL market_geography, one stored-geography fixture kept
      // unchanged, and a second stored-geography fixture changed to global with a reason.
      db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?, ?, ?, ?, ?)", [
        "e2e-legacy-market",
        null,
        "E2E 레거시 시장 산업",
        "E2E Legacy Industry",
        now,
      ]);
      db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?, ?, ?, ?, ?)", [
        "e2e-stored-market",
        null,
        "E2E 저장 범위 시장 산업",
        "E2E Stored Geography Industry",
        now,
      ]);
      db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?, ?, ?, ?, ?)", [
        "e2e-stored-change-market",
        null,
        "E2E 저장 범위 변경 시장 산업",
        "E2E Stored Geography Change Industry",
        now,
      ]);
      db.run(
        "INSERT INTO market_sizing_analysis (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, market_geography) VALUES (?, ?, 'completed', 0, '1.1.0', ?, ?, ?, NULL)",
        ["e2e-legacy-analysis", "e2e-legacy-market", analystId, now, now],
      );
      db.run(
        "INSERT INTO market_sizing_analysis (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, market_geography) VALUES (?, ?, 'completed', 0, '1.1.0', ?, ?, ?, 'domestic')",
        ["e2e-stored-analysis", "e2e-stored-market", analystId, now, now],
      );
      db.run(
        "INSERT INTO market_sizing_analysis (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, market_geography) VALUES (?, ?, 'completed', 0, '1.1.0', ?, ?, ?, 'domestic')",
        ["e2e-stored-change-analysis", "e2e-stored-change-market", analystId, now, now],
      );
    },
  });
  browser = await launchBrowser();
  s = await loginThroughUi(browser, app);
}, 120_000);
afterAll(async () => {
  await browser?.close();
  await app?.stop();
});

describe("R2-A wayfinding", () => {
  test("a new market analysis starts from the board in at most 4 clicks", async () => {
    await visit(s.page, app, "/deals");
    let clicks = 0;
    let relatedCandidateRequests = 0;
    const onRequest = (req: { url: () => string }) => {
      if (req.url().includes("/api/market-overview/related-candidates")) relatedCandidateRequests++;
    };
    s.page.on("request", onRequest);
    try {
      // ADR-0197: the board CTA is a BUTTON that opens the client-request intake
      // modal (source derives from which CTA was clicked; requester/note are
      // optional). Submitting records the intake row, then the original
      // destination rides its new=1 exemption as &intake=<id>.
      await s.page.getByRole("button", { name: /새 검토 시작/ }).click();
      clicks++;
      const intake = s.page.getByRole("dialog", { name: "검토 요청 기록" });
      await intake.waitFor({ state: "visible", timeout: 30_000 });
      await intake.getByRole("button", { name: "요청 기록하고 시작" }).click();
      clicks++;
      // Lands on the working form, focused, not on a deal picker.
      await s.page.waitForURL(/\/market\?new=1/);
      const input = s.page.locator("#market-new-name");
      await input.waitFor({ state: "visible", timeout: 30_000 });
      expect(await s.page.evaluate(() => document.activeElement?.id)).toBe("market-new-name");
      await input.fill("E2E 신규 로봇 산업");
      // Geography is required in the inline form (D-3): submit stays disabled
      // until selected, and no candidate fetch happens before confirmation.
      const submit = s.page.getByRole("button", { name: /분석 범위 선택/ });
      expect(await submit.isDisabled()).toBe(true);
      await s.page.getByTestId("market-geography-selector").locator("select").selectOption("global");
      expect(await submit.isDisabled()).toBe(false);
      expect(relatedCandidateRequests).toBe(0);
      await submit.click();
      clicks++;
      // Opens directly at the candidates step (no geography step for new analysis).
      const dialog = s.page.getByRole("dialog");
      await dialog.waitFor({ state: "visible", timeout: 30_000 });
      expect(await s.page.getByTestId("rerun-geography-selector").count()).toBe(0);
      const modalAxe = await axeScan(s.page, "new analysis candidates step");
      expect(modalAxe.blocking.length, formatAxe([modalAxe])).toBe(0);
      expect(relatedCandidateRequests).toBeGreaterThan(0);
      await s.page.getByRole("button", { name: "이 산업만 분석" }).click();
      clicks++;
      // The intake-recording step (ADR-0197) adds one mandatory click to the board→form path.
      expect(clicks).toBeLessThanOrEqual(4);
      const deadline = Date.now() + 30_000;
      let found = 0;
      let savedGeography: string | null | undefined;
      while (Date.now() < deadline && found === 0) {
        const row = app.readDb((d) =>
          d
            .query(
              "SELECT i.name_ko AS name, a.market_geography AS geography FROM md_industry i JOIN market_sizing_analysis a ON a.industry_id = i.id WHERE i.name_ko='E2E 신규 로봇 산업' LIMIT 1",
            )
            .get(),
        ) as { name: string; geography: string | null } | null;
        found = row ? 1 : 0;
        savedGeography = row?.geography;
        if (found === 0) await new Promise((r) => setTimeout(r, 500));
      }
      expect(found).toBe(1);
      expect(savedGeography).toBe("global");
    } finally {
      s.page.off("request", onRequest);
    }
  }, 120_000);

  test("legacy rerun confirms geography via popup and persists the explicit declaration", async () => {
    await visit(s.page, app, `/deals/${O}/s1`);
    const legacyRow = s.page.locator("tr", { hasText: "E2E 레거시 시장 산업" });
    await legacyRow.waitFor({ state: "visible", timeout: 30_000 });
    await legacyRow.getByRole("button", { name: "재분석", exact: true }).click();
    const dialog = s.page.getByRole("dialog");
    await dialog.waitFor({ state: "visible", timeout: 30_000 });
    await dialog.getByText("시장 범위(국내/국외)가 지정되지 않은 기존 분석입니다", { exact: false }).waitFor({
      state: "visible",
      timeout: 30_000,
    });
    const legacyAxe = await axeScan(s.page, "legacy rerun geography step");
    expect(legacyAxe.blocking.length, formatAxe([legacyAxe])).toBe(0);
    expect(await dialog.getByTestId("rerun-geography-selector").count()).toBe(1);
    await dialog.getByTestId("rerun-geography-selector").locator("select").selectOption("global");
    await dialog.getByRole("button", { name: "다음", exact: true }).click();
    await dialog.getByText("2/2단계").waitFor({ state: "visible", timeout: 30_000 });
    expect(await dialog.getByTestId("rerun-geography-selector").count()).toBe(0);
    await dialog.getByRole("button", { name: "재분석 시작", exact: true }).click();
    const deadline = Date.now() + 30_000;
    type LegacyRow = { g: string | null; declared_at: string | null; declared_by: string | null };
    let row: LegacyRow | null = null;
    while (Date.now() < deadline) {
      row = app.readDb((d) =>
        d
          .query(
            "SELECT market_geography AS g, market_geography_declared_at AS declared_at, market_geography_declared_by AS declared_by FROM market_sizing_analysis WHERE id = ?",
          )
          .get("e2e-legacy-analysis"),
      ) as LegacyRow | null;
      if (row?.g === "global" && row.declared_at && row.declared_by) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    expect(row?.g).toBe("global");
    expect(row?.declared_by).toBe(app.analystId);
    const audit = app.readDb((d) =>
      d
        .query(
          "SELECT COUNT(*) c FROM audit_log WHERE action = 'market_sizing_analysis.scope_declared_explicit' AND target = ?",
        )
        .get("e2e-legacy-analysis#market-geography:null->global"),
    ) as { c: number };
    expect(audit.c).toBeGreaterThanOrEqual(1);
  }, 120_000);

  test("stored-geography rerun opens at geography preselected; 다음 fetches candidates once and 이전 preserves them", async () => {
    await visit(s.page, app, `/deals/${O}/s1`);
    const storedRow = s.page.locator("tr", { hasText: "E2E 저장 범위 시장 산업" });
    await storedRow.waitFor({ state: "visible", timeout: 30_000 });
    let relatedCandidateRequests = 0;
    const onRequest = (req: { url: () => string }) => {
      if (req.url().includes("/api/market-overview/related-candidates")) relatedCandidateRequests++;
    };
    s.page.on("request", onRequest);
    try {
      await storedRow.getByRole("button", { name: "재분석", exact: true }).click();
      const dialog = s.page.getByRole("dialog");
      await dialog.waitFor({ state: "visible", timeout: 30_000 });
      await dialog.getByText("현재 저장된 시장 범위는 국내(한국)입니다", { exact: false }).waitFor({
        state: "visible",
        timeout: 30_000,
      });
      const select = dialog.getByTestId("rerun-geography-selector").locator("select");
      expect(await select.inputValue()).toBe("domestic");
      expect(await dialog.getByTestId("rerun-geography-reason").count()).toBe(0);
      expect(relatedCandidateRequests).toBe(0);
      await dialog.getByRole("button", { name: "다음", exact: true }).click();
      await dialog.getByText("2/2단계").waitFor({ state: "visible", timeout: 30_000 });
      const deadline = Date.now() + 30_000;
      while (Date.now() < deadline && relatedCandidateRequests === 0) await new Promise((r) => setTimeout(r, 100));
      expect(relatedCandidateRequests).toBeGreaterThan(0);
      // Wait for the candidate derivation (GET, then POST when empty) to finish before snapshotting.
      await dialog
        .getByText("연계 산업 후보를 도출하는 중입니다", { exact: false })
        .waitFor({ state: "hidden", timeout: 30_000 })
        .catch(() => {});
      await new Promise((r) => setTimeout(r, 500));
      const countAfterNext = relatedCandidateRequests;
      await dialog.getByRole("button", { name: "이전", exact: true }).click();
      await dialog.getByTestId("rerun-geography-selector").waitFor({ state: "visible", timeout: 30_000 });
      expect(await dialog.getByTestId("rerun-geography-selector").locator("select").inputValue()).toBe("domestic");
      expect(relatedCandidateRequests).toBe(countAfterNext);
      await dialog.getByRole("button", { name: "다음", exact: true }).click();
      await dialog.getByText("2/2단계").waitFor({ state: "visible", timeout: 30_000 });
      await new Promise((r) => setTimeout(r, 500));
      expect(relatedCandidateRequests).toBe(countAfterNext);
      await dialog.getByRole("button", { name: "취소", exact: true }).click();
    } finally {
      s.page.off("request", onRequest);
    }
  }, 120_000);

  test("stored-geography rerun kept unchanged inherits geography and records no scope change", async () => {
    await visit(s.page, app, `/deals/${O}/s1`);
    const storedRow = s.page.locator("tr", { hasText: "E2E 저장 범위 시장 산업" });
    await storedRow.waitFor({ state: "visible", timeout: 30_000 });
    await storedRow.getByRole("button", { name: "재분석", exact: true }).click();
    const dialog = s.page.getByRole("dialog");
    await dialog.waitFor({ state: "visible", timeout: 30_000 });
    await dialog.getByText("현재 저장된 시장 범위는 국내(한국)입니다", { exact: false }).waitFor({
      state: "visible",
      timeout: 30_000,
    });
    await dialog.getByRole("button", { name: "다음", exact: true }).click();
    await dialog.getByText("2/2단계").waitFor({ state: "visible", timeout: 30_000 });
    await dialog.getByRole("button", { name: "재분석 시작", exact: true }).click();
    const deadline = Date.now() + 30_000;
    let rerunAudit = 0;
    while (Date.now() < deadline && rerunAudit === 0) {
      rerunAudit = (
        app.readDb((d) =>
          d
            .query("SELECT COUNT(*) c FROM audit_log WHERE action = 'market_sizing_analysis.rerun' AND target = ?")
            .get("e2e-stored-analysis"),
        ) as { c: number }
      ).c;
      if (rerunAudit === 0) await new Promise((r) => setTimeout(r, 300));
    }
    expect(rerunAudit).toBeGreaterThanOrEqual(1);
    const row = app.readDb((d) =>
      d.query("SELECT market_geography AS g FROM market_sizing_analysis WHERE id = ?").get("e2e-stored-analysis"),
    ) as { g: string | null };
    expect(row.g).toBe("domestic");
    const scopeChanged = app.readDb((d) =>
      d
        .query(
          "SELECT COUNT(*) c FROM audit_log WHERE action = 'market_sizing_analysis.scope_changed' AND target LIKE ?",
        )
        .get("e2e-stored-analysis#market-geography:%"),
    ) as { c: number };
    expect(scopeChanged.c).toBe(0);
  }, 120_000);

  test("stored-geography change requires a reason and records the scope change audit", async () => {
    await visit(s.page, app, `/deals/${O}/s1`);
    const storedRow = s.page.locator("tr", { hasText: "E2E 저장 범위 변경 시장 산업" });
    await storedRow.waitFor({ state: "visible", timeout: 30_000 });
    await storedRow.getByRole("button", { name: "재분석", exact: true }).click();
    const dialog = s.page.getByRole("dialog");
    await dialog.waitFor({ state: "visible", timeout: 30_000 });
    const select = dialog.getByTestId("rerun-geography-selector").locator("select");
    expect(await select.inputValue()).toBe("domestic");
    await select.selectOption("global");
    await dialog
      .getByText("저장된 시장 범위(국내(한국))와 다른 범위(국외(세계))로 변경합니다", { exact: false })
      .waitFor({
        state: "visible",
        timeout: 30_000,
      });
    const reason = dialog.locator("#rerun-geography-reason");
    await reason.waitFor({ state: "visible", timeout: 30_000 });
    expect(
      await dialog.getByText("시장 범위를 변경하려면 사유를 입력해야 합니다.", { exact: false }).count(),
    ).toBeGreaterThanOrEqual(1);
    const next = dialog.getByRole("button", { name: "다음", exact: true });
    expect(await next.isDisabled()).toBe(true);
    await reason.fill("국외 시장 확대 검토");
    expect(await next.isDisabled()).toBe(false);
    await next.click();
    await dialog.getByText("2/2단계").waitFor({ state: "visible", timeout: 30_000 });
    expect(await dialog.getByTestId("scope-change-notice").count()).toBe(1);
    await dialog.getByRole("button", { name: "재분석 시작", exact: true }).click();
    const deadline = Date.now() + 30_000;
    let g: string | null = null;
    let auditCount = 0;
    while (Date.now() < deadline && (g !== "global" || auditCount === 0)) {
      const row = app.readDb((d) =>
        d
          .query("SELECT market_geography AS g FROM market_sizing_analysis WHERE id = ?")
          .get("e2e-stored-change-analysis"),
      ) as { g: string | null };
      g = row.g;
      auditCount = (
        app.readDb((d) =>
          d
            .query(
              "SELECT COUNT(*) c FROM audit_log WHERE action = 'market_sizing_analysis.scope_changed' AND target = ?",
            )
            .get("e2e-stored-change-analysis#market-geography:domestic->global"),
        ) as { c: number }
      ).c;
      if (g !== "global" || auditCount === 0) await new Promise((r) => setTimeout(r, 300));
    }
    expect(g).toBe("global");
    expect(auditCount).toBeGreaterThanOrEqual(1);
  }, 120_000);

  test("S1, S2, S3 and the opportunity detail each offer a breadcrumb back to the board", async () => {
    for (const path of [`/deals/${O}/s1`, `/deals/${O}/s2`, `/deals/${O}/s3`, `/opportunities/${O}`]) {
      await visit(s.page, app, path);
      const crumb = s.page.getByRole("navigation", { name: "현재 위치" });
      await crumb.waitFor({ state: "visible", timeout: 30_000 });
      await crumb.getByRole("link", { name: "검토/안건 보드" }).click();
      await s.page.waitForURL(/\/deals$/, { timeout: 30_000 });
    }
  }, 120_000);

  test("the opportunity detail goes back to the deal's S2 list, not a deal picker", async () => {
    await visit(s.page, app, `/opportunities/${O}`);
    await s.page.getByRole("link", { name: /S2 목록으로/ }).click();
    await s.page.waitForURL(new RegExp(`/deals/${O}/s2`), { timeout: 30_000 });
  }, 60_000);

  test("the S1 report has the stage rail and a next-step action to S2", async () => {
    await visit(s.page, app, `/deals/${O}/s1?industry=demo-s1-s12-industry`);
    await s.page.getByRole("navigation", { name: "단계" }).waitFor({ state: "visible", timeout: 30_000 });
    await s.page.getByRole("button", { name: /산업 목록으로/ }).waitFor({ state: "visible" });
    await s.page.getByRole("link", { name: /다음: S2 기회 발굴/ }).click();
    await s.page.waitForURL(new RegExp(`/deals/${O}/s2`), { timeout: 30_000 });
  }, 60_000);

  test("the rail S8 link from an S7 page resolves to the promoted project, not Not found", async () => {
    await visit(s.page, app, `/deals/${O}/s7`);
    const link = s.page.locator(".stage-stepper a.stage-step", { hasText: "사업성 분석" });
    await link.waitFor({ state: "visible", timeout: 30_000 });
    await link.click();
    // The rail href is /projects/{P} directly (2026-11-24 remediation 2, DEC-20261124-01 — the
    // bare /business-case route is only a fallback for bookmarks): the 개요 page, no redirect hop.
    await s.page.waitForURL(new RegExp(`/projects/${P}(\\?|#|$)`), { timeout: 30_000 });
    expect(await s.page.getByText("Not found.").count()).toBe(0);
  }, 60_000);

  test("for an unpromoted deal the S8-S12 rail items are disabled with a reason, not dead links", async () => {
    await visit(s.page, app, `/deals/${FRESH}/s2`);
    const s8 = s.page.locator(".stage-stepper .stage-step", { hasText: "사업성 분석" });
    await s8.waitFor({ state: "visible", timeout: 30_000 });
    await s.page.waitForFunction(() => document.querySelector(".stage-stepper [aria-disabled='true']"));
    expect(await s8.evaluate((el) => el.tagName)).toBe("SPAN");
    expect(await s8.getAttribute("title")).toMatch(/승격/);
  }, 60_000);

  test("a new opportunity is advanced from the S2 list by its own row action", async () => {
    await visit(s.page, app, `/deals/${O}/s2`);
    await s.page.getByRole("link", { name: /매력도 평가.*신규 로봇 기회/ }).click();
    await s.page.waitForURL(new RegExp(`/opportunities/${FRESH}`), { timeout: 30_000 });
    await s.page.locator("#opp-score-input").waitFor({ state: "visible", timeout: 30_000 });
    expect(await s.page.evaluate(() => document.activeElement?.id)).toBe("opp-score-input");
    await s.page.locator("#opp-score-input").fill("72");
    await s.page.getByRole("button", { name: "매력도 평가", exact: true }).click();
    await s.page.getByRole("link", { name: /S3 탭으로 이동/ }).click();
    await s.page.waitForURL(new RegExp(`/deals/${FRESH}/s3`), { timeout: 30_000 });
    expect(await s.page.getByText('"회사 등록"').count()).toBe(0);
  }, 90_000);

  test("picker pages have an h1, a breadcrumb, a create action, an active sidebar item and a back control", async () => {
    // ADR-0105 / tests/unit/navigation.test.ts: /route-decision is a flat deal-less route whose
    // top-bar back (button.back-link) replaces the in-page breadcrumb; CarrierGate pickers keep one.
    const cases: Array<[string, RegExp, RegExp, boolean]> = [
      ["/market", /S1 시장분석/, /새 시장분석 시작/, true],
      ["/opportunities", /S2 기회 발굴/, /새 기회 등록/, true],
      ["/synergy", /S3 시너지/, /그룹·계열사 프로파일 등록/, true],
      ["/route-decision", /S4 진출방식 결정/, /새 검토 시작/, false],
    ];
    for (const [path, title, create, hasBreadcrumb] of cases) {
      await visit(s.page, app, path);
      await s.page.getByRole("heading", { level: 1, name: title }).waitFor({ state: "visible", timeout: 30_000 });
      if (hasBreadcrumb) await s.page.getByRole("navigation", { name: "현재 위치" }).waitFor({ state: "visible" });
      else expect(await s.page.getByRole("navigation", { name: "현재 위치" }).count()).toBe(0);
      expect(await s.page.getByRole("link", { name: create }).count()).toBeGreaterThan(0);
      expect(await s.page.locator("aside a.side-nav-link-active", { hasText: "검토/안건 보드" }).count()).toBe(1);
      expect(await s.page.locator("button.back-link").count()).toBe(1);
    }
  }, 120_000);

  test("known-target entry lands on a focused form at the top and the guide steps are links", async () => {
    await visit(s.page, app, "/opportunities?known_target=1");
    await s.page.locator("#opp-new-name").waitFor({ state: "visible", timeout: 30_000 });
    expect(await s.page.evaluate(() => document.activeElement?.id)).toBe("opp-new-name");
    // The form is in the viewport on landing (not below the fold behind the funnel).
    expect(
      await s.page.evaluate(() => {
        const el = document.getElementById("opp-new-name");
        if (!el) throw new Error("#opp-new-name not rendered");
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= window.innerHeight;
      }),
    ).toBe(true);
    await s.page.locator("#opp-new-name").fill("E2E 알려진 대상 검토");
    await s.page.locator("#opp-known-target").fill("이베이코리아");
    await s.page.getByRole("button", { name: "등록", exact: true }).click();
    await s.page.waitForURL(/\/opportunities\/[^/?]+$/, { timeout: 30_000 });
    const guide = s.page.getByTestId("known-target-guide");
    await guide.waitFor({ state: "visible", timeout: 30_000 });
    const hrefs = await guide.locator("a").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.every((h) => /^\/deals\/[^/]+\/s[1-4]$/.test(h ?? ""))).toBe(true);
  }, 120_000);

  test("retired routes redirect with a visible notice", async () => {
    await visit(s.page, app, "/pipeline");
    await s.page.waitForURL(/\/deals\?moved=pipeline/, { timeout: 30_000 });
    await see(s.page, /파이프라인 현황\(\/pipeline\)은 검토\/안건 보드로 통합/);
    await visit(s.page, app, "/process/S1");
    await s.page.waitForURL(/\/deals\?moved=process/, { timeout: 30_000 });
    await see(s.page, /단계별 허브/);
  }, 60_000);

  test("orphan routes are linked from the board", async () => {
    await visit(s.page, app, "/deals");
    const shortcuts = s.page.getByRole("navigation", { name: "관련 화면 바로가기" });
    await shortcuts.waitFor({ state: "visible", timeout: 30_000 });
    const hrefs = await shortcuts.locator("a").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
    for (const h of ["/projects", "/portfolio-view", "/our-company", "/companies", "/agents", "/onboarding"])
      expect(hrefs).toContain(h);
  }, 60_000);

  test("the new wayfinding surfaces pass axe (WCAG 2.1 AA) with zero serious or critical violations", async () => {
    const results: AxeResult[] = [];
    for (const [label, path] of [
      ["market picker", "/market"],
      ["route-decision picker", "/route-decision"],
      ["S1 report", `/deals/${O}/s1?industry=demo-s1-s12-industry`],
      ["S2 list", `/deals/${O}/s2`],
      ["opportunity detail", `/opportunities/${O}`],
      ["known-target landing", "/opportunities?known_target=1"],
    ] as const) {
      await visit(s.page, app, path);
      await s.page.getByRole("heading", { level: 1 }).first().waitFor({ state: "visible", timeout: 30_000 });
      results.push(await axeScan(s.page, label));
    }
    const blocking = results.filter((r) => r.blocking.length > 0);
    expect(blocking.length, formatAxe(results)).toBe(0);
  }, 120_000);
});
