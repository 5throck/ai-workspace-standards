# Cell Playbook: B2C Product

Use this playbook for the B2C product cell of the `gtm-strategy` skill. An individual or a household pays. The customer owns or uses a good. Examples: consumer goods, devices, apparel, food, consumer software, and apps sold as a product.

Read `SKILL.md` first. This file adds the stage variants, the common failure modes, and the cell checklist. It does not replace the stage definitions in `SKILL.md`.

## When this cell applies

Give this cell a pass when the offering part passes at least one test in `SKILL.md`: its own paying customer, its own revenue stream, or its own channel.

Treat these items as supporting features, not as a pass: a free accessory that ships with the main product, and a warranty that has no separate fee.

## Core idea

The buyer decides alone or with family, and reads reviews and creator content. Margin is decided by the channel, not only by the list price. The plan succeeds when persona, purchase occasion, channel margin, and proof of quality agree.

## Purchase decision map

Build one map per core persona. Place each persona in a decision route.

| Element | Question to answer |
|---------|--------------------|
| Trigger | What event starts the purchase? |
| Job to be done | What job does the buyer hire the product for? |
| Consideration set | Which alternatives does the buyer compare? |
| Influencers | Which family members, reviewers, and creators shape the choice? |
| Proof needed | Which ratings, samples, or certifications remove doubt? |
| Purchase place | Where does the buyer buy: site, marketplace, store, social commerce? |
| After purchase | What decides a repeat purchase or a return? |

## Stage variants

| Stage | What to do in this cell | Output form | Evidence to gather |
|-------|-------------------------|-------------|--------------------|
| G1 Segmentation | Build personas from jobs to be done and purchase occasions. Add household structure where it matters. Size the beachhead by persona and by channel reach. Score the personas by attractiveness and ability to win. | Persona cards. Occasion list. Scoring matrix. Beachhead choice. | Household and population statistics. Survey data. Retail and marketplace category data. Search and social data. Client sales data. |
| G2 Positioning | Frame benefit, identity, and price-value. Write one core message and three supporting messages. Compare with the two strongest alternatives on the dimensions the buyer values. | Positioning statement. Message hierarchy. Claims-to-proof table. | Review and rating data. Sample or trial results. Safety and quality certificates. Competitor claims. |
| G3 Pricing | Build a price ladder. Set price points per channel. Compute margin after channel fees, returns, and promotions. Set promotion rules and the minimum advertised price where it applies. Plan price anchoring and bundles. | Price ladder. Channel margin table. Promotion-rule table. Bundle table. Price corridor. | Competitor shelf and online prices with dates. Channel fee schedules. Return history. Willingness-to-pay survey. Margin floor from `financial-modeling`. |
| G4 Channel | Choose among direct-to-consumer, marketplace, retail, and social commerce. Choose the creator mix. Plan logistics and returns. Name at most three main channels. | Channel map. Creator plan. Funnel model. Logistics note. | Channel cost data. Platform rules. Retailer terms. Creator rate and fit data. |
| G5 Launch | Seed the product. Collect reviews before the main push. Plan retail sell-in. Plan the promotion calendar around local seasons. Gate the main launch on review volume and creator proof. | Launch plan with phases. Seeding list. Review-collection plan. Promotion calendar. Readiness checklist. | Inventory plan. Sample stock. Retailer calendars. Creator availability. |
| G6 Metrics | Define the acquisition, repeat, and margin set. Compute funnel economics by channel. | Metric dictionary. Funnel economics by channel. Experiment backlog. | Platform analytics. Order data. Return data. `financial-modeling` assumptions. |
| G7 Risks and gates | List cell risks: dependence on paid ads, review manipulation rules, inventory and stock-out risk, return costs, channel-partner dependence, and safety recalls. Set scale gates tied to repeat rate and channel margin. | Risk register. Assumptions register. Gate table. | Platform policy documents. Inventory data. Return reasons. Regulatory notices. |
| G8 Cell coherence | Check that the price supports the CAC of each main channel after channel fees and returns. Check that the message matches the proof the buyer can see. Check that the promotion plan does not break the price ladder. | Cell coherence matrix. | The G1 to G7 outputs. |

## Metric set

State each metric with a formula, a data source, an owner, and a cadence. Compute every value with executed code.

| Metric | Definition |
|--------|------------|
| CAC | Acquisition spend divided by new customers in the period. State which costs you include. |
| Return on ad spend | Revenue attributed to ads divided by ad spend. State the attribution rule. |
| Conversion rate | Orders divided by visits or sessions in the same period and channel. |
| Average order value | Revenue divided by the number of orders. |
| Repeat-purchase rate | Customers with two or more orders in the window divided by all customers in the window. |
| Return rate | Units returned divided by units sold. |
| Channel margin | Revenue minus product cost, channel fees, shipping, returns, and promotions, divided by revenue. |
| Sell-through | Units sold to consumers divided by units supplied to the channel. |
| LTV | Expected gross margin per customer over a stated period. Use executed code and state every assumption. |

Label each target "benchmark" with a source and a date, or "hypothesis". Do not write a target from memory.

## Common failure modes

| Failure | Symptom | Fix |
|---------|---------|-----|
| Launch without reviews | Low conversion at launch, high ad cost | Gate the main launch on review volume and creator proof. |
| Price set without channel fees | Healthy list price, thin or negative margin | Compute channel margin in code before fixing the price. |
| Persona too broad | Message fits nobody | Choose one beachhead persona and one purchase occasion. |
| Dependence on paid ads | CAC rises as spend grows | Plan owned and earned channels, referral, and repeat purchase. |
| Promotion habit | Buyers wait for discounts, and the price ladder collapses | Set promotion rules, a calendar, and a floor. |
| Returns ignored | Revenue looks healthy, margin falls | Include the return rate and return cost in G3 and G6. |
| Channel conflict | Retailers and the direct site undercut each other | Set the minimum advertised price and a channel-price rule. |
| Stock plan ignored | Stock-outs during peaks, or overstock after | Link the launch calendar to the inventory plan. |
| Claims without proof | Platform or regulator removes the claim | Grade each claim. Check the advertising and labeling rules for the country. |

## Country notes for this cell

Complete the country checklist in `SKILL.md` for each country. Pay extra attention to these items in this cell.

- Product certification, labeling, and safety rules (G5, G7).
- Advertising rules and platform policies, including review and endorsement rules (G5).
- Import duties, customs, and returns logistics (G3, G4).
- Dominant marketplaces and retail structure, and their fee schedules (G4).
- Payment methods and checkout norms (G3, G4).
- Local calendar, holidays, and shopping seasons (G5).
- Language, naming, and cultural fit of claims (G2).

For Korea, use `k-kosis` for population and price-level data, `k-opendata` for customs and trade statistics, and `k-law` to identify consumer-protection, advertising, and labeling rules. Flag each rule finding for verification. For an overseas country, use official statistics and cited web research. Do not use the `k-*` skills for overseas data.

## Boundary reminders

- Read market size and competitor profiles from `competitive-intelligence`. Do not recompute them.
- Read cost lines and the margin floor from `financial-modeling`. Do not build a second model.
- Hand the story form to `narrative-framework`. Do not write the story here.

## Cell checklist

Tick each item before the cell section goes to G8.

- [ ] The beachhead persona and purchase occasion are named.
- [ ] The decision map covers trigger, alternatives, influencers, proof, and place.
- [ ] The core message and three supporting messages exist.
- [ ] Each claim has a proof item and a grade.
- [ ] The price ladder and the price points per channel are defined.
- [ ] Channel margin is computed by executed code after fees, returns, and promotions.
- [ ] Promotion rules and the minimum advertised price rule exist where they apply.
- [ ] No more than three main channels are named.
- [ ] The creator plan states fit and rules.
- [ ] The launch gate names review volume and creator proof.
- [ ] The launch calendar links to the inventory plan.
- [ ] The metric dictionary covers acquisition, repeat, and margin.
- [ ] Every target is labeled "benchmark" with a source, or "hypothesis".
- [ ] Every unverified item carries the unverified marker.
- [ ] The country checklist is complete for each country in the pass.
