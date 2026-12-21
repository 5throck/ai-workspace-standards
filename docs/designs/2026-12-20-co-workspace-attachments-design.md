# Co-workspace chat attachments

- **Status**: implemented (design 2026-12-20; implemented 2026-12-21; remediation 2026-12-22).
- **Spec id**: `2026-12-20-co-workspace-attachments-design`.

## Problem

The demonstration accepts files in the browser without delivering them to a runtime. The production chat endpoint currently accepts a message string only. Its runtimes use tenant-specific project mounts; attached tenants instead use an isolated scratch mount, and volume mode is constrained by the Docker broker.

## Required security properties

- Authenticate and authorize every upload and turn against the selected tenant and principal before consuming file contents.
- Enforce five files, 10 MiB each, and a 50 MiB aggregate using streaming limits rather than trusting content length or file names.
- Use server-generated identifiers and private, non-executable storage. Reject symlink traversal and file replacement races.
- Bind each upload to its principal, tenant, and turn. Recheck authorization at dispatch; deny replay and cross-tenant access.
- Deliver files through a read-only per-turn mount visible to the selected runtime, including attached tenants and bind and volume modes. Extend broker policy narrowly; do not mount the hub checkout.
- Delete files after completion, cancellation, failed dispatch, and bounded expiry. Handle crashes and concurrent requests safely.
- Treat uploaded content as untrusted data. Never execute it, infer authorization from its name, or log file contents.

## Design

### Upload API and staging

- `POST /tenants/:id/attachments?turnId=<client turn id>&name=<display name>` accepts the raw request body. The route runs after the normal auth/CSRF gates, resolves the tenant and calls `requireTenantAccess` **before** reading any body bytes, then streams `req.body` into `AttachmentStaging` (`readAttachmentBytes` cancels the reader at 10 MiB; 5-file and 50 MiB aggregate caps are enforced while reading). Errors are typed: `413 attachment_too_large`, `409 attachment_limit_exceeded`, `400 invalid_attachment_name`, `400 invalid_attachment_turn`, `409 attachments_unavailable_volume_mode`.
- `DELETE /tenants/:id/attachments/:id?turnId=<id>` removes an unclaimed upload for the same owner.
- The client generates a turn id (`turn-<uuid>`, validated as a bounded path-safe token). The server binds every upload record to `{ principal, tenantId, turnId }` using the authenticated caller; a display name is metadata only and is rejected for path separators, `..`, NUL or control characters. Files are stored under `<dataDir>/attachments/turn-<mkdtemp suffix>/<server uuid>`: the root is 0700 and verified not to be a symlink, the turn directory comes from `mkdtemp`, and each file is created with `open("wx", 0600)`. `claimTurn` seals files to 0400 and the directory to 0500 before the child starts.
- Chat dispatch (`POST /tenants/:id/chat`) accepts `{ message, turnId?, attachmentIds? }`. The route re-checks the owner/tenant/turn binding and rejects unknown, replayed or cross-request ids before opening the SSE stream; `runChat` claims the turn atomically inside the team chat lock and denies a second use. Replay, wrong-turn and cross-principal use return typed errors.
- `AttachmentStore` releases the turn directory in `runChat`'s `finally` (success, failure, cancellation, early return), purges a tenant's staging on `deleteTenantData`, removes uploads older than the one-hour TTL opportunistically (uploads and validation), and wipes leftover `turn-*` directories on gateway boot (crash cleanup).

### Runtime delivery

- The message receives an append-only note listing each attachment's display name, server id and read-only path: `/work/attachments/<id>` in Docker isolation, or the absolute host staging directory in process isolation. The note marks attachments as read-only untrusted data.
- **Process isolation:** the runtime reads the sealed local staging directory directly (files 0400, directory 0500).
- **Docker bind mode:** `turnSpawnArgv` appends one bind `<dataDirHost>/attachments/turn-*:/work/attachments:ro`. The broker policy accepts at most one bind of that exact shape alongside the standard project/home pair and the optional attach ticket-queue bind; `validateBindsOnDisk` lstat-walks the source like every other data-dir bind.
- **Docker volume mode:** `CO_WORKSPACE_ATTACHMENTS_VOLUME` names the attachments volume (default `coworkspace-attachments` in `docker-compose.volume.yml`, mounted at `/data/attachments` in the gateway). `turnSpawnArgv` emits `--mount type=volume,src=<volume>,dst=/work/attachments,volume-subpath=turn-*,readonly`. The broker accepts exactly one such mount (source must equal `attachmentsVolume`, read-only true, target `/work/attachments`, subpath `turn-*`). When the volume is not configured, upload/chat refuse with `409 attachments_unavailable_volume_mode`.
- All Docker runtimes (hermes, claude, codex) share `turnSpawnArgv`; antigravity is process-only and uses the local path. Attached tenants stay bind-mode only (existing rule) and receive the attachments bind alongside `ticket-queue`; the hub checkout is never mounted.
- `BROKER_POLICY_VERSION` advances to 3 because the broker's allowed mount/bind shapes widened.

### Composer UI

- Both the legacy single-file composer (`web/index.html`) and the modular workspace chat slice (`web/ws/chat.js`) gain a hidden multiple file input, an attach button, an accessible attachment-chip list with remove controls, client-side pre-checks (5 files / 10 MiB) and server error display. Uploads use the current team and a fresh turn id per message; sending includes `turnId` + `attachmentIds`, clears the list when the stream is accepted, and removes server-side uploads when a chip is removed.
- New catalog keys: `workspace.attach`, `workspace.attachHint`, `workspace.attachmentRemove`, `workspace.attachmentUploadFailed`, `workspace.attachmentTooMany`, `workspace.attachmentTooLarge`.

## Verification

- `services/co-workspace/src/attachment-*.test.ts`: streaming limits, owner binding and staging concurrency/dispose.
- `tests/unit/co-workspace-attachments.test.ts`: unauthenticated/cross-tenant upload refusal, invalid names/turn ids, streaming 10 MiB rejection, five-file cap, wrong-turn/cross-principal/replay dispatch denial, runtime delivery of a real upload (fake process runtime reads the file and returns its bytes), completion and cancellation cleanup, delete-before-dispatch, boot cleanup, TTL expiry, symlinked-root rejection, per-turn aggregate cap, bind/volume argv shapes, broker mount validation and composer UI wiring.
- `tests/unit/co-workspace-docker-broker-policy.test.ts`: bind and volume-mode attachment mount acceptance/rejection including symlink 'shape' checks; full co-workspace unit suite passes.
- `tests/unit/co-workspace-attachments-browser.test.ts` (2026-12-22): real Chromium E2E over both composer UIs (`/` modular and `/legacy`) — attach file → upload chip → send → fake runtime reads the delivered path and returns its bytes → cleanup; skips cleanly when no Chromium/Chrome binary is available.
- 2026-12-22 remediation verification: TTL purge now runs on validation/claim/remove, single-chip delete drops an emptied turn dir, failed dispatch releases staged uploads (pre-stream route failures, stream-time pre-run failures, queued-cancel/delete early returns), and the modular shell carries the legacy stale-tab reload chip (`webBuild` poll). Manual Docker check on 2026-12-22 mounted a sealed turn dir read-only at `/work/attachments` in `co-workspace-gateway:latest` as uid 10000: read succeeded, write refused.

## Platform impact

| Platform | Impact | Files |
|---|---|---|
| Claude Code / Antigravity / Codex | None. No agent, skill, command or hook changes | none |
| `templates/common` | None. `services/co-workspace` is L0-only and never propagated to templates | none |
