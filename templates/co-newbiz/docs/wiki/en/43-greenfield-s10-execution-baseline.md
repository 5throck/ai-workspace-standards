---
id: 43-greenfield-s10-execution-baseline
lang: en
counterpart: 43-greenfield-s10-execution-baseline
doc_type: how-to
stage: S10
tracks:
- greenfield
personas:
- P2
- P1
route: /projects/{id}/deal-structure
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 0110008abd39fb11235cb2b7d6a4d25c398a3b14221c1724b5fad338a1280191
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Setting the establishment structure and execution conditions (S10)

**Purpose:** Record the form of the new entity to be established (`Established entity form`), the four-axis review, funding (sources and uses), and the conditions for releasing investment in stages (`Capex execution stage`). This record becomes the basis of the `Execution baseline` in S11.

**Who and when:** The analyst records it and the project lead follows through. This comes after the S9 `DD` gate has been decided GO.

**Prerequisites:** ① Previous stage and gate: S9 complete (`DD` gate GO). ② Required permissions: analyst or higher. ③ What to prepare: the checklist you finished judging in S9 and the establishment plan.

> [!NOTE]
> **Green Field only:** In Green Field S10 you set the `Established entity form` instead of the `Investing entity`, and you do not use the acquisition-related fields (`Asset/share`, `Consideration mix`). Instead, the `Capex execution stage` tab is added. Brown Field sets the acquisition deal structure (`Investing entity`, asset acquisition or share acquisition, consideration). For Brown Field, see [54-brownfield-s10-deal-structure](54-brownfield-s10-deal-structure.md); for the common explanation, see [32-common-s10-pre-ic](32-common-s10-pre-ic.md).

> [!NOTE]
> The screens on this page use practice demo data. Values and names differ from your data.

> [!NOTE]
> The file name says "execution baseline," but the screen that creates the `Execution baseline` is inside the S11 screen, not S10. In S10 you record the establishment structure and execution conditions that form its basis; baseline entry and confirmation happen in [44-greenfield-s11-establishment-execution](44-greenfield-s11-establishment-execution.md).

## Why this stage

S10 asks, "In what vehicle and with what funding will we go in?" S9 confirmed that the plan holds up factually; now you decide what entity form to establish it in and what funding discipline to execute it under. The five `Established entity form` options and the four-axis review set the vehicle, and the balance condition that sources and uses must be equal in the `Funding plan` sets the funding. Investment money is not spent all at once. Like a construction contract that pays in installments at milestones such as "foundation complete," the `Capex execution stage` is where funds are released in portions as each condition is met. The boundary that execution requests and approvals are made by two different people is also created here.

![Green Field S10 investment structure hypothesis](images/s10-gf-01-execution-baseline.png)
*The S10 `Investment structure hypothesis` tab of a Green Field project. The established entity form and the four-axis notes are visible. Demo project.*

## Steps

1. In the project number strip, open `10 Investment structure design`. The main title is `S10 Investment structure design` and the subtitle is `Establishment structure — established entity form · four-axis review · funding · execution stages`.
2. The tabs are `AI recommendation` (analyst or higher), `Investment structure hypothesis`, `Funding plan`, and `Capex execution stage`. Open `Investment structure hypothesis` first.
3. Click `Record investment structure hypothesis` at the top right, or open `Expand the investment structure hypothesis fields`.
4. Choose from `Established entity form`: `In-house direct execution (within a business unit)`, `SPC/SPV (special purpose vehicle)`, `Subsidiary via a holding company`, `Internal venture spin-off`, `Joint venture company`. If you choose `Joint venture company`, `JV stake (our share)` appears (`JV majority share`, `JV minority share`, `Joint control`).
5. Fill in the four axis fields: `Tax and regional incentives (including clawback conditions)`, `Responsibility separation`, `Financial leverage`, `Exit structure`.
6. Write the `Evidence (required)` and click `Record hypothesis`. If the evidence is empty, the button cannot be clicked.
7. On the recorded hypothesis row, enter the supporting document in the `… artifact reference (required)` field and click `Four-axis review complete`. The confirmation dialog warns that "this cannot be undone and is written to the audit log." When it completes, the chip changes from `Four-axis review incomplete` to `Four-axis review complete`.
8. Open the `Funding plan` tab (`Funding plan (sources & uses)`). Choose `Category` as `Funding` or `Use`, enter `Item name`, `Amount (KRW millions)`, and `Notes`, then click `Add`. Suggested values appear in the item name field (funding: `Equity (contribution)`, `Project financing`, `Government funds and subsidies`, `Borrowings (financial institutions)`; use: `Build own site and facilities (build)`, `Lease site and facilities (lease)`, `R&D and staffing`, `Working capital`).
9. Adjust until the totals below read `Sources = uses — balanced` and the chip is `Balanced`. If they don't match, `Imbalance — S10 completion requirement unmet` appears. The total of uses must match the investment adopted in S8 within ±5%, and if you use borrowing, register it in the `Debt & borrowing` tab above. If there is debt, the lowest Debt Service Coverage Ratio (DSCR) on the downside cash flow of the adopted S8 case must be at least 1.3x for S10 to finish. For registering, editing, deleting, and how to read amortization and covenants, see the `Reading the debt and loan screen` section of [54-brownfield-s10-deal-structure](54-brownfield-s10-deal-structure.md).
10. Open the `Capex execution stage` tab. In the row below the `Capex execution stage — tranches and execution conditions` table, enter `No.`, `Amount (required)`, `Currency`, and `Execution condition (required)` (for example, permit obtained and first equipment order confirmed), then click `Add execution stage`. Because this is where investment money is released in portions as each condition is met rather than all at once, the screen calls it an `Execution stage (tranche)`.
11. To execute an execution stage, choose `Record execution request (another person must approve)` from the `Execution stage N actions` menu on its row, write the `Reason (required)`, and click `Record execution request`. Another person must choose `Execution approval (records execution complete)` from the same menu and click `Execution approval` for it to become `Released`.

![Green Field S10 execution stages](images/s10-gf-02-capex-tranches.png)
*The `Capex execution stage` tab. The demo project has no execution stages yet, so the `No tranches registered` notice appears.*

![Execution baseline confirmation dialog](images/s10-gf-03-baseline-confirm-dialog.png)
*The confirmation dialog opens when you click `Confirm execution baseline (confirmation needed)` in the `Execution baseline` inner tab of the S11 screen. Each open `Items needing confirmation` entry gets an evidence field, and `Cancel` closes it. In the demo project, the dialog was only opened and looked at.*

## Check the result

| Where to check | What you see |
|---|---|
| `Investment structure hypothesis` tab | Confirm with the number next to the title and the `Four-axis review complete` chip |
| `Funding plan` | The `Balanced` chip must appear for S10 to finish |
| Execution stages | Status appears as one of `Planned`, `Released`, or `On hold` |
| Continuity | This record carries over to the S11 `IC materials`, and the S11 `Execution baseline` is checked against these execution stages (tranches) |

## Common mistakes

| Misunderstanding | Correct reading |
|---|---|
| Having the same person make both the execution request and the approval | The requester and the approver (and the creator of the execution stage) must be different people |
| Trying to edit or discard an execution stage that is already released | An execution stage recorded as released can be neither edited nor discarded |
| Looking for the acquisition fields (`Asset/share`, `Consideration mix`) | They are hidden in Green Field. Record the funding mix in the `Funding plan` tab and execution stages in the `Capex execution stage` tab |
| Writing the four-axis notes but not clicking `Four-axis review complete` | The chip stays at `Four-axis review incomplete` and the stage doesn't finish |

## Known discrepancies

- Loanwords such as `tranche` and `sources & uses` remain in table titles and notices (the tab and button are `Capex execution stage` and `Add execution stage`).
- The file name says "execution baseline," but this page's content is S10 (establishment structure). The `Execution baseline` is on the S11 screen.
- The confirmation dialog in the capture `s10-gf-03-baseline-confirm-dialog.png` opens from the `Execution baseline` tab of the S11 screen. In the demo, even when a baseline is already confirmed, the `Confirm execution baseline (confirmation needed)` button and dialog can be opened again (this is the path for reconfirming changed items).

## Check yourself

In the practice demo project (read-only), open the S10 `Investment structure hypothesis` tab and find what `Established entity form` is recorded and whether the chip reads `Four-axis review complete`. Do not click any buttons.

## Key takeaways

- Green Field S10 is the stage where you record the `Established entity form`, the four-axis review, funding balance, and execution stages (tranches).
- The acquisition fields (`Asset/share`, `Consideration mix`) are hidden in Green Field, and the `Capex execution stage` tab is added.
- Completing the four-axis review is an irreversible record, and funding must be `Balanced` for S10 to finish.
- Execution requests and approvals are made by two different people, and a released execution stage cannot be edited or discarded.
- This record becomes the basis of the S11 `Execution baseline`.

Previous: [42-greenfield-s9-dd](42-greenfield-s9-dd.md) | Next: [44-greenfield-s11-establishment-execution](44-greenfield-s11-establishment-execution.md)
