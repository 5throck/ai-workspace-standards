#!/usr/bin/env bun

// scripts/handbook/check-external-links.ts
// L4 — External link validation for handbook HTML files.
// @version 1.3.4
// v1.3.4 (2026-12-15, U-20261215-002): biome strict-profile compliance — the
//   control-character strip uses the Unicode Cc property class (/\\p{Cc}/gu)
//   instead of a regex literal with explicit control escapes, so delivered
//   projects pass the template's recommended-preset biome check without a
//   project-local override.
// v1.3.2 (2026-12-14, T-20261213-001): the transport is now selected per request
//   from the URL being fetched (transportFor), so a redirect that crosses
//   http<->https no longer keeps the first hop's Node module. Failures carry a
//   short sanitized reason and the failing hop (userinfo is never printed)
//   instead of a bare "ERROR".
// Extends the internal-only check-links.ts by testing external URLs:
//   1. Extracts all <a href="http..."> links from HTML files
//   2. Performs HTTP HEAD requests with redirect following (max 5 hops)
//   3. Falls back to GET if HEAD returns 403/405/501
//   4. Reports non-2xx final status codes and timeouts
//   5. Skips known-good domains (creativecommons.org, github.com, claude.ai)
//   6. Limits concurrency to 5 simultaneous requests
//
// Vendored between intro-to-ai-harness and multi-agent-harness-handbook.
// Uses only Node.js built-in http/https modules (no node-fetch).
//
// Usage:
//   bun run scripts/check-external-links.ts --docs-dir docs
// Exit code 0 if no broken links, 1 otherwise.

import http from "node:http";
import https from "node:https";
import { relative } from "node:path";
import { URL } from "node:url";
import { configureDocsDir, findAllHtmlFiles, getDocsDir, readFile } from "./nav-utils.ts";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const TIMEOUT_MS = 5_000;
const MAX_CONCURRENCY = 5;

/** Domains considered known-good and skipped. */
const SKIP_DOMAINS = new Set([
  "creativecommons.org",
  "github.com",
  "claude.ai",
  "anthropic.com",
  // TLS-fingerprint (JA3) blocking: sites verified healthy via curl but 403 any Node.js client regardless of headers
  "whatismyipaddress.com",
  "platform.deepseek.com",
  // Korean FSS DART portal: ignores non-browser TLS clients (Node HEAD/GET times out; site is
  // healthy via browser/curl) — same JA3-style behavior as the entries above
  "opendart.fss.or.kr",
  // Korean public open-data portals (.go.kr family): intermittently 403/timeout Node clients from
  // overseas CI runners (geo/bot filtering) — flaky CI failures even though the sites are healthy
  "open.law.go.kr",
  "www.law.go.kr",
  "kosis.kr",
  "www.data.go.kr",
  // Korea Copyright Commission KOGL portal: same .go.kr/.or.kr geo filtering — verified healthy
  // in a browser and via curl, but Node clients on overseas CI runners get ECONNRESET
  "www.kogl.or.kr",
]);

// ---------------------------------------------------------------------------
// Issue types
// ---------------------------------------------------------------------------

export interface ExternalLinkIssue {
  file: string;
  url: string;
  status: number | "TIMEOUT" | "ERROR";
  redirectChain?: string; // Optional: show redirect chain when final status fails
  error?: string; // Optional: short sanitized reason for TIMEOUT/ERROR
}

// ---------------------------------------------------------------------------
// HTTP request helper with redirect following and HEAD→GET fallback
// ---------------------------------------------------------------------------

export interface CheckResult {
  status: number;
  redirectChain: string; // Only populated when final result fails
}

/** A request that never produced a status code. */
export interface CheckFailure {
  status: "TIMEOUT" | "ERROR";
  reason: string; // short, sanitized — never request headers or credentials
  redirectChain: string; // redirect hops plus the failing hop
}

export type CheckOutcome = CheckResult | CheckFailure;

const MAX_REDIRECTS = 5;
const RETRYABLE_HEAD_STATUS = new Set([403, 405, 501]);
const MAX_REASON_CHARS = 120;

/**
 * Select the Node transport module for a URL protocol.
 *
 * Chosen PER REQUEST, never once from the first URL: a redirect may cross
 * between http and https, and the wrong module fails that hop in ways that
 * look like a dead link (T-20261213-001). Exported so the selection is unit
 * testable without a live network.
 */
export function transportFor(protocol: string): typeof http | null {
  if (protocol === "https:") return https as unknown as typeof http;
  if (protocol === "http:") return http;
  return null;
}

/**
 * Short, sanitized description of a request error. Prefers the stable error
 * code (`ECONNREFUSED`, `CERT_HAS_EXPIRED`, …); falls back to the message with
 * any URL stripped and control characters removed, capped in length. Nothing
 * here can carry request headers or credentials.
 */
export function sanitizeNetworkError(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code;
  const raw =
    typeof code === "string" && code.trim() !== ""
      ? code.trim()
      : err instanceof Error
        ? err.message
        : typeof err === "string"
          ? err
          : "unknown error";
  const cleaned = raw
    .replace(/\p{Cc}/gu, " ")
    .replace(/https?:\/\/[^\s]+/gi, "<url>")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > MAX_REASON_CHARS ? `${cleaned.slice(0, MAX_REASON_CHARS)}…` : cleaned;
}

/** URL text safe to print: scheme, host and path only — userinfo is dropped. */
function displayUrl(u: URL): string {
  return `${u.protocol}//${u.host}${u.pathname}${u.search}`;
}

/**
 * Perform HTTP request with redirect following and HEAD→GET fallback.
 * Follows 3xx redirects (max 5 hops). If HEAD returns 403/405/501, retries with GET.
 * Returns final status after all redirects and fallback attempts.
 */
export function checkUrl(urlStr: string): Promise<CheckOutcome> {
  return new Promise((resolve) => {
    let parsed: URL;
    try {
      parsed = new URL(urlStr);
    } catch {
      resolve({ status: "ERROR", reason: "invalid url", redirectChain: "" });
      return;
    }

    let redirectCount = 0;
    const redirectChain: string[] = [];
    let currentMethod = "HEAD";

    const fail = (reason: string, hop: URL | null, status: "TIMEOUT" | "ERROR" = "ERROR"): void => {
      if (hop) redirectChain.push(displayUrl(hop));
      resolve({ status, reason, redirectChain: redirectChain.join(" → ") });
    };

    const performRequest = (urlObj: URL): void => {
      // Per-hop transport: recomputed for every request so an http<->https
      // redirect is fetched with the module that matches the hop's protocol.
      const transport = transportFor(urlObj.protocol);
      if (!transport) {
        fail(`unsupported protocol ${urlObj.protocol}`, urlObj);
        return;
      }

      const req = transport.request(
        {
          hostname: urlObj.hostname,
          port: urlObj.port || (urlObj.protocol === "https:" ? 443 : 80),
          path: urlObj.pathname + urlObj.search,
          method: currentMethod,
          timeout: TIMEOUT_MS,
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
            "Accept-Encoding": "gzip, deflate, br",
            Connection: "keep-alive",
            "Upgrade-Insecure-Requests": "1",
          },
        },
        (res) => {
          // Consume response data to free the socket
          res.resume();

          const status = res.statusCode ?? 0;

          // Handle redirects (3xx)
          if (status >= 300 && status < 400 && res.headers.location) {
            if (redirectCount >= MAX_REDIRECTS) {
              // Too many redirects - treat as error
              fail(`too many redirects (max ${MAX_REDIRECTS})`, urlObj);
              return;
            }

            redirectCount++;
            redirectChain.push(`${displayUrl(urlObj)} → ${status}`);

            let nextUrl: string;
            try {
              nextUrl = new URL(res.headers.location, urlObj.href).href;
            } catch {
              fail("unresolvable redirect Location", urlObj);
              return;
            }

            let nextParsed: URL;
            try {
              nextParsed = new URL(nextUrl);
            } catch {
              fail("unparseable redirect target", urlObj);
              return;
            }

            // Reset to HEAD method for new host
            if (nextParsed.hostname !== urlObj.hostname) {
              currentMethod = "HEAD";
            }

            performRequest(nextParsed);
            return;
          }

          // HEAD→GET fallback for servers that reject HEAD
          if (currentMethod === "HEAD" && RETRYABLE_HEAD_STATUS.has(status)) {
            currentMethod = "GET";
            performRequest(urlObj);
            return;
          }

          // Final result
          resolve({
            status,
            redirectChain: redirectChain.join(" → "),
          });
        },
      );

      req.on("timeout", () => {
        req.destroy();
        fail(`timeout after ${TIMEOUT_MS}ms`, urlObj, "TIMEOUT");
      });

      req.on("error", (err) => {
        fail(sanitizeNetworkError(err), urlObj);
      });

      req.end();
    };

    performRequest(parsed);
  });
}

// ---------------------------------------------------------------------------
// Concurrency-limited map
// ---------------------------------------------------------------------------

/**
 * Like Promise.allSettled but limited to `limit` concurrent promises.
 * Returns results in the same order as the inputs.
 */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let index = 0;

  async function worker(): Promise<void> {
    while (index < items.length) {
      const i = index++;
      results[i] = await fn(items[i]);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

// ---------------------------------------------------------------------------
// URL extraction
// ---------------------------------------------------------------------------

/** Extract all external http(s) href URLs from an HTML string. */
function extractExternalUrls(html: string): string[] {
  const urls: string[] = [];
  const aRe = /<a\s+(?:[^>]*?\s)?href="(https?:\/\/[^"]*)"[^>]*>/gi;
  let m: RegExpExecArray | null;
  m = aRe.exec(html);
  while (m !== null) {
    urls.push(m[1]);
    m = aRe.exec(html);
  }
  return urls;
}

/** Check whether a URL's domain should be skipped. */
function shouldSkip(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    return SKIP_DOMAINS.has(parsed.hostname);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

export async function checkExternalLinks(): Promise<ExternalLinkIssue[]> {
  const all: ExternalLinkIssue[] = [];
  const htmlFiles = findAllHtmlFiles();
  const docsDir = getDocsDir();

  // Collect (file, url) pairs, deduplicating URLs across files
  const fileUrlPairs: { file: string; url: string }[] = [];
  for (const filePath of htmlFiles) {
    const html = readFile(filePath);
    const relFile = relative(docsDir, filePath).replace(/\\/g, "/");
    const urls = extractExternalUrls(html);
    for (const url of urls) {
      if (!shouldSkip(url)) {
        fileUrlPairs.push({ file: relFile, url });
      }
    }
  }

  // Deduplicate URLs — only check each unique URL once
  const uniqueUrls = [...new Set(fileUrlPairs.map((p) => p.url))];

  console.error(`check-external-links: checking ${uniqueUrls.length} unique external URLs...`);

  // Check URLs with limited concurrency
  const results = await mapLimit(uniqueUrls, MAX_CONCURRENCY, async (url) => {
    const result = await checkUrl(url);
    return { url, result };
  });

  // Build a status map for quick lookup
  const statusMap = new Map<string, CheckOutcome>();
  for (const { url, result } of results) {
    statusMap.set(url, result);
  }

  // Report issues
  for (const pair of fileUrlPairs) {
    const status = statusMap.get(pair.url);
    if (status === undefined) continue;
    if (typeof status.status === "number") {
      // Non-2xx status is a broken link
      if (status.status < 200 || status.status >= 300) {
        all.push({
          file: pair.file,
          url: pair.url,
          status: status.status,
          redirectChain: status.redirectChain || undefined,
        });
      }
    } else {
      // TIMEOUT or ERROR — keep the redirect chain and the sanitized reason.
      all.push({
        file: pair.file,
        url: pair.url,
        status: status.status,
        redirectChain: status.redirectChain || undefined,
        error: status.reason || undefined,
      });
    }
  }

  return all;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const idx = args.indexOf("--docs-dir");
  if (idx !== -1 && args[idx + 1]) configureDocsDir(args[idx + 1]);

  checkExternalLinks().then((issues) => {
    if (issues.length === 0) {
      console.log("check-external-links: OK -- all external links reachable.");
      process.exit(0);
    }

    console.error(`check-external-links: ${issues.length} broken external link(s):`);
    // Deduplicate per file+url to avoid spamming the same URL from multiple files
    const seen = new Set<string>();
    for (const issue of issues) {
      const key = `${issue.file}:${issue.url}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const redirectInfo = issue.redirectChain ? ` (${issue.redirectChain})` : "";
      const errorInfo = issue.error ? ` [${issue.error}]` : "";
      console.error(`  ${issue.file}: ${issue.url} -> ${issue.status}${errorInfo}${redirectInfo}`);
    }
    process.exit(1);
  });
}
