import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { launchBrowser } from "./_support/browser.ts";
import { startApp, type TestApp } from "./_support/harness.ts";
import type { Browser } from "./_support/playwright.ts";

let app: TestApp;
let browser: Browser;

beforeAll(async () => {
  app = await startApp("theme-bootstrap");
  browser = await launchBrowser();
}, 180_000);

afterAll(async () => {
  await browser?.close();
  await app?.stop();
});

describe("theme bootstrap", () => {
  for (const theme of ["dark", "light"] as const) {
    test(`restores ${theme} on the first frame, navigation and hydration recovery`, async () => {
      const page = await browser.newPage();
      const warnings: string[] = [];
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.text().includes("Encountered a script tag")) warnings.push(message.text());
      });
      await page.goto(`${app.baseUrl}/register`);
      await page.evaluate((value) => localStorage.setItem("cn-theme", value), theme);
      await page.addInitScript(() => {
        requestAnimationFrame(() => {
          (window as Window & { firstTheme?: string }).firstTheme = document.documentElement.dataset.theme;
        });
      });
      await page.reload({ waitUntil: "networkidle" });
      await page.screenshot();
      expect(errors.filter((message) => message.includes("418") || message.includes("Hydration failed"))).toEqual([]);
      expect(await page.evaluate(() => (window as Window & { firstTheme?: string }).firstTheme)).toBe(theme);
      await page.locator('a[href="/login"]').click();
      await page.waitForURL("**/login");
      expect(await page.locator("html").getAttribute("data-theme")).toBe(theme);
      await page.route("**/register", async (route) => {
        const response = await route.fetch();
        const html = await response.text();
        const changed = html.replace(/<h1([^>]*)>[^<]*<\/h1>/, "<h1$1>forced hydration mismatch</h1>");
        if (changed === html) throw new Error("Could not inject the hydration mismatch");
        await route.fulfill({ response, body: changed });
      });
      await page.goto(`${app.baseUrl}/register`, { waitUntil: "networkidle" });
      await page.getByRole("heading", { name: "forced hydration mismatch" }).waitFor({ state: "detached" });
      expect(await page.locator("html").getAttribute("data-theme")).toBe(theme);
      expect(errors.some((message) => message.includes("418") || message.includes("Hydration failed"))).toBe(true);
      expect(warnings).toEqual([]);
      await page.close();
    }, 60_000);
  }

  test("unavailable storage keeps the default without a client error", async () => {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new Error("storage blocked");
        },
      });
    });
    await page.goto(`${app.baseUrl}/register`, { waitUntil: "networkidle" });
    expect(await page.locator("html").getAttribute("data-theme")).toBeNull();
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);
});
