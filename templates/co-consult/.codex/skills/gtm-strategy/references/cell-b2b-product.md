# Cell Playbook: B2B Product

Use this playbook for the B2B product cell of the `gtm-strategy` skill. An organization pays. The customer owns or licenses a good. Examples: software licenses, subscriptions to software, equipment, components, and materials.

Read `SKILL.md` first. This file adds the stage variants, the common failure modes, and the cell checklist. It does not replace the stage definitions in `SKILL.md`.

## When this cell applies

Give this cell a pass when the offering part passes at least one test in `SKILL.md`: its own paying customer, its own revenue stream, or its own channel.

Treat these items as supporting features, not as a pass: a free tool that exists only to lead into a paid product, and a short onboarding that is bundled into the license price.

## Core idea

Demand in this cell is account-based. A deal needs agreement across a buying group. The plan succeeds when pipeline math, motion choice, and proof of value agree with the contract value.

## Buying group map

Build one map per beachhead segment. Name each role, its goal, its fear, and the proof that moves it.

| Role | Question the role asks | Proof that moves the role |
|------|------------------------|---------------------------|
| Economic buyer | Does this pay back? What is the risk? | Business-case summary, references, contract terms |
| Champion | Will this make me look good? | Quick win plan, internal selling kit |
| End user | Does this fit my daily work? | Trial, demo, usability evidence |
| Technical evaluator | Does this integrate and scale? | Architecture notes, proof of concept, API facts |
| Procurement | Is the price and the vendor acceptable? | Price list, discount rules, vendor documents |
| Legal and security | Is the vendor compliant? | Certifications, data-handling terms |

Mark each role that does not exist in the target accounts. Do not invent roles.

## Stage variants

| Stage | What to do in this cell | Output form | Evidence to gather |
|-------|-------------------------|-------------|--------------------|
| G1 Segmentation | Build a firmographic profile: industry, size class, region, and technology context. Add trigger events: a rule change, a leadership change, an expansion, an incident, or a contract renewal date. Tier the accounts: named accounts, a focus list, and a programmatic tail. | Account-tier table. Trigger-event list. ICP card. Buying-group map. | Business registry and statistics data. Peer filings for firmographics. Client CRM history. Interviews with buyers. |
| G2 Positioning | Frame the value as a business outcome and a risk reduction. Write one value statement per buying-group role. Name the status-quo alternative: a spreadsheet, an incumbent vendor, an in-house build, or doing nothing. | Value proposition per role. Positioning statement. Claims-to-proof table. | Customer problem evidence. Reference-customer facts. Pilot or proof-of-concept results. Certification documents. |
| G3 Pricing | Choose the value metric: seat, usage, platform tier, or outcome. Set tiers. Set the list price and the discount ladder with approval levels. Frame total cost of ownership against the status quo. Decide the pilot price. | Pricing model. Tier table. Discount-guardrail table. Price corridor. | Competitor price points with dates. Willingness-to-pay interviews. Margin floor from `financial-modeling`. Deal history from the client. |
| G4 Channel | Pick the motion by three tests: contract value against cost of sale, integration depth, and buying-group size. Choose product-led, sales-led, partner-led, or a hybrid. Name at most three main channels. | Motion decision note. Channel map. Funnel model with stage conversion. Partner shortlist. | CAC data per channel. Partner terms. Sales capacity. Cycle-time history. |
| G5 Launch | Launch by account. Prepare sales enablement: demo, battlecards, security pack, ROI calculator. Plan the reference program. Plan the pilot-to-paid path. | Account launch plan. Enablement list. Reference plan. Readiness checklist. | Enablement asset inventory. Reference availability. Sales team readiness. |
| G6 Metrics | Define the pipeline and retention set. Use the formulas below. Set targets by stage. | Metric dictionary. Funnel economics table. Experiment backlog. | Client CRM exports. Finance data for retention. `financial-modeling` assumptions. |
| G7 Risks and gates | List cell risks: long cycle, deal concentration, security review delay, procurement delay, competitor bundling, and discount drift. Set scale gates tied to pilot conversion and payback. | Risk register. Assumptions register. Gate table. | Deal-loss reasons. Security-review history. Contract data. |
| G8 Cell coherence | Check that average contract value supports the CAC of the chosen motion. Check that each role has a message and a proof item. Check that the pipeline math reaches the revenue target. | Cell coherence matrix. | The G1 to G7 outputs. |

## Metric set

State each metric with a formula, a data source, an owner, and a cadence. Compute every value with executed code.

| Metric | Definition |
|--------|------------|
| Pipeline coverage | Open pipeline value divided by the revenue target for the period. |
| Win rate | Deals won divided by deals closed (won plus lost) in the period. |
| Average contract value | Total contract value of won deals divided by the number of won deals. |
| Sales-cycle length | Days from qualified lead to signed contract, per deal. |
| CAC payback | Acquisition cost per new customer divided by gross margin per customer per period. |
| Gross revenue retention | Revenue kept from existing customers, excluding expansion, divided by their starting revenue. |
| Net revenue retention | Revenue from existing customers, including expansion and loss, divided by their starting revenue. |
| Expansion rate | Added revenue from existing customers divided by their starting revenue. |

Label each target "benchmark" with a source and a date, or "hypothesis". Do not write a target from memory.

## Common failure modes

| Failure | Symptom | Fix |
|---------|---------|-----|
| ICP defined by industry only | Many leads, few qualified deals | Add trigger events and a buying-group map. Re-score the segments. |
| One message for all roles | Champion likes it, procurement or security blocks it | Write one value statement and one proof item per role. |
| Product-led motion on a high contract value | Free users do not convert, and sales has no accounts to work | Use a sales-led or hybrid motion. Use the trial only as a lead source. |
| Sales-led motion on a low contract value | CAC exceeds first-year margin | Move to product-led, inside sales, or partners. |
| Discounts without guardrails | Price erodes deal by deal | Set a discount ladder with approval levels and give-get rules. |
| Pilot without a success rule | Pilots stall and do not convert | Set the success metric, the duration, and the conversion price before the pilot starts. |
| Security and procurement found late | Deals stall at the end of the cycle | Prepare the security pack and the vendor documents before launch. |
| Pipeline math ignored | Revenue target needs more pipeline than the team can work | Run the funnel model in code. Compare required pipeline with sales capacity. |
| Overseas partner terms copied from Korea | Partner margin or legal terms break in a new country | Check partner and reseller law in the country checklist. Mark gaps unverified. |

## Country notes for this cell

Complete the country checklist in `SKILL.md` for each country. Pay extra attention to these items in this cell.

- Business size classes and industry codes (G1). Local classes differ.
- Data-residency and security expectations of enterprise buyers (G4, G7).
- Reseller and distributor law, and the local role of system integrators (G4).
- Currency, invoicing, and withholding-tax treatment on license fees (G3).
- Local language for contracts and support (G5).

For Korea, use `k-dart`, `k-kosis`, and `k-krx` for firmographic and peer data. For an overseas country, use official statistics and cited web research. Do not use the `k-*` skills for overseas data.

## Boundary reminders

- Read market size and competitor profiles from `competitive-intelligence`. Do not recompute them.
- Read margin floors and cost lines from `financial-modeling`. Do not build a second model.
- Do not reopen the entry decision from `investment-feasibility-review`.

## Cell checklist

Tick each item before the cell section goes to G8.

- [ ] The ICP names firmographics, trigger events, and account tiers.
- [ ] The buying-group map covers every role that exists in the target accounts.
- [ ] Each role has one value statement and one proof item with a grade.
- [ ] The status-quo alternative is named and compared.
- [ ] The value metric and the tiers are defined.
- [ ] The discount ladder has approval levels.
- [ ] The price floor is at or above the margin floor.
- [ ] The motion choice states its three tests: contract value, integration depth, buying-group size.
- [ ] No more than three main channels are named.
- [ ] Pipeline math is computed by executed code and compared with sales capacity.
- [ ] The launch plan includes enablement, references, and the pilot-to-paid path.
- [ ] The metric dictionary has formulas, sources, owners, and cadences.
- [ ] Every target is labeled "benchmark" with a source, or "hypothesis".
- [ ] Every unverified item carries the unverified marker.
- [ ] The country checklist is complete for each country in the pass.
