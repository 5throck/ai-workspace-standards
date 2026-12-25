---
id: 32-common-s10-pre-ic
lang: en
counterpart: 32-common-s10-pre-ic
doc_type: how-to
stage: S10
tracks:
- greenfield
- brownfield
personas:
- P2
- P1
route: /projects/{id}/deal-structure
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 1367938310e3a6ab72d74d9e4f28df61898c119836e17f83843c448e581018f8
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Investment structure design (S10): what to do before the investment committee

**Purpose:** Decide "In what vehicle, and with what funding, will we enter?" Review the investment structure hypothesis across four axes (tax structure, liability isolation, financial leverage, exit structure) and match the uses and sources in the financing plan. The result becomes the input to the S11 IC materials.

**Who and when:** The project lead records and the analyst assists. It comes after S9 (the `DD` Stage Gate) and before the investment review (S11).

**Prerequisites:** ① Previous stage and gate: the S9 due diligence verdict and the `DD` Stage Gate decision. ② Required permission: the project lead records the hypothesis; analysts assist with inputs. ③ What to have ready: the business case adopted in S8, the S9 due diligence findings, and the WACC and required rate of return.

> [!NOTE]
> **Track:** The screen name is the same, `Investment structure`, but what is being decided differs. Green Field covers what form the new entity will take (`Established entity form`), the execution baseline, and staged disbursement of the investment. Brown Field covers the vehicle (`Investing entity`) and terms for the transaction. For track-specific procedures, see [43-greenfield-s10-execution-baseline](43-greenfield-s10-execution-baseline.md) and [54-brownfield-s10-deal-structure](54-brownfield-s10-deal-structure.md).

> [!NOTE]
> The screenshots on this page are **demo data**. Structure names and wording differ from your own data.

## Why this stage

S10 takes the S9 due diligence verdict and answers the question "In what vehicle, and with what funding, will we enter?" Only after facts and risks are confirmed can you decide the vehicle that will hold the transaction (the Investment Vehicle or the Establishment Entity Form) and the funding design. The four-axis review is recorded together with its supporting evidence, and `Four-axis review complete` is a record that is never reversed. The financing plan meets its completion requirement only when the total of sources matches the total of uses. This stage designs the input to the investment committee: the hypothesis and financing plan you build here go straight into the S11 IC materials.

| | Green Field | Brown Field |
|---|---|---|
| Heading and subtitle | Heading `S10 Investment structure design`, subtitle `Establishment structure — established entity form, four-axis review, financing, execution stage` | Heading `S10 Investment structure design`, subtitle `Investing entity, four-axis review, funding` |
| What you decide | `Established entity form` (for example, in-house direct execution, new entity) | `Investing entity` (for example, SPC/SPV, direct investment, holding company, joint venture) plus the equity stake and payment method |
| Lower tabs | `AI recommendation`, `Investment structure hypothesis`, `Financing plan`, `Capex execution stage` | `AI recommendation`, `Investment structure hypothesis`, `Financing plan` |
| Additional things to check | Execution baseline (confirmed by a person), staged disbursement of the investment | The `Debt & borrowing` tab, transaction terms |
| Guide | [43-greenfield-s10-execution-baseline](43-greenfield-s10-execution-baseline.md) | [54-brownfield-s10-deal-structure](54-brownfield-s10-deal-structure.md) |

## Steps

1. Inside the project, click the number strip item `10 Investment structure design`. The tabs at the top are `Investment structure`, `Debt & borrowing`, and `More` (More contains `Incentives`, `Sites & facilities`, and `Permits & certifications`; the common links `Charter` and `Milestones` are always attached at the right end of the tab row). The question is "In what vehicle, and with what funding will we enter?"
2. Read the `Three-stage review` and the notice line below it (the green `This stage meets its completion requirements — you can move to the next stage`).
3. On the lower tabs, open `AI recommendation` and read the AI's structure proposal. The proposal is a draft.
4. On the `Investment structure hypothesis` tab, read the recorded hypothesis card. Next to the structure name you see the equity composition (for example, `Stake: majority stake`), the payment method, and the `Four-axis review complete` badge, along with the descriptions of the four axes (tax, liability isolation, financial leverage, exit structure), and the name of the person who completed it, the date, and the supporting evidence references.
5. Write a new hypothesis with **Record investment structure hypothesis** at the top right. `Four-axis review complete` is reached only when all four axes are filled in with supporting evidence. If even one axis is empty, the completion record is rejected and the complete button is disabled.
6. On the `Financing plan` tab, check that the total of sources and the total of uses are equal and greater than zero. This is the completion condition. The total uses must match the investment amount adopted in S8 to within ±5% (if it cannot be determined, nothing is blocked and only an advisory note appears). Register funding-certainty evidence (type and reference) with each source row. Evidence is accepted only when type and reference are entered together.
7. On the `Debt & borrowing` tab, register, edit, and delete borrowings and check the loan Covenants. The title of the main section is `Debt & Credit Facilities (Debt & Covenants)`. For each borrowing, enter `Amortization` (`Level payment (annuity)`, `Equal principal`, `Bullet at maturity`), `Security`, and `Seniority`; the `Covenant headroom` table calculates the Debt Service Coverage Ratio (DSCR) from the **downside cash flow of the adopted S8 case**. If there is borrowing, the minimum DSCR must be **at least 1.3x** for S10 to finish. This verdict is not a value taken from a simulation. For details on how to read it, see the section `Reading the debt and loan screen` in [54-brownfield-s10-deal-structure](54-brownfield-s10-deal-structure.md). Covenant headroom is also passed on to the IC materials and the risk heat map (especially important for Brown Field).

### Registration lifecycle

- Registering a hypothesis is a human record. The AI recommendation is an unregistered draft.
- Recording `Four-axis review complete` leaves the name of the person who completed it, the date, and the supporting evidence references, and it is not reversed afterward (the audit record is kept).
- `Financing plan` items can be added and deleted, but the evidence for a source row must be registered once, with type and reference together. You can also auto-register grant evidence with the `→ To financing` button on the incentives screen.
- Incentive NPV is entered and displayed in units of 100 million KRW (it is stored in million KRW, and the screen converts it for you).

![Execution baseline and investment structure hypothesis, Green Field](images/s10-gf-01-execution-baseline.png)
*The `Investment structure hypothesis` in the Green Field demo. The established form appears, such as `In-house direct execution (within a business unit)`, followed by descriptions of the four axes.*

![Deal structure, Brown Field](images/s10-bf-01-deal-structure.png)
*The `Investment structure hypothesis` in the Brown Field demo. Transaction structures appear, such as `SPC/SPV (special-purpose entity)`, `Share acquisition`, and `Stake: majority stake`.*

![Confirm execution baseline dialog, Green Field](images/s10-gf-03-baseline-confirm-dialog.png)
*The `Confirm execution baseline` window that opens from the Green Field `Execution baseline (confirmed by a person)` (the `Execution baseline` tab on the Green Field S11 screen). You must write the basis for confirmation on each item before `Record confirmation` is enabled, and closing it with `Cancel` records nothing. In the demo, the window was only opened to look.*

## Sites & facilities, and permits & certifications

`Sites & facilities` (`Site & Facility Assessment`) and `Permits & certifications` (`Permits & certifications tracking`) under More are linked to each other. You move back and forth with the `Permits & certifications tracking →` link in the notice line of the site screen and the `Review together with site & facility assessment (address-based legal pre-review) →` link in the notice line of the permits screen.

The site registration form has fields for `Address (legal-review basis)`, `Infra verification note (water/power/roads/logistics — human-verified values)`, and `Workforce verification note (nearby schools, labor pool)`. The system does not score infrastructure and workforce values automatically; a person verifies and records them.

A site with an address gets a **⚖ Legal draft** button. Clicking it produces a `Regulatory pre-review draft` along the axes of construction, environment, zoning, and permitting procedure, but it is only a draft and is not saved. The statute text must be verified with k-law, statute article numbers are not asserted, and the final judgement belongs to legal counsel. Record what you need in the research log yourself.

| Item | Details |
|---|---|
| Moving between the two screens | The `Permits & certifications tracking →` link in the notice line of the site screen and the `Review together with site & facility assessment (address-based legal pre-review) →` link in the notice line of the permits screen |
| Site registration form | `Address (legal-review basis)`, `Infra verification note (water/power/roads/logistics — human-verified values)`, `Workforce verification note (nearby schools, labor pool)` |
| A site with an address | The **⚖ Legal draft** button, for the `Regulatory pre-review draft` (axes of construction, environment, zoning, permitting procedure) |
| Limits of the draft | It is a draft that is not saved, the statute text must be verified with k-law, and the final judgement belongs to legal counsel |

## Check the result

- The hypothesis card carries `Four-axis review complete` and the totals in the `Financing plan` match.
- This output goes into the S11 `IC materials` ([33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md)).

## Common mistakes

- Accepting the `AI recommendation` as the hypothesis. A person records the hypothesis with `Record investment structure hypothesis`.
- Leaving just one of the four axes empty and expecting completion.
- Expecting to move to the next stage while the totals of uses and sources do not match.
- Expecting S10 to finish while there is borrowing and the minimum Debt Service Coverage Ratio (DSCR) on the downside cash flow is below 1.3x. It is calculated from the downside cash flow of the adopted S8 case, not from a simulation result.
- Looking for `Investing entity` in Green Field. On Green Field screens it is called `Established entity form`.
- Treating the English text at the bottom of the screen (rationale such as `S10 four-axis demo structure completed`) as an error. It is demo data wording.

## Check yourself

Read the two S10 screen titles for the demo Green Field and Brown Field, and name the lower tab that exists only in Green Field (read-only). Do not click any button.

## Key takeaways

- S10 takes the S9 verdict and decides the investment vehicle and funding. Green Field decides the `Established entity form`, and Brown Field decides the `Investing entity`.
- `Four-axis review complete` is reached only when all four axes (tax structure, liability isolation, financial leverage, exit structure) are filled in with supporting evidence, and the completion record is not reversed.
- The completion requirement is met only when the sources and uses totals in the `Financing plan` are equal and greater than zero.
- The `AI recommendation` is an unregistered draft. A person records the hypothesis.
- This output is the input to the S11 `IC materials`.
- If there is borrowing, the minimum Debt Service Coverage Ratio (DSCR) on the downside cash flow of the adopted S8 case must be at least 1.3x for S10 to finish.
- Every S10 tab (`Investment structure`, `Debt & borrowing`, and the screens under `More`) uses the same heading `S10 Investment structure design` and the same subtitle.

Previous: [31-common-s9-dd](31-common-s9-dd.md) | Next: [33-common-s11-ic-and-execution](33-common-s11-ic-and-execution.md)
