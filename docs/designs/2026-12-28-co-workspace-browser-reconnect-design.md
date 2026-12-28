# co-workspace browser reconnect design

- **Date** 2026-12-28
- **Status** Proposed
- **Scope** A4 recovery in the modular workspace at `/app`

## Goal

After a brief network interruption, show the result of the original turn in the same tab. A completed answer should appear once in its existing bubble. If the gateway cannot verify the outcome, preserve the visible partial and offer the existing explicit recovery. The browser must never submit a prompt, reattach a file, or restart a runtime to recover an answer.

The A4 observation showed that co-workspace preserved partial output and supported an explicit resend. ChatGPT returned to displaying the original answer automatically. This design targets that observed interaction. A4 prescribes ten seconds offline after the first answer text appears. [Usability acceptance benchmark](2026-12-27-co-workspace-usability-acceptance-design.md#a4-recover-a-turn-after-interruption)

## Current behavior

The server issues `x-run-id` when opening the native chat response. Losing the response cancels the stream and kills its process, including a process that registers after the stream closes. The run registry tracks status for exact-run Stop and holds no answer. The history store uses a separate server-generated UUID, stores bounded answer excerpts, and exposes a team-wide history list. A shared-team member or another tab of the same user can submit during the interruption. A history search by team, time, author, or sequence cannot identify which answer belongs to the interrupted bubble. [Native response](../../services/co-workspace/src/responses.ts) · [Stream lifecycle](../../services/co-workspace/src/sse.ts) · [Run registry](../../services/co-workspace/src/runs.ts) · [Turn store](../../services/co-workspace/src/tenant-files.ts)

## Original run lifecycle

1. Make recovery available only to the authenticated modular browser flow. Require a valid cookie session, an explicit client capability, and a default-off server feature flag. Advertise support in the successful chat response. Keep the existing disconnect behavior on API-key, open-mode, legacy, and compatible endpoints.
2. Decouple the eligible turn from the response transport. After the first transport loss, give the original run a fixed 30-second grace period. Use a server-owned timer that outlives the response stream. Reconnect reads never extend the deadline. Polling can observe a queued or running turn. At the deadline, cancel that exact run if it is still queued or running. A queued cancellation must prevent spawn. A runtime that already completed can publish its existing saved answer.
3. Keep the original authorization guard alive during grace. Recheck it before spawn and on the existing guarded heartbeat interval of at most five seconds. Revocation ends the run as soon as detected, without waiting for grace to expire. Explicit Stop immediately requests exact-run cancellation and wins over a subsequent successful runtime exit. Apply the existing tenant and Stop permissions. Keep access checks independent from transport cleanup and clear the grace timer on every terminal path.
4. Let the original request keep its chat lock, quota accounting, and attachment lifecycle. Release staged files through the existing ownership paths when the original run settles. Never pass attachment IDs to the recovery route. Repeated reads, abandoned tabs, and reconnect races must not queue work, spawn a runtime, or consume quota again.

Navigation aborts the local polling or response reader and invalidates its view generation. A departed tab or team may have an eligible turn finish within the same fixed grace period. Its callbacks must never repaint another team's view. Receipt of headers is observable only to the client. When headers are lost, the gateway may already have accepted the eligible request and may retain it during grace. The client keeps the outcome unknown and makes no recovery request or automatic resend. The existing explicit resend requires a fresh user action and may duplicate effects from an accepted original request.

## Read the exact result

Add `GET /tenants/:tenantId/runs/:runId/recovery` for eligible native browser runs. Keep it read-only and send `Cache-Control: no-store`. Require a fresh session for every read. Require current access to the live tenant and the submitting principal's match to the run. Admin Stop authority does not grant answer recovery. Reject expired, unknown, mismatched, or ineligible identifiers without disclosing the existence of another principal's run. Enforce archive, deletion, and scrub-seal checks at read time.

Associate the run with the existing server-generated stored turn UUID. Require the tenant, UUID, and acting principal to match the stored row. Publish the answer only after the exact run has settled successfully and the matching row is available. Queued and running responses report status only. A cancelled or failed run reports its known outcome without a replacement answer. An unknown exit, missing row, or unavailable result leads to explicit recovery. A restart loses the in-memory run mapping and eligibility, so the endpoint fails closed.

Use the existing redacted, bounded answer stored by `TurnStore`. Keep the existing 4,000-character history bound. Use no duplicate answer buffer, prompt store, tool transcript, durable recovery mapping, or attachment data. A purged result must remain unavailable after the seal clears. Expire mappings under the existing in-memory run retention and capacity rules. Record operational outcome counts without prompts, answer text, or file contents. [Question history retention](2026-12-27-co-workspace-conversation-resume-design.md) · [History routes](../../services/co-workspace/src/routes/files.ts) · [Transcript purge](../../services/co-workspace/src/variable-purge.ts)

## Browser behavior

- Start recovery only when an eligible response provided a run ID and the response ended without a definitive terminal outcome because of transport loss. Keep the displayed text and offer the existing exact-run Stop while reconnecting. Use an online event to retry promptly and bounded polling to handle missing or misleading connectivity events. Stop polling on a terminal response, the recovery budget, a new view generation, or explicit Stop.
- Accept a recovery result only while the original run and team still own the view. After Stop is requested, suppress recovered text while cancellation is in flight. Apply the existing Stop error handling if the request fails. Never claim completion from an HTTP success alone.
- On verified completion, reconcile into the original bubble as a snapshot and avoid appending the same text twice. If the saved text is a strict prefix of the longer displayed partial, keep the longer text and identify any incompleteness. Treat an excerpt at the storage limit as potentially clipped and communicate that limit. An absent or unusable answer leaves the original partial intact and uses the explicit recovery path. Preserve the Copy action for the displayed result.
- On failure, timeout, or ambiguity, restore the original prompt only when the composer is empty. Preserve any edits, and require the user to reselect consumed attachments before choosing to resend. Stand the voice loop down on transport loss. Display recovery must never trigger a new voice submission or automatically speak a recovered answer.

## Stop and terminal response ordering

In the candidate Chrome run, the exact-run Stop request returned HTTP 200. The stream delivered a terminal exit code of 143 before the browser received the cancel response. Stream cleanup cleared the active-turn slot before that response arrived. The baseline passed the Stop interaction. The delayed acknowledgement regression below is pending verification.

- Bind Stop to the run, tenant, answer bubble, and view generation captured when the user activates it. Send the existing exact-run cancel request. While it is pending, suppress late recovery content for that turn. A terminal exit can release the active-turn slot while the cancel request is still pending.
- Treat the cancel response for the captured run with state `cancelled` as confirmation from the authorized endpoint. Apply Stopped to the original bubble if it still belongs to the same view generation, even after stream cleanup. Preserve the partial answer. HTTP 200 alone and a nonzero exit alone are insufficient to confirm cancellation.
- Let an already completed run retain its verified answer and completion state. A cancel response with state `completed` means completion won on the server. A response with state `failed` or a rejected request cannot change the turn to Stopped. In the active view, keep the terminal outcome or let the original stream settle. Show the existing error feedback for a failed request. If Stop interrupted reconnect polling, preserve the partial answer and use the existing explicit recovery path.
- After team navigation, the already-dispatched request can still cancel its original run. A delayed result cannot change the new team's bubble, status, auth state, or controls. In the same view, apply a confirmed late result only to its original bubble. If a newer turn is active, keep its busy state, activity, composer, and Stop control under its own ownership.

## Verification and rollout

Use Chromium with the real gateway and a deterministic local runtime. Synchronize with observable runtime and browser events. At least one transport test must demonstrate that the server saw the response disconnect while the original runtime was still active. Browser offline emulation alone can leave an open stream untouched. Use a controllable transport interruption when needed.

| Case | Pass condition |
| --- | --- |
| A4 in flight | After first visible text, disconnect for ten seconds and reconnect while the runtime is still running. Show reconnecting status and then the completion once in the same bubble. Observe one chat POST, one runtime start, one fixture side effect, and one history record. |
| A4 completed offline | Let the runtime finish during the outage or drop its terminal frame after persistence. Show the verified same-run answer once after connectivity returns. Check both deltas followed by completion and a result-only answer. |
| Deadline or unknown | Hold the runtime past grace and confirm exact cancellation and safe composer recovery. Drop the dispatch headers, simulate a gateway restart, and omit the saved row in separate cases. Preserve partial output and composer edits with no guessed association and no duplicate POST. |
| Authorization and retention | Use a second submitter in the same shared team and a second tab of the original submitter. Complete separate turns in controlled order. Recover only the matching answer. Revoke the original actor during the outage and verify cancel within the guard interval. Reject reads after revocation, archive, deletion, seal, and post-purge seal clearance. |
| Stop and navigation | Race Stop against a queued run, a running completion, and an in-flight recovery response. No late answer replaces stopped content. Switch teams while a read is pending and verify it changes neither the next team's view nor its controls. |
| Delayed Stop acknowledgement | Run the real cancel endpoint against a streaming fixture and hold its response at the browser. Wait for exit 143 and stream cleanup before releasing the matching `cancelled` reply. Verify that the original bubble shows Stopped and retains its visible partial text. Repeat with a newer turn active and after switching teams. Verify that the delayed reply leaves the current controls and view intact. Repeat with natural completion winning and with a rejected cancel request. In both cases, verify the original outcome and the absence of a false Stopped state. |
| Attachment and output bounds | Confirm one attachment handoff and cleanup. Check explicit reselection after unsuccessful recovery. Confirm the recovered answer stays within the existing storage bound and redaction, including a long answer whose locally displayed partial exceeds the saved excerpt. |

Enable first in a staging deployment with the modular UI and a gateway whose original chat and recovery requests reach the same process. Verify the proxy's disconnect detection and prevent caching of recovery responses. Run the existing Stop, stream cancellation, team-switch, attachment, and authorization suites with the flag disabled and enabled. Repeat the benchmark A4 workflow with an approved provider and report observed behavior and timings. Keep production disabled until that evidence is reviewed. Disable the flag to restore existing behavior for newly dispatched turns. Restarting the gateway ends any in-memory recovery window.

## Accessibility

Target WCAG 2.1 AA. Announce reconnecting, restored, and interrupted outcomes through the existing status region without moving keyboard focus. Keep Stop keyboard reachable and provide status in text. Verify the outage and recovery interaction in rendered views at 375 and 1280 CSS pixels. Check English and Korean copy, status announcements, visible focus, and composer continuity for keyboard and touch users.
