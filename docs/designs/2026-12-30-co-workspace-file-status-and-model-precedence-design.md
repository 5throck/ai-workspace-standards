# Co-workspace file status and model precedence

- **Date** 2026-12-30
- **Status** Proposed

The merged synthetic comparison recorded a completed A2 turn whose requested file was absent from both the Files panel and a subsequent file-route check. The same comparison found that an alias-only Compose environment produced an empty model and an HTTP 400 from the provider. [Synthetic UI comparison](../../services/co-workspace/docs/synthetic-ui-comparison-results.md#follow-up-priorities)

## Generated-file stages

The native turn stream reports progress, generic tool activity, and turn outcomes. It carries no run-scoped output manifest or verified file-write result. In a shared team, another user can write to the same directory. A successful turn, a tool name, answer text, and the contents of a directory cannot establish whether that turn generated a file. [Native stream](../../services/co-workspace/src/responses.ts) · [Browser frame parser](../../services/co-workspace/web/ws/sse-frames.js)

Keep three separate signals in the Files workflow.

| Stage | Signal and user-facing behavior |
| --- | --- |
| Generation | After verified turn completion in the selected team view, show a neutral Files status such as “File generation unverified for the last completed turn.” A verified run-scoped signal would be required to report that a turn produced a file or produced no file. Keep the text out of ordinary answer bubbles. |
| Discovery | Refresh the current directory once if Files is active when the turn completes. Provide a manual Refresh action in Files. Keep the current tab and directory. After a successful listing, show the returned entries or tell the user that no files were found in this folder. On a network failure, invalid response, or unavailable folder, show a distinct discovery failure with Refresh and folder navigation as applicable. Keep the existing sign-in behavior. |
| Download | Show pending feedback for the selected file. If either the request or reading its response body fails, report that the file could not be downloaded and let the user retry. Preserve the listing and the existing specific guidance for known errors such as the size cap. Announce download start only after complete bytes are handed off to the browser. |

Keep file reads and downloads within the existing tenant-authorized routes and file bounds. Use the existing view ownership check for refresh and download settlement, including after reading the body. Clear the turn and file status when team ownership changes. A delayed result from a previous directory or team must not repaint the current listing or trigger a download. The Files panel reports availability in the selected folder only. Refresh uses one listing request for that folder. [File workflow](2026-12-27-co-workspace-file-workflow-design.md) · [Artifact controller](../../services/co-workspace/web/ws/artifacts.js)

### Accessibility

Target WCAG 2.1 AA. Give Refresh and Download visible keyboard focus and localized labels. Announce loading and terminal outcomes through a status region without transferring focus. Use text for each outcome and for the retry action. Check the new copy in English, Korean, Japanese, and Spanish.

### Preview verification

Render the Files workflow in Chromium at 375 and 1280 CSS pixels. Exercise the following with a deterministic runtime and synthetic files. Record the fixture's file production separately from what the browser observed.

- Complete a turn that produces no file. Verify the generation status is unverified and a successful empty listing reports no files only for the selected directory.
- Produce a known file, fail the listing request, then retry with the response restored. Verify the distinct discovery failure and successful availability after retry. Cover a directory 404 separately from an empty 200 response.
- List a known file and fail its download at request or response-body read. Verify the file remains available in the listing and its download can be retried. On success, compare downloaded bytes with the fixture.
- Switch teams while a refresh or download is pending. Verify that the old response cannot change the current status or trigger a download. Verify keyboard access, status announcements, and retained focus when a request settles.

## Compose model selection

Docker Compose supplies an empty value for the canonical variable when it is omitted. Interpret absent, empty, and whitespace-only values as unset at the gateway configuration boundary. Resolve the model using the first nonempty value after trimming surrounding whitespace, in this order.

1. `CO_WORKSPACE_MODEL`
2. `CO_WORKSPACE_HERMES_MODEL`

Leave the gateway model unset when neither variable supplies a model. Continue to apply persisted runtime overrides at the existing higher precedence. Keep runtime argument routing, provider selection, keys, base URL, and defaults at their existing entry points. Document the precedence in the supported configuration table. [Compose environment](../../services/co-workspace/docker/docker-compose.yml) · [Gateway configuration](../../services/co-workspace/src/config.ts)

### Verification

Test the Compose-shaped input with the canonical value empty and the alias set. Add cases for canonical-only, both set, whitespace-only canonical value, and both missing or blank. Check that a persisted model override still takes precedence. Use synthetic model identifiers and inspect the effective gateway configuration without provider calls or credentials. Where Compose is available, validate the rendered environment with synthetic values as well.
