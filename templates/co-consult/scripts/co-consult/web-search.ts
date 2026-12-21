#!/usr/bin/env bun
/**
 * co-consult web-search fallback — provider-chain search when the platform's
 * web-search tool/quota is unavailable.
 *
 * @version 1.0.1
 * Provider chain: Tavily (TAVILY_API_KEY) -> Brave Search (BRAVE_SEARCH_API_KEY)
 * -> Serper (SERPER_API_KEY) -> DuckDuckGo HTML/Lite (no key, best effort,
 * WEB_SEARCH_DDG_ENABLED=0/false/off disables) -> Google News RSS (no key,
 * best-effort news search) -> Bing HTML (no key, best-effort).
 * Keys are read from the repo-root .env (gitignored) or the process environment;
 * values are never printed.
 *
 * Usage:
 *   bun scripts/co-consult/web-search.ts "<query>" [--count N] [--locale ko|en] [--provider tavily|brave|serper|ddg|gnews|bing] [--json]
 * @module co-consult/web-search
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

export interface WebSource {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchLocale {
  code: "ko" | "en";
  gl: string;
  hl: string;
  braveCountry: string;
  acceptLanguage: string;
}

export interface ProviderAttempt {
  provider: string;
  status: "ok" | "empty" | "quota_exceeded" | "http_error" | "blocked" | "no_key" | "disabled" | "timeout";
  http?: number;
  resultCount?: number;
  detail?: string;
}

export interface SearchResult {
  ok: boolean;
  query: string;
  locale: SearchLocale;
  provider: string | null;
  sources: WebSource[];
  attempts: ProviderAttempt[];
}

type ProviderName = "tavily" | "brave" | "serper" | "ddg" | "gnews" | "bing";
const PROVIDER_ORDER: ProviderName[] = ["tavily", "brave", "serper", "ddg", "gnews", "bing"];
const DDG_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const TIMEOUT_MS = 15_000;

export function parseDotEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "").trim();
    }
    out[m[1]] = value;
  }
  return out;
}

function loadRootEnv(): Record<string, string> {
  const root = resolve(dirname(import.meta.dir), "..");
  const dotEnvPath = resolve(root, ".env");
  const fromFile = existsSync(dotEnvPath) ? parseDotEnv(readFileSync(dotEnvPath, "utf-8")) : {};
  const merged: Record<string, string> = { ...fromFile };
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && value.trim() !== "") merged[key] = value;
  }
  return merged;
}

export function resolveSearchLocale(query: string, explicit?: string): SearchLocale {
  const detected = explicit?.trim().toLowerCase() || (/[가-힣]/.test(query) ? "ko" : "en");
  if (detected === "ko") {
    return { code: "ko", gl: "kr", hl: "ko", braveCountry: "KR", acceptLanguage: "ko-KR,ko;q=0.9,en;q=0.8" };
  }
  return { code: "en", gl: "us", hl: "en", braveCountry: "US", acceptLanguage: "en-US,en;q=0.9" };
}

function isDdgEnabled(env: Record<string, string>): boolean {
  const raw = (env.WEB_SEARCH_DDG_ENABLED ?? "").trim().toLowerCase();
  return !["false", "0", "off", "no"].includes(raw);
}

function statusForHttp(status: number): ProviderAttempt["status"] {
  return status === 429 || status === 432 || status === 402 ? "quota_exceeded" : "http_error";
}

function sanitizeDetail(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return value.replace(/\s+/g, " ").trim().slice(0, 200) || undefined;
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = TIMEOUT_MS,
): Promise<{ response?: Response; error?: string; timeout?: boolean }> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    return { response: res };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { error: msg, timeout: /timeout|aborted/i.test(msg) };
  }
}

async function tavilySearch(
  query: string,
  maxResults: number,
  env: Record<string, string>,
): Promise<{ sources: WebSource[]; attempt: ProviderAttempt }> {
  const key = (env.TAVILY_API_KEY ?? "").trim();
  if (!key) return { sources: [], attempt: { provider: "tavily", status: "no_key" } };
  const { response, error, timeout } = await fetchJsonWithTimeout("https://api.tavily.com/search", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      api_key: key,
      query,
      search_depth: "basic",
      max_results: maxResults,
      include_answer: false,
    }),
  });
  if (!response) {
    return { sources: [], attempt: { provider: "tavily", status: timeout ? "timeout" : "http_error", detail: sanitizeDetail(error) } };
  }
  if (!response.ok) {
    return { sources: [], attempt: { provider: "tavily", status: statusForHttp(response.status), http: response.status } };
  }
  try {
    const json = (await response.json()) as { results?: Array<{ title?: string; url?: string; content?: string }> };
    const sources = (json.results ?? []).flatMap((r) =>
      r.url ? [{ title: r.title ?? r.url, url: r.url, snippet: (r.content ?? "").slice(0, 400) }] : [],
    );
    return { sources, attempt: { provider: "tavily", status: sources.length ? "ok" : "empty", resultCount: sources.length } };
  } catch (err) {
    return { sources: [], attempt: { provider: "tavily", status: "http_error", detail: sanitizeDetail(err) } };
  }
}

async function braveSearch(
  query: string,
  maxResults: number,
  locale: SearchLocale,
  env: Record<string, string>,
): Promise<{ sources: WebSource[]; attempt: ProviderAttempt }> {
  const key = (env.BRAVE_SEARCH_API_KEY ?? "").trim();
  if (!key) return { sources: [], attempt: { provider: "brave", status: "no_key" } };
  const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${maxResults}&country=${encodeURIComponent(locale.braveCountry)}&search_lang=${encodeURIComponent(locale.hl)}`;
  const { response, error, timeout } = await fetchJsonWithTimeout(url, {
    headers: { Accept: "application/json", "X-Subscription-Token": key },
  });
  if (!response) {
    return { sources: [], attempt: { provider: "brave", status: timeout ? "timeout" : "http_error", detail: sanitizeDetail(error) } };
  }
  if (!response.ok) {
    return { sources: [], attempt: { provider: "brave", status: statusForHttp(response.status), http: response.status } };
  }
  try {
    const json = (await response.json()) as {
      web?: { results?: Array<{ title?: string; url?: string; description?: string }> };
    };
    const sources = (json.web?.results ?? []).flatMap((r) =>
      r.url ? [{ title: r.title ?? r.url, url: r.url, snippet: (r.description ?? "").slice(0, 400) }] : [],
    );
    return { sources, attempt: { provider: "brave", status: sources.length ? "ok" : "empty", resultCount: sources.length } };
  } catch (err) {
    return { sources: [], attempt: { provider: "brave", status: "http_error", detail: sanitizeDetail(err) } };
  }
}

async function serperSearch(
  query: string,
  maxResults: number,
  locale: SearchLocale,
  env: Record<string, string>,
): Promise<{ sources: WebSource[]; attempt: ProviderAttempt }> {
  const key = (env.SERPER_API_KEY ?? "").trim();
  if (!key) return { sources: [], attempt: { provider: "serper", status: "no_key" } };
  const { response, error, timeout } = await fetchJsonWithTimeout("https://google.serper.dev/search", {
    method: "POST",
    headers: { "content-type": "application/json", "X-API-KEY": key },
    body: JSON.stringify({ q: query, num: maxResults, gl: locale.gl, hl: locale.hl }),
  });
  if (!response) {
    return { sources: [], attempt: { provider: "serper", status: timeout ? "timeout" : "http_error", detail: sanitizeDetail(error) } };
  }
  if (!response.ok) {
    return { sources: [], attempt: { provider: "serper", status: statusForHttp(response.status), http: response.status } };
  }
  try {
    const json = (await response.json()) as { organic?: Array<{ title?: string; link?: string; snippet?: string }> };
    const sources = (json.organic ?? []).flatMap((r) =>
      r.link ? [{ title: r.title ?? r.link, url: r.link, snippet: (r.snippet ?? "").slice(0, 400) }] : [],
    );
    return { sources, attempt: { provider: "serper", status: sources.length ? "ok" : "empty", resultCount: sources.length } };
  } catch (err) {
    return { sources: [], attempt: { provider: "serper", status: "http_error", detail: sanitizeDetail(err) } };
  }
}

const HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#x27": "'",
  "#39": "'",
  nbsp: " ",
};

function decodeHtmlEntities(value: string): string {
  return value.replace(/&(amp|lt|gt|quot|#x27|#39|nbsp);/g, (match, entity: string) => HTML_ENTITIES[entity] ?? match);
}

function stripHtml(value: string): string {
  return decodeHtmlEntities(value).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export function parseDuckDuckGoHtml(html: string, limit = 5): WebSource[] {
  const links = [...html.matchAll(/<a[^>]+class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
  const snippets = [...html.matchAll(/<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/g)];
  const out: WebSource[] = [];
  for (let i = 0; i < links.length && out.length < limit; i++) {
    const rawHref = decodeHtmlEntities(links[i][1]);
    const title = stripHtml(links[i][2]);
    if (!title) continue;
    let url = rawHref;
    try {
      const abs = rawHref.startsWith("//") ? `https:${rawHref}` : rawHref;
      const parsed = new URL(abs);
      url = parsed.searchParams.get("uddg") ?? parsed.toString();
    } catch {
      /* keep raw href for the http filter below */
    }
    if (!/^https?:\/\//.test(url)) continue;
    out.push({ title, url, snippet: snippets[i] ? stripHtml(snippets[i][1]).slice(0, 400) : "" });
  }
  return out;
}

export function parseDuckDuckGoLite(html: string, limit = 5): WebSource[] {
  const out: WebSource[] = [];
  const anchors = [...html.matchAll(/<a[^>]+class="[^"]*result-link[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
  const snippets = [...html.matchAll(/<td[^>]+class="[^"]*result-snippet[^"]*"[^>]*>([\s\S]*?)<\/td>/g)];
  for (let i = 0; i < anchors.length && out.length < limit; i++) {
    let url = decodeHtmlEntities(anchors[i][1]);
    try {
      const parsed = new URL(url.startsWith("//") ? `https:${url}` : url);
      url = parsed.searchParams.get("uddg") ?? parsed.toString();
    } catch {
      /* keep raw href for the http filter below */
    }
    const title = stripHtml(anchors[i][2]);
    if (!title || !/^https?:\/\//.test(url)) continue;
    out.push({ title, url, snippet: snippets[i] ? stripHtml(snippets[i][1]).slice(0, 400) : "" });
  }
  return out;
}

export function decodeBingRedirect(href: string): string {
  const decoded = decodeHtmlEntities(href);
  try {
    const parsed = new URL(decoded.startsWith("//") ? `https:${decoded}` : decoded);
    const u = parsed.searchParams.get("u");
    if (u && u.startsWith("a1")) {
      const b64 = u.slice(2).replace(/-/g, "+").replace(/_/g, "/");
      const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
      const target = Buffer.from(padded, "base64").toString("utf-8");
      if (/^https?:\/\//.test(target)) return target;
    }
    return parsed.toString();
  } catch {
    return decoded;
  }
}

export function parseBingHtml(html: string, limit = 5): WebSource[] {
  const out: WebSource[] = [];
  const blocks = html.split(/<li class="b_algo"/i).slice(1);
  for (const block of blocks) {
    if (out.length >= limit) break;
    const h2 = /<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(block);
    if (!h2) continue;
    const url = decodeBingRedirect(h2[1]);
    const title = stripHtml(h2[2]);
    if (!title || !/^https?:\/\//.test(url)) continue;
    const p = /<p[^>]*>([\s\S]*?)<\/p>/i.exec(block);
    out.push({ title, url, snippet: p ? stripHtml(p[1]).slice(0, 400) : "" });
  }
  return out;
}

async function bingSearch(
  query: string,
  maxResults: number,
  locale: SearchLocale,
  _env: Record<string, string>,
): Promise<{ sources: WebSource[]; attempt: ProviderAttempt }> {
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&count=${maxResults}&setlang=${encodeURIComponent(locale.hl)}&cc=${encodeURIComponent(locale.braveCountry)}`;
  const { response, error, timeout } = await fetchJsonWithTimeout(url, {
    headers: { "User-Agent": DDG_UA, "Accept-Language": locale.acceptLanguage },
  });
  if (!response) {
    return { sources: [], attempt: { provider: "bing", status: timeout ? "timeout" : "http_error", detail: sanitizeDetail(error) } };
  }
  if (!response.ok) {
    return { sources: [], attempt: { provider: "bing", status: statusForHttp(response.status), http: response.status } };
  }
  try {
    const html = await response.text();
    if (/captcha|challenge|unusual traffic/i.test(html) && !/<li class="b_algo"/i.test(html)) {
      return { sources: [], attempt: { provider: "bing", status: "blocked" } };
    }
    const sources = parseBingHtml(html, maxResults);
    return { sources, attempt: { provider: "bing", status: sources.length ? "ok" : "empty", resultCount: sources.length } };
  } catch (err) {
    return { sources: [], attempt: { provider: "bing", status: "http_error", detail: sanitizeDetail(err) } };
  }
}

export function parseGoogleNewsRss(xml: string, limit = 5): WebSource[] {
  const out: WebSource[] = [];
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)];
  for (const item of items) {
    if (out.length >= limit) break;
    const body = item[1];
    const titleM = /<title>([\s\S]*?)<\/title>/i.exec(body);
    const linkM = /<link>([\s\S]*?)<\/link>/i.exec(body);
    const descM = /<description>([\s\S]*?)<\/description>/i.exec(body);
    const title = titleM ? stripHtml(titleM[1]) : "";
    const url = linkM ? decodeHtmlEntities(linkM[1]).trim() : "";
    if (!title || !/^https?:\/\//.test(url)) continue;
    out.push({
      title,
      url,
      snippet: descM ? stripHtml(descM[1]).slice(0, 400) : "",
    });
  }
  return out;
}

async function googleNewsSearch(
  query: string,
  maxResults: number,
  locale: SearchLocale,
  _env: Record<string, string>,
): Promise<{ sources: WebSource[]; attempt: ProviderAttempt }> {
  const params =
    locale.code === "ko"
      ? "hl=ko&gl=KR&ceid=KR:ko"
      : "hl=en-US&gl=US&ceid=US:en";
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&${params}`;
  const { response, error, timeout } = await fetchJsonWithTimeout(url, {
    headers: { "User-Agent": DDG_UA, "Accept-Language": locale.acceptLanguage },
  });
  if (!response) {
    return { sources: [], attempt: { provider: "gnews", status: timeout ? "timeout" : "http_error", detail: sanitizeDetail(error) } };
  }
  if (!response.ok) {
    return { sources: [], attempt: { provider: "gnews", status: statusForHttp(response.status), http: response.status } };
  }
  try {
    const xml = await response.text();
    const sources = parseGoogleNewsRss(xml, maxResults);
    return { sources, attempt: { provider: "gnews", status: sources.length ? "ok" : "empty", resultCount: sources.length } };
  } catch (err) {
    return { sources: [], attempt: { provider: "gnews", status: "http_error", detail: sanitizeDetail(err) } };
  }
}

async function ddgSearch(
  query: string,
  maxResults: number,
  locale: SearchLocale,
  env: Record<string, string>,
): Promise<{ sources: WebSource[]; attempt: ProviderAttempt }> {
  if (!isDdgEnabled(env)) return { sources: [], attempt: { provider: "ddg", status: "disabled" } };
  let blocked = false;
  const htmlRes = await fetchJsonWithTimeout(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
    headers: { "User-Agent": DDG_UA, "Accept-Language": locale.acceptLanguage },
  });
  if (htmlRes.response && (htmlRes.response.ok || htmlRes.response.status === 202)) {
    const html = await htmlRes.response.text();
    const found = parseDuckDuckGoHtml(html, maxResults);
    if (found.length > 0) {
      return { sources: found, attempt: { provider: "ddg", status: "ok", resultCount: found.length } };
    }
    if (/anomaly|captcha|challenge/i.test(html)) blocked = true;
  }
  const liteRes = await fetchJsonWithTimeout("https://lite.duckduckgo.com/lite/", {
    method: "POST",
    headers: {
      "User-Agent": DDG_UA,
      "Accept-Language": locale.acceptLanguage,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: `q=${encodeURIComponent(query)}`,
  });
  if (liteRes.response && (liteRes.response.ok || liteRes.response.status === 202)) {
    const html = await liteRes.response.text();
    const found = parseDuckDuckGoLite(html, maxResults);
    if (found.length > 0) {
      return { sources: found, attempt: { provider: "ddg", status: "ok", resultCount: found.length } };
    }
    if (/anomaly|captcha|challenge/i.test(html)) blocked = true;
  }
  if (blocked) return { sources: [], attempt: { provider: "ddg", status: "blocked" } };
  const http =
    htmlRes.response && !htmlRes.response.ok && htmlRes.response.status !== 202
      ? htmlRes.response.status
      : liteRes.response && !liteRes.response.ok && liteRes.response.status !== 202
        ? liteRes.response.status
        : undefined;
  if (htmlRes.timeout || liteRes.timeout) {
    return { sources: [], attempt: { provider: "ddg", status: "timeout" } };
  }
  return { sources: [], attempt: { provider: "ddg", status: http ? statusForHttp(http) : "empty", http } };
}

export async function searchWeb(
  query: string,
  opts: { count?: number; locale?: string; provider?: string; env?: Record<string, string> } = {},
): Promise<SearchResult> {
  const env = opts.env ?? loadRootEnv();
  const locale = resolveSearchLocale(query, opts.locale);
  const maxResults = Math.max(1, Math.min(10, Math.floor(opts.count ?? 5)));
  const requested = opts.provider ? PROVIDER_ORDER.filter((p) => p === opts.provider) : PROVIDER_ORDER;
  if (requested.length === 0) {
    throw new Error(`unknown provider "${opts.provider}" (expected tavily|brave|serper|ddg|gnews|bing)`);
  }
  const attempts: ProviderAttempt[] = [];
  for (const provider of requested) {
    const result =
      provider === "tavily"
        ? await tavilySearch(query, maxResults, env)
        : provider === "brave"
          ? await braveSearch(query, maxResults, locale, env)
          : provider === "serper"
            ? await serperSearch(query, maxResults, locale, env)
            : provider === "gnews"
              ? await googleNewsSearch(query, maxResults, locale, env)
              : provider === "bing"
                ? await bingSearch(query, maxResults, locale, env)
                : await ddgSearch(query, maxResults, locale, env);
    attempts.push(result.attempt);
    if (result.sources.length > 0) {
      return { ok: true, query, locale, provider, sources: result.sources, attempts };
    }
  }
  return { ok: false, query, locale, provider: null, sources: [], attempts };
}

function usage(): never {
  console.error(
    'Usage: bun scripts/co-consult/web-search.ts "<query>" [--count N] [--locale ko|en] [--provider tavily|brave|serper|ddg] [--json]',
  );
  console.error(
    "Provider chain: Tavily -> Brave -> Serper -> DuckDuckGo HTML/Lite -> Google News RSS -> Bing HTML. Set TAVILY_API_KEY / BRAVE_SEARCH_API_KEY / SERPER_API_KEY in .env; WEB_SEARCH_DDG_ENABLED=0 disables the DuckDuckGo fallback.",
  );
  process.exit(2);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) usage();
  let query = "";
  let count = 5;
  let locale: string | undefined;
  let provider: string | undefined;
  let json = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--json") json = true;
    else if (arg === "--count") count = Number(args[++i]);
    else if (arg.startsWith("--count=")) count = Number(arg.slice("--count=".length));
    else if (arg === "--locale") locale = args[++i];
    else if (arg.startsWith("--locale=")) locale = arg.slice("--locale=".length);
    else if (arg === "--provider") provider = args[++i];
    else if (arg.startsWith("--provider=")) provider = arg.slice("--provider=".length);
    else if (arg.startsWith("--")) usage();
    else if (!query) query = arg;
    else usage();
  }
  if (!query.trim()) usage();
  if (!Number.isFinite(count) || count < 1) usage();
  let result: SearchResult;
  try {
    result = await searchWeb(query, { count, locale, provider });
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
    process.exit(2);
  }
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(`provider: ${result.provider} · locale: ${result.locale.code} · query: ${result.query}`);
    result.sources.forEach((source, i) => {
      console.log(`${i + 1}. ${source.title}`);
      console.log(`   ${source.url}`);
      if (source.snippet) console.log(`   ${source.snippet}`);
    });
  } else {
    console.error(`No search provider returned results for: ${result.query}`);
    for (const attempt of result.attempts) {
      console.error(`  - ${attempt.provider}: ${attempt.status}${attempt.http ? ` (HTTP ${attempt.http})` : ""}`);
    }
    console.error(
      "Configure TAVILY_API_KEY / BRAVE_SEARCH_API_KEY / SERPER_API_KEY in .env (or enable DuckDuckGo/Google News/Bing fallback) and retry.",
    );
  }
  process.exit(result.ok ? 0 : 1);
}

if (import.meta.main) {
  await main();
}
