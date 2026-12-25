---
id: 80-faq
lang: en
counterpart: 80-faq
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
source_verified_on: '2026-11-19'
verified_on: '2026-12-22'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 93e3af921ea12f63aba192dca26508981443878c1043fa3af489362a7d4a2a82
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Frequently asked questions

**Purpose:** Short answers to questions first-time users often ask. If a screen is blocking you, look up the symptom in [81-troubleshooting](81-troubleshooting.md).

## Find questions by topic

| Topic | Questions covered |
|---|---|
| Getting started and finding your way | Where to start, the difference between Green Field and Brown Field, how board cards relate to stage screens |
| Roles of people and AI | The boundary between AI proposals and human decisions, how to read `Three-stage review`, the cap on the Overall Grade |
| Screens and data | Demo data, what is recorded when you only read, `N/A` and `Insufficient evidence`, English labels, currency units |
| Due diligence and investment committee | Due diligence scope, committee order, committee meetings (`Interactive`) and minutes, the difference between permits and certifications, limits on how the outputs may be used |
| Accounts | Account issuance, passwords, personal API tokens |

## Getting started and finding your way

**Q. Where do I start?**
Follow [01-getting-started](01-getting-started.md) once, and pick the path for your role in [04-role-quickstart](04-role-quickstart.md).

**Q. What is the difference between Green Field and Brown Field?**
Green Field enters by building something new with our own capabilities (S5). Brown Field enters by combining with an existing company or assets (S6–S7). Brown Field is not necessarily M&A; you choose routes such as a joint venture or a strategic investment separately. The comparison table is in [Home](Home.md).

**Q. I pressed a board card and the business case analysis opened instead of S1–S4.**
A board card goes to the promoted Project screen (S8 and later). Open S1–S4 with `View opportunity` below the card ([01-getting-started](01-getting-started.md)).

**Q. There are two screens that do the same job (`/market` and `/deals/{id}/s1`).**
The screens where you pick a deal (`/market`, `/opportunities`, and so on) and the stage screens inside a deal do the same job. After you pick a deal, just move around with the number strip.

## Roles of people and AI

**Q. Can I just follow the AI's recommended grade or `Recommended: Brownfield`?**
It is only a proposal. Read the rationale, then decide and record it as a person. The screen also says "The final decision is recorded by a person."

**Q. Do I have to confirm a candidate's AI evaluation result before it counts toward the score?**
No. The S6 candidate evaluation (financial: DART-based rules; technical: LLM proposals citing filings) feeds directly into item verdicts with no confirmation step, and each item carries a source badge (`Person`, `Rule`, `AI`). A person reviews item by item, and only a person presses **Review Completion** for a candidate ([50-brownfield-s6-target-sourcing](50-brownfield-s6-target-sourcing.md)).

**Q. Why does it say waiting instead of starting the evaluation right away?**
Because each S6 AI evaluation goes into a queue one candidate at a time, and three are processed at once. Even when other evaluations are running, a start is not rejected, and the remaining ones wait as `Waiting`. An `AI evaluation` for a single candidate runs ahead of the whole set of queued evaluations. If you do not want to wait, you can remove it with `Cancel waiting` on the row ([50-brownfield-s6-target-sourcing](50-brownfield-s6-target-sourcing.md)).

**Q. Why do only people record gate approvals, completions, and resumptions?**
Because accountability has to stay with a person, and when AI reviews AI they share the same blind spots. Agents and tokens are rejected by the server ([81-troubleshooting](81-troubleshooting.md)).

**Q. Why does `Three-stage review` have no "Passed" mark?**
Because it is shown divided into `Verified`, `Could not verify`, and `Judgement needed`. It shows even what the AI could not verify, so that silence is not read as approval.

**Q. Why does the Overall Grade never come out Green?**
Data confidence sets the cap. For example, if confidence is B, the Overall Grade is at most Amber. If all six dimensions are not evaluated, an Overall Grade cannot be produced at all.

## Screens and data

**Q. The names and numbers in the screenshots differ from my screen.**
All screenshots in this guide were taken with demo data. Screen text and button names are the same; the values differ.

**Q. If I only want to read, can I accidentally leave a record?**
Do not press buttons that leave a record, such as `Save`, `Decision`, `Delete`, `Re-analyze`, and `Create link`, while you are only reading. In a tour, read the screen and skip the button steps like these. Note, however, that opening a stage screen can leave a `Three-stage review` record on the server.

**Q. Are `N/A`, `—`, and `Insufficient evidence` errors?**
Usually they mean the data is not there yet. Entering or syncing the relevant data fills them in.

**Q. English is mixed into the screen (`Business Case`, `base`, `p50`, and so on).**
This is a known screen label. This guide follows the on-screen text as it is ([03-glossary-links](03-glossary-links.md)).

**Q. Currency units look different from screen to screen.**
Units differ by screen: industry market size (S1) is in dollars, business cases (S8–S11) are in millions of won, and backtests are in 100 million won. Check the unit before comparing numbers (see the defect record).

## Due diligence and investment committee

**Q. Do I have to do due diligence on every target?**
The required scope is the selected target. Due diligence on the other shortlisted targets is optional.

**Q. What is the order between the Entity Investment Committee and the Group Investment Committee?**
The Entity review comes first, and the Group review comes after. The Group review requires Entity review approval.

**Q. How does a committee meeting run? Is it a meeting where people gather?**
No. It is a meeting that AI members hold interactively. The chair picks 3–5 members for each deal along with reasons, and the members call each other by display name (such as `Legal seat`) as they ask, answer, and rebut. When an deal ends, the chair presents a consensus draft, and only the members who took part in that item vote. In a meeting with people (`Human input per round`), a `Your turn` mark appears at a person's turn. The decision is made by a person. How the meeting proceeds and how to read the minutes are covered in [23-common-s4-entry-route-decision](23-common-s4-entry-route-decision.md).

**Q. Where do I see meeting progress? Can I close the meeting window?**
When you convene a meeting, a one-line status appears on screen (deal number, the member speaking, number of statements, elapsed time). To read earlier statements, press **View meeting** to open the meeting window. The meeting continues even if you close the window.

**Q. In the minutes, did a member marked `Not participating` vote in favor?**
No. That member was not picked by the chair for that deal. They are not counted as in favor in the vote, because silence is not read as agreement.

**Q. I see old minutes that are not interactive.**
Meetings held before interactive became the default stay in the old format. Rewriting position statements into dialogue would invent dialogue that never happened, so they are not rewritten. If a history row has the `Interactive` mark, it is the new method. New meetings are interactive by default, and the previous method opens only in an environment where the operator has set `CO_NEWBIZ_COMMITTEE_ENGINE=rounds`.

**Q. Why am I asked to write a reason for each item before recording a GO?**
A GO is a record that a person has read and takes responsibility for the Kill Criteria, Overall Grade, and unfinished required items at that point. When you read `State of this gate` and write a reason for each item that is flagged, that state and the reasons are saved together with the decision. HOLD and KILL do not need this confirmation. For the detailed flow, see [33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md).

**Q. What changes if I make a decision different from the AI recommendation?**
A field appears: `Why does your decision differ from the AI recommendation ({ai})?` If the GO differs from the AI recommendation, this field is required; for HOLD and KILL it is optional. The reason you write is kept in the decision history.

**Q. I recorded an Entity or Group Investment Committee GO, so why does it say it has no effect?**
A reviewer other than the person who recorded the GO must confirm it as `Second review of this GO` before it takes effect. Until then it shows `Waiting for a second reviewer`. The person who will confirm must get that committee's reviewer permission from an administrator ([70-admin-screen-guide](70-admin-screen-guide.md)).

**Q. By when must the discount rate be confirmed?**
Before recording the `FS` GO in S8, a person must confirm all of the `WACC application subject`, `WACC`, and `Hurdle IRR`. Until then the result carries a `Provisional discount rate` mark and S8 cannot be completed.

**Q. If there is borrowing in S10, what threshold must be cleared?**
The minimum Debt Service Coverage Ratio (DSCR) is calculated by applying the registered debt terms to the downside cash flows of the adopted S8 case, and must be at least 1.3x. Simulation results are not used.

**Q. How do permits and certifications differ?**
A permit lets you operate the business, and a certification lets you sell the product. The issuing bodies, procedures, and timelines differ, so they are managed separately.

**Q. Does the `NPV bottom 5%`–`NPV top 5%` width in the business case analysis (S8) cover all risks?**
No. It reflects only revenue-growth uncertainty, and capex, opex, and WACC are held constant. The text below the table tells you this.

**Q. What does Data Confidence U Grade mean in market analysis?**
It means the value chain was not recorded, so confidence cannot be verified. The Overall Grade rises only to Amber and cannot become Green. Grades that are already saved are not recalculated; the change applies from the next market-size analysis.

**Q. I opened S8–S12 from a deal address and it redirects to the Project screen.**
That is normal. The official screens for S8 through S12 are Project screens, so the addresses `/deals/{id}/s8` through `s12` are automatically redirected to the Project screen. If the deal has not been promoted to a project yet, a notice says promotion is required.

**Q. Can I use this system's results as-is as investment grounds or a legal opinion?**
No. They are decision-support material, not investment advice or a legal opinion. Legal and certification conclusions must be checked against the source text and with experts (lawyers, certification bodies).

## Accounts

**Q. I don't have an account.**
Self-service account sign-up is closed. There is no sign-up link on the login screen, and accounts are issued by an administrator. Ask the operator (`admin`) to issue an account.

**Q. Can I keep using the temporary password?**
No. When you first sign in, you must change it on the `Change password` screen to a new password (at least 8 characters).

**Q. What is the personal API token used for?**
It is used only when you connect an MCP server or script on your own computer to your account. Do not paste it into a hosted AI app ([12-common-screen-tour](12-common-screen-tour.md)).

**Q. How do I connect ChatGPT or Claude.ai to my account?**
A hosted AI app connects not with a personal token but with the **connector address** (`/api/mcp`) on the `Connected apps` screen. Enter the address on each app's screen for adding a custom connector (MCP), choose OAuth for authentication, and then allow access yourself on the co-newbiz login and Allow screens that the app opens. For the order of clicks in each app, see `How to connect ChatGPT and Claude.ai` in [12-common-screen-tour](12-common-screen-tour.md). A connected app works only within the `read write propose` scopes.

**Q. How do I disconnect an app I connected, or reduce its permissions?**
Disconnect it with Revoke in the `Connected apps` screen list. To use it again, reconnect and allow it from the app side. The scopes (`read write propose`) are exactly what the app requests and cannot be adjusted on the screen.

**Q. Adding a custom connector in ChatGPT keeps being rejected.**
Dynamic client registration (DCR) is blocked. See `AI app won't connect` in [81-troubleshooting](81-troubleshooting.md) for how to work around it with a custom OAuth client (entering the client_id directly).

Previous: [70-admin-screen-guide](70-admin-screen-guide.md) | Next: [81-troubleshooting](81-troubleshooting.md)
