/**
 * Workspace action icons — browser verification (visual-usability design
 * §Workspace action icons). Real Chromium via Playwright over an in-process synthetic
 * gateway (mkdtemp fixtures, fake Hermes echo for the voice-dispatched turn). Fixtures
 * only — no live data. Skips (does not fail) without a Chromium/Chrome binary.
 *
 * Proven here:
 *   - one LOCAL outline pictogram set (svg.ws-icon: 24px grid, stroke 2, currentColor,
 *     fill none, aria-hidden + not focusable) replaces the old text glyphs for Attach
 *     (paperclip), Voice conversation (waveform), Theme (sun/moon) and Sign out; icon
 *     contrast ≥ 3:1 in both themes; visible text in every accessible name;
 *   - Attach files is a native labeled button one activation from the file picker;
 *   - Voice conversation: existing enable workflow (account settings), waveform + visible
 *     localized label when available, auto-send disclosure visible before activation and
 *     linked with aria-describedby, stable accessible name + aria-pressed state, visible
 *     localized listening/thinking/speaking status, and automatic submission of a final
 *     recognized utterance into a test conversation;
 *   - Theme: visible localized text + sun/moon reflecting the theme, stable name
 *     "Theme", aria-pressed (pressed = dark) kept in sync with the topbar toggle and the
 *     settings dialog; Sign out: visible localized text, accessible name = visible text,
 *     signing out with a test account ends that session;
 *   - all supported UI locales: localized names and state in the accessibility tree;
 *   - 375 px + 140% text (and 1280 + 140%) in both themes, EN + KO: Voice conversation,
 *     Theme and Sign out labels visible and unclipped, independent touch targets, no
 *     horizontal overflow, keyboard focus rings, touch activation.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createServer, createState } from "../../services/co-workspace/src/server";
import { makeT } from "../../services/co-workspace/web/i18n.js";
import type { GatewayState } from "../../services/co-workspace/src/state";

let chromium: (typeof import("playwright"))["chromium"] | null = null;
let browserLaunchOpts: Record<string, unknown> | null = null;
try {
  chromium = ((await import("playwright")) as typeof import("playwright")).chromium;
  const candidates: Array<Record<string, unknown>> = [{}, { channel: "chrome" }];
  if (process.env.CHROME_PATH) candidates.unshift({ executablePath: process.env.CHROME_PATH });
  for (const executablePath of [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ]) {
    if (existsSync(executablePath)) candidates.push({ executablePath });
  }
  for (const opts of candidates) {
    try {
      const probe = await chromium.launch(opts);
      await probe.close();
      browserLaunchOpts = opts;
      break;
    } catch {
      /* try next browser option */
    }
  }
  if (!browserLaunchOpts) chromium = null;
} catch {
  chromium = null;
}

const TEAM_ID = "icons-team";
const TEAM_NAME = "Icons Team";
let root = "";
let state: GatewayState | null = null;
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = "";

beforeAll(async () => {
  if (!chromium) return;
  root = mkdtempSync(join(tmpdir(), "gw-action-icons-"));
  const dataDir = join(root, "data");
  const workspaceDir = join(root, "ws");
  const seedHome = join(root, "seed");
  const binDir = join(root, "bin");
  mkdirSync(workspaceDir, { recursive: true });
  mkdirSync(seedHome, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  const fakeHermes = join(binDir, "fake-hermes.ts");
  writeFileSync(
    fakeHermes,
    `const input = await Bun.stdin.text();
const marker = input.lastIndexOf("---");
const message = marker >= 0 ? input.slice(marker + 3).trim() : input.slice(0, 40);
console.log(JSON.stringify({ type: "system", subtype: "init", model: "fake", session_id: "sess-icons", timestamp: 1 }));
console.log(JSON.stringify({ type: "text", text: "echo: " + message, timestamp: 2 }));
console.log(JSON.stringify({ type: "result", session_id: "sess-icons", exit_code: 0, text: "echo: " + message, tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
`,
  );
  chmodSync(fakeHermes, 0o755);
  state = createState(
    loadConfig({
      CO_WORKSPACE_HOST: "127.0.0.1",
      CO_WORKSPACE_PORT: "0",
      CO_WORKSPACE_DATA_DIR: dataDir,
      CO_WORKSPACE_WORKSPACE_DIR: workspaceDir,
      CO_WORKSPACE_VARIANTS: "co-architect",
      CO_WORKSPACE_LOGIN_REQUIRED: "true",
      CO_WORKSPACE_CSRF_REQUIRED: "true",
      CO_WORKSPACE_WEB_UI: "modular",
      CO_WORKSPACE_TENANT_MAX_TURNS: "100",
      CO_WORKSPACE_TENANT_MAX_TOKENS: "200000",
      CO_WORKSPACE_PRINCIPAL_MAX_TOKENS: "400000",
      HERMES_BIN: fakeHermes,
      HERMES_BIN_PREFIX: "bun",
      CO_WORKSPACE_HERMES_SEED_HOME: seedHome,
    }),
  );
  const user = state.users.createUser({ email: "icons-user@icons.test", name: "Icons User", password: "icons-password-1", role: "user" })!;
  const folder = join(dataDir, "storage", user.principal, TEAM_ID);
  mkdirSync(join(folder, "project"), { recursive: true });
  mkdirSync(join(folder, "hermes-home"), { recursive: true });
  state.registry.upsert({
    tenantId: TEAM_ID,
    variant: "co-architect",
    status: "ready",
    createdAt: new Date().toISOString(),
    projectDir: join(folder, "project"),
    hermesHome: join(folder, "hermes-home"),
    sessions: 0,
    inputTokens: 0,
    outputTokens: 0,
    ownerPrincipal: user.principal,
    name: TEAM_NAME,
  });
  server = createServer(state);
  baseUrl = `http://127.0.0.1:${server.port}`;
});

afterAll(() => {
  server?.stop(true);
  if (state) {
    for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) {
      try {
        (store as { close?: () => void }).close?.();
      } catch {
        /* best effort */
      }
    }
  }
  if (root) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

// ── colour contrast (WCAG 2.x) ────────────────────────────────────────────────
function parseColor(input: string): [number, number, number, number] | null {
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/i.exec(String(input ?? "").trim());
  if (!m) return null;
  return [parseFloat(m[1]!), parseFloat(m[2]!), parseFloat(m[3]!), m[4] !== undefined ? parseFloat(m[4]) : 1];
}
function contrastRatio(a: string, b: string): number {
  const ca = parseColor(a);
  const cb = parseColor(b);
  if (!ca || !cb) return 0;
  const lum = (c: [number, number, number]) => {
    const ch = c.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
  };
  const la = lum([ca[0], ca[1], ca[2]]);
  const lb = lum([cb[0], cb[1], cb[2]]);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

interface FreshOpts {
  locale?: "en" | "ko" | "ja" | "es";
  theme?: "dark" | "light" | "system";
  colorScheme?: "light" | "dark";
  textSize?: "100" | "140";
  voiceEnabled?: boolean;
  hasTouch?: boolean;
  speechStub?: boolean;
  /** Emit the stub's final transcript (default true). Disable for scenarios that only need
   *  a deterministic recognizer without an auto-submitted turn. */
  speechStubFinal?: boolean;
}

async function loginCookie(): Promise<string> {
  if (state) (state as unknown as { loginLimiter?: { reset?: () => void } }).loginLimiter?.reset?.();
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-requested-with": "co-workspace" },
    body: JSON.stringify({ loginId: "icons-user", password: "icons-password-1" }),
    redirect: "manual",
  });
  expect(res.status).toBe(200);
  return (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

async function freshPage(viewport: { width: number; height: number }, opts: FreshOpts = {}) {
  const cookie = await loginCookie();
  const browser = await chromium!.launch(browserLaunchOpts!);
  const ctx = await browser.newContext({
    viewport,
    locale: opts.locale === "ko" ? "ko-KR" : opts.locale === "ja" ? "ja-JP" : opts.locale === "es" ? "es-ES" : "en-US",
    hasTouch: opts.hasTouch === true,
    colorScheme: opts.colorScheme ?? "light",
  });
  await ctx.addInitScript(
    (o: { locale: string; theme: string; textSize: string; voice: string; speechStub: boolean; speechStubFinal: boolean }) => {
      try {
        localStorage.setItem("gw-locale", o.locale);
        localStorage.setItem("gwa.theme", o.theme);
        localStorage.setItem("gwa.text-size", o.textSize);
        if (o.voice) localStorage.setItem("gw-voice-enabled", "1");
      } catch {
        /* storage unavailable */
      }
      if (o.speechStub) {
        const w = window as unknown as Record<string, unknown>;
        w.SpeechRecognition = class {
          onresult: ((e: unknown) => void) | null = null;
          onend: (() => void) | null = null;
          onerror: ((e: unknown) => void) | null = null;
          lang = "";
          interimResults = false;
          continuous = false;
          start() {
            const n = ((w.__recStarts as number) || 0) + 1;
            w.__recStarts = n;
            if (n === 1 && o.speechStubFinal) {
              setTimeout(() => {
                const result: unknown[] & { isFinal?: boolean } = [{ transcript: "voice icon check" }];
                result.isFinal = true;
                this.onresult?.({ results: [result] });
              }, 20);
            }
          }
          stop() {}
        };
        w.SpeechSynthesisUtterance = class {
          text: string;
          lang = "";
          onend: (() => void) | null = null;
          onerror: (() => void) | null = null;
          constructor(text: string) {
            this.text = text;
          }
        };
        const synth = {
          speak(u: { text: string; onend?: () => void }) {
            ((w.__spoken as string[]) ||= []).push(u.text);
            setTimeout(() => u.onend?.(), 10);
          },
          cancel() {
            w.__cancelled = ((w.__cancelled as number) || 0) + 1;
          },
          resume() {},
        };
        Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
      }
    },
    { locale: opts.locale ?? "en", theme: opts.theme ?? "dark", textSize: opts.textSize ?? "100", voice: opts.voiceEnabled ? "1" : "", speechStub: opts.speechStub === true, speechStubFinal: opts.speechStubFinal !== false },
  );
  await ctx.addCookies([{ name: "gw_session", value: cookie.slice("gw_session=".length), domain: "127.0.0.1", path: "/" }]);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  return { browser, ctx, page, errors };
}

async function bootWorkspace(page: import("playwright").Page): Promise<void> {
  await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".ws-account-settings", { timeout: 15_000 });
  await page.waitForSelector(".ws-composer textarea", { timeout: 15_000 });
}

async function selectTeam(page: import("playwright").Page): Promise<void> {
  await page.locator(".ws-list li").filter({ hasText: TEAM_NAME }).locator("button.ws-row").click();
  await page.waitForFunction((n) => (document.querySelector(".ws-header .pname")?.textContent ?? "").includes(n as string), TEAM_NAME, { timeout: 15_000 });
  await page.waitForFunction(() => {
    const ta = document.querySelector(".ws-composer textarea") as HTMLTextAreaElement | null;
    return Boolean(ta && !ta.disabled);
  }, undefined, { timeout: 15_000 });
}

/** Keyboard Tab traversal: for each scoped control, whether focus reached it and whether
 * the focused control showed a visible focus indicator (box-shadow or outline). */
async function tabFocus(page: import("playwright").Page): Promise<Record<string, { ring: boolean } | undefined>> {
  const want: Record<string, string> = {
    attach: "ws-attach",
    voice: "ws-voice-orb",
    theme: "ws-theme-btn",
    account: "ws-account-settings",
    signOut: "ws-sign-out",
  };
  const found: Record<string, { ring: boolean } | undefined> = {};
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  for (let i = 0; i < 90; i++) {
    await page.keyboard.press("Tab");
    const info = (await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const ring = (cs.boxShadow && cs.boxShadow !== "none") || (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 1);
      const cls = typeof el.className === "string" ? el.className : "";
      return { cls, id: el.id || "", ring };
    })) as { cls: string; id: string; ring: boolean } | null;
    if (!info) continue;
    for (const [k, cls] of Object.entries(want)) {
      if (!found[k] && (info.cls.split(/\s+/).includes(cls) || info.id === cls)) found[k] = { ring: Boolean(info.ring) };
    }
    if (Object.keys(want).every((k) => found[k])) break;
  }
  return found;
}

const maybe = test.skipIf(!chromium);

describe("workspace action icons — browser verification (real Chromium; skips without a browser)", () => {
  maybe(
    "one local outline icon set (aria-hidden, currentColor) replaces the text glyphs; icon contrast ≥ 3:1 in both themes",
    async () => {
      for (const theme of ["dark", "light"] as const) {
        const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, { theme, voiceEnabled: true });
        try {
          await bootWorkspace(page);
          const info = await page.evaluate(() => {
            const bgOf = (node: Element | null): string => {
              let n = node;
              while (n && n.nodeType === 1) {
                const bg = getComputedStyle(n).backgroundColor;
                if (bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") return bg;
                n = n.parentElement;
              }
              return getComputedStyle(document.body).backgroundColor;
            };
            const svgInfo = (sel: string) => {
              const btn = document.querySelector(sel) as HTMLElement | null;
              if (!btn) return null;
              const svg = btn.querySelector("svg");
              if (!svg) return null;
              return {
                btnText: (btn.textContent ?? "").trim(),
                color: getComputedStyle(btn).color,
                bg: bgOf(btn),
                cls: svg.getAttribute("class"),
                viewBox: svg.getAttribute("viewBox"),
                fill: svg.getAttribute("fill"),
                stroke: svg.getAttribute("stroke"),
                strokeWidth: svg.getAttribute("stroke-width"),
                linecap: svg.getAttribute("stroke-linecap"),
                linejoin: svg.getAttribute("stroke-linejoin"),
                ariaHidden: svg.getAttribute("aria-hidden"),
                focusable: svg.getAttribute("focusable"),
                paths: [...svg.querySelectorAll("path")].map((p) => p.getAttribute("d") ?? ""),
              };
            };
            return {
              attach: svgInfo("button.ws-attach"),
              voice: svgInfo(".ws-voice-orb"),
              theme: svgInfo(".ws-theme-btn"),
              signOut: svgInfo(".ws-sign-out"),
              topbarText: document.querySelector(".ws-topbar")?.textContent ?? "",
              sidebarText: document.querySelector(".ws-sidebar")?.textContent ?? "",
              themeAttr: document.documentElement.dataset.theme,
            };
          });
          for (const key of ["attach", "voice", "theme", "signOut"] as const) {
            const sv = info[key];
            expect(sv, key).not.toBeNull();
            expect(sv!.cls).toBe("ws-icon");
            expect(sv!.viewBox).toBe("0 0 24 24");
            expect(sv!.fill).toBe("none");
            expect(sv!.stroke).toBe("currentColor");
            expect(sv!.strokeWidth).toBe("2");
            expect(sv!.linecap).toBe("round");
            expect(sv!.linejoin).toBe("round");
            expect(sv!.ariaHidden).toBe("true");
            expect(sv!.focusable).toBe("false");
            expect(sv!.paths.length).toBeGreaterThan(0);
            // currentColor icon → the contrast equals the button text colour on its surface.
            expect(contrastRatio(sv!.color, sv!.bg), `${key} icon contrast ${theme}`).toBeGreaterThanOrEqual(3);
          }
          expect(info.attach!.paths.join(" ")).toContain("M21.44 11.05"); // paperclip
          expect(info.attach!.btnText).toBe(""); // no text glyph — localized name lives on the button
          expect(info.voice!.paths).toContain("M11 4v16"); // waveform
          expect(info.voice!.btnText).toBe("Voice conversation"); // visible localized label
          expect(info.themeAttr).toBe(theme);
          expect(info.theme!.paths.join(" ")).toContain(theme === "dark" ? "M21 12.79" : "M12 8a4 4 0 1 0 0 8"); // moon / sun
          expect(info.theme!.btnText).toBe("Theme"); // visible localized text
          expect(info.signOut!.btnText).toBe("Sign out"); // visible localized text
          // old text glyphs are gone from the scoped chrome.
          for (const glyph of ["📎", "🎙", "◐", "⎋"]) {
            expect(info.topbarText.includes(glyph), `topbar ${glyph}`).toBe(false);
            expect(info.sidebarText.includes(glyph), `sidebar ${glyph}`).toBe(false);
          }
          expect(errors).toEqual([]);
        } finally {
          await browser.close();
        }
      }
    },
    40_000,
  );

  maybe(
    "Attach files: native labeled button one activation from the file picker",
    async () => {
      const { browser, page, errors } = await freshPage({ width: 1280, height: 800 });
      try {
        await bootWorkspace(page);
        await selectTeam(page);
        expect(await page.getByRole("button", { name: "Attach files", exact: true }).count()).toBe(1);
        expect(await page.locator("button.ws-attach").getAttribute("aria-label")).toBe("Attach files");
        expect(await page.locator("button.ws-attach").getAttribute("title")).toBe("Attach files (up to 5, 10 MB each)");
        // One activation opens the picker (the native file input stays hidden; the button
        // forwards the click directly to it).
        const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.locator("button.ws-attach").click()]);
        expect(chooser).toBeTruthy();
        await chooser.setFiles([]);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    },
    30_000,
  );

  maybe(
    "Voice conversation: enable workflow, waveform + visible label, auto-send disclosure, stable name + aria-pressed, status, auto-submitted final utterance",
    async () => {
      const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, { speechStub: true });
      try {
        await bootWorkspace(page);
        await selectTeam(page);
        // Existing availability workflow: hidden until enabled in account settings.
        expect(await page.locator(".ws-voice-orb.ws-hidden").count()).toBe(1);
        expect(await page.locator("#ws-voice-autosend-hint.ws-hidden").count()).toBe(1);
        await page.locator(".ws-account-settings").click();
        // Voice availability lives in the This browser scope (direct scope navigation:
        // the dialog opens on Account).
        await page.locator("#ws-scope-tab-browser").click();
        await page.waitForSelector("#ws-scope-panel-browser:not([hidden])", { timeout: 5_000 });
        await page.locator("#ws-ac-voice-toggle").click();
        await page.locator("#ws-ac-close").click();
        await page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null);
        await page.waitForSelector(".ws-voice-orb:not(.ws-hidden)", { timeout: 5_000 });

        // Waveform + visible localized label when available.
        const orb = page.locator(".ws-voice-orb");
        expect(await orb.locator("svg.ws-icon path[d='M11 4v16']").count()).toBe(1);
        expect(await orb.locator(".ws-voice-label").textContent()).toBe("Voice conversation");
        expect(await orb.locator(".ws-voice-label").isVisible()).toBe(true);
        // Before activation: localized auto-send description visible + associated, stable name.
        const hint = page.locator("#ws-voice-autosend-hint");
        expect(await hint.isVisible()).toBe(true);
        expect(await hint.textContent()).toBe("Voice conversation automatically sends recognized speech when you finish speaking.");
        expect(await orb.getAttribute("aria-describedby")).toBe("ws-voice-autosend-hint");
        expect(await orb.getAttribute("aria-label")).toBe("Voice conversation");
        expect(await orb.getAttribute("aria-pressed")).toBe("false");
        expect(await page.getByRole("button", { name: "Voice conversation", exact: true, pressed: false }).count()).toBe(1);

        // Activate: starts the spoken exchange — aria-pressed reflects the mode, the name
        // stays stable, and the localized status text is visible + an aria-live region.
        await orb.click();
        await page.waitForFunction(() => document.querySelector(".ws-voice-orb")?.getAttribute("aria-pressed") === "true", undefined, { timeout: 5_000 });
        expect(await orb.getAttribute("aria-label")).toBe("Voice conversation"); // stable name
        const status = page.locator(".ws-voice-status");
        await page.waitForFunction(() => (document.querySelector(".ws-voice-status")?.textContent ?? "").length > 0, undefined, { timeout: 5_000 });
        expect(await status.isVisible()).toBe(true);
        expect(await status.getAttribute("aria-live")).toBe("polite");
        expect(await page.getByRole("button", { name: "Voice conversation", exact: true, pressed: true }).count()).toBe(1);

        // The fake recognizer emits one final utterance ("voice icon check"): voice
        // conversation automatically submits it — no Send click.
        const deadline = Date.now() + 15_000;
        while ((state!.turns.list(TEAM_ID)?.length ?? 0) < 1) {
          if (Date.now() > deadline) throw new Error("voice utterance was never dispatched");
          await Bun.sleep(50);
        }
        expect(await page.evaluate(() => (window as unknown as { __recStarts: number }).__recStarts)).toBe(1);
        expect(await page.locator(".ws-msg.user").last().textContent()).toContain("voice icon check");
        await page.waitForFunction(() => [...document.querySelectorAll(".ws-msg.assistant")].some((n) => (n.textContent ?? "").includes("echo: voice icon check")), undefined, { timeout: 10_000 });
        // Mode remains active after the turn; the name is still the stable label.
        expect(await orb.getAttribute("aria-pressed")).toBe("true");
        expect(await orb.getAttribute("aria-label")).toBe("Voice conversation");
        // Deactivate: the control stops the exchange and exposes the idle state.
        await orb.click();
        await page.waitForFunction(() => document.querySelector(".ws-voice-orb")?.getAttribute("aria-pressed") === "false", undefined, { timeout: 5_000 });
        expect(await orb.getAttribute("aria-label")).toBe("Voice conversation");
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    },
    45_000,
  );

  maybe(
    "Theme + Sign out: visible localized text, sun/moon + aria-pressed state sync, sign-out ends the test session",
    async () => {
      const { browser, ctx, page, errors } = await freshPage({ width: 1280, height: 800 }, { theme: "light" });
      try {
        await bootWorkspace(page);
        const themeBtn = page.locator(".ws-theme-btn");
        const themePaths = () => themeBtn.locator("svg path").evaluateAll((ps) => ps.map((p) => p.getAttribute("d") ?? "").join(" "));
        // Light: visible localized label + sun, pressed=false.
        expect(await themeBtn.locator(".ws-theme-label").textContent()).toBe("Theme");
        expect(await themeBtn.getAttribute("aria-label")).toBe("Theme");
        expect(await themeBtn.getAttribute("aria-pressed")).toBe("false");
        expect(await themePaths()).toContain("M12 8a4 4 0 1 0 0 8");
        expect(await page.getByRole("button", { name: "Theme", exact: true, pressed: false }).count()).toBe(1);
        // Toggle → dark: pressed=true + moon (state cue not carried by colour alone).
        await themeBtn.click();
        await page.waitForFunction(() => document.querySelector(".ws-theme-btn")?.getAttribute("aria-pressed") === "true", undefined, { timeout: 5_000 });
        expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
        expect(await themePaths()).toContain("M21 12.79");
        expect(await page.getByRole("button", { name: "Theme", exact: true, pressed: true }).count()).toBe(1);
        // The settings dialog's theme select keeps the topbar control in sync.
        await page.locator(".ws-account-settings").click();
        await page.locator("#ws-scope-tab-browser").click(); // theme select lives in This browser scope
        await page.waitForSelector("#ws-scope-panel-browser:not([hidden])", { timeout: 5_000 });
        await page.selectOption("#ws-set-theme", "light");
        await page.waitForFunction(() => document.querySelector(".ws-theme-btn")?.getAttribute("aria-pressed") === "false", undefined, { timeout: 5_000 });
        expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("light");
        expect(await themePaths()).toContain("M12 8a4 4 0 1 0 0 8");
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null);

        // Sign out: visible localized text is the accessible name (logout pictogram is decorative).
        const signOut = page.locator(".ws-sign-out");
        expect((await signOut.locator("span").last().textContent())).toBe("Sign out");
        expect(await signOut.getAttribute("aria-label")).toBeNull(); // visible text is the name
        expect(await page.getByRole("button", { name: "Sign out", exact: true }).count()).toBe(1);
        expect(await signOut.locator("svg.ws-icon[aria-hidden='true']").count()).toBe(1);
        // Use a test account: confirming signs this session out.
        let confirmText = "";
        page.once("dialog", (d) => {
          confirmText = d.message();
          void d.accept();
        });
        await signOut.click();
        await page.waitForURL("**/login", { timeout: 10_000 });
        expect(confirmText).toBe("Sign out of co-workspace?");
        // The old session is really gone (cookie cleared → /auth/me refuses).
        const me = await ctx.request.get(`${baseUrl}/auth/me`);
        expect(me.status()).toBe(401);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    },
    40_000,
  );

  maybe(
    "all supported UI locales: localized names and state in the accessibility tree",
    async () => {
      for (const locale of ["en", "ko", "ja", "es"] as const) {
        const t = makeT(locale);
        const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, { locale, theme: "dark", voiceEnabled: true });
        try {
          await bootWorkspace(page);
          expect(await page.evaluate(() => document.documentElement.lang)).toBe(locale);
          // Visible localized texts + localized names.
          expect(await page.locator("button.ws-attach").getAttribute("aria-label")).toBe(t("workspace.attach"));
          expect(await page.locator(".ws-voice-orb").getAttribute("aria-label")).toBe(t("workspace.voiceConversation"));
          expect(await page.locator(".ws-voice-orb .ws-voice-label").textContent()).toBe(t("workspace.voiceConversation"));
          expect(await page.locator("#ws-voice-autosend-hint").textContent()).toBe(t("workspace.voiceAutoSendHint"));
          expect(await page.locator("#ws-voice-autosend-hint").isVisible()).toBe(true);
          expect(await page.locator(".ws-voice-orb").getAttribute("aria-pressed")).toBe("false");
          expect(await page.locator(".ws-theme-btn .ws-theme-label").textContent()).toBe(t("workspace.themeLabel"));
          expect(await page.locator(".ws-theme-btn").getAttribute("aria-label")).toBe(t("workspace.themeLabel"));
          expect(await page.locator(".ws-theme-btn").getAttribute("aria-pressed")).toBe("true"); // dark theme
          expect(await page.locator(".ws-sign-out span").last().textContent()).toBe(t("common.signOut"));
          expect(await page.locator(".ws-account-settings").textContent()).toBe(t("workspace.accountSettings"));
          // Accessibility tree: roles + localized names + pressed state.
          const snap = await page.locator("body").ariaSnapshot();
          expect(snap).toContain(`button "${t("workspace.attach")}"`);
          expect(snap).toContain(`button "${t("workspace.voiceConversation")}"`);
          expect(snap).toContain(`button "${t("workspace.themeLabel")}"`);
          expect(snap).toContain(`button "${t("common.signOut")}"`);
          expect(snap).toContain(t("workspace.accountSettings")); // the account entry keeps its label
          expect(await page.getByRole("button", { name: t("workspace.attach"), exact: true }).count()).toBe(1);
          expect(await page.getByRole("button", { name: t("workspace.voiceConversation"), exact: true, pressed: false }).count()).toBe(1);
          expect(await page.getByRole("button", { name: t("workspace.themeLabel"), exact: true, pressed: true }).count()).toBe(1);
          expect(await page.getByRole("button", { name: t("common.signOut"), exact: true }).count()).toBe(1);
          expect(errors).toEqual([]);
        } finally {
          await browser.close();
        }
      }
    },
    60_000,
  );

  maybe(
    "375 px at 140% text (both themes; EN + KO) and 1280 at 140%: labels visible, independent touch targets, no overflow, keyboard rings + touch",
    async () => {
      const combos: Array<{ width: number; height: number; theme: "dark" | "light"; locale: "en" | "ko" }> = [
        { width: 375, height: 812, theme: "light", locale: "en" },
        { width: 375, height: 812, theme: "dark", locale: "en" },
        { width: 375, height: 812, theme: "light", locale: "ko" },
        { width: 375, height: 812, theme: "dark", locale: "ko" },
        { width: 1280, height: 800, theme: "light", locale: "en" },
        { width: 1280, height: 800, theme: "dark", locale: "en" },
      ];
      for (const combo of combos) {
        const t = makeT(combo.locale);
        // Deterministic Web Speech stub: a real recognizer can fire an async not-allowed
        // error between the two taps (no microphone in headless CI) and reset voiceMode.
        const { browser, page, errors } = await freshPage(
          { width: combo.width, height: combo.height },
          { theme: combo.theme, locale: combo.locale, textSize: "140", voiceEnabled: true, hasTouch: combo.width === 375, speechStub: true, speechStubFinal: false },
        );
        try {
          await bootWorkspace(page);
          await selectTeam(page);
          expect(await page.evaluate(() => document.documentElement.style.fontSize)).toBe("140%");
          const m = await page.evaluate(() => {
            const rect = (sel: string) => {
              const el = document.querySelector(sel) as HTMLElement | null;
              if (!el) return null;
              const r = el.getBoundingClientRect();
              const cs = getComputedStyle(el);
              return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom, visible: r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" };
            };
            const label = (sel: string) => {
              const el = document.querySelector(sel) as HTMLElement | null;
              if (!el) return null;
              const r = el.getBoundingClientRect();
              return { w: r.width, h: r.height, sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight, text: (el.textContent ?? "").trim(), visible: r.width > 0 && r.height > 0 };
            };
            return {
              innerWidth: window.innerWidth,
              scrollWidth: document.documentElement.scrollWidth,
              bodyScrollWidth: document.body.scrollWidth,
              attach: rect("button.ws-attach"),
              voice: rect(".ws-voice-orb"),
              voiceLabel: label(".ws-voice-orb .ws-voice-label"),
              theme: rect(".ws-theme-btn"),
              themeLabel: label(".ws-theme-btn .ws-theme-label"),
              account: rect(".ws-account-settings"),
              signOut: rect(".ws-sign-out"),
              signOutLabel: label(".ws-sign-out span:last-child"),
              hint: rect("#ws-voice-autosend-hint"),
              hintText: (document.querySelector("#ws-voice-autosend-hint")?.textContent ?? "").trim(),
            };
          });
          const where = `${combo.width} ${combo.theme} ${combo.locale}`;
          expect(m.scrollWidth, `${where} scrollWidth`).toBeLessThanOrEqual(m.innerWidth + 1);
          expect(m.bodyScrollWidth, `${where} bodyScrollWidth`).toBeLessThanOrEqual(m.innerWidth + 1);
          for (const k of ["attach", "voice", "theme", "account", "signOut"] as const) {
            const r = m[k];
            expect(r, `${where} ${k}`).not.toBeNull();
            expect(r!.visible, `${where} ${k} visible`).toBe(true);
            expect(r!.w, `${where} ${k} width`).toBeGreaterThanOrEqual(24);
            expect(r!.h, `${where} ${k} height`).toBeGreaterThanOrEqual(24);
            expect(r!.right, `${where} ${k} within viewport`).toBeLessThanOrEqual(m.innerWidth + 1);
          }
          // Visible, unclipped localized labels: Voice conversation, Theme, Sign out.
          expect(m.voiceLabel!.text, `${where} voice label`).toBe(t("workspace.voiceConversation"));
          expect(m.voiceLabel!.visible).toBe(true);
          expect(m.voiceLabel!.sh, `${where} voice label clipped`).toBeLessThanOrEqual(m.voiceLabel!.ch + 1);
          expect(m.voiceLabel!.sw, `${where} voice label width`).toBeLessThanOrEqual(m.voiceLabel!.cw + 1);
          expect(m.themeLabel!.text, `${where} theme label`).toBe(t("workspace.themeLabel"));
          expect(m.themeLabel!.visible).toBe(true);
          expect(m.themeLabel!.sh, `${where} theme label clipped`).toBeLessThanOrEqual(m.themeLabel!.ch + 1);
          expect(m.themeLabel!.sw, `${where} theme label width`).toBeLessThanOrEqual(m.themeLabel!.cw + 1);
          expect(m.signOutLabel!.text, `${where} sign-out label`).toBe(t("common.signOut"));
          expect(m.signOutLabel!.visible).toBe(true);
          expect(m.signOutLabel!.sh, `${where} sign-out label clipped`).toBeLessThanOrEqual(m.signOutLabel!.ch + 1);
          expect(m.signOutLabel!.sw, `${where} sign-out label width`).toBeLessThanOrEqual(m.signOutLabel!.cw + 1);
          // Auto-send description visible before activation.
          expect(m.hint!.visible, `${where} hint visible`).toBe(true);
          expect(m.hintText, `${where} hint text`).toBe(t("workspace.voiceAutoSendHint"));
          // Independent touch targets: no two scoped controls overlap.
          const keys = ["attach", "voice", "theme", "account", "signOut"] as const;
          for (let i = 0; i < keys.length; i++) {
            for (let j = i + 1; j < keys.length; j++) {
              const a = m[keys[i]]!;
              const b = m[keys[j]]!;
              const overlap = a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom;
              expect(overlap, `${where} ${keys[i]} overlaps ${keys[j]}`).toBe(false);
            }
          }
          // Keyboard: every scoped control reachable, each with a visible focus indicator.
          const focus = await tabFocus(page);
          for (const k of ["attach", "voice", "theme", "account", "signOut"] as const) {
            expect(focus[k], `${where} focus reached ${k}`).toBeTruthy();
            expect(focus[k]!.ring, `${where} focus ring ${k}`).toBe(true);
          }
          // Touch (375 px): theme toggles state, voice toggles its pressed state, attach
          // opens the picker in one activation, account settings opens its dialog.
          if (combo.width === 375) {
            const before = await page.evaluate(() => document.documentElement.dataset.theme);
            await page.locator(".ws-theme-btn").tap();
            const after = await page.evaluate(() => document.documentElement.dataset.theme);
            expect(after, `${where} theme tapped`).not.toBe(before);
            expect(await page.locator(".ws-theme-btn").getAttribute("aria-pressed")).toBe(after === "dark" ? "true" : "false");
            await page.locator(".ws-voice-orb").tap();
            expect(await page.locator(".ws-voice-orb").getAttribute("aria-pressed")).toBe("true");
            await page.locator(".ws-voice-orb").tap();
            expect(await page.locator(".ws-voice-orb").getAttribute("aria-pressed")).toBe("false");
            const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.locator("button.ws-attach").tap()]);
            await chooser.setFiles([]);
            await page.locator(".ws-account-settings").tap();
            await page.waitForSelector("#ws-scope-tab-account", { timeout: 5_000 }); // dialog opens on Account
            await page.keyboard.press("Escape");
            await page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null, undefined, { timeout: 5_000 });
          }
          expect(errors).toEqual([]);
        } finally {
          await browser.close();
        }
      }
    },
    120_000,
  );

  maybe(
    "Theme icon + aria-pressed stay in sync with the Appearance-panel selector and OS prefers-color-scheme changes",
    async () => {
      const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, { theme: "system", colorScheme: "light" });
      try {
        await bootWorkspace(page);
        const themeBtn = page.locator(".ws-theme-btn");
        const paths = () => themeBtn.locator("svg path").evaluateAll((ps) => ps.map((p) => p.getAttribute("d") ?? "").join(" "));
        const expectTheme = async (effective: "dark" | "light") => {
          expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(effective);
          expect(await themeBtn.getAttribute("aria-pressed")).toBe(effective === "dark" ? "true" : "false");
          expect(await paths()).toContain(effective === "dark" ? "M21 12.79" : "M12 8a4 4 0 1 0 0 8");
          expect(await themeBtn.getAttribute("aria-label")).toBe("Theme");
        };
        // The "system" preference resolves against the OS scheme at boot (OS light).
        await expectTheme("light");

        // Appearance-panel selector: its own change handler calls the module-local
        // setTheme (it bypasses app.appearance.setTheme) — the appearance module's
        // onThemeChange notification must still reach the topbar control.
        await page.locator(".ws-appearance > summary").click();
        const themeSelect = page.locator('.ws-appearance select[data-setting="theme"]');
        await themeSelect.selectOption("dark");
        await page.waitForFunction(() => document.querySelector(".ws-theme-btn")?.getAttribute("aria-pressed") === "true", undefined, { timeout: 5_000 });
        await expectTheme("dark");
        await themeSelect.selectOption("light");
        await page.waitForFunction(() => document.querySelector(".ws-theme-btn")?.getAttribute("aria-pressed") === "false", undefined, { timeout: 5_000 });
        await expectTheme("light");
        await themeSelect.selectOption("system");
        await page.waitForFunction(() => document.querySelector(".ws-theme-btn")?.getAttribute("aria-pressed") === "false", undefined, { timeout: 5_000 });
        await expectTheme("light");

        // OS prefers-color-scheme change while the theme preference is "system": the
        // module's media listener calls apply() — no explicit setTheme call anywhere.
        await page.emulateMedia({ colorScheme: "dark" });
        await page.waitForFunction(() => document.documentElement.dataset.theme === "dark", undefined, { timeout: 5_000 });
        await expectTheme("dark");
        await page.emulateMedia({ colorScheme: "light" });
        await page.waitForFunction(() => document.documentElement.dataset.theme === "light", undefined, { timeout: 5_000 });
        await expectTheme("light");

        // An explicit theme choice wins over OS changes and the control keeps reporting
        // the explicit effective theme (no spurious flip on the OS event).
        await themeSelect.selectOption("dark");
        await expectTheme("dark");
        await page.emulateMedia({ colorScheme: "light" });
        await Bun.sleep(100);
        await expectTheme("dark");
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    },
    30_000,
  );
});
