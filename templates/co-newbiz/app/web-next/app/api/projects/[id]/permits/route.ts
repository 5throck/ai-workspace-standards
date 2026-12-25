import { withRouteRefusalAudit } from "../../../../../lib/auth-refusal-audit.ts";
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { ulid } from "../../../../../../../db/lib/ulid.ts";
import { authenticate } from "../../../../../lib/auth.ts";
import { badRequest, forbidden, notFound, ok } from "../../../../../lib/envelope.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { overlayCertification, overlayPermit } from "../../../../../lib/localization/s9-s12.ts";
import { visibleProject } from "../../../../../lib/project-visibility.ts";

// GET/POST /api/projects/[id]/permits — permits and certifications tracked
// SEPARATELY (flow.spec; certification-agent). B5. GET returns both lists +
// the critical-path edges; POST creates one row (kind: permit | certification).
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!visibleProject(auth.auth, id, { includeClosed: true, includeDeleted: true })) return notFound();
  const db = getDb();
  const locale = await resolveRequestLocale(request, auth.auth, { db });
  const permits = (
    db.query("SELECT * FROM permit WHERE project_id = ? ORDER BY rowid").all(id) as Record<string, unknown>[]
  ).map((row) => overlayPermit(db, row, locale));
  const certifications = (
    db.query("SELECT * FROM certification WHERE project_id = ? ORDER BY rowid").all(id) as Record<string, unknown>[]
  ).map((row) => overlayCertification(db, row, locale));
  return ok({ permits, certifications }, 200, { permits: permits.length, certifications: certifications.length });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  if (auth.auth.role === "viewer")
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "Registering permits/certifications requires the analyst role or higher."),
    );
  const { id } = await params;
  if (!visibleProject(auth.auth, id)) return notFound();
  const body = (await request.json().catch(() => null)) as {
    kind?: string;
    name?: string;
    agency?: string | null;
    statutory_days?: number | null;
    transferable_on_coc?: string | null;
    status?: string;
    locale?: unknown;
  } | null;
  if (body?.kind !== "permit" && body?.kind !== "certification") {
    return badRequest("kind_required", "kind must be permit or certification.");
  }
  if (!body?.name?.trim()) return badRequest("name_required", "name is required.");
  const rid = ulid();
  if (body.kind === "permit") {
    getDb().run("INSERT INTO permit (id, project_id, name, agency, statutory_days, status) VALUES (?,?,?,?,?,?)", [
      rid,
      id,
      body.name.trim(),
      body.agency?.trim() || null,
      body.statutory_days ?? null,
      body.status?.trim() || "not_started",
    ]);
  } else {
    getDb().run(
      `INSERT INTO certification (id, project_id, name, agency, statutory_days, status, transferable_on_coc)
       VALUES (?,?,?,?,?,?,?)`,
      [
        rid,
        id,
        body.name.trim(),
        body.agency?.trim() || null,
        body.statutory_days ?? null,
        body.status?.trim() || "not_started",
        body.transferable_on_coc?.trim() || null,
      ],
    );
  }
  appendAudit(getDb(), {
    actor: auth.auth.userId,
    action: `${body.kind}.create`,
    target: `${id}:${rid}`,
    now: new Date().toISOString(),
  });
  const locale = await resolveRequestLocale(request, auth.auth, { db: getDb(), explicit: body.locale ?? null });
  const created = getDb().query(`SELECT * FROM ${body.kind} WHERE id = ?`).get(rid) as Record<string, unknown>;
  return ok(
    body.kind === "permit"
      ? { id: rid, kind: body.kind, permit: overlayPermit(getDb(), created, locale) }
      : { id: rid, kind: body.kind, certification: overlayCertification(getDb(), created, locale) },
    201,
  );
}

const STATUS_ALLOWED = new Set(["not_started", "in_progress", "granted", "denied", "withdrawn"]);

// DELETE ?kind=permit|certification&id= — remove a tracked permit/certification
// (2026-10-21 lifecycle: the register had no delete). Critical-path edges
// referencing the row are removed first; hard delete + audit; analyst+.
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  if (auth.auth.role === "viewer")
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "Deleting permits/certifications requires the analyst role or higher."),
    );
  const { id } = await params;
  if (!visibleProject(auth.auth, id)) return notFound();
  const url = new URL(request.url);
  const kind = url.searchParams.get("kind") ?? "";
  const rid = url.searchParams.get("id") ?? "";
  if (kind !== "permit" && kind !== "certification")
    return badRequest("kind_required", "kind must be permit or certification.");
  const db = getDb();
  const table = kind === "permit" ? "permit" : "certification";
  const row = db.query(`SELECT id FROM ${table} WHERE id = ? AND project_id = ?`).get(rid, id) as
    | { id: string }
    | undefined;
  if (!row) return notFound();
  const now = new Date().toISOString();
  db.transaction(() => {
    db.run(`DELETE FROM ${kind}_edge WHERE from_${kind}_id = ? OR to_${kind}_id = ?`, [rid, rid]);
    db.run(`DELETE FROM ${table} WHERE id = ?`, [rid]);
    appendAudit(db, { actor: auth.auth.userId, action: `${kind}.deleted`, target: `${id}:${rid}`, now });
  })();
  return ok({ id: rid, kind }, 200);
}

// PUT — status update on a tracked permit/certification (2026-10-21 lifecycle:
// the status column existed but nothing could change it). analyst+, audited.
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  if (auth.auth.role === "viewer")
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "Updating permits/certifications requires the analyst role or higher."),
    );
  const { id } = await params;
  if (!visibleProject(auth.auth, id)) return notFound();
  const body = (await request.json().catch(() => null)) as { kind?: unknown; id?: unknown; status?: unknown } | null;
  const kind = body?.kind === "permit" || body?.kind === "certification" ? body.kind : null;
  const rid = typeof body?.id === "string" ? body.id : "";
  const status = typeof body?.status === "string" ? body.status.trim() : "";
  if (!kind || !rid) return badRequest("invalid_request", "kind and id are required.");
  if (!status) return badRequest("invalid_request", "status is required.");
  if (!STATUS_ALLOWED.has(status))
    return badRequest("invalid_request", `status must be one of: ${[...STATUS_ALLOWED].join(" | ")}.`);
  const db = getDb();
  const row = db.query(`SELECT id FROM ${kind} WHERE id = ? AND project_id = ?`).get(rid, id) as
    | { id: string }
    | undefined;
  if (!row) return notFound();
  const now = new Date().toISOString();
  db.run(`UPDATE ${kind} SET status = ? WHERE id = ?`, [status, rid]);
  appendAudit(db, { actor: auth.auth.userId, action: `${kind}.status_changed`, target: `${id}:${rid}:${status}`, now });
  return ok({ id: rid, kind, status }, 200);
}
