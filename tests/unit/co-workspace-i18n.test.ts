/**
 * co-workspace web UI i18n tests (다국어 지원, 2026-12-19).
 *
 * Layers:
 *   - catalog hygiene: flat dot keys; en = source of truth; every en key has a non-empty
 *     ko translation and ko has no stray keys; catalog values carry no HTML/script;
 *   - resolution: normalizeLocale (BCP 47 primary subtag), detectLocale precedence
 *     (stored > browser > en), interpolate, translate fallback chain (locale → en → key),
 *     makeT, localize recency; locale-aware Intl formatting/collation;
 *   - coverage: every data-i18n* attribute in login.html / index.html / admin.html and
 *     every literal tr("…") call in the web modules resolves in BOTH catalogs — a typo'd
 *     or missing key fails here instead of rendering the raw key in the browser;
 *   - server: /i18n.js served no-cache; /admin/atlas/i18n.js admin-gated (401/403/404
 *     flag semantics like every Atlas asset).
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CATALOGS,
  HTML_LANG_TAGS,
  LOCALES,
  LOCALE_STORAGE_KEY,
  SOURCE_LOCALE,
  collatorFor,
  detectLocale,
  fillLanguageSelect,
  formatDateTime,
  formatNumber,
  interpolate,
  makeT,
  normalizeLocale,
  readLocale,
  setDocumentLocale,
  translate,
  writeLocale,
} from "../../services/co-workspace/web/i18n.js";
import { switcherDisplayName, switcherStatus, switcherEmptyText } from "../../services/co-workspace/web/team-switcher.js";
import { teamsModel, exploreAlerts, assetEvidenceRows, lifecycleChipModel } from "../../services/co-workspace/web/app/views.js";
import { loadConfig } from "../../services/co-workspace/src/config";
import { handleRequest } from "../../services/co-workspace/src/server";
import { createState } from "../../services/co-workspace/src/state";

const WEB = join(import.meta.dir, "..", "..", "services", "co-workspace", "web");
const ROOTS: string[] = [];
const CLOSEABLE: Array<{ close(): void }> = [];

afterAll(() => {
  for (const h of CLOSEABLE) {
    try {
      h.close();
    } catch {
      /* best effort */
    }
  }
  for (const d of ROOTS) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

// ── Catalog hygiene ─────────────────────────────────────────────────────────

describe("catalogs — en source of truth, full parity for every shipped locale", () => {
  test("en, ko, ja and es expose the exact same key set", () => {
    const enKeys = Object.keys(CATALOGS.en).sort();
    expect(enKeys.length).toBeGreaterThan(150);
    for (const { code } of LOCALES) {
      if (code === SOURCE_LOCALE) continue;
      const keys = Object.keys(CATALOGS[code]).sort();
      const missing = enKeys.filter((k) => !keys.includes(k));
      const stray = keys.filter((k) => !enKeys.includes(k));
      expect(missing, `${code} missing keys`).toEqual([]);
      expect(stray, `${code} stray keys`).toEqual([]);
    }
  });

  test("every key is a flat dot-namespaced key and every value is a non-empty string", () => {
    // recency.<bucket> keys embed the app-helpers bucket labels verbatim ("Previous 7
    // days") — the one family allowed spaces in its final segment.
    for (const { code } of LOCALES) {
      for (const [key, value] of Object.entries(CATALOGS[code])) {
        // Error codes carry underscores (admin.err.self_lockout).
        const pattern = key.startsWith("recency.") ? /^recency\.[A-Za-z0-9 ]+$/ : /^[a-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;
        expect(key, key).toMatch(pattern);
        expect(typeof value, `${code}:${key}`).toBe("string");
        expect(value.trim().length, `${code}:${key}`).toBeGreaterThan(0);
      }
    }
  });

  test("every translation keeps the exact en placeholder set", () => {
    const varsOf = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    for (const [key, enValue] of Object.entries(CATALOGS.en)) {
      const expected = varsOf(enValue);
      for (const { code } of LOCALES) {
        if (code === SOURCE_LOCALE) continue;
        expect(varsOf(CATALOGS[code][key]), `${code}:${key}`).toBe(expected);
      }
    }
  });

  test("translations actually differ from English outside shared tokens", () => {
    // A few keys are intentionally identical (product name, symbols) — everything else
    // must be translated: no accidental copy of the English catalog into another locale.
    const enKeys = Object.keys(CATALOGS.en);
    for (const { code } of LOCALES) {
      if (code === SOURCE_LOCALE) continue;
      const shared = enKeys.filter((k) => CATALOGS.en[k] === CATALOGS[code][k]);
      expect(shared.length, `${code} identical-to-English keys`).toBeLessThan(enKeys.length * 0.15);
    }
  });

  test("catalog values carry no HTML/script injection surface", () => {
    // workspace.projectLine is the single intentional markup template (own <b> around the
    // escaped project name for the legacy innerHTML header); everything else is plain text
    // set through textContent/esc(). Assert: no <script, no event handlers, and only the
    // allowlisted key contains angle brackets.
    for (const { code } of LOCALES) {
      for (const [key, value] of Object.entries(CATALOGS[code])) {
        expect(value, `${code}:${key}`).not.toMatch(/<script|onerror=|onclick=/i);
        if (key !== "workspace.projectLine") expect(value, `${code}:${key}`).not.toMatch(/[<>]/);
      }
    }
  });

  test("file status and download copy is present in English, Korean, Japanese and Spanish", () => {
    const keys = [
      "workspace.filesLoading",
      "workspace.refreshingFiles",
      "workspace.filesLoaded",
      "workspace.noFilesInFolder",
      "workspace.filesUnavailable",
      "workspace.filesDiscoveryFailed",
      "workspace.filesInvalidResponse",
      "workspace.filesGenerationUnverified",
      "workspace.refreshFiles",
      "workspace.filesParentFolder",
      "workspace.retry",
      "workspace.downloadingShort",
      "workspace.downloadPendingAria",
      "workspace.downloadRetryAria",
      "workspace.downloadPending",
      "workspace.downloadFailed",
      "workspace.downloadFailedKnown",
    ];
    for (const key of keys) {
      expect(typeof CATALOGS.en[key], key).toBe("string");
      for (const code of ["ko", "ja", "es"] as const) {
        expect(typeof CATALOGS[code][key], `${code}:${key}`).toBe("string");
        expect(CATALOGS[code][key], `${code}:${key}`).not.toBe(CATALOGS.en[key]);
      }
    }
  });

  test("LOCALES list is well-formed; en is marked as the source; ja and es are shipped", () => {
    expect(LOCALES.map((l) => l.code)).toContain("en");
    expect(LOCALES.map((l) => l.code)).toContain("ko");
    expect(LOCALES.map((l) => l.code)).toContain("ja");
    expect(LOCALES.map((l) => l.code)).toContain("es");
    for (const l of LOCALES) {
      expect(l.label.length).toBeGreaterThan(0);
      expect(["ltr", "rtl"]).toContain(l.dir);
      expect(HTML_LANG_TAGS[l.code], l.code).toBe(l.code);
    }
    expect(SOURCE_LOCALE).toBe("en");
    expect(LOCALES.find((l) => l.code === "ja")?.label).toBe("日本語");
    expect(LOCALES.find((l) => l.code === "es")?.label).toBe("Español");
  });
});

// ── Resolution ──────────────────────────────────────────────────────────────

describe("locale resolution and translation", () => {
  test("normalizeLocale matches the BCP 47 primary subtag", () => {
    expect(normalizeLocale("ko")).toBe("ko");
    expect(normalizeLocale("ko-KR")).toBe("ko");
    expect(normalizeLocale("KO_kr")).toBe("ko");
    expect(normalizeLocale("en-US")).toBe("en");
    expect(normalizeLocale("ja")).toBe("ja");
    expect(normalizeLocale("ja-JP")).toBe("ja");
    expect(normalizeLocale("es-MX")).toBe("es");
    expect(normalizeLocale("ES_es")).toBe("es");
    expect(normalizeLocale("fr")).toBeNull();
    expect(normalizeLocale(undefined)).toBeNull();
    expect(normalizeLocale("")).toBeNull();
  });

  test("detectLocale precedence: stored supported choice > browser order > source", () => {
    expect(detectLocale(["ko-KR"], "en")).toBe("en"); // stored wins
    expect(detectLocale(["en-US"], "ko")).toBe("ko");
    expect(detectLocale(["fr-FR", "ko-KR", "en-US"], "")).toBe("ko"); // first supported browser lang
    expect(detectLocale(["ja-JP", "en-US"], "")).toBe("ja");
    expect(detectLocale(["es-MX"], "")).toBe("es");
    expect(detectLocale(["fr-FR"], "")).toBe("en"); // no supported match → source
    expect(detectLocale("ko-KR", null)).toBe("ko"); // single-string browser input tolerated
    expect(detectLocale("ja-JP", null)).toBe("ja");
    expect(detectLocale("es-ES", null)).toBe("es");
  });

  test("settings helpers: picker lists every shipped locale and sets html lang", () => {
    const opts: Array<{ value: string; textContent: string }> = [];
    const select = { textContent: "", value: "", appendChild(o: { value: string; textContent: string }) { opts.push(o); } };
    const doc = {
      createElement: () => ({ value: "", textContent: "" }),
      documentElement: { lang: "", dir: "" },
    };
    fillLanguageSelect(select as never, "es-MX", doc as never);
    expect(opts.map((o) => o.value)).toEqual(["en", "ko", "ja", "es"]);
    expect(opts.map((o) => o.textContent)).toEqual(["English", "한국어", "日本語", "Español"]);
    expect(select.value).toBe("es");
    setDocumentLocale(doc as never, "ja");
    expect(doc.documentElement.lang).toBe("ja");
    expect(doc.documentElement.dir).toBe("ltr");
    setDocumentLocale(doc as never, "es");
    expect(doc.documentElement.lang).toBe("es");
  });

  test("interpolate replaces placeholders; unknown placeholders stay literal", () => {
    expect(interpolate('No teams match "{query}".', { query: "abc" })).toBe('No teams match "abc".');
    expect(interpolate("{a}-{b}", { a: 1, b: 0 })).toBe("1-0"); // falsy values interpolate
    expect(interpolate("{a}-{b}", { a: 1 })).toBe("1-{b}"); // missing var stays readable
    expect(interpolate("plain", undefined)).toBe("plain");
  });

  test("translate falls back: locale → en → key", () => {
    expect(translate("ko", "login.signIn")).toBe("로그인");
    expect(translate("en", "login.signIn")).toBe("Sign in");
    expect(translate("ja", "login.signIn")).toBe("サインイン");
    expect(translate("ja-JP", "workspace.send")).toBe("送信");
    expect(translate("es", "login.signIn")).toBe("Iniciar sesión");
    expect(translate("es-MX", "workspace.send")).toBe("Enviar");
    // Unknown locale code → normalized to source:
    expect(translate("fr", "login.signIn")).toBe("Sign in");
    // Missing key → the key itself (visible, never blank):
    expect(translate("ko", "no.such.key")).toBe("no.such.key");
    expect(translate("ja", "no.such.key")).toBe("no.such.key");
    expect(translate("es", "no.such.key")).toBe("no.such.key");
    expect(translate("ko", "teams.noMatches", { query: "x" })).toContain("x");
    expect(translate("ja", "teams.noMatches", { query: "x" })).toContain("x");
    expect(translate("es", "teams.noMatches", { query: "x" })).toContain("x");
  });

  test("makeT binds the locale", () => {
    const tKo = makeT("ko-KR");
    const tEn = makeT("en");
    const tJa = makeT("ja-JP");
    const tEs = makeT("es-MX");
    expect(tKo("workspace.send")).toBe("전송");
    expect(tEn("workspace.send")).toBe("Send");
    expect(tJa("workspace.send")).toBe("送信");
    expect(tEs("workspace.send")).toBe("Enviar");
    expect(tKo("teams.turns", { count: 3 })).toContain("3");
    expect(tJa("teams.turns", { count: 3 })).toContain("3");
    expect(tEs("teams.turns", { count: 3 })).toContain("3");
  });

  test("storage round-trip: readLocale / writeLocale + normalize on write", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    };
    expect(readLocale(storage)).toBe("");
    writeLocale(storage, "ko-KR");
    expect(map.get(LOCALE_STORAGE_KEY)).toBe("ko");
    expect(readLocale(storage)).toBe("ko");
    writeLocale(storage, "ja-JP");
    expect(map.get(LOCALE_STORAGE_KEY)).toBe("ja");
    expect(readLocale(storage)).toBe("ja");
    writeLocale(storage, "es-MX");
    expect(map.get(LOCALE_STORAGE_KEY)).toBe("es");
    expect(readLocale(storage)).toBe("es");
    writeLocale(storage, "xx");
    expect(map.get(LOCALE_STORAGE_KEY)).toBe("en"); // unsupported → source
  });

  test("formatNumber / formatDateTime / collatorFor use the explicit locale", () => {
    expect(formatNumber("en", 1234567)).toBe("1,234,567");
    expect(formatNumber("ko", 1234567)).toBe("1,234,567"); // ko uses comma grouping too
    // Unshipped locale codes collapse to the source locale (en formatting, NOT de):
    expect(formatNumber("de", 1234567)).toBe("1,234,567");
    const d = new Date(Date.UTC(2026, 11, 19, 12, 0, 0));
    const enDate = formatDateTime("en", d, { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
    const koDate = formatDateTime("ko", d, { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
    expect(enDate).toContain("2026");
    expect(koDate).toContain("2026");
    expect(koDate).not.toBe(enDate); // locale-specific month naming
    expect(formatDateTime("ko", "not-a-date")).toBe("");
    // collator: explicit locale sorts Korean strings (가 < 나)
    expect(["나", "가"].sort(collatorFor("ko").compare)).toEqual(["가", "나"]);
  });
});

// ── Surface coverage: every key the pages reference exists in EVERY catalog ──

describe("coverage — every referenced key resolves in en, ko, ja AND es", () => {
  const htmlFiles = ["login.html", "index.html", "admin.html"];
  const shipped = () => LOCALES.map((l) => l.code);

  test("every data-i18n* attribute in the served HTML resolves", () => {
    const attrRe = /data-i18n(?:-placeholder|-title|-aria-label)?="([^"]+)"/g;
    let count = 0;
    for (const file of htmlFiles) {
      const html = readFileSync(join(WEB, file), "utf8");
      for (const m of html.matchAll(attrRe)) {
        count++;
        const key = m[1]!;
        for (const code of shipped()) {
          expect(CATALOGS[code][key], `${file}:${key} (${code})`).toBeTruthy();
        }
      }
    }
    expect(count).toBeGreaterThan(30);
  });

  test("every literal tr(\"key\") / t(\"key\") call in web JS resolves", () => {
    const jsFiles = [
      "team-switcher.js",
      "admin.js",
      "app/shell.js",
      "app/views.js",
      "ws/shell.js",
      "ws/teams.js",
      "ws/chat.js",
      "ws/artifacts.js",
      "ws/account.js",
      "ws/voice.js",
    ];
    let count = 0;
    for (const file of jsFiles) {
      const src = readFileSync(join(WEB, file), "utf8");
      for (const m of src.matchAll(/\b(?:tr|t)\(\s*"([a-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+)"/g)) {
        count++;
        const key = m[1]!;
        for (const code of shipped()) {
          expect(CATALOGS[code][key], `${file}:${key} (${code})`).toBeTruthy();
        }
      }
    }
    // Also the inline module scripts of the HTML pages (they define `tr`).
    for (const file of ["login.html", "index.html"]) {
      const html = readFileSync(join(WEB, file), "utf8");
      for (const m of html.matchAll(/\b(?:tr|t)\(\s*"([a-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+)"/g)) {
        count++;
        const key = m[1]!;
        for (const code of shipped()) {
          expect(CATALOGS[code][key], `${file}:${key} (${code})`).toBeTruthy();
        }
      }
    }
    expect(count).toBeGreaterThan(80);
  });

  test("pages wire the locale-aware Intl helpers (design i18n follow-up: numbers, dates, collation)", () => {
    const read = (f) => readFileSync(join(WEB, f), "utf8");
    const admin = read("admin.js");
    expect(admin).toContain("formatNumber(locale, Number(n ?? 0))");
    expect(admin).toContain("formatDateTime(locale,");
    expect(admin).not.toContain('toLocaleString("en-US")');
    const idx = read("index.html");
    expect(idx).toContain("collatorFor(locale).compare");
    expect(idx).not.toMatch(/a\.localeCompare\(b\)/);
    expect(idx).toContain("getLocale: () => locale");
    expect(idx).toContain("formatDateTime(locale, t.at");
    const switcher = read("team-switcher.js");
    expect(switcher).toContain("collatorFor(locale)");
    expect(switcher).not.toMatch(/\.localeCompare\(/);
    const layout = read("app/topology-layout.js");
    expect(layout).toContain("collatorFor(opts.locale");
    expect(layout).not.toContain("localeCompare");
    const views = read("app/views.js");
    expect(views).toContain("formatDateTime(locale,");
    expect(views).toContain("layoutTopology(support.hubs, support.assets, { locale })");
    const wsArt = read("ws/artifacts.js");
    expect(wsArt).toContain("formatDateTime(app.locale()");
    // Conversation-resume slice 1 narrowed the history view to answer excerpts
    // (seq/at/finalText only — "return only the fields the workspace needs"), so the
    // artifacts panel no longer renders token counts: no formatNumber usage there.
    const wsAcc = read("ws/account.js");
    expect(wsAcc).toContain("formatDateTime(app.locale()");
  });

  test("admin.js ERROR_TEXT codes map to admin.err.<code> catalog keys in every locale", () => {
    const src = readFileSync(join(WEB, "admin.js"), "utf8");
    const block = src.slice(src.indexOf("const ERROR_TEXT = {"), src.indexOf("};", src.indexOf("const ERROR_TEXT = {")));
    const codes = [...block.matchAll(/^\s*([a-z_]+):/gm)].map((m) => m[1]!);
    expect(codes.length).toBeGreaterThan(10);
    for (const code of codes) {
      for (const { code: loc } of LOCALES) {
        expect(CATALOGS[loc][`admin.err.${code}`], `admin.err.${code} (${loc})`).toBeTruthy();
      }
    }
  });

  test("admin.js TITLES map values are resolvable catalog keys", () => {
    const src = readFileSync(join(WEB, "admin.js"), "utf8");
    const block = src.slice(src.indexOf("const TITLES = {"), src.indexOf("};", src.indexOf("const TITLES = {")));
    const keys = [...block.matchAll(/"([a-z][A-Za-z0-9.]*)"/g)].map((m) => m[1]!);
    expect(keys.length).toBe(8);
    for (const key of keys) {
      for (const { code } of LOCALES) {
        expect(CATALOGS[code][key], `${key} (${code})`).toBeTruthy();
      }
    }
  });

  test("pages expose the language picker element", () => {
    for (const file of ["login.html", "index.html"]) {
      expect(readFileSync(join(WEB, file), "utf8"), file).toContain('id="langSel"');
    }
    expect(readFileSync(join(WEB, "admin.html"), "utf8")).toContain('id="langSel"');
    // Atlas picker is built in shell.js (select.atlas-lang)
    expect(readFileSync(join(WEB, "app", "shell.js"), "utf8")).toContain("atlas-lang");
  });
});

// ── Localized rendering through the pure models ─────────────────────────────

describe("localized UI strings via pure models (ko translations reach the views)", () => {
  const tKo = makeT("ko");

  test("switcher pure helpers translate via the injected translator (English default kept)", () => {
    expect(switcherStatus({ status: "ready" }, tKo).label).toBe("준비됨");
    expect(switcherStatus({ status: "provisioning" }, tKo).label).toBe("프로비저닝 중");
    expect(switcherStatus({ status: "ready" }).label).toBe("ready"); // no translator → English
    expect(switcherDisplayName({ status: "failed" }, tKo)).toBe("실패한 팀");
    expect(switcherEmptyText(0, "", tKo)).toBe("아직 팀이 없습니다 — 하나 만들어 시작하세요.");
    expect(switcherEmptyText(2, "zzz", tKo)).toContain("zzz");
  });

  test("Atlas models translate: teams empty states, alerts, evidence rows, lifecycle chips", () => {
    const empty = teamsModel({ teams: [], tr: tKo });
    expect(empty.emptyState?.text).toContain("아직 팀이 없습니다");
    const noMatch = teamsModel({ teams: [{ tenantId: "t", variant: "co-architect", status: "ready" }], filter: "zz", tr: tKo });
    expect(noMatch.emptyState?.text).toContain("zz");
    const alerts = exploreAlerts({ topology: { status: "unavailable", error: "boom" }, spoke: { manifestStatus: "ok" }, hubs: [], assets: [] }, tKo);
    expect(alerts.some((a) => a.text.includes("지원 토폴로지를 사용할 수 없음"))).toBe(true);
    const rows = assetEvidenceRows({
      asset: "accessibility-audit",
      domain: "co-design",
      hubVariant: "co-design",
      category: "hub-doctrine",
      declared: { registryMinimum: "1.1.0", manifestMinimum: "1.0.0", disagree: true },
      observed: { canonical: "present", version: "1.1.0", consumerCopy: "not-present" },
      status: "observed",
      evidence: { registry: null, manifestSource: "templates/co-architect/variant.json" },
    }, { path: "docs/workspace-schema.json", revisionMs: 0, fetchedAtMs: 0 }, tKo);
    const flat = rows.flat().join(" | ");
    expect(flat).toContain("도메인 (허브)");
    expect(flat).toContain("별도 표기"); // the conflict row's Korean value
    expect(flat).toContain("정본 전용 소비자");
    expect(lifecycleChipModel({ source: "present", operationalState: "UNAVAILABLE" }, tKo).label).toBe("불가용");
    expect(lifecycleChipModel({ source: "absent", operationalState: null }, tKo).label).toBe("미검증");
  });

  test("Japanese and Spanish translations reach the switcher, settings and Atlas models", () => {
    for (const [locale, expected] of [
      ["ja", { ready: "準備完了", failed: "失敗", chip: "利用不可", empty: "チームはまだありません" }],
      ["es", { ready: "listo", failed: "fallido", chip: "no disponible", empty: "Aún no hay equipos" }],
    ] as const) {
      const t = makeT(locale);
      expect(switcherStatus({ status: "ready" }, t).label).toBe(expected.ready);
      expect(switcherStatus({ status: "failed" }, t).label).toBe(expected.failed);
      expect(switcherDisplayName({ status: "failed" }, t)).toBe(translate(locale, "teams.failedTeam"));
      expect(lifecycleChipModel({ source: "present", operationalState: "UNAVAILABLE" }, t).label).toBe(expected.chip);
      const empty = teamsModel({ teams: [], tr: t });
      expect(empty.emptyState?.text).toContain(expected.empty);
    }
  });
});

// ── Server routes ───────────────────────────────────────────────────────────

function makeState(name: string, env: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), `gw-i18n-${name}-`));
  ROOTS.push(root);
  const state = createState(
    loadConfig({
      CO_WORKSPACE_DATA_DIR: join(root, "data"),
      CO_WORKSPACE_WORKSPACE_DIR: join(root, "ws"),
      CO_WORKSPACE_VARIANTS: "co-architect",
      CO_WORKSPACE_LOGIN_REQUIRED: "false",
      ...env,
    }),
  );
  for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) CLOSEABLE.push(store);
  return state;
}

function send(state: ReturnType<typeof makeState>, path: string, token?: string): Promise<Response> {
  const headers: Record<string, string> = {};
  if (token) headers.cookie = `gw_session=${token}`;
  return handleRequest(state, new Request(`http://127.0.0.1${path}`, { headers }));
}

describe("/i18n.js serving (both entry points)", () => {
  test("GET /i18n.js serves the module no-cache", async () => {
    const state = makeState("public");
    const res = await send(state, "/i18n.js");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/javascript");
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(await res.text()).toContain("export function translate");
  });

  test("GET /admin/atlas/i18n.js is admin-gated + flag-gated like every Atlas asset", async () => {
    const state = makeState("atlas", { CO_WORKSPACE_ATLAS_ENABLED: "true" });
    // signed-out → 401
    expect((await send(state, "/admin/atlas/i18n.js")).status).toBe(401);
    // non-admin → uniform 403
    const user = state.users.createUser({ email: "u@i18n.test", name: "U", password: "password-1", role: "user" })!;
    const userTok = state.users.createSession(user.id);
    const denied = await send(state, "/admin/atlas/i18n.js", userTok);
    expect(denied.status).toBe(403);
    expect(await denied.text()).toBe(JSON.stringify({ error: "forbidden" }, null, 2));
    // admin → 200 no-store module
    const admin = state.users.createUser({ email: "a@i18n.test", name: "A", password: "password-1", role: "admin" })!;
    const adminTok = state.users.createSession(admin.id);
    const ok = await send(state, "/admin/atlas/i18n.js", adminTok);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("no-store");
    expect(await ok.text()).toContain("LOCALES");
    // flag off → 404 for the admin
    const off = makeState("atlas-off");
    const admin2 = off.users.createUser({ email: "a2@i18n.test", name: "A2", password: "password-1", role: "admin" })!;
    expect((await send(off, "/admin/atlas/i18n.js", off.users.createSession(admin2.id))).status).toBe(404);
  });
});
