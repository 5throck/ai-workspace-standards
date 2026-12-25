---
id: 70-admin-screen-guide
lang: en
counterpart: 70-admin-screen-guide
doc_type: reference
tracks:
- greenfield
- brownfield
personas:
- P5
route: /admin/*
source_verified_on: '2026-12-15'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 8f0cd851e7f55495fd0c49a7ecc6f09a8ca0f737ac6a31c72e6d2a60a2c7c365
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Admin screen guide

**Purpose:** See the screens of the admin console used by the operator (`admin`) on one page, and know what you do where.

**Who and when:** The operator, when you need to manage user accounts, tidy up master data, or check system status.

**Prerequisites:** The `admin` role. Other roles cannot enter these screens.

> [!NOTE]
> All screen images on this page are **demo data**. User IDs are masked, and the numbers and dates differ from your environment. Operating procedures and policies are defined in the [Admin manual](../../manuals/admin-manual.md) and the [Operations manual](../../manuals/operations-manual.md); this page covers only "where to click." If you get stuck, see [81-troubleshooting](81-troubleshooting.md).

## Admin console left menu

The name at the top of the admin console is `co-newbiz admin`, and the order under the `Admin` menu heading is as follows.

| Menu | Route | One-line description |
|---|---|---|
| `System dashboard` | `/admin` | Counts of users, tokens, schedules, and opportunities |
| `User and token management` | `/admin/users` | Account registration, roles, password reset, deactivation |
| `Audit log` | `/admin/audit` | Query who did what and when |
| `Data sources` | `/admin/data-sources` | External data sources and whether keys are set |
| `Source domains` | `/admin/source-domains` | Manage the trusted source-domain registry that S1 search uses as hints (see the section below) |
| `Collection schedule` | `/admin/schedule` | Turn scheduled jobs on or off and change their times |
| `Database` | `/admin/database` | Database status (no image) |
| `Notifications` | `/admin/notifications` | Received notifications |
| `Glossary management` | `/admin/glossary` | Register and review terms (no image) |
| `Governance` | `/admin/governance` | List of policy and procedure documents |
| `Stage Gate integrity` | `/admin/gate-integrity` | Weekly metrics G1–G12 for the Stage Gate rules, and opening a reconfirmation requirement |
| `Master data` | `/admin/master-data` | Code tables such as industries, currencies, and countries |
| `Business targets` | (moved) | Moved from the admin console to the group screen at `/our-company`. Business-target baselines for each group and affiliate are managed there. |
| `ADR` | `/admin/adr` | List of design decision records |
| `Connected apps (admin)` | `/admin/connected-apps` | Stop and start registered external apps in bulk (see the section below) |
| `Connected apps` | `/settings/connected-apps` | A screen common to all users ([12-common-screen-tour](12-common-screen-tour.md)) |
| `System mode` | `/admin/system-mode` | Global production/development switch (at the bottom of the menu) |

## Read the system dashboard

1. When you sign in as an operator, this screen (`System dashboard`, `/admin`) opens first. You can return to it at any time with the `System dashboard` item in the left menu. The title is `System dashboard`.
2. Read the number tiles at the top: `Users`, `Active API tokens`, `Schedule runs (total)`, and `Total opportunities`.
3. Below are four charts: `Audit log trend (30 days)`, `User role distribution`, `Opportunity funnel distribution`, and `Schedule run results` (`Success`, `Failed`).

![Admin home screen](images/admin-admin.png)
*The system dashboard. The demo has 2 users (admin, analyst).*

## Register and manage users

1. Open `User and token management`. The table columns are `User ID`, `Role`, `Status`, and `Joined`, and each row has buttons.
2. For a new account, click **+ Register user** at the top right. Self-service account requests from the sign-in screen (`/register`) are closed, so users' voluntary requests no longer come in. A row whose status is `pending` (awaiting approval) gets an **Approve** button, and clicking it lets that user sign in.
3. Change a role with the row's `Role` dropdown (`admin`, `analyst`, `viewer`). Your own account's row shows plain text without a dropdown. The row buttons are **Reset password**, **Deactivate**, **Tokens**, and **Delete**. **Delete** cannot be undone, so click it with care.
4. After a password reset, the user signs in with a temporary password and must change it to a new one ([01-getting-started](01-getting-started.md)).

![User and token management](images/admin-users.png)
*User and token management. Real user IDs are blurred.*

## Query the audit log

1. Open `Audit log`. The title is `Log management`, and the top shows the numbers `Total audit records`, `Most frequent action`, `Most active user`, and `Last 30 days`.
2. In the `Query audit log` fields below, enter `Actor (user_id)` and `Action prefix (e.g., synergy)`, then click **Query log** to see the records.
3. In `Top 10 actions` on the screen, action names such as `password_change` and `login` appear in English.

![Audit records](images/admin-audit.png)
*The audit log. The query fields are below the daily-records chart and the top-actions chart.*

## Grant reviewer permissions

The second review (IC countersign) is done only by people who hold committee reviewer permission. An administrator grants it.

1. Open the `Reviewer grants` section at the bottom of `User and token management`. The notice reads: "With this permission, a person can confirm as the second reviewer or issue a waiver. An administrator grants it, and it does not give access to deal materials."
2. Select `User *` and `Role *` (`Entity Investment Committee reviewer` or `Group Investment Committee reviewer`) and click **Grant permission**. Confirm once more in the dialog. You cannot grant it to yourself.
3. Read the `Valid` and `Revoked` statuses in the table, and click **Revoke** on a row to withdraw a grant. Use `Show revoked` to see past records.
4. Before switch-on, each of the two roles must have at least two different people. If there is only one person, nobody can confirm the GO that person recorded.

An administrator only grants permissions and does not record or confirm decisions inside a project on anyone's behalf.

## Read the Stage Gate integrity metrics

1. Open `Stage Gate integrity` in the left menu. The title is `Stage Gate integrity`, and the notice reads "Weekly metrics G1-G12 for the Stage Gate rules …". Only counts are shown; reason text and project names are not visible.
2. Under `Period and filter` at the top, set `From`, `To (included)`, `Gate`, and `Minimum decisions (G12)`, then click **Show metrics**. If the start date is after the end date, `The start date must not be after the end date.` appears.
3. Read the summary line `Period … · N metrics over the limit`. Each metric carries one of these statuses: `Within limit`, `Over the limit`, `Not available`, or `Waiting for a database change`. A metric that is `Over the limit` shows `Why it is over the limit`.
4. The metrics are as follows.

| Metric | Meaning |
|---|---|
| G1 | Distribution of GO / HOLD / KILL |
| G2 | Rate at which AI and human decisions differ |
| G3 | Whether a reason is recorded for differing decisions |
| G4 | Acknowledgement responses by type |
| G5 | Kill Criteria not yet evaluated at GO time |
| G6 | Events that would be blocked (shadow operation) |
| G7 | Wait time and number of items awaiting the Second review |
| G8 | Open conditions and elapsed time |
| G9 | Number of Waivers and elapsed time |
| G10 | Wait time and backlog of not-applicable (na) acknowledgements |
| G11 | Share of WACC still provisional after S8 |
| G12 | Number of days with no events that would be blocked |

5. The `Switch-on indicator` section holds the metrics to check before changing a rule set to enforcement. G12's `14 days reached` must be `Yes`, and the number of decisions in that period must be at least `Minimum decisions`.
6. If `Some database changes are not applied yet` appears at the top, some metrics show as `Waiting for a database change`. Apply the changes, then reload.
7. `Open a re-confirmation requirement` on the same page is an input for administrators. Use it to open a Reconfirmation Requirement on a project recorded under the old rules ([60-project-screen-guide](60-project-screen-guide.md)).

## Manage master data

1. Open `Master data`. Under the title, the `Code tables` tabs are: `md_industry`, `md_currency`, `md_country`, `md_source`, `md_unit`, `md_company`.
2. A code table has `id`, `ksic_code`, `naics_code`, `name_ko`, `name_en`, and `created_at`. Fill in the five input fields below and click **Add code**. Delete a row with **Delete** at the right of the row.
3. Below are `Business targets` (group-wide and per-affiliate business targets, used as the FS progress criteria) and the `Unmapped queue (staging_unmapped)`. If there is no group, "First register a group or affiliate in the company analysis." appears.

![Master data](images/admin-master-data.png)
*Master data. The demo has two industry codes.*

## Read data sources and schedules

1. In `Data sources`, read the table of `Source`, `Reliability grade`, `Environment variable`, and `Key set`. The key value itself is not shown, only whether it is set. The demo is empty.
2. A key being set does not mean approval exists. Each source needs its own application and approval: KRX requires a usage application per service, the Public Data Portal (data.go.kr) requires a usage application per dataset, and the National Law Information Center, KOSIS, ECOS, and DART each issue their own keys. The environment variable for each source, where to apply, the app features that depend on the key, and the symptoms when a key is missing are in section 6 of the [Admin manual](../../manuals/admin-manual.md).
3. All Public Data Portal datasets are listed in a single file in the repository, `docs/runbooks/data-go-kr-datasets.yaml`. For a new dataset, first apply for usage, add it to that list, and then write the code. The application status in the list is only a record, so compare it with `My Page > Usage application status` and fix the list if they differ. Checked against the confirmation date at the head of the list, all nine applications are approved and all are development accounts. Approvals have an expiry (`expires_on`), so renew them with a usage extension before then. The planned credit rating cross-check feature has not yet applied for `Financial Services Commission bond price information`, so it does not work until that application is made.
4. The DART key (`DART_API_KEY`) is used not only for company financial sync but also for `Run credit rating collection` on the WACC screen. Without the key, that collection does not start and returns `503 dart_api_key_missing`, and the WACC card shows the default rating BBB− and the collection notice unchanged. After you add or change the key, the server must be restarted for it to be read. This collection is something the analyst clicks directly on screen, not a job the operator puts on the schedule.
5. In `Collection schedule`, read the registered scheduled jobs. The demo shows `No data — no scheduled jobs registered.` How to use it is in [Use the collection schedule screen](#use-the-collection-schedule-screen) below.

![Data sources](images/admin-data-sources.png)
*Data sources. The demo shows only the table headers.*

![Schedule](images/admin-schedule.png)
*Schedule. How it looks when no jobs are registered.*

## Manage S1 source domains

This screen manages the trusted source-domain registry that S1 search uses as hints. There is no image of this screen yet (awaiting a retake). The content below is based on the screen text (`ko.json`) and the code, and the images were not retaken. What the registry does for search and the procedure based on the admin manual are in section 6.4 of the [Admin manual](../../manuals/admin-manual.md).

1. Open `Source domains` (`/admin/source-domains`) in the left menu. The title is `S1 source domains`, and the notice states that this registry is used only as hints for query targets, ranking boosts, and the Playwright last resort, and that it is not a filter that excludes search results. Results from unregistered domains are equally valid.
2. The columns of the `Source-domain registry` table are `ID`, `Site name`, `Domain`, `Category`, `Market`, `Priority`, `Status`, `Source type`, and `Last updated`. The filters at the top are search (`Domain or site name`), `Category` (`All categories`), `Market` (`All markets`/`Domestic`/`International`), and `Status` (`All statuses`/`Active`/`Inactive`), plus a `Refresh` button. `Source type` appears as one of `Seed`, `Admin`, or `Learned`. If there are no entries, `No source domains are registered.` appears; if no entries match the filters, `No source domains match the filters.` appears.
3. **Add:** Click `Add domain` at the top right to open the `Add source domain` form. Leave `ID` blank and the server generates it (`Leave blank and the server generates it.`); it cannot be changed when editing. `Site name (Korean)`, `Site name (English)`, `Domain`, `Category`, and `Market` are required, and `Site URL` is an optional `http://` or `https://` address. Enter `Domain` separated by commas or line breaks; it is normalized to a lowercase hostname and must not be duplicated across all active and inactive rows. For `Market`, choose at least one of `Domestic` and `International`, and `Priority` is one of `1 — High`, `2 — Medium`, or `3 — Low`. You can also fill in `Active` and `Notes`. Click `Register` to save.
4. **Category:** Choose one of eight: government and public official statistics, financial disclosure and official company records, research institutes and think tanks, brokerage research and analyst reports, industry associations and groups, market research firms, trade and industry press, and general web. The main official financial disclosure and company registration sites are in the `Financial disclosure & official company records` category.
5. **Edit and deactivate:** Use `Edit` on a row to open the `Edit source domain` form. **There is no delete button.** To retire an entry, change its status with `Deactivate` on the row. An inactive row stays in the table and can be restored with `Activate`. An administrator's changes take effect from the next search without restarting the server.
6. **Observed candidates:** The `Addition candidates` section below groups domains that have appeared in `market_external_reference.source_url` but are not yet in the registry, and shows them with `Domain`, `Sample URL`, `Source label`, `Observed count`, and `Last seen`. Click `Add to registry` and the add form above is prefilled, and `Filled the form with candidate '…'. Review the contents, then register.` appears. **Nothing is registered automatically.** It takes effect only after you review the contents and click `Register`. If there are no candidates, `No addition candidates.` appears.
7. **Effect on search:** Only active rows are used, and only as hints for query targets, ranking boosts, and the Playwright last resort. It is not a filter that excludes search results, so results from unregistered domains remain valid, and results from a deactivated domain can still appear in search results. If you deactivate every active row, the registry becomes empty (it does not revert to the seed).

## Use the collection schedule screen

The functions, default times, and required keys for the eleven jobs (`collect.dart`, `collect.ecos`, `collect.kofia`, `collect.kosis`, `collect.krx`, `collect.law`, `gate_integrity.shadow_report`, `notify.deliver`, `notify.digest`, `retention.cleanup`, `watch.evaluate`) are defined in section 6.3 of the [Admin manual](../../manuals/admin-manual.md). This section covers only where to click on screen.

1. Open `Collection schedule` in the left menu. The table columns are `Job`, `Schedule`, `Status`, `Next run`, and `Last run`. The status shows `Active` (●) or `Inactive` (○).
2. If the list is empty, click **Register default jobs**. Every job you register starts as `Inactive` and does not run on schedule until you turn it on.
3. **Turn on or off:** Click **Activate** or **Deactivate** on the row. It takes effect within 1 minute, and you do not need to reconfigure the server or the computer.
4. **Change the time:** Click **Edit** on the row. Change the `Cron expression` with `Quick setup` (choose frequency, time, and weekday) or `Enter manually`. Times are Korea Standard Time (KST), and the interval must be at least 5 minutes. Check that it is right with `Next 5 fire times` below, then save. In the same window you can also change `Timeout (minutes)` (1–120) and `Retries on failure` (0–5).
5. **Run now:** Open the row's **History**, click **Run now**, and click **Request run** in the confirmation dialog. It runs on the next tick (within 60 seconds), and `Inactive` jobs run too. If no record appears within 90 seconds, click refresh in the history window and check again.
6. **Read the history:** The `History` window shows the start and end times, the status (`Success`, `Failed`, `Skipped`, `Running`, `Timed out`), the trigger (`Schedule`, `Manual`, `Catch-up`), the rows processed (read/written/changed), the elapsed time, and `View error`.

> [!NOTE]
> `Skipped` may not mean a fault. This screen shows only the status, not the reason, so ask the operator if you need the reason. The typical reasons are that the source key is not on the server (`credential_missing`) and that the collection switch for Korea Financial Investment Association yields by grade is off (`kofia_collect_off`). In the second case, even if you turn `collect.kofia` on, it is `Skipped` every time while the switch is off; this is a deliberate default until written permission is received from the Korea Financial Investment Association. If `The scheduler is not firing` appears at the top, or a job carries an `Overdue` or `N consecutive failures` badge, notify the operator ([81-troubleshooting](81-troubleshooting.md)).

## GPU setup for the Monte Carlo engine (outside the screen)

This setup is not done on an admin console screen but on the computer that runs the server. Detailed procedures and commands are in section 3.3 of the [Operations manual](../../manuals/operations-manual.md).

1. The S8 Monte Carlo engine always runs on the CPU, and the GPU is optional. The engine uses the GPU only for large computations where `iterations x number of cases` is 200,000 or more. For small computations, the CPU is faster even if a GPU is present.
2. When you start the development server with `bun run dev`, `bun run setup:python` runs automatically first. It detects an accelerator (Apple Silicon `mps`, NVIDIA `cuda`, Intel `xpu`, AMD `rocm`) and installs the right packages into the repository's `.venv`. The server starts even if this fails, and it does not retry within 6 hours.
3. `CO_NEWBIZ_SIM_GPU` in `.env` (`auto` by default, `none`, `cuda`, `mps`, `rocm`, `xpu`) decides **which packages to install**. It is not a switch that pins execution to the CPU at run time. After changing it, restart the server and rerun the installation.
4. Check that the installation is correct with `bun run setup:python --check` (it verifies without changing anything). Production containers have no Python by default, and GPU images are built separately with the build argument `SIM_GPU` (section 3.3 of the [Operations manual](../../manuals/operations-manual.md)). For symptoms when the GPU is unavailable, see [81-troubleshooting](81-troubleshooting.md).

## Use the connected apps admin screen

This operator screen stops and restarts registered external apps (OAuth clients) in bulk. What `Stop` and `Start` each do is defined in section 7 of the [Admin manual](../../manuals/admin-manual.md); this section covers only where to click on screen. There is no image of this screen yet (awaiting a retake).

1. Open `Connected apps (admin)` (`/admin/connected-apps`) in the left menu. The table columns are `App name`, `client_id`, `Verification`, `Connected users`, `Status`, and `Stopped at`, with action buttons on each row. If no apps are registered, "No apps are registered yet." appears.
2. The search field at the top filters the list by app name or `client_id`, and the `Status` chips (`All`, `Operating`, `Stopped`) narrow it down.
3. **Stop:** Click **Stop** on a row that is operating (`● Operating`). The confirmation dialog says "Every user's connection is revoked immediately, and this app is refused authentication and reconnection. Existing connections are not restored even if you start it again." Confirm with **Stop**. On confirmation, all user connections for that app are cut on the spot. The notice "The `(app name)` app was stopped. N connections were revoked." appears, the row's status changes to `✕ Stopped`, and `Stopped at` is stamped.
4. **Start:** Click **Start** on a stopped row. The confirmation dialog says "New connections and reconnections are allowed. Users who were connected before must connect again." Start only reopens new connections. Users who were connected before the stop do not get their connections back by Start; each must reconnect through the usual procedure.
5. When a user of a stopped app tries to connect or reconnect, the authorization screen shows `This app's connection is stopped` and refuses it. Because the connection was revoked, the app also disappears from the user's `Connected apps` list ([12-common-screen-tour](12-common-screen-tour.md)).
6. `Stop` and `Start` each leave one `Audit log` row per command. Enter `oauth_app` in the `Action prefix` of the `Audit log` and query to see the stop and start records.

## Change the system mode

1. Open `System mode`. The `Current: Operating (production)` badge shows the current state.
2. In production mode, all deletion of projects and reviews/deals (including tombstones) is blocked. This is to prevent real deal materials from being deleted by mistake.
3. (Write, operator only) Switch with the `Switch to production — block deletion` or `Switch to development — allow deletion` button. Development mode is for cleaning up test data. Only an administrator can change this setting.

![System mode](images/admin-system-mode.png)
*System mode. It is currently in production mode, so deletion is blocked.*

## Read notifications, ADRs, and governance

- `Notifications` (title `Notification management`): the list of received notifications. If there are none, "No notifications received."
- `ADR` (title `ADR index`): view design decision records in the columns `ID`, `Title`, `Status`, and `File`. English titles appear as they are.
- `Governance` (title `Governance documents`): view policy and procedure documents in the columns `ID`, `Layer`, `Key`, `Title`, `Version`, `Enforceability`, `Owner`, and `Status`. It is read-only.

![Notifications](images/admin-notifications.png)
*Notification management. The demo has no received notifications.*

![Design decision records](images/admin-adr.png)
*The ADR index. Major changes (DB schema, authentication, tool scope, and so on) require an ADR.*

![Governance documents](images/admin-governance.png)
*Governance documents. Policies and procedures are changed in the repository, not on this screen.*

## Common mistakes

- Trying to record a GO inside a project, or to do a second review, with an administrator account. An administrator grants permissions but does not make decisions.
- Reading `Over the limit` as a fault right away. Look at the metric, and let a person decide in the weekly review whether the event is explainable.
- Treating the inability to delete in production mode as an error. It is intended protection.
- Confusing user `Delete` with `Deactivate`. To block an account temporarily while keeping it, use **Deactivate**.
- Assuming data has disappeared because a screen is empty (the demo is empty on purpose).
- Treating a scheduled job that does not run after `Activate` as a fault. Registered jobs start switched off, and even after you turn one on, it is `Skipped` if the key or switch is missing.
- Expecting user connections to come back when you `Start` a stopped app. Start only reopens new connections, and users who were connected before the stop must each reconnect.
- Trying to have an agent or a token do admin work on your behalf. An agent inherits only the permissions of the person who invoked it, and users, tokens, and the system mode can be changed only from the web screen by a signed-in operator.
- Assuming that deactivating a `Source domain` removes that domain from search results. The registry is only a hint, not an exclusion filter, so the domain can remain in results.

## Check yourself

In `System mode`, read the current mode and the protections of production mode, and in `User and token management`, check which buttons are missing on the row whose role is `admin` (read-only; do not click any buttons).

Previous: [60-project-screen-guide](60-project-screen-guide.md) | Next: [80-faq](80-faq.md)
