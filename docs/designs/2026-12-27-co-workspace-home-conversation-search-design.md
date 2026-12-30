# co-workspace home conversation search design

- **Date** 2026-12-27
- **Status** Proposed
- **Related** [Conversation resume](2026-12-27-co-workspace-conversation-resume-design.md) and [usability acceptance](2026-12-27-co-workspace-usability-acceptance-design.md)

Let signed-in users find a saved question from the workspace home when they cannot remember which team handled it. The current History panel searches the selected team. Keep that panel and add a workspace-level **Search conversations** action.

## Search and open

1. Open Search conversations from the home header. Move focus to its search field.
2. Enter a question phrase. Run a debounced search and display matching saved question excerpts with their team names and dates.
3. Select a result. Validate access and load the exact saved turn. Select its team and present the question and answer in History. Focus the composer after the destination is ready.
4. Enter a follow-up.
5. Submit it to the selected team.

Use the saved turn's sequence for selection, even when the turn falls outside the first history page. Keep opening a result separate from submitting a chat turn. If the result has expired or become unavailable, leave the current team and draft in place and show that the result could not be opened.

## API and bounded work

- Add a browser-session POST search endpoint. Reuse the existing CSRF gate, bounded JSON reader, and literal query normalization. Take query and continuation in the request body. An empty query presents instructions without reading history. Use `Cache-Control: no-store` and keep search text out of URLs, logs, and persistent browser storage.
- Re-resolve the cookie session after the body read. Use the current registry and `principalHasTenantAccess` for each candidate team. Exclude archived, attached, and scrub-sealed teams. Read questions only when the current deployment is in `protected-volume` mode and the team has opted in. Apply the same checks when opening an exact turn. Keep the checks and the synchronous read together.
- Page teams in deterministic tenant-ID order. Examine at most 50 registry entries per request and stop after scanning 10 eligible teams or finding 20 results. Scan no more than the existing 100 retained questions per eligible team. Use sequence order within a team. Return a validated continuation position in the registry and, if needed, within the last team. Recheck all policy on continuation. A cursor confers no access.
- Show **More results** whenever a work cap stops the scan. Distinguish a partial search with no matches so far from an exhausted search. Return only matching excerpts, their team labels, and turn references. Use the existing retained question store with no new database, search index, or retention changes.
- When deployment question history is off, show that saved question search is unavailable. Omit teams that have opted out without disclosing which teams were excluded. Ignore stale responses after a new search, dialog dismissal, sign-out, or observed access loss.

References — [access policy](../../services/co-workspace/src/access.ts), [existing history endpoint](../../services/co-workspace/src/routes/files.ts), [current history panel](../../services/co-workspace/web/ws/artifacts.js).

## Visual hierarchy

Place Search conversations in the workspace header as a named action. In the dialog, put the search field first. Give the question excerpt the strongest text emphasis in each result, then show the team name and date as supporting metadata. Use the existing workspace typography, spacing, surface, and focus tokens. Keep pending, partial, and unavailable messages beside the results they describe. On narrow screens, allow the question to wrap and keep the result's whole row actionable.

## Accessibility and preview verification

Target WCAG 2.1 AA. Provide a named search field, visible focus, keyboard-operable results, and concise announcements for result counts and errors. Escape closes the dialog and restores focus to the search action. Keep the search field and results usable in a narrow viewport. Render the full search and follow-up flow at 1280 CSS pixels with keyboard only and 375 CSS pixels with touch. Attach screenshots or browser smoke evidence.

## Acceptance

- Seed the synthetic A3 marker in an original question on a different team. Keep it absent from every answer. From home without selecting that team, complete the five logical actions and verify that the follow-up uses the destination team.
- Find a turn older than the first history page. Verify the exact question and answer open. Test a pruned turn, a disabled retention setting, and access lost after search.
- Verify owner and current member results. Verify unrelated and removed users receive no result. Verify archived, attached, sealed, and opted-out teams contribute no text.
- Exercise the work caps, continuation, and a partial page with no matches. Verify stable ordering and no duplicate turns on an unchanged fixture. Delay a response and verify it cannot replace newer search results.

## Platform impact

This change affects the gateway API and modular workspace UI. Claude Code and Antigravity keep their current runtime protocols and instructions because search reads gateway rows. The service owns the change and requires no common-template propagation.
