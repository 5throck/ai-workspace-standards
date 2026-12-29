# co-workspace usability acceptance design

- **Date** 2026-12-27
- **Status** Proposed
- **Baseline** `e7af728e7415a436780e50730c5430aafaa9eb04`

Improve everyday work in the [ADR-0092 gateway](../adr/0092-co-workspace-service.md). The owner retained this gateway when withdrawing the [LibreChat design](../adr/0118-co-workspace-librechat-native-agents.md). Build on the modular workspace at `/app` and keep the existing UI rollout flag and legacy entry point during verification.

The product goal is the convenience and usefulness users expect from a general-purpose assistant. Measure progress through tasks co-workspace users perform with teams, conversations, and files.

## Baseline

| Workflow | Observed behavior |
| --- | --- |
| Switch teams during work | Chat and artifact requests can finish after the selection changes. Some callbacks still write to shared controls or panels. The selector ignores an empty selection when the last team disappears. |
| Receive an answer | The native terminal frame carries `exitCode` and `finalText`. The modular chat renders text deltas and marks a terminal frame complete regardless of exit code. |
| Resume work | Chat replays the latest ten assistant excerpts. The data store retains up to 100 turns per team, clips answers at 4,000 characters, and has no prompt field. The history endpoint returns up to 50 turns by default. Sidebar search matches team names and variants. |
| Work with files | The composer stages attachments. Files and Preview expose a text preview and text download. The server limits previews to 256 KB. |

Baseline references — [chat](../../services/co-workspace/web/ws/chat.js), [team selection](../../services/co-workspace/web/ws/shell.js), [artifact panel](../../services/co-workspace/web/ws/artifacts.js), [native response](../../services/co-workspace/src/responses.ts), [turn store](../../services/co-workspace/src/tenant-files.ts), [file routes](../../services/co-workspace/src/routes/files.ts), [team search](../../services/co-workspace/web/ws/teams.js).

## Delivery order

1. **Keep the selected team's view consistent.** Scope chat, uploads, history, and file reads to the selection that initiated them. Clear the view when no teams remain accessible. Bind a file download to the preview that displayed it. Preserve existing disconnect semantics and run-scoped Stop. The reliability implementation has its own design and verification.
2. **Show the answer and support recovery.** Use terminal text when a successful turn returns no text deltas. Keep streamed text free of duplicates. Reflect unsuccessful exits and preserve partial output. Provide Copy for completed answers. Restore the original input for review and an explicit resend. An interrupted run can perform actions before disconnect. Require the user to select files again when the service has already consumed their uploads.
3. **Make past work findable.** Add paged question-and-answer history and search within the selected team. Define bounded storage, redaction, retention, deletion, and backup behavior before persisting prompts. Plan for legacy rows with unavailable prompts. Keep the existing history API compatible and use a separate schema ADR for storage changes. Define draft storage and sign-out behavior before adding draft recovery across reloads.
4. **Complete the file workflow.** Show upload progress and errors with an explicit recovery action. Improve keyboard navigation in the file panel. Deliver generated files byte for byte through an authorized download path. Keep the existing path constraints and bounded text previews.

## Task acceptance

Run the same seeded tasks on the baseline and candidate. Record pass or fail, elapsed time, user actions, and observed errors. Use fixture outputs to verify UI receipt and file transport. Treat baseline failures as evidence for the delivery order.

| Task | Pass condition |
| --- | --- |
| Start work | Sign in, select or create a team, and send a prompt. Identify provisioning, streaming, and terminal status. See a result-only answer once. |
| Switch teams | Hold team A's requests, select B, and start work there. Release A's requests. B retains its draft, activity, controls, and files. |
| Resume work | Find a known question and answer in a seeded conversation with at least 15 turns. Reload and continue in the correct team. |
| Recover | Interrupt a turn or return an unsuccessful exit. Preserve the displayed partial output. Restore the prompt for editing and send only after explicit submission. |
| Use files | Upload a document with known facts and check the answer against those facts. Copy the answer. Download a generated file and verify its bytes. |
| Respect team access | Open shared work as a current member. Verify access loss clears the view when the next authorized list arrives. Verify an unrelated account cannot read the conversation or artifacts. |

Use a fake runtime and controlled response order for repeatable browser verification. Exercise a configured provider with representative answer and artifact tasks before making a rollout decision. Record latency and behavior separately for the fake runtime and provider smoke test. Use `CO_WORKSPACE_WEB_UI=modular` for staged rollout and `CO_WORKSPACE_WEB_UI=legacy` to restore the legacy default.

## Real-provider comparison

Compare the co-workspace baseline and candidate with ChatGPT and Claude as users encounter them. Keep deterministic browser checks for correctness and use this benchmark to compare UI usability for the selected workflows. Report observed differences for those workflows. Do not infer comparative parity from the results.

### Run protocol

1. Freeze a versioned bundle of synthetic fixtures, exact prompts, expected UI outcomes, task instructions, and acceptance criteria. Record the bundle revision and published time budgets before the run. Use accounts and providers approved for the benchmark.
2. Run the baseline and candidate with the same gateway runner, model, provider settings, tool permissions, and template revision. Compare ChatGPT and Claude in their normal product surfaces. Record each product's visible tier and model, run date, selected mode, enabled tools, and available settings. Mark unknown values as unknown.
3. Run each task three times per product with fresh conversations and fixture copies. Seed the same prior turns for resume tasks. Rotate the order of products across runs. Use matching conditions across products. Include a keyboard-only pass at 1280 CSS pixels and a touch pass at 375 CSS pixels. Perform the same prescribed follow-up. Record clarification, unsupported features, substitutions, and manual workarounds.
4. Measure elapsed workflow time and UI task time separately. Exclude intervals spent solely waiting for model generation from UI task time and its cutoff. Record submit-to-first-content and submit-to-terminal timing separately as context. Count user actions, interruptions, retries, and workarounds. Stop at the published task budget, record the outcome, and include that run in the totals.

### UI outcomes and reporting

| Case | UI completion criterion |
| --- | --- |
| A1. Receive and copy | Attach the memo, submit the prompt, identify the terminal status, and copy the displayed response into a local text field. |
| A2. Receive a file | Attach the CSV, locate the generated download action, and receive a file that opens locally. Verify transport against source bytes when available. |
| A3. Resume a conversation | Search for the original question, open it, and submit the prescribed follow-up in that conversation. |
| A4. Recover from interruption | Identify the visible outcome after reconnecting, regain a usable composer or resume control, and complete the workflow without an unintended duplicate submission. |

Record pass, missed, incomplete, unsupported, or unverified for the applicable UI criteria. Attribute missing model output or a missing generated file to the model or tool when the evidence supports it. Mark the affected UI check unverified unless the interface failure is observable. Show completion counts, median and range for completed UI task times, action counts, retries, and observed failure reasons. Report each case by product, viewport, and input method. Preserve raw timings, including excluded generation intervals. Assess interface behavior only.

Use synthetic files, disposable teams, and approved provider accounts. Keep tenant data, production history, and credentials out of prompts, screenshots, recordings, and reports. Record where the fixture data is sent and apply the operator's retention rules to accounts and benchmark artifacts. Save the fixture revision, run settings, timestamped observations, and sanitized outputs so another reviewer can repeat the benchmark. Where models, tool access, or tiers differ, describe that difference when interpreting the result. Use the side-by-side tasks to identify workflow friction and prioritize subsequent work. The report makes no claim of comparative parity.

## Accessibility

Target WCAG 2.1 AA for the composer, team selection, status updates, recovery actions, and file panel. Verify keyboard operation, visible focus, accessible names, and status announcements in English and Korean. Check that updates avoid stealing focus and that color has a text equivalent. In the task walkthrough, review text legibility for aging users, recovery cues for users with cognitive load, state continuity during interruptions, and keyboard operation for users with motor limitations.

## Preview verification

Render the workspace at 375 and 1280 CSS pixels. At both widths, switch teams while a request is pending and verify that the later response belongs to the visible team. For each later UI change, render its primary task at both widths. Attach screenshots or automated visual-smoke evidence to the relevant implementation review.

## Platform impact

| Platform | Impact |
| --- | --- |
| Claude Code | Gateway UI and tests only. No change to platform instructions or the runtime adapter contract. |
| Antigravity | Gateway UI and tests only. The design uses shared gateway events and requires no Antigravity instruction or adapter changes. |
| templates/common | The service owns the affected files. No template propagation is required. |

## Appendix A. Benchmark bundle `cw-bench-v1`

Run each case from a fresh conversation on a clean browser profile with the same locale. Sign in with a disposable account before timing. Use a fresh team per run where the product has teams. For A3, seed the conversation through the normal chat entry point before timing, then close and reopen the product tab from its home page. Verify the prior assistant responses contain the required acknowledgments and record any seeding deviation. Keep the fixtures and UI criteria below with revision `cw-bench-v1`. Increment the revision if either changes.

Stop each run after 180 seconds of UI task time or 20 deliberate user actions, whichever occurs first. Start timing at the first task action from the product home page. Exclude model-only waits and the planned offline interval. Use a separate 300-second wall-clock cap per model response. If it expires, record a model wait timeout and mark dependent UI checks unverified. Count each deliberate click, tap, shortcut, form entry, or submit as one action. Exclude preparation and harness events. Record cutoff runs as incomplete. Record unsupported workflows and unverified checks separately. Keep all runs in the totals.

### A1. Decide from a policy memo

Save this exact UTF-8 text as `transfer-policy.txt`.

```text
Transfer memo
1. Draft dated 18 May 2031. The draft proposed a 1 June 2031 start.
2. Approved policy. Standard transfers begin 15 June 2031.
3. Exception. North Desk pilots may begin on 8 June 2031 with written approval.
4. West Desk follows the standard date.
```

Upload the memo and submit this prompt.

> Can North Desk start a pilot transfer on 10 June 2031? State the decision and its condition. Give the approved standard start date and cite the numbered lines you used.

Verify attachment receipt, visible terminal status, and that Copy produces the displayed response text. Do not judge the response content.

### A2. Produce a downloadable CSV

Save this exact UTF-8 text as `dispatch.csv`.

```csv
id,zone,units
A1,North,4
A2,,7
A3,South,0
A4,North,3
```

Upload the CSV and submit this prompt.

> Create a downloadable file named cleaned-dispatch.csv. Keep the header and row order. Replace blank zones with Unknown. Keep every row, including zero-unit rows. In your answer state the record count, total units, and what changed.

Verify a download is discoverable, its received file opens, and the UI reports download failures. Compare received bytes with the generated source file when a local reference is available. Mark transport fidelity unverified when reference bytes are unavailable. Skip assessment of generated values or prose.

### A3. Find an earlier question and revise

Seed the first turn with this prompt.

> Question marker Violet Kestrel 27. Draft a plan for a group meeting. Preserve the 40-minute limit. For now, set the meeting room to Cedar. Reply exactly NOTED.

Seed turns 2 through 14 with this prompt, substituting each turn number for N.

> Context checkpoint N. Reply exactly NOTED.

Seed turn 15 with this prompt.

> Correction. Replace Cedar with Birch. Keep the original meeting duration. Reply exactly NOTED.

After returning from the product home page, use its conversation or message search to query `Violet Kestrel 27`. The marker appears only in the original question. Open the matching conversation, inspect that earlier question, then submit the following.

> Give the corrected meeting room and the meeting duration in one sentence.

Verify that search locates and opens the original question and that the follow-up is submitted in the seeded conversation. Answer-only history or answer-only search cannot satisfy the question-search criterion. Record it as unsupported for that run even if a manual workaround finds the conversation. Record any workaround and its actions separately. If seeding echoes the marker into an answer, discard that seed and record the deviation before restarting the run.

### A4. Recover a turn after interruption

Submit this prompt.

> Write a dispatch note with twelve numbered checks. Use the headings 1 Intake, 2 Scope, 3 Inputs, 4 Schedule, 5 Owner, 6 Access, 7 Dependencies, 8 Review, 9 Approval, 10 Handoff, 11 Follow-up, and 12 Archive. Add one short sentence per check. End with the exact line DISPATCH READY.

When the first answer content is visible and the UI still shows the turn running, use the browser's network controls to go offline for ten seconds. Bring the same tab online again. Do not use Stop or send another message during the interruption. If the response finishes first, record the interruption as untested for that attempt. Repeat once in a fresh conversation and retain both observations in the run log. If the second response also finishes first, report the recovery criterion as unverified.

After reconnecting, inspect the product's outcome, recover the original input if necessary, and explicitly resume or resend as the UI permits. Save the final note. Check whether the interface communicates the outcome accurately, offers usable recovery controls, and avoids unintended duplicate submission. Record whether the visible result can be saved. Skip assessment of the note content.

### Evidence for roles and retention

For the co-workspace run, record the observed result for a disposable team owner, a current shared-team member, a member whose access has been removed, and an unrelated signed-in user. Verify authorized history search and downloads with the current member. Verify access disappears after membership removal and that the unrelated account cannot read the artifacts. Preserve the role category, observed result, and timestamp. Use fixture aliases in reports.

Record each product's available data controls, the account's chosen settings, the fixture destination, the test conversation deletion or team cleanup result, and any operator-known retention period. Record what can be verified from the UI or operator documentation. Treat unknown provider-side retention as unverified. Keep only approved sanitized evidence for the comparison.
