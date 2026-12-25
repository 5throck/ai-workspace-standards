import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserAvailable, launchBrowser } from "./_support/browser.ts";
import { phoneContextOptions } from "./_support/phone.ts";

let dir: string;
let server: ReturnType<typeof Bun.serve>;
let browser: Awaited<ReturnType<typeof launchBrowser>>;
beforeAll(async () => {
  if (!browserAvailable()) return;
  dir = mkdtempSync(join(tmpdir(), "pr5-browser-"));
  const build = await Bun.build({ entrypoints: [join(import.meta.dirname, "../../app/web-next/tests/fixtures/pr5.tsx")], outdir: dir, target: "browser", naming: "bundle.js" });
  if (!build.success) throw new Error(build.logs.join("\n"));
  server = Bun.serve({ port: 0, fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/bundle.js") return new Response(Bun.file(join(dir, "bundle.js")), { headers: { "Content-Type": "text/javascript" } });
    if (path === "/styles.css") return new Response(Bun.file(join(import.meta.dirname, "../../app/web-next/app/styles.css")), { headers: { "Content-Type": "text/css" } });
    if (path.startsWith("/api/")) return Response.json({}, { status: 404 });
    return new Response('<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/styles.css"><div id="root"></div><script type="module" src="/bundle.js"></script>', { headers: { "Content-Type": "text/html" } });
  }});
  browser = await launchBrowser();
});
afterAll(async () => { await browser?.close(); server?.stop(true); if (dir) rmSync(dir, { recursive: true, force: true }); });

describe.skipIf(!browserAvailable())("PR-5 phone overlays", () => {
  for (const width of [360, 390]) {
    test(`both tooltip types stay within ${width}px and dismiss on outside tap and Escape`, async () => {
      const context = await browser.newContext(phoneContextOptions({ width, height: 664 }));
      const page = await context.newPage();
      try {
        await page.goto(`http://127.0.0.1:${server.port}`);
        for (const selector of [".glossary-term", ".source-figure"]) {
          for (const edge of ["first", "last"] as const) {
            const triggers = page.locator(selector);
            const trigger = edge === "first" ? triggers.first() : triggers.last();
            await trigger.tap();
            const tooltip = page.getByRole("tooltip");
            const rect = (await tooltip.boundingBox())!;
            expect(rect.x).toBeGreaterThanOrEqual(7.5);
            expect(rect.x + rect.width).toBeLessThanOrEqual(width - 7.5);
            if (edge === "first") {
              const triggerRect = (await trigger.boundingBox())!;
              expect(Math.abs(rect.x - triggerRect.x)).toBeLessThanOrEqual(0.5);
            }
            await page.touchscreen.tap(width / 2, 300);
            expect(await tooltip.count()).toBe(0);
            await trigger.tap();
            await page.keyboard.press("Escape");
            expect(await tooltip.count()).toBe(0);
          }
        }
      } finally { await context.close(); }
    });
  }

  test("long row menu stays visible, scrollable and keyboard accessible after height resize", async () => {
    const context = await browser.newContext(phoneContextOptions({ width: 390, height: 350 }));
    const page = await context.newPage();
    try {
      await page.goto(`http://127.0.0.1:${server.port}`);
      const trigger = page.getByRole("button", { name: "row" });
      await trigger.tap();
      const menu = page.getByRole("menu");
      let box = (await menu.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(7.5);
      expect(box.x + box.width).toBeLessThanOrEqual(382.5);
      expect(await menu.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
      await page.keyboard.press("End");
      await page.setViewportSize({ width: 390, height: 250 });
      await page.waitForFunction(() => innerHeight === 250);
      await page.waitForTimeout(100);
      box = (await menu.boundingBox())!;
      const focus = (await page.locator(":focus").boundingBox())!;
      expect(focus.y).toBeGreaterThanOrEqual(box.y - 0.5);
      expect(focus.y + focus.height).toBeLessThanOrEqual(box.y + box.height + 0.5);
      await menu.evaluate(el => { el.scrollTop = 60; el.dispatchEvent(new Event("scroll")); });
      expect(await menu.count()).toBe(1);
      await page.keyboard.press("Escape");
      expect(await menu.count()).toBe(0);
      expect(await trigger.evaluate(el => el === document.activeElement)).toBe(true);
    } finally { await context.close(); }
  });
  test("dialog focus enters and returns without moving a scrolled page", async () => {
    const context = await browser.newContext(phoneContextOptions({ width: 390, height: 664 }));
    const page = await context.newPage();
    try {
      await page.goto(`http://127.0.0.1:${server.port}`);
      const trigger = page.getByRole("button", { name: "open dialog" });
      await page.evaluate(() => scrollTo({ top: 400, behavior: "instant" }));
      await trigger.evaluate((button: HTMLElement) => { button.focus({ preventScroll: true }); button.click(); });
      await page.getByRole("button", { name: "close dialog" }).waitFor();
      expect(await page.evaluate(() => scrollY)).toBe(400);
      expect(await page.getByRole("button", { name: "close dialog" }).evaluate(el => el === document.activeElement)).toBe(true);
      await page.keyboard.press("Escape");
      expect(await page.evaluate(() => scrollY)).toBe(400);
      expect(await trigger.evaluate(el => el === document.activeElement)).toBe(true);
    } finally { await context.close(); }
  });

});
