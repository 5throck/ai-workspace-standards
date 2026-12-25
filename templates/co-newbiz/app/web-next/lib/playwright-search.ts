// Playwright headless web-search fallback (2026-09-15 사용자 요청) — Tavily 쿼터
// 초과(HTTP 432) 등 유료 검색 API를 쓸 수 없을 때, 시스템 Chrome을 headless로
// 띄워 DuckDuckGo HTML 결과 페이지에서 검색 근거를 수집한다. playwright-core는
// 브라우저를 내려받지 않고 시스템 설치 Chrome을 재사용한다(CHROME_PATH 또는
// 플랫폼별 기본 경로). 파싱 대상은 JS 없이 렌더되는 html.duckduckgo.com/html/
// 이므로 headless에서도 안정적이다. 실패 시 항상 [] — 호출자가 결정론 폴백으로
// 떨어지는 기존 계약을 유지한다.
import type { WebSource } from "./web-research.ts";
import { DOMESTIC_LOCALE, type SearchLocaleProfile } from "./s1-search-locale.ts";
import { assertIntegrationAllowed } from "./training/profile.ts";
import { stripTags } from "./text-sanitize.ts";

// 테스트 시임 — 실제 Chrome 기동·네트워크 호출 없이 회귀 테스트를 단일하게
// 만든다(web-research.ts의 setWebResearchOverrideForTests와 같은 취지).
// 프로덕션 코드는 이 함수를 호출하지 않는다.
let testOverride: WebSource[] | null = null;
export function setPlaywrightSearchOverrideForTests(sources: WebSource[] | null): void {
  testOverride = sources;
}

export function hasPlaywrightOverrideForTests(): boolean {
  return testOverride !== null;
}

export type PlaywrightStatus = "ok" | "empty" | "unavailable" | "blocked";

export const PLAYWRIGHT_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

/** Pure context options for browser.newContext — exported so tests can pin locale wiring without launching Chrome. */
export function buildPlaywrightContextOptions(locale?: SearchLocaleProfile): {
  userAgent: string;
  locale: string;
  extraHTTPHeaders: { "Accept-Language": string };
} {
  const profile = locale ?? DOMESTIC_LOCALE;
  return {
    userAgent: PLAYWRIGHT_USER_AGENT,
    locale: profile.playwrightLocale || DOMESTIC_LOCALE.playwrightLocale,
    extraHTTPHeaders: { "Accept-Language": profile.acceptLanguage || "ko,en;q=0.8" },
  };
}

function findChromeBinary(): string | null {
  if (process.env.CHROME_PATH?.trim()) return process.env.CHROME_PATH.trim();
  // Do not probe the filesystem here: under Next/Turbopack, broad fs probes in
  // a route dependency can make output-file tracing think the whole project is
  // relevant. Return the conventional path for the current platform and let
  // chromium.launch fail softly below when Chrome is absent.
  if (process.platform === "darwin") return "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (process.platform === "linux") {
    return process.env.CI ? "/usr/bin/google-chrome" : "/usr/bin/google-chrome-stable";
  }
  return null;
}

/** DuckDuckGo HTML 결과 1페이지를 파싱한다 — 순수 함수(테스트 가능). */
export function parseDuckDuckGoHtml(html: string, limit: number): WebSource[] {
  const out: WebSource[] = [];
  // 결과 블록: <a rel="nofollow" class="result__a" href="...">TITLE</a> ... <a class="result__snippet" ...>SNIPPET</a>
  const linkRe = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  const snippetRe = /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
  const decode = (s: string) =>
    stripTags(s, "", 1)
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#x27;|&#39;/g, "'")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ")
      .trim();
  const titles: Array<{ url: string; title: string }> = [];
  for (let m = linkRe.exec(html); m !== null; m = linkRe.exec(html)) {
    let url = m[1];
    // DDG uses a redirect wrapper (/l/?uddg=<encoded>) — recover the real URL.
    const uddg = url.match(/[?&]uddg=([^&]+)/);
    if (uddg) url = decodeURIComponent(uddg[1]);
    if (!/^https?:\/\//.test(url)) continue;
    titles.push({ url, title: decode(m[2]) });
  }
  const snippets: string[] = [];
  for (let m = snippetRe.exec(html); m !== null; m = snippetRe.exec(html)) snippets.push(decode(m[1]));
  for (let i = 0; i < titles.length && out.length < limit; i++) {
    out.push({
      title: titles[i].title || titles[i].url,
      url: titles[i].url,
      snippet: (snippets[i] ?? "").slice(0, 400),
    });
  }
  return out;
}

/** Search multiple queries with Playwright headless (system Chrome) to collect evidence.
 * The search engine is the DuckDuckGo HTML endpoint — least aggressive scraping block
 * and stable result markup. The browser starts once per batch and is cleaned up afterward. */
export async function playwrightSearch(
  queries: string[],
  limit = 10,
  locale?: SearchLocaleProfile,
): Promise<WebSource[]> {
  return (await playwrightSearchDetailed(queries, limit, locale)).sources;
}

/** Same search with an outcome status for the web-research provider chain:
 * unavailable = no Chrome / playwright-core / launch failure, blocked = DDG bot-challenge page, empty = no results. */
export async function playwrightSearchDetailed(
  queries: string[],
  limit = 10,
  locale?: SearchLocaleProfile,
): Promise<{ sources: WebSource[]; status: PlaywrightStatus }> {
  assertIntegrationAllowed();
  if (testOverride) return { sources: testOverride.slice(0, limit), status: testOverride.length > 0 ? "ok" : "empty" };
  const chromeBinary = findChromeBinary();
  if (!chromeBinary || queries.length === 0) return { sources: [], status: "unavailable" };
  let chromium: typeof import("playwright-core").chromium;
  try {
    // Keep the optional Playwright fallback outside Turbopack's static module
    // graph. A literal dynamic import("playwright-core") is enough for Next to
    // trace the whole browser package and emit NFT warnings even though this
    // function is a best-effort server-only fallback.
    const dynamicImport = new Function("specifier", "return import(specifier)") as <T>(specifier: string) => Promise<T>;
    ({ chromium } = await dynamicImport<typeof import("playwright-core")>("playwright-core"));
  } catch {
    console.error("playwright-search: playwright-core not installed — skipping headless fallback");
    return { sources: [], status: "unavailable" };
  }
  let browser: import("playwright-core").Browser | null = null;
  const merged: WebSource[] = [];
  const seen = new Set<string>();
  let challenged = false;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: chromeBinary,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    const context = await browser.newContext(buildPlaywrightContextOptions(locale));
    const page = await context.newPage();
    for (const q of queries) {
      if (merged.length >= limit) break;
      try {
        await page.goto(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, {
          timeout: 20_000,
          waitUntil: "domcontentloaded",
        });
        const html = await page.content();
        if (!/result__a/.test(html) && /anomaly|challenge|captcha|unusual traffic/i.test(html)) challenged = true;
        for (const s of parseDuckDuckGoHtml(html, limit)) {
          if (seen.has(s.url)) continue;
          seen.add(s.url);
          merged.push(s);
          if (merged.length >= limit) break;
        }
      } catch (err) {
        // One query failure does not block the remaining queries.
        console.error(
          `playwright-search failed for query "${q.slice(0, 60)}":`,
          err instanceof Error ? err.message : err,
        );
      }
    }
    await context.close();
  } catch (err) {
    console.error("playwright-search launch failed:", err instanceof Error ? err.message : err);
    return { sources: merged, status: merged.length > 0 ? "ok" : "unavailable" };
  } finally {
    await browser?.close().catch(() => {});
  }
  return { sources: merged, status: merged.length > 0 ? "ok" : challenged ? "blocked" : "empty" };
}
