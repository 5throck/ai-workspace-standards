---
id: 12-common-screen-tour
lang: en
counterpart: 12-common-screen-tour
doc_type: reference
tracks:
- greenfield
- brownfield
personas:
- P1
- P2
- P3
- P4
- P5
route: /, /deals, /inbox, /settings, /glossary
source_verified_on: '2026-11-27'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: b056badd86d420598c1c8e84889fb0825004304e1438e3fcd217c307ab1dcc02
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Common screen tour: board, decision inbox, settings, glossary

**Purpose:** See, on one page, what the screens you use at every stage look like and what they are for.

**Who and when:** All users, right after login and whenever you get lost.

**Prerequisites:** Logged in.

> [!NOTE]
> Every screenshot on this page was taken with **demo data** (practice data created separately). Deal names, numbers, and user names may differ from what you see on your screen. For login, the first password change, and the getting-started guide, follow [01-getting-started](01-getting-started.md).

## What every screen has

| Location | Name | What it does |
|---|---|---|
| Left menu `Work` | `Pending decisions`, `Deal board`, `Archives` | What you need to decide, all deals in progress, finished deals |
| Left menu `Analysis & reference` | `Benchmarks`, `Document hub`, `Glossary`, `R&BD strategy` | Reference material |
| Left menu `Settings` | `Connected apps` | AI app and token connections |
| Top right | `Display language`, `Dark mode`, `Notifications 0`, `Change password`, `Sign out` | Screen language, screen color, notifications, your account |
| Bottom-left text | "This is a decision-support tool. Gate approvals and investment decisions are recorded by people." | The promise of this system |

`Display language` has two word buttons side by side, `한국어` and `English`, and only the language you are currently using appears pressed. If you press the other one, the screen is redrawn in the chosen language with the address and screen position unchanged. The chosen language is saved in your browser and kept the next time you connect. Date, number, and amount formats on screen also follow the conventions of the chosen language. Text that has not been translated yet appears in Korean.

When you go into a deal, `Current deal overview` is added to the left menu and a stage-number strip appears at the top.

## 1. Read the deal board

1. After login, the `Deal board` (`/`) opens as the first screen. For the operator (`admin`), the admin console `System dashboard` (`/admin`) opens first ([70-admin-screen-guide](70-admin-screen-guide.md)). You can return at any time with the left menu item `Deal board`.
2. In the `Shortcuts` row, go to `Project list`, `Portfolio overview`, `Group/affiliate profiles`, `Company search`, `Agent team queries`, and `Getting-started guide`.
3. Narrow the list with `Filters` (`All`, `Green Field`, `Brown Field`, `HOLD`, `Paused`) and the search box `deal name or number`.
4. Read each card's current stage and track in the four stage-range boxes (`Discovery & assessment (S1–S3)`, `Strategy decision (S4–S7)`, `Business case & DD (S8–S10)`, `Review & post-management (S11–S12)`).
5. Press **+ Start new review (from market analysis)** or **Start with a known target** only when you are starting something new. Because a deal is created, do not press them during a tour.

![Deal board](images/common-04-home.png)
*Deal board. `/` and `/deals` are the same screen (for the operator, `/` opens as the system dashboard).*

## 2. Read the deal overview and number strip

1. Press a deal name to open `Current deal overview`. From the left, there are `Current stage` (what it receives and hands off), `Next action`, `Completion criteria`, and on the right `Key facts`.
2. Press numbers 1–12 in the number strip to move between stages. The green mark next to a stage name means the stage is finished; stages that are not used show a separate mark. The large title of a stage screen is always the same official stage name as the number strip (for example, `S10 Investment structure design`), and this screen's own name is in the subtitle below it. For the rest of the header order, see `Read the screen header` in [60-project-screen-guide](60-project-screen-guide.md). Opening S8–S12 from a deal address redirects you to the Project screen.
3. The blue button on the `Next action` card (for example, **Open feasibility analysis (FS) decision →**) goes to the next gate decision screen. On this screen you only read. If an Entity or Group Investment Committee GO is waiting for a second review, the same card shows `Waiting for a second reviewer` and an `Open second review` button ([33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md)).

![Deal overview and number strip](images/common-06-deal-overview.png)
*Deal overview (Brown Field demo). 5 `Greenfield entry` is a stage that is not used because this deal is Brown Field.*

## 3. Read the project stage strip (process)

1. Under the number strip on the Project screen, open `Process` from `More` (it is the item attached to S12's `More`). The screen that opens is titled `Process status`.
2. Two groups appear, `Project stages` (S1–S12) and `Opportunity stages`, and each stage carries `Complete` or `Not applicable` and a `Gate …` mark for gates already passed.

![Project stage strip](images/common-12-stage-rail.png)
*Process status. The current position is shown at the top, such as `Track: Brown Field (M&A) · M&A · Current — · Next —`.*

## 4. Read the project list

1. Open `Project list` (`/projects`) from the board's `Shortcuts`.
2. There are six columns: `Project no.`, `Project name`, `Track`, `Data status`, `Created`, and `Shortcuts`. `Project name` is itself the link, so there is no `Opportunity` column.
3. Use `Business case (S8)`, `Due diligence (S9)`, `Investment committee (S11)`, and `Post-investment (S12)` under `Shortcuts` to go straight to stage screens. **Close…** and **Delete** in the same cell cannot be undone, so do not press them while touring.

![Project list](images/common-13-projects.png)
*Project list. The demo has one Green Field and one Brown Field.*

## 5. Use the decision inbox

This screen gathers the items you need to decide in one place.

1. Open `Pending decisions` (`/inbox`) in the left menu.
2. Pick a type with the chips at the top (`All`, `Gate decision proposal`, `Decision proposal`, `Gate HOLD`, `Closure/transition precondition`, `Notifications`) and pick a deal with the `Review/deal` list.
3. Press an item to go to its screen. This screen is view-only; decisions are recorded only on each item's human-only screen.
4. If it is empty, you see "No decisions are waiting. There is nothing to handle right now."

![Decision inbox](images/common-07-inbox.png)
*Decision inbox. The demo has no waiting items.*

### Screen where a person confirms an AI proposal

A person views a decision proposal created by an agent (AI) on the `/proposals/{id}/confirm` screen. This screen shows one of these states: `Awaiting confirmation`, `Confirmed`, `Rejected`, `Expired` (confirmation deadline 72 hours), or `Superseded`, and at the bottom there are **Confirm decision** and **Reject**. When you confirm, the decision is recorded under your own account, the one currently logged in. An agent can only propose a decision.

> [!NOTE]
> The demo has no open proposals, so there is no screenshot of this screen. The screen cannot be opened without creating a proposal.

## 6. Settings and connected apps

1. Open `Connected apps` in the left menu (`/settings` redirects straight to this screen).
2. **Connect an app** at the top and the guide: hosted AI apps such as Claude.ai and ChatGPT connect using the connector address shown in the guide. If there are no connected apps, "No connected apps." appears.
3. `Personal API tokens` are used only when you connect an MCP server or script on your own computer to your account. Enter `Label (required)`, choose `Scopes` (`Read-only` or `Read·write`) and `Expires in` (default `30 days`), and then press **Issue token**. In the window that appears after you issue a token, `Copy config example` copies a config example. This example is a configuration that runs the MCP server with the `bunx @co-newbiz/co-newbiz-mcp` command, without downloading a repository. The package is downloaded anonymously from npmjs, so you only need bun installed, and no install token or `.npmrc` is required (the token you issue here is not a value for downloading the package; it authenticates API calls). Do not paste a personal token into a hosted AI app.
4. Tokens can be issued and revoked only on the logged-in web screen. A token or an agent cannot create or revoke tokens.
5. If the operator stops an app's connection, your connection is also revoked immediately and the app disappears from the list. If you try to connect that app again, the notice `This app's connection is stopped` appears and it does not connect, so contact the operator. Even if the operator lifts the stop, the connection does not come back automatically, so you must connect again.

![Settings (connected apps)](images/common-09-settings.png)
*`/settings` redirects straight to the `Connected apps` screen.*

![Connected apps](images/common-10-connected-apps.png)
*Connected apps and personal API tokens. `Read-only` is the default scope.*

### How to connect ChatGPT and Claude.ai (verified in practice)

For a hosted AI app, enter the connector address from `Connect an app` above (`https://dev-newbiz.example.org/api/mcp`) on that app's screen for adding a custom connector (MCP). When the connection is complete, the app name, status (`Unverified`), scope (`read write propose`), and last use appear in this screen's list, and you can disconnect at any time with Revoke in the list. The app works only within your account's permissions, and an app cannot record gate approvals or investment decisions.

**ChatGPT (web):**

1. Open Settings → `Plugins` → **Add** → `Add custom MCP server`. For `Name`, enter a display name such as `co-newbiz`; for `Server URL`, enter the connector address; and leave `Authentication` as `OAuth`.
2. Check `I understand and want to continue` and press **Create as a plugin**. If all goes well, the connection finishes here. If dynamic registration is rejected ("Some app settings were rejected"), work around it with a custom OAuth client by following `AI app won't connect` in [81-troubleshooting](81-troubleshooting.md).
3. On the connector screen you created, press **Connect** → `Continue to co-newbiz` to open the co-newbiz login screen. Log in and press **Allow** on the permission confirmation screen, and the app appears in the list.
4. Choose `co-newbiz` from the `+` menu in the chat input box to use it in that conversation. There is no separate Deep Research switch in settings; connected apps are used in both conversations and Deep Research.

**Claude.ai (web):**

1. Open the `Plugins` screen → **Add** → `Add custom connector`. For `Name`, enter a display name; for `MCP server URL`, enter the connector address; and press **Continue**.
2. Set authentication to `Log in now` and the OAuth client to `Register automatically` (DCR), and press **Add**. Dynamic registration works normally in Claude.ai, so no extra setup is needed.
3. You are done when the plugin details show `Connected`. If it asks you to log in or allow access when using a tool, approve it directly on that screen.

## 7. Find unfamiliar terms in the glossary

1. Open `Glossary` (`/glossary`) in the left menu.
2. Type into the search box at the top, `Search terms, English names, categories`, and the list narrows. A count such as `70 total` appears at the top.
3. Press a card (for example, `Investing entity`, `Established entity form`, `Entity Investment Committee`) to open a detailed explanation on the right. Before an explanation opens, you see "Click a card to show its details."
4. The terms used in this guide are also collected in [03-glossary-links](03-glossary-links.md).

![Glossary lookup](images/common-11-glossary.png)
*Glossary. Each card shows the Korean name, English name, category (`Business`), and a one-line meaning.*

## Common mistakes

| Misunderstanding | Correct reading |
|---|---|
| Pressing a board card and expecting the S1–S4 screens | A promoted project card goes to the Project screen (S8 and later). Use the the step 5 method in [01-getting-started](01-getting-started.md) |
| Trying to record a decision in the decision inbox | The inbox is view-only |
| Looking for more settings under `/settings` | For now, `Connected apps` is the only settings screen |
| Pasting a personal API token into a hosted AI app | A personal token is for an MCP server or script on your own computer |

## Check yourself

Open `Pending decisions`, name the six chips, and find `Investing entity` in `Glossary` and read its meaning (read-only).

Previous: [04-role-quickstart](04-role-quickstart.md) | Next: [20-common-s1-market-analysis](20-common-s1-market-analysis.md)
