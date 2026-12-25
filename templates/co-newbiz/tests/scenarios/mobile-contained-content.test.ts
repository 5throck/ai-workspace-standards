import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { getDb } from "../../db/client.ts";
import { launchBrowser, loginThroughUi, visit } from "./_support/browser.ts";
import { startApp, type TestApp } from "./_support/harness.ts";
import type { Browser, BrowserContext, Page } from "./_support/playwright.ts";

let app: TestApp;
let browser: Browser;
let context: BrowserContext;
let page: Page;
const id = "mobile-contained-fixture";

beforeAll(async () => {
  app = await startApp("mobile-contained", {
    seed: ({ dbPath, analystId }) => {
      const now = new Date().toISOString();
      getDb(dbPath).run(
        "INSERT INTO opportunity (id, name, status, created_by, created_at, sketch_json, sketch_source, sketch_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [
          id,
          "Mobile fixture",
          "assessed",
          analystId,
          now,
          JSON.stringify({
            schema: 2,
            canvas: { keyPartners: [{ text: "Fixture partner" }] },
            marketEntry: [],
            scenarios: [],
            keyRisks: [],
          }),
          "synthesis",
          now,
        ],
      );
    },
  });
  browser = await launchBrowser();
  const login = await loginThroughUi(browser, app);
  const storageState = await login.context.storageState();
  await login.context.close();
  context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    locale: "ko-KR",
    storageState,
  });
  page = await context.newPage();
}, 180_000);
afterAll(async () => {
  await context?.close();
  await browser?.close();
  await app?.stop();
});

async function checkScrollableRegion(selector: string): Promise<void> {
  const region = page.locator(selector);
  await region.waitFor({ state: "visible" });
  expect(await region.getAttribute("aria-label")).toBeTruthy();
  expect(await region.getAttribute("tabindex")).toBe("0");
  const size = await region.evaluate((e) => ({ client: e.clientWidth, scroll: e.scrollWidth }));
  expect(size.scroll).toBeGreaterThan(size.client);
  await region.focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(300);
  expect(await region.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
  expect(
    await region.evaluate((e) => document.activeElement === e && getComputedStyle(e).outlineStyle !== "none"),
  ).toBe(true);
}

describe("mobile contained content", () => {
  test("V2 canvas and flow graph scroll by keyboard; hint is visible", async () => {
    await visit(page, app, `/opportunities/${id}`);
    await page.getByRole("tab", { name: "비즈니스 모델 검토" }).click();
    await checkScrollableRegion(".table-scroll:has(.bms-canvas)");
    await visit(page, app, "/flows");
    expect(await page.locator(".flow-scroll-hint").isVisible()).toBe(true);
    await checkScrollableRegion('[role="region"]:has(svg)');
  }, 90_000);

  test("agent roster text wraps and a touch does not leave motion hover active", async () => {
    await visit(page, app, "/agents?tab=roster");
    const cell = page.locator(".cell-truncate").first();
    const css = await cell.evaluate((e) => ({
      whiteSpace: getComputedStyle(e).whiteSpace,
      overflowWrap: getComputedStyle(e).overflowWrap,
      visible: e.scrollHeight <= e.clientHeight,
    }));
    expect(css.whiteSpace).toBe("normal");
    expect(["anywhere", "break-word"]).toContain(css.overflowWrap);
    expect(css.visible).toBe(true);
    expect(await page.evaluate(() => matchMedia("(hover: none)").matches)).toBe(true);
    await visit(page, app, "/market");
    const card = page.locator(".card, .process-card, .market-industry-btn, .handoff-cta").first();
    expect(await card.count()).toBeGreaterThan(0);
    const transformOnTouch = card.evaluate(
      (element) =>
        new Promise<string>((resolve) => {
          element.addEventListener("pointerup", () => resolve(getComputedStyle(element).transform), { once: true });
        }),
    );
    await card.tap();
    expect(await transformOnTouch).toBe("none");
  }, 90_000);
});
