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
  dir = mkdtempSync(join(tmpdir(), "source-touch-"));
  const build = await Bun.build({
    entrypoints: [join(import.meta.dirname, "../../app/web-next/tests/fixtures/mobile-source.tsx")],
    outdir: dir,
    target: "browser",
    naming: "bundle.js",
  });
  if (!build.success) throw new Error(build.logs.join("\n"));
  server = Bun.serve({
    port: 0,
    fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === "/bundle.js")
        return new Response(Bun.file(join(dir, "bundle.js")), { headers: { "Content-Type": "text/javascript" } });
      if (path === "/styles.css")
        return new Response(Bun.file(join(import.meta.dirname, "../../app/web-next/app/styles.css")), {
          headers: { "Content-Type": "text/css" },
        });
      return new Response(
        '<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/styles.css"><div id="root"></div><script type="module" src="/bundle.js"></script>',
        { headers: { "Content-Type": "text/html" } },
      );
    },
  });
  browser = await launchBrowser();
});
afterAll(async () => {
  await browser?.close();
  server?.stop(true);
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe.skipIf(!browserAvailable())("WACC source figure touch target", () => {
  for (const viewport of [
    { width: 360, height: 740 },
    { width: 390, height: 844 },
    { width: 430, height: 932 },
    { width: 844, height: 390 },
  ]) {
    for (const theme of ["light", "dark"] as const)
      test(`${viewport.width} ${theme}: real buttons fit and remain independent`, async () => {
        const context = await browser.newContext({ ...phoneContextOptions(viewport), colorScheme: theme });
        const page = await context.newPage();
        try {
          await page.goto(`http://127.0.0.1:${server.port}`);
          await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
          const targets = page.locator(".source-figure-mobile-target");
          expect(await targets.count()).toBe(2);
          for (const target of await targets.all()) {
            const box = (await target.boundingBox())!;
            expect(box.width).toBeGreaterThanOrEqual(43.5);
            expect(box.height).toBeGreaterThanOrEqual(43.5);
            expect(
              await target.evaluate((el) => {
                const a = el.getBoundingClientRect();
                const b = el.closest("td")!.nextElementSibling!.getBoundingClientRect();
                return a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom;
              }),
            ).toBe(true);
            await target.tap();
            expect(await page.getByRole("tooltip").count()).toBe(1);
            await page.keyboard.press("Escape");
            expect(await page.getByRole("tooltip").count()).toBe(0);
          }
          await page.locator("#neighbor").tap();
          expect(await page.locator("#neighbor").getAttribute("data-clicked")).toBe("yes");
          await targets.first().focus();
          expect(await targets.first().evaluate((el) => document.activeElement === el)).toBe(true);
          expect(await page.getByText("bare figure").evaluate((el) => el.tagName)).not.toBe("BUTTON");
          expect((await page.getByRole("button", { name: /unmodified/ }).boundingBox())!.height).toBeLessThan(43.5);
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        } finally {
          await context.close();
        }
      });
  }
  for (const [label, options] of [
    ["desktop", { viewport: { width: 1280, height: 800 } }],
    ["tablet", { viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
  ] as const)
    test(`${label}: no target enlargement`, async () => {
      const context = await browser.newContext(options);
      const page = await context.newPage();
      try {
        await page.goto(`http://127.0.0.1:${server.port}`);
        expect((await page.locator(".source-figure-mobile-target").first().boundingBox())!.height).toBeLessThan(43.5);
      } finally {
        await context.close();
      }
    });
});
