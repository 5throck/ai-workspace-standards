// @version 1.0.0
/**
 * In-process LRU + TTL cache for S1 web search results (design
 * 2026-12-15-s1-search-source-acquisition-design D-3, Phase 3).
 *
 * Scope rules:
 *  - process memory only (no persistence, no cross-process sharing);
 *  - default TTL 24 h, max 200 entries, LRU eviction on access;
 *  - callers cache only successful provider results (failures are never cached);
 *  - injectable clock and explicit reset hooks so unit tests stay deterministic;
 *  - disabled unless S1_SEARCH_CACHE_ENABLED is explicitly truthy (opt-in flag so
 *    unrelated test suites do not accidentally share cached results).
 */

export const DEFAULT_SEARCH_CACHE_TTL_MS = 24 * 60 * 60 * 1_000;
export const DEFAULT_SEARCH_CACHE_MAX_ENTRIES = 200;

export type MemoryLruTtlClock = () => number;

export interface MemoryLruTtlCacheOptions {
  maxEntries?: number;
  ttlMs?: number;
  now?: MemoryLruTtlClock;
}

interface CacheRecord<T> {
  value: T;
  expiresAt: number;
}

export class MemoryLruTtlCache<T = unknown> {
  private readonly entries = new Map<string, CacheRecord<T>>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;
  private nowFn: MemoryLruTtlClock;

  constructor(opts: MemoryLruTtlCacheOptions = {}) {
    const maxEntries =
      typeof opts.maxEntries === "number" && Number.isFinite(opts.maxEntries) && opts.maxEntries > 0
        ? Math.floor(opts.maxEntries)
        : DEFAULT_SEARCH_CACHE_MAX_ENTRIES;
    const ttlMs =
      typeof opts.ttlMs === "number" && Number.isFinite(opts.ttlMs) && opts.ttlMs > 0
        ? opts.ttlMs
        : DEFAULT_SEARCH_CACHE_TTL_MS;
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
    this.nowFn = opts.now ?? (() => Date.now());
  }

  get size(): number {
    this.prune();
    return this.entries.size;
  }

  setClock(fn: MemoryLruTtlClock | null): void {
    this.nowFn = fn ?? (() => Date.now());
  }

  get(key: string): T | undefined {
    const rec = this.entries.get(key);
    if (!rec) return undefined;
    if (rec.expiresAt <= this.nowFn()) {
      this.entries.delete(key);
      return undefined;
    }
    // Move to most-recently-used position.
    this.entries.delete(key);
    this.entries.set(key, rec);
    return rec.value;
  }

  has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  set(key: string, value: T): void {
    const now = this.nowFn();
    this.prune(now);
    if (this.entries.has(key)) this.entries.delete(key);
    while (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.entries.delete(oldest.value);
    }
    this.entries.set(key, { value, expiresAt: now + this.ttlMs });
  }

  delete(key: string): boolean {
    return this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  prune(at: number = this.nowFn()): void {
    for (const [key, rec] of this.entries) {
      if (rec.expiresAt <= at) this.entries.delete(key);
    }
  }
}

/** Shared singleton used by web-research when S1_SEARCH_CACHE_ENABLED is truthy. */
export const searchResultCache = new MemoryLruTtlCache<unknown>();

/** Cache key per D-3: (query, locale.gl, locale.hl, provider). */
export function searchCacheKey(query: string, gl: string, hl: string, provider: string): string {
  return JSON.stringify([String(query ?? "").trim(), String(gl ?? ""), String(hl ?? ""), String(provider ?? "")]);
}

export function isSearchCacheEnabled(): boolean {
  const raw = process.env.S1_SEARCH_CACHE_ENABLED;
  if (!raw) return false;
  return ["1", "true", "yes", "on"].includes(raw.trim().toLowerCase());
}

export function resetSearchCacheForTests(): void {
  searchResultCache.setClock(null);
  searchResultCache.clear();
}

export function setSearchCacheClockForTests(fn: (() => number) | null): void {
  searchResultCache.setClock(fn);
}
