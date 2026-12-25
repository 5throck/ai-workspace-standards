import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { browserAvailable, launchBrowser } from "./_support/browser.ts";
import { phoneContextOptions } from "./_support/phone.ts";

const css = readFileSync(join(import.meta.dirname, "../../app/web-next/app/styles.css"), "utf8");
let browser: Awaited<ReturnType<typeof launchBrowser>>;
beforeAll(async () => { if (browserAvailable()) browser = await launchBrowser(); });
afterAll(async () => { await browser?.close(); });

describe.skipIf(!browserAvailable())("PR-6 viewport sizing in a mobile browser", () => {
  for (const fallback of [false, true]) {
    test(`${fallback ? "vh fallback" : "dvh"} tracks viewport resize and keeps dialog content scrollable`, async () => {
      const context = await browser.newContext(phoneContextOptions({ width: 390, height: 664 }));
      const page = await context.newPage();
      try {
        // Removing unsupported declarations before CSS parsing models a browser without dvh support.
        const stylesheet = fallback ? css.replace(/[^;{}]+:\s*[^;{}]*\d+dvh[^;{}]*;/g, "") : css;
        await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><div class="viewport-height" id="height"></div><div class="discovery-proposals-list" id="list"><div style="height:2000px"></div></div><div class="modal-backdrop"><div class="modal-panel" role="dialog"><div style="height:2000px"></div><button id="last">Last action</button></div></div>');
        await page.addStyleTag({ content: stylesheet });
        if (!fallback) expect(await page.evaluate(() => CSS.supports("height", "100dvh"))).toBe(true);
        for (const height of [664, 380, 600]) {
          await page.setViewportSize({ width: 390, height });
          await page.waitForFunction(h => innerHeight === h, height);
          const sizes = await page.evaluate(() => {
            const heightBox = document.querySelector<HTMLElement>("#height")!;
            const list = document.querySelector<HTMLElement>("#list")!;
            const dialog = document.querySelector<HTMLElement>("[role=dialog]")!;
            const rect = dialog.getBoundingClientRect();
            dialog.scrollTop = dialog.scrollHeight;
            return { height: heightBox.getBoundingClientRect().height, listMax: parseFloat(getComputedStyle(list).maxHeight), dialogMax: parseFloat(getComputedStyle(dialog).maxHeight), top: rect.top, bottom: rect.bottom, scrollable: dialog.scrollHeight > dialog.clientHeight, lastVisible: document.querySelector("#last")!.getBoundingClientRect().bottom <= rect.bottom + 1 };
          });
          expect(sizes.height).toBeCloseTo(height, 0);
          expect(sizes.listMax).toBeCloseTo(height * 0.6, 0);
          expect(sizes.dialogMax).toBeCloseTo(height * 0.82, 0);
          expect(sizes.top).toBeGreaterThanOrEqual(0);
          expect(sizes.bottom).toBeLessThanOrEqual(height);
          expect(sizes.scrollable).toBe(true);
          expect(sizes.lastVisible).toBe(true);
        }
      } finally { await context.close(); }
    });
  }
});
