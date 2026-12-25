---
lang: ko
lang_reason: proper-noun
name: investment-feasibility-modeling
scope: co-newbiz
description: >
  Assembles the confirmed WACC/hurdle IRR, normalized EBITDA, growth
  projection, and site/incentive costs into the project's investment
  feasibility model (NPV, IRR, payback) — the synthesis point for
  `wacc-input-session`, `quality-of-earnings`, `growth-projection-modeling`,
  and `regional-incentive-sourcing`'s outputs. Also covers the feasibility
  review method around the model: scope lock and variants, comparable-case
  base rates, risk-category materiality, business-model/structure options,
  and a gated feasibility report.

  Use when: "investment feasibility model", "investment feasibility review",
  "NPV IRR calculation", "feasibility financial model", "투자 타당성 검토",
  "사업성 검토".
version: 1.6.0
last_reviewed: 2026-12-17
status: active
owner: valuation-agent
prerequisites:
  - wacc-input-session
  - growth-projection-modeling
metadata:
  type: domain
  triggers:
    - investment feasibility model
    - NPV IRR calculation
    - feasibility financial model
    - investment feasibility review
    - 투자 타당성
    - 투자 타당성 검토
    - 사업성 분석
    - 사업성 검토
    - 사업성 모델
    - NPV IRR 계산

  procedure_keys:
    - brownfield-fs
    - brownfield-fs-comparative
    - greenfield-fs
    - greenfield-capability-assessment
    - deal-structuring
    - greenfield-screening
    - brownfield-screening
relates_to:
  - skill: monte-carlo-simulation
    type: follows
  - skill: investment-vehicle-structuring
    type: composes_with
  - skill: scenario-planning
    type: composes_with
  - skill: peer-benchmarking
    type: composes_with
  - skill: proxy-industry-chain
    type: composes_with
  - skill: unit-conversion-calibration
    type: composes_with
  - skill: stage-gate-governance
    type: composes_with
  - skill: debt-and-contingent-liability-simulation
    type: composes_with
  - skill: financing-plan-review
    type: composes_with
  - skill: wacc-input-session
    type: composes_with
---

## Context

This is a synthesis skill, like `pmi-planning` — it does not re-derive its
inputs, it assembles already-produced, already-validated figures into one
model. Using an unconfirmed WACC, an un-normalized EBITDA, or an
un-anchored growth projection here defeats the point of each upstream
skill's own discipline.

**Role boundary (finance trio, owner decision 2026-10-28)**: `financial-analyst` owns historical analysis, quality-of-earnings, financial-ratio peer comparison and the growth-projection ASSUMPTIONS with their evidence; `valuation-agent` computes DCF/NPV/IRR/DSCR from those assumptions, value-multiple (EV/Revenue) bands and simulation; `financing-agent` owns the funding structure and an independent covenant-headroom check of valuation's plan under downside. None of the three recommends the investment decision.

## When to Use

- Building or updating the core financial feasibility model for one analysis
  subject — the project (greenfield) or each shortlisted target of a
  brownfield project (flow.spec S8 `subjectScope`, ADR-0143)
- FS gate, where a complete model is a mandatory deliverable

## Execution Steps

1. **Lock the opportunity and variants**: fix the exact site/asset (check
   recent administrative renames), market geography, currency/unit basis,
   time horizon and the decision to be made. When a bid/tender/RFP document
   exists, extract its eligibility rules, evaluation scoring (price formula,
   non-price weights, cutoffs), schedule, the exact pricing benchmark each
   priced component settles against, penalties/termination, contract tenor
   and bonds/guarantees. List at least two realistic variants, sites,
   targets or operating alternatives when a meaningful alternative exists;
   if only one track is modelled, state why the alternative is not
   decision-relevant. Produce a short opportunity brief before researching
   further.
2. **Pull confirmed inputs and base rates**: WACC/hurdle IRR
   (`wacc-input-session`, `kind='user'`), normalized EBITDA
   (`quality-of-earnings`, Brown Field only), anchored growth projection
   (`growth-projection-modeling`), site/incentive costs
   (`regional-incentive-sourcing`, Green Field only), explicit tax and
   working-capital assumptions with statutory/source and effective date,
   and location/asset-keyed comparable base rates from
   `comparable-case-research`. National averages are context, not a
   substitute for site- or asset-specific evidence.
3. **Structure and verify risk materiality**: cover revenue/pricing,
   input-cost/commodity, FX/macro, regulatory/policy, competitive/market
   structure, financing/counterparty, and operational/execution risks.
   Check the mechanism behind each category, not just its label:
   - revenue/pricing — does revenue settle against a named index or
     regulated rate, and does that benchmark track what the business
     actually realizes?
   - input cost — is the dominant input priced against a diverging
     benchmark/currency, and is its unit-price trend sustained structural
     escalation rather than a one-time stress multiplier?
   - FX/macro — convertibility/repatriation, local rates/inflation, and
     currency match between debt service and revenue;
   - regulatory/policy — entry/ownership limits, permitting delay
     precedent, and history of retroactive rule or incentive changes;
   - operational/execution — reliability of what the asset cannot run
     without (power, water, transport, connectivity), checked against the
     site's actual incident history, not its reputation.

   Verify the material categories with a targeted source search (for
   example site + dependency + outage/shortage, or country + asset class +
   incentive withdrawn/regulation changed) and dispatch parallel research
   on the material factors only. A "not material" or "not applicable"
   verdict needs the same evidence trail as a material finding. Carry the
   1–3 most material categories into `scenario-planning` /
   `assumption-audit`, and their failure or underperformance causes into
   the downside case.
4. **Compare business-model and deal-structure options**: before fixing
   one model, compare realistic ownership, operating-role, contract
   (indexed vs market-priced, pass-through), and capital-structure options.
   State which risks each option shifts, removes or leaves with the case,
   and carry the realistic options into the model as tracks or documented
   adjustments. Use `investment-vehicle-structuring` for the four-axis
   hypothesis where applicable.
5. **Build the cash-flow projection**: include explicit tax, working
   capital, capex, opex, financing and exit cash flows. Confirm units and
   periods before computing: the analysis/hold period is not the
   depreciation or loan tenor; where the case has an exit, add exit value
   at the end of the hold period and deduct outstanding debt in equity
   cash flow.
6. **Compute deterministic and distributional results**: report NPV, IRR,
   and payback at the confirmed discount rate (IRR `n/a` when the cash
   flows have no sign change), plus the seeded distribution p05/p50/p95
   with seed and iteration count. Never present a single point estimate as
   certainty; a negative downside tail stays visible.
7. **Sensitize and find the break-even condition**: use
   `s8-compare.ts --sensitivity --breakeven --reconcile` (or an equivalent
   seeded one-at-a-time analysis) to rank the material drivers and report
   the break-even value of the top driver and the least reliable input
   (for example capex when it is a benchmark estimate). Feed the model to
   `scenario-planning` and `monte-carlo-simulation` rather than leaving
   sensitivities as narrative only.
8. **Prepare the gated report package**: write the feasibility report
   under `sample-driven-report-writing` (executive summary, scope and
   variants, comparable cases, risk-category verdicts, options, model
   results with breakeven/sensitivity, conclusion restating the numbers,
   gated proposal). Keep one exported result snapshot as the single
   source for every reported number; state what remains unverified and
   follow the isolation rule. The recommendation is a proposal: the
   named human records go/no-go, conditions and gate verdicts.
9. **Confirm Kill-Criteria-adjacent findings and iterate**: the model must
   not silently use a rosier assumption than what cleared review (growth
   sign-off, covenant breach from
   `debt-and-contingent-liability-simulation`, unassessed kill criterion).
   When a reviewer flags a number or section, fix the structural cause
   (unit, period, unverified materiality, wrong scope), re-run the
   affected model, re-run `--reconcile`, and update every occurrence in
   model, tables and report; if the flaw came from this skill's guidance,
   update the skill too.

### S8 automation commands (read-only)

These commands are decision support; they never record adoption or a gate verdict.

- `bun scripts/co-newbiz/s8-compare.ts --project <id> --growth 0.094,0.128,0.179` — deterministic NPV/IRR/discounted payback by explicit growth, tax rows, working capital and S5 pin staleness.
- Add `--sensitivity` for common-seed p05 decomposition (base vs growth dispersion fixed vs FX fixed), `--breakeven` for p05=0 thresholds (growth mean, growth dispersion, capture rate, S5 opex reduction, Y5 utilization), `--reconcile` to compare the latest persisted scenario rows with a current-input recomputation, and `--iterations N` to re-check the same seed at another sample size (for example 2,000 and 100,000).
- `bun scripts/co-newbiz/wacc-tax-check.ts --project <id>` — checks WACC/hurdle confirmation, CAPM component re-derivation differences, Korean statutory tax-bracket agreement with the S8 model bands and the WACC tax-shield rate component.
- `bun scripts/co-newbiz/staleness-report.ts --project <id>` — reports S2 entry-market chain hash/mirror consistency, S5 pin staleness and S8 persisted-scenario reconciliation.
- `bun scripts/co-newbiz/execution-brief.ts --project <id>` — renders an explicitly-marked execution-brief draft from database facts; a person reviews and records any decision.

### Modeling discipline carried from comparable feasibility reviews

- **Units**: confirm every benchmark's unit before converting (area vs volume, monthly vs annual, gross vs net, currency). A volume-based quote read as an area-based one silently distorts CAPEX several-fold; never mix currency bases.
- **Periods**: the analysis or hold period is not the depreciation life or loan tenor. Use realistic depreciation, amortization and loan periods; where the case has an exit, add exit value at the end of the hold period and deduct outstanding debt in equity cash flow. Fully amortizing inside a short hold fabricates losses.
- **IRR and magnitude**: a cash-flow series with no sign change has no IRR — report `n/a`, never 0% or a fabricated number. Check CAPEX/revenue multiples, implied yield and leverage against the asset class; ratio-type risk formulas use relative change from the deal-time baseline, not an absolute ratio between differently scaled benchmarks.
- **Single source of truth**: model results, sensitivity/break-even output and report figures come from one exported snapshot/JSON. Keep the recompute command next to the deliverable and re-run `s8-compare.ts --reconcile` after any input change. Never report cached or stale spreadsheet values after a model/input edit — re-run the affected calculation and verify the displayed figures against the source data.
- **Materiality evidence**: a "not material" or "not applicable" risk verdict needs the same source-backed search as a material finding, written in this case's own terms; state what was checked. Never carry a prior engagement's findings, examples or vocabulary over as evidence, and treat national averages as context rather than a substitute for location/asset-specific evidence.
- **Alternatives**: compare at least two realistic variants, sites or targets when a meaningful alternative exists. If only one track is modelled, state why the alternative is not decision-relevant.

## Output Format

- Feasibility model: NPV, IRR, payback, seeded p05/p50/p95, breakeven and
  sensitivity, with every input traceable back to its confirming skill and
  one exported result snapshot as the source for every reported number.
- Decision package: one gated feasibility report (opportunity definition,
  comparable cases, risk-category verdicts with search evidence,
  business-model/deal-structure options, model results, conclusion tied to
  the dominant risk, go/conditional-go/no-go recommendation with conditions
  and kill criteria, sources). State plainly what remains unverified.
- A general, non-site-specific background note only if requested — as a
  separate document, never mixed into the site-specific report.

## Related Skills

- `wacc-input-session`, `quality-of-earnings`, `growth-projection-modeling`, `regional-incentive-sourcing` — the confirmed inputs
- `comparable-case-research` — location/asset-keyed comparables and base rates
- `assumption-audit`, `scenario-planning`, `monte-carlo-simulation` — risk materiality and uncertainty analysis
- `deal-execution-playbook`, `investment-vehicle-structuring` — business-model and deal-structure option comparison
- `sample-driven-report-writing`, `executive-presentation` — the gated feasibility report and decision presentation
