import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { listenForRowMenuDismissal } from "../../app/web-next/lib/rowMenuDismiss.ts";

describe("phone row-menu dismissal", () => {
  test("keeps height resizes and menu scrolls, dismisses width changes, outside pointer and page scroll", () => {
    const oldWindow = globalThis.window;
    const oldDocument = globalThis.document;
    const win = Object.assign(new EventTarget(), { innerWidth: 390 });
    const doc = new EventTarget();
    Object.assign(globalThis, { window: win, document: doc });
    const menuTarget = new EventTarget();
    const outside = new EventTarget();
    const menu = { contains: (node: unknown) => node === menuTarget } as HTMLElement;
    const trigger = { contains: () => false } as unknown as HTMLElement;
    let closed = 0;
    let repositioned = 0;
    const cleanup = listenForRowMenuDismissal(() => menu, () => trigger, () => { closed++; }, () => { repositioned++; });
    try {
      win.dispatchEvent(new Event("resize"));
      const scrollInside = new Event("scroll");
      Object.defineProperty(scrollInside, "target", { value: menuTarget });
      win.dispatchEvent(scrollInside);
      expect(closed).toBe(0);
      expect(repositioned).toBe(1);
      win.innerWidth = 360;
      win.dispatchEvent(new Event("resize"));
      const scrollOutside = new Event("scroll");
      Object.defineProperty(scrollOutside, "target", { value: doc });
      win.dispatchEvent(scrollOutside);
      const tap = new Event("pointerdown");
      Object.defineProperty(tap, "target", { value: outside });
      doc.dispatchEvent(tap);
      expect(closed).toBe(3);
      cleanup();
      doc.dispatchEvent(tap);
      expect(closed).toBe(3);
    } finally {
      cleanup();
      Object.assign(globalThis, { window: oldWindow, document: oldDocument });
    }
  });

  test("source uses pointerdown and compares viewport width", () => {
    const source = readFileSync(new URL("../../app/web-next/lib/rowMenuDismiss.ts", import.meta.url), "utf8");
    expect(source).toContain('addEventListener("pointerdown"');
    expect(source).toContain("window.innerWidth !== initialWidth");
  });
});
