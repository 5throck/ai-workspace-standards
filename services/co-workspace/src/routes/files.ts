import { DOWNLOAD_MAX_BYTES, listTenantFiles, readTenantFile, readTenantFileBytes } from "../tenant-files";
import { HttpError, jsonResponse, readBoundedJsonObject } from "../http";
import { principalHasTenantAccess, requireTenantAccess } from "../access";
import { sessionTokenFromCookie } from "../users";
import { attachScratchDir } from "../attach";
import {
  CONV_SEARCH_BODY_CAP,
  CONV_SEARCH_MAX_RESULTS,
  CONV_SEARCH_MAX_TEAMS,
  CONV_SEARCH_SCAN_ROWS,
  CONV_SEARCH_TEAM_WINDOW,
  HISTORY_QUERY_BODY_CAP,
  HISTORY_QUERY_SCAN_ROWS,
  normalizeHistoryQuery,
  parseConversationContinuation,
  parseHistoryBeforeSeq,
  parseHistoryPageSize,
  queryHistoryRows,
  searchConversations,
} from "../history-query";
import type { GatewayState } from "../state";
import type { TenantRecord } from "../tenant";
import type { Ctx } from "./ctx";

export async function handleFiles(state: GatewayState, req: Request, ctx: Ctx): Promise<Response | null> {
  const { path } = ctx;
  // Wave A (P11): tenant files listing / content, and turn history.
  // Addendum 17: attached tenants browse the per-session SCRATCH — the same directory the
  // session container mounts at /work/project. rec.projectDir for an attached tenant is the
  // HUB checkout; pointing this API at it would hand the spoke key read access to the whole
  // hub working tree through the gateway, defeating the scratch+ticket-queue mount policy
  // (the session cannot read the hub tree in this pilot posture — nor can its API surface).
  const filesRootOf = (rec: TenantRecord): string => (rec.kind === "attached" ? attachScratchDir(rec) : rec.projectDir);
  const filesRoute = path.match(/^\/tenants\/([^/]+)\/files(?:\/(.*))?$/);
  if (req.method === "GET" && filesRoute) {
    const rec = state.registry.get(decodeURIComponent(filesRoute[1]));
    if (!rec) throw new HttpError(404, `tenant ${filesRoute[1]} not found`);
    const rel = filesRoute[2] ? decodeURIComponent(filesRoute[2]) : "";
    requireTenantAccess(state, req, rec);
    const entries = listTenantFiles(filesRootOf(rec), rel);
    if (entries === null) throw new HttpError(404, "path not found or not allowed");
    return jsonResponse({ path: rel, entries });
  }

  const fileRoute = path.match(/^\/tenants\/([^/]+)\/file\/(.+)$/);
  if (req.method === "GET" && fileRoute) {
    const rec = state.registry.get(decodeURIComponent(fileRoute[1]));
    if (!rec) throw new HttpError(404, `tenant ${fileRoute[1]} not found`);
    const rel = decodeURIComponent(fileRoute[2]);
    requireTenantAccess(state, req, rec);
    const content = readTenantFile(filesRootOf(rec), rel);
    if (content === null) throw new HttpError(404, "file not found or not allowed");
    if ("tooLarge" in content) throw new HttpError(413, "file exceeds the 256KB preview cap");
    return jsonResponse({ path: rel, content: content.content });
  }

  // File-workflow design (2026-12-27): bounded authorized binary download beside the
  // existing listing and text preview. Same tenant access gate, same root selection
  // (attached teams serve their session scratch), same confinement + denylist rules,
  // regular files only, ONE verified handle (see readTenantFileBytes), 10 MiB cap with a
  // typed 413 BEFORE any successful response. Response metadata: octet-stream +
  // attachment, the CHECKED basename (UTF-8 RFC 5987 encoding + ASCII fallback), nosniff,
  // no-store — and no internal path ever reaches the response.
  const downloadRoute = path.match(/^\/tenants\/([^/]+)\/download\/(.+)$/);
  if (req.method === "GET" && downloadRoute) {
    const rec = state.registry.get(decodeURIComponent(downloadRoute[1]));
    if (!rec) throw new HttpError(404, `tenant ${downloadRoute[1]} not found`);
    const rel = decodeURIComponent(downloadRoute[2]);
    requireTenantAccess(state, req, rec);
    const file = readTenantFileBytes(filesRootOf(rec), rel, DOWNLOAD_MAX_BYTES);
    if (file && "tooLarge" in file) {
      throw new HttpError(413, `file exceeds the ${Math.floor(DOWNLOAD_MAX_BYTES / (1024 * 1024))} MiB download cap`);
    }
    if (!file) throw new HttpError(404, "file not found or not allowed");
    const ascii = file.name.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_") || "download";
    // Exact-size ArrayBuffer copy of the verified bytes (Bounded ≤ 10 MiB) — a valid
    // BodyInit whose length equals what fstat declared.
    return new Response(file.bytes.slice().buffer, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  }

  const historyRoute = path.match(/^\/tenants\/([^/]+)\/history$/);
  if (req.method === "GET" && historyRoute) {
    const tenantId = decodeURIComponent(historyRoute[1]);
    const rec = state.registry.get(tenantId);
    if (!rec) throw new HttpError(404, `tenant ${tenantId} not found`);
    requireTenantAccess(state, req, rec);
    // Slice 2: reads through BOTH history routes are rejected while the team is
    // scrub-sealed (the response shape stays answer-only and otherwise unchanged).
    if (state.variables.listScrubPending().some((m) => m.tenantId === tenantId && m.sealedAt !== null)) {
      throw new HttpError(409, "team is scrub-sealed — history is blocked until the transcript purge completes", "scrub_sealed");
    }
    return jsonResponse({ turns: state.turns.list(tenantId) });
  }

  // Home-conversation-search design: workspace-level cross-team search over SAVED
  // questions for the home "Search conversations" action. Browser-session endpoint
  // (cookie sessions only — API keys and open mode never satisfy it); the cookie session
  // is re-resolved after the bounded body read, immediately before the synchronous scan.
  // The query lives only in the body; the response is uncacheable. Deployment posture:
  // without the protected-volume attestation the endpoint reports unavailability. A team
  // contributes ONLY when it is live, non-archived, non-attached, non-sealed, opted in
  // (live record), and the principal still has access — rechecked per candidate, with no
  // disclosure of excluded teams. Bounded work: ≤50 registry entries examined, ≤10
  // eligible teams scanned, ≤20 results, ≤100 retained questions per team. An empty
  // query presents instructions without reading history. A continuation is validated and
  // re-checked with the same policy; it confers no access.
  const convSearchRoute = path.match(/^\/search\/conversations$/);
  if (req.method === "POST" && convSearchRoute) {
    if (!state.users.resolveSession(sessionTokenFromCookie(req))) throw new HttpError(401, "sign-in required");
    const body = await readBoundedJsonObject(req, CONV_SEARCH_BODY_CAP);
    // State-change window closed: re-resolve the cookie session immediately before the
    // synchronous registry walk.
    const sessionUser = state.users.resolveSession(sessionTokenFromCookie(req));
    if (!sessionUser) throw new HttpError(401, "sign-in required");
    const query = normalizeHistoryQuery(body.query);
    if (query === "") return jsonResponse({ instructions: true }, 200, { "Cache-Control": "no-store" });
    if (state.cfg.questionHistory !== "protected-volume") {
      return jsonResponse({ unavailable: true }, 200, { "Cache-Control": "no-store" });
    }
    const cont = parseConversationContinuation(body.continuation);
    const sorted = state.registry.list().slice().sort((a, b) => (a.tenantId < b.tenantId ? -1 : a.tenantId > b.tenantId ? 1 : 0));
    const start = Math.min(cont?.registryIndex ?? 0, sorted.length);
    const windowEnd = Math.min(sorted.length, start + CONV_SEARCH_TEAM_WINDOW);
    const sealedTeams = new Set(
      state.variables
        .listScrubPending()
        .filter((m) => m.sealedAt !== null)
        .map((m) => m.tenantId),
    );
    const eligible: Array<{
      registryIndex: number;
      tenantId: string;
      teamName: string;
      questions: Array<{ seq: number; at: string; excerpt: string; truncated: boolean }>;
    }> = [];
    // First registry index the request did NOT examine: the window end, or the capped
    // eligible team (continuation resumes THERE — never skipping an unprocessed team).
    let resumeAt = windowEnd;
    for (let i = start; i < windowEnd; i++) {
      const e = sorted[i]!;
      if (e.archivedAt || e.kind === "attached" || e.questionsOn !== true) continue;
      if (sealedTeams.has(e.tenantId)) continue;
      if (!principalHasTenantAccess(state, sessionUser.principal, e)) continue;
      if (eligible.length >= CONV_SEARCH_MAX_TEAMS) {
        resumeAt = i;
        break;
      }
      // Sequence order within a team (slice-2 rule) + the turn date for result metadata.
      const atBySeq = new Map(state.turns.list(e.tenantId, CONV_SEARCH_SCAN_ROWS).map((t) => [t.seq, t.at]));
      const qs = state.turns.listQuestions(e.tenantId);
      const questions = [...qs.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([seq, q]) => ({ seq, at: atBySeq.get(seq) ?? "", excerpt: q.excerpt, truncated: q.truncated }));
      eligible.push({ registryIndex: i, tenantId: e.tenantId, teamName: e.name ?? e.tenantId, questions });
    }
    const page = searchConversations(
      eligible,
      query,
      cont ? { registryIndex: start, lastTeamId: cont.lastTeamId, lastSeq: cont.lastSeq } : null,
      sorted.length,
      resumeAt,
    );
    return jsonResponse(
      { results: page.results, moreResults: page.moreResults, continuation: page.next, exhausted: page.exhausted },
      200,
      { "Cache-Control": "no-store" },
    );
  }

  // Conversation-resume design slice 1: bounded paging + literal same-team search over the
  // RETAINED answer excerpts (POST /tenants/:id/history/query). The existing GET /history
  // response and its callers are untouched. The search text lives only in the request
  // body — never in URLs, the audit log, analytics, or any store — and the response is
  // uncacheable. Answer excerpts only: no prompt/question fields exist here (slice 2
  // awaits its storage decision).
  //
  // History-route review hardening: (1) BROWSER SESSIONS ONLY — API keys and open mode
  // never satisfy this endpoint (the design names browser sessions); resolved before any
  // body byte is read. (2) The body is parsed through the bounded object reader —
  // over-cap → typed 413, malformed/non-object → 400 (no silent {} fallback). (3) The
  // body await opens a state-change window, so after it the SESSION, the TENANT RECORD
  // (fresh registry.get — never the pre-await rec), tenant access (principal-scoped,
  // from the fresh session — requireTenantAccess's key/open-mode fallbacks are not
  // consulted), and the scrub seal are ALL re-resolved immediately before the
  // synchronous rows read: expiry, revocation, deletion, opt-out or sealing during the
  // await takes effect on this very request.
  const historyQueryRoute = path.match(/^\/tenants\/([^/]+)\/history\/query$/);
  if (req.method === "POST" && historyQueryRoute) {
    const tenantId = decodeURIComponent(historyQueryRoute[1]);
    const rec = state.registry.get(tenantId);
    if (!rec) throw new HttpError(404, `tenant ${tenantId} not found`);
    // Fail-fast gates before any body byte is read (fail-fast only — the authoritative
    // authorization is the post-await re-resolution below).
    if (!state.users.resolveSession(sessionTokenFromCookie(req))) throw new HttpError(401, "sign-in required");
    requireTenantAccess(state, req, rec);
    const body = await readBoundedJsonObject(req, HISTORY_QUERY_BODY_CAP);
    // State-change window closed — everything below is re-resolved fresh.
    const sessionUser = state.users.resolveSession(sessionTokenFromCookie(req));
    if (!sessionUser) throw new HttpError(401, "sign-in required");
    const live = state.registry.get(tenantId);
    if (!live) throw new HttpError(404, `tenant ${tenantId} not found`);
    if (live.archivedAt) throw new HttpError(409, "tenant is archived", "tenant_archived");
    if (!principalHasTenantAccess(state, sessionUser.principal, live)) {
      throw new HttpError(403, "forbidden: you do not have access to this tenant");
    }
    if (state.variables.listScrubPending().some((m) => m.tenantId === tenantId && m.sealedAt !== null)) {
      throw new HttpError(409, "team is scrub-sealed — history query is blocked until the transcript purge completes", "scrub_sealed");
    }
    // Question excerpts surface ONLY when the infrastructure attestation is on AND the
    // FRESH record still has the team opted in.
    const questions =
      state.cfg.questionHistory === "protected-volume" && live.questionsOn === true
        ? state.turns.listQuestions(tenantId)
        : null;
    const page = queryHistoryRows(
      state.turns.list(tenantId, HISTORY_QUERY_SCAN_ROWS),
      {
        query: normalizeHistoryQuery(body.query),
        beforeSeq: parseHistoryBeforeSeq(body.beforeSeq),
        pageSize: parseHistoryPageSize(body.pageSize),
      },
      questions,
    );
    return jsonResponse(page, 200, { "Cache-Control": "no-store" });
  }

  return null;
}
