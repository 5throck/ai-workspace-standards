/**
 * co-workspace visual usability design
 * (docs/designs/2026-12-27-co-workspace-visual-usability-design.md).
 *
 * A synthetic in-process gateway + real Chromium measure the FULL rendered modular
 * workspace — never a mock: an uploaded (Ready) file chip, a failed upload row with its
 * Retry/Restore controls, a History search result, file rows, and an active composer are
 * present during measurement. Combos: 375 / 1280 CSS px × dark / light × 100% / 140%
 * text × English / Korean.
 *
 * Measurements and thresholds:
 *   - actionable controls ≥ 24 × 24 CSS px; primary touch actions (Send, Stop, Attach,
 *     Remove, Retry) ≥ 44 × 44 CSS px (full rendered target box);
 *   - semantic control boundary (border) contrast ≥ 3:1 against BOTH adjacent surfaces
 *     (the control's own fill and the surrounding surface); body/muted text ≥ 4.5:1;
 *   - focus: keyboard Tab traversal through attach, remove, retry, file, search, history
 *     and composer controls — every stop has a visible ring, ring contrast ≥ 3:1 against
 *     its adjacent surface, logical order (search field → hit → older; attach → composer
 *     → send);
 *   - Korean: product computed font list keeps the workspace font first + explicit Korean
 *     fallbacks (Apple SD Gothic Neo / Malgun Gothic / Noto Sans KR), a deterministic
 *     test-only Hangul fixture renders Korean glyphs (CDP family + glyph coverage checked),
 *     while composer and
 *     body keep the reading size, metadata uses a smaller token, wrapped Korean text has
 *     line-height ≥ 1.4 and word wrapping without cropped glyphs;
 *   - no horizontal overflow at 140% for 375/1280 in both themes; key controls reachable
 *     (panels accessible) at 140%;
 *   - failed-upload recovery: keyboard at desktop width (1280), touch at mobile width
 *     (375) — focus lands on a meaningful control after removal and Send re-arms.
 *
 * Sanitized evidence (screenshots + measurements JSON) is written ONLY when
 * CO_WORKSPACE_VISUAL_EVIDENCE_DIR is set (fixture-only data: synthetic team/user/files).
 * Skips (does not fail) when no Chromium/Chrome binary is available.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createServer, createState } from "../../services/co-workspace/src/server";
import { BrokerLimitsClient } from "../../services/co-workspace/src/broker-limits";
import { registerBunScriptBin } from "../helpers/bun-script-bin-shim";
import { BROKER_POLICY_VERSION, MAX_CREATE_BODY_BYTES, MAX_ENV_TOTAL_CHARS } from "../../services/co-workspace/src/docker-broker-policy";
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

const TEAM_ID = "visual-team";
const TEAM_NAME = "Design Team";
const READY_NAME = "보고서-ready-첨부.txt";
const FAILED_NAME = "회의록-failed-첨부.txt";
const FILES = [
  { name: "notes.md", body: "Quarterly meeting notes\n- owners: design, platform\n- next review: Friday\n" },
  { name: "회의록-요약.md", body: "회의록 요약입니다.\n- 참석자: 디자인 팀\n- 다음 회의: 금요일 오전\n" },
  { name: "quarterly-review-meeting-notes-회의록-최종검토본-장문파일명.md", body: "최종 검토본 회의록입니다. 후속 업무와 일정을 확인해 주세요.\n" },
];
const KOREAN_QUESTION = "이번 분기 회의록 정리와 다음 주 일정 조율은 어떻게 진행하면 좋을까요? 참석자별 담당 업무도 함께 정리해 주세요.";
const ENGLISH_ANSWER =
  "회의록 정리 완료(meeting notes): 참석자별 후속 업무와 다음 주 일정을 확인했습니다. Follow-up owners and next-week schedule are verified for the quarterly review.";
const KEY1 = Buffer.alloc(32, 0x71);
const INSTALL = Buffer.alloc(16, 0x81);
// Deterministic Hangul fixture: headless Linux runners may have no Korean platform font.
// Register the repo's OFL-licensed NanumGothic (templates/co-newbiz/python/report/fonts/
// NanumGothic.ttf; OFL.txt sits beside it) under a truthful test-only family name, then
// insert it after the product's workspace font for ko combos so Hangul rendering is
// deterministic on every OS. The product CSS fallback stack itself is captured and
// asserted separately before this test-only override.
const KOREAN_FIXTURE_FAMILY = "NanumGothic Fixture";
const KOREAN_FIXTURE_FONT = readFileSync(join(import.meta.dir, "..", "..", "templates", "co-newbiz", "python", "report", "fonts", "NanumGothic.ttf"));
const KOREAN_FIXTURE_FONT_URL = "/__visual_hangul_fixture.ttf";

let root = "";
let dataDir = "";
let state: GatewayState | null = null;
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = "";
let projectDir = "";
let disposeDockerShim: (() => void) | null = null;

type Theme = "dark" | "light";
type Size = "100" | "140";
type LocaleId = "en" | "ko";
interface Combo {
  width: number;
  height: number;
  theme: Theme;
  size: Size;
  locale: LocaleId;
}

const COMBOS: Combo[] = [];
for (const locale of ["en", "ko"] as const) {
  for (const theme of ["dark", "light"] as const) {
    for (const size of ["100", "140"] as const) {
      for (const width of [375, 1280] as const) {
        COMBOS.push({ width, height: width === 375 ? 812 : 800, theme, size, locale });
      }
    }
  }
}

const PRIMARY_44 = new Set(["send", "stop", "attach", "removeReady", "removeFailed", "retry"]);

beforeAll(async () => {
  if (!chromium) return;
  root = mkdtempSync(join(tmpdir(), "gw-visual-usability-"));
  dataDir = join(root, "data");
  const binDir = join(root, "bin");
  mkdirSync(join(root, "ws"), { recursive: true });
  mkdirSync(join(root, "seed"), { recursive: true });
  mkdirSync(binDir, { recursive: true });
  const ringPath = join(root, "ring.key");
  writeFileSync(ringPath, `install=${INSTALL.toString("base64")}\n1:${KEY1.toString("base64")}\nactive=1\n`);
  chmodSync(ringPath, 0o600);
  const dockerBin = join(binDir, "fake-docker.ts");
  writeFileSync(
    dockerBin,
    `#!/usr/bin/env bun
const input = await Bun.stdin.text();
if (input.includes("HOLD-STOP")) await Bun.sleep(8000); // held run for measuring the Stop control
console.log(JSON.stringify({ type: "system", subtype: "init", model: "fake", session_id: "sess-visual", timestamp: 1 }));
console.log(JSON.stringify({ type: "text", text: "NOTED", timestamp: 2 }));
console.log(JSON.stringify({ type: "result", session_id: "sess-visual", exit_code: 0, text: "NOTED", tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
`,
  );
  chmodSync(dockerBin, 0o755);
  disposeDockerShim = registerBunScriptBin(dockerBin);
  state = createState(
    loadConfig({
      CO_WORKSPACE_HOST: "127.0.0.1",
      CO_WORKSPACE_PORT: "0",
      CO_WORKSPACE_DATA_DIR: dataDir,
      CO_WORKSPACE_WORKSPACE_DIR: join(root, "ws"),
      CO_WORKSPACE_VARIANTS: "co-architect",
      CO_WORKSPACE_LOGIN_REQUIRED: "true",
      CO_WORKSPACE_CSRF_REQUIRED: "true",
      CO_WORKSPACE_WEB_UI: "modular",
      CO_WORKSPACE_TENANT_MAX_TURNS: "100",
      CO_WORKSPACE_TENANT_MAX_TOKENS: "100000",
      CO_WORKSPACE_PRINCIPAL_MAX_TOKENS: "200000",
      CO_WORKSPACE_QUESTION_HISTORY: "protected-volume", // attested fixture: History shows saved questions
      CO_WORKSPACE_ISOLATION: "docker",
      CO_WORKSPACE_VARIABLES: "inject",
      CO_WORKSPACE_VARS_KEYRING_FILE: ringPath,
      CO_WORKSPACE_DOCKER_BIN: dockerBin,
      CO_WORKSPACE_INSTANCE_ID: "default",
    }),
  );
  state.brokerLimits = new BrokerLimitsClient({
    env: () => ({ DOCKER_HOST: "tcp://docker-broker:2375" }),
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ ok: true, policyVersion: BROKER_POLICY_VERSION, maxCreateBodyBytes: MAX_CREATE_BODY_BYTES, maxEnvTotalChars: MAX_ENV_TOTAL_CHARS }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
  });
  const user = state.users.createUser({ email: "design-user@visual.test", name: "Design User", password: "design-password-1", role: "user" })!;
  const folder = join(dataDir, "storage", user.principal, TEAM_ID);
  projectDir = join(folder, "project");
  mkdirSync(projectDir, { recursive: true });
  mkdirSync(join(folder, "hermes-home"), { recursive: true });
  for (const f of FILES) writeFileSync(join(projectDir, f.name), f.body, "utf8");
  state.registry.upsert({
    tenantId: TEAM_ID,
    variant: "co-architect",
    status: "ready",
    createdAt: new Date().toISOString(),
    projectDir,
    hermesHome: join(folder, "hermes-home"),
    sessions: 0,
    inputTokens: 0,
    outputTokens: 0,
    ownerPrincipal: user.principal,
    name: TEAM_NAME,
    questionsOn: true,
  });
  // 25 seeded turns: every answer carries BOTH the Korean and English search terms; every
  // saved question is a realistic Korean question (rendered question rows + Korean wrapping).
  for (let i = 1; i <= 25; i++) {
    state.turns.record(TEAM_ID, {
      sessionId: `vis-${i}`,
      exitCode: 0,
      inputTokens: 1,
      outputTokens: 1,
      finalText: i === 25 ? ENGLISH_ANSWER : `${ENGLISH_ANSWER} (turn ${i})`,
      callerKind: "session",
      actingPrincipal: user.principal,
      question: { excerpt: KOREAN_QUESTION, truncated: false },
    });
  }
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
  disposeDockerShim?.();
  disposeDockerShim = null;
  if (root) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

async function loginCookie(): Promise<string> {
  if (state) (state as unknown as { loginLimiter?: { reset?: () => void } }).loginLimiter?.reset?.();
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-requested-with": "co-workspace" },
    body: JSON.stringify({ loginId: "design-user", password: "design-password-1" }),
    redirect: "manual",
  });
  expect(res.status).toBe(200);
  return (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

// ── colour math (WCAG 2.x relative luminance) ────────────────────────────────
type RGBA = [number, number, number, number];

function parseColor(input: string): RGBA | null {
  const s = String(input ?? "").trim();
  let m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/i.exec(s);
  if (m) {
    let a = 1;
    if (m[4] !== undefined) a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return [parseFloat(m[1]!), parseFloat(m[2]!), parseFloat(m[3]!), a];
  }
  m = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/i.exec(s);
  if (m) {
    let a = 1;
    if (m[4] !== undefined) a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return [parseFloat(m[1]!) * 255, parseFloat(m[2]!) * 255, parseFloat(m[3]!) * 255, a];
  }
  m = /^#([0-9a-f]{6})$/i.exec(s);
  if (m) {
    return [parseInt(m[1]!.slice(0, 2), 16), parseInt(m[1]!.slice(2, 4), 16), parseInt(m[1]!.slice(4, 6), 16), 1];
  }
  return null;
}

function blendOver(fg: RGBA, bg: RGBA): RGBA {
  const a = fg[3];
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
}

function luminance(c: RGBA): number {
  const ch = [c[0], c[1], c[2]].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

function contrastRatio(a: string, b: string): number {
  const ca = parseColor(a);
  const cb = parseColor(b);
  if (!ca || !cb) return 0;
  const bb = blendOver(cb, [255, 255, 255, 1]); // surfaces are opaque; guard anyway
  const fa = ca[3] < 1 ? blendOver(ca, bb) : ca;
  const la = luminance(fa);
  const lb = luminance(bb);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

// ── in-page measurement (plain DOM, no closures over node state) ─────────────
function collectInPage() {
  const bgOf = (node: Element | null): string => {
    let n = node;
    while (n && n.nodeType === 1) {
      const bg = getComputedStyle(n).backgroundColor;
      if (bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") return bg;
      n = n.parentElement;
    }
    return getComputedStyle(document.body).backgroundColor;
  };
  const rectOf = (el: Element) => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x * 100) / 100, y: Math.round(r.y * 100) / 100, w: Math.round(r.width * 100) / 100, h: Math.round(r.height * 100) / 100 };
  };
  const all = (sel: string): Element[] => [...document.querySelectorAll(sel)];
  const defs: Array<{ key: string; find: () => Element | null }> = [
    { key: "send", find: () => document.querySelector("button.ws-send") },
    { key: "stop", find: () => document.querySelector("button.ws-stop:not(.ws-hidden)") },
    { key: "attach", find: () => document.querySelector("button.ws-attach") },
    { key: "removeReady", find: () => document.querySelector(".ws-attach-chip:not(:has(.ws-attach-error)) .ws-attach-remove") },
    { key: "retry", find: () => document.querySelector(".ws-attach-chip .ws-attach-retry") },
    { key: "removeFailed", find: () => document.querySelector(".ws-attach-chip:has(.ws-attach-error) .ws-attach-remove") },
    { key: "fileOpen", find: () => document.querySelector(".ws-file .file-open") },
    { key: "fileDownload", find: () => document.querySelector("button.ws-file-dl") },
    { key: "historySearchInput", find: () => document.querySelector("#ws-hist-q") },
    { key: "historySearchSubmit", find: () => document.querySelector(".ws-hist-search button[type='submit']") },
    { key: "historyHit", find: () => document.querySelector(".ws-hist-hit") },
    { key: "historyOlder", find: () => document.querySelector(".ws-hist-older") },
    { key: "tabFiles", find: () => all(".ws-tabs [role='tab']")[0] ?? null },
    { key: "tabHistory", find: () => all(".ws-tabs [role='tab']")[2] ?? null },
    { key: "searchConversations", find: () => document.querySelector(".ws-search-btn") },
    { key: "accountSettings", find: () => document.querySelector(".ws-account-settings") },
    { key: "topbarIconBtn", find: () => document.querySelector(".ws-topbar > .ws-btn.icon") },
    { key: "appearanceSummary", find: () => document.querySelector(".ws-appearance > summary") },
    { key: "teamRow", find: () => document.querySelector(".ws-list .ws-row") },
    { key: "teamDelete", find: () => document.querySelector(".ws-list .del") },
  ];
  const targets: Array<Record<string, unknown>> = [];
  for (const d of defs) {
    const el = d.find();
    if (!el) continue;
    const r = rectOf(el);
    const label = String((el as HTMLElement).getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30);
    targets.push({ key: d.key, label, ...r, meets24: r.w >= 24 && r.h >= 24 });
  }

  // Semantic control boundary (border) vs adjacent surfaces.
  const borderDefs: Array<{ key: string; find: () => Element | null }> = [
    { key: "historySearchInput", find: () => document.querySelector("#ws-hist-q") },
    { key: "composerBox", find: () => document.querySelector(".ws-composer-box") },
    { key: "searchConversationsBtn", find: () => document.querySelector(".ws-search-btn") },
    { key: "accountSettingsBtn", find: () => document.querySelector(".ws-account-settings") },
    { key: "historyHit", find: () => document.querySelector(".ws-hist-hit") },
    { key: "fileDownloadBtn", find: () => document.querySelector("button.ws-file-dl") },
    { key: "attachRetry", find: () => document.querySelector(".ws-attach-retry") },
    { key: "attachChip", find: () => document.querySelector(".ws-attach-chip") },
    { key: "tab", find: () => all(".ws-tabs [role='tab']")[2] ?? null },
  ];
  const borders: Array<Record<string, unknown>> = [];
  for (const d of borderDefs) {
    const el = d.find();
    if (!el) continue;
    const cs = getComputedStyle(el);
    borders.push({
      key: d.key,
      borderColor: cs.borderTopColor,
      borderWidth: cs.borderTopWidth,
      ownBg: bgOf(el),
      outsideBg: bgOf(el.parentElement),
    });
  }
  // Text contrast checks (confirm the full-app check finds no separate problem).
  const textPairs: Array<Record<string, unknown>> = [];
  for (const [key, sel] of [
    ["assistantMessage", ".ws-msg.assistant"],
    ["mutedStatus", ".ws-hist-status"],
    ["metaText", ".ws-meta"],
    ["composerDraft", ".ws-composer textarea"],
  ] as const) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const cs = getComputedStyle(el);
    textPairs.push({ key, fg: cs.color, bg: bgOf(el) });
  }

  // Typography (fonts, reading sizes, metadata token size, Korean line-height/wrapping).
  const fs = (sel: string) => (document.querySelector(sel) ? getComputedStyle(document.querySelector(sel)!) : null);
  const num = (v: string | null | undefined): number | null => (v == null ? null : Math.round(parseFloat(v) * 100) / 100);
  const lhRatio = (cs: CSSStyleDeclaration | null): number | null => {
    if (!cs) return null;
    const lh = cs.lineHeight === "normal" ? parseFloat(cs.fontSize) * 1.2 : parseFloat(cs.lineHeight);
    return Math.round((lh / parseFloat(cs.fontSize)) * 100) / 100;
  };
  const bodyCs = getComputedStyle(document.body);
  const taCs = fs(".ws-composer textarea");
  const msgCs = fs(".ws-msg.assistant");
  const qCs = fs(".ws-hist-question");
  const excCs = fs(".ws-hist-excerpt");
  const metaCs = fs(".ws-hist-status");
  const typography = {
    htmlLang: document.documentElement.lang,
    bodyFontFamily: bodyCs.fontFamily,
    composerFontFamily: taCs?.fontFamily ?? null,
    bodyFontSize: num(bodyCs.fontSize),
    composerFontSize: num(taCs?.fontSize),
    msgFontSize: num(msgCs?.fontSize),
    msgLineHeightRatio: lhRatio(msgCs),
    questionFontSize: num(qCs?.fontSize),
    questionLineHeightRatio: lhRatio(qCs),
    excerptFontSize: num(excCs?.fontSize),
    excerptLineHeightRatio: lhRatio(excCs),
    metaFontSize: num(metaCs?.fontSize),
    textareaLineHeightRatio: lhRatio(taCs),
    koreanWordBreak: qCs?.wordBreak ?? null,
    koreanOverflowWrap: qCs?.overflowWrap ?? null,
  };

  // Cropped glyph/text checks (allow-list: single-line ellipsis names/paths are design).
  const cropSelectors = [
    ".ws-send",
    ".ws-stop:not(.ws-hidden)",
    ".ws-attach-retry",
    ".ws-attach-remove",
    ".ws-attach-count",
    ".ws-hist-older",
    ".ws-hist-hit",
    ".ws-hist-question",
    ".ws-hist-excerpt",
    ".ws-msg",
    ".ws-file-dl",
    ".ws-cs-q",
  ];
  const cropped: Array<Record<string, unknown>> = [];
  for (const sel of cropSelectors) {
    for (const el of all(sel)) {
      if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) {
        cropped.push({
          sel,
          sw: el.scrollWidth,
          cw: el.clientWidth,
          sh: el.scrollHeight,
          ch: el.clientHeight,
          text: String(el.textContent ?? "").trim().slice(0, 24),
        });
      }
    }
  }
  const outOfViewport: Array<Record<string, unknown>> = [];
  for (const sel of [".ws-topbar", ".ws-main", ".ws-composer", ".ws-artifacts", ".ws-sidebar", ".ws-modal-wrap"]) {
    for (const el of all(sel)) {
      const r = rectOf(el);
      if (r.w > 0 && (r.x + r.w > window.innerWidth + 1 || r.x < -1)) outOfViewport.push({ sel, ...r });
    }
  }
  return {
    doc: {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
    },
    targets,
    borders,
    textPairs,
    typography,
    cropped,
    outOfViewport,
  };
}

function focusInfoInPage() {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body) return null;
  const bgOf = (node: Element | null): string => {
    let n = node;
    while (n && n.nodeType === 1) {
      const bg = getComputedStyle(n).backgroundColor;
      if (bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") return bg;
      n = n.parentElement;
    }
    return getComputedStyle(document.body).backgroundColor;
  };
  const cs = getComputedStyle(el);
  const cls = typeof el.className === "string" ? el.className : el.getAttribute("class") || "";
  const r = el.getBoundingClientRect();
  const base = {
    tag: el.tagName,
    cls,
    id: el.id || "",
    label: String(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 24),
    w: Math.round(r.width * 100) / 100,
    h: Math.round(r.height * 100) / 100,
    inTabs: Boolean(el.closest(".ws-tabs")),
    inComposer: Boolean(el.closest(".ws-composer")),
    outsideBg: bgOf(el.parentElement),
  };
  const ownRing = { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, outlineColor: cs.outlineColor, boxShadow: cs.boxShadow };
  const hasOwnRing = (ownRing.outlineStyle !== "none" && parseFloat(ownRing.outlineWidth) >= 1) || (ownRing.boxShadow !== "none" && ownRing.boxShadow !== "");
  if (hasOwnRing) return { ...base, ring: { source: "self", ...ownRing } };
  // Composer textarea relies on the focus-within outline of its box; accept an ancestor
  // :focus-within ring as the effective visible focus indicator.
  let p = el.parentElement;
  let depth = 0;
  while (p && depth < 4) {
    if (p.matches(":focus-within")) {
      const ps = getComputedStyle(p);
      if ((ps.outlineStyle !== "none" && parseFloat(ps.outlineWidth) >= 1) || (ps.boxShadow !== "none" && ps.boxShadow !== "")) {
        return {
          ...base,
          ring: {
            source: `ancestor:${typeof p.className === "string" ? p.className : ""}`,
            outlineStyle: ps.outlineStyle,
            outlineWidth: ps.outlineWidth,
            outlineColor: ps.outlineColor,
            boxShadow: ps.boxShadow,
          },
        };
      }
    }
    p = p.parentElement;
    depth++;
  }
  return { ...base, ring: null };
}

function stopKey(info: { tag: string; cls: string; id: string; inTabs: boolean; inComposer: boolean }): string[] {
  const keys: string[] = [];
  const cls = info.cls;
  if (cls.includes("ws-attach-remove")) keys.push("remove");
  if (cls.includes("ws-attach-retry")) keys.push("retry");
  if (cls.includes("ws-attach") && !/ws-attach-(remove|retry|chip|name|state|error|count)/.test(cls)) keys.push("attach");
  if (cls.includes("file-open")) keys.push("fileOpen");
  if (cls.includes("ws-file-dl")) keys.push("fileDownload");
  if (info.id === "ws-hist-q") keys.push("historySearchInput");
  if (cls.includes("ws-hist-hit")) keys.push("historyHit");
  if (cls.includes("ws-hist-older")) keys.push("historyOlder");
  if (info.tag === "BUTTON" && cls.includes("ws-btn") && info.inTabs === false && info.id === "") {
    /* generic */
  }
  if (cls.includes("ws-send")) keys.push("send");
  if (cls.includes("ws-stop")) keys.push("stop");
  if (cls.includes("ws-search-btn")) keys.push("searchConversations");
  if (cls.includes("ws-account-settings")) keys.push("accountSettings");
  if (info.inTabs) keys.push("tab");
  if (cls.includes("ws-row")) keys.push("teamRow");
  if (cls.includes("del")) keys.push("teamDelete");
  if (info.tag === "TEXTAREA") keys.push("composer");
  return keys;
}

/** Ring visibility: parse the ring colour out of outline/box-shadow, blend over the
 * adjacent surface, and compute WCAG contrast against that surface. */
function ringReport(info: { outsideBg: string; ring: { source: string; outlineStyle: string; outlineWidth: string; outlineColor: string; boxShadow: string } | null }): {
  present: boolean;
  source: string | null;
  ringColor: string | null;
  contrast: number | null;
} {
  const ring = info.ring;
  if (!ring) return { present: false, source: null, ringColor: null, contrast: null };
  let color: string | null = null;
  const outlineActive = ring.outlineStyle !== "none" && parseFloat(ring.outlineWidth) >= 1;
  if (outlineActive) color = ring.outlineColor;
  else if (ring.boxShadow && ring.boxShadow !== "none") {
    const m = /(rgba?\([^)]*\)|color\(srgb[^)]*\))/.exec(ring.boxShadow);
    color = m ? m[1]! : null;
  }
  if (!color) return { present: false, source: ring.source, ringColor: null, contrast: null };
  const fg = parseColor(color);
  const bg = parseColor(info.outsideBg);
  if (!fg || !bg) return { present: false, source: ring.source, ringColor: color, contrast: null };
  const effective = blendOver(fg, bg);
  const toHex = (c: RGBA) => `rgb(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])})`;
  const ratio = contrastRatio(toHex(effective), toHex([bg[0], bg[1], bg[2], 1]));
  return { present: true, source: ring.source, ringColor: color, contrast: ratio };
}

interface ComboResult {
  combo: Combo;
  targets: Array<{ key: string; label: string; w: number; h: number; meets24: boolean; meetsGoal: boolean; goal: number }>;
  borders: Array<{ key: string; borderColor: string; borderWidth: string; ownBg: string; outsideBg: string; vsOwn: number; vsOutside: number }>;
  textPairs: Array<{ key: string; fg: string; bg: string; ratio: number }>;
  typography: Record<string, unknown>;
  koreanFonts: { question: Array<{ family: string; postScript: string; glyphs: number }>; fileName: Array<{ family: string; postScript: string; glyphs: number }> };
  koreanFontSetup: { productFontFamily: string; fixtureLoaded: boolean };
  focus: Array<{ key: string; keys: string[]; stop: Record<string, unknown>; ring: { present: boolean; source: string | null; ringColor: string | null; contrast: number | null } }>;
  doc: { innerWidth: number; innerHeight: number; scrollWidth: number; bodyScrollWidth: number };
  cropped: Array<Record<string, unknown>>;
  outOfViewport: Array<Record<string, unknown>>;
  recovery: { method: "keyboard" | "touch"; removed: boolean; focusAfterRemoval: string; focusInsideComposer: boolean; sendEnabled: boolean; remainingChips: number };
  panelsAccessible: { historySearch: boolean; composer: boolean; filesPanel: boolean };
  errors: string[];
}

async function platformFonts(ctx: import("playwright").BrowserContext, page: import("playwright").Page, selector: string) {
  const cdp = await ctx.newCDPSession(page);
  try {
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    const { root: docRoot } = (await cdp.send("DOM.getDocument", { depth: -1 })) as { root: { nodeId: number } };
    const { nodeId } = (await cdp.send("DOM.querySelector", { nodeId: docRoot.nodeId, selector })) as { nodeId: number };
    if (!nodeId) return [];
    const { fonts } = (await cdp.send("CSS.getPlatformFontsForNode", { nodeId })) as { fonts: Array<{ familyName: string; postScriptName: string; glyphCount: number }> };
    return fonts.filter((f) => f.glyphCount > 0).map((f) => ({ family: f.familyName, postScript: f.postScriptName, glyphs: f.glyphCount }));
  } finally {
    await cdp.detach().catch(() => {});
  }
}

async function tabPass(page: import("playwright").Page, maxSteps: number, wanted: Set<string>, existing: Set<string>): Promise<Array<{ info: Record<string, unknown>; keys: string[] }>> {
  const stops: Array<{ info: Record<string, unknown>; keys: string[] }> = [];
  const seenStops = new Set<string>();
  let seenNew = 0;
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  for (let i = 0; i < maxSteps; i++) {
    await page.keyboard.press("Tab");
    const info = (await page.evaluate(focusInfoInPage)) as Record<string, unknown> | null;
    if (!info) continue;
    const keys = stopKey(info as unknown as { tag: string; cls: string; id: string; inTabs: boolean; inComposer: boolean });
    const sig = `${String(info.tag)}|${String(info.cls)}|${String(info.id)}|${String(info.label)}`;
    if (seenStops.has(sig)) {
      if (i > 3) break; // cycled back to the first focus stop
      continue;
    }
    seenStops.add(sig);
    stops.push({ info, keys });
    for (const k of keys) if (!existing.has(k) && wanted.has(k)) existing.add(k);
    seenNew++;
    if (wanted.size > 0 && [...wanted].every((k) => existing.has(k))) break;
  }
  void seenNew;
  return stops;
}

async function measureCombo(browser: import("playwright").Browser, combo: Combo, evidenceDir: string | null): Promise<ComboResult> {
  const cookie = await loginCookie();
  const ctx = await browser.newContext({
    viewport: { width: combo.width, height: combo.height },
    locale: combo.locale === "ko" ? "ko-KR" : "en-US",
    hasTouch: combo.width === 375,
  });
  await ctx.addInitScript(
    ({ theme, size, locale }: { theme: string; size: string; locale: string }) => {
      try {
        localStorage.setItem("gwa.theme", theme);
        localStorage.setItem("gwa.text-size", size);
        localStorage.setItem("gw-locale", locale);
      } catch {
        /* storage unavailable */
      }
    },
    { theme: combo.theme, size: combo.size, locale: combo.locale },
  );
  await ctx.addCookies([{ name: "gw_session", value: cookie.slice("gw_session=".length), domain: "127.0.0.1", path: "/" }]);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const tag = `${combo.locale}-${combo.theme}-${combo.size}-${combo.width}`;
  const shot = async (name: string) => {
    if (!evidenceDir) return;
    await page.screenshot({ path: join(evidenceDir, "shots", `${name}-${tag}.jpeg`), type: "jpeg", quality: 72 });
  };

  const result: ComboResult = {
    combo,
    targets: [],
    borders: [],
    textPairs: [],
    typography: {},
    koreanFonts: { question: [], fileName: [] },
    koreanFontSetup: { productFontFamily: "", fixtureLoaded: false },
    focus: [],
    doc: { innerWidth: 0, innerHeight: 0, scrollWidth: 0, bodyScrollWidth: 0 },
    cropped: [],
    outOfViewport: [],
    recovery: { method: combo.width === 1280 ? "keyboard" : "touch", removed: false, focusAfterRemoval: "", focusInsideComposer: false, sendEnabled: false, remainingChips: 0 },
    panelsAccessible: { historySearch: false, composer: false, filesPanel: false },
    errors,
  };
  const mergeTargets = (list: Array<Record<string, unknown>>) => {
    for (const t of list) {
      const key = String(t.key);
      const goal = PRIMARY_44.has(key) ? 44 : 24;
      const entry = { key, label: String(t.label), w: Number(t.w), h: Number(t.h), meets24: Boolean(t.meets24), meetsGoal: Number(t.w) >= goal && Number(t.h) >= goal, goal };
      const idx = result.targets.findIndex((x) => x.key === key);
      if (idx >= 0) result.targets[idx] = entry;
      else result.targets.push(entry);
    }
  };
  const mergeStatic = (s: Awaited<ReturnType<typeof collectInPage>>) => {
    result.doc = s.doc;
    mergeTargets(s.targets);
    result.borders = s.borders.map((b) => ({
      key: String(b.key),
      borderColor: String(b.borderColor),
      borderWidth: String(b.borderWidth),
      ownBg: String(b.ownBg),
      outsideBg: String(b.outsideBg),
      vsOwn: contrastRatio(String(b.borderColor), String(b.ownBg)),
      vsOutside: contrastRatio(String(b.borderColor), String(b.outsideBg)),
    }));
    result.textPairs = s.textPairs.map((p) => ({ key: String(p.key), fg: String(p.fg), bg: String(p.bg), ratio: contrastRatio(String(p.fg), String(p.bg)) }));
    result.typography = s.typography;
    result.cropped = s.cropped;
    result.outOfViewport = s.outOfViewport;
  };

  try {
    if (combo.locale === "ko") {
      await page.route(`**${KOREAN_FIXTURE_FONT_URL}`, (route) =>
        route.fulfill({ status: 200, contentType: "font/ttf", body: KOREAN_FIXTURE_FONT }),
      );
    }
    await page.route(`**/tenants/${TEAM_ID}/attachments*`, async (route) => {
      const url = decodeURIComponent(route.request().url());
      if (url.includes("failed")) {
        await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "staging unavailable" }) });
        return;
      }
      await route.continue();
    });

    await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".ws-account-settings", { timeout: 15_000 });
    await page.locator(".ws-list li").filter({ hasText: TEAM_NAME }).locator("button.ws-row").click();
    await page.waitForFunction((n) => (document.querySelector(".ws-header .pname")?.textContent ?? "").includes(n as string), TEAM_NAME, { timeout: 15_000 });
    await page.waitForFunction(() => {
      const ta = document.querySelector(".ws-composer textarea") as HTMLTextAreaElement | null;
      return Boolean(ta && !ta.disabled);
    }, undefined, { timeout: 15_000 });
    // Theme/size/locale actually applied from the per-browser preferences.
    await page.waitForFunction(() => document.documentElement.style.fontSize === (localStorage.getItem("gwa.text-size") === "140" ? "140%" : "100%"), undefined, { timeout: 5_000 });

    if (combo.locale === "ko") {
      // Capture the product's own computed Korean font stack, then add a deterministic
      // test-only Hangul fallback after its workspace font so all platforms use the loaded
      // fixture for Korean glyphs and the CDP family/glyph assertions are reproducible.
      result.koreanFontSetup.productFontFamily = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
      await page.addStyleTag({
        content: `@font-face { font-family: "${KOREAN_FIXTURE_FAMILY}"; src: url("${KOREAN_FIXTURE_FONT_URL}") format("truetype"); font-display: block; }`,
      });
      result.koreanFontSetup.fixtureLoaded = await page.evaluate(async (family) => {
        const loaded = (await document.fonts.load(`16px "${family}"`, "회의록")).length;
        if (loaded > 0) {
          const stack = getComputedStyle(document.body).fontFamily;
          const comma = stack.indexOf(",");
          const fixtureStack = /^"?Inter"?\s*,/.test(stack) && comma >= 0
            ? stack.slice(0, comma + 1) + ` "${family}",` + stack.slice(comma + 1)
            : `"${family}", ${stack}`;
          document.documentElement.style.setProperty("--font", fixtureStack);
        }
        await document.fonts.ready;
        return loaded > 0;
      }, KOREAN_FIXTURE_FAMILY);
      if (!result.koreanFontSetup.fixtureLoaded) throw new Error("Korean font fixture failed to load");
    }

    // Upload one READY file and one FAILED upload row + an active draft (composer in use).
    await page.locator('input[type="file"]').setInputFiles([
      { name: READY_NAME, mimeType: "text/plain", buffer: Buffer.from("ready fixture") },
      { name: FAILED_NAME, mimeType: "text/plain", buffer: Buffer.from("failed fixture") },
    ]);
    await page.waitForFunction(() => {
      const chips = [...document.querySelectorAll(".ws-attach-chip")];
      return chips.length === 2 && chips.some((c) => c.querySelector(".ws-attach-error")) && chips.some((c) => !c.querySelector(".ws-attach-error") && c.querySelector(".ws-attach-remove"));
    }, undefined, { timeout: 15_000 });
    await page.locator(".ws-composer textarea").fill(combo.locale === "ko" ? "이번 주 회의록 정리와 후속 일정을 알려 주세요." : "Please summarize this week's meeting notes and follow-ups.");

    // ── Files tab state ─────────────────────────────────────────────────────
    await page.waitForFunction(() => [...document.querySelectorAll(".ws-file .file-name")].some((n) => (n.textContent ?? "").includes("회의록-요약.md")), undefined, { timeout: 15_000 });
    const filesStatic = await page.evaluate(collectInPage);
    mergeStatic(filesStatic);
    await page.locator(".ws-file .file-open").first().scrollIntoViewIfNeeded();
    result.panelsAccessible.filesPanel = await page.locator(".ws-file .file-open").first().isVisible();
    // Korean file-name rendered font (CDP used fonts) — captured while Files is shown.
    await page.evaluate(() => {
      for (const n of document.querySelectorAll(".ws-file .file-name")) {
        if ((n.textContent ?? "").includes("회의록")) {
          n.setAttribute("data-visual-ko", "1");
          break;
        }
      }
    });
    result.koreanFonts.fileName = await platformFonts(ctx, page, "[data-visual-ko]");
    if (combo.size === "100") await shot("files");

    // Files-tab focus pass (file row + Download focus rings).
    const filesKeys = new Set<string>();
    const filesStops = await tabPass(page, 24, new Set(["fileOpen", "fileDownload"]), filesKeys);

    // ── History tab state (search result present) ───────────────────────────
    await page.locator(".ws-tabs [role='tab']").nth(2).click();
    await page.waitForSelector("#ws-hist-q", { timeout: 10_000 });
    await page.locator("#ws-hist-q").fill(combo.locale === "ko" ? "회의록" : "meeting notes");
    await page.keyboard.press("Enter");
    // The tab's initial (unfiltered) page already renders rows — wait for the SEARCH
    // result paint (match badges present on the rows) before measuring/scrolling, so a
    // late repaint can never detach the element mid-measurement.
    await page.waitForFunction(
      () => [...document.querySelectorAll(".ws-hist-hit .ws-meta")].length > 0 && [...document.querySelectorAll(".ws-hist-hit .ws-meta")].every((n) => /matched:|일치:/.test(n.textContent ?? "")),
      undefined,
      { timeout: 10_000 },
    );
    await page.waitForSelector(".ws-hist-question", { timeout: 10_000 });
    await page.locator(".ws-hist-hit").first().scrollIntoViewIfNeeded();
    result.panelsAccessible.historySearch = await page.locator("#ws-hist-q").isVisible();
    result.panelsAccessible.composer = await page.locator(".ws-composer textarea").isVisible();
    const historyStatic = await page.evaluate(collectInPage);
    mergeStatic(historyStatic);
    await shot("history");

    // Used fonts for Korean question text (CDP used fonts; deterministic Hangul fixture).
    result.koreanFonts.question = await platformFonts(ctx, page, ".ws-hist-question");

    // History-tab focus pass: attach/remove/retry/history search/hit/older/composer/send.
    const histKeys = new Set<string>();
    const histStops = await tabPass(
      page,
      70,
      new Set(["attach", "remove", "retry", "historySearchInput", "historyHit", "historyOlder", "composer", "send", "searchConversations", "accountSettings"]),
      histKeys,
    );
    const allStops = [...filesStops, ...histStops];
    const seenStops = new Set<string>();
    for (const s of allStops) {
      const sig = JSON.stringify(s.info);
      if (seenStops.has(sig)) continue;
      seenStops.add(sig);
      const ring = ringReport(s.info as unknown as { outsideBg: string; ring: { source: string; outlineStyle: string; outlineWidth: string; outlineColor: string; boxShadow: string } | null });
      result.focus.push({ key: s.keys[0] ?? "other", keys: s.keys, stop: s.info, ring });
    }

    // ── Recovery of the failed upload (desktop keyboard / mobile touch) ─────
    const failedRemove = page.locator(".ws-attach-chip:has(.ws-attach-error) .ws-attach-remove");
    await failedRemove.scrollIntoViewIfNeeded();
    if (combo.width === 1280) {
      await failedRemove.focus();
      await page.keyboard.press("Enter");
    } else {
      await failedRemove.tap();
    }
    await page.waitForFunction(() => document.querySelectorAll(".ws-attach-chip").length === 1, undefined, { timeout: 10_000 });
    const recoveryInfo = (await page.evaluate(focusInfoInPage)) as Record<string, unknown> | null;
    const recoveryFocus = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      const cls = el && typeof el.className === "string" ? el.className : "";
      return {
        cls,
        tag: el?.tagName ?? "",
        label: String(el?.getAttribute("aria-label") || el?.textContent || "").trim().slice(0, 30),
        insideComposer: Boolean(el?.closest(".ws-composer")),
        isBody: !el || el === document.body,
      };
    });
    const sendEnabled = await page.evaluate(() => !(document.querySelector("button.ws-send") as HTMLButtonElement | null)?.disabled);
    result.recovery = {
      method: combo.width === 1280 ? "keyboard" : "touch",
      removed: true,
      focusAfterRemoval: `${recoveryFocus.tag}.${recoveryFocus.cls}${recoveryFocus.isBody ? " (body)" : ""} [${recoveryFocus.label}]`,
      focusInsideComposer: recoveryFocus.insideComposer && !recoveryFocus.isBody,
      sendEnabled,
      remainingChips: await page.locator(".ws-attach-chip").count(),
    };
    void recoveryInfo;
    // Send re-arms only after the explicit failure removal (while a failure is
    // unresolved it is disabled and therefore not in the Tab order) — measure its focus
    // ring now, from the keyboard.
    if (sendEnabled) {
      const recStops = await tabPass(page, 8, new Set(["send"]), new Set<string>());
      for (const st of recStops) {
        const ring = ringReport(st.info as unknown as { outsideBg: string; ring: { source: string; outlineStyle: string; outlineWidth: string; outlineColor: string; boxShadow: string } | null });
        result.focus.push({ key: st.keys[0] ?? "other", keys: st.keys, stop: st.info, ring });
      }
    }

    // ── Active turn: Stop control rendered (held runtime, then cancel) ─────
    const readyChip = page.locator(".ws-attach-chip").first();
    if ((await readyChip.locator(".ws-attach-remove").count()) > 0) {
      await readyChip.locator(".ws-attach-remove").scrollIntoViewIfNeeded();
      if (combo.width === 1280) {
        await readyChip.locator(".ws-attach-remove").focus();
        await page.keyboard.press("Enter");
      } else {
        await readyChip.locator(".ws-attach-remove").tap();
      }
      await page.waitForFunction(() => document.querySelectorAll(".ws-attach-chip").length === 0, undefined, { timeout: 10_000 });
    }
    await page.locator(".ws-composer textarea").scrollIntoViewIfNeeded();
    await page.locator(".ws-composer textarea").fill("HOLD-STOP visual measurement run");
    await page.locator("button.ws-send").click();
    await page.waitForSelector("button.ws-stop:not(.ws-hidden)", { timeout: 20_000 });
    const activeStatic = await page.evaluate(collectInPage);
    mergeTargets(activeStatic.targets);
    if (combo.width === 1280 && combo.size === "100" && combo.locale === "en") await shot("active-stop");
    // Cancel the held run so the fixture leaves no sleeping runtime behind.
    await page.locator("button.ws-stop").click();
    await page.waitForSelector("button.ws-stop.ws-hidden", { timeout: 10_000 }).catch(() => {});
  } finally {
    await ctx.close();
  }
  return result;
}

const maybe = test.skipIf(!chromium);

describe("visual usability — measured full app (synthetic fixture; skips without a browser)", () => {
  maybe(
    "measure 16 combos (375/1280 × light/dark × 100%/140% × EN/KO), write sanitized evidence, assert thresholds",
    async () => {
      const evidenceDir = process.env.CO_WORKSPACE_VISUAL_EVIDENCE_DIR ? `${process.env.CO_WORKSPACE_VISUAL_EVIDENCE_DIR}` : null;
      if (evidenceDir) {
        mkdirSync(join(evidenceDir, "shots"), { recursive: true });
        mkdirSync(dirname(join(evidenceDir, "measurements.json")), { recursive: true });
      }
      const browser = await chromium!.launch(browserLaunchOpts!);
      const collected: Array<ComboResult | null> = new Array(COMBOS.length).fill(null);
      try {
        // Independent contexts run in a small pool: each combo is its own browser
        // context/page with its own synthetic session; the fixture server is shared.
        let next = 0;
        await Promise.all(
          Array.from({ length: 4 }, async () => {
            for (;;) {
              const i = next++;
              if (i >= COMBOS.length) break;
              collected[i] = await measureCombo(browser, COMBOS[i]!, evidenceDir);
            }
          }),
        );
      } finally {
        await browser.close();
      }
      const results: ComboResult[] = collected.map((r, i) => {
        if (!r) throw new Error(`combo ${i} did not produce a measurement`);
        return r;
      });
      if (evidenceDir) {
        writeFileSync(join(evidenceDir, "measurements.json"), JSON.stringify({ stage: process.env.CO_WORKSPACE_VISUAL_EVIDENCE_STAGE ?? "run", combos: results }, null, 1));
      }

      const label = (r: ComboResult) => `${r.combo.width}px ${r.combo.theme} ${r.combo.size}% ${r.combo.locale}`;
      const failures: string[] = [];

      // 1. Touch targets: all measured actionable controls ≥24×24; primary ≥44×44.
      const requiredKeys = ["send", "attach", "removeReady", "retry", "removeFailed", "fileOpen", "fileDownload", "historySearchInput", "historySearchSubmit", "historyHit", "historyOlder", "tabFiles", "tabHistory", "searchConversations", "accountSettings", "topbarIconBtn", "appearanceSummary", "teamRow", "teamDelete", "stop"];
      for (const r of results) {
        const missing = requiredKeys.filter((k) => !r.targets.some((t) => t.key === k));
        if (missing.length) failures.push(`[missing controls] ${label(r)}: ${missing.join(", ")}`);
        for (const t of r.targets) {
          if (!t.meets24) failures.push(`[target<24] ${label(r)} ${t.key} ${t.w}×${t.h}`);
          else if (!t.meetsGoal) failures.push(`[target<${t.goal}] ${label(r)} ${t.key} ${t.w}×${t.h}`);
        }
        if (r.errors.length) failures.push(`[page errors] ${label(r)}: ${r.errors.join(" | ")}`);
      }

      // 2. Control boundary + text contrast.
      for (const r of results) {
        for (const b of r.borders) {
          if (parseFloat(b.borderWidth) < 1) continue; // borderless control (accent fill etc.)
          if (b.vsOwn < 3) failures.push(`[border<3 vs own bg] ${label(r)} ${b.key} ${b.borderColor} on ${b.ownBg} = ${b.vsOwn}`);
          if (b.vsOutside < 3) failures.push(`[border<3 vs outside] ${label(r)} ${b.key} ${b.borderColor} on ${b.outsideBg} = ${b.vsOutside}`);
        }
        for (const p of r.textPairs) {
          if (p.ratio < 4.5) failures.push(`[text<4.5] ${label(r)} ${p.key} ${p.fg} on ${p.bg} = ${p.ratio}`);
        }
      }

      // 3. Focus rings + logical order.
      for (const r of results) {
        const reached = new Set(r.focus.flatMap((s) => s.keys));
        for (const k of ["attach", "remove", "retry", "historySearchInput", "historyHit", "historyOlder", "composer", "send", "fileOpen", "fileDownload"]) {
          if (!reached.has(k)) failures.push(`[focus not reached] ${label(r)} ${k}`);
        }
        for (const s of r.focus) {
          if (!s.ring.present) failures.push(`[focus ring missing] ${label(r)} ${s.key} (${String(s.stop.tag)}.${String(s.stop.cls)})`);
          else if (s.ring.contrast === null || s.ring.contrast < 3) failures.push(`[focus ring<3] ${label(r)} ${s.key} ${String(s.ring.ringColor)} = ${s.ring.contrast}`);
        }
        // Logical order: history search field precedes a hit; a hit precedes "load older";
        // the composer textarea precedes Send.
        const idx = (k: string) => r.focus.findIndex((s) => s.keys.includes(k));
        if (idx("historySearchInput") < 0 || idx("historyHit") < 0 || idx("historySearchInput") >= idx("historyHit")) failures.push(`[focus order] ${label(r)} search field before hit`);
        if (idx("historyHit") < 0 || idx("historyOlder") < 0 || idx("historyHit") >= idx("historyOlder")) failures.push(`[focus order] ${label(r)} hit before older`);
        if (idx("composer") < 0 || idx("send") < 0 || idx("composer") >= idx("send")) failures.push(`[focus order] ${label(r)} composer before send`);
        if (idx("attach") < 0 || idx("send") < 0 || idx("attach") >= idx("send")) failures.push(`[focus order] ${label(r)} attach before send`);
      }

      // 4. Korean typography (ko combos): explicit fallbacks after the workspace font,
      // reading size preserved, metadata smaller, legible wrapped line-height, used font.
      for (const r of results.filter((x) => x.combo.locale === "ko")) {
        const t = r.typography as Record<string, string | number | null>;
        const productStack = r.koreanFontSetup.productFontFamily;
        if (!/^"?Inter"?,/.test(productStack)) failures.push(`[ko font order] ${label(r)} workspace font first: ${productStack}`);
        for (const fb of ["Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR"]) {
          if (!productStack.includes(fb)) failures.push(`[ko fallback missing] ${label(r)} ${fb}: ${productStack}`);
        }
        const stack = String(t.bodyFontFamily ?? "");
        if (!r.koreanFontSetup.fixtureLoaded || !stack.includes(`"${KOREAN_FIXTURE_FAMILY}"`)) {
          failures.push(`[ko fixture font] ${label(r)} not active: ${stack}`);
        }
        if (String(t.composerFontFamily ?? "") !== stack) failures.push(`[ko composer font] ${label(r)} composer stack differs`);
        const kf = r.koreanFonts.question;
        if (!kf.some((f) => /NanumGothic/i.test(f.family) && f.glyphs > 0)) failures.push(`[ko used font] ${label(r)} question fonts: ${kf.map((f) => `${f.family}(${f.glyphs})`).join(",") || "(none)"}`);
        if (Number(t.bodyFontSize) < 15) failures.push(`[reading size] ${label(r)} body font-size ${t.bodyFontSize}`);
        if (Number(t.composerFontSize) !== Number(t.bodyFontSize)) failures.push(`[reading size] ${label(r)} composer ${t.composerFontSize} != body ${t.bodyFontSize}`);
        if (Number(t.msgFontSize) < Number(t.bodyFontSize)) failures.push(`[reading size] ${label(r)} message ${t.msgFontSize} < body ${t.bodyFontSize}`);
        if (!(Number(t.metaFontSize) < Number(t.bodyFontSize))) failures.push(`[meta token] ${label(r)} meta ${t.metaFontSize} not smaller than body ${t.bodyFontSize}`);
        for (const key of ["questionLineHeightRatio", "excerptLineHeightRatio", "msgLineHeightRatio", "textareaLineHeightRatio"]) {
          if (!(Number(t[key]) >= 1.4)) failures.push(`[ko line-height] ${label(r)} ${key} = ${t[key]}`);
        }
        if (String(t.koreanWordBreak ?? "") !== "keep-all") failures.push(`[ko wrap] ${label(r)} word-break=${t.koreanWordBreak} overflow-wrap=${t.koreanOverflowWrap}`);
        const kff = r.koreanFonts.fileName;
        if (!kff.some((f) => /NanumGothic/i.test(f.family) && f.glyphs > 0)) failures.push(`[ko file font] ${label(r)} file-name fonts: ${kff.map((f) => `${f.family}(${f.glyphs})`).join(",") || "(none)"}`);
      }

      // 5. Overflow / cropping / panel access at 375, 1280 and 140%.
      for (const r of results) {
        if (r.doc.scrollWidth > r.doc.innerWidth + 1 || r.doc.bodyScrollWidth > r.doc.innerWidth + 1) {
          failures.push(`[horizontal overflow] ${label(r)} scrollWidth=${r.doc.scrollWidth} body=${r.doc.bodyScrollWidth} inner=${r.doc.innerWidth}`);
        }
        if (r.outOfViewport.length) failures.push(`[out of viewport] ${label(r)}: ${JSON.stringify(r.outOfViewport.slice(0, 3))}`);
        if (r.cropped.length) failures.push(`[cropped glyphs/text] ${label(r)}: ${JSON.stringify(r.cropped.slice(0, 3))}`);
        if (!r.panelsAccessible.historySearch || !r.panelsAccessible.composer || !r.panelsAccessible.filesPanel) failures.push(`[panel access] ${label(r)}: ${JSON.stringify(r.panelsAccessible)}`);
      }

      // 6. Recovery: focus lands on a meaningful control, composer usable, Send re-arms.
      for (const r of results) {
        if (!r.recovery.removed || !r.recovery.focusInsideComposer || r.recovery.sendEnabled !== true || r.recovery.remainingChips !== 1) {
          failures.push(`[recovery] ${label(r)} ${JSON.stringify(r.recovery)}`);
        }
      }

      if (failures.length) {
        throw new Error(`visual usability failures (${failures.length}):\n` + failures.slice(0, 60).join("\n") + (failures.length > 60 ? `\n… +${failures.length - 60} more` : ""));
      }
    },
    240_000,
  );
});
