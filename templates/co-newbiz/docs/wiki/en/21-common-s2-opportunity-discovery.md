---
id: 21-common-s2-opportunity-discovery
lang: en
counterpart: 21-common-s2-opportunity-discovery
doc_type: how-to
stage: S2
tracks:
- greenfield
- brownfield
personas:
- P1
route: /deals/{id}/s2
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 4d07e5ced40aaacb0351d9086f8796a6bf6646c07ff1d8afed81028fcfbb1eb5
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Discover opportunities and assess attractiveness

**Purpose:** Find business opportunities in the industries analyzed in S1, register them, and assess their attractiveness.

**Who and when:** Analyst. An S1 report must exist for an opportunity to link to an industry.

**Prerequisites:** ① Preceding stage: the report from S1 market analysis. ② Required permission: project member or above. ③ What to prepare: the demo deal `S1-S12 데모 Brownfield 기회`.

> [!NOTE]
> **Track:** Green Field and Brown Field use the same screen.

> [!NOTE]
> The screen images on this page use **demo data**. Opportunity names and scores differ from your own data.

## Why this stage

S2 answers the second question, "What will we do?" On the map that S1 drew, you pin the places worth going and score them. The screen name `Opportunity funnel` gives the metaphor directly: you narrow widely gathered opportunities down through `Discovered` → `Assessed` → `Shortlisted` → `Excluded`. Because an opportunity needs the S1 output to link to an industry, this stage comes right after S1. The `Proposed`, `Recommended (unconfirmed)`, and `Confirmed` markers under `Attractiveness` and `Synergy` show the boundary between AI values and human values, and only `Confirmed` is a value a person has confirmed. The opportunities and scores created here become the targets of the S3 synergy assessment and the signal for the `Route recommendation` card in S4.

| Marker | How to read it |
|---|---|
| `Proposed` | A proposed value that is not yet confirmed |
| `Recommended (unconfirmed)` | Only a recommendation, before a person confirms it |
| `Confirmed` | A value a person has confirmed |

![S2 opportunity funnel](images/s2-01-funnel.png)
*The S2 opportunity discovery screen. At the top are the `Three-stage review`, five funnel count boxes, and the analyzed industries; below them is the `Opportunity funnel` table.*

## Steps

1. In the numbered strip, click `2 Opportunity discovery` (question: "What will we do?"). If you arrive at the address `/opportunities` without opening an deal, the `Review / select agenda` card appears first. The button at the upper right is `Register a new opportunity`.
2. At the top, in the `Three-stage review`, first read the counts for `Verified`, `Could not verify`, and `Judgement needed`. Use `Expand` to open the detail.
3. Look at the current distribution in the funnel counts `All`, `Discovered`, `Assessed`, `Shortlisted`, and `Excluded`.
4. Choose an industry in `Analyzed industries — pick one to discover opportunities`. For each industry, the CAGR and the `Gap` versus the S1 external forecast are shown.
5. In the `Opportunity funnel` table, choose an industry filter (an industry name other than `All industries`) and sort by `By attractiveness` or `Most recently registered`.
6. Read the table columns. `Status` is `Discovered`, `Assessed`, `Shortlisted`, or `Excluded`, and the `Proposed`, `Recommended (unconfirmed)`, and `Confirmed` markers appear under `Attractiveness` and `Synergy`. Only `Confirmed` is a value a person has confirmed.
7. Register a new opportunity by clicking `+ Register opportunity` or `Register opportunity directly` at the bottom.
8. Click **Assess attractiveness** on an opportunity row to open the opportunity detail screen and enter the scores. The only way an opportunity moves from `Discovered` to `Assessed` is the attractiveness assessment on this detail screen. The list has no shortcut button that changes the status. Entering factors and the `Business model review` are also done on the detail screen. **Delete** cannot be undone, and an opportunity that has been promoted to a project is not deleted.
9. To hand the deal on, click **Proceed to S3** on the row of an opportunity whose assessment is finished (there is also `To S3: <agenda name>` at the top of the screen). Changing the status to `Shortlisted` is done not in S2 but in the `Decision-making` tab of S3 ([22-common-s3-synergy-strategic-fit](22-common-s3-synergy-strategic-fit.md)).

> [!NOTE]
> **Regions and countries from the linked S1 (implemented).** The regions in the target scope are based on the regional axis adopted by the linked S1 version, and only countries with country data stored in that version appear as choices. Each country value is shown together with whether it is a value the source stated or one we derived, plus the source and year. If there is no stored country data, no country choices appear, and region-level behavior stays as before. Basis: ADR-0217; design `docs/designs/2026-12-14-s1-single-source-pinning-design.md`.

> [!NOTE]
> **S1 baseline status (implemented).** The one S1 version pinned to an opportunity is the canonical baseline for S2 through S8. Even when a new S1 version is completed, it does not move over automatically if an entry market, route decision, target, gate decision, or feasibility case already exists. The `S1 baseline status` banner on the opportunity, entry market, gate, and feasibility screens shows the pinned version (`Based on S1 vN`), the impact difference from the latest completed version, and whether the entry-market derivation needs reconfirmation. Older deliverables with no recorded baseline are shown as `S1 baseline not recorded (legacy)` and are not filled in automatically. Basis: ADR-0220; design `docs/designs/2026-12-15-s2-s1-version-linkage-design.md`.

### Read the opportunity detail

Click an opportunity name to open the opportunity detail (`/opportunities/{id}`).

1. Read `Attractiveness 82 / 100` and `Synergy 88 Confirmed` (human-confirmed) at the top. In the box below the numbers are the `screening recommendation` and rationale from `S3 Synergy and strategic fit`. **Go to the S3 tab →** takes you to the S3 screen.
2. In the `Opportunity & risk factors` tab, read the `Opportunity factors` and `Risk factors`. If it is empty, click **Auto-derive factors** (AI creates a draft), or choose a type, write it in the `Add factor` box, and click **Add**.
3. In the `Business model review` tab, create and read a business-model draft.
4. Return with **← Back to S2 list** at the top.

![Opportunity list](images/s2-02-opportunity-list.png)
*The agenda selection screen you see when you arrive at the address `/opportunities`.*

![Opportunity detail and factors](images/s2-03-opportunity-detail.png)
*Opportunity detail. Opportunity and risk factors are still 0, so "Auto-derive or register manually." appears.*

## Check the result

| Change left on screen | Where you see it |
|---|---|
| Attractiveness | When the assessment finishes, a number fills `Attractiveness` and the status changes |
| Synergy confirmed marker | The `Synergy` value is shown as `Confirmed` only after a person confirms it in S3 |

## Common mistakes

| Misunderstanding | Correct reading |
|---|---|
| Running the assessment on an opportunity whose `S1 analyzed-industry link` is `Not linked`, without choosing an industry | Link an industry first |
| Reading `Recommended (unconfirmed)` as a confirmed value | The only confirmed value is the one with the `Confirmed` marker |
| Clicking `Delete` while just browsing | Do not click it |
| Thinking that clicking **Assess attractiveness** in the list immediately runs the AI assessment | This button navigates to the detail screen |
| Trying to change an opportunity to `Shortlisted` from the S2 list | S2 goes only as far as `Assessed`. `Shortlisted` is set with **Select this opportunity** in the S3 `Decision-making` tab |

## Check yourself

In the S2 table of `S1-S12 데모 Brownfield 기회`, read the `Attractiveness` and `Synergy` values (the demo shows 82 and 88).

## Key takeaways

- S2 answers "What will we do?", and an opportunity needs the S1 output to link to an industry.
- The `Opportunity funnel` narrows opportunities through Discovered → Assessed → Shortlisted → Excluded.
- Only values with the `Confirmed` marker are values a person has confirmed.
- While browsing, do not click `Delete`. An opportunity promoted to a project is not deleted.

Previous: [20-common-s1-market-analysis](20-common-s1-market-analysis.md) | Next: [22-common-s3-synergy-strategic-fit](22-common-s3-synergy-strategic-fit.md)
