# Cell Playbook: B2B Service

Use this playbook for the B2B service cell of the `gtm-strategy` skill. An organization pays. The customer buys an activity performed by people or a managed process. Examples: consulting, implementation, managed services, outsourcing, training, and maintenance.

Read `SKILL.md` first. This file adds the stage variants, the common failure modes, and the cell checklist. It does not replace the stage definitions in `SKILL.md`.

## When this cell applies

Give this cell a pass when the service part passes at least one test in `SKILL.md`: its own paying customer, its own revenue stream, or its own channel.

Treat these items as supporting features, not as a pass: free onboarding that is bundled into a product price, and warranty support that has no separate fee.

## Core idea

Supply is limited by staff. Demand that exceeds delivery capacity damages quality and reputation. The plan balances the pipeline against staffing. Trust comes from named people, a clear method, and a low-risk first step.

## Capacity model

Build the capacity model before the channel plan. Compute it with executed code.

| Element | Definition |
|---------|------------|
| Delivery staff | Number of people by role and seniority who can deliver. |
| Available hours | Working hours per person per period, minus leave, training, and internal work. |
| Target utilization | Billable hours divided by available hours. Set it by role. |
| Billable capacity | Delivery staff x available hours x target utilization. |
| Demand | Expected engagements x hours per engagement. |
| Gap | Demand minus billable capacity, per period. |

Any gap needs a mitigation: hire, subcontract, partner, delay, or decline. State the mitigation in G5 and G7.

## Stage variants

| Stage | What to do in this cell | Output form | Evidence to gather |
|-------|-------------------------|-------------|--------------------|
| G1 Segmentation | Segment by industry and by problem. Rank existing-client expansion against new-logo work. Set a client-concentration limit. Exclude segments the team cannot staff. | Segment table by industry and problem. Expansion-versus-new-logo table. Exclusion list with staffing reasons. | Client history from the client. Industry statistics. Peer filings. Interviews with sponsors. |
| G2 Positioning | Differentiate by credibility and method. Describe the method in plain steps. Name the people who deliver. Say what the client gets and by when. Compare with the two strongest alternatives: other firms, in-house teams, and doing nothing. | Positioning statement. Method summary. Team-profile list. Claims-to-proof table. | Credentials. Client references with permission. Method documents. Outcome records from the client. |
| G3 Pricing | Start from the margin floor and the utilization floor. Choose the fee model: time and materials, fixed fee, retainer, or outcome-based fee. Build the rate card by role. Set paid discovery as the entry offer. Set scope-change rules. | Fee-model note. Rate card. Entry-offer definition. Discount and scope-change rules. Price corridor. | Cost per hour by role. Competitor rate information with dates. Past engagement margins. Margin floor from `financial-modeling`. |
| G4 Channel | Build a referral and alliance engine. Set bid and no-bid rules for RFPs. Plan vendor-panel listings. Plan thought leadership that leads to named meetings. Plan account management for repeat work. | Channel map. RFP bid and no-bid criteria. Alliance shortlist. Referral plan. | Win and loss history. Panel and framework-agreement rules. Alliance terms. Referral-source history. |
| G5 Launch | Ready the credential assets: case summaries, team profiles, method sheet. Choose pilot clients. Plan the capacity ramp: hiring, subcontractors, partners. Sequence launches to match capacity. | Credential-asset list. Pilot-client plan. Capacity ramp with dates. Readiness checklist. | Staff availability. Hiring lead times. Client permission for references. |
| G6 Metrics | Define the pipeline, utilization, and realization set. Link each metric to the capacity model. | Metric dictionary. Funnel economics table. Experiment backlog. | Time-tracking exports. Billing data. Pipeline records. `financial-modeling` assumptions. |
| G7 Risks and gates | List cell risks: key-person dependence, capacity shortfall, scope creep, client concentration, conflict of interest, and delivery quality drift. Set scale gates tied to utilization and quality signals. | Risk register. Assumptions register. Gate table. | Staff turnover data. Scope-change history. Quality records. |
| G8 Cell coherence | Check that demand from the pipeline does not exceed billable capacity. Check that the price covers the cost of the delivery team and the cost of sale. Check that the promised method matches who can deliver it. | Cell coherence matrix with the capacity table. | The G1 to G7 outputs and the capacity model. |

## Metric set

State each metric with a formula, a data source, an owner, and a cadence. Compute every value with executed code.

| Metric | Definition |
|--------|------------|
| Qualified opportunities | Count of opportunities that pass the qualification rule in the period. |
| Proposal win rate | Proposals won divided by proposals decided in the period. |
| Average engagement size | Total fees of won engagements divided by the number of won engagements. |
| Utilization | Billable hours divided by available hours. |
| Backlog in months | Contracted but undelivered fees divided by the monthly billing rate. |
| Realization rate | Fees billed and collected divided by fees at the standard rate for the hours worked. |
| Repeat and referral share | Revenue from repeat clients and referrals divided by total revenue. |
| Client concentration | Revenue of the largest clients divided by total revenue. State how many clients you count. |

Label each target "benchmark" with a source and a date, or "hypothesis". Do not write a target from memory.

## Common failure modes

| Failure | Symptom | Fix |
|---------|---------|-----|
| Demand plan ignores staff | Pipeline grows, quality falls, senior staff burn out | Compute the capacity model. Cap the pipeline at billable capacity or add a ramp. |
| Price set by competitor rates only | Margin falls below the floor at target utilization | Start from the margin and utilization floor. Compare with competitors second. |
| Intangible offer | Buyers cannot tell the firm from alternatives | Show the method, the named team, and a paid discovery with a defined output. |
| Free pre-sales work without limit | Unpaid effort grows with no conversion | Offer paid discovery. Set a cap on free proposal effort. |
| Bid on every RFP | Low win rate and wasted effort | Set bid and no-bid criteria. Track the cost of each bid. |
| Dependence on one sponsor or one client | Revenue drops when the sponsor leaves | Set a concentration limit. Build relationships with more than one buyer role. |
| Scope creep | Realization rate falls | Set scope-change rules and a change-order process in the offer. |
| Selling people who are not available | Named team in the proposal differs from the team that delivers | Name only staff who can be assigned. Record the assignment rule. |
| Alliance without rules | Partners compete for the same client | State who owns the client relationship for each shared channel. |

## Country notes for this cell

Complete the country checklist in `SKILL.md` for each country. Pay extra attention to these items in this cell.

- Procurement rules for public and large private buyers: panels, framework agreements, and tender thresholds (G4).
- Labor and contractor rules that limit how staff or subcontractors can be deployed in the country (G5, G7).
- Professional licensing or registration for the service (G5, G7).
- Withholding tax and invoicing rules for cross-border service fees (G3).
- Language of delivery and of contracts (G5).

For Korea, use `k-law` to identify rules, `k-dart` for client and peer facts, and `k-kosis` for industry statistics. Flag each rule finding for verification. For an overseas country, use official statistics and cited web research. Do not use the `k-*` skills for overseas data.

## Boundary reminders

- Read the experience design from `service-design` when the service has a customer journey. Do not redraw journeys or blueprints.
- Read cost lines and the margin floor from `financial-modeling`. Do not build a second model.
- Read market size and competitor profiles from `competitive-intelligence`. Do not recompute them.

## Cell checklist

Tick each item before the cell section goes to G8.

- [ ] The segments exclude any segment the team cannot staff.
- [ ] The capacity model is computed by executed code and shows the gap per period.
- [ ] Each gap has a mitigation.
- [ ] The positioning names the method and the delivery team.
- [ ] The claims-to-proof table has credentials, references, and a graded source for each claim.
- [ ] The fee model, the rate card, and the entry offer are defined.
- [ ] The price floor reflects the margin floor and the utilization floor.
- [ ] Scope-change rules exist.
- [ ] RFP bid and no-bid criteria exist.
- [ ] Each shared alliance channel has an owner rule for the client relationship.
- [ ] The launch plan includes credential assets, pilot clients, and a capacity ramp.
- [ ] A concentration limit is set.
- [ ] The metric dictionary links utilization and realization to the capacity model.
- [ ] Every target is labeled "benchmark" with a source, or "hypothesis".
- [ ] Every unverified item carries the unverified marker.
- [ ] The country checklist is complete for each country in the pass.
