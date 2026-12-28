# co-workspace file workflow design

- **Date** 2026-12-27
- **Status** Proposed
- **Parent design** [Usability acceptance](2026-12-27-co-workspace-usability-acceptance-design.md)
- **Related** [Chat attachments](2026-12-20-co-workspace-attachments-design.md) and [workspace request ownership](2026-12-27-co-workspace-web-ownership-design.md)

Let users download a generated file byte for byte and see which input files are ready to send. The modular workspace uses the active ADR-0092 gateway and its existing team file boundary.

## Download generated files

- Add `GET /tenants/:id/download/<path>` beside the existing file listing and text preview. Require the same current tenant access before opening a file. Use the same root selection as preview. Attached teams use their session scratch directory.
- Apply the current denied-name and path confinement rules. Serve regular files only. Open and read one verified file handle within the allowed root so authorization, metadata, and delivered bytes describe the same file. A missing, unavailable, or disallowed file uses the existing file route error shape.
- Cap downloads at 10 MiB per file for the first release. Validate the opened file size and enforce the byte bound when reading. Use the bounded bytes as the response body without text decoding. Reject a file above the cap with a typed `413` before returning a successful response. Check the actual size on the server even if the listing displays an earlier size.
- Return `Content-Type: application/octet-stream`, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store`. Derive the download name from the checked basename. Use a safe fallback and standards-compliant encoding for Unicode names. Keep response metadata free of internal paths.
- Offer Download in the Files panel for eligible files, even when Preview is unavailable or exceeds its existing 256 KB cap. Use the server response bytes and a temporary browser object URL where needed. Revoke the object URL after use. Capture the selected tenant and path on click. Ignore stale responses and suppress download completion after navigation, sign-out, or observed loss of access.
- Keep text preview on its current route and preserve its response shape. The file browser remains read-only.

References — [file routes](../../services/co-workspace/src/routes/files.ts), [path and file rules](../../services/co-workspace/src/tenant-files.ts), [artifact panel](../../services/co-workspace/web/ws/artifacts.js).

## Show upload progress and errors

- Keep the existing staging route, per-turn identity, server limits, and expiry. The composer still accepts up to five files, 10 MiB per file, and 50 MiB per turn. Keep server enforcement authoritative.
- Show a stable row for each selected file with its name and a state of Waiting, Uploading, Ready, or Failed. Use an indeterminate indicator while a request is in progress and show the count of ready files. Mark a file Ready only after the server returns its staged ID.
- Keep failed entries visible with localized guidance for size, invalid input, unavailable staging, or connection failure. Reuse the existing sign-in flow for expired sessions. Let users remove failed entries or select their file again. Require an explicit decision to remove unresolved files before sending so the submitted turn includes the attachments shown as ready. Preserve the draft and successful uploads when another file fails.
- Let users edit the draft during staging. Keep Send disabled while an upload is pending or a failure remains unresolved. Restore controls according to the existing active-turn and view-ownership rules. Preserve the existing per-view attachment lifecycle when switching teams.
- Keep the selected file objects in browser memory for the current upload only. Release them after settlement or view teardown. Unused staging entries follow the existing cleanup policy.

References — [attachment route](../../services/co-workspace/src/routes/attachments.ts), [attachment limits](../../services/co-workspace/src/attachment-limits.ts), [composer](../../services/co-workspace/web/ws/chat.js).

## Acceptance

Use a temporary local workspace, a fake runtime, and synthetic files.

- Download an ordinary binary fixture and compare its bytes with the source. Verify content disposition, cache controls, and a localized filename. Verify a text fixture still previews and downloads. Check the download limit at and above the boundary.
- Verify the file route with an owner, a current shared-team member, and an unrelated account. Check that an attached team's available file comes from scratch. Confirm conventional excluded entries and directories are unavailable. Retain the existing file-access regression suite.
- Upload a batch with a delayed success and an ordinary failure. Observe Waiting, Uploading, Ready, and Failed. Type while staging runs. Remove the failed entry and submit once. Confirm only ready IDs reach the fake runtime. Switch teams during an upload and a download. Old responses must leave the new team unchanged.
- Test keyboard-only attachment selection, removal, file navigation, and download. Use descriptive button names and preserve focus after a file is removed. Announce progress state changes without repeating byte counts. Check that status meaning survives without color. Target WCAG 2.1 AA.
- Render at 375 and 1280 CSS pixels. At each width verify a failed upload recovery and a file download with keyboard access. Attach screenshot or automated visual-smoke evidence to the implementation review.

## Platform impact

| Platform | Impact |
| --- | --- |
| Claude Code | Gateway file API and UI changes. The runtime adapter and attachment delivery contract stay the same. |
| Antigravity | Gateway file API and UI changes. The feature uses the existing staging flow and requires no Antigravity instruction or adapter changes. |
| templates/common | The service owns the changes. No template propagation is required. |
