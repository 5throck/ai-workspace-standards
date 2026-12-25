// Admin-managed S1 trusted source-domain registry (design
// 2026-12-15-s1-search-source-acquisition-design D-4, §5.2 follow-up; migration 0223).
//
// GET  — list/filter registry entries; includes the allowed category keys plus
//        category metadata (Korean/English labels, credibility tier).
// POST — create an admin entry; audited `s1_source_domain.create` with the id as target.
import { getDb } from "../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../db/lib/access-control.ts";
import { authenticate, requireAdmin } from "../../../../lib/auth.ts";
import { badRequest, fail, ok } from "../../../../lib/envelope.ts";
import { SOURCE_DOMAIN_CATEGORIES, SOURCE_DOMAIN_REGISTRY } from "../../../../lib/s1-source-domains.ts";
import {
  SourceDomainStoreError,
  createSourceDomain,
  listSourceDomains,
} from "../../../../lib/s1-source-domains-store.ts";

const CREATE_FIELDS = new Set([
  "id",
  "name_ko",
  "name_en",
  "site_url",
  "domains",
  "category",
  "markets",
  "priority",
  "active",
  "source",
  "notes",
]);

function parsePositiveInt(
  raw: string | null,
  field: string,
): { ok: true; value: number | undefined } | { ok: false; message: string } {
  if (raw === null || raw.trim() === "") return { ok: true, value: undefined };
  if (!/^\d+$/.test(raw.trim())) return { ok: false, message: `${field} must be a non-negative integer.` };
  const value = Number.parseInt(raw.trim(), 10);
  if (!Number.isSafeInteger(value)) return { ok: false, message: `${field} is too large.` };
  return { ok: true, value };
}

export async function GET(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireAdmin(auth.auth);
  if (denied) return denied;

  const params = new URL(request.url).searchParams;
  const q = params.get("q") ?? undefined;
  const category = params.get("category") ?? undefined;
  const market = params.get("market") ?? undefined;
  const activeRaw = params.get("active");
  let active: boolean | undefined;
  if (activeRaw !== null && activeRaw.trim() !== "") {
    const normalized = activeRaw.trim().toLowerCase();
    if (normalized === "true" || normalized === "1" || normalized === "active") active = true;
    else if (normalized === "false" || normalized === "0" || normalized === "inactive") active = false;
    else return badRequest("invalid_request", 'active must be "true" or "false".');
  }
  const limit = parsePositiveInt(params.get("limit"), "limit");
  if (!limit.ok) return badRequest("invalid_request", limit.message);
  const offset = parsePositiveInt(params.get("offset"), "offset");
  if (!offset.ok) return badRequest("invalid_request", offset.message);

  try {
    const { items, total } = listSourceDomains(getDb(), {
      ...(q !== undefined ? { q } : {}),
      ...(category !== undefined ? { category } : {}),
      ...(market !== undefined ? { market } : {}),
      ...(active !== undefined ? { active } : {}),
      ...(limit.value !== undefined ? { limit: limit.value } : {}),
      ...(offset.value !== undefined ? { offset: offset.value } : {}),
    });
    const categoryMeta = Object.fromEntries(
      SOURCE_DOMAIN_CATEGORIES.map((key) => {
        const meta = SOURCE_DOMAIN_REGISTRY.categories[key];
        return [
          key,
          {
            label_ko: meta.labelKo,
            label_en: meta.labelEn,
            credibility_tier: meta.credibilityTier,
          },
        ];
      }),
    );
    return ok({ items, total, categories: [...SOURCE_DOMAIN_CATEGORIES], category_meta: categoryMeta });
  } catch (err) {
    if (err instanceof SourceDomainStoreError) return fail(err.status, err.code, err.message, err.details);
    throw err;
  }
}

export async function POST(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireAdmin(auth.auth);
  if (denied) return denied;

  const body = (await request.json().catch(() => null)) as unknown;
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return badRequest("invalid_request", "request body must be a JSON object.");
  }
  const record = body as Record<string, unknown>;
  const unknownFields = Object.keys(record).filter((key) => !CREATE_FIELDS.has(key));
  if (unknownFields.length > 0) {
    return badRequest("invalid_request", `unknown field(s): ${unknownFields.join(", ")}.`);
  }

  const db = getDb();
  const now = new Date().toISOString();
  try {
    const item = db.transaction(() => {
      const created = createSourceDomain(db, record, auth.auth.userId, { now });
      appendAudit(db, {
        actor: auth.auth.userId,
        action: "s1_source_domain.create",
        target: created.id,
        now,
      });
      return created;
    })();
    return ok({ item }, 201);
  } catch (err) {
    if (err instanceof SourceDomainStoreError) return fail(err.status, err.code, err.message, err.details);
    throw err;
  }
}
