# Cell Playbook: B2C Service

Use this playbook for the B2C service cell of the `gtm-strategy` skill. An individual or a household pays. The customer buys an activity performed by people or a managed process. Examples: subscriptions to a service, education, health and wellness, financial services, home services, hospitality, and consumer marketplaces.

Read `SKILL.md` first. This file adds the stage variants, the common failure modes, and the cell checklist. It does not replace the stage definitions in `SKILL.md`.

## When this cell applies

Give this cell a pass when the service part passes at least one test in `SKILL.md`: its own paying customer, its own revenue stream, or its own channel.

Treat these items as supporting features, not as a pass: free customer support that comes with a product, and a free guide that has no separate fee.

## Core idea

Retention matters more than the first purchase. The buyer judges the service by experience, trust, and convenience. The plan succeeds when acquisition, activation, and retention agree with the price and the delivery capacity.

## Experience proof

Reuse the `service-design` journey and touchpoint inventory as the source of experience proof. Read them. Do not redraw them. If none exist, flag the gap and ask the PM whether to run `service-design` first.

Pick the moments that matter for the funnel.

| Moment | What to define |
|--------|----------------|
| First contact | Where the buyer first sees the service and what they must trust. |
| Trial or first use | The shortest path to a first good experience. |
| Activation moment | The event after which the buyer is likely to stay. Name it and measure it. |
| Habit or renewal | The event that repeats and the reminder or benefit that supports it. |
| Exit | Why a buyer leaves and what could stop it. |

## Two-sided services

A consumer marketplace has a supply side, such as providers, teachers, or hosts. The supply side is a second customer. Apply the three tests in `SKILL.md` to the supply side. Record the result and a one-sentence rationale.

- If suppliers pay, or the supply side has its own revenue stream, the supply side is a B2B cell. Give it a pass. The cap rule applies.
- If suppliers do not pay and have no own revenue stream, check whether supply acquisition has its own channel. If it does, give it a pass. If it does not, describe supply acquisition inside this cell's G4 and G5.

## Stage variants

| Stage | What to do in this cell | Output form | Evidence to gather |
|-------|-------------------------|-------------|--------------------|
| G1 Segmentation | Build personas by need, usage frequency, and reach: local, digital, or both. Choose the beachhead area or user group. Score by attractiveness and ability to serve. | Persona cards. Usage-frequency table. Coverage map. Beachhead choice. | Population and local statistics. Survey data. Search and app data. Client usage data. |
| G2 Positioning | Frame convenience, trust, and outcome. Show who delivers and how quality is checked. Compare with the two strongest alternatives, including doing it yourself. | Positioning statement. Message hierarchy. Claims-to-proof table. | Reviews and ratings. Provider credentials and licenses. Trial results. Policy documents. |
| G3 Pricing | Design plans: subscription, pay-per-use, freemium, or tiers. Design the introductory offer. Set a churn guard: pause, downgrade, or annual-plan options. Link price to capacity cost. | Plan table. Intro-offer definition. Churn-guard rules. Price corridor. | Competitor plan prices with dates. Willingness-to-pay survey. Cost to serve. Margin floor from `financial-modeling`. |
| G4 Channel | Plan discovery: app stores, search, local listings. Plan the trial path. Plan referral loops and affiliates. Plan offline presence where it matters. Name at most three main channels. | Channel map. Trial-path design. Referral-loop design. Funnel model. | Channel cost data. Store and platform rules. Referral program data. Local media data. |
| G5 Launch | Start with a waitlist or a pilot area. Check onboarding readiness: support staff, training, tools. Match the launch pace to delivery capacity. Plan service-level promises. | Launch plan with phases. Pilot-area plan. Onboarding readiness checklist. Capacity ramp. | Staff and provider availability. Support capacity. Pilot feedback. |
| G6 Metrics | Define the activation, retention, and capacity set. Build the cohort view. Link each metric to the activation moment. | Metric dictionary. Cohort specification. Experiment backlog. | Product and usage data. Billing data. Support data. `financial-modeling` assumptions. |
| G7 Risks and gates | List cell risks: churn, provider shortage, service quality drift, regulatory licensing, privacy and consumer-protection rules, and platform dependence. Set scale gates tied to retention and capacity. | Risk register. Assumptions register. Gate table. | Cohort data. Complaint data. Licensing rules. Platform policies. |
| G8 Cell coherence | Check that price and retention support the CAC payback. Check that launch pace does not exceed delivery capacity. Check that the trial path reaches the activation moment. | Cell coherence matrix with the capacity check. | The G1 to G7 outputs. |

## Metric set

State each metric with a formula, a data source, an owner, and a cadence. Compute every value with executed code.

| Metric | Definition |
|--------|------------|
| Trial-to-paid conversion | Trials that become paid in the window divided by trials started in the window. |
| Activation | Users who reach the named activation moment divided by users who signed up. |
| Retention | Users still active after a set period divided by users who started the period. Show it by cohort. |
| Churn | Users or revenue lost in the period divided by users or revenue at the start. |
| ARPU | Revenue divided by active users in the period. |
| CAC payback | Acquisition cost per new customer divided by gross margin per customer per period. |
| NPS or CSAT | Survey score. State the question, the sample, and the timing. |
| Referral rate | New customers from referrals divided by all new customers. |
| Capacity utilization | Service hours or slots used divided by hours or slots available. |

Label each target "benchmark" with a source and a date, or "hypothesis". Do not write a target from memory.

## Common failure modes

| Failure | Symptom | Fix |
|---------|---------|-----|
| Acquisition without retention | Sign-ups grow and revenue does not | Define the activation moment. Design the trial path to reach it. |
| Trial without an end point | Users try, never pay | Set the trial length, the success event, and the paid prompt. |
| Intro offer trains buyers to leave | Churn spikes when the offer ends | Add churn guards and value moments before the offer ends. |
| Launch faster than capacity | Waiting times and complaints rise | Start with a pilot area or a waitlist. Match pace to capacity. |
| Trust claims without proof | Low conversion on high-trust services | Show credentials, reviews, policies, and a first-session path. |
| Supply side forgotten | Buyers find no providers | Plan supply acquisition. Apply the three tests to the supply side. |
| Experience design not reused | Marketing promises differ from the real journey | Read the `service-design` journey. Align claims to it. |
| Licensing and privacy ignored | Launch blocked or fined | Check licensing, privacy, and consumer-protection rules in the country checklist. |
| Single discovery channel | App store or search change cuts demand | Add referral and a second channel. Record platform dependence in G7. |

## Country notes for this cell

Complete the country checklist in `SKILL.md` for each country. Pay extra attention to these items in this cell.

- Licensing and registration for regulated services such as health, education, and finance (G5, G7).
- Privacy and data-protection rules for user data and tracking (G6, G7).
- Consumer-protection rules on subscriptions, trials, auto-renewal, and cancellation (G3, G7).
- Payment methods and recurring-billing norms (G3, G4).
- App-store and platform policies and local alternatives (G4, G5).
- Local language support and service hours (G5).

For Korea, use `k-kosis` for population and local statistics and `k-law` to identify licensing, privacy, and consumer-protection rules. Flag each rule finding for verification. For an overseas country, use official statistics and cited web research. Do not use the `k-*` skills for overseas data.

## Boundary reminders

- Read journeys, touchpoints, and blueprints from `service-design`. Do not redraw them.
- Read cost lines and the margin floor from `financial-modeling`. Do not build a second model.
- Read market size and competitor profiles from `competitive-intelligence`. Do not recompute them.

## Cell checklist

Tick each item before the cell section goes to G8.

- [ ] The persona, usage frequency, and reach are named.
- [ ] The activation moment is named and measurable.
- [ ] The experience proof reads from the `service-design` journey, or the gap is flagged.
- [ ] Each claim has a proof item and a grade.
- [ ] The plan table, intro offer, and churn guard are defined.
- [ ] The price floor reflects the cost to serve and the margin floor.
- [ ] The trial path reaches the activation moment.
- [ ] A referral loop or a second discovery channel exists.
- [ ] No more than three main channels are named.
- [ ] The launch pace matches the capacity ramp.
- [ ] The supply side has been tested against the three tests, where it exists.
- [ ] The metric dictionary includes a cohort view of retention.
- [ ] Every target is labeled "benchmark" with a source, or "hypothesis".
- [ ] Every unverified item carries the unverified marker.
- [ ] The country checklist is complete for each country in the pass.
