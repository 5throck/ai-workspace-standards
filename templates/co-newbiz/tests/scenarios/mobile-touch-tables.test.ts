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
  app = await startApp("mobile-touch-tables", {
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

describe("company table touch links", () => {
  for (const viewport of [
    { width: 360, height: 740 },
    { width: 390, height: 844 },
    { width: 430, height: 932 },
    { width: 844, height: 390 },
  ]) {
    test(`${viewport.width}: both links are tappable without page overflow`, async () => {
      if (!browserAvailable()) return;
      const context = await browser.newContext({
        ...phoneContextOptions(viewport),
        storageState: state,
        locale: "ko-KR",
      });
      const page = await context.newPage();
      try {
        await page.goto(`${app.baseUrl}/deals/${BROWNFIELD.opportunityId}/s1`, { waitUntil: "networkidle" });
        const crumbs = page.locator(".breadcrumb a");
        expect(await crumbs.count()).toBeGreaterThan(0);
        for (const crumb of await crumbs.all()) {
          expect((await crumb.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
          expect((await crumb.boundingBox())!.width).toBeGreaterThanOrEqual(43.5);
        }
        await crumbs.first().focus();
        expect(await crumbs.first().evaluate((el) => document.activeElement === el)).toBe(true);
        await page.keyboard.press("Tab");
        expect(await crumbs.nth(1).evaluate((el) => document.activeElement === el)).toBe(true);
        const crumbHref = await crumbs.first().getAttribute("href");
        await crumbs.first().tap();
        await page.waitForURL((url) => url.pathname === crumbHref);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        for (const [path, selector] of [
          ["/companies", ".company-financial-link"],
          [`/deals/${BROWNFIELD.opportunityId}/s6`, ".longlist-candidate-link"],
        ]) {
          await page.goto(`${app.baseUrl}${path}`, { waitUntil: "networkidle" });
          const link = page.locator(selector).first();
          expect(await link.count()).toBe(1);
          expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
          await link.focus();
          expect(await link.evaluate((el) => document.activeElement === el)).toBe(true);
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
          await link.evaluate((el) => {
            el.textContent = "긴 한국어 회사 이름을 포함한 상세 정보 보기 ".repeat(2);
          });
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
          expect(
            await link.evaluate((el) => {
              const r = el.getBoundingClientRect();
              const cell = el.closest("td")!.getBoundingClientRect();
              return (
                r.left >= cell.left - 0.5 &&
                r.right <= cell.right + 0.5 &&
                r.top >= cell.top - 0.5 &&
                r.bottom <= cell.bottom + 0.5
              );
            }),
          ).toBe(true);
          const href = await link.getAttribute("href");
          await link.tap();
          await page.waitForURL((url) => url.pathname === href);
        }
      } finally {
        await context.close();
      }
    }, 60_000);
  }
  for (const [label, options] of [
    ["desktop", { viewport: { width: 1280, height: 800 } }],
    ["tablet", { viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
  ] as const) {
    test(`${label}: existing link sizing remains`, async () => {
      if (!browserAvailable()) return;
      const context = await browser.newContext({ ...options, storageState: state });
      const page = await context.newPage();
      try {
        await page.goto(`${app.baseUrl}/companies`, { waitUntil: "networkidle" });
        const link = page.locator(".company-financial-link").first();
        expect(await link.count()).toBe(1);
        expect((await link.boundingBox())!.height).toBeLessThan(43.5);
      } finally {
        await context.close();
      }
    }, 60_000);
  }
});
