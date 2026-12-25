// Mobile phone UI (design 2026-12-10-mobile-phone-ui-design §7), PR-1 assertions only:
//   M-01 opaque drawer + legible drawer text, M-02/M-08 content gutter, and no horizontal overflow.
// Every context is a phone context (isMobile, hasTouch, DPR 3, iPhone UA; see _support/phone.ts) so the
// meta viewport and the `pointer: coarse` / `hover: none` media features are honoured, which a narrowed
// desktop window does not do. Contrast is computed from computed colours with alpha compositing, never
// from a screenshot pixel, and nothing here asserts a font-dependent metric (wrapped rows, text heights).
// The suite skips cleanly when no Chromium is available (same guard as tests/e2e-visual).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startApp, type TestApp } from "./_support/harness.ts";
import { browserAvailable, launchBrowser, loginThroughUi, visit } from "./_support/browser.ts";
import { BROWNFIELD, seedBrownfieldDeal } from "./_support/deals.ts";
import { phoneContextOptions } from "./_support/phone.ts";
import type { Browser, BrowserContext, Page } from "./_support/playwright.ts";

// ── colour helpers (pure; covered by the non-browser describe below) ──────────────────────────────

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

function alphaOf(raw: string | undefined): number {
  if (raw === undefined) return 1;
  return raw.endsWith("%") ? parseFloat(raw) / 100 : parseFloat(raw);
}

/** Parse a computed colour: rgb()/rgba() (comma or space syntax), color(srgb ...) and `transparent`. */
function parseColor(input: string): Rgba {
  const s = input.trim().toLowerCase();
  if (s === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  const legacy = s.match(/^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*(?:[,/]\s*([\d.]+%?))?\s*\)$/);
  if (legacy) return { r: +legacy[1], g: +legacy[2], b: +legacy[3], a: alphaOf(legacy[4]) };
  const srgb = s.match(/^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+%?))?\s*\)$/);
  if (srgb) return { r: +srgb[1] * 255, g: +srgb[2] * 255, b: +srgb[3] * 255, a: alphaOf(srgb[4]) };
  throw new Error(`unsupported computed colour format: "${input}"`);
}

/** Source-over compositing of `fg` (its own alpha scaled by `extraAlpha`) onto an opaque `bg`. */
function composite(fg: Rgba, bg: Rgba, extraAlpha = 1): Rgba {
  const a = fg.a * extraAlpha;
  return { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a), a: 1 };
}

function relativeLuminance(c: Rgba): number {
  const f = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

/** WCAG 2.x contrast ratio between two opaque colours. */
function contrastRatio(a: Rgba, b: Rgba): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe("mobile phone scenario: contrast helper", () => {
  test("black on white is 21:1 and identical colours are 1:1", () => {
    const black = parseColor("rgb(0, 0, 0)");
    const white = parseColor("rgb(255, 255, 255)");
    expect(contrastRatio(black, white)).toBeCloseTo(21, 5);
    expect(contrastRatio(white, white)).toBeCloseTo(1, 5);
  });

  test("a 2% tint over a dark scrim fails 4.5:1 while an opaque layer passes (the M-01 failure mode)", () => {
    const scrimmedPage = parseColor("rgb(60, 62, 68)");
    const tint = parseColor("rgba(16, 22, 34, 0.02)");
    const text = parseColor("rgb(93, 101, 114)");
    const overTint = composite(tint, scrimmedPage);
    const overOpaque = parseColor("rgb(255, 255, 255)");
    expect(contrastRatio(composite(text, overTint), overTint)).toBeLessThan(4.5);
    expect(contrastRatio(composite(text, overOpaque), overOpaque)).toBeGreaterThan(4.5);
  });

  test("parses the colour formats Chromium can report", () => {
    expect(parseColor("rgba(1, 2, 3, 0.5)")).toEqual({ r: 1, g: 2, b: 3, a: 0.5 });
    expect(parseColor("rgb(1 2 3 / 50%)")).toEqual({ r: 1, g: 2, b: 3, a: 0.5 });
    expect(parseColor("color(srgb 1 0 0 / 0.25)")).toEqual({ r: 255, g: 0, b: 0, a: 0.25 });
    expect(parseColor("transparent").a).toBe(0);
    expect(() => parseColor("oklch(0.5 0.1 200)")).toThrow(/unsupported/);
  });
});

// ── runtime scenario ──────────────────────────────────────────────────────────────────────────────

const P = BROWNFIELD.projectId;
const ROUTES = ["/deals", "/inbox", `/projects/${P}/dd`];

interface View {
  w: number;
  h: number;
  theme: "light" | "dark";
}
const VIEWS: View[] = [
  { w: 360, h: 740, theme: "light" },
  { w: 390, h: 844, theme: "light" },
  { w: 430, h: 932, theme: "light" },
  { w: 844, h: 390, theme: "light" },
  { w: 390, h: 844, theme: "dark" },
];
const GUTTER_WIDTHS = [360, 390, 430];
const tag = (v: View) => `${v.w}x${v.h} ${v.theme}`;

let app: TestApp;
let browser: Browser;
let storageState: Awaited<ReturnType<BrowserContext["storageState"]>>;
let analystPassword = "";

beforeAll(async () => {
  if (!browserAvailable()) {
    console.log("Chromium unavailable: skipping the mobile phone scenario (install: bunx playwright install chromium).");
    return;
  }
  app = await startApp("mobile-phone", {
    seed: ({ dbPath, analystId }) => {
      seedBrownfieldDeal(dbPath, analystId);
    },
  });
  browser = await launchBrowser();
  const session = await loginThroughUi(browser, app, "analyst");
  analystPassword = session.password;
  storageState = await session.context.storageState();
  await session.context.close();
}, 180_000);

afterAll(async () => {
  await browser?.close();
  await app?.stop();
});

async function phonePage(v: { w: number; h: number }): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    ...phoneContextOptions({ width: v.w, height: v.h }),
    locale: "ko-KR",
    storageState,
  });
  return { context, page: await context.newPage() };
}

/** Theme is toggled the way the app and the axe sweep do it: html[data-theme] after load. */
async function setTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
}

async function openDrawer(page: Page): Promise<void> {
  await page.locator(".topbar-icon-btn[aria-expanded]").first().tap();
  await page.waitForFunction(() => document.querySelector(".app-shell")?.getAttribute("data-sidebar-state") === "open");
  // wait for the slide-in to land inside the viewport instead of sleeping a fixed time
  await page.waitForFunction(() => (document.querySelector(".app-sidebar") as HTMLElement).getBoundingClientRect().left >= 0);
}

/**
 * Wait until no finite CSS transition or animation is running (the nav link has `transition: all 0.2s`, so a
 * colour read right after a theme switch or a drawer open can catch a mid-transition value). Infinite
 * animations (spinners, skeleton pulses) are ignored: they never settle and do not change drawer colours.
 */
async function settle(page: Page): Promise<void> {
  await page.waitForFunction(
    () => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity),
    undefined,
    { timeout: 5_000 },
  );
}

/** Computed background of the drawer, read after animations settle. */
async function drawerBackground(page: Page): Promise<string> {
  await settle(page);
  return page.evaluate(() => getComputedStyle(document.querySelector(".app-sidebar")!).backgroundColor);
}

interface ColourProbe {
  color: string;
  layers: Array<{ bg: string; opacity: number }>;
  count: number;
}

/** Text colour and background layers of the `index`-th match of `selector` inside the drawer, read after animations settle. */
async function probeDrawerText(page: Page, selector: string, index: number): Promise<ColourProbe> {
  await settle(page);
  return page.evaluate(
    ([sel, idx]) => {
      const side = document.querySelector(".app-sidebar") as HTMLElement;
      const matches = [...side.querySelectorAll<HTMLElement>(sel)];
      const el = matches[idx as number];
      if (!el) return { color: "", layers: [], count: matches.length };
      // element up to (excluding) the drawer: own background and opacity of each layer
      const layers: Array<{ bg: string; opacity: number }> = [];
      for (let n: HTMLElement | null = el; n && n !== side; n = n.parentElement) {
        const cs = getComputedStyle(n);
        layers.push({ bg: cs.backgroundColor, opacity: parseFloat(cs.opacity) });
      }
      return { color: getComputedStyle(el).color, layers, count: matches.length };
    },
    [selector, index] as [string, number],
  );
}

async function waitDrawerClosed(page: Page): Promise<void> {
  await page.waitForFunction(() => document.querySelector(".app-shell")?.getAttribute("data-sidebar-state") === "closed");
}

// name, selector, index of the match. Two inactive nav links and two group labels, not just the first of each.
const TEXT_TARGETS: Array<[string, string, number]> = [
  ["inactive nav link #1", ".side-nav-link:not(.side-nav-link-active)", 0],
  ["inactive nav link #2", ".side-nav-link:not(.side-nav-link-active)", 1],
  ["active nav link", ".side-nav-link-active", 0],
  ["group label #1", ".sidebar-group-label", 0],
  ["group label #2", ".sidebar-group-label", 1],
  ["footer text", ".sidebar-footer", 0],
];

describe.skipIf(!browserAvailable())("PR-5 background scroll lock", () => {
  test("drawer and dialog lock the document and restore its scroll position", async () => {
    const { context, page } = await phonePage({ w: 390, h: 844 });
    try {
      await visit(page, app, "/deals");
      await page.evaluate(() => {
        const spacer = document.createElement("div");
        spacer.style.height = "3000px";
        document.querySelector("main")!.appendChild(spacer);
        window.scrollTo({ top: 400, behavior: "instant" });
      });
      await page.waitForFunction(() => scrollY >= 400);
      await page.locator(".topbar-icon-btn[aria-expanded]").first().evaluate((button: HTMLElement) => { button.focus({ preventScroll: true }); button.click(); });
      await page.waitForFunction(() => document.querySelector(".app-shell")?.getAttribute("data-sidebar-state") === "open");
      const beforeLock = await page.evaluate(() => scrollY);
      await page.mouse.wheel(0, 200);
      const locked = await page.evaluate((before) => ({ before, after: scrollY, overflow: getComputedStyle(document.documentElement).overflow }), beforeLock);
      expect(locked.before).toBe(400);
      expect(locked.after).toBe(locked.before);
      expect(await page.evaluate(() => !!document.querySelector(".app-sidebar")?.contains(document.activeElement))).toBe(true);
      expect(locked.overflow).toBe("hidden");
      await page.keyboard.press("Escape");
      await waitDrawerClosed(page);
      const restored = await page.evaluate(() => {
        const before = scrollY;
        scrollBy({ top: 200, behavior: "instant" });
        return { before, after: scrollY };
      });
      expect(restored.before).toBe(locked.before);
      expect(await page.locator(".topbar-icon-btn[aria-expanded]").first().evaluate(el => el === document.activeElement)).toBe(true);
      expect(restored.after).toBeGreaterThan(restored.before);
      await page.evaluate(() => {
        const backdrop = document.createElement("div");
        backdrop.className = "modal-backdrop";
        backdrop.id = "scroll-lock-fixture";
        const panel = document.createElement("div");
        panel.className = "modal-panel";
        panel.innerHTML = '<div style="height: 2000px"></div>';
        backdrop.appendChild(panel);
        const nested = document.createElement("div");
        nested.className = "modal-backdrop";
        nested.id = "nested-lock-fixture";
        backdrop.appendChild(nested);
        document.body.appendChild(backdrop);
      });
      const beforeModal = await page.evaluate(() => scrollY);
      await page.mouse.wheel(0, 200);
      const modal = await page.evaluate((before) => ({ before, after: scrollY }), beforeModal);
      expect(modal.after).toBe(modal.before);
      await page.locator("#nested-lock-fixture").evaluate(element => element.remove());
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe("hidden");
      expect(await page.locator(".modal-panel").evaluate(element => { element.scrollTop = 100; return element.scrollTop; })).toBeGreaterThan(0);
      await page.locator("#scroll-lock-fixture").evaluate((element) => element.remove());
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe("hidden");
    } finally {
      await context.close();
    }
  }, 60_000);
});

describe.skipIf(!browserAvailable())("mobile phone UI (PR-1) under a phone context", () => {
  test("phone context reports a coarse, hover-less pointer", async () => {
    const { context, page } = await phonePage({ w: 390, h: 844 });
    try {
      await visit(page, app, "/deals");
      const media = await page.evaluate(() => ({
        coarse: matchMedia("(pointer: coarse)").matches,
        hoverNone: matchMedia("(hover: none)").matches,
        iw: innerWidth,
      }));
      expect(media).toEqual({ coarse: true, hoverNone: true, iw: 390 });
    } finally {
      await context.close();
    }
  }, 60_000);

  for (const v of VIEWS) {
    describe(`@ ${tag(v)}`, () => {
      test("no horizontal overflow on /deals, /inbox and the DD stage", async () => {
        const { context, page } = await phonePage(v);
        const over: string[] = [];
        try {
          for (const route of ROUTES) {
            await visit(page, app, route);
            await setTheme(page, v.theme);
            const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
            if (m.sw > m.iw + 1) {
              const culprits = await page.evaluate(() =>
                [...document.querySelectorAll("body *")]
                  .map((el) => ({ tag: el.tagName.toLowerCase(), cls: typeof el.className === "string" ? el.className : "", rect: el.getBoundingClientRect() }))
                  .filter((x) => x.rect.right > window.innerWidth + 1)
                  .sort((a, b) => b.rect.right - a.rect.right)
                  .slice(0, 5)
                  .map((x) => `${x.tag}${x.cls ? `.${x.cls.trim().split(/\s+/).join(".")}` : ""} right=${Math.round(x.rect.right)} w=${Math.round(x.rect.width)}`),
              );
              over.push(`${route} (+${m.sw - m.iw}px) culprits: ${culprits.join(" | ")}`);
            }
          }
        } finally {
          await context.close();
        }
        expect(over).toEqual([]);
      }, 90_000);

      test("open drawer is opaque and its text meets 4.5:1", async () => {
        const { context, page } = await phonePage(v);
        try {
          await visit(page, app, "/deals");
          await setTheme(page, v.theme);
          await openDrawer(page);

          const drawerBg = parseColor(await drawerBackground(page));
          expect(drawerBg.a).toBe(1);

          const failures: string[] = [];
          for (const [name, selector, index] of TEXT_TARGETS) {
            const probe = await probeDrawerText(page, selector, index);
            // an absent target is a "could not verify", never a silent pass
            if (probe.count <= index) {
              failures.push(`${name}: not found in the drawer (${selector}[${index}], ${probe.count} match(es))`);
              continue;
            }
            // paint from the outermost layer inward onto the opaque drawer background
            let bg: Rgba = { ...drawerBg, a: 1 };
            let opacity = 1;
            for (const layer of [...probe.layers].reverse()) {
              bg = composite(parseColor(layer.bg), bg);
              opacity *= layer.opacity;
            }
            const fg = composite(parseColor(probe.color), bg, opacity);
            const ratio = contrastRatio(fg, bg);
            if (ratio < 4.5) failures.push(`${name}: ${ratio.toFixed(2)}:1 (${probe.color} on rgb(${bg.r.toFixed(0)}, ${bg.g.toFixed(0)}, ${bg.b.toFixed(0)}))`);
          }
          expect(failures).toEqual([]);
        } finally {
          await context.close();
        }
      }, 90_000);

      test("closed drawer is inert and hidden; open drawer is interactive", async () => {
        const { context, page } = await phonePage(v);
        try {
          await visit(page, app, "/deals");
          await setTheme(page, v.theme);
          await waitDrawerClosed(page);
          const state = () =>
            page.evaluate(() => {
              const side = document.querySelector(".app-sidebar") as HTMLElement;
              return { inert: side.inert, visibility: getComputedStyle(side).visibility };
            });
          // visibility is delayed by the slide transition, so wait for it instead of sampling once
          await page.waitForFunction(() => getComputedStyle(document.querySelector(".app-sidebar")!).visibility === "hidden", undefined, { timeout: 5_000 });
          expect(await state()).toEqual({ inert: true, visibility: "hidden" });

          await openDrawer(page);
          expect((await state()).inert).toBe(false);
        } finally {
          await context.close();
        }
      }, 90_000);

      test("Escape closes the drawer and returns focus to the menu toggle", async () => {
        const { context, page } = await phonePage(v);
        try {
          await visit(page, app, "/deals");
          await setTheme(page, v.theme);
          await openDrawer(page);
          // focus moved into the drawer, so "returns to the toggle" is a real round trip
          await page.waitForFunction(() => document.querySelector(".app-sidebar")?.contains(document.activeElement) === true, undefined, { timeout: 5_000 });
          await page.keyboard.press("Escape");
          await waitDrawerClosed(page);
          await page.waitForFunction(() => document.activeElement?.matches(".topbar-icon-btn[aria-expanded]") === true, undefined, { timeout: 5_000 });
        } finally {
          await context.close();
        }
      }, 90_000);

      test("tapping a nav link navigates and closes the drawer; Escape closes it", async () => {
        const { context, page } = await phonePage(v);
        try {
          await visit(page, app, "/deals");
          await setTheme(page, v.theme);

          await openDrawer(page);
          await page.keyboard.press("Escape");
          await waitDrawerClosed(page);

          await openDrawer(page);
          await page.locator('.app-sidebar a.side-nav-link[href="/inbox"]').first().tap();
          await page.waitForURL(/\/inbox/, { timeout: 15_000 });
          await waitDrawerClosed(page);
          // visibility flips after the 0.25s slide-out (transition delay), so wait for it instead of sampling once
          await page.waitForFunction(() => getComputedStyle(document.querySelector(".app-sidebar")!).visibility === "hidden", undefined, { timeout: 5_000 });
        } finally {
          await context.close();
        }
      }, 90_000);
    });
  }

  // The two p-6 project pages put the Tailwind `p-6` utility on their own <main>; the unlayered gutter
  // rule must still win there. Wide-phone padding differs per page: base main 2.5rem, p-6 1.5rem.
  const GUTTER_ROUTES: Array<{ route: string; widePaddingRem: number }> = [
    { route: "/deals", widePaddingRem: 2.5 },
    { route: `/projects/${P}/dd`, widePaddingRem: 2.5 },
    { route: `/projects/${P}`, widePaddingRem: 1.5 },
    { route: `/projects/${P}/process`, widePaddingRem: 1.5 },
  ];

  async function measureMain(page: Page) {
    return page.evaluate(() => {
      const main = document.querySelector(".app-content main") as HTMLElement;
      const cs = getComputedStyle(main);
      const px = (v: string) => parseFloat(v) || 0;
      const rect = main.getBoundingClientRect();
      return {
        padL: cs.paddingLeft,
        padR: cs.paddingRight,
        padLpx: px(cs.paddingLeft),
        padRpx: px(cs.paddingRight),
        content: rect.width - px(cs.paddingLeft) - px(cs.paddingRight) - px(cs.borderLeftWidth) - px(cs.borderRightWidth),
        iw: window.innerWidth,
        root: parseFloat(getComputedStyle(document.documentElement).fontSize),
      };
    });
  }

  for (const w of GUTTER_WIDTHS) {
    for (const { route } of GUTTER_ROUTES) {
      test(`main has no side padding and fills viewport minus 32px @ ${w} on ${route}`, async () => {
        const { context, page } = await phonePage({ w, h: 800 });
        try {
          await visit(page, app, route);
          const g = await measureMain(page);
          expect(g.iw).toBe(w);
          expect(g.padL).toBe("0px");
          expect(g.padR).toBe("0px");
          expect(Math.abs(g.content - (w - 32))).toBeLessThanOrEqual(1);
        } finally {
          await context.close();
        }
      }, 60_000);
    }
  }

  for (const { route, widePaddingRem } of GUTTER_ROUTES) {
    test(`main keeps ${widePaddingRem}rem side padding at 700px wide on ${route} (iPad-portrait band is unchanged)`, async () => {
      const { context, page } = await phonePage({ w: 700, h: 900 });
      try {
        await visit(page, app, route);
        const g = await measureMain(page);
        expect(g.padLpx).toBeCloseTo(widePaddingRem * g.root, 1);
        expect(g.padRpx).toBeCloseTo(widePaddingRem * g.root, 1);
      } finally {
        await context.close();
      }
    }, 60_000);
  }
});

// ── PR-2 (design 4.3, DEC-20261210-02): single-row topbar, sticky stack, drawer utility group ─────────

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;
let adminState: StorageState | undefined;

/**
 * The admin account keeps its forced-password-change flag until a test completes the change, so the
 * admin session is created lazily: the forced-change test below must run before the first call.
 */
async function getAdminState(): Promise<StorageState> {
  if (!adminState) {
    const session = await loginThroughUi(browser, app, "admin");
    adminState = await session.context.storageState();
    await session.context.close();
  }
  return adminState;
}

async function pageFor(v: { w: number; h: number }, who: "analyst" | "admin" = "analyst"): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    ...phoneContextOptions({ width: v.w, height: v.h }),
    locale: "ko-KR",
    storageState: who === "admin" ? await getAdminState() : storageState,
  });
  return { context, page: await context.newPage() };
}

/** Resolve a CSS length token to pixels through a probe element, so the assertion never hard-codes rem arithmetic. */
async function tokenPx(page: Page, token: string): Promise<number> {
  return page.evaluate((t) => {
    const probe = document.createElement("div");
    probe.style.cssText = `position:absolute;visibility:hidden;width:1px;height:var(${t})`;
    document.body.appendChild(probe);
    const h = probe.getBoundingClientRect().height;
    probe.remove();
    return h;
  }, token);
}

const PHONE_VIEWS = [
  { w: 360, h: 740 },
  { w: 390, h: 844 },
  { w: 430, h: 932 },
];
const ALL_VIEWS = [...PHONE_VIEWS, { w: 700, h: 900 }, { w: 844, h: 390 }];
const TOPBAR_ROUTES = ["/deals", `/projects/${P}/dd`];
const STICKY_ROUTES = ["/deals", `/projects/${P}`, `/projects/${P}/process`, `/projects/${P}/dd`];

/** The log out and change-password buttons are found by their icon, which does not depend on the locale. */
const CONTROL_COUNTS = () => ({
  logout: new Set([...document.querySelectorAll(".topbar .lucide-log-out, .app-sidebar .lucide-log-out")].map((e) => e.closest("button"))).size,
  password: new Set([...document.querySelectorAll(".topbar .lucide-key-round, .app-sidebar .lucide-key-round")].map((e) => e.closest("button"))).size,
});

async function waitShell(page: Page): Promise<void> {
  await page.waitForSelector(".app-shell .topbar");
  await page.waitForFunction(() => document.querySelector(".app-shell")?.getAttribute("data-sidebar-state") !== null);
}

describe.skipIf(!browserAvailable())("mobile phone UI (PR-2) under a phone context", () => {
  // Forced password change first: it needs the admin account before anything completes its change.
  test("the utility group renders during a forced password change at 390 (DEC-20261210-02 condition 2)", async () => {
    const context = await browser.newContext({ ...phoneContextOptions({ width: 390, height: 844 }), locale: "ko-KR" });
    const page = await context.newPage();
    try {
      await page.goto(`${app.baseUrl}/login`);
      await page.locator("#userId, input[name=userId], input[autocomplete=username]").first().fill(app.adminId);
      await page.locator("input[type=password]").first().fill(app.adminPassword);
      await page.locator("form button[type=submit]").first().click();
      await page.waitForURL(/\/password-change/, { timeout: 30_000 });
      await waitShell(page);
      await openDrawer(page);
      expect(await page.locator(".app-sidebar .sidebar-utility").count()).toBe(1);
      expect(await page.evaluate(CONTROL_COUNTS)).toEqual({ logout: 1, password: 1 });
    } finally {
      await context.close();
    }
  }, 90_000);

  for (const v of ALL_VIEWS) {
    test(`topbar height equals --topbar-h on every tested route @ ${v.w}x${v.h}`, async () => {
      const { context, page } = await pageFor(v);
      try {
        for (const route of TOPBAR_ROUTES) {
          await visit(page, app, route);
          await waitShell(page);
          const token = await tokenPx(page, "--topbar-h");
          const h = await page.evaluate(() => document.querySelector(".topbar")!.getBoundingClientRect().height);
          // 1px tolerance; the token is 3.9rem at 880px and below, so a wrapped second row would fail this
          expect(Math.abs(h - token), `${route}: topbar ${h}px vs token ${token}px`).toBeLessThanOrEqual(1);
          expect(token).toBeGreaterThan(60);
        }
      } finally {
        await context.close();
      }
    }, 90_000);
  }

  for (const v of PHONE_VIEWS) {
    test(`phone topbar holds only the menu toggle, back link and actions (bell for the analyst) @ ${v.w}`, async () => {
      const { context, page } = await pageFor(v);
      try {
        for (const route of TOPBAR_ROUTES) {
          await visit(page, app, route);
          await waitShell(page);
          const shape = await page.evaluate(() => {
            const bar = document.querySelector(".topbar")!;
            const kids = [...bar.children].map((c) => (c.matches(".topbar-icon-btn") ? "toggle" : c.matches(".back-link") ? "back" : c.matches(".topbar-actions") ? "actions" : `other:${c.tagName.toLowerCase()}.${c.className}`));
            const actions = bar.querySelector(".topbar-actions");
            return { kids, actionCount: actions ? actions.children.length : 0, actionHasBell: !!actions?.querySelector(".lucide-bell") };
          });
          expect(shape.kids.filter((k) => k.startsWith("other:")), route).toEqual([]);
          expect(shape.kids).toContain("toggle");
          expect(shape.actionCount, route).toBe(1);
          expect(shape.actionHasBell, route).toBe(true);
        }
      } finally {
        await context.close();
      }
    }, 90_000);
  }

  test("the admin phone topbar has no actions at all @ 390", async () => {
    const { context, page } = await pageFor({ w: 390, h: 844 }, "admin");
    try {
      await visit(page, app, "/admin/connected-apps");
      await waitShell(page);
      const n = await page.evaluate(() => document.querySelector(".topbar-actions")?.children.length ?? 0);
      expect(n).toBe(0);
    } finally {
      await context.close();
    }
  }, 90_000);

  for (const v of [...PHONE_VIEWS, { w: 700, h: 900 }, { w: 844, h: 390 }]) {
    test(`no sticky element rides above the topbar, none is covered, and sticky chrome stays small @ ${v.w}x${v.h}`, async () => {
      const { context, page } = await pageFor(v);
      const problems: string[] = [];
      let stickySeen = 0;
      try {
        for (const route of STICKY_ROUTES) {
          await visit(page, app, route);
          await waitShell(page);
          // scroll a little so sticky elements are actually pinned, not resting in flow
          await page.evaluate(() => window.scrollTo(0, Math.min(400, document.documentElement.scrollHeight)));
          await settle(page);
          const r = await page.evaluate(() => {
            const bar = document.querySelector(".topbar") as HTMLElement;
            const barBottom = bar.getBoundingClientRect().bottom;
            const label = (el: Element) => `${el.tagName.toLowerCase()}${typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\s+/).join(".") : ""}`;
            const stuck = [...document.querySelectorAll<HTMLElement>("body *")].filter((el) => {
              if (el === bar || bar.contains(el)) return false;
              const cs = getComputedStyle(el);
              if (cs.position !== "sticky") return false;
              const rc = el.getBoundingClientRect();
              return rc.width > 0 && rc.height > 0;
            });
            const above: string[] = [];
            const covered: string[] = [];
            let chrome = bar.getBoundingClientRect().height;
            {
              const b = bar.getBoundingClientRect();
              const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
              if (hit && hit !== bar && !bar.contains(hit)) covered.push(`topbar covered by ${label(hit)}`);
            }
            for (const el of stuck) {
              const rc = el.getBoundingClientRect();
              if (rc.top < barBottom - 1 && rc.bottom > 0) above.push(`${label(el)} top=${Math.round(rc.top)} < topbar bottom ${Math.round(barBottom)}`);
              // only elements pinned to the top edge add permanent chrome
              if (rc.top <= barBottom + 1 && rc.bottom > 0) chrome += rc.height;
              const cx = rc.left + rc.width / 2;
              const cy = rc.top + rc.height / 2;
              if (cx >= 0 && cy >= 0 && cx < innerWidth && cy < innerHeight) {
                const hit = document.elementFromPoint(cx, cy);
                if (hit && hit !== el && !el.contains(hit)) covered.push(`${label(el)} covered by ${label(hit)}`);
              }
            }
            return { above, covered, chrome, vh: innerHeight, vw: innerWidth, count: stuck.length };
          });
          stickySeen += r.count;
          problems.push(...r.above.map((m) => `${route}: ${m}`), ...r.covered.map((m) => `${route}: ${m}`));
          const cap = r.vw > r.vh ? 0.25 : 0.2;
          if (r.chrome > r.vh * cap) problems.push(`${route}: sticky chrome ${Math.round(r.chrome)}px > ${cap * 100}% of ${r.vh}px`);
        }
      } finally {
        await context.close();
      }
      expect(problems).toEqual([]);
      // Note: at phone widths no sticky element other than the topbar exists on the swept routes today
      // (the compact stage stepper is static), so the loop above is a regression guard; the topbar's own
      // checks (not covered, chrome share) are the assertions that bite now.
      expect(stickySeen).toBeGreaterThanOrEqual(0);
    }, 120_000);
  }

  const DUP_VIEWS: Array<{ w: number; h: number; desktop?: boolean }> = [...ALL_VIEWS, { w: 1280, h: 800, desktop: true }];
  for (const v of DUP_VIEWS) {
    test(`exactly one log out and one change-password control, no duplicate ids @ ${v.w}x${v.h}${v.desktop ? " desktop" : ""}`, async () => {
      const context = v.desktop
        ? await browser.newContext({ viewport: { width: v.w, height: v.h }, locale: "ko-KR", storageState })
        : (await pageFor(v)).context;
      const page = await context.newPage();
      try {
        await visit(page, app, "/deals");
        await waitShell(page);
        expect(await page.evaluate(CONTROL_COUNTS)).toEqual({ logout: 1, password: 1 });
        const dupes = await page.evaluate(() => {
          const seen = new Map<string, number>();
          for (const el of document.querySelectorAll("[id]")) seen.set(el.id, (seen.get(el.id) ?? 0) + 1);
          return [...seen].filter(([, n]) => n > 1).map(([id]) => id);
        });
        expect(dupes).toEqual([]);

        const phone = !v.desktop && v.w <= 640;
        if (phone) {
          // closed: the whole drawer, and so the utility controls, is inert
          const closed = await page.evaluate(() => {
            const side = document.querySelector(".app-sidebar") as HTMLElement;
            return { inert: side.inert, utilityInert: !!side.querySelector(".sidebar-utility")?.closest("[inert]") };
          });
          expect(closed).toEqual({ inert: true, utilityInert: true });
          await openDrawer(page);
          const open = await page.evaluate(() => {
            const side = document.querySelector(".app-sidebar") as HTMLElement;
            const util = side.querySelector(".sidebar-utility") as HTMLElement;
            const buttons = [...util.querySelectorAll<HTMLElement>("button")];
            return {
              inert: !!util.closest("[inert]"),
              visibility: getComputedStyle(util).visibility,
              reachable: buttons.every((b) => b.checkVisibility({ checkVisibilityCSS: true } as never) && !b.closest("[inert]")),
              buttons: buttons.length,
            };
          });
          expect(open.inert).toBe(false);
          expect(open.visibility).toBe("visible");
          expect(open.reachable).toBe(true);
          expect(open.buttons).toBeGreaterThanOrEqual(4);
          expect(await page.evaluate(CONTROL_COUNTS)).toEqual({ logout: 1, password: 1 });
        } else {
          // above the phone breakpoint the controls stay in the topbar, which is never inert
          const inTopbar = await page.evaluate(() => ({
            logout: !!document.querySelector(".topbar .lucide-log-out"),
            inert: !!document.querySelector(".topbar")?.closest("[inert]"),
            drawerUtility: document.querySelectorAll(".app-sidebar .sidebar-utility").length,
          }));
          expect(inTopbar).toEqual({ logout: true, inert: false, drawerUtility: 0 });
        }
      } finally {
        await context.close();
      }
    }, 90_000);
  }

  for (const who of ["analyst", "admin"] as const) {
    test(`drawer utility labels are visible as ${who} @ 390`, async () => {
      const { context, page } = await pageFor({ w: 390, h: 844 }, who);
      try {
        await visit(page, app, who === "admin" ? "/admin/connected-apps" : "/deals");
        await waitShell(page);
        await openDrawer(page);
        await settle(page);
        const r = await page.evaluate(() => {
          const util = document.querySelector(".app-sidebar .sidebar-utility") as HTMLElement | null;
          if (!util) return null;
          const visibleText = (el: Element | null) => {
            if (!el) return "";
            const h = el as HTMLElement;
            return getComputedStyle(h).display !== "none" && h.checkVisibility() ? h.innerText.trim() : "";
          };
          const buttons = [...util.querySelectorAll<HTMLElement>("button")];
          const side = document.querySelector(".app-sidebar") as HTMLElement;
          return {
            userId: visibleText(util.querySelector(".topbar-user")),
            labels: buttons.map((b) => visibleText(b)),
            hasFooter: !!side.querySelector(".sidebar-footer"),
            isLastChild: side.lastElementChild === util,
            beforeFooter: util.nextElementSibling?.classList.contains("sidebar-footer") ?? false,
          };
        });
        expect(r).not.toBeNull();
        expect(r!.userId.length, "user id").toBeGreaterThan(0);
        // language, theme, change password, log out: every control shows a non-empty visible label
        expect(r!.labels.length).toBeGreaterThanOrEqual(4);
        expect(r!.labels.filter((l) => l.length === 0), "controls without a visible label").toEqual([]);
        if (who === "admin") {
          expect(r!.hasFooter).toBe(false);
          expect(r!.isLastChild).toBe(true);
        } else {
          expect(r!.beforeFooter).toBe(true);
        }
      } finally {
        await context.close();
      }
    }, 90_000);
  }

  test("tapping change password in the drawer opens /password-change and closes the drawer @ 390", async () => {
    const { context, page } = await pageFor({ w: 390, h: 844 });
    try {
      await visit(page, app, "/deals");
      await waitShell(page);
      await openDrawer(page);
      await page.locator(".app-sidebar .sidebar-utility button:has(.lucide-key-round)").tap();
      await page.waitForURL(/\/password-change/, { timeout: 15_000 });
      await waitDrawerClosed(page);
    } finally {
      await context.close();
    }
  }, 90_000);

  test("Escape closes only the open language menu; a second Escape closes the drawer @ 390", async () => {
    const { context, page } = await pageFor({ w: 390, h: 844 });
    try {
      await visit(page, app, "/deals");
      await waitShell(page);
      await openDrawer(page);
      await page.locator(".app-sidebar .sidebar-utility .locale-switcher > button").tap();
      await page.waitForSelector(".app-sidebar [role=menu]");
      await page.keyboard.press("Escape");
      await page.waitForSelector(".app-sidebar [role=menu]", { state: "detached" });
      expect(await page.evaluate(() => document.querySelector(".app-shell")?.getAttribute("data-sidebar-state"))).toBe("open");
      await page.keyboard.press("Escape");
      await waitDrawerClosed(page);
    } finally {
      await context.close();
    }
  }, 90_000);

  test("a very long back-link label ellipsizes: one row at the token height, no horizontal growth @ 700x900", async () => {
    const { context, page } = await pageFor({ w: 700, h: 900 });
    try {
      await visit(page, app, `/projects/${P}/dd`);
      await waitShell(page);
      const before = await page.evaluate(() => document.documentElement.scrollWidth);
      await page.evaluate(() => {
        // test-only DOM edit: stands in for a long translated label
        document.querySelector(".back-link-label")!.textContent = "가".repeat(120);
      });
      await settle(page);
      const token = await tokenPx(page, "--topbar-h");
      const r = await page.evaluate(() => {
        const label = document.querySelector(".back-link-label") as HTMLElement;
        return {
          barHeight: document.querySelector(".topbar")!.getBoundingClientRect().height,
          textOverflow: getComputedStyle(label).textOverflow,
          scrollWidth: document.documentElement.scrollWidth,
          iw: window.innerWidth,
          clipped: label.scrollWidth > label.clientWidth,
        };
      });
      expect(Math.abs(r.barHeight - token), `topbar ${r.barHeight}px vs token ${token}px`).toBeLessThanOrEqual(1);
      expect(r.textOverflow).toBe("ellipsis");
      expect(r.clipped).toBe(true);
      expect(r.scrollWidth).toBe(r.iw);
      expect(r.scrollWidth).toBeLessThanOrEqual(before);
    } finally {
      await context.close();
    }
  }, 90_000);

  // Last on purpose: it ends the session it uses, so it signs in again in its own context.
  test("tapping log out in the drawer ends on /login and the session is gone @ 390", async () => {
    const context = await browser.newContext({ ...phoneContextOptions({ width: 390, height: 844 }), locale: "ko-KR" });
    const page = await context.newPage();
    try {
      await page.goto(`${app.baseUrl}/login`);
      await page.locator("#userId, input[name=userId], input[autocomplete=username]").first().fill(app.analystId);
      await page.locator("input[type=password]").first().fill(analystPassword);
      await page.locator("form button[type=submit]").first().click();
      await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30_000 });
      await visit(page, app, "/deals");
      await waitShell(page);
      expect((await page.request.get(`${app.baseUrl}/api/auth/me`)).status()).toBe(200);
      await openDrawer(page);
      await page.locator(".app-sidebar .sidebar-utility button:has(.lucide-log-out)").tap();
      await page.waitForURL(/\/login/, { timeout: 15_000 });
      expect((await page.request.get(`${app.baseUrl}/api/auth/me`)).status()).toBe(401);
    } finally {
      await context.close();
    }
  }, 90_000);
});

// ── PR-3 (design 4.4 and 4.5, DEC-20261210-03): 16px controls and 44px touch targets ──────────────────

const TOUCH_ROUTES = [
  "/deals",
  "/inbox",
  "/agents",
  "/brownfield",
  `/projects/${P}`,
  `/projects/${P}/dd`,
  `/projects/${P}/wacc`,
  `/projects/${P}/partnership`,
  `/projects/${P}/milestones`,
  `/deals/${BROWNFIELD.opportunityId}/s7`,
  "/glossary",
  "/wiki",
];
/** The shared classes the 44px block lists. */
const TOUCH_CLASSES = [".btn-primary", ".btn-ghost", ".btn-danger", ".control-chip", ".handoff-cta", ".library-tab", ".tab", ".stage-tab", ".cell-reason-toggle", ".back-link", ".theme-toggle-compact", ".topbar-logout", ".topbar-icon-btn"];
const MIN_TOUCH = 43.5;

interface TouchRouteData {
  route: string;
  smallInputs: string[];
  shortControls: string[];
  checkboxes: Array<{ label: string; labelHeight: number | null; labelWidth: number | null }>;
  overflow: number;
  controlCount: number;
}

/** One pass over a route: everything the PR-3 assertions need, measured from computed styles and rects. */
async function measureTouch(page: Page, route: string): Promise<TouchRouteData> {
  await visit(page, app, route);
  await waitShell(page);
  await settle(page);
  const r = await page.evaluate(
    ([classes, min]) => {
      const label = (el: Element) => `${el.tagName.toLowerCase()}${typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\s+/).slice(0, 3).join(".") : ""}${el.getAttribute("type") ? `[type=${el.getAttribute("type")}]` : ""}`;
      const visible = (el: Element) => {
        const h = el as HTMLElement;
        const rc = h.getBoundingClientRect();
        return rc.width > 0 && rc.height > 0 && h.checkVisibility({ checkVisibilityCSS: true } as never) && !h.closest("[inert]");
      };
      const NON_TEXT = ["checkbox", "radio", "range", "file", "color", "submit", "button", "reset", "hidden", "image"];
      const smallInputs = [...document.querySelectorAll<HTMLElement>("input, select, textarea")]
        .filter((el) => !NON_TEXT.includes((el.getAttribute("type") ?? "text").toLowerCase()) && visible(el))
        .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
        .map((el) => `${label(el)} ${getComputedStyle(el).fontSize}`);
      const controls = [...document.querySelectorAll<HTMLElement>((classes as string[]).join(","))].filter(visible);
      const shortControls = controls
        .filter((el) => {
          const rc = el.getBoundingClientRect();
          const iconOnly = (el.innerText ?? "").trim() === "";
          return rc.height < (min as number) || (iconOnly && rc.width < (min as number));
        })
        .map((el) => `${label(el)} ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`);
      const checkboxes = [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"], input[type="radio"]')]
        .filter(visible)
        .map((el) => {
          const lab = el.closest("label");
          return { label: label(el), labelHeight: lab ? lab.getBoundingClientRect().height : null, labelWidth: lab ? lab.getBoundingClientRect().width : null };
        });
      return {
        smallInputs,
        shortControls,
        checkboxes,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        controlCount: controls.length,
      };
    },
    [TOUCH_CLASSES, MIN_TOUCH] as [string[], number],
  );
  return { route, ...r };
}

const touchCache = new Map<string, Promise<TouchRouteData[]>>();
/** Measured once per viewport and shared by the assertions below (36 page visits instead of 108). */
function touchData(v: { w: number; h: number }): Promise<TouchRouteData[]> {
  const key = `${v.w}x${v.h}`;
  if (!touchCache.has(key)) {
    touchCache.set(
      key,
      (async () => {
        const { context, page } = await pageFor(v);
        try {
          // the milestone checkbox only renders for an existing row: create one through the API as the analyst
          const res = await context.request.post(`${app.baseUrl}/api/projects/${P}/milestones`, { data: { title: "Touch target check", category: "custom", due_date: "2027-01-31" } });
          void res;
          const out: TouchRouteData[] = [];
          for (const route of TOUCH_ROUTES) out.push(await measureTouch(page, route));
          return out;
        } finally {
          await context.close();
        }
      })(),
    );
  }
  return touchCache.get(key)!;
}

describe.skipIf(!browserAvailable())("mobile phone UI (PR-3) under a phone context", () => {
  for (const v of PHONE_VIEWS) {
    test(`text-like inputs, selects and textareas are at least 16px @ ${v.w}x${v.h}`, async () => {
      const data = await touchData(v);
      const offenders = data.filter((d) => d.smallInputs.length > 0).map((d) => `${d.route}: ${d.smallInputs.join("; ")}`);
      expect(offenders).toEqual([]);
    }, 400_000);

    test(`listed controls are at least 43.5px tall (icon-only also wide) @ ${v.w}x${v.h}`, async () => {
      const data = await touchData(v);
      const offenders = data.filter((d) => d.shortControls.length > 0).map((d) => `${d.route}: ${d.shortControls.slice(0, 6).join("; ")} (${d.controlCount} listed controls visible)`);
      expect(offenders).toEqual([]);
    }, 400_000);

    test(`checkbox and radio label rows are at least 43.5px tall @ ${v.w}x${v.h}`, async () => {
      const data = await touchData(v);
      const offenders = data.flatMap((d) => d.checkboxes.filter((c) => c.labelHeight === null || c.labelHeight < MIN_TOUCH).map((c) => `${d.route}: ${c.label} label=${c.labelHeight === null ? "none" : Math.round(c.labelHeight) + "px"}`));
      expect(offenders).toEqual([]);
    }, 400_000);

    test(`no horizontal overflow on the sampled routes @ ${v.w}x${v.h}`, async () => {
      const data = await touchData(v);
      expect(data.filter((d) => d.overflow > 1).map((d) => `${d.route} (+${d.overflow}px)`)).toEqual([]);
    }, 400_000);
  }

  test("the milestone done checkbox sits inside a label @ 390", async () => {
    const data = await touchData({ w: 390, h: 844 });
    const m = data.find((d) => d.route.endsWith("/milestones"))!;
    // the row is created by touchData; without a visible checkbox this cannot be judged
    expect(m.checkboxes.length, "no milestone checkbox rendered, so the label wrapper is unverified").toBeGreaterThan(0);
    expect(m.checkboxes.every((c) => c.labelHeight !== null && c.labelHeight >= MIN_TOUCH && c.labelWidth !== null && c.labelWidth >= MIN_TOUCH)).toBe(true);
  }, 400_000);

  test("the open drawer's nav links, theme toggle and log out are at least 43.5px tall @ 390", async () => {
    const { context, page } = await pageFor({ w: 390, h: 844 });
    try {
      await visit(page, app, "/deals");
      await waitShell(page);
      await openDrawer(page);
      await settle(page);
      const short = await page.evaluate((min) => {
        return [...document.querySelectorAll<HTMLElement>(".app-sidebar .side-nav-link, .app-sidebar .theme-toggle-compact, .app-sidebar .topbar-logout, .app-sidebar .locale-switcher > button")]
          .filter((el) => el.getBoundingClientRect().height > 0)
          .filter((el) => el.getBoundingClientRect().height < min)
          .map((el) => `${el.className} ${Math.round(el.getBoundingClientRect().height)}px`);
      }, MIN_TOUCH);
      expect(short).toEqual([]);
    } finally {
      await context.close();
    }
  }, 90_000);

  test("fine pointers keep the dense sizes: a 1280x800 non-touch desktop is unchanged", async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "ko-KR", storageState });
    const page = await context.newPage();
    try {
      let sawInput = false;
      let sawGhost = false;
      for (const route of TOUCH_ROUTES) {
        await visit(page, app, route);
        const r = await page.evaluate(() => {
          const input = document.querySelector<HTMLElement>(".sizing-new-input, .sizing-new-input-sm, .form-input");
          const ghost = document.querySelector<HTMLElement>(".btn-ghost");
          return {
            input: input ? parseFloat(getComputedStyle(input).fontSize) : null,
            ghostMin: ghost ? getComputedStyle(ghost).minHeight : null,
          };
        });
        if (r.input !== null) { sawInput = true; expect(r.input, `${route} input font-size`).toBeLessThan(16); }
        if (r.ghostMin !== null) { sawGhost = true; expect(r.ghostMin, `${route} .btn-ghost min-height`).not.toBe("44px"); }
      }
      expect(sawInput, "no sized input found on the sampled routes").toBe(true);
      expect(sawGhost, "no .btn-ghost found on the sampled routes").toBe(true);
    } finally {
      await context.close();
    }
  }, 200_000);

  test("iPad 1024x768 touch: inputs are 16px but the 44px rule (880px and below) does not apply", async () => {
    const { context, page } = await pageFor({ w: 1024, h: 768 });
    const desktop = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "ko-KR", storageState });
    const dpage = await desktop.newPage();
    try {
      let checkedInput = false;
      let checkedGhost = false;
      for (const route of TOUCH_ROUTES) {
        await visit(page, app, route);
        await visit(dpage, app, route);
        const read = (p: Page) =>
          p.evaluate(() => {
            const input = document.querySelector<HTMLElement>(".sizing-new-input, .sizing-new-input-sm, .form-input, input[type=text], input:not([type])");
            const ghost = document.querySelector<HTMLElement>(".btn-ghost");
            return {
              coarse: matchMedia("(pointer: coarse)").matches,
              input: input && input.getBoundingClientRect().width > 0 ? parseFloat(getComputedStyle(input).fontSize) : null,
              ghostMin: ghost ? getComputedStyle(ghost).minHeight : null,
            };
          });
        const ipad = await read(page);
        const desk = await read(dpage);
        expect(ipad.coarse).toBe(true);
        if (ipad.input !== null) { checkedInput = true; expect(ipad.input, `${route} iPad input font-size`).toBeGreaterThanOrEqual(16); }
        if (ipad.ghostMin !== null && desk.ghostMin !== null) { checkedGhost = true; expect(ipad.ghostMin, `${route} iPad .btn-ghost min-height`).toBe(desk.ghostMin); }
      }
      expect(checkedInput, "no text input on the sampled routes").toBe(true);
      expect(checkedGhost, "no .btn-ghost on the sampled routes").toBe(true);
    } finally {
      await context.close();
      await desktop.close();
    }
  }, 300_000);
});
