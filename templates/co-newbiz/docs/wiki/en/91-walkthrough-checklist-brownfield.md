---
id: 91-walkthrough-checklist-brownfield
lang: en
counterpart: 91-walkthrough-checklist-brownfield
doc_type: tutorial
tracks:
- brownfield
personas:
- P2
- P1
- P3
source_verified_on: '2026-10-23'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 32f967ea5ffa9efc20b791726a6505c3fb24a55f962e6b37c3b0dad930ff9877
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Walkthrough checklist: the Brown Field journey from start to finish

**Purpose:** A human reviewer walks one Brown Field deal from S1 through S12 and confirms that the screens behave as the guide describes.

**Who and when:** Guide reviewers and first-time project leads. Check one box at a time.

**Prerequisites:** A login account, and either the demo item (`S1-S12 데모 Brownfield 기회` / project `DEMO-S1-S12`) or a new item for practice.

> [!NOTE]
> When you walk through the demo data, **read only**. Do any step that clicks a button or enters a value only on a new practice item. If you get stuck, write a "Blocked" note next to the box and see [81-troubleshooting](81-troubleshooting.md). If the guide and the screen differ, report the page name and the on-screen text.

## 0. Getting started ([01-getting-started](01-getting-started.md))

- [ ] I logged in and (if it was my first login) changed my password.
- [ ] On the review/agenda board, I clicked the `Brown Field` filter and confirmed that the Brown Field card (`DEMO-S1-S12`) appears.
- [ ] I opened the deal overview with `View opportunity` below the board card.

## 1. Common stages S1–S3

- [ ] S1 ([20-common-s1-market-analysis](20-common-s1-market-analysis.md)): I confirmed that the `Data confidence grade` and the `Chain grade` are different indicators.
- [ ] S2 ([21-common-s2-opportunity-discovery](21-common-s2-opportunity-discovery.md)): In the opportunity detail, I opened the `Opportunity & risk factors` and `Business model review` tabs.
- [ ] S3 ([22-common-s3-synergy-strategic-fit](22-common-s3-synergy-strategic-fit.md)): In the `Synergy analysis list`, I switched between `This deal only` and `All`.

## 2. The fork, S4 ([23-common-s4-entry-route-decision](23-common-s4-entry-route-decision.md))

- [ ] In the `Decision` tab, I confirmed that the `Track` is `Brownfield — combine with an existing company or assets` and that the `Route` (required) is filled in.
- [ ] I can explain that Brown Field is not the same thing as M&A.
- [ ] In the numbered strip, I confirmed that 5 `Self-entry` is shown as an unused stage.

## 3. Finding and choosing targets, S6–S7 ([50-brownfield-s6-target-sourcing](50-brownfield-s6-target-sourcing.md), [51-brownfield-s7-target-selection](51-brownfield-s7-target-selection.md))

- [ ] I read the candidate-pool criteria (`Evaluation target direction`) and the candidate list (`Full candidate list`).
- [ ] I confirmed that a person records the `Pre-FS` gate decision that closes S6, and that S7 stays locked until `GO` is recorded.
- [ ] I read the **AI evaluation**, **Item review**, **Compare versions**, and **Review completion** (formerly `Promote`) actions on the candidate row. I confirmed that AI evaluation results are applied immediately with a source badge (`Person`, `Rule`, `AI`) and no confirmation step, and that evaluations run through a per-candidate queue (`Waiting`) three at a time.
- [ ] I read the screening and the Final Candidate List.
- [ ] Under the Final Candidate List, in the `Entry form evaluation` tab, I confirmed the recording order: choose `Viability` first (`Not viable` takes only the rationale; `Viable` takes the form, intent, and rationale per form).
- [ ] In the same tab, I confirmed that **AI recommendation** (`Overall verdict` first) and **Fill into form** only fill in the form.
- [ ] I confirmed that a person (the lead) records the target selection.
- [ ] I confirmed that the `Target selection` gate decision appears in the deal overview.
- [ ] I confirmed that the approval record is in the `Decision — approval record` tab of S7, not S6.

## 4. Feasibility analysis, S8 ([30-common-s8-feasibility-analysis](30-common-s8-feasibility-analysis.md), [52-brownfield-s8-feasibility-analysis](52-brownfield-s8-feasibility-analysis.md))

- [ ] I confirmed that the top tabs are `Overview`, `Business goals`, `Technical feasibility`, `Financial feasibility`, `Target comparison and selection`, and `Decision`, and that `Target comparison and selection` is there.
- [ ] Under `Financial feasibility`, in the `Target company` sub-tab, I checked the `Linked target company` and the `Before sync` marker.
- [ ] In the `Scenario comparison` sub-tab, I read NPV and IRR and confirmed that a person makes the adoption with **Record decision (person)**.
- [ ] I confirmed that until the discount rate is confirmed it is a `Provisional discount rate` and the `FS` GO is blocked.

## 5. Due diligence, S9 ([31-common-s9-dd](31-common-s9-dd.md), [53-brownfield-s9-dd](53-brownfield-s9-dd.md))

- [ ] I confirmed that the `Due diligence target` row shows the selected target company and `S8 selected target · gate basis`.
- [ ] Of the nine area tabs, I opened `M&A six validations (Brown Field feasibility)` and `M&A special topics`.
- [ ] I opened the customer change-of-control clause, compensation equalization, and interview screens.
- [ ] In [53-brownfield-s9-dd](53-brownfield-s9-dd.md), I confirmed that all six required validations must be recorded, and that if even one is missing, the `DD` GO is blocked.

## 6. Deal structure, S10 ([32-common-s10-pre-ic](32-common-s10-pre-ic.md), [54-brownfield-s10-deal-structure](54-brownfield-s10-deal-structure.md))

- [ ] I confirmed that the large title is `S10 Investment structure design` and the subtitle is `Investing entity, four-axis review, funding`.
- [ ] In the `Investment structure hypothesis`, I read the `Investing entity`, the equity stake, the payment method, and `Four-axis review complete`.
- [ ] In the `Debt & borrowing` tab, I read the borrowing record (repayment method, collateral, repayment priority) and the `Covenant headroom`. I can explain that these values are based on the downside cash flow of the S8 case that was adopted, and that a minimum Debt Service Coverage Ratio (DSCR) of at least 1.3x is the criterion for completing S10.
- [ ] I found where the `Manage` column for editing and deleting borrowing is (read only; do not click).

## 7. Investment Committee and closing, S11 ([33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md), [55-brownfield-s11-closing](55-brownfield-s11-closing.md))

- [ ] I read the `IC materials` and the `Overall grade` (`AI recommendation (not an approval)`).
- [ ] I confirmed the Entity-then-Group order and the `Decision history`.
- [ ] I found the notice that the `Establishment execution, five steps` do not apply to an acquisition, and the `PMI kickoff` record.

## 8. Integration and post-investment management, S12 ([34-common-s12-post-management](34-common-s12-post-management.md), [56-brownfield-s12-integration-pmi](56-brownfield-s12-integration-pmi.md))

- [ ] I read `Key-talent retention` and `Synergy certification` in the `PMI` tab.
- [ ] I read the quarterly `Scorecard trend`.
- [ ] I confirmed that **Close project…** is recorded by a person after the prerequisites are checked.

## Wrap-up

- [ ] I compiled the page names and on-screen text for the boxes where I got stuck and reported them.
- [ ] I can answer the "Check yourself" question at the end of each guide page.
- [ ] If you walked both paths, apply the same order to a real deal review.
- [ ] If you get stuck, come back to [80-faq](80-faq.md) and [81-troubleshooting](81-troubleshooting.md).

To return to the start, open [Home](Home.md).

Previous: [90-walkthrough-checklist-greenfield](90-walkthrough-checklist-greenfield.md) | Next: [95-training-getting-started](95-training-getting-started.md)
