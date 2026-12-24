// GET /api/share/[token] — PUBLIC (unauthenticated) safe-share access.
// Watermarked snapshot delivery: revoked or expired links 404-equivalent
// (indistinguishable "not_found" — a dead link never confirms it existed);
// every successful access appends a share_access row. ADR-0123 #4.
//
// T-20261208-006 hardening:
//   class 1 — per-identity sliding-window limit on the trusted identity source
//     (lib/client-identity.ts) so link tokens cannot be enumerated at speed;
//   class 3 — concurrency ceiling per identity;
//   class 4 — the token is validated as a ULID before the query, so arbitrary
//     input (oversized, wrong charset, encoded junk) returns the uniform
//     not-found shape instead of reaching the database or JSON parser; stored
//     payload parse failure is contained, never a 500.
import { getDb } from "../../../../../../db/client.ts";
import { ulid } from "../../../../../../db/lib/ulid.ts";
import { ok } from "../../../../lib/envelope.ts";
import { resolveClientIdentity } from "../../../../lib/client-identity.ts";
import { rateCheck } from "../../../../lib/mcp/request-meta.ts";
import { tryAcquireSlot } from "../../../../lib/public-route-guards.ts";

const SHARE_WINDOW_MS = 60_000;
const SHARE_MAX_PER_WINDOW = 60;
const SHARE_MAX_KEYS = 20_000;
// ULID: 26 Crockford base32 characters (no I, L, O, U).
const ULID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;

const shareHits = new Map<string, number[]>();

function notFound() {
  return ok({ found: false }, 200, { access: "not_found" });
}

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const identity = resolveClientIdentity(request);
  const release = tryAcquireSlot("share-lookup", identity.key);
  if (!release) {
    return ok({ found: false }, 200, { access: "throttled" });
  }
  try {
    const check = rateCheck(shareHits, identity.key, Date.now(), {
      windowMs: SHARE_WINDOW_MS,
      max: SHARE_MAX_PER_WINDOW,
      maxKeys: SHARE_MAX_KEYS,
    });
    if (check.limited) return ok({ found: false }, 200, { access: "throttled" });

    const { token } = await params;
    if (typeof token !== "string" || !ULID_PATTERN.test(token)) return notFound();

    const db = getDb();
    const link = db
      .query("SELECT id, title, payload_json, expires_at, revoked_at, watermark FROM share_link WHERE token = ?")
      .get(token) as
      | {
          id: string;
          title: string;
          payload_json: string;
          expires_at: string;
          revoked_at: string | null;
          watermark: string | null;
        }
      | undefined;
    if (!link || link.revoked_at || link.expires_at < new Date().toISOString()) {
      return notFound();
    }
    db.run("INSERT INTO share_access (id, link_id, accessed_at) VALUES (?,?,?)", [
      ulid(),
      link.id,
      new Date().toISOString(),
    ]);
    let payload: unknown;
    try {
      payload = JSON.parse(link.payload_json) as unknown;
    } catch {
      // Stored-record corruption is not caller input; keep the dead-link shape
      // rather than turning the route into a 500 oracle.
      console.error(JSON.stringify({ event: "share_payload_unparseable", link_id: link.id }));
      return notFound();
    }
    return ok(
      {
        found: true,
        title: link.title,
        watermark: link.watermark,
        payload,
      },
      200,
      { access: "granted" },
    );
  } finally {
    release();
  }
}
