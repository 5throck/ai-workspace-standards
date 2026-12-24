---
id: 22-common-s3-synergy-strategic-fit
lang: en
counterpart: 22-common-s3-synergy-strategic-fit
doc_type: how-to
stage: S3
tracks:
- greenfield
- brownfield
personas:
- P1
- P2
route: /deals/{id}/s3
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 3ba326e35bf17b095adb7fad37899da4ac44f1f75ce585bbf61983c1273c9f6d
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Evaluate synergy and strategic fit

**Purpose:** Connect our group and affiliate profile with the S1 and S2 results to derive synergy areas and build the evidence for deciding whether we should pursue this business.

**Who and when:** The analyst evaluates and the project lead confirms. After S2 has screened the opportunity.

**Prerequisites:** ① Previous stage: the opportunity was screened in S2. ② Required permissions: analyst (evaluate), project lead (confirm). ③ What to have ready: our company information in `Group/affiliate profile` (`/our-company`), and the demo item `S1-S12 데모 Brownfield 기회`.

> [!NOTE]
> **Track:** Green Field and Brown Field use the same screen. The result (the `synergy_score` recommendation) becomes an evidence signal for the S4 recommendation.

> [!NOTE]
> The screen images on this page are **demo data**. In the demo, one synergy analysis is linked to this deal, so the screen shows filled-in values such as `synergy Confirmed 88`. Our company profile (group) is empty.

## Why this stage

S3 answers the third question, "Should we do this?" It works like a jigsaw puzzle: you match the pieces the market demands (the S1 and S2 results) with the pieces we hold (the group and affiliate profile). You cannot start the analysis without a profile, so this stage opens right after S2, together with the profile check. The synergy value is first recorded as a recommendation, and it shows as `Confirmed` in S2 and S4 only after the project lead confirms it. This boundary between recommendation and confirmation keeps AI values and human judgement from mixing on screen. The steps below cover the flow from checking the profile to confirmation.

| Input | Source |
|---|---|
| Candidate opportunities | S2 opportunity funnel |
| Our company profile | `Group/affiliate profile` (`/our-company`) |

![S3 synergy analysis screen](images/s3-01-synergy-list.png)
*The S3 screen. A synergy analysis linked to the demo item is open, showing the `synergy Confirmed 88` chip and the stage summary (`Linked synergy`, `Priority synergy`, `Required capabilities`, `Synergy score` `88 points · Confirmed`).*

> [!NOTE]
> Human-confirmation checks in the `Three-stage review` are saved the moment you click them. A checked item gets a `Confirmation saved · confirmed by · date` chip, and items in the `Could not verify` zone can be checked the same way. When every item is confirmed, the `✓ All human confirmations complete` banner appears.

## Steps

1. Click `3 Synergy and strategic fit` in the numbered strip (question: "Should we do this?").
2. First click `Group/affiliate profile` at the top and check whether a profile for our company (a specific affiliate or the whole group) exists. The screen title is `Group/affiliate analysis`. If it is empty, "No groups are registered." appears; start with **+ Register group**.
3. In the `Synergy analysis list`, click `This deal only` and `All` to change the scope. If no analysis is linked to this deal, "No synergy analysis is linked to this deal." appears.
4. To start an analysis, click **Start analysis for this deal** (or `+ New analysis`, `New synergy evaluation input`). You choose the analysis target yourself on the next screen; nothing is submitted automatically.
5. Open a completed analysis and read the priority synergy areas and the evidence. When you link an opportunity and complete the analysis, a `synergy_score` recommendation is recorded on that opportunity.
6. A person confirms the synergy value. It shows as `Confirmed` in S2 and S4 only after the project lead confirms it.
7. To move the opportunity to `Shortlisted`, confirm the synergy score on the `Decision-making` tab, write the rationale, and click **Select this opportunity**. This button requires analyst permission, and the opportunity must already be in `Assessed` status in S2. Confirming the score alone does not change the opportunity to `Shortlisted`.
8. On the score breakdown tab, read the `Required capability coverage` factor. This factor is calculated when the analysis runs. If the required capabilities were judged after the analysis, the factor is not reflected, so a notice appears with a **Recalculate with the current framework** button. Clicking it adds a new version, and if the score changes, any confirmation a person already made becomes invalid and must be redone.

![Our company (subsidiary) profile](images/s3-02-our-company.png)
*`Group/affiliate profile`. The demo has no registered group, so only `+ Register group` appears.*

## Three roles share the synergy analysis

Three different agents take part in producing a single synergy value. The work is split so that whoever wrote a value does not verify it.

| Role | Agent | What it does |
|---|---|---|
| Find | `market-intelligence-agent` | Finds where the synergy lies. It checks which affiliates it connects to and confirms value chain linkage along the upstream and downstream customer, supply chain, sales channel, and technology axes. |
| Quantify | `financial-analyst` | Calculates the revenue and cost amounts for each synergy line found and bundles them into the assumption list. |
| Challenge | `risk-officer` | Separately checks whether the assumptions are too optimistic and whether they stray from the base values of comparable cases. It does not write assumptions or set the score. |

- These three produce agent drafts and checks. Confirming the synergy score is done by the project lead, as in step 6 above.
- You can read who did what in `Agent run history` on the project screen ([60-project-screen-guide](60-project-screen-guide.md)), under `Activity` and `Actor`.
- A review within the same discipline counts only as a first review. The second review of synergy is done by `industry-lead`, the industry owner from a different discipline.

### The track owner manages the required capability list

To finish S3, there must be at least one `Required capability list` with sources recorded. There is one list per opportunity, and the Green Field owner agent (`greenfield-agent`) and the Brown Field owner agent (`brownfield-agent`) manage it. Green Field reuses this list in S5; Brown Field reuses it when scoping target candidates in S6 and again in S9. On screen, you read it under `Required capability level` on the S4 `Evaluation evidence` tab ([23-common-s4-entry-route-decision](23-common-s4-entry-route-decision.md)). If the list is empty, `Required capability list (with sources)` remains under `What remains at this stage`.

## Check the result

| Change left on screen | Where you see it |
|---|---|
| The `Synergy` column in the S2 table | A recommendation (unconfirmed) or a confirmed value appears |
| The S4 recommendation signals | It is quoted in the signals of the `Route recommendation` card, for example "synergy Confirmed 88" |

## Common mistakes

| Misconception | Correct reading |
|---|---|
| Starting an analysis without a profile | Fill in the `Group/affiliate profile` first |
| Mistaking the list you see under `All` for this deal's analyses | Switch to `This deal only` to check |
| Reading a synergy recommendation as a confirmed value | Only the `Confirmed` label marks a confirmed value |
| Assuming the agent that found the synergy also set the score | Finding, quantifying, and challenging are separate, and a person confirms |
| Assuming the opportunity became `Shortlisted` because you confirmed the score | Confirmation and selection are separate. The opportunity becomes `Shortlisted` only when you click **Select this opportunity** |

## Known discrepancies

In the demo item's S3 list, the synergy analysis linked to this deal is shown, and its value connects to the synergy `88` (Confirmed) in S2 and S4. In an earlier demo the list said "No synergy analysis is linked to this deal", so you could not tell from the screen whether the value came from an S3 analysis or from direct input (defect record D-15). `synergy_score` on this page is on-screen text that stays in English.

## Check yourself

In S3 of `S1-S12 데모 Brownfield 기회`, switch between `This deal only` and `All` and check how the number of list entries changes.

## Key takeaways

- S3 answers "Should we do this?", and you cannot start the analysis without a profile.
- The synergy value is recorded as a recommendation and shows as `Confirmed` only after the project lead confirms it.
- The result appears in the `Synergy` column of the S2 table and in the signals of the S4 `Route recommendation` card.
- Human-confirmation checks in the `Three-stage review` are saved the moment you click them.
- After confirming the score, you must click **Select this opportunity** for the opportunity to become `Shortlisted` and move on to S4.
- `market-intelligence-agent` finds the synergy, `financial-analyst` quantifies it, and `risk-officer` challenges it. The track owner manages the required capability list.

Previous: [21-common-s2-opportunity-discovery](21-common-s2-opportunity-discovery.md) | Next: [23-common-s4-entry-route-decision](23-common-s4-entry-route-decision.md)
