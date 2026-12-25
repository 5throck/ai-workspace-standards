// Deal board period grouping (design 2026-12-13-deals-period-grouping §3–§8).
// The board's outer axis is when a deal was REGISTERED (created_at) — immutable,
// so a card never moves between groups. Buckets are year → month, computed in a
// FIXED display time zone (Asia/Seoul): without the pin a 2027-01-01 08:00 KST
// item would land in the 2026-12 group on a UTC server.
//
// Grouping and the sort are deliberately different axes: the "recent activity"
// sort (design §11.2) orders cards INSIDE a group by the newest recorded gate
// decision, but never moves a card to another group — a group must not shift
// under a collapsed disclosure.
//
// Everything here is pure and locale-parameterised so the grouping rules are
// unit-testable without a DOM (the repo has no jsdom/happy-dom).

import { localeCollator } from "./format.ts";
import { defaultLocale, intlTag } from "../i18n/config.ts";

/** Display time zone every period bucket is computed in (design §5, time zone). */
export const BOARD_TIME_ZONE = "Asia/Seoul";

/** Cards rendered per group before the "show more" button (design §4). */
export const GROUP_RENDER_CAP = 24;

/** Above this many month groups the chip row becomes two selects (design §3.2). */
export const PERIOD_CHIP_LIMIT = 12;

/** Group id for rows whose created_at is missing or unparseable (defensive — both columns are NOT NULL). */
export const UNKNOWN_GROUP_ID = "unknown";

export const PERIOD_PARAM = "period";
export const OPEN_PARAM = "open";

export type BoardSort = "newest" | "oldest" | "name" | "activity";
export const BOARD_SORTS: readonly BoardSort[] = ["newest", "oldest", "name", "activity"];

export interface MonthBucket {
  year: number;
  /** 1–12. */
  month: number;
}

/** Shape the grouping needs from a card — structural so the lib stays component-free. */
export interface PeriodDated {
  createdAt?: string | null;
  name?: string;
  /** Newest recorded gate decision; absent/null = no activity recorded (sort: last). */
  lastActivityAt?: string | null;
}

export interface PeriodGroup<T> {
  /** "2026-12" or UNKNOWN_GROUP_ID. */
  id: string;
  year: number | null;
  month: number | null;
  items: T[];
}

const BUCKET_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: BOARD_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function parts(iso: string): Record<string, string> | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const out: Record<string, string> = {};
  for (const p of BUCKET_FMT.formatToParts(d)) out[p.type] = p.value;
  return out;
}

/** Seoul-fixed year/month of an ISO timestamp; null when absent or unparseable. */
export function monthBucket(iso: string | null | undefined): MonthBucket | null {
  if (!iso) return null;
  const p = parts(iso);
  if (!p) return null;
  const year = Number(p.year);
  const month = Number(p.month);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return null;
  return { year, month };
}

/** "YYYY-MM" group id of an ISO timestamp; UNKNOWN_GROUP_ID when there is no usable date. */
export function monthGroupId(iso: string | null | undefined): string {
  const b = monthBucket(iso);
  return b ? bucketId(b) : UNKNOWN_GROUP_ID;
}

export function bucketId(b: MonthBucket): string {
  return `${b.year}-${String(b.month).padStart(2, "0")}`;
}

/** "YYYY-MM-DD" in the board time zone — the card meta date (design §3.3). */
export function boardDateText(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const p = parts(iso);
  if (!p) return null;
  return `${p.year}-${p.month}-${p.day}`;
}

/** Current Seoul year/month — the default scope. */
export function boardNow(now: Date = new Date()): MonthBucket {
  const p = parts(now.toISOString());
  // parts() cannot be null for a valid Date.
  return { year: Number(p?.year), month: Number(p?.month) };
}

function createdAtMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function collatorFor(locale: string): Intl.Collator {
  return localeCollator(locale, { sensitivity: "base", numeric: true });
}

/**
 * Group cards by Seoul year/month, newest group first, the no-date group last
 * (design §8.2 — it must not sort as 1970). Sorting applies INSIDE a group
 * only: the period decides the order BETWEEN groups. Ties keep input order
 * (explicit index tiebreak — stable regardless of engine).
 */
export function groupByMonth<T extends PeriodDated>(
  items: readonly T[],
  opts: { sort?: BoardSort; locale?: string } = {},
): PeriodGroup<T>[] {
  const sort = opts.sort ?? "newest";
  const collator = collatorFor(opts.locale ?? defaultLocale);
  const buckets = new Map<string, PeriodGroup<T>>();
  const unknown: PeriodGroup<T> = { id: UNKNOWN_GROUP_ID, year: null, month: null, items: [] };
  for (const item of items) {
    const b = monthBucket(item.createdAt);
    if (!b) {
      unknown.items.push(item);
      continue;
    }
    const id = bucketId(b);
    const group = buckets.get(id) ?? { id, year: b.year, month: b.month, items: [] };
    group.items.push(item);
    buckets.set(id, group);
  }
  const groups = [...buckets.values()].sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || (b.month ?? 0) - (a.month ?? 0));
  for (const g of groups) g.items = sortWithin(g.items, sort, collator);
  if (unknown.items.length > 0) {
    unknown.items = sortWithin(unknown.items, sort, collator);
    groups.push(unknown);
  }
  return groups;
}

/** Sort a group's cards; ties keep their incoming order (stable by index). */
export function sortWithin<T extends PeriodDated>(items: readonly T[], sort: BoardSort, collator: Intl.Collator): T[] {
  const indexed = items.map((item, index) => ({ item, index }));
  indexed.sort((a, b) => {
    const primary = compare(a.item, b.item, sort, collator);
    return primary !== 0 ? primary : a.index - b.index;
  });
  return indexed.map((e) => e.item);
}

function compare(a: PeriodDated, b: PeriodDated, sort: BoardSort, collator: Intl.Collator): number {
  if (sort === "name") return collator.compare(a.name ?? "", b.name ?? "");
  if (sort === "activity") return compareActivity(a, b);
  const at = createdAtMs(a.createdAt);
  const bt = createdAtMs(b.createdAt);
  const av = at ?? Number.NEGATIVE_INFINITY;
  const bv = bt ?? Number.NEGATIVE_INFINITY;
  return sort === "oldest" ? av - bv : bv - av;
}

/**
 * "Recent activity" (design 2026-12-13-deals-period-grouping §11.2): newest
 * recorded gate decision first. The two rules that keep it honest:
 *
 *  1. A card with NO recorded activity sorts after every card that has one —
 *     absence is not "recent", so it must not outrank a real decision.
 *  2. Within the no-activity tail the documented secondary key is `created_at`,
 *     newest first. Registration IS the only dated event such a deal has, so a
 *     newly created item sits above an untouched old one, and an untouched old
 *     item never jumps above a newly created one.
 *
 * Between two cards that both have activity, the newer decision wins; a tie
 * falls back to the newer registration and then to the input index (stable, see
 * sortWithin). Grouping stays on `created_at` — this comparator only orders
 * cards inside a period group.
 */
function compareActivity(a: PeriodDated, b: PeriodDated): number {
  const at = createdAtMs(a.lastActivityAt);
  const bt = createdAtMs(b.lastActivityAt);
  if (at === null && bt === null) return compareRegistrationDesc(a, b);
  if (at === null) return 1;
  if (bt === null) return -1;
  if (at !== bt) return bt - at;
  return compareRegistrationDesc(a, b);
}

function compareRegistrationDesc(a: PeriodDated, b: PeriodDated): number {
  const at = createdAtMs(a.createdAt) ?? Number.NEGATIVE_INFINITY;
  const bt = createdAtMs(b.createdAt) ?? Number.NEGATIVE_INFINITY;
  return bt - at;
}

/* ── Period scope: "all" | "YYYY" | "YYYY-MM" ─────────────────────────────── */

export const SCOPE_ALL = "all";

/** A valid scope id, else the default scope (this year — design §3, decision 2). */
export function parsePeriodScope(raw: string | null | undefined, now: Date = new Date()): string {
  if (raw === SCOPE_ALL) return SCOPE_ALL;
  if (raw && /^\d{4}$/.test(raw)) return raw;
  if (raw && /^\d{4}-\d{2}$/.test(raw) && Number(raw.slice(5)) >= 1 && Number(raw.slice(5)) <= 12) return raw;
  return String(boardNow(now).year);
}

/** Does a card's bucket fall inside the scope? A card with no date only shows under "all". */
export function scopeMatches(scopeId: string, bucket: MonthBucket | null): boolean {
  if (scopeId === SCOPE_ALL) return true;
  if (!bucket) return false;
  if (/^\d{4}$/.test(scopeId)) return String(bucket.year) === scopeId;
  return bucketId(bucket) === scopeId;
}

export function filterByScope<T extends PeriodDated>(items: readonly T[], scopeId: string): T[] {
  if (scopeId === SCOPE_ALL) return [...items];
  return items.filter((item) => scopeMatches(scopeId, monthBucket(item.createdAt)));
}

/**
 * Default expansion (design §3 decision 2, revised 2026-12-14): the MOST RECENT
 * month group is open and every other group is collapsed.
 *
 * "Most recent" means the newest month that actually has cards — an empty month
 * is never rendered, so the newest group present IS the most recent month with
 * cards (the current calendar month being empty opens the month before it, not
 * nothing). Picked by (year, month) rather than by input order, so the rule does
 * not depend on the caller having sorted the groups. One rule for every scope: a
 * narrowed past year opens its newest month only. The no-date group never opens.
 */
export function defaultOpenGroupIds(
  groups: ReadonlyArray<Pick<PeriodGroup<unknown>, "id" | "year" | "month">>,
): string[] {
  let newest: { id: string; year: number; month: number } | null = null;
  for (const g of groups) {
    const year = g.year;
    const month = g.month;
    if (year === null || month === null) continue;
    if (newest === null || year > newest.year || (year === newest.year && month > newest.month)) {
      newest = { id: g.id, year, month };
    }
  }
  return newest ? [newest.id] : [];
}

/** Expanded set for a render: an explicit URL list wins over the computed default. */
export function resolveOpenGroupIds(
  groups: ReadonlyArray<Pick<PeriodGroup<unknown>, "id" | "year" | "month">>,
  urlOpen: readonly string[] | null,
): string[] {
  const known = new Set(groups.map((g) => g.id));
  // null = no URL list (first visit → computed default). An EMPTY array is the
  // user having closed every group — that must stay closed, not snap back to
  // the default.
  if (urlOpen !== null) return urlOpen.filter((id) => known.has(id));
  return defaultOpenGroupIds(groups);
}

export function parseOpenIds(raw: string | null | undefined): string[] | null {
  if (raw === null || raw === undefined) return null;
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function formatOpenIds(ids: Iterable<string>): string {
  return [...ids].sort().join(",");
}

/** Cards rendered for a group: CAP per round, +CAP for every "show more". */
export function visibleCardCount(total: number, extraRounds: number): number {
  const rounds = Number.isFinite(extraRounds) && extraRounds > 0 ? Math.floor(extraRounds) : 0;
  return Math.min(total, GROUP_RENDER_CAP * (rounds + 1));
}

/**
 * Is this group expanded? While a search is active every group in the result is
 * open — the query must never leave its own match hidden behind a fold, and the
 * user's fold state comes back when the query is cleared (design §3.3, §10 R8).
 */
export function groupIsOpen(id: string, openIds: readonly string[], searching: boolean): boolean {
  return searching ? true : openIds.includes(id);
}

/* ── Period selector options ──────────────────────────────────────────────── */

export interface PeriodOptions {
  /** Descending years present on the board (no-date cards excluded). */
  years: number[];
  /** Descending "YYYY-MM" ids present on the board (no-date cards excluded). */
  months: string[];
}

export function periodOptions(items: readonly PeriodDated[]): PeriodOptions {
  const years = new Set<number>();
  const months = new Set<string>();
  for (const item of items) {
    const b = monthBucket(item.createdAt);
    if (!b) continue;
    years.add(b.year);
    months.add(bucketId(b));
  }
  return {
    years: [...years].sort((a, b) => b - a),
    months: [...months].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)),
  };
}

export type PeriodSelectorMode = "chips" | "select";

/** Above PERIOD_CHIP_LIMIT month chips the row switches to year + month selects (design §3.2). */
export function periodSelectorMode(monthCount: number): PeriodSelectorMode {
  return monthCount > PERIOD_CHIP_LIMIT ? "select" : "chips";
}

/* ── Labels ───────────────────────────────────────────────────────────────── */

/**
 * Group label: "2026년 12월" in ko, "December 2026" in en — Intl, so no
 * per-month catalog keys are needed. Year scope labels use the month form too,
 * which keeps the year visible when scope=all.
 */
export function periodLabel(group: { year: number | null; month: number | null }, locale: string): string | null {
  if (group.year === null || group.month === null) return null;
  return new Intl.DateTimeFormat(intlTag(locale), {
    timeZone: "UTC",
    year: "numeric",
    month: "long",
  }).format(new Date(Date.UTC(group.year, group.month - 1, 1)));
}

/** "2026" / "2026년" — the year chip and the select option label. */
export function yearLabel(year: number, locale: string): string {
  return new Intl.DateTimeFormat(intlTag(locale), {
    timeZone: "UTC",
    year: "numeric",
  }).format(new Date(Date.UTC(year, 0, 1)));
}
