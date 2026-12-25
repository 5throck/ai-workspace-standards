// @version 1.7.0 (2026-11-26: ADR-0208 slice 3 — fetchFinancials also returns, per year, `extraItems`: id-keyed pre-tax
// income / interest expense / finance costs / interest paid and name-pattern borrowing classes
// (db/lib/dart-financial-accounts.ts). The original eight accounts keep their name-keyed path byte for byte; `items`,
// `out.items` and the "found" decision are unchanged, and a year without extras carries no `extraItems` key.)
// @version 1.6.0 (2026-11-26: ADR-0208 slice 2 — listBusinessReports (typed list.json, pblntf_detail_ty=A001) and
// fetchDebtSecuritiesFilings (bdRs.json rating text); additive, no existing export changes.)
// @version 1.5.0 (2026-11-16: ADR-0199 incremental collection seams — fetchFinancials gains an
// opt-in `fiscalYears` list and an additive `yearOutcomes` result; new listDisclosuresSince (paged,
// no type filter) and selectEvidenceBusinessReport. Callers that pass neither option are unchanged.)
// @version 1.4.0 (2026-11-10: cacheFile's walk-up keys on the repo-layout marker db/migrations,
// same anchor as db/client.ts — the old db/data-existence walk let a stray app/db/data/ shadow
// the canonical cache location. resolveCorpCachePath exported pure for tests. Design
// 2026-11-10-db-path-resolver-marker. fetchFinancials also drops a redundant non-null
// assertion — the yearly aggregate array is hoisted to a local, behavior identical.)
// @version 1.3.0 (2026-11-04: fetchFinancials falls back per YEAR, not per window —
// CFS is tried first for each year and BFS is retried only for that same year on a miss
// (status != 000 or a 000 with zero WANTED_ACCOUNTS matches). One statement basis per
// year; CFS wins when both yield, so same-account/same-year CFS+BFS mixing is
// structurally impossible. items[].fsDiv / yearly[].fsDiv carry per-year provenance,
// the aggregate fsDiv widens to "mixed", and lastError is recorded only for years that
// yield nothing from either basis. Design 2026-11-04-dart-fsdiv-per-year-fallback.)
// @version 1.2.0 (2026-11-02: fetchDisclosureText moves onto the shared readZipEntries
// EOCD/central-directory extraction — its old next-signature fallback inherited the same
// false-PK-in-deflate truncation hazard the P5 gate fixed for parseCorpXml; the fail-soft
// error surface (available:false + error string, never a throw to callers) is unchanged)
// @version 1.1.0 (2026-11-02: parseCorpXml rewritten around the End-of-Central-Directory
// record — DART ships corpCode as a streaming ZIP whose local headers declare csize/usize 0,
// and the old next-signature scan cut the deflate stream at a false PK byte-pair; sizes now
// come from the central directory, and a buffer with no EOCD raises a clear truncation error)
// DART (전자공시시스템) client — k-dart 스킬 v2.1.0 구현 (ADR: k-dart P1~P5 고도화).
// 회사 조회(폴백 체인 + 교차검증) · 재무제표(계정 확장·합산 검증·연결/개별 폴백) ·
// 공시 검색 프리셋 · 지분 안정성 시그널 · 공시 원문 입수.
// 모든 호출은 dartFetch() 경유 — 동시성 캡·백오프·일 호출 예산 (P5).
// DART_API_KEY 미구성 시 graceful degradation (호출자가 웹 리서치로 강등).

export interface DartFinancials {
  corpCode: string;
  corpName?: string;
  found: boolean;
  year?: string;
  /** 조회 윈도우 전체의 작성 기준 집계 (P2-6) — 모든 연도가 같은 기준이면 "CFS"|"BFS",
   *  연도별 기준이 갈리면 "mixed". 연도별 기준은 items[].fsDiv가 정본(canonical)이다. */
  fsDiv?: "CFS" | "BFS" | "mixed";
  fsDivLabel?: string;
  /** 합산 검증 결과 — 정상 null, 비일치 "warning" (P2-5) */
  integrity?: "ok" | "warning" | null;
  integrityNotes?: string[];
  /** 개별 재무 항목 (연도별 조회 시 항목마다 year·fsDiv 태그 — fsDiv는 그 항목이
   *  나온 작성 기준이며 연도별 출처 표기의 정본) */
  items: Array<{ name: string; value: number; unit: string; year?: string; fsDiv?: "CFS" | "BFS" }>;
  /** 연도별 재무 요약 — 연도가 있는 조회에서 채워진다 (fsDiv는 그 연도에 채택된 기준) */
  yearly?: Array<{
    year: string;
    fsDiv?: "CFS" | "BFS";
    items: Array<{ name: string; value: number; unit: string }>;
    /** ADR-0208 slice 3: extra credit-input facts of the year (interest, pre-tax income, borrowings), keyed by ifrs_code.
     *  Absent when the filing carried none; never part of `items` (so the deterministic analysis is unaffected). */
    extraItems?: CreditInputItem[];
  }>;
  reportUrl?: string;
  raw?: unknown;
  error?: string;
  /** ADR-0199 §6.2 — per requested business year: found | not_filed (DART answered, no data) | error (thrown/HTTP/parse;
   *  `detail` carries the reason). Additive; always present on a call made with a key. */
  yearOutcomes?: Array<{ year: number; outcome: "found" | "not_filed" | "error"; detail?: string }>;
}

const BASE = "https://opendart.fss.or.kr/api";

import dartData from "./dart-client.data.json";
import { formatPct } from "./format.ts";
import { catalogText } from "./localization/prose.ts";

function dc(locale: string, suffix: string, params: Record<string, string | number> = {}): string {
  return catalogText(locale, `components.dartClient.${suffix}`, params);
}
import { loadRootEnvPipelineKeys } from "./llm.ts";
import { assertIntegrationAllowed } from "./training/profile.ts";
import { type CreditInputItem, extractCreditInputItems } from "../../../db/lib/dart-financial-accounts.ts";

function apiKey(): string | null {
  loadRootEnvPipelineKeys();
  const key = process.env.DART_API_KEY?.trim();
  return key || null;
}

export function isDartConfigured(): boolean {
  return apiKey() !== null;
}

/* ── P5-10: 공용 fetch 래퍼 — 동시성 세마포어(≤5) · 지수 백오프 · 일 호출 예산 ── */

const MAX_CONCURRENCY = 5;
const DAILY_BUDGET = 15_000; // OpenDART 일 20,000건 제한의 안전분 75%
let active = 0;
let dayStamp = new Date().toISOString().slice(0, 10);
let callCount = 0;

const waitQueue: Array<() => void> = [];

async function acquireSlot(): Promise<void> {
  if (active < MAX_CONCURRENCY) { active++; return; }
  await new Promise<void>((resolve) => waitQueue.push(resolve));
  active++;
}

function releaseSlot(): void {
  active--;
  const next = waitQueue.shift();
  if (next) next();
}

export function dartBudgetUsed(): { day: string; calls: number; budget: number } {
  return { day: dayStamp, calls: callCount, budget: DAILY_BUDGET };
}

interface DartFetchOptions {
  timeoutMs?: number;
  accept?: "json" | "any";
}

/** 모든 OpenDART 호출의 단일 관문 — 세마포어·일 예산·백오프(429 또는 status 020). */
export async function dartFetch(url: string, opts: DartFetchOptions = {}): Promise<Response> {
  assertIntegrationAllowed();
  const today = new Date().toISOString().slice(0, 10);
  if (today !== dayStamp) { dayStamp = today; callCount = 0; }
  if (callCount >= DAILY_BUDGET) throw new Error(`DART daily call budget exceeded (${DAILY_BUDGET} calls) — retry tomorrow.`);

  for (let attempt = 0; attempt < 3; attempt++) {
    await acquireSlot();
    try {
      callCount++;
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" },
        signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000),
      });
      // HTML 응답 = 차단/오류 페이지 — 백오프 후 재시도 가치가 있다.
      const contentType = res.headers.get("content-type") ?? "";
      if (opts.accept !== "any" && !contentType.includes("json") && res.status === 200) {
        if (attempt < 2) { await backoff(attempt); continue; }
      }
      if (res.status === 429 && attempt < 2) { await backoff(attempt); continue; }
      return res;
    } finally {
      releaseSlot();
    }
  }
  throw new Error("DART rate limit exceeded — retries after backoff failed.");
}

/** OpenDART JSON 응답 전용 파서 — HTML 차단 페이지를 명확한 오류로 변환, status 020 백오프. */
async function dartJson<T>(url: string, timeoutMs?: number): Promise<T> {
  const res = await dartFetch(url, { timeoutMs });
  const text = await res.text();
  if (text.trimStart().startsWith("<")) throw new Error("DART_HTML_BLOCKED");
  const json = JSON.parse(text) as T & { status?: string; message?: string };
  // 020: 요청 제한 초과 — 재시도 한 번 더 허용(dartFetch의 백오프와 별도).
  if (json.status === "020") throw new Error("DART_RATE_LIMITED");
  return json;
}

async function backoff(attempt: number): Promise<void> {
  const ms = 1_500 * 2 ** attempt; // 1.5s → 3s
  await new Promise((r) => setTimeout(r, ms));
}

/* ── corp_code 목록 캐시 — 메모리 + 디스크(db/data/dart-corpcode-cache.json) ── */

export interface CorpRow { corp_code: string; corp_name: string; stock_code?: string }
export interface CorpRowsResult { rows: CorpRow[]; stale: boolean; error: string | null; results: CorpRow[] }

let corpRowsCache: CorpRow[] | null = null;

function between(s: string, a: string, b: string): string {
  const i0 = s.indexOf(a);
  if (i0 === -1) return "";
  const i1 = s.indexOf(b, i0 + a.length);
  return i1 === -1 ? "" : s.slice(i0 + a.length, i1);
}

/**
 * Pure cache-path walk, injectable for tests (design 2026-11-10-db-path-resolver-marker):
 * walk up from `cwd` looking for the repo-layout marker `db/migrations` — the
 * SAME anchor db/client.ts uses — never for `db/data` existence (a stray empty
 * database at app/db/data/ once shadowed the canonical cache location). A hit
 * returns <marker root>/db/data/dart-corpcode-cache.json; no marker anywhere
 * falls back to cwd-relative (operator runs from the repo root).
 */
export function resolveCorpCachePath(opts: { cwd: string; exists: (p: string) => boolean }): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- node built-ins only
  const { dirname, join } = require("node:path") as typeof import("node:path");
  let dir = opts.cwd;
  for (let i = 0; i < 8; i++) {
    if (opts.exists(join(dir, "db", "migrations"))) return join(dir, "db", "data", "dart-corpcode-cache.json");
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return join(opts.cwd, "db", "data", "dart-corpcode-cache.json");
}

function cacheFile(): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- node built-ins only
  const { existsSync } = require("node:fs") as typeof import("node:fs");
  return resolveCorpCachePath({ cwd: /*turbopackIgnore: true*/ process.cwd(), exists: existsSync });
}

/** P5-11: 캐시 무결성 — 행 수·형식 검증 후 유효한 캐시만 반환. */
function readCache(): { fetched_at: string; rows: CorpRow[] } | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- node built-ins only
    const { readFileSync } = require("node:fs") as typeof import("node:fs");
    const parsed = JSON.parse(readFileSync(cacheFile(), "utf-8")) as { fetched_at: string; rows: unknown };
    if (!Array.isArray(parsed.rows) || parsed.rows.length < 1_000) return null; // 정상 덤프는 11만행 수준
    const rows = (parsed.rows as CorpRow[]).filter((r) => typeof r?.corp_code === "string" && typeof r?.corp_name === "string");
    return rows.length === parsed.rows.length ? { fetched_at: parsed.fetched_at, rows } : null;
  } catch {
    return null;
  }
}

function writeCache(rows: CorpRow[]): void {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- node built-ins only
    const { dirname } = require("node:path") as typeof import("node:path");
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- node built-ins only
    const { mkdirSync, writeFileSync } = require("node:fs") as typeof import("node:fs");
    const path = cacheFile();
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify({ fetched_at: new Date().toISOString(), row_count: rows.length, rows }));
  } catch { /* 캐시 기록 실패는 치명적이지 않다 */ }
}

interface ZipEntry {
  fileName: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  /** Exact compressed byte slice — its length is the central directory's csize, not the local header's. */
  data: Buffer;
}

/** EOCD + central-directory ZIP walk shared by parseCorpXml (corp-code dump) and
 * fetchDisclosureText (disclosure ZIPs) — v1.2.0. DART ships both as streaming ZIPs:
 * local file headers declare csize/usize 0 (the true sizes live in the trailing data
 * descriptor and the central directory), so locate the EOCD (PK\x05\x06) by scanning
 * BACKWARD from the end of the buffer and take every size from the central directory.
 * The next-signature scans this helper replaces cut the deflate stream at a coincidental
 * PK byte-pair inside the compressed bytes (offset 2,893,889 of the real 3.63 MB
 * corp-code file) and failed deterministically. A buffer with no EOCD is a truncated
 * download — rejected with a clear `subject`-named error, never a parser guess (callers
 * classify it for retry). Archive-level faults throw here; entry-level guards
 * (slip/bomb/size) and decoding stay with the callers because their contracts differ:
 * the corp-code dump rejects the whole archive on suspicion, the disclosure flow skips
 * a suspect entry and tries the next one. */
function readZipEntries(buf: Buffer, subject: string): ZipEntry[] {
  // 1) locate the EOCD from the end (comment up to 65,535 bytes); validate via commentLen
  const EOCD_LEN = 22;
  let eocd = -1;
  for (let i = buf.length - EOCD_LEN; i >= Math.max(0, buf.length - EOCD_LEN - 65_535); i--) {
    if (buf.readUInt32LE(i) !== 0x06054b50) continue;
    if (i + EOCD_LEN + buf.readUInt16LE(i + 20) === buf.length) { eocd = i; break; }
  }
  if (eocd === -1) {
    throw new Error(`DART ${subject} ZIP truncated: no End-of-Central-Directory record — download incomplete, retry`);
  }
  const entryCount = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (entryCount === 0xffff || cdOffset === 0xffffffff || buf.readUInt32LE(eocd + 12) === 0xffffffff) {
    throw new Error(`DART ${subject} ZIP64 archives are not supported (unexpected for the ${subject} dump)`);
  }
  if (cdOffset + 4 > buf.length) {
    throw new Error(`DART ${subject} ZIP truncated: central directory offset out of bounds — download incomplete, retry`);
  }
  // 2) central directory entries — the sizes of record live HERE, not in the local header.
  const entries: ZipEntry[] = [];
  let cursor = cdOffset;
  for (let n = 0; n < entryCount; n++) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error(`DART ${subject} ZIP corrupt: bad central directory entry at offset ${cursor}`);
    }
    const compressionMethod = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localOffset = buf.readUInt32LE(cursor + 42);
    const fileName = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf-8");
    cursor += 46 + nameLen + extraLen + commentLen;
    // only the DATA START comes from the local header (streaming ZIPs declare csize=0 there)
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`DART ${subject} ZIP corrupt: bad local file header at offset ${localOffset}`);
    }
    const dataStart = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
    if (dataStart + compressedSize > buf.length) {
      throw new Error(`DART ${subject} ZIP truncated: entry data cut off at offset ${dataStart} (central directory declares ${compressedSize} bytes) — download incomplete, retry`);
    }
    entries.push({ fileName, compressionMethod, compressedSize, uncompressedSize, data: buf.subarray(dataStart, dataStart + compressedSize) });
  }
  return entries;
}

/** P5-11: ZIP slip/bomb 방어 — 크기 상한(50MB)·압축비 상한(100x), 첫 파일의 XML만 추출.
 * 2026-11-02 (v1.2.0): extraction walks the shared readZipEntries central directory
 * (see its doc for the streaming-ZIP rationale); this caller keeps only its own contract —
 * the whole dump is rejected ([] return, no throw) the moment any entry looks like a slip
 * or a bomb, and the first decodable entry wins. */
export function parseCorpXml(buf: Buffer): CorpRow[] {
  const MAX_ZIP = 50 * 1024 * 1024;
  const MAX_RATIO = 100;
  if (buf.length > MAX_ZIP) return [];
  if (!(buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b)) return []; // not a ZIP (HTML block page)
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- node built-ins only
  const { inflateRawSync } = require("node:zlib") as typeof import("node:zlib");
  let xml = "";
  for (const entry of readZipEntries(buf, "corp-code")) {
    if (entry.fileName.includes("/") || entry.fileName.includes("..")) return []; // slip 방지 — 단일 파일 덤프만 허용
    if (entry.compressedSize <= 0 || entry.compressedSize > MAX_ZIP) return [];
    if (entry.uncompressedSize > 0 && entry.uncompressedSize / entry.compressedSize > MAX_RATIO) return []; // 압축비 이상 = bomb 의심
    try {
      xml = entry.compressionMethod === 8
        ? inflateRawSync(entry.data, { maxOutputLength: MAX_ZIP }).toString("utf-8")
        : entry.data.toString("utf-8");
    } catch { /* corrupt entry — try the next central directory entry */ }
    if (xml) break;
  }
  const rows: CorpRow[] = [];
  for (const row of xml.split("<list>").slice(1)) {
    const name = between(row, "<corp_name>", "</corp_name>");
    const code = between(row, "<corp_code>", "</corp_code>");
    const stock = between(row, "<stock_code>", "</stock_code>");
    if (code && name) rows.push({ corp_code: code, corp_name: name, stock_code: stock || undefined });
  }
  return rows;
}

// 고유번호 디렉터리는 변경이 드물다 — 30일 TTL (만료돼도 stale-while-revalidate로 검색 유지)
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

async function loadCorpRows(opts: { forceRefresh?: boolean; locale?: string } = {}): Promise<CorpRowsResult> {
  const locale = opts.locale ?? "ko";
  if (!opts.forceRefresh && corpRowsCache) return { rows: corpRowsCache, stale: false, error: null, results: [] };
  const cache = readCache();
  const fresh = !!cache && Date.now() - Date.parse(cache.fetched_at) < CACHE_TTL_MS;
  if (!opts.forceRefresh && cache && fresh) { corpRowsCache = cache.rows; return { rows: cache.rows, stale: false, error: null, results: [] }; }
  const key = apiKey();
  if (!key) return { rows: cache?.rows ?? [], stale: !!cache, error: dc(locale, "error.apiKeyMissing"), results: [] };
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- node built-ins only
  const { mkdtempSync, rmSync } = require("node:fs") as typeof import("node:fs");
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- node built-ins only
  const { tmpdir } = require("node:os") as typeof import("node:os");
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- node built-ins only
  const { join } = require("node:path") as typeof import("node:path");
  const tmp = mkdtempSync(join(tmpdir(), "dart-"));
  let downloadError = dc(locale, "error.parseFailed");
  try {
        // 주의 — 엔드포인트는 corpCode.xml(.zip이 아님; .zip은 HTML 차단 페이지 반환).
    const res = await dartFetch(`${BASE}/corpCode.xml?crtfc_key=${encodeURIComponent(key)}`, { timeoutMs: 60_000, accept: "any" });
    if (!res.ok) {
      downloadError = `DART HTTP ${res.status}`;
    } else {
      const rows = parseCorpXml(Buffer.from(await res.arrayBuffer()));
      if (rows.length > 0) { writeCache(rows); corpRowsCache = rows; return { rows, stale: false, error: null, results: [] }; }
      downloadError = "DART returned an HTML page — access may be temporarily throttled.";
    }
  } catch (err) {
    downloadError = err instanceof Error ? err.message : String(err);
  } finally {
    try { rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ }
  }
  if (cache) { corpRowsCache = cache.rows; return { rows: cache.rows, stale: true, error: `${downloadError} — searching from the cached list.`, results: [] }; }
  return { rows: [], stale: false, error: `${downloadError} — retry shortly or use unlisted-company input mode.`, results: [] };
}

export async function findCorpCode(companyName: string): Promise<string | null> {
  if (!apiKey()) return null;
  const { rows } = await loadCorpRows();
  if (rows.length === 0) return null;
  const q = companyName.trim();
  return rows.find((r) => r.corp_name === q)?.corp_code ?? rows.find((r) => r.corp_name.includes(q))?.corp_code ?? null;
}

export async function searchCorpCodesWithMeta(
  query: string,
  limit = 8,
  locale = "ko",
): Promise<CorpRowsResult & { results: CorpRow[] }> {
  const key = apiKey();
  if (!key) return { rows: [], stale: false, error: dc(locale, "error.apiKeyMissing"), results: [] };
  const q = query.trim();
  if (!q) return { rows: [], stale: false, error: null, results: [] };

  // 목록 캐시(전체 고유번호)가 있으면 메모리에서 이름 매칭 — 호출 예산을 소모하지 않는다.
  const { rows: bulk, stale, error: bulkError } = await loadCorpRows({ locale });
  if (bulk.length > 0) {
    const exact = bulk.filter((r) => r.corp_name === q);
    const partial = bulk.filter((r) => r.corp_name !== q && r.corp_name.includes(q));
    const results = [...exact, ...partial].slice(0, limit);
    if (results.length > 0) return { rows: [], stale, error: stale ? bulkError : null, results };
  }

  // 캐시 부재·무결과 시 list.json 공시 목록의 필러 이름으로 보완 검색 (best-effort).
  const results: CorpRow[] = [];
  const seen = new Set<string>();
  let lastStatus = "";
  for (const corpCls of ["Y", "K", "E"]) {
    try {
      const json = await dartJson<{ status?: string; total_page?: number; list?: Array<{ corp_code?: string; corp_name?: string }> }>(
        `${BASE}/list.json?crtfc_key=${encodeURIComponent(key)}&corp_cls=${corpCls}&page_no=1&page_count=100`,
      );
      lastStatus = json.status ?? "";
      if (json.status !== "000" || !Array.isArray(json.list)) break;
      for (const r of json.list) {
        const name = (r.corp_name ?? "").trim();
        const code = (r.corp_code ?? "").trim();
        if (!name || !code || seen.has(code)) continue;
        seen.add(code);
        if (name.includes(q)) results.push({ corp_code: code, corp_name: name });
        if (results.length >= limit) break;
      }
    } catch { /* 공시 목록 보완 검색 실패는 치명적이지 않다 */ }
  }
  if (results.length === 0 && lastStatus && lastStatus !== "000") {
    return { rows: [], stale, error: dc(locale, "error.searchNoResults", { status: lastStatus }), results: [] };
  }
  return { rows: [], stale, error: stale ? bulkError : null, results };
}

export async function searchCorpCodes(query: string, limit = 8, locale = "ko"): Promise<CorpRow[]> {
  return (await searchCorpCodesWithMeta(query, limit, locale)).results;
}

/**
 * P1-2: corp_code 폴백 체인의 단일 진입점.
 * 체인: ① 목록 캐시 검색 → ② corpCode.xml 재시도 → ③ 웹 폴백(naviCrpCik/corpCode 패턴)
 * → 각 단계 결과는 company.json 역조회로 교차 검증한다.
 */
export interface CorpResolution {
  corpCode: string | null;
  corpName: string | null;
  resolvedVia: "bulk" | "web" | "none";
  validated: boolean | null;
  note?: string;
}

export async function resolveCorpCode(name: string, locale = "ko"): Promise<CorpResolution> {
  const q = name.trim();
  if (!q) return { corpCode: null, corpName: null, resolvedVia: "none", validated: null };
  // ① bulk 목록
  const bulk = await searchCorpCodesWithMeta(q, 5, locale);
  const bulkHit = bulk.results.find((r) => r.corp_name === q) ?? bulk.results[0];
  if (bulkHit) {
    const v = await validateCorpCode(bulkHit.corp_code, q);
    if (v.validated !== false) return { corpCode: bulkHit.corp_code, corpName: v.corpName ?? bulkHit.corp_name, resolvedVia: "bulk", validated: v.validated };
  }
  // ③ 웹 폴백 ( corp-code-fallback 순환 참조 방지 — 동적 import )
  const { webFallbackCorpCodes } = await import("./corp-code-fallback.ts");
  const candidates = await webFallbackCorpCodes(q, 5);
  const validated = candidates.find((c) => c.validated === true);
  if (validated) return { corpCode: validated.corp_code, corpName: validated.corp_name ?? q, resolvedVia: "web", validated: true };
  return {
    corpCode: null,
    corpName: null,
    resolvedVia: "none",
    validated: false,
    note: dc(locale, "error.fallbackNotValidated", { n: candidates.length }),
  };
}

/**
 * corp_code 역검증(교차 검증) — OpenDART 기업개황(company.json)으로 코드가
 * 실제로 존재하는 회사인지, 이름과 일치하는지 확인한다.
 * DART 자체가 응답하지 않으면 validated=null로 반환해 호출자가 다른 검증
 * 경로(다중 소스 일치 등)를 쓰도록 한다.
 */
export interface CorpProfileValidation {
  validated: boolean | null;
  corpName?: string;
}
export async function validateCorpCode(corpCode: string, expectName?: string): Promise<CorpProfileValidation> {
  const key = apiKey();
  if (!key) return { validated: null };
  try {
    const json = await dartJson<{ status?: string; corp_name?: string }>(
      `${BASE}/company.json?crtfc_key=${encodeURIComponent(key)}&corp_code=${encodeURIComponent(corpCode)}`,
      15_000,
    );
    if (json.status !== "000" || !json.corp_name) return { validated: false };
    const name = json.corp_name.trim();
    if (expectName) {
      const e = expectName.trim();
      return { validated: name === e || name.includes(e) || e.includes(name), corpName: name };
    }
    return { validated: true, corpName: name };
  } catch {
    return { validated: null };
  }
}

/* ── P2: 재무제표 — 계정 확장·별칭 정규화 · 합산 검증 · CFS→BFS 폴백 ── */

/** K-IFRS 계정 별칭 → 표준 계정명 정규화 (P2-4). lib/company-financials.ts의
 * 파생 별칭과 정합을 유지한다 — 여기서 정규화하지 못한 변형명(영업이익(손실) 등)은
 * WANTED_ACCOUNTS 화이트리스트에서 drop되어 파생 단계에 도달하지 않는다. */
const ACCOUNT_ALIASES: Record<string, string> = dartData.accountAliases;

const WANTED_ACCOUNTS = dartData.wantedAccounts;

export function normalizeAccountName(raw: string): string {
  const t = raw.trim();
  return ACCOUNT_ALIASES[t] ?? t;
}

/** P2-5: 합산 검증 — 자산총계 = 부채총계 + 자본총계 (±1% 허용). */
export function checkSummation(items: Array<{ name: string; value: number }>): boolean | null {
  const by = new Map(items.map((i) => [i.name, i.value]));
  const a = by.get(dartData.accounts.assets); const l = by.get(dartData.accounts.liabilities); const e = by.get(dartData.accounts.equity);
  if (a === undefined || l === undefined || e === undefined || a === 0) return null;
  return Math.abs(a - (l + e)) / Math.abs(a) <= 0.01;
}

/** Latest-year single-company full financial statements (reprt_code 11011).
 *  v1.3.0 (P2-6 재설계): 윈도우 단위 폴백을 연도 단위 폴백으로 바꾼다 — 일부 연도만
 *  연결(CFS)이 비어 있는 회사(예: (주)가상아이앤티, FY2024부터 개별만 제출)가 CFS
 *  성공 하나로 BFS 조회를 영영 건너뛰어 최신 연도가 통째로 누락되던 결함의 수정.
 *  각 연도마다 CFS를 먼저 조회하고, 그 연도가 미스(status != 000 또는 000인데
 *  WANTED_ACCOUNTS 필터 결과 0건)일 때 같은 연도에 한해 BFS를 다시 시도한다.
 *  한 연도는 정확히 하나의 기준을 채택한다 — 두 기준 모두 값이 나오면 CFS가 이기고
 *  BFS는 폐기되므로 같은 계정+연도의 CFS/BFS 혼입은 구조적으로 불가능하다.
 *  lastError는 두 기준 모두 무실과인 연도에서만 기록한다(부분 성공 회차가 에러
 *  문자열을 갖지 않도록). out.error는 전 연도 무실과일 때만 설정된다(기존 규율 유지). */
export async function fetchFinancials(
  corpCode: string,
  opts: {
    years?: number;
    /** ADR-0199: exact business years to fetch (same CFS-then-BFS rule per year); overrides `years`. */
    fiscalYears?: number[];
    locale?: string;
  } = {},
): Promise<DartFinancials> {
  const locale = opts.locale ?? "ko";
  const key = apiKey();
  const yearlyAgg: NonNullable<DartFinancials["yearly"]> = [];
  const out: DartFinancials = { corpCode, found: false, items: [], yearly: yearlyAgg };
  if (!key) {
    out.error = dc(locale, "error.apiKeyMissing");
    return out;
  }
  const latest = new Date().getFullYear() - 1; // latest complete business year
  const yearsToFetch = Math.min(Math.max(opts.years ?? 1, 1), 5);
  const yearList: number[] =
    opts.fiscalYears && opts.fiscalYears.length > 0
      ? [...new Set(opts.fiscalYears.filter((y) => Number.isInteger(y)))].sort((a, b) => b - a)
      : Array.from({ length: yearsToFetch }, (_, y) => latest - y);
  const yearOutcomes: NonNullable<DartFinancials["yearOutcomes"]> = [];
  out.yearOutcomes = yearOutcomes;
  let anyFound = false;
  let lastError: string | undefined;
  const integrityNotes: string[] = [];
  const perYearBases: Array<"CFS" | "BFS"> = [];

  // 한 블록(연도 × 작성 기준) 조회 → WANTED_ACCOUNTS 필터 + first-wins 중복 제거.
  // "yields"(ok) = status 000 AND 필터 후 1건 이상 — 000이어도 원하는 계정이 0건이면
  // 폴백 관점에서는 미스로 본다. 네트워크·파싱 오류도 미스로 정규화해 같은 연도의
  // BFS 재시도 기회를 보존한다(던지지 않는다 — 설계 §2.1 의사코드 계약).
  const fetchBlock = async (
    year: number,
    fsDiv: "CFS" | "BFS",
  ): Promise<{
    ok: boolean;
    status: string;
    items: Array<{ name: string; value: number; unit: string; year: string }>;
    extra: CreditInputItem[];
  }> => {
    try {
      // fnlttSinglAcntAll은 api_key를 인식하지 못한다(HTML 오류 페이지 반환) — crttc_key 필수.
      const json = await dartJson<{
        status?: string;
        list?: Array<{
          account_nm?: string;
          thstrm_amount?: string;
          thstrm_nm?: string;
          sj_div?: string;
          account_id?: string;
        }>;
      }>(
        `${BASE}/fnlttSinglAcntAll.json?crtfc_key=${encodeURIComponent(key)}&corp_code=${encodeURIComponent(corpCode)}&bsns_year=${year}&reprt_code=11011&fs_div=${fsDiv}`,
      );
      if (json.status !== "000" || !Array.isArray(json.list)) {
        return { ok: false, status: json.status ?? "ERR", items: [], extra: [] };
      }
      // All 엔드포인트는 공시 섹션마다 같은 계정명을 반복한다(값이 다를 수 있음) —
      // 첫 건(최상위 재무제표 순서)만 채택해 항목별 1개 값을 보장한다.
      const seenAccounts = new Set<string>();
      const byName = new Map<string, number>();
      const yearlyItems: Array<{ name: string; value: number; unit: string; year: string }> = [];
      for (const l of json.list) {
        const std = normalizeAccountName(l.account_nm ?? "");
        if (!WANTED_ACCOUNTS.includes(std) || !l.thstrm_amount) continue;
        if (seenAccounts.has(std)) continue;
        seenAccounts.add(std);
        const item = { name: std, value: Number(l.thstrm_amount), unit: "KRW", year: String(year) };
        byName.set(std, item.value);
        yearlyItems.push(item);
      }
      // P2-5: 합산 검증
      const sum = checkSummation([...byName.entries()].map(([name, value]) => ({ name, value })));
      if (sum === false) integrityNotes.push(dc(locale, "error.integrityNote", { year }));
      // ADR-0208 slice 3: extra credit-input facts. Computed from the same block; they never decide "ok".
      const extra = yearlyItems.length > 0 ? extractCreditInputItems(json.list) : [];
      return { ok: yearlyItems.length > 0, status: json.status ?? "000", items: yearlyItems, extra };
    } catch (err) {
      return { ok: false, status: err instanceof Error ? err.message : "ERR", items: [], extra: [] };
    }
  };

  for (const year of yearList) {
    // 연결(CFS) 우선 — 미스인 같은 연도에만 개별(BFS)로 폴백한다(연도별 단일 기준).
    const cfs = await fetchBlock(year, "CFS");
    let chosen: {
      fsDiv: "CFS" | "BFS";
      items: Array<{ name: string; value: number; unit: string; year: string }>;
      extra: CreditInputItem[];
    } | null = cfs.ok ? { fsDiv: "CFS", items: cfs.items, extra: cfs.extra } : null;
    let bfsStatus: string | null = null;
    if (!chosen) {
      const bfs = await fetchBlock(year, "BFS");
      bfsStatus = bfs.status;
      chosen = bfs.ok ? { fsDiv: "BFS", items: bfs.items, extra: bfs.extra } : null;
    }
    if (!chosen) {
      // lastError 규율(v1.3.0): 두 기준 모두 무실과인 연도에서만 기록 — 부분 성공
      // 회차가 에러처럼 보이는 문자열을 갖지 않도록 한다.
      lastError = dc(locale, "error.yearMissing", { cfs: cfs.status, bfs: bfsStatus ?? "null", year });
      // ADR-0199: DART answered with "no data" (013, or 000 without wanted accounts) on both bases = not filed;
      // anything else (thrown, HTTP, parse, key/limit statuses) is an error that must not advance freshness.
      const answered = (st: string | null) => st === "013" || st === "000";
      if (answered(cfs.status) && answered(bfsStatus)) yearOutcomes.push({ year, outcome: "not_filed" });
      else yearOutcomes.push({ year, outcome: "error", detail: `CFS ${cfs.status}/BFS ${bfsStatus}` });
      continue;
    }
    yearOutcomes.push({ year, outcome: "found" });
    const basis = chosen.fsDiv;
    const stamped = chosen.items.map((i) => ({ ...i, fsDiv: basis }));
    anyFound = true;
    perYearBases.push(basis);
    yearlyAgg.push({
      year: String(year),
      fsDiv: basis,
      items: stamped,
      ...(chosen.extra.length > 0 ? { extraItems: chosen.extra } : {}),
    });
    out.items.push(...stamped);
    if (!out.year) out.year = String(year);
    out.reportUrl = `https://dart.fss.or.kr/dsab007/main.do?option=corp&corp_code=${corpCode}`;
  }
  out.found = anyFound;
  if (anyFound) {
    // 집계 규칙(설계 §2.2): 연도별 기준 집합이 하나로 수렴하면 그 값, 갈리면 "mixed".
    // 0연도 무실과면 fsDiv는 미설정(found: false) — 기존 동작 유지.
    const first = perYearBases[0];
    const uniform = perYearBases.every((b) => b === first);
    out.fsDiv = uniform && first ? first : "mixed";
    out.fsDivLabel = dc(locale, `fsDiv.${out.fsDiv}`);
  }
  if (integrityNotes.length > 0) { out.integrity = "warning"; out.integrityNotes = integrityNotes; } else { out.integrity = anyFound ? "ok" : null; }
  if (!anyFound) out.error = lastError ?? "DART lookup failed — check the corp_code";
  return out;
}

/* ── P3-7: 공시 검색 프리셋 — S7 규제 스크리닝·S9 실사 증적 수집 ── */

export interface DisclosurePreset {
  key: "recent" | "business" | "amendment" | "audit" | "capital";
  label: string;
}

export const DISCLOSURE_PRESETS: DisclosurePreset[] = (["recent", "business", "amendment", "audit", "capital"] as const).map(
  (key) => ({ key, label: dc("ko", `preset.${key}`) }),
);

export interface DisclosureRow {
  rcept_no: string;
  corp_name: string;
  report_nm: string;
  rcept_dt: string;
  preset: DisclosurePreset["key"];
}

/** 공시 제목 키워드 프리셋 — list.json의 report_nm 필터링 (OpenDART bbs_tp 조합 대비 관대함). */
const PRESET_KEYWORDS: Record<DisclosurePreset["key"], string[]> = dartData.presetKeywords as Record<
  DisclosurePreset["key"],
  string[]
>;

export async function searchDisclosures(
  corpCode: string,
  preset: DisclosurePreset["key"] = "recent",
  limit = 20,
  months = 12,
  locale = "ko",
): Promise<{ found: boolean; disclosures: DisclosureRow[]; error?: string }> {
  const key = apiKey();
  if (!key) return { found: false, disclosures: [], error: dc(locale, "error.apiKeyMissing") };
  try {
    const disclosures: DisclosureRow[] = [];
    const keywords = PRESET_KEYWORDS[preset];
    // list.json은 corp_code 지정 시 조회 기간(bgn_de/end_de)이 필수다 — 기본
    // 최근 12개월, months로 확장 가능(기술 평가 초안의 3년 근거, ADR-0141).
    const end = new Date();
    const bgn = new Date(end);
    bgn.setMonth(bgn.getMonth() - months);
    const fmt = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
    for (let pageNo = 1; pageNo <= 5 && disclosures.length < limit; pageNo++) {
      const json = await dartJson<{ status?: string; list?: Array<{ rcept_no?: string; corp_name?: string; report_nm?: string; rcept_dt?: string }> }>(
        `${BASE}/list.json?crtfc_key=${encodeURIComponent(key)}&corp_code=${encodeURIComponent(corpCode)}&bgn_de=${fmt(bgn)}&end_de=${fmt(end)}&page_no=${pageNo}&page_count=100`,
      );
      if (json.status !== "000" || !Array.isArray(json.list)) break;
      for (const r of json.list) {
        const nm = (r.report_nm ?? "").trim();
        if (keywords.length > 0 && !keywords.some((k) => nm.includes(k))) continue;
        disclosures.push({
          rcept_no: r.rcept_no ?? "",
          corp_name: (r.corp_name ?? "").trim(),
          report_nm: nm,
          rcept_dt: r.rcept_dt ?? "",
          preset,
        });
        if (disclosures.length >= limit) break;
      }
    }
    return { found: disclosures.length > 0, disclosures };
  } catch (err) {
    return { found: false, disclosures: [], error: err instanceof Error ? err.message : dc(locale, "error.disclosureSearch") };
  }
}

/** 최신 사업보고서 1건 선택 — 비정정본을 우선하고(정정만 있으면 정정 사용) rcept_dt 내림차순. */
export function selectBusinessReport(disclosures: DisclosureRow[]): DisclosureRow | null {
  const reports = disclosures.filter((d) => d.rcept_no && d.report_nm.includes(dartData.reportBusiness));
  if (reports.length === 0) return null;
  const clean = reports.filter((d) => !d.report_nm.includes(dartData.reportAmendment));
  const pool = clean.length > 0 ? clean : reports;
  return [...pool].sort((a, b) => (a.rcept_dt < b.rcept_dt ? 1 : a.rcept_dt > b.rcept_dt ? -1 : 0))[0] ?? null;
}

/**
 * Evidence selector (ADR-0199 §6.2): the newest business report by rcept_dt INCLUDING corrections — a correction
 * supersedes the facts it corrects. `selectBusinessReport` (prefers non-corrected reports) is deliberately unchanged.
 */
export function selectEvidenceBusinessReport<T extends { rcept_no: string; report_nm: string; rcept_dt: string }>(
  disclosures: readonly T[],
): T | null {
  const reports = disclosures.filter((d) => d.rcept_no && d.report_nm.includes(dartData.reportBusiness));
  if (reports.length === 0) return null;
  return (
    [...reports].sort((a, b) =>
      a.rcept_dt !== b.rcept_dt ? (a.rcept_dt < b.rcept_dt ? 1 : -1) : a.rcept_no < b.rcept_no ? 1 : a.rcept_no > b.rcept_no ? -1 : 0,
    )[0] ?? null
  );
}

export interface DartListRow {
  rcept_no: string;
  corp_code: string;
  corp_name: string;
  report_nm: string;
  rcept_dt: string;
  flr_nm: string | null;
  rm: string | null;
}

const LIST_PAGE_CAP = 30; // 3,000 rows — far above any 36-month filing count; hitting it is reported as incomplete

/**
 * Persistable disclosure list (ADR-0199 §6.2): pages through list.json with NO type filter, 100 rows per page, until
 * the last page. `rows` holds every row of the pages that succeeded even when a later page failed (those rows are true,
 * immutable facts); `complete` is true only after the LAST page succeeded — the caller advances its cursor on that alone.
 * Status 013 (no filings in range) is a complete, empty answer. Never throws.
 */
export async function listDisclosuresSince(
  corpCode: string,
  bgnDe: string,
  endDe: string,
): Promise<{ complete: boolean; rows: DartListRow[]; error?: string }> {
  const key = apiKey();
  if (!key) return { complete: false, rows: [], error: dc("ko", "error.apiKeyMissing") };
  const rows: DartListRow[] = [];
  try {
    for (let pageNo = 1; pageNo <= LIST_PAGE_CAP; pageNo++) {
      const json = await dartJson<{
        status?: string;
        total_page?: number;
        list?: Array<{ rcept_no?: string; corp_code?: string; corp_name?: string; report_nm?: string; rcept_dt?: string; flr_nm?: string; rm?: string }>;
      }>(
        `${BASE}/list.json?crtfc_key=${encodeURIComponent(key)}&corp_code=${encodeURIComponent(corpCode)}&bgn_de=${bgnDe}&end_de=${endDe}&page_no=${pageNo}&page_count=100`,
      );
      if (json.status === "013") return { complete: true, rows };
      if (json.status !== "000" || !Array.isArray(json.list)) {
        return { complete: false, rows, error: `DART list status ${json.status ?? "ERR"}` };
      }
      for (const r of json.list) {
        const rcept = (r.rcept_no ?? "").trim();
        const dt = (r.rcept_dt ?? "").trim();
        if (rcept.length !== 14 || dt.length !== 8) continue; // identity/date shape pinned by the cache CHECKs
        const code = (r.corp_code ?? "").trim();
        rows.push({
          rcept_no: rcept,
          corp_code: code.length === 8 ? code : corpCode,
          corp_name: (r.corp_name ?? "").trim(),
          report_nm: (r.report_nm ?? "").trim(),
          rcept_dt: dt,
          flr_nm: r.flr_nm?.trim() || null,
          rm: r.rm?.trim() || null,
        });
      }
      if (pageNo >= (json.total_page ?? 1)) return { complete: true, rows };
    }
    return { complete: false, rows, error: "DART list page cap reached" };
  } catch (err) {
    return { complete: false, rows, error: err instanceof Error ? err.message : dc("ko", "error.listFetch") };
  }
}

/**
 * Typed business-report list (ADR-0208): `pblntf_detail_ty=A001` returns the annual business reports (and their
 * corrections) of one company directly. The client-side `searchDisclosures(..., "business")` filter reads five pages
 * of 100 untyped rows and misses the report of a high-volume filer. Status 013 (no filings) is a complete, empty
 * answer. Never throws.
 */
export async function listBusinessReports(
  corpCode: string,
  months = 36,
  now: Date = new Date(),
): Promise<{ ok: boolean; rows: DartListRow[]; error?: string }> {
  const key = apiKey();
  if (!key) return { ok: false, rows: [], error: "DART_API_KEY is not configured" };
  const fmt = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
  const bgn = new Date(now);
  bgn.setMonth(bgn.getMonth() - months);
  const rows: DartListRow[] = [];
  try {
    for (let pageNo = 1; pageNo <= 5; pageNo++) {
      const json = await dartJson<{
        status?: string;
        total_page?: number;
        list?: Array<{ rcept_no?: string; corp_code?: string; corp_name?: string; report_nm?: string; rcept_dt?: string; flr_nm?: string; rm?: string }>;
      }>(
        `${BASE}/list.json?crtfc_key=${encodeURIComponent(key)}&corp_code=${encodeURIComponent(corpCode)}&bgn_de=${fmt(bgn)}&end_de=${fmt(now)}&pblntf_detail_ty=A001&page_no=${pageNo}&page_count=100`,
      );
      if (json.status === "013") return { ok: true, rows };
      if (json.status !== "000" || !Array.isArray(json.list)) {
        return { ok: false, rows, error: `DART list status ${json.status ?? "ERR"}` };
      }
      for (const r of json.list) {
        const rcept = (r.rcept_no ?? "").trim();
        const dt = (r.rcept_dt ?? "").trim();
        if (rcept.length !== 14 || dt.length !== 8) continue;
        const code = (r.corp_code ?? "").trim();
        rows.push({
          rcept_no: rcept,
          corp_code: code.length === 8 ? code : corpCode,
          corp_name: (r.corp_name ?? "").trim(),
          report_nm: (r.report_nm ?? "").trim(),
          rcept_dt: dt,
          flr_nm: r.flr_nm?.trim() || null,
          rm: r.rm?.trim() || null,
        });
      }
      if (pageNo >= (json.total_page ?? 1)) return { ok: true, rows };
    }
    return { ok: true, rows };
  } catch (err) {
    return { ok: false, rows, error: err instanceof Error ? err.message : "business report list failed" };
  }
}

/** One debt-securities registration statement (OpenDART bdRs.json, public offerings only). */
export interface DartDebtSecuritiesFiling {
  rcept_no: string;
  /** Credit-rating text, e.g. `AA-(outlook) (agency / agency)`; null when absent or `-`. */
  cdrt_int: string | null;
  /** Payment date (YYYY-MM-DD or YYYYMMDD) or null. */
  pymd: string | null;
  /** Guaranteed amount text; a real amount marks a guaranteed issue. */
  grt_amt: string | null;
}

/**
 * Debt-securities registration filings of one company in [bgnDe, endDe] (YYYYMMDD) with their rating text
 * (ADR-0208). bdRs.json answers groups of lists; the general-information group carries `cdrt_int`, `pymd` and the
 * guarantee fields, other groups of the same rcept_no are merged in. Status 013 is a complete, empty answer.
 * Never throws.
 */
export async function fetchDebtSecuritiesFilings(
  corpCode: string,
  bgnDe: string,
  endDe: string,
): Promise<{ ok: boolean; filings: DartDebtSecuritiesFiling[]; error?: string }> {
  const key = apiKey();
  if (!key) return { ok: false, filings: [], error: "DART_API_KEY is not configured" };
  try {
    const json = await dartJson<{
      status?: string;
      group?: Array<{ title?: string; list?: Array<Record<string, unknown>> }>;
      list?: Array<Record<string, unknown>>;
    }>(
      `${BASE}/bdRs.json?crtfc_key=${encodeURIComponent(key)}&corp_code=${encodeURIComponent(corpCode)}&bgn_de=${bgnDe}&end_de=${endDe}`,
    );
    if (json.status === "013") return { ok: true, filings: [] };
    if (json.status !== "000") return { ok: false, filings: [], error: `DART bdRs status ${json.status ?? "ERR"}` };
    const lists: Array<Record<string, unknown>> = [];
    for (const g of json.group ?? []) if (Array.isArray(g.list)) lists.push(...g.list);
    if (Array.isArray(json.list)) lists.push(...json.list);
    const byRcept = new Map<string, DartDebtSecuritiesFiling>();
    const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" && v.trim() !== "-" ? v.trim() : null);
    for (const item of lists) {
      const rcept = typeof item.rcept_no === "string" ? item.rcept_no.trim() : "";
      if (rcept.length !== 14) continue;
      const cur = byRcept.get(rcept) ?? { rcept_no: rcept, cdrt_int: null, pymd: null, grt_amt: null };
      cur.cdrt_int = cur.cdrt_int ?? text(item.cdrt_int);
      cur.pymd = cur.pymd ?? text(item.pymd);
      cur.grt_amt = cur.grt_amt ?? text(item.grt_amt);
      byRcept.set(rcept, cur);
    }
    return { ok: true, filings: [...byRcept.values()] };
  } catch (err) {
    return { ok: false, filings: [], error: err instanceof Error ? err.message : "debt securities lookup failed" };
  }
}

/* ── P3-8: 지분 안정성 시그널 — 대량보유 상황보고 요약 (S7 스코어카드 입력) ── */

export interface ShareholderSignal {
  available: boolean;
  summary: string;
  holders: Array<{ holder: string; ratio: number; change?: string; report_dt?: string }>;
  error?: string;
}

export async function getShareholderSignal(corpCode: string, locale = "ko"): Promise<ShareholderSignal> {
  const key = apiKey();
  if (!key)
    return {
      available: false,
      summary: dc(locale, "error.shareholderUnconfigured"),
      holders: [],
      error: dc(locale, "error.apiKeyMissing"),
    };
  try {
    const json = await dartJson<{ status?: string; list?: Array<{ holder_nm?: string; stkqy_irds_stkrt?: string; change_cause?: string; rpt_dtm?: string }> }>(
      `${BASE}/majorshareholders.json?crtfc_key=${encodeURIComponent(key)}&corp_code=${encodeURIComponent(corpCode)}`,
    );
    const rows = (json.list ?? []).filter((h) => h.holder_nm);
    if (json.status !== "000" || rows.length === 0) {
      return { available: false, summary: dc(locale, "error.shareholderNone"), holders: [] };
    }
    const holders = rows.slice(0, 5).map((h) => ({
      holder: (h.holder_nm ?? "").trim(),
      ratio: Number(h.stkqy_irds_stkrt ?? 0),
      change: h.change_cause?.trim() || undefined,
      report_dt: h.rpt_dtm?.slice(0, 8) || undefined,
    }));
    const top = holders[0];
    const summary = dc(locale, "error.shareholderSummary", {
      holder: top.holder,
      ratio: formatPct(top.ratio, { unit: "percent" }),
      count: holders.length,
    });
    return { available: true, summary, holders };
  } catch (err) {
    return {
      available: false,
      summary: dc(locale, "error.shareholderLookupFailed"),
      holders: [],
      error: err instanceof Error ? err.message : dc(locale, "error.shareholderFetch"),
    };
  }
}

/* ── P4-9: 공시 원문 입수 — document.xml(ZIP 내 XML) 텍스트 추출. HWP 바이너리는 미지원(OCR 후속). ── */

export interface DisclosureText {
  available: boolean;
  rcept_no: string;
  text?: string;
  truncated?: boolean;
  error?: string;
}

const MAX_DOCUMENT = 20 * 1024 * 1024;

export async function fetchDisclosureText(rceptNo: string, locale = "ko"): Promise<DisclosureText> {
  const key = apiKey();
  if (!key) return { available: false, rcept_no: rceptNo, error: dc(locale, "error.apiKeyMissing") };
  try {
    const res = await dartFetch(`${BASE}/document.xml?crtfc_key=${encodeURIComponent(key)}&rcept_no=${encodeURIComponent(rceptNo)}`, { timeoutMs: 60_000, accept: "any" });
    if (!res.ok) return { available: false, rcept_no: rceptNo, error: `DART HTTP ${res.status}` };
    const buf = Buffer.from(await res.arrayBuffer());
    if (!(buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b)) {
      return { available: false, rcept_no: rceptNo, error: dc(locale, "error.notZip") };
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- node built-ins only
    const { inflateRawSync } = require("node:zlib") as typeof import("node:zlib");
    // v1.2.0: 공시 ZIP도 corp-code 덤프와 같은 readZipEntries 중앙 디렉터리 경로를 쓴다 —
    // 기존 다음-시그니처 스캔은 압축 데이터 안의 우연한 PK 바이트쌍에서 deflate 스트림을
    // 잘라내는 위험(P5 게이트가 corp-code 쪽에서 이미 수정)을 그대로 안고 있었다.
    // 공시 ZIP은 첨부를 여러 항목으로 담을 수 있으나, 기존 선점 규칙(순서대로 첫 번째
    // 디코딩 성공 항목)을 그대로 유지한다. 이 함수는 fail-soft 계약이라 헬퍼가 던지는
    // 잘림/손상 오류도 아래 catch가 error 문자열로 바꾼다 — 던지기 없음.
    let xml = "";
    // DART names the main document `<rcept_no>.xml`; attachments (e.g. the audit report, `<rcept_no>_00760.xml`) may
    // precede it in the central directory. Try the main document first, then the previous in-order rule.
    const mainName = `${rceptNo}.xml`.toLowerCase();
    const ordered = readZipEntries(buf, "disclosure");
    ordered.sort((a, b) => Number(b.fileName.toLowerCase().endsWith(mainName)) - Number(a.fileName.toLowerCase().endsWith(mainName)));
    for (const entry of ordered) {
      if (entry.compressedSize <= 0 || entry.compressedSize > MAX_DOCUMENT) continue; // 비정상 항목 — 다음 중앙 디렉터리 항목
      try {
        const decoded = entry.compressionMethod === 8
          ? inflateRawSync(entry.data, { maxOutputLength: MAX_DOCUMENT }).toString("utf-8")
          : entry.data.toString("utf-8");
        if (decoded) { xml = decoded; break; }
      } catch { /* 다음 중앙 디렉터리 항목 시도 */ }
    }
    if (!xml) return { available: false, rcept_no: rceptNo, error: dc(locale, "error.xmlExtract") };
    // XML 태그 제거 — 원문 텍스트만 남긴다 (상한 500k 문자).
    const text = xml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 500_000);
    return { available: text.length > 0, rcept_no: rceptNo, text, truncated: text.length >= 500_000 };
  } catch (err) {
    return { available: false, rcept_no: rceptNo, error: err instanceof Error ? err.message : dc(locale, "error.textFetch") };
  }
}
