---
id: 01-getting-started
lang: en
counterpart: 01-getting-started
doc_type: tutorial
tracks:
- greenfield
- brownfield
personas:
- P1
- P2
- P3
- P4
route: /login
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 4aad97d984ce66de167306658c2384425274ee3740409bbb2ca142609135d54b
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Getting started: from sign-in to reading a sample deal

**Purpose:** Sign in, read the first screen, and open the demo deal `S1-S12 데모 Brownfield 기회` to get a visual feel for the twelve stages.

**Who and when:** Everyone using the system for the first time. It takes 15 minutes.

**Prerequisites:** ① Previous stage or gate: none, because this guide starts here. ② Required permission: a sign-in account (any role). ③ What to have ready: the demo deal `S1-S12 데모 Brownfield 기회` (you open it in step 5). You do not create or save any data (read-only).

> [!NOTE]
> All screenshots on this page were taken with **demo data** (practice data created separately). Deal names, numbers, and user names may differ from what you see on your screen. The on-screen text and button names are the same.

## Steps

### 1. Sign in

1. Open the server address (`/login`) in the address bar. The screen title is `co-newbiz sign-in`.
2. Enter your `User ID` and `Password`, and then select **Sign in**.
3. An administrator issues accounts. Self-service account requests are closed. The sign-in screen has no account request link, and if you open the `/register` screen through an old link or bookmark, you only see the message `Account requests have been discontinued — self-registration is disabled. An administrator issues accounts.`. If you need an account, ask the operator (`admin`).

![Sign-in screen](images/common-01-login.png)
*Sign-in screen. The left side shows the flow from market analysis to investment review on a single line.*

### 2. Change your password on first sign-in

When you first sign in with the temporary password an administrator gave you, the `Change password` screen opens. You cannot keep using the temporary password. You must change it before you can go to the next screen.

1. In `Current (temporary) password`, enter the temporary password you received.
2. In `New password (8+ characters)` and `Confirm new password`, enter the same new password.
3. Select **Change password**.

![Change password screen](images/common-02-password-change.png)
*The change password screen after first sign-in. It states that you cannot reuse the temporary password as your new password.*

### 3. Skim the getting-started guide

1. In the left menu, select `Deal board`, and then select `Getting-started guide` in the `Shortcuts` row (address `/onboarding`).
2. The screen shows the four steps up to your first new-business review: 1 `Market selection and analysis (S1)`, 2 `Opportunity discovery and assessment (S2)`, 3 `Synergy check and selection (S3)`, 4 `Entry-route decision (S4)`. Each step has a **Go →** button.
3. At the bottom, use the link in "To look around with demo data first, see `Deal board`" to return to the board.

![Getting-started guide screen](images/common-03-onboarding.png)
*The getting-started guide. The parentheses next to each step name hold the stage number, S1–S4.*

### 4. Read the deal board

1. At the top of the board (`/`) you see **+ Start new review (from market analysis)** and **Start from a known target**. Do not select them while you are just looking around.
2. In the `Filters` row, select one of `All`, `Green Field`, `Brown Field`, `HOLD`, or `Paused` to narrow the list. Type text in the `deal name or number` box on the right and select **Search** to find a deal by name or number.
3. The four columns are stage ranges: `Discovery & assessment (S1–S3)`, `Strategy decision (S4–S7)`, `Business case & DD (S8–S10)`, `Review & post-management (S11–S12)`. A deal card shows the current stage (for example, `S8`), the `Track` (`Brown Field` or `Green Field`), and the number.
4. `Progress aging — HOLD/KILL elapsed time` below is a table that shows how long paused or terminated deals have been in that state.

![Deal board](images/common-04-home.png)
*The deal board (the default first screen; an operator's first screen is the `System dashboard`). The demo has one Brown Field deal in the business case & DD range and one Green Field deal in the review & post-management range.*

> [!NOTE]
> The deal list screen (`/deals`) shows the same board. That is why the `common-05-deals` screenshot is the same screen as the one above.

### 5. Open a deal and read the numbered strip

A card on the board opens the screen of a promoted Project (S8 and later). To see the S1–S4 screens, go in through the opportunity.

1. On the board, select `View opportunity` below the Brown Field card. The deal overview screen (`Current deal overview`) opens.
2. In the numbered strip at the top of the screen, select 1 `Market analysis` → 2 `Opportunity discovery` → 3 `Synergy and strategic fit` → 4 `Entry mode decision` in turn, and read the question under each title: "Where is the opportunity?", "What will we do?", "Should we do it?", "How will we enter?"
3. In `Key facts` on the right of the overview, read `Attractiveness`, `Synergy`, `Track`, and `Gate`, and then use the green badges below (such as `Screening · Proceed (GO)`) to check the gates passed so far.

![Project list](images/common-13-projects.png)
*The project list. Each row has stage shortcuts (`Business case (S8)`, `Due diligence (S9)`, `Investment committee (S11)`, `Post-investment (S12)`).*

![Deal overview and numbered strip](images/common-06-deal-overview.png)
*The deal overview. In the numbered strip at the top, 5 `Greenfield entry` is marked as a stage that is not used, because this is a Brown Field deal.*

### 6. Expand `Inputs and outputs` on each stage

On each stage screen, expand `Inputs and outputs` (what this stage receives and what it passes on). It describes what comes in from the previous stage and what moves on to the next.

### 7. Read the S4 `Decision` tab

1. In the numbered strip, select 4 `Entry mode decision`, and then open the `Decision` tab.
2. Read the `Decision recorded` badge and `Decision history (1)` at the bottom.
3. **Do not select any button.** `Save` and `Decision` both leave a record, and a `Decision` cannot be undone.

## Check the result

| Change you see on screen | Where you see it |
|---|---|
| Your current location | The path above the screen title (for example, `Deal board › S1-S12 데모 Brownfield 기회 › S4 Entry mode decision`) |
| Review approach | `Three-stage review` on the stage screen. Three zones appear: `Verified`, `Could not verify`, and `Judgement needed`, and there is no "passed" stamp. This approach is explained in [02-roles-and-permissions](02-roles-and-permissions.md) |
| Stages not used | Stages that are not used, such as 5 `Greenfield entry` in the numbered strip, are distinguished by a badge (which badge appears may differ by deal) |

## Common mistakes

| Misconception | Correct reading |
|---|---|
| Trying `Save` or `Decision` on the demo deal | A record is left, and a `Decision` is an immutable record |
| Selecting a board card and getting lost because a business case analysis screen opens instead of the S1–S4 screens | A card goes to the Project screen (S8 and later). Open S1–S4 with the method in step 5 above |
| Trying to reuse the temporary password as the new password | This is not allowed |

## Check yourself

In the deal overview of `S1-S12 데모 Brownfield 기회`, find the `Attractiveness` and `Synergy` values and the names of the three gates passed so far, and say them aloud (read-only).

## Wrap-up

What this walkthrough confirmed:

- [ ] I read the sign-in and first-time password change screens.
- [ ] I checked the four steps (S1–S4) of the getting-started guide.
- [ ] I read the stage ranges and deal card badges on the board.
- [ ] I read the numbered strip and `Key facts` in the deal overview.
- [ ] I understand that the S4 `Decision` tab creates an immutable record.

Continue reading: who can do what is in [02-roles-and-permissions](02-roles-and-permissions.md); stage-by-stage guidance starts at [20-common-s1-market-analysis](20-common-s1-market-analysis.md); the full screen layout is in [12-common-screen-tour](12-common-screen-tour.md); and the path for your role is in [04-role-quickstart](04-role-quickstart.md).

Previous: [Home](Home.md) | Next: [02-roles-and-permissions](02-roles-and-permissions.md)
