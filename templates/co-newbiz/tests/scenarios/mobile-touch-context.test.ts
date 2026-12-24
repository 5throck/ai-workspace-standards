import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startApp, type TestApp } from "./_support/harness.ts";
import { browserAvailable, launchBrowser, loginThroughUi } from "./_support/browser.ts";
import { BROWNFIELD, seedBrownfieldDeal } from "./_support/deals.ts";
import { phoneContextOptions } from "./_support/phone.ts";
import type { Browser, BrowserContext } from "./_support/playwright.ts";

let app: TestApp;
let browser: Browser;
let state: Awaited<ReturnType<BrowserContext["storageState"]>>;
beforeAll(async () => {
  if (!browserAvailable()) return;
  app = await startApp("mobile-touch-context", {
    seed: ({ dbPath, analystId }) => {
      seedBrownfieldDeal(dbPath, analystId);
    },
  });
  browser = await launchBrowser();
  const session = await loginThroughUi(browser, app, "analyst");
  state = await session.context.storageState();
  await session.context.close();
}, 180_000);
afterAll(async () => {
  await browser?.close();
  await app?.stop();
});

describe("discrete project navigation touch targets", () => {
  for (const viewport of [
    { width: 360, height: 740 },
    { width: 390, height: 844 },
    { width: 430, height: 932 },
    { width: 844, height: 390 },
  ]) {
    test(`${viewport.width}: links remain tappable, focused and inside viewport`, async () => {
      if (!browserAvailable()) return;
      const context = await browser.newContext({
        ...phoneContextOptions(viewport),
        storageState: state,
        locale: "ko-KR",
      });
      const page = await context.newPage();
      try {
        await page.goto(`${app.baseUrl}/projects/${BROWNFIELD.projectId}/risk-heatmap`, { waitUntil: "networkidle" });
        const risk = page.locator(".risk-source-link");
        expect(await risk.count()).toBeGreaterThan(0);
        for (const link of await risk.all()) {
          expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
          expect(await link.getAttribute("href")).toContain(`/projects/${BROWNFIELD.projectId}/`);
          expect(
            await link.evaluate((el) => {
              const r = el.getBoundingClientRect();
              return Array.from(el.parentElement!.querySelectorAll(":scope > span")).every((node) => {
                const s = node.getBoundingClientRect();
                return s.right <= r.left || s.left >= r.right || s.bottom <= r.top || s.top >= r.bottom;
              });
            }),
          ).toBe(true);
        }
        await risk.first().focus();
        expect(await risk.first().evaluate((el) => document.activeElement === el)).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        const destination = await risk.first().getAttribute("href");
        await risk.first().tap();
        await page.waitForURL((url) => url.pathname === destination);
        await page.goto(`${app.baseUrl}/projects/${BROWNFIELD.projectId}/financial-analysis`, {
          waitUntil: "networkidle",
        });
        const financial = page.locator(".financial-analysis-link");
        expect(await financial.count()).toBeGreaterThan(0);
        for (const link of await financial.all()) {
          expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
          await link.focus();
          expect(await link.evaluate((el) => document.activeElement === el)).toBe(true);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        const financialDestination = await financial.first().getAttribute("href");
        await financial.first().tap();
        await page.waitForURL((url) => `${url.pathname}${url.search}` === financialDestination);
        // Exercise the separately rendered linked-company destination using a controlled API response.
        await page.route(`**/api/projects/${BROWNFIELD.projectId}/financial-analysis*`, async (route) => {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              data: {
                project: { id: BROWNFIELD.projectId, project_no: "test", track: "brownfield" },
                target: null,
                company: {
                  id: "fixture-company",
                  name_ko: "검증 회사",
                  dart_corp_code: null,
                  role: "target",
                  rationale: "",
                  latest_sync_at: null,
                  metrics: {
                    revenue_latest: null,
                    revenue_growth: null,
                    operating_margin: null,
                    debt_ratio: null,
                    roe: null,
                  },
                },
              },
              meta: {},
            }),
          });
        });
        await page.goto(`${app.baseUrl}/projects/${BROWNFIELD.projectId}/financial-analysis`, {
          waitUntil: "networkidle",
        });
        const company = page.locator('.financial-analysis-link[href="/companies/fixture-company"]');
        expect(await company.count()).toBe(1);
        expect((await company.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await company.evaluate((el) => {
          el.textContent = "검증을 위한 매우 긴 재무 분석 전체 상세 화면으로 이동하기".repeat(2);
        });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        expect(
          await company.evaluate((el) => {
            const a = el.getBoundingClientRect();
            const next = el.nextElementSibling?.getBoundingClientRect();
            return (
              !next || next.right <= a.left || next.left >= a.right || next.bottom <= a.top || next.top >= a.bottom
            );
          }),
        ).toBe(true);
        await company.tap();
        await page.waitForURL(/\/companies\/fixture-company/);
      } finally {
        await context.close();
      }
    }, 60_000);
  }
  for (const [label, options] of [
    ["desktop", { viewport: { width: 1280, height: 800 } }],
    ["tablet", { viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
  ] as const) {
    test(`${label}: existing risk link sizing is retained`, async () => {
      if (!browserAvailable()) return;
      const context = await browser.newContext({ ...options, storageState: state, locale: "ko-KR" });
      const page = await context.newPage();
      try {
        await page.goto(`${app.baseUrl}/projects/${BROWNFIELD.projectId}/risk-heatmap`, { waitUntil: "networkidle" });
        const link = page.locator(".risk-source-link").first();
        expect(await link.count()).toBe(1);
        expect((await link.boundingBox())!.height).toBeLessThan(43.5);
        await page.goto(`${app.baseUrl}/projects/${BROWNFIELD.projectId}/financial-analysis`, {
          waitUntil: "networkidle",
        });
        const financial = page.locator(".financial-analysis-link").first();
        expect(await financial.count()).toBe(1);
        expect((await financial.boundingBox())!.height).toBeLessThan(43.5);
      } finally {
        await context.close();
      }
    }, 60_000);
  }
});
