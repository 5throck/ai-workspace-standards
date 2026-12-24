// Request output-locale resolution (ADR-0230 decision 4, design
// 2026-12-16-llm-output-locale §4.1).
//
// Precedence: explicit `locale` in body or query -> NEXT_LOCALE cookie ->
// app_user.preferred_locale (authenticated caller) -> Accept-Language ->
// defaultLocale. Negotiation itself is the pure `negotiateLocale` in
// i18n/negotiate.ts; this module only collects the inputs from the Request,
// the auth context and the optional database lookup.
//
// Unauthenticated callers (no ctx / no userId) skip the profile step. Header
// values are never logged.
import type { Database } from "bun:sqlite";
import { getDb } from "../../../db/client.ts";
import { LOCALE_COOKIE, type Locale, isLocale } from "../i18n/config.ts";
import { negotiateLocale } from "../i18n/negotiate.ts";

export interface RequestLocaleContext {
  /** AuthContext.userId (app_user.user_id) of the authenticated caller. */
  userId?: string | null;
}

export interface ResolveRequestLocaleOptions {
  /** Pre-parsed explicit value (avoids re-reading an already consumed body). */
  explicit?: unknown;
  /** Database handle (tests); defaults to getDb(). */
  db?: Database;
}

function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key !== name) continue;
    const raw = rest.join("=");
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return undefined;
}

function queryLocale(request: Request): unknown {
  try {
    return new URL(request.url).searchParams.get("locale");
  } catch {
    return null;
  }
}

async function bodyLocale(request: Request): Promise<unknown> {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD") return null;
  try {
    const parsed = (await request.clone().json()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return (parsed as Record<string, unknown>).locale;
  } catch {
    return null;
  }
}

/** First supported explicit value: body `locale`, then query `locale`. */
function supportedExplicit(...candidates: unknown[]): string | null {
  for (const candidate of candidates) {
    if (isLocale(candidate)) return candidate;
  }
  return null;
}

/** Look up app_user.preferred_locale for an authenticated user; never throws
 * (absent user / unmigrated column / DB error resolve to null). */
export function lookupPreferredLocale(userId: string, db: Database = getDb()): string | null {
  try {
    const row = db.query("SELECT preferred_locale FROM app_user WHERE user_id = ?").get(userId) as
      | { preferred_locale?: string | null }
      | undefined;
    return row?.preferred_locale ?? null;
  } catch {
    return null;
  }
}

/** Resolve the output locale for an interactive request (§4.1). */
export async function resolveRequestLocale(
  request: Request,
  ctx?: RequestLocaleContext | null,
  opts: ResolveRequestLocaleOptions = {},
): Promise<Locale> {
  const fromBody = opts.explicit !== undefined ? opts.explicit : await bodyLocale(request);
  const explicit = supportedExplicit(fromBody, queryLocale(request));
  const cookie = readCookie(request, LOCALE_COOKIE);
  const profile = ctx?.userId ? lookupPreferredLocale(ctx.userId, opts.db ?? getDb()) : null;
  const acceptLanguage = request.headers.get("accept-language");
  return negotiateLocale({ explicit, cookie, profile, acceptLanguage });
}
