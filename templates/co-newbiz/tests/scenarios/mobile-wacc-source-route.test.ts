import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startApp, type TestApp } from "./_support/harness.ts";
import { browserAvailable, launchBrowser, loginThroughUi } from "./_support/browser.ts";
import { BROWNFIELD, seedBrownfieldDeal } from "./_support/deals.ts";
import { phoneContextOptions } from "./_support/phone.ts";
import type { Locator } from "./_support/playwright.ts";
let app: TestApp;
let browser: Awaited<ReturnType<typeof launchBrowser>>;
let storage: any;
beforeAll(async () => {
  if (!browserAvailable()) return;
  app = await startApp("mobile-wacc-source-route", {
    seed: ({ dbPath, analystId }) => {
      seedBrownfieldDeal(dbPath, analystId);
    },
  });
  browser = await launchBrowser();
  const session = await loginThroughUi(browser, app, "analyst");
  storage = await session.context.storageState();
  await session.context.close();
}, 300000);
afterAll(async () => {
  await browser?.close();
  await app?.stop();
}, 30_000);
/**
 * Await the tapped control's own open state. SourceTooltip keeps `aria-expanded`
 * equal to `shown` (hover-open OR click-pin) and names the popover it renders in
 * `aria-describedby`, so this is the state a tap actually settles — a tap's hover
 * half is undone by the synthesized mouseleave/blur that follows it ~20 ms later.
 */
async function shownState(target: Locator, shown: boolean): Promise<void> {
  await target.and(target.page().locator(`[aria-expanded="${shown}"]`)).waitFor({ state: "attached" });
}

describe.skipIf(!browserAvailable())("WACC real route source controls", () => {
  for (const viewport of [
    { width: 360, height: 740 },
    { width: 390, height: 844 },
    { width: 430, height: 932 },
    { width: 844, height: 390 },
  ])
    for (const theme of ["light", "dark"]) {
      test(`${viewport.width} ${theme}`, async () => {
        const context = await browser.newContext({
          ...phoneContextOptions(viewport),
          storageState: storage,
          locale: "ko-KR",
        });
        const page = await context.newPage();
        try {
          await page.route(`**/api/projects/${BROWNFIELD.projectId}/wacc*`, async (route) => {
            const url = new URL(route.request().url());
            if (url.pathname !== `/api/projects/${BROWNFIELD.projectId}/wacc` || route.request().method() !== "GET")
              return route.continue();
            const response = await route.fetch();
            const body = await response.json();
            body.data.components = [
              {
                key: "risk_free_rate",
                value: 0.03,
                kind: "user",
                rationale: "isolated evidence",
                as_of: "2026-12-01",
                anchor_ref: null,
                run_id: "fixture",
              },
              {
                key: "market_risk_premium",
                value: 0.06,
                kind: "user",
                rationale: "isolated evidence 2",
                as_of: "2026-12-01",
                anchor_ref: null,
                run_id: "fixture",
              },
            ];
            body.data.derivation = { steps: [] };
            await route.fulfill({ response, json: body });
          });
          // Settle the panel's own load cascade (wacc / suggestions / targets) before the
          // first tap: a tap that lands while a render is still replacing layout is the
          // window this file used to read as "the popover never opened".
          await page.goto(`${app.baseUrl}/projects/${BROWNFIELD.projectId}/wacc`, { waitUntil: "networkidle" });
          await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
          const targets = page.locator(".source-figure-mobile-target");
          await targets.first().waitFor({ timeout: 30000 });
          expect(await targets.count()).toBe(3);
          for (const target of await targets.all()) {
            await target.scrollIntoViewIfNeeded();
            const box = await target.boundingBox();
            expect(box?.width).toBeGreaterThanOrEqual(43.5);
            expect(box?.height).toBeGreaterThanOrEqual(43.5);
            const distinct = await target.evaluate((el) => {
              const rect = el.getBoundingClientRect(),
                cell = el.closest("td");
              if (!cell) return false;
              return Array.from(cell.parentElement!.children)
                .filter((x) => x !== cell)
                .every((x) => {
                  const b = x.getBoundingClientRect();
                  return rect.right <= b.left || rect.left >= b.right || rect.bottom <= b.top || rect.top >= b.bottom;
                });
            });
            expect(distinct).toBe(true);
            // SourceTooltip reports its own open state on the control (aria-expanded ==
            // shown) and names the popover it renders (aria-describedby). A tap's hover
            // half is undone by the synthesized mouseleave/blur ~20 ms later, so the
            // control's state is the one signal a tap actually settles — await THAT
            // instead of a page-wide role query racing a fixed deadline.
            await shownState(target, false);
            await target.tap();
            await shownState(target, true);
            const popoverId = await target.getAttribute("aria-describedby");
            expect(popoverId).toBeTruthy();
            const tip = page.locator(`[id="${popoverId}"]`);
            await tip.waitFor({ state: "visible" });
            expect(await tip.count()).toBe(1);
            const pos = await tip.boundingBox();
            expect(pos!.x).toBeGreaterThanOrEqual(-1);
            expect(pos!.x + pos!.width).toBeLessThanOrEqual(viewport.width + 1);
            await page.touchscreen.tap(1, 1);
            await shownState(target, false);
            await tip.waitFor({ state: "detached" });
          }
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
          ).toBe(true);
        } finally {
          await context.close();
        }
      }, 90000);
    }
});
