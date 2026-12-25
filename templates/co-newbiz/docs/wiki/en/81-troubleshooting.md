---
id: 81-troubleshooting
lang: en
counterpart: 81-troubleshooting
doc_type: how-to
tracks:
- greenfield
- brownfield
personas:
- P1
- P2
- P3
- P4
- P5
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 48c2c52950852a5175f2b25089c0c835b047b9c518a3c720938d91b5df284dc1
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Troubleshooting: find the cause and next action from the symptom

**Purpose:** When you get stuck on a screen, look up your symptom to find the cause and what to do. If you do not find the answer you need, see [80-faq](80-faq.md).

**Who and when:** All users, when stuck.

**Prerequisites:** None.

> [!NOTE]
> The screens described on this page were verified on the **demo data** screens in [12-common-screen-tour](12-common-screen-tour.md) and the stage guides. The names and numbers in your own data may differ. If a problem is not resolved on your screen, tell your project lead or the operator.

## Symptoms by topic

### The next stage will not open

| What you see | Cause | What to do |
|---|---|---|
| **AI recommendation** does not work and a message directs you to S3 (`AI recommendations are not showing`, and the decision is also rejected) | The opportunity is not yet in the `Screened` state. The server accepts the AI recommendation, the entry-mode decision, and the S6 evaluation record only for `Screened` opportunities | Check that the opportunity is `Evaluating` in S2, confirm the synergy score in the S3 `Decision-making` tab, and then press **Select this opportunity** (analyst permission) |
| A gate GO is rejected with `Gate prerequisites are incomplete.` | Stages that must be finished first are still outstanding | Finish the stages listed on the same line, separated by `·`, and then record again |
| A cell in the numbered strip shows `After promotion` | The opportunity (S1–S7) has not yet been promoted to a project (S8–S12) | Finish the earlier stages and complete target selection and promotion |
| An empty item under `Completion criteria` in the agenda overview | A required deliverable is missing | Enter the deliverable on that stage's screen |
| The green `Stage completion criteria met` line is missing on a stage screen | The completion criteria are not yet met | Read `Could not verify` and `Judgement needed` in the `Three-stage review`, and fill in the missing records |
| The criteria are met but the next stage is locked | There is no gate decision yet | A person records the gate decision using the `Next action` button in the agenda overview (for example, **Open the feasibility analysis (FS) decision →**) |
| An S6 candidate row shows `Already running` and the evaluation is skipped | That candidate is already waiting or running in another run. A paused or interrupted run may be holding it | Wait in the progress panel for that run to finish. If the run is paused, release it with `Resume` or `Stop`, and then start again |
| Starting an S6 evaluation shows `The evaluation queue is full` | The deal has reached its limit of 200 queued items | Try again after some have finished, or reduce unneeded items with `Cancel waiting` or by stopping the run |
| An S6 run changes to `Interrupted — resume` | There was no progress for 10 minutes | Press `Resume`. If a single item stalls for more than 10 minutes, only that item ends as failed |
| A `Not applicable` marker in the process overview | The stage is not used on this track (for example, S5 on Brown Field, S6 and S7 on Green Field) | This is not an error. Go to the stage for your track |
| The **Decision** and `Decision record (human)` buttons cannot be pressed | Your role has no decision permission, or the input is incomplete | Fill in every required (`*`) field and check that your role is lead or reviewer ([02-roles-and-permissions](02-roles-and-permissions.md)) |

### S9 due diligence is no longer complete after I changed the scope

1. **Symptom:** Yesterday S9 was complete, but today `Judged · 0 required items unmet` has disappeared and the number of unjudged items has grown.
2. **Cause:** When the due-diligence scope changes (target change, adding optional items, changing the scope-effective date basis), items that newly enter the scope are in an unjudged state. Judgements you already entered are not erased. For a project whose `DD` gate decision is already recorded, the scope at that time is fixed.
3. **What to do:** In the S9 area tabs, narrow `View` to `Only judgement-pending` and judge the new items. Handle items you do not need as **Not applicable** or **Waiver request and link**. The screens where a person sets the scope are [53-brownfield-s9-dd](53-brownfield-s9-dd.md) and [42-greenfield-s9-dd](42-greenfield-s9-dd.md).

### I cannot complete a step (task)

| Symptom | Cause | What to do |
|---|---|---|
| An establishment execution step cannot be changed to `Done` | Evidence (supporting material) is missing or an earlier step is not finished. Verification of the assignee as a member is also required | Attach evidence and follow the order. Only a person can mark it complete |
| A step that is already finished needs to be corrected | A completed step cannot be edited directly | Use the step's **Undo completion (reopen)**. A reason is required, and the evidence stays in the history. If the completion confirmation (step 5) is in a completed state, reopen it together |
| An investment tranche cannot be changed to `Released` | Release needs two people (one requests, a different one approves) | Approve a request made by someone else. Once recorded as released, it cannot be undone |
| A gate `HOLD` decision is not recorded | HOLD cannot be recorded without a list of incomplete deliverables | Enter the incomplete deliverables and try again |
| `Decision` cannot be pressed (the screen shows no reason text; only the screen reader announces it) | `Evidence *` is empty | Write the evidence |

### GO is not recorded (gate integrity)

| Symptom (on-screen text) | Cause | What to do |
|---|---|---|
| `GO requires item-by-item acknowledgement (with reasons)` or `A reason is needed for this item.` next to an item | An item that must be acknowledged (a kill criterion, a red or missing grade, an unfinished required item) has no reason | Write a reason for each item in the `Items to acknowledge before recording GO` list |
| `The gate state has changed since you reviewed it. … Please confirm again.` | The state changed after you opened the box | Read the newly added items, add reasons, and press again. Reasons you already wrote are kept |
| `The rationale is too brief to record.` | The rationale is a placeholder or too short | Write the real reason for your judgement yourself |
| `The AI brief recommended a different outcome. Explain in your own words why you are deciding differently.` | The GO differs from the saved AI recommendation | Write the reason in the `Why does your decision differ from the AI recommendation (…)?` field |
| `GO is blocked: no committee session convened` | No committee session has been convened for this investment committee | Convene a committee session, record confirmed minutes, and record again. A gate cannot be passed with a committee that has never met ([33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md)) |
| `GO cannot be recorded because the required M&A verification is not recorded` | One of the six Brown Field verifications is missing | Record the verifications listed. There is no way to waive them |
| `GO is blocked: the discount rate is not confirmed` | A person has not confirmed the WACC application subject, WACC, and Hurdle IRR | Confirm them in the `WACC` sub-tab under S8 `Financial feasibility`. There is no way to waive this |
| `GO is blocked: a certification is not confirmed` | Whether a key certification can transfer after acquisition has not been confirmed against the certifying body's rules | Record the result you confirmed against the certifying body's own rules |
| `GO is blocked by a stop condition` | A triggered kill criterion has no exception from the Group Investment Committee | Get a `Stop-condition exceptions` entry from a Group Investment Committee reviewer, or record HOLD or KILL |
| `GO is blocked: a condition is still open` | A condition that must be resolved before the group review is open | Resolve the condition (a note and, if needed, supporting evidence) |
| `n AI-draft verdicts are awaiting human review` (gates `Pre-FS` and `Target Screening`) | AI-draft verdicts that no person has reviewed yet remain. Auto-rule verdicts and human verdicts do not block | In the S6–S7 candidate detail `Evaluation` tab, review and save the AI verdict items one by one, and then record again. The count does not decrease on its own |
| `There is no valid GO on the previous gate yet.` | The previous gate is missing or is waiting for its second review | Record the previous gate first and complete the second review |
| `The reviewer who countersigns must be a different person from the one who recorded the decision.` | You tried to confirm a GO you recorded yourself | Hand it to a different reviewer |
| `This action needs a human-role grant that an administrator issues.` | You do not have committee reviewer permission | Ask an administrator for the permission |
| `This project is a legacy record that must be reconfirmed before new use …` | A reconfirmation requirement is open | Complete the items in the notice and have a reviewer release the requirement ([60-project-screen-guide](60-project-screen-guide.md)) |

HOLD and KILL can be recorded in any of the cases above. A rule that is at a pre-enforcement stage does not block; it only tells you `GO is not blocked yet`.

### I cannot see the committee minutes

| What you see | Cause | What to do |
|---|---|---|
| You opened a meeting but the history is empty | `Committee convening history` is collapsed. Only the count shows on the summary line | Press `Committee convening history` to expand it, and then press a meeting row to open it. Each committee panel shows only that committee's meetings |
| There is history but no **View minutes** button | The meeting has not finished | Wait until the one-line status changes to `The meeting has finished.` For a meeting that has not finished, expand its row and join it with `View progress / continue` |
| The minutes of a meeting that just ended are empty or show an old screen | The browser is holding on to the previous screen | Do a hard refresh (Mac `Cmd+Shift+R`, Windows `Ctrl+Shift+R`) and expand the history row again |
| `Could not load the minutes.` | Reading the minutes failed | Close the window and press **View minutes** again. If it persists, tell the operator |
| Minutes in an old format appear | The meeting was held before interactive mode became the default, or in an environment where the operator chose the previous mode (`rounds`). Old minutes are not rewritten | This is not an error. Meetings with an `Interactive` marker on the history row use the new format |

### The meeting stopped

| What you see | Cause | What to do |
|---|---|---|
| `The meeting was cut off partway` | Progress was interrupted, for example because the server restarted | Press **Restart from the stalled deal**. Statements on finished items are kept, and the meeting continues from the stalled item. The header of the resumed minutes states `Run in N parts`, and the statements from the interrupted attempt are kept in an appendix |
| `The meeting stopped partway` and a note about where it stopped | An error occurred during the meeting | Check the stopped location (deal number) shown and press **Restart from the stalled deal** |
| Stuck for a long time on a human member's turn (`Your turn`) | The meeting is waiting for a human member's statement. It waits 3 minutes at a time and up to 20 minutes in total per meeting | Submit your statement (analyst permission or higher). When time runs out, the chair records `No response (timed out)` and moves on to the next turn |
| The meeting seems to have stopped after you closed the meeting window | The window and the meeting are separate | It has not stopped. The meeting continues even if you close the window. Reopen it with **View meeting** |

### Covenant headroom is not calculated on the borrowing and loan screen

1. **Meaning:** `Covenant headroom cannot be calculated …` means the calculation was not done because values are missing. The screen does not estimate and fill in values.
2. **Cause:** There is no adopted S8 case. A borrowing is missing maturity, repayment method, or interest rate. You wrote the rate as a decimal such as `0.05`.
3. **What to do:** Adopt a case in S8 and fill in the missing fields by editing the borrowing in the `Manage` column. Write the rate as a percentage value (`5`). For how to read the result, see [54-brownfield-s10-deal-structure](54-brownfield-s10-deal-structure.md).

### Why only people record gate approvals, completions, and reopenings

This system is a decision-support tool. The AI produces drafts, evidence, and proposed grades, while gate approvals, investment decisions, entry-mode decisions, target selection, stage completion and reopening, and assignee designation are recorded by a person under their own account. If an agent or a personal API token tries to make such a record, the server rejects it with `human_only`. The screen text also says "Agents can only propose decisions." Accountability must stay with people, and if an AI verifies an AI's result, both share the same blind spot and errors are not caught. For details, see [02-roles-and-permissions](02-roles-and-permissions.md).

### "The AI 2nd review was not performed" appears

1. **Meaning:** In the `Three-stage review` on a stage screen, this notice says the AI 2nd review (a cross-check by a different domain) did not run. It does not mean there is no problem, and it does not mean a pass. Silence is not approval.
2. **Causes** (the reason is written on the `AI 2nd` line at the top of the screen): the AI 1st pass found gaps such as incomplete or locked stages, so it is not yet at the cross-review stage; no external AI configuration; the monthly usage limit was reached; the call failed; the review result had a format error; or the authoring agent's domain overlaps so a reviewer from a different domain could not be assigned.
3. **What to do:** Read the reason, resolve it, and then press **Request AI 2nd review** (or **Request AI 2nd review again** if it has already run once). This button requires analyst permission. Tell the operator about reasons you cannot resolve yourself (configuration, limits). In the meantime, a person looks at the `Could not verify` area directly and judges it. Policies, gate approvals, and investment decisions cannot pass on an AI review alone.

### Feasibility generation stopped or failed

This applies after you press the generate button in the `Explain, generate, recommend` sub-tab under S8 `Financial feasibility`. Generation runs separately on the server, so it does not stop when you refresh or leave the screen. For how to read it, see `Viewing generation progress and resuming` in [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md). The on-screen text is as in the source.

| Screen | Cause | What to do |
|---|---|---|
| `Generation progress` stays `In progress` for a long time | One step takes a long time (the time under `View step progress` keeps increasing). The Monte Carlo step is long when the iteration count is large | Wait. It continues to show after a refresh. If it does not finish within 30 minutes, the server cleans it up as failed |
| `Generation was interrupted — failed step: …` or `Generation failed — try again shortly.` | That step failed. Later steps are left as `Skipped` | Read the error text and press the generate button again. A failed run does not prevent restarting. If it keeps failing at the same step, tell the operator the error text and the run number |
| The error text starts with `timeout_or_crash` | The server restarted partway or the run did not finish within 30 minutes, so the server cleaned it up as failed | Press the generate button again. The result is rebuilt from the beginning |
| The start was rejected with `409 already_running` | Generation for this project is already running (it may have been started in another tab or by another person) | Do not start a new one; look at the progress panel. The screen follows the running run. After it finishes, regenerate if needed |
| The start was rejected with `403 role_required` | You have viewer permission. Generating requires analyst permission | Ask an analyst |
| The progress panel is gone after a refresh | It has already finished, or it failed more than a day ago | Check in the `Scenario comparison` sub-tab whether the results were updated. If not, press the generate button again |
| Row-level buttons and the generate button cannot be pressed while it runs | Generation replaces the whole case set, so it is locked until it finishes | Wait for it to finish |

### Beta regression data does not load

This applies when you load a time series with `Use collected data` in the beta (β) calculation on the WACC screen.

| Screen | Cause | What to do |
|---|---|---|
| "Could not load the collected data." | An error occurred while reading the collected data | Press **Load collected data** again, and tell the operator if it persists |
| ⚠ or ✕ and a command appear in the status line | Data for this stock and index has not been collected yet | Press **Copy command** next to the command shown and pass it to the operations contact (who can run the command depends on the operating environment) |
| `Time-series regression needs at least about 3 months (63 trading days) of data — currently N` | There are too few trading days | Collect again over a longer period, or paste one line each of `date,price,index` (date, closing price, index value) into the `Paste directly` tab |
| `Sort` line "N trading days / minimum M days ⚠ short" | The stock and the index have few overlapping trading days | Same as above. You can also try changing the paired index in the `Market index` dropdown (`— no collection` means no data) |
| **↻ Run regression** is inactive | There are fewer than 63 rows, or the data is empty | Resolve the data-shortage cause above first |

### The WACC reference is empty or collection does not start

This applies when you are stuck on the `WACC reference` card on the WACC screen, beta `Run collection`, or `Run ECOS rate collection`. For how to read it, see [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md).

| Screen | Cause | What to do |
|---|---|---|
| `Not available yet` lists the risk-free rate and the spread | ECOS rates have not been collected yet | Press `Run ECOS rate collection` (analyst permission). When it finishes, the reference values are loaded again |
| `Could not start the collection.` or `Could not start the ECOS rate collection.` | The server has no key (responses `503 krx_api_key_missing` and `503 ecos_api_key_missing`), another collection is already running (`409`), or you have viewer permission (`403`) | Tell the operator the response code as is. If another collection is running, press again after it finishes. If you are a viewer, ask an analyst |
| The collection ends with `Collection failed: …` | The key exists, but the source has not approved the service (KRX requires a usage application for each service) or the source is not responding | Tell the operator the reason text. The operator checks the key and approval in section 6 of the [Admin manual](../../manuals/admin-manual.md) |
| ERP carries `⚠ Out of date — check for the latest edition` and is left out of fill-all | The published data's as-of date or verification date is more than 12 months old | Check the latest edition through the row's source link, and then apply it individually with `Apply ERP` or enter it directly. The operations side refreshes the stale list |
| ERP shows `Non-KR market — no published ERP is registered` | The target region of this project's opportunity is not Korea alone | Enter the ERP directly, citing a supporting document |
| The statutory marginal tax rate shows `Top-rate fallback` | No target company is linked, there is no collected operating income, or recent income is 0 or below | Link a company, sync the financials, and look again. You can also enter a tax rate that a person has verified |
| The spread row shows `Default` (BBB−) and `The credit rating has not been collected yet.` | The disclosed credit rating has not yet been collected from DART | Press `Run credit rating collection` (analyst permission). When it finishes, the reference values are loaded again. Until it is collected, this row is excluded from `applicable n/total applied` |
| `Could not start the credit rating collection.` or `No subject company is set, so the credit rating cannot be collected.` or `This company has no DART Corporation Code, so …` | The response is `503 dart_api_key_missing` (no DART key on the server), `409 already_running` (a collection for this company or project is already running; DART evidence is shared across projects), `400 no_subject_company` (no target company), `400 no_dart_corp_code` (no DART Corporation Code), or `403` (viewer) | Tell the operator the response code as is. If one is running, press again after it finishes. Link a company and check that it has a code |
| `Credit rating collection failed: …` | All DART steps failed (a key problem, DART not responding, and so on) | Tell the operator the reason text. A run in which only some steps failed ends as a success, and the next press resumes reading |
| A `Rating out of date` marker appears and the row is left out of fill-all | The disclosed rating's as-of date is more than 18 months old | Read the new filing with `Run credit rating collection`. If it is still the same, check the latest rating through the rating agency home-page links and apply it individually with the row's apply button |
| A `Kd is at or above Ke` warning appears | The spread is large, so the cost of debt is at or above the cost of equity (this can happen at lower ratings) | Check the rating and the spread. Saving is not blocked, so a person makes the judgement |
| Confirmation is rejected with `ref_invalid` | The source address field contains a value that does not start with `https://`, `doc:`, or `src:`, or a value with spaces | Fix the address, for example `https://…`, or clear the field, and confirm again. An address filled in with `Apply` on a reference row already has the right form |

### A notice says the credit rating could not be read

This is the status text attached to the row when the spread row stays at `Default` (BBB−) even after `Run credit rating collection`. Not being able to read a rating is different from having no rating, and the server asserts neither as "unrated." The on-screen text is as in the source.

| Status text (summary) | Meaning | What to do |
|---|---|---|
| `The filing states that no credit rating applies, so there is no disclosed rating.` | The company stated in its annual report that it is not subject to rating | This is an unrated company. Determine the company's grade from other evidence and enter the spread directly, or check the default value and apply it |
| `The rating section exists but holds no corporate-bond rating (for example commercial paper only).` | Only a short-term rating (commercial paper) exists, with no long-term corporate-bond rating | Short-term ratings are not used for the spread. Same as above |
| `The collected filings hold no corporate-bond rating.` | None of the filings read has a corporate-bond rating from a domestic rating agency (guaranteed, secured, and structured bonds and ratings from foreign agencies are not counted) | Same as above |
| `The credit rating section was not found in the filing.` | The annual report does not have that section | Check directly through the rating agency home-page links (`Rating agency home pages (for manual verification)`) |
| `The rating section exists but no rating could be read. This does not mean unrated; check the filing itself.` | The filing format differs, so the server could not read the rating | Check the rating in the filing itself and apply it individually, and tell the operator this text so the reading rules can be improved |
| `The filing document format could not be read, so no rating was fetched. Check the filing itself.` | The filing is in a format other than a compressed document (ZIP), such as HWP | Same as above |
| `This company has no DART Corporation Code, so a disclosed rating cannot be collected.` | The company is not registered with DART | Check the company link |

### Grade yields (Korea Financial Investment Association) are not collected

This applies when you are stuck on the spread on the WACC screen and the `Grade yields` row under `Reference data collection`. The server collects this value in advance at a fixed time (weekdays 18:45), and the screen only reads the stored value. For how to read it, see [30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md).

| Screen | Cause | What to do |
|---|---|---|
| There is no `Grade yields` row under `Reference data collection`, and the spread is calculated from ECOS values | The Korea Financial Investment Association automatic-collection switch (`CO_NEWBIZ_KOFIA_COLLECT`) is off (the default). It is kept off on purpose until the association confirms in writing that automatic collection is permitted. The collection path responds `503 kofia_collect_disabled` | Tell the operator. Turning it on is not an analyst's decision; the operator decides after written confirmation (section 6.1 of the [Admin manual](../../manuals/admin-manual.md)). In the meantime, use the spread calculated from ECOS values |
| `Not collected yet. Until then the spread is calculated from the ECOS values.` | It has never been collected | If the switch is on and the job is on, wait for the first scheduled collection (weekdays 18:45) or press `Collect grade yields` (analyst permission) |
| `Scheduled collection is switched off (an administrator can enable it on the schedule page).` | The scheduled job `collect.kofia` is `Inactive` | Tell the operator. The operator **enables** `collect.kofia` in `Collection schedule` ([70-admin-screen-guide](70-admin-screen-guide.md)) |
| `No scheduled collection is registered yet (an administrator seeds it on the schedule page).` | There is no `collect.kofia` job row | Tell the operator. The operator presses **Register default jobs** in `Collection schedule` or runs the registration command, and turns the job on |
| `Grade yields are already up to date (latest …). Nothing new was fetched.` | The stored value is already the latest | Nothing to fix |
| `Grade yield collection failed: …` | The association's side is not responding, or its page layout changed and could not be read. Nothing is stored in that case | Tell the operator the reason text. If the layout changed, the reading rules need to be fixed |
| `This was not used for this spread …` | The grade is a speculative grade below BBB−, or a more recent ECOS month exists | This is normal. That grade is calculated from ECOS values |

### A scheduled job does not run or is skipped (for operators)

This applies when you are stuck on the `Collection schedule` screen (`/admin/schedule`). The list of jobs and the order to turn them on are in section 6.3 of the [Admin manual](../../manuals/admin-manual.md), and the daily checks are in section 3.4 of the [Operations manual](../../manuals/operations-manual.md).

| Symptom | Cause | What to do |
|---|---|---|
| A job's `Last run` is empty and there is no `Next run` | The job is `Inactive`. A registered job starts switched off | Press **Enable** on the row. It takes effect within 1 minute |
| The job is `Active`, nothing runs, and `The scheduler is not firing` appears at the top | The OS tick that wakes jobs every minute is not installed or has stopped. In production, the `co-newbiz-web` container may also have stopped | Follow the table in section 9 of `docs/runbooks/scheduler_ko.md` to find the cause. Do not reinstall on a host where the tick is already installed |
| Status `Skipped`, reason `credential_missing` | The source key for that job is not on the server (`DART_API_KEY` for `collect.dart`, `ECOS_API_KEY` for `collect.ecos`, `KOSIS_API_KEY` for `collect.kosis`, `KRX_API_KEY` for `collect.krx`, and `LAW_API_OC` for `collect.law`) | Put the key in `.env` and restart the server. For per-source applications and approvals, see section 6.1 of the [Admin manual](../../manuals/admin-manual.md) |
| Status `Skipped`, reason `kofia_collect_off` | `CO_NEWBIZ_KOFIA_COLLECT` is not `on` | This is the intended default. Do not turn it on without written permission from the association. The reason is in `job_run.detail_json` (the screen shows only the status) |
| `collect.krx` is `Failed` and the error contains `respCode 401 - Unauthorized API Call` | The key exists, but KRX has not approved some of the six services needed | Check the per-service usage applications and approvals on the KRX My Page (section 6.1 of the [Admin manual](../../manuals/admin-manual.md)) |
| `Look up outstanding bonds` on the WACC screen answers `The Public Data Portal service key is not yet registered for this data …` | The data.go.kr key has not been approved for use of that dataset, the new approval has not taken effect yet, or the key was escaped twice (HTTP 403 `SERVICE_KEY_IS_NOT_REGISTERED_ERROR`) | Press `Look up again` after a short while. If it persists, the operator checks data.go.kr `My Page > Application status` and the key in `.env` (kept in its Encoding form). If the server has no key, it is `503 data_go_kr_api_key_missing` |
| A job shows `N consecutive failures` | A recurring cause such as the key, the network, or a change on the source side | Read the reason with `View error` in the history window, fix the cause, and verify with **Run now**. Three failures in a row is a high-severity alert |

### "The server response was empty or malformed" appears

1. **Symptom:** The screen shows `The server response was empty or malformed — retry shortly.`, and data for only a particular screen (for example, S9 `Risk heatmap`, S10 `Debt & borrowing`, or the S11 execution baseline) keeps failing to load.
2. **Cause:** The program is new but the database migration has not been applied yet. The app applies migrations automatically only when the server starts, so a development server left running for a long time cannot read newly created tables or columns and fails. The server returns a `503 migration_pending` response together with the notice "The database migration has not been applied — restart the dev server or run bun run db:migrate."
3. **What to do:** As the notice says, restart the development server or run `bun run db:migrate`, and then open the screen again. If you cannot run commands, pass this message to the operator as is.

### S1 assisted search, external-forecast warnings, and industry deletion

| Symptom | Cause | What to do |
|---|---|---|
| On the `Market analysis data required` screen you cannot tell what was searched | The search diagnostics panel inside the notice is collapsed | Press `View search diagnostics` and read the failure cause, per-round search terms, provider status, exclusion reasons, candidate URLs, and citation paths |
| Pressing `Extract from this source` on an assisted-search result leaves the form empty | Fields that already have values are not overwritten. Or the page may not be public, collection may be blocked by robots.txt, or the PDF may have no text | Read the reason chips and warnings on the result candidate, and check that only the empty fields were filled. Enter the values you need directly |
| After pressing `Re-analyze with these keywords`, it seems nothing was saved | Assisted search only pre-fills the form; saving and re-analysis must be done by a person | **Record** the external reference and then press `Re-analyze after providing data`, or start re-analysis with the keyword re-analysis button |
| Assisted search is rejected with `Too many requests…` | You exceeded the per-user request limit (10 per minute) | Wait a moment and try again |
| A saved S1 version shows the warning `External forecast extraction was excluded because of the primary source…` | The step 5-B external-forecast item was rejected at the primary-report identity or CAGR consistency gate: `forecast_source_mismatch` or `forecast_incoherent` | This is not an error; it is a version without an external-forecast comparison. Check the rejection reason with `View detail`, and do not record it as a 0 gap ([20-common-s1-market-analysis](20-common-s1-market-analysis.md)) |
| Industry **Delete** is rejected with `A promoted project or confirmed downstream deliverable is using the S1 baseline…` | There is a promoted project, a business-case model, a gate baseline, an entry market, and so on that uses that industry's S1 baseline. Deletion is blocked fail-closed and nothing is erased | The rejection is intended protection. Clean up the downstream uses first or follow the project close-out or deletion procedure; if there are only S2 opportunities that were not promoted, they are deleted together after a confirmation dialog |
| An industry under analysis cannot be deleted | An analysis or protective re-analysis is running | Delete again after the run finishes |

### S1 display and source domains

| Symptom | Cause | What to do |
|---|---|---|
| The `Key adjustments` cell in a table is empty and sentences are gathered in a `Notes` row below the table | A display rule that gathers common clauses repeated across multiple rows into a `Notes` row below the table (it groups them only for display; the stored string is unchanged) | This is not an error. Read the common sentences in the `Notes` row together with the region-specific sentence of each row ([20-common-s1-market-analysis](20-common-s1-market-analysis.md)) |
| In the 4-B demand pipeline and 5-B regulatory environment tables of an overseas (global) analysis, the Korea row is not visible | In an overseas analysis, Korea-only rows are hidden, and the rows are grouped and shown as **Domestic → Overseas (by region) → Unclassified** | This is not an error. Rows for international programs where the scope is explicitly `global` and that state Korea's role remain. Domestic analyses and legacy domestic display are unchanged ([20-common-s1-market-analysis](20-common-s1-market-analysis.md)) |
| Legacy rows in a global analysis table are gathered under `Unclassified` | Rows from before geographic tagging are attached to an overseas region only when the sentence or keywords clearly point to a region; if they span several regions or match none, they stay `Unclassified` | No guessing is done. `Unclassified` is counted as neither domestic nor overseas |
| You deactivated a source domain but it still appears in search results | The registry is only a hint for query targets, ranking bonuses, and the Playwright last resort; it is **not an exclusion filter** | This is not an error. Deactivating only removes it from the hints and does not block it from search results |
| `Addition candidates` under `Source domains` in the admin console is empty | There are no observed domains that are not yet in the registry, or no external references are recorded in `market_external_reference.source_url` | It may not be an error. Candidates are collected only from hosts observed in external-reference URLs. Register one directly with `Add domain` in the table ([70-admin-screen-guide](70-admin-screen-guide.md)) |

### Login and account

| Symptom | Cause | What to do |
|---|---|---|
| You cannot log in | The account does not exist or is awaiting administrator approval. Self-service account applications are closed, and administrators issue accounts | Ask the operator to issue and approve an account |
| You signed in with a temporary password but other screens will not open | You must change your password | Set a new password (8 characters or more) under `Change password`. A temporary password cannot be reused |
| The save button cannot be pressed | Viewer (`viewer`) role | Ask the operator or project lead to change your role |
| Deletion is not possible in production mode | System-mode protection | This is intended protection. It is possible only when the operator switches to development mode ([70-admin-screen-guide](70-admin-screen-guide.md)) |

### Connecting AI apps (ChatGPT, Claude) does not work

| Symptom (on-screen text) | Cause | What to do |
|---|---|---|
| In ChatGPT `Add custom MCP server`, pressing **Create as a plugin** shows `Some app settings were rejected. Check the server URL or tunnel ID, icon, and authentication settings, then try again.`, and it is rejected repeatedly even though the server address and OAuth settings are correct | ChatGPT's dynamic client registration (DCR) request was rejected with HTTP 403 at the registration endpoint (`/api/oauth/register`). The source has been narrowed down by measurement. The server app code returns only 201, 400, and 429 at this location; the Next development server's cross-origin check applies only to `/_next` and `/__nextjs` paths; and sending the same ChatGPT headers and body from a different IP returns 201. In other words, **bot blocking at the Cloudflare edge, based on IP and TLS fingerprint,** is filtering requests that originate from OpenAI, while Claude (originating from Anthropic) passes | Ask the operator for a bot-protection exception in the Cloudflare dashboard (`docs/runbooks/deployment_ko.md`, `When AI app dynamic registration (DCR) is rejected with 403 by Cloudflare`). Until that is done, connect from ChatGPT with the **custom OAuth client workaround** below, and once the fix is applied, go back to the default (DCR) |
| You created a ChatGPT connector, but pressing `Connect` does not open the co-newbiz sign-in and Allow screen | The connector is registered but the OAuth connection has not been made yet, or the earlier request expired | In the connector settings screen, press **Connect** → `Continue to co-newbiz` again. You must approve it yourself on the sign-in and Allow screen for it to appear in the list |
| In Claude.ai, using a tool shows `Sign-in required` | The connector is registered, but you have not yet finished the OAuth sign-in in that browser | Expand the connector in the plugin details to check its status, and approve it on the sign-in and Allow screen that opens when you use a tool |
| You want to disconnect | An app you allowed stays connected until you revoke it | Press Revoke in the list on the co-newbiz `Connected apps` screen ([12-common-screen-tour](12-common-screen-tour.md)) |

**Custom OAuth client workaround (ChatGPT only):**

1. In the ChatGPT `Add custom MCP server` dialog, expand **Advanced OAuth settings**. The OAuth endpoints the server advertises (authorization, token, registration) and the scopes (`read`, `write`, `propose`) should be filled in automatically. If they are not filled in, recheck the server address first.
2. Change `Registration method` to **User-Defined OAuth Client**. A `Callback URL` is shown; copy this address (for example, `https://chatgpt.com/connector_platform_oauth_redirect`) exactly and keep it.
3. Register that callback address at the registration endpoint to get a `client_id`. You can register in one line from any computer:

   ```sh
   curl -X POST https://dev-newbiz.example.org/api/oauth/register \
     -H "Content-Type: application/json" \
     -d '{"client_name":"ChatGPT","redirect_uris":["https://chatgpt.com/connector_platform_oauth_redirect"],"grant_types":["authorization_code","refresh_token"],"response_types":["code"],"token_endpoint_auth_method":"none"}'
   ```

4. Put the `client_id` (`mcp_…`) from the response in the `OAuth client ID` field of the ChatGPT dialog. Leave `Token endpoint auth method` as `none` and leave the secret empty.
5. After ticking the consent checkbox, press **Create as a plugin**. The registration passes, and you then finish the connection with **Connect** → co-newbiz sign-in → **Allow**.

> [!NOTE]
> This workaround is a procedure that was verified all the way to a working connection in the dev-newbiz environment. The registration endpoint accepts only public clients (`token_endpoint_auth_method=none`), and a registered app is shown as `Unverified` on the `Connected apps` screen and can be revoked at any time. Once the Cloudflare bot-protection exception is applied and DCR passes, going back to `Register automatically` (DCR) is simpler.

### The GPU does not seem to be used (for operators)

The S8 Monte Carlo engine can always run on CPU, and the GPU is used only for large calculations where `iterations x number of cases` is 200,000 or more. The setup procedure is in section 3.3 of the [Operations manual](../../manuals/operations-manual.md).

| Symptom | Cause | What to do |
|---|---|---|
| A GPU exists but the calculation runs on CPU | The job is below the threshold (200,000). Small calculations are faster on CPU | This is normal. The GPU is used only when you raise the iteration count (`bc.iterations`) a lot |
| The server log shows `[sim-engine] CO_NEWBIZ_SIM_GPU=… requests a GPU but the Monte Carlo engine reports CPU (no torch runtime)` | `.env` requests a GPU, but the accelerator package (torch) is not installed | Run `bun run setup:python` and restart the server |
| The server log shows `… the installed torch cannot use <accelerator>; the engine runs on CPU` | torch is present but cannot use that accelerator (a driver or runtime problem, or a torch from a different build) | Check the driver and runtime, and reinstall with `bun run setup:python --gpu=<accelerator>` |
| `bun run setup:python --check` ends with exit code 1 | The torch in `.venv` cannot use the accelerator you chose | Look at the engine check (`--device-info`) result at the end of the output and fix it as above |
| You started it with `bun run dev` but the install did not happen | The development server's automatic install does not block the server even when it fails, and it does not retry within 6 hours. Python may also not have been found (you can supply the interpreter with `CO_NEWBIZ_PYTHON`) | Run `bun run setup:python` yourself and look at the error |
| The GPU may be used even with `CO_NEWBIZ_SIM_GPU=none` | This variable only decides which package to install. It does not pin the device to CPU at run time | `--gpu=none` only installs the CPU package and does not remove a GPU build of torch already installed in `.venv`. If that torch is present, large calculations can go to the GPU |
| In a production container the engine is reported missing | The production image has no Python by default (`SIM_GPU=none`). In that case the built-in TypeScript simulator handles the simulation | If you need a GPU, build the image separately with `SIM_GPU` and pass the GPU in at run time (section 8 of `docs/runbooks/deployment_ko.md`) |

### The screen is empty or shows English

- `N/A`, `—`, `Insufficient evidence`, `No policy set`, and empty tables often mean the data is not there yet. English text that looks like an error (`Failed to fetch`, `Business Case`, `base`, `p50`, and so on) is a known screen-wording issue. It is logged as a defect and does not affect business judgement.
- The moment you open a stage screen, a record that builds the `Three-stage review` is left on the server. On a read-only account it may appear as `Failed to load`.

## Check yourself

On the agenda overview screen, find where `Completion criteria` and `Next action` are, and say which line you would look at first when the next stage will not open.

Previous: [80-faq](80-faq.md) | Next: [82-change-history](82-change-history.md)
