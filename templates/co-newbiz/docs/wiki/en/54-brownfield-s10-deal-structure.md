---
id: 54-brownfield-s10-deal-structure
lang: en
counterpart: 54-brownfield-s10-deal-structure
doc_type: how-to
stage: S10
tracks:
- brownfield
personas:
- P2
- P1
route: /projects/{id}/deal-structure
source_verified_on: '2026-11-19'
verified_on: '2026-12-21'
verified_build: dev-7748
translated_from_build: dev-7748
translated_from_hash: 986666dd8aae8693899d2fa0a9eb16e0a80308849d9d3bb7b3a09485aa8a2aa9
translator: claude-sonnet-5-5 (AI draft)
review_status: reviewed
---
# Setting the deal structure

**Purpose:** Decide which vehicle (investing entity), what stake and consideration, and what funding you will go in with, then review and record the four axes (tax-efficient structure, responsibility separation, financial leverage, exit structure). For a joint venture (JV), also record the JV terms.

**Who and when:** The project lead decides the structure and the analyst enters it. This comes after the `dd` gate in S9. This stage has no gate of its own.

**Prerequisites:** ① Previous stage and gate: the S9 DD judgements and the `dd` gate. ② Required permissions: recording a hypothesis needs analyst permission, and confirming the structure is the project lead's job. ③ What to prepare: the business case adopted in S8 and the S9 investigation log.

> [!NOTE]
> **Brown Field only:** `Investing entity`, `Stake`, and `Consideration mix` on this page are Brown Field input fields. Green Field sets the `Established entity form` and deals with the execution baseline and staged investment execution. See the flows in [32-common-s10-pre-ic](32-common-s10-pre-ic.md) and [40-greenfield-s5-own-entry](40-greenfield-s5-own-entry.md).

> [!NOTE]
> The screen captures on this page were taken with fictional test data (demo). Company names and numbers shown on the screen differ from your data.

## Why this stage

S10 takes the facts and risks confirmed in S9 and decides, "In what vehicle and with what funding will we go in?" `Investing entity`, `Asset/share`, `Stake`, and `Consideration mix` set the vehicle that holds the deal, and you review four items (tax-efficient structure, responsibility separation, financial leverage, exit structure) with evidence. Recording the hypothesis and `Four-axis review complete` are irreversible human records, and the funding plan meets its completion requirement only when sources and uses add up to the same total. This stage has no gate of its own, but its result is an input to the S11 IC materials. For a joint venture (`JV (joint venture)`), the JV terms are also reflected in the structure.

![S10 investment structure hypothesis screen](images/s10-bf-01-deal-structure.png)
*Caption: `10 Investment structure design` for a demo Brown Field project. Under `Investment structure hypothesis (1 item)` you can see the investing entity (`SPC/SPV (special purpose vehicle)`), `Share acquisition`, `Stake: Majority stake`, and the four-item notes.*

## Steps

1. In the stage strip, click `10 Investment structure design` (`/projects/{id}/deal-structure`). The question is "In what vehicle and with what funding will we go in?"
2. Read the `Inputs and outputs` and `Three-stage review` lines. The outputs of this stage are the inputs to the S11 IC materials.
3. If needed, click `▶ Generate AI recommendation` on the `AI recommendation` tab. Based on the case adopted in S8, the S9 investigation log, and the WACC, it produces a draft of the investing entity, stake and consideration, the four-item notes, and the structure rationale. It is only a suggestion. If you like it, click `▶ Apply to hypothesis form` and then `Reflect` in the confirmation dialog, and the draft fills the input fields below. Registering is still done by a person.
4. On the `Investment structure hypothesis` tab, open `Expand the investment structure hypothesis fields`.
5. Choose the `Investing entity`. The values are `Direct investment`, `SPC/SPV (special purpose vehicle)`, `Via holding company (holdco)`, `Internal venture spin-off`, and `Joint venture (JV)`.
6. In `Asset/share`, choose `Asset acquisition`, `Share acquisition`, or `Mixed`; in `Stake`, choose one of `Full acquisition`, `Majority stake`, `Minority stake`, or `Joint control`. Choose the `Consideration mix` from `New share subscription`, `Share purchase`, or `Mix of new and existing shares`.
7. In the four input fields, write the `Tax-efficient structure`, `Responsibility separation`, `Financial leverage`, and `Exit structure` respectively.
8. Write the `Evidence (required)` and click `Record hypothesis`. If the evidence is empty, the button cannot be clicked.
9. On the registered hypothesis row, check the `Four-axis review incomplete` chip. When the review of the four items is done, write the `Artifact reference (required)` and click `Four-axis review complete`. The confirmation dialog says `This cannot be undone`, so reread the content before proceeding. The chip changes to `Four-axis review complete`.
10. On the `Funding plan` tab, balance sources (equity, debt, government funds, and so on) against uses (acquisition price, costs, and so on). The total of uses must match the investment adopted in S8 within ±5% (`Reconcile uses of funds with the S8 adopted investment`; if the investment amount is unknown, it does not block you and shows only an informational note), and each funding line needs evidence that the funds are committed. Choose `Funding` or `Use` in `Category`, enter `Item name`, `Amount (KRW millions)`, and `Notes`, then click `Add`. When the difference between sources and uses reaches 0, the chip becomes `Balanced`. If `Imbalance — S10 completion requirement unmet` appears, you are not done yet.
11. Record borrowing on the `Debt & borrowing` tab (capture below). The main title and subtitle are the same as on the other S10 tabs, and the body title is `Debt & Credit Facilities (Debt & Covenants)` (the text in parentheses is an alias). This screen is explained in detail in the section [Reading the debt and loan screen](#reading-the-debt-and-loan-screen).
12. For a joint venture (JV), record the JV terms on the `Partners & JV` screen. This screen is not in S10; it is in `More` on the S12 row. See [Recording JV terms](#recording-jv-terms) below.

![Debt & borrowing screen](images/s10-bf-02-debt.png)
*Caption: The `Debt & borrowing` tab of a demo Brown Field project (before the edit and delete columns and the amortization field were added). You can see the old title `Debt & borrowing management (debt and covenants)`, the `Register debt` input row, and the `Rate +2%p stress` checkbox. Read the current screen according to the text above.*

## Reading the debt and loan screen

The `Debt & borrowing` tab is the most number-heavy screen in this stage. The terms are explained below.

| Screen term | Meaning |
|---|---|
| Covenant | Financial conditions you agreed to maintain when borrowing. Example: `DSCR >= 1.3 · NetLev <= 3.5x` |
| Seniority | Who gets repaid first if the money can't be repaid (senior, subordinated, and so on). It appears together with security in the `Security / Seniority` field |
| Debt Service Coverage Ratio (DSCR) | That year's operating cash flow ÷ that year's principal and interest due. Below 1 means the earnings can't cover repayment |
| Amortization | How the principal is paid down (see the table below) |

**Three amortization methods**

| Option | Meaning |
|---|---|
| `Level payment (annuity)` | The combined principal and interest payment is the same every year |
| `Equal principal` | The principal repaid each year is the same, so the payment is largest at the start (because interest is highest) and shrinks over time |
| `Bullet at maturity` | The principal is repaid in one lump at maturity, and only interest is paid before then |

**Register, edit, and delete** (analyst or higher)

1. In `Register debt`, enter `Lender`, `Principal *`, `Rate type` (`Fixed` or `Floating`), `Rate (%)`, `Maturity`, `Amortization`, `Covenant`, `Security`, and `Seniority`, then register. `Principal` is an integer in KRW millions, and `Rate` must be greater than 0. To compute covenant headroom, maturity and amortization are also required.
2. Enter `Rate (%)` as a percentage value. For 5%, enter `5`. A value between 0 and 1 such as `0.05` is treated as a decimal entered by mistake, and headroom is not computed.
3. Enter `Maturity` as a period such as `5 years` or `5`, or as a date such as `2031-06`. Fractional periods are rounded down in the calculation.
4. Use the `Manage` column at the far right of the list to edit or delete each row. Clicking edit opens the `Edit debt` box, where you change the same fields used when registering.
5. Delete shows the confirmation dialog `Delete this debt instrument?`; once deleted, it drops out of the covenant headroom calculation and cannot be undone (who deleted it is kept in the audit record).
6. Viewers can only read the list.

**Reading covenant headroom**

- The `Covenant headroom` table is computed by applying the registered debt terms to the **downside cash flow of the adopted S8 case**. It is no longer taken from simulation results as before. The basis is stated in the line above the table: `Basis: downside (recession) scenario of the adopted case · lowest Debt Service Coverage Ratio (DSCR) N x`.
- If there is no downside case, it is computed on the base case and states `base (no downside case)`. In that situation, it is better to create a downside case.
- The columns are `Min headroom`, `Tightest period`, `Breached periods`, and `Judgement`. The judgement is one of `Breached`, `Tight (<10%)`, `Headroom`, or `Direction unspecified` (the covenant has no upper or lower bound direction, so only whether it is breached is shown).
- If there is no adopted case, or any of maturity, amortization, or rate is missing, `Covenant headroom cannot be computed` appears along with the names of the missing items. The screen does not estimate and fill in values.
- If there is no debt, it shows `No debt is registered, so covenant headroom is not computed.`
- The table judgements pass directly to the S9 `Risk heatmap` and the IC materials (`Funding certainty and covenant headroom`).

**Criterion for finishing S10 (1.3x)**

- For a project with debt, the **lowest Debt Service Coverage Ratio (DSCR) on the downside cash flow must be at least 1.3x** for S10 to finish. This item appears under `What remains at this stage` as `Downside covenant headroom (DSCR at least 1.3x)`.
- The item remains if you breach the DSCR floor of a registered covenant even in one year, or if an input needed for the calculation is missing. The notice names the missing input.
- Projects created before the 1.3x criterion was introduced are not blocked by it.
- If you are below the threshold, change the debt terms (principal, term, amortization, rate) or the assumptions of the S8 downside case, then check again. If the inputs of the adopted case change after adoption, a `[Advisory · non-blocking]` notice is attached and the calculation uses the cash flow saved at the time of adoption.

**Scenario calculator (for reference)**

- In `Covenant scenario calculator` below, enter `Scenario annual operating cash flow (×100M KRW)` directly, and the annual repayment for each debt instrument and the Debt Service Coverage Ratio (DSCR) are compared with the covenants. Check `Rate +2%p stress` to see the case where rates rise.
- These values are assumptions a person enters, so they are for reference only. The official judgement is the `Covenant headroom` table above (based on the adopted case's downside).

## Recording JV terms

On the `JV (joint venture)` route, the agreement with the partner must be reflected in the structure.

<svg viewBox="0 0 860 98" width="100%" role="img" xmlns="http://www.w3.org/2000/svg">
  <title>JV terms are recorded on the Partners & JV screen, found under More on the S12 row</title>
  <defs>
    <marker id="wiki-ah" markerWidth="7" markerHeight="7" refX="5.5" refY="3" orient="auto">
      <path d="M0,0 L6,3 L0,6 z" fill="var(--border)"></path>
    </marker>
  </defs>
  <text x="8" y="30" font-size="12" fill="var(--muted-fg)">Joint venture (JV) route only</text>
  <rect x="178" y="12" width="160" height="28" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="258" y="30.5" text-anchor="middle" font-size="13" fill="var(--fg)">S10 deal structure screen</text>
  <line x1="338" y1="26" x2="356" y2="26" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="362" y="12" width="140" height="28" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="432" y="30.5" text-anchor="middle" font-size="13" fill="var(--fg)">More on the S12 row</text>
  <line x1="502" y1="26" x2="520" y2="26" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="526" y="12" width="280" height="28" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="666" y="30.5" text-anchor="middle" font-size="13" fill="var(--fg)">Partners & JV (partner review & JV terms)</text>
  <text x="8" y="76" font-size="12" fill="var(--muted-fg)">Partners & JV screen</text>
  <rect x="178" y="58" width="140" height="28" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="248" y="76.5" text-anchor="middle" font-size="13" fill="var(--fg)">Register partner candidate</text>
  <line x1="318" y1="72" x2="336" y2="72" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="342" y="58" width="130" height="28" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="407" y="76.5" text-anchor="middle" font-size="13" fill="var(--fg)">Register JV term</text>
  <line x1="472" y1="72" x2="490" y2="72" stroke="var(--border)" stroke-width="1.2" marker-end="url(#wiki-ah)"></line>
  <rect x="496" y="58" width="310" height="28" rx="6" fill="none" stroke="var(--border)"></rect>
  <text x="651" y="76.5" text-anchor="middle" font-size="13" fill="var(--fg)">JV terms table: check values recorded per partner</text>
</svg>

1. From `More` on the S12 row, open `Partners & JV` (`/projects/{id}/partnership`, screen title `Partner review & JV terms`).
2. In `Register partner candidate`, enter `Candidate name (required)`, `Partnership type (required)`, and so on, then click `Add`.
3. In `Register JV term`, choose the `Partner (required)` and enter `Equity split`, `Governance`, `Veto matters`, `Contribution`, `Exit clause`, `Deadlock resolution`, and `Non-compete`.
4. In the `JV terms` table, check the values recorded for each partner.

## Check the result

- `Investment structure hypothesis (1 item)` appears and the chip reads `Four-axis review complete`.
- The `Balanced` chip appears in `Funding plan`.
- In the stage strip, `10 Investment structure design` changes to `This stage meets its completion requirements — you can move to the next stage`.

## Common mistakes

- Reading the AI recommendation as a confirmed structure. The recommendation only fills the input fields; registering is done by a person.
- Rushing to click `Four-axis review complete`. It cannot be undone and is kept in the audit record.
- Leaving `Imbalance` in place when sources and uses don't match. The completion requirement is not met.
- Entering the rate as a decimal such as `0.05`. Enter `5`. With a decimal, headroom is not computed.
- Reading the scenario calculator's reference judgement as the official judgement. The official judgement is the `Covenant headroom` table.
- Looking for JV terms on the S10 screen. They are in `Partners & JV` under S12 `More`.

## Known discrepancies

- JV term entry is on the S12 row rather than in S10, which makes it hard to find.
- English notation such as `sources & uses`, `capex`, and `DSCR` remains in screen text.
- This stage's `More` contains `Incentives`, `Sites & facilities`, and `Permits & certifications`, but these are mainly for Green Field.

## Check yourself

In `10 Investment structure design` of the demo Brown Field project, find and read the `Investing entity` and the `Four-axis review complete` chip under `Investment structure hypothesis (1 item)`, and the `Balanced` chip in `Funding plan`. Do not click any buttons.

## Key takeaways

- S10 is the stage that sets the vehicle that holds the deal (`Investing entity`), the stake and consideration, and the funding. This stage has no gate of its own.
- The four-axis review must be finished with the `Artifact reference (required)` for the chip to become `Four-axis review complete`, and this record is not reversed.
- `Funding plan` becomes `Balanced` only when the difference between sources and uses reaches 0, and this is the completion requirement.
- Covenant headroom on the `Debt & borrowing` tab is computed from the downside cash flow of the adopted S8 case, and if there is debt, the lowest Debt Service Coverage Ratio (DSCR) must be at least 1.3x for S10 to finish. The result passes to the IC materials and the risk heatmap.
- Debt can be edited or deleted from the `Manage` column, and a deleted instrument drops out of the calculation.
- JV terms are recorded on the `Partners & JV` screen under `More` on the S12 row.

Previous: [53-brownfield-s9-dd](53-brownfield-s9-dd.md) | Next: [55-brownfield-s11-closing](55-brownfield-s11-closing.md)
