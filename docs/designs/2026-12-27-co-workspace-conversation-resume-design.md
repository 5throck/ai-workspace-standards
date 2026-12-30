# co-workspace conversation resume and search design

- **Date** 2026-12-27
- **Status** Proposed
- **Parent design** [Usability acceptance](2026-12-27-co-workspace-usability-acceptance-design.md)
- **Service decision** [ADR-0092 gateway](../adr/0092-co-workspace-service.md)

Help users find earlier work and continue in the correct team. Ship navigation and search over the service's existing answer excerpts first. Add durable questions only after the service settles their access, storage, and deletion requirements.

## Baseline

The gateway retains up to 100 turn summaries per team. Each row contains answer text capped at 4,000 characters, turn metadata, and the acting principal when available. Chat displays the latest ten answers. The history endpoint returns up to 50 summaries and applies tenant access checks. Runtime session stores are separate from these rows. The administrative transcript purge deletes listed runtime paths and clears runtime resume state. Its current scope excludes gateway turn summaries.

References — [turn store](../../services/co-workspace/src/tenant-files.ts), [history route](../../services/co-workspace/src/routes/files.ts), [chat view](../../services/co-workspace/web/ws/chat.js), [transcript purge](../../services/co-workspace/src/variable-purge.ts), [data handling](../../services/co-workspace/docs/data-handling.md).

## Slice 1. Find retained answers

- Add a browser-session endpoint under the existing team history route, for example `POST /tenants/:id/history/query`. Apply the service's session and CSRF protections. Preserve the current history response and compatibility callers.
- Require current tenant access for each request. Apply existing visibility policy to shared teams. Return only the fields the workspace needs for the current tenant.
- Send search text in the request body. Keep it out of URLs, request logs, analytics, and persistent browser storage. Return history with `Cache-Control: no-store`.
- Retrieve a bounded page of existing rows in descending `seq` order. Use a validated positive integer `beforeSeq` for older pages and return the next cursor only when an older match exists. Use a page size of 20 and cap it at 50. A cursor selects a position within the authorized team. The cursor grants no access.
- Search literal text across the retained answer excerpts. Trim the query and cap it at 200 characters. Use consistent Unicode case handling. Scan at most the retained 100 rows. Keep the search stateless and avoid a separate index. Reset the cursor whenever the user changes the query or team.
- On `/app`, label search results as answer excerpts. Show date and turn number. Enable the user to open the selected team and continue in the existing composer. Preserve the current runtime conversation and chat lock. Loading older turns must preserve scroll position.
- Keep results in the selected view. Discard responses from superseded team, search, or page requests. Clear the query and results on sign-out or loss of team access. Distinguish fetching, empty, unavailable, and exhausted states.
- Block new history query reads while the team is scrub-sealed. An ordinary response already delivered to an authorized browser is outside the control of a later purge. Clear mounted data when the app next observes the seal or access change.

**Acceptance.** In a seeded 25-turn conversation, find a phrase in an older answer after a reload and send a follow-up to that team. Check pagination during concurrent inserts and normal pruning. Assert unique and correctly ordered results. Check Korean and English queries, literal punctuation, empty queries, and no cross-team results. Question search and recovery of clipped answer text remain future work.

## Slice 2. Store and search questions on approved deployments

### Storage and enablement

The service has no approved application store for arbitrary questions. The variable keyring serves the variable store. Use the deployment's existing encrypted-at-rest storage when the operator can attest to its configuration. Require it for the entire gateway data directory, SQLite sidecars, adjacent backup directories, exported snapshots, and restore staging. Keep the gateway store inaccessible to runtime containers and team file routes. Restrict the first release to dedicated Docker-isolated deployments where the operator verifies those boundaries. Leave process isolation and attached teams on answer-only history.

Add the proposed infrastructure switch `CO_WORKSPACE_QUESTION_HISTORY=off|protected-volume`, defaulting to `off`. The enabled value records an operator attestation. The gateway can reject incompatible modes and invalid settings, while verification of storage encryption and backup destinations remains an operator responsibility. Keep the switch off on deployments without approved storage. Document that authorized host access to mounted storage can see database contents. This design introduces no encryption code or keyring extension.

Require a team's owner or authorized admin to opt the team in after the infrastructure switch is enabled. Shared teams have a synthetic `group:<id>` owner principal, so a **password-set admin** is the authorized approver for shared-team question retention under current governance; the composer audience hint states this. Reuse team administration authorization for the setting and audit the change without text. For shared teams, explain before sending that current and future members with team access can search saved questions. Display the existing history audience in the composer. Continue to handle drafts and interrupted input in memory. Disabling either switch stops capture and hides existing question fields. Use the purge procedure to remove stored questions.

### Migration and write path

- Add a schema ADR and a dedicated, repeatable migration in `TurnStore`. Create `turn_questions(tenant_id TEXT NOT NULL, seq INTEGER NOT NULL, prompt_excerpt TEXT NOT NULL, truncated INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (tenant_id, seq), FOREIGN KEY (tenant_id, seq) REFERENCES turns(tenant_id, seq) ON DELETE CASCADE)`. Constrain `truncated` to 0 or 1. Enable and test SQLite foreign keys on the connection that creates and writes this table.
- Keep existing `turns` columns and history responses compatible. Create the table empty. A legacy answer has no child row and the UI shows the question as unavailable. Keep the current answer cap. Use the existing versionable tenant record to default the team setting to disabled when absent.
- Capture the original user-authored input for native browser chat only. Persist a question only when its successful turn is already eligible for the existing history record, the team is still opted in, the submitter retains team access, and the same turn still owns the per-team lock. Existing API turns and prior runtime transcripts remain answer-only.
- Apply the effective gateway redaction set to the original input before truncating it. Include secrets learned during variable delivery. If the set cannot be evaluated, omit the question. Flag redaction or write failures without content. Bound the result to 4,000 Unicode code points and mark it truncated when applicable. Exclude attachment bodies, paths, injected text, and tool output. Redaction of known literals leaves arbitrary user input sensitive, so storage requirements apply even to redacted excerpts.
- Insert the answer row and its optional child row with the same tenant and sequence. Make answer insertion, question insertion, and pruning one SQLite transaction on the serialized turn path. If the question insert fails, roll that transaction back and retry the existing answer-only record once with the same turn identity. The user can receive the live answer even when optional persistence fails.
- Keep up to 100 turn records per tenant. Delete child rows through the tested parent relationship when pruning removes a turn or lifecycle deletion removes a tenant's history. Protect the write and purge handoff with the existing per-team lock. Keep the lock through final history persistence so a completed callback cannot repopulate a purged team.

### Read, purge, and restore

- Use the slice 1 browser-session endpoint, authorization checks, and non-cacheable response. After reading the bounded request body, recheck access and seal state immediately before reading. For enabled teams add optional `question` and `questionTruncated` fields. Add `match=question|answer|both` when a query matched. Keep the legacy GET answer-only for its existing callers.
- Search both excerpts in the same bounded tenant scan and use the existing sequence cursor and literal query normalization. Return one result per matching turn. Distinguish which excerpt matched and show the saved question when available. Reset the selection and discard stale response data on team, query, or access change. Search terms stay out of persistent stores.
- Under the administrative transcript purge lock, clear the team's saved question rows and answer text in one database transaction before clearing the seal. Preserve turn counters, attribution, usage totals, and audit records. Treat empty purged answers as absent in the transcript UI. Reject reads through both history routes while sealed. Retain the existing rejection of active or queued turns and the existing storage-mode restrictions on runtime purge. Keep the seal after a partial failure and permit an idempotent retry. Every lifecycle team delete or detach removes any saved questions alongside its turn records.
- Keep an operator record of privacy purges and the affected team IDs outside the restorable data directory. Exclude chat text from that record. Restore an earlier backup with the gateway offline and the question-history feature off. Apply recorded purges and deletions to the restored store before serving it or enabling the feature. Existing snapshots age out under the approved retention schedule. Handle requests for physical erasure through the service's documented whole-store procedure.
- Keep rollback to an older binary paired with restore of a verified snapshot from before the migration, or a documented operator export and purge procedure that removes the new question table before serving traffic. The existing modular UI flag can still restore the legacy page without a server downgrade.

### Acceptance

- Start with old and fresh `turns.db` fixtures. Verify repeated startup, no legacy backfill, compatible GET responses, tied retention after 101 turns, and no duplicate rows. Simulate a prompt write failure and verify that the live response and one answer summary survive.
- Use a fixture marker that appears only in the user's question. Search for it after reload and open the matching turn. Verify question versus answer match labels, older-page navigation, and actual follow-up in the same team. Include English and Korean literals and absent prompts on legacy rows.
- Verify switch-off behavior, incompatible-mode handling, team opt-in, membership removal, and denial to unrelated users. Use harmless sentinels to verify known-literal redaction occurs before truncation. Check that fixture content is absent from logs, legacy history, and unauthorised stores.
- Exercise active and queued turn refusal, purge late-write ordering, partial failure and retry, team deletion, and restore of a snapshot predating a purge. Verify the purged question and answer are absent across both history surfaces. Publish only synthetic evidence. This slice supports the question-search benchmark requirement. Overall product comparison remains a separate evaluation.

Storage references — [data handling](../../services/co-workspace/docs/data-handling.md), [backup and restore](../../services/co-workspace/docs/backup-restore.md), [variable storage decision](2026-12-19-co-workspace-environment-variables-design.md).

## Accessibility and preview verification

Target WCAG 2.1 AA. Use a named search field, keyboard-operable results and pagination, a visible focus indicator, and a concise status announcement when results settle. Keep typed search text and keyboard focus during loading. Render at 375 and 1280 CSS pixels. At both widths, find an older result and continue a conversation using the keyboard. Capture evidence for those interactions and for an in-flight team switch. Review result legibility, error recovery, and focus stability for aging, cognitive, situational, and motor needs.

## Platform impact

| Platform | Impact |
| --- | --- |
| Claude Code | Service history and UI only. Uses existing turn summaries and leaves the runtime protocol intact. |
| Antigravity | Service history and UI only. Uses the same gateway record and does not inspect Antigravity session files. |
| templates/common | No propagation. The gateway owns the API, retention behavior, and workspace view. |
