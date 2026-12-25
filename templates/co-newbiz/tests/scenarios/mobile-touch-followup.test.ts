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
  app = await startApp("mobile-touch-followup", {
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

describe("component-specific phone touch targets", () => {
  for (const viewport of [
    { width: 360, height: 740 },
    { width: 390, height: 844 },
    { width: 430, height: 932 },
    { width: 844, height: 390 },
  ]) {
    test(`${viewport.width}x${viewport.height}: drawer, wiki and project navigation are reachable`, async () => {
      if (!browserAvailable()) return;
      const context = await browser.newContext({
        ...phoneContextOptions(viewport),
        storageState: state,
        locale: "ko-KR",
      });
      const page = await context.newPage();
      try {
        await page.goto(`${app.baseUrl}/wiki`, { waitUntil: "networkidle" });
        const wiki = page.locator(".wiki-index-link").first();
        expect(await wiki.count()).toBeGreaterThan(0);
        expect((await wiki.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
        await wiki.focus();
        expect(await wiki.evaluate((el) => document.activeElement === el)).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.goto(`${app.baseUrl}/projects/${BROWNFIELD.projectId}/dd`, { waitUntil: "networkidle" });
        const source = page.locator(".stage-source-link");
        expect(await source.count()).toBe(1);
        expect((await source.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
        expect(
          await source.evaluate((link) => {
            const span = link.parentElement?.querySelector("span");
            if (!span) return false;
            const range = document.createRange();
            range.selectNodeContents(span);
            const target = link.getBoundingClientRect();
            return Array.from(range.getClientRects()).every(
              (r) =>
                r.right <= target.left || r.left >= target.right || r.bottom <= target.top || r.top >= target.bottom,
            );
          }),
        ).toBe(true);
        await page.locator(".topbar-icon-btn[aria-expanded]").first().tap();
        await page.waitForFunction(
          () => document.querySelector(".app-shell")?.getAttribute("data-sidebar-state") === "open",
        );
        const brand = page.locator(".app-sidebar .sidebar-brand");
        expect((await brand.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
        await brand.tap();
        await page.waitForURL(/\/deals/);
        await page.goto(`${app.baseUrl}/market`, { waitUntil: "networkidle" });
        const pin = page.locator(".industry-icon-control").first();
        expect(await pin.count()).toBeGreaterThan(0);
        const iconBox = await pin.boundingBox();
        expect(iconBox!.height).toBeGreaterThanOrEqual(43.5);
        expect(iconBox!.width).toBeGreaterThanOrEqual(43.5);
      } finally {
        await context.close();
      }
    }, 60_000);
  }
  for (const [label, options] of [
    ["desktop", { viewport: { width: 1280, height: 800 } }],
    ["tablet", { viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
  ] as const) {
    test(`${label}: wiki rows retain existing sizing`, async () => {
      if (!browserAvailable()) return;
      const context = await browser.newContext({ ...options, storageState: state, locale: "ko-KR" });
      const page = await context.newPage();
      try {
        await page.goto(`${app.baseUrl}/wiki`, { waitUntil: "networkidle" });
        const item = page.locator(".wiki-index-link").first();
        expect(await item.count()).toBeGreaterThan(0);
        expect((await item.boundingBox())!.height).toBeLessThan(43.5);
      } finally {
        await context.close();
      }
    }, 60_000);
  }
});
