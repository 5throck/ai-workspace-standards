---
lang: en
counterpart: business-manual_ko.md
---

# Business Manual — Analysts & Committee Reviewers

> **Language**: **English** · [한국어](business-manual_ko.md)

**Audience**: Analysts, Entity IC / Group IC reviewers
**Not for**: system operators (see `operations-manual.md`) or administrators (see `admin-manual.md`) — this separation is deliberate; merging the three means nobody reads any of them (design section 10.5).

## What This Manual Covers

What to do at each gate, how to read a checklist, where deliverables go, how to interpret RAG grades and Kill Criteria findings, and how to read the market analysis screen (anchor-source basis, region basis, growth legs, geographic grouping, percentage display, corrections, propagation, search diagnostics and assisted source acquisition, deletion policy) and the deals board.

## 1. Your Role at Each Gate

See `docs/governance/process-map.md` for the authoritative deliverable/approver/RACI table. In summary:

| Gate | If you are an analyst | If you are an IC reviewer |
|---|---|---|
| Screening | Build the initial deliverable (site shortlist or target longlist) | Not yet involved |
| Pre-FS | Confirm WACC/hurdle IRR inputs with the deal sponsor; then record the human `pre_fs` GO decision at opportunity scope (ADR-0205) — a person with gate rights records GO/HOLD, agents only propose. No GO → S6 cannot complete and S7 stays locked; a HOLD recorded after a GO relocks S7 (recorded S7 work is kept); unreviewed `ai_draft` verdicts block the GO (ADR-0202) | Not yet involved |
| FS | Complete the valuation, growth projection, and (BF) start the six-validator cross-check | Not yet involved |
| DD | Land every DD finding as a `dd_finding` with `value_impact` (INTEGER, unit = KRW millions — ADR-0061) — never leave a finding as prose only | Not yet involved |
| (S10 deal structuring — between DD and Entity IC) | Record the deal-structure hypothesis (vehicle incl. SPC), complete the four-axis review (tax / liability isolation / financing leverage / exit), and balance the financing plan (sources & uses) — ADR-0106. S11 cannot open without it | Not yet involved — the structure the IC reviews is this stage's output |
| Entity IC | Prepare the IC memo (see template) | Review, confirm or correct the AI-proposed RAG grade **with a reason if you correct it**, approve/reject/request more work |
| Group IC | Support the ranking discussion if asked | Rank this proposal against concurrent `group_agenda` entries; decide approved/rejected/**conditional** |

## 2. Reading a Checklist

Checklists mix mandatory and recommended items (`mandatory: true/false` per item — see `checklists/*.yaml`). A mandatory item blocks the gate without an active waiver. A recommended item's absence just needs a stated reason, not a waiver.

## 3. Reading a RAG Grade

- **Never take a single overall color at face value** — read the six-dimension breakdown. A Green overall requires *all six* dimensions Green, including data confidence.
- **Data confidence caps everything.** If you see Amber overall with a strong financial dimension, check data confidence first — a B-grade proxy chain caps the whole assessment at Amber regardless of how good the numbers look.
- **The rationale line tells you which rule fired**, not just the color. If it doesn't, that's a defect — flag it.
- **An Amber grade should tell you what would raise it.** "Data confidence B" is not actionable; "confirm direct shipment data to reach A" is.

## 4. Kill Criteria

A Kill Criteria hit halts the project. It is not advisory. See `policies/group/neb-policy.md` §4 for the binding list. Overriding one requires an explicit Group IC decision — no analyst or single reviewer can waive a Kill Criteria unilaterally.

## 4.1 Overseas Company Financial Data (implemented 2026-12-15)

Financial data for an overseas company comes only from official filings — for example SEC EDGAR for a US company — not from estimates, aggregator sites or general web pages. Every figure shows its filing source and filing date. If no official filing is available, the figure is recorded as missing (`미확보`) and is not filled with an estimate. This feature is **available** in the product (implemented 2026-12-15). Details: ADR-0218 and `docs/designs/2026-12-15-overseas-financial-sourcing-design.md`.

## 4.2 Market Geography: Domestic vs Global (implemented 2026-12-15)

When you start an S1 market analysis you must say which market the analysis is about: **domestic (Korea)** or **global**. The choice is recorded on the analysis and cannot be both. A re-run also confirms the market geography first — the stored choice is preselected and can be kept or changed. Changing a stored choice requires a reason, which is written to the audit log. A legacy analysis with no recorded geography declares domestic or global explicitly before the re-run. This feature is **available** in the product (implemented 2026-12-15).

- **Why it matters.** A domestic run and a global run are different populations. Mixing them is how a global market size ends up being compared with a Korea-only anchor, which makes the numbers look comparable when they are not.
- **Sources.** A domestic run uses only figures published for the Korean market, and a global run uses only global figures. A domestic run that has no Korea-specific source **stops and says so** — it does not scale a global number down to Korea, and it does not fall back silently.
- **External source required.** Without an external data source — a verified web-research source or a human-recorded external reference with base year, base size, market geography and source — the analysis does not proceed. An LLM prior or recollection is never used as an anchor, growth fallback, region prior or justification for equal weights. With zero external candidates the run fails with `data_source_required` (`시장 분석 자료 필요`) and **creates no new version**. The list and report show the needs-data state, the required-materials checklist (market scope, base year, base size, CAGR, source name, source URL, market definition/scope evidence) and the external-reference form; register a reference and re-run. Existing ungrounded versions are quarantined, not deleted; if a grounded version remains, it stays as the active version with a needs-data notice.
- **Period horizon and legacy references.** A candidate's basis year is limited to forward +5 years from 2026 (2027–2031; 2031 requires the source's own CAGR) and backward −4 years (2022–2025). A legacy external reference missing base year, base size or market geography is never backfilled and blocks re-analysis; use the `레거시 참조 폐기 후 재분석` button in the screen to retire it (record-preserving, audited) and then re-run.
- **One source.** One adopted source determines the anchor, the growth rate and the external outlook. Figures from different sources are not mixed and are not averaged; if the numbers do not reconcile, the analysis is not saved and the reason is recorded.
- **What changes in a domestic run.** You see a single region (Korea) with segment columns instead of a region split, no region prior, and a simplified national growth rate with the mode shown. The qualitative sections (competitors, demand projects, regulation) list Korea-only content, and each section shows which market it covers.
- **Region-total label.** The row summing regionally split markets is labeled **`총합`** (English UI `Total`) rather than global; the yearly-share total row reads `총합 ($B)` (`Total ($B)`). Market-scope labels (`국내(한국)` / `국외(세계)`) are separate and unchanged.
- **Country data in S2.** Where the adopted source publishes country-level values, they are stored and S2 offers those countries when you derive an entry market — only countries with stored data, each value labelled as stated by the source or derived by us, with its source and year.
- **S2–S8 S1 baseline.** One S1 version pinned on the opportunity is the canonical baseline for S2–S8. A newer completed S1 version does not automatically move the link once an entry-market derivation, route decision, target, gate decision or business-case model exists; the S1 reference banner shows the difference from the latest version. Changing the baseline is an explicit human re-baseline (rebase, re-derivation and gate acknowledgement enforcement are scheduled for Phase 2). Details: ADR-0220 and `docs/designs/2026-12-15-s2-s1-version-linkage-design.md`.
- **Not in scope yet.** There is no combined domestic-plus-global report, and no dedicated country screen. Details: ADR-0217, ADR-0219, ADR-0221, ADR-0222 and the design documents.


## 5. Where Deliverables Go

- IC memos: `templates/deliverables/ic-memo-template.md`.
- DD findings: recorded against the applicable `dd_finding` schema, linked to `assumption_key`.
- Meeting outcomes: `memory/meeting-*.md`, with action items routed per the design's explicit rule — no action item without an owner and a landing location.

## 6. Brown Field Special Topics — Evaluation Order

Per meeting M5, the six mandatory validators resolve in this order when you're assembling the valuation: (1) antitrust + HR integration cash-flow-schedule effects, (2) customer retention + incentive revenue/cost build, (3) certification transferability **last**, since a non-transferable certification can strip the entire acquisition premium and must not be computed against a valuation that already assumed it.

## 7. Committee Meetings (Dialogue Form)

Committee deliberation runs as a **turn-based dialogue meeting** between AI seats (ADR-0204). It is not a meeting of people, and its output (a `proposal`) is not a decision. Gate approval and the investment decision stay with humans.

- **Default engine**: the dialogue engine is the default for new meetings (owner decision, 2026-11-21). With `CO_NEWBIZ_COMMITTEE_ENGINE` unset it resolves to `turns`. An operator who sets `CO_NEWBIZ_COMMITTEE_ENGINE=rounds` opts back into the earlier round engine (one position paper per seat per round); see the operations manual §3.1. Meetings already convened keep the engine they started with. A history row shows a "`대화형`" (dialogue) badge for dialogue meetings.
- **Attendance and voting**: for each agenda issue the chair picks 3-5 seats and records a reason for each. Seats with veto or mandatory-review authority (the risk seat) are always included. Seats address each other by display name and ask, answer, and rebut. Only that issue's participants vote on the consensus proposal; a seat that did not take part is shown as "`불참`" (absent) and is never counted as agreement.
- **Following progress**: after you convene, the page shows a one-line status (issue i/n, the current speaker, turn count, elapsed time). The meeting window opens only when you click "`회의 보기`" (view meeting). It follows the newest turn; when you scroll up it pauses and offers "`최신 발언으로` (`새 발언` N`건`)" (jump to latest, N new turns). Closing the window does not stop the meeting.
- **Human seats**: in a hybrid meeting ("`라운드별 인간 입장 포함`"), a human turn shows "`내 차례`" (your turn) with a countdown: 3 minutes per turn and 20 minutes per meeting. A turn that times out is recorded as no response. Submitting a turn needs analyst permission or above.
- **Interrupted meetings**: if a meeting stops (for example a server restart) the page shows "`회의 진행이 도중에 끊겼습니다`" with "`멈춘 안건부터 다시 시작`" (restart from the stopped issue). The minutes of a resumed meeting note "N`번에 나눠 진행`" (held in N sittings).
- **Minutes**: a finished meeting opens through a single "`회의록 보기`" (view minutes) button, with "`회의록`" (minutes) and "`전체 발언`" (full transcript) tabs. The minutes list each issue's attendees and selection reasons, key exchanges quoted verbatim, the consensus proposal, the vote tally including absent seats, seat recommendations, dissent verbatim, open items, and appendices (full transcript, interrupted attempts); a `.md` download is available. A person with analyst permission or above confirms the minutes. Meetings held before the dialogue engine keep the earlier minutes format.
- For screen-level reading steps see the in-app guide page "S4 `진출방식 결정`", sections "`위원회 회의 진행 보기`" and "`위원회 회의록 읽기`".

## 8. Reading the Market Analysis Screen (S1)

S1 stores a versioned market-sizing matrix: a total anchor, a region split, a segment mix, and a cell
per region × segment with its own growth rate and scenario band. The rules below are what the screen
now says about that matrix, and what you are expected to do with each statement.

### 8.1 Where a region weight came from

Every region row states its own basis, and the report header states the run's.

- **A cited source.** The header reads `External prior: {source} ({year}) — the source closest to the
  anchor`, and the region table gains three columns: `External prior ({source})`, `Model estimate`,
  `Difference` (for example `−0.50%p`, `+12.40%p`). The prior is one named source taken from the market-size
  anchor's own evidence pool — the source had to publish a regional split on a revenue basis, cover all
  six regions, sit within two years of the anchor, and describe the same market (its own total within 50%
  of the anchor). The screen says it plainly: where a region follows the prior, the figure is **quoted
  from that source, not estimated by us**; only adjusted regions are model estimates. Sources are never
  averaged into a synthetic prior.
- **No basis given.** A region that moved more than 10%p away from the cited source
  without a reason carries the `No basis given` chip. The value is kept as it is — it is not snapped back
  to the source — so read it as an assertion the model made and did not defend. The system asks for a
  reason once; if none arrives, the chip stays.
- **Not benchmarked.** The header reads `No source carried a usable regional split — these shares are a
  model estimate with no external benchmark` and the region rows carry `Not benchmarked`. No source near
  the anchor published a split that passed the admissibility keys. The run still completes, deliberately:
  most industries' anchor sources do not publish a geography. The limitation sentence and the lower
  grade on the allocation section say the same thing as the chip.
- **Sources in conflict.** When two admissible sources of the same tier disagree by more than 15%p
  on any region, the header reads `Sources in conflict — {A} and {B} differ by {n}pp on
  a region; {A} used, pending human adjudication`. Both splits are stored and named; nothing is averaged;
  the run continues and the adjudication is yours.

The adjustment column (`Key adjustments`) says the same per row: the sentence leads with where the weight
came from — a quotation from the named source with its deviation, a model adjustment away from that split,
an unexplained departure, or a no-benchmark estimate — and only then adds the model's own sentence. Only a
legacy fallback artifact is described as an even split that was adjusted.

The system does not fabricate an equal split. Equal weights across every region with an identical mix in
every region are refused at save time unless a named source genuinely published equal shares. So equal
weights on a screen mean one of two things: the version is an old fallback artifact (8.2), or the source
really said so.

When a version says `Not benchmarked`, you have two honest options. Have the run point at a source that
publishes a regional split — the prior can only come from the anchor's evidence, so a run with no external
research configured is always ungrounded — or accept the model estimate knowingly and say so in the gate
proposal's reason, because the screen, the limitation list and the allocation grade all record that it
was not benchmarked.

### 8.2 A version created before this change

A version produced before the region-basis rule may still show shares that were manufactured by the old
uniform fallback. It opens with a red banner: `This version is a uniform-fallback artifact — do not use it
for analysis`. The body states why — every region weight identical, the segment mix byte-identical in
every region, so the version carries no information about regional or segment structure.

- Do not quote such a version in a memo, a valuation input or a gate proposal.
- Press `Re-analyze`; the new version is derived by the current path and becomes the version this screen
  shows (`Re-analysis started — the new version will appear here when it completes`). The old version
  stays in the version list; it is not rewritten.
- The banner is computed when the version is read, so it cannot be dismissed. It disappears when the
  version it describes is no longer the one you are reading.

### 8.3 Growth across a turning point

Most series yield one growth rate for the whole period, shown exactly as before. When a series turns
decisively, the screen reports the legs instead of an average, with the turn year: `break at 2028 — recent
leg only (see legs) — 2026→2028 −7.8% · 2028→2030 +29.6%`.

- The rate printed before that label is the **last leg only**, never the whole period.
- A turn is adopted only when it is decisive: at least three points in each leg, opposite trend signs, a
  60% or better fall in fit error against a single trend, and a second-leg travel at least 30% of the
  first. A one-year wobble does not split a series.
- Why the single number is withheld: a rate averaged across a reversal is true at no point in the series.
  One measured example reads `+2.1%` for the whole period where the series actually ran `+17.3%` and then
  `−11.2%`.
- How to read it: take the leg that covers the period your business case underwrites. If you underwrite
  the post-turn leg, say so explicitly in the gate proposal and do not quote the last-leg figure as "the
  growth rate". Do not reduce the legs to one number for a summary — that is the error the screen is
  refusing to make.

### 8.4 Correcting a stored version

A correction changes **inputs only**: the anchor, a region weight, a segment mix, a per-cell CAGR, and a
per-cell scenario band. The server re-derives every cell with the same functions the pipeline uses,
recomputes the derived numbers (bottom-up CAGR, 2030 size, external-reference gap, region shares,
degenerate groups), re-runs the consistency check, and saves only if it passes. Nobody types a cell's size
or a derived total.

- **Preview, then save.** `Compute preview` shows the before → after tables: `Region allocation (before →
  after)`, `Cells (region × segment, before → after)`, the summary totals, and the consistency result.
  `Save correction` is enabled only when the preview is consistent **and** the request is exactly the body
  you previewed — change any field afterwards and the preview is discarded, so a save cannot happen from a
  state nobody looked at.
- **Weight and mix changes renormalize the rest** proportionally; the moved values are marked
  `renormalized` in the preview and carry a machine note in the adjustment column saying renormalization
  moved them, so a pre-correction sentence never sits next to a post-correction number.
- **A band override can be withdrawn** as its own action (`Remove override`). Both bounds are required to
  set one (0 or more, `down ≤ CAGR ≤ up`, `up` 25% or less); an out-of-range override is rejected, never
  clamped. Withdrawal is recorded as a removal, not as a band of zero.
- **Every correction appends a new version.** The version it started from is never mutated. The new
  version carries the change record — sequence, author, time, your reason, each change old → new, what
  renormalization moved, what was recomputed — and its changelog gains one line.
- **Change history** is a read-only section of the report (`Human correction history ({count})`): one
  entry per correction in order, with author, reason and change kinds. It reads the values stored with the
  version, so it cannot drift from the numbers.
- **Generated before the correction** chips mark the LLM narrative and the driver proposals. A correction
  does not regenerate text: those sentences explain the pre-correction numbers, and the next re-analysis
  regenerates them.
- Analyst role or above is required. A base version that is no longer the latest, or an analysis that is
  mid-re-run, blocks a save — reload and correct again, so two people cannot silently overwrite each
  other. A correction never changes the segment axis; axis changes come only from a re-analysis.

### 8.5 Propagation to linked industries

A correction raises one notice per industry linked to the corrected one in the value chain, at depth 1
and 2. Nothing is rewritten silently: the correction writes notice rows only, and the sole path that
rewrites another industry's numbers is a re-analysis a person starts.

- **Direction decides the kind.** If the corrected industry is the receiving industry's **customer**
  (forward or forward-two), its anchor and CAGR feed that industry's prompt context and sensitivities, so
  the notice reads `Update needed`. If the corrected industry is its **supplier** (backward or
  backward-two), no number flows into it and the notice reads `Reference` — informational, no re-analysis
  urged, still dismissible.
- **Each notice shows** the industry that holds the changed value, the before → after figures (anchor,
  bottom-up CAGR, cell-weighted mean CAGR), the relation and the depth; a chained notice also names the
  origin. Whether re-analysis brings a gap under the noise band is an estimate and is labelled as one —
  `verify after re-analysis`.
- **Resolve it one of two ways.** `Reflect by re-analysing` starts the re-analysis (the notice moves to
  re-analysing, then applied). `Dismiss` requires a reason in one sentence. Settled notices stay in a
  collapsed list (`Settled notices: {count}`) — they are never silently removed.
- **Submit several at once.** Open `Update needed` notices can be selected and sent as one batch (`Reflect
  all ({n})`). At most five industries per batch — one industry is one job — and the panel shows per-
  industry progress (`Waiting · Running · Done · Failed`) together with the batch's estimated call ceiling.
  Over the cap the batch is refused, never truncated.
- **A failed re-analysis** leaves the notice open with the failure recorded; retry it or dismiss it with a
  reason.

### 8.6 Segment references and the axis remap

The segment axis belongs to one version and is re-derived on every re-analysis, so a code that was valid
in v3 need not exist in v4. The structure tab also states where the axis itself came from: `Adopted from
the source — {source}`, `Research-based segmentation — sources: …` with the note that it is **not a
segmentation the source states**, a `Generic default — no basis`, or `Basis not recorded` for a version
stored before the label existed. Read a research-built axis as our judgement, not a quotation.

- A target-scope segment code the pinned S1 version does not define is **refused on save** — the same
  treatment the region list already receives. The refusal names the code and the version's axis, and
  changes nothing; entry-market step tags, which are copied from the target scope, inherit the rule.
- Rows saved before that gate still read. They are marked stale — `Segments missing from this version
  ({version}): {codes} — please select again` — and when the link moves on to a newer version the read path
  also reports the last version in which the code was valid. Read stays open; only a rewrite with the code
  is refused.
- The **remap tool** carries stored references onto a new axis. A person states the mapping (old code → new
  code); no mapping is inferred, one old code cannot be split into two, and unmapped codes are not dropped
  silently — dropping them is an explicit choice that is recorded. Preview, then apply. Only the two
  stored reference places move (target-scope segments, entry-market step tags); the matrix and its cell
  values are never touched.

### 8.7 Anchor sources — only distinct cited sources count

Step 2 splits the anchor's evidence into two classes. A **verified source** is one whose real URL the
pipeline fetched and matched to an excerpt it retrieved. **Model recollection** is a name the model
supplied from memory — with no link at all, or with a link the pipeline never fetched; a URL the model
wrote is a claim, not evidence. Recollection entries stay in the list, labelled
`Model recollection — citation unverified` (`모델 기억 — 근거 미확인`), and never enter the median, the
mean, the outlier pass, or the source count.

Sources are counted by URL identity, so the same document under two labels, or with tracking parameters
attached, is one source. A merged duplicate stays visible, struck through, with a note naming the entry
it was merged into.

The anchor states how many distinct verified sources it rests on. The label appears in the step-2
summary, at the top of the size tab's step 2, in the anchor section-confidence note, and in the S2
entry-market draft prompt:

| Label | What it means | What to do |
|---|---|---|
| `No external source — model estimate` | 0 verified sources; the total is the model's own median estimate. | Do not read it as triangulated. Treat it as an explicit estimate and say so in the gate proposal's reason. |
| `Effectively a single source — not cross-checked` | 1 distinct verified source. | The total restates one document. Quote it as that source's figure, not as consensus. |
| `Effectively 2 sources — cross-check insufficient` | 2 distinct verified sources. | A cross-check that fell short; look for a third source before relying on the total. |
| `N verified sources — cross-checked` | 3 or more distinct verified sources. | The anchor is triangulated; cite it as a cross-checked total and keep the source list. |

### 8.8 Demand pipeline and regulatory environment by geography

The 4-B demand pipeline table and the 5-B regulatory environment table are grouped **domestic (Korea)
→ overseas by region → unclassified**. Domestic is a single group — Korea, judged by the client's or
project site's location in 4-B and by the jurisdiction the regulation applies to in 5-B. Overseas is
split by the six matrix regions — China, Asia (excl. China), North America, Europe, Middle East &
Africa, Latin America / other — with only regions that hold entries shown. Each group heading carries
its count (`Domestic (3)`, `Overseas (5)`, `North America (2)`, `Unclassified (1)`); the columns and
cells inside each table are unchanged, and the group counts add up to the section total.

In a **global** analysis, **Korea-only rows are hidden**: a row whose recorded scope is domestic, or
whose jurisdiction/text is Korea-only, is not shown in a global report. A global programme row that is
explicitly recorded with scope `global` and carries a Korea role stays visible.

An entry whose geography cannot be established goes to **unclassified**. Geography is never inferred
from language, company name, project name or jurisdiction text in general; for a legacy row stored
before geography tags existed, a global read may apply only the explicit keyword/label mapping when
it identifies exactly one overseas region, and any row spanning several regions or matching no region
stays **unclassified**. Nothing else is guessed. The unclassified group is shown only when it is not
empty; its entries count in the section total but in neither domestic nor overseas. A version stored
before geography existed says so in one line (`This version carries no domestic/overseas classification — the full list below is shown in its stored order.`)
and shows the flat table, with no empty groups invented.

Grouping and hiding are **display only** — the stored version payload is not changed. Domestic analyses
and legacy domestic displays are unchanged. (Design `2026-12-14-s1-geographic-splits-design`.)

### 8.9 Reading percentages on screen

Every percentage on screen is shown with **two decimals**, whether it is a rate (a CAGR), a share (a
region weight, a segment mix, a market-share column) or a comparison figure (a gap percentage or a
deviation in `%p`). `%` is a rate or a share; `%p` (percentage points) is the difference between two percentages and
is never interchangeable with `%`. A missing value is shown as `—`, never as `0%` — `0.00%` is a measured
zero. Dense charts use fewer ticks, not fewer decimals. The rule and its worked examples are in
[`docs/guidelines/number-format.md`](../guidelines/number-format.md)
([`number-format_ko.md`](../guidelines/number-format_ko.md)).

### 8.10 Search diagnostics and assisted source acquisition

When an S1 run ends in `data_source_required` (or a retained notice sits above a still-valid version), the
notice carries a collapsible `View search diagnostics` panel, readable by viewers and analysts alike.

- **What the diagnostics show.** Failure causes, the locale used (`gl`/`hl`, and a note when an
  unrecognised country fell back to the default), each search round with its queries and origin
  (deterministic template, LLM expansion, domain target, user keywords, citation tracking), provider
  status per query (success / empty / quota exceeded / blocked / HTTP error / no key / disabled /
  unavailable, with HTTP code, circuit-open and result count), skipped candidates and their localised
  reasons (robots.txt, inaccessible, quote not found, quote mismatch, scope mismatch, period out of
  window, FX rate/date missing, duplicate republished, PDF empty/extractor unavailable, unresolved,
  budget exhausted, candidate cap, and extraction validation reasons), candidate source URLs with
  publisher/category/credibility tier/optional quote and citation lineage (`Citing document → Original
  source verified` or `could not be verified`), and totals. When no diagnostics were stored the panel
  says `No search diagnostics were recorded.`
- **Assisted search (`Find sources · assisted search`, analysts and above only).** Enter a public URL of a
  web page or PDF and press `Extract from this source`; or enter up to three comma-separated keywords
  (each 120 characters or fewer) and press `Search again with keywords`. Results list candidate sources
  with `Quote verified in source` / `Quote not verified` chips, skip reasons, category/publisher and a
  quote preview; warnings are shown as chips; extracted quotes appear in a list. Selecting `Extract from
  this source` on a candidate fills **only empty** fields of the external-reference form immediately
  below (market scope, source label/URL, base/target year, base/external size, CAGR) — it never
  overwrites a value you typed and shows `Extracted values were filled into the form. Review and record
  them.` **Nothing is saved or re-run automatically:** review the form, press `Record`, then start the
  rerun (`Re-analyze after recording`). After a keyword search, `Re-analyze with these keywords` opens the
  shared rerun flow with those keywords (max 3); they are stored on the analysis until a successful run
  consumes them (a failure keeps them for retry) and audits record only count and a short hash.
- **Boundaries.** Only public pages are fetched; login, paywalls and paid reports are never bypassed,
  robots.txt Disallow is respected and only short quotes (≤500 characters) and metadata are stored or
  displayed — fetched full text is never saved or logged. HTTP errors show a short message (for example
  `Too many requests. Try again shortly.` for the per-user rate limit), and failed extraction never
  changes the analysis's `data_source_required` status or version number. Search vendors currently
  configured are the existing web providers (Tavily, Brave, Serper, DuckDuckGo, Playwright); Naver Search
  and the Korean public-data APIs (DART/KOSIS/ECOS/data.go.kr) are not wired into S1 search.
- **Trusted source domains (admin-managed).** S1 search uses a trusted source-domain registry that
  administrators maintain at `/admin/source-domains` (menu `Source domains`). Only active
  entries are used, and only as hints — query targeting, a ranking bonus and the last-resort Playwright
  fallback. The registry is **never an exclusion filter**: results from unregistered domains remain valid.
  Domains are normalized to lowercase hostnames and must be unique across active and inactive rows; an
  entry is deactivated (`active=false`), not deleted. The registry includes major official
  financial-disclosure and company-registry sites (the `financial_disclosure` category, for example DART,
  KIND/FSS, SEC EDGAR, EDINET, Companies House and others). Admin edits take effect on the next search,
  and the shipped JSON registry is the fallback only when the table is missing or empty — when all active
  rows are deactivated the registry is empty, not refilled from the seed. Administration details are in
  the admin manual section 6.4.

### 8.11 When an external forecast is rejected (amber warning)

During step 5-B the pipeline tries to read a forward forecast from the primary source's own report. Two
deterministic gates can reject an extracted forecast item; the version still saves, but **without an
external forecast gap**, and the screen shows an amber warning card instead of a zero or plausible gap.

- `Forecast extraction did not match the primary source identity and was excluded` — the extracted item
  was not from the same report (strict URL/report-ID identity; another report from the same publisher or
  a generic publisher label does not count). Warning code `forecast_source_mismatch`.
- `Forecast extraction conflicted with the primary source CAGR and was excluded` — the item's implied or
  stated CAGR differs from the primary source's own CAGR/size by more than the 1.5 pp/year coherence
  tolerance. Warning code `forecast_incoherent`.
- Open `View detail` under the warning to read the exact base size/CAGR/target size figures that caused
  the rejection. Rejected items are never used for the external forecast gap or calibration. When you
  see this warning, treat the version as having **no external forecast comparison** — do not record a
  zero gap, and note the warning in the gate proposal if an external comparison was expected. The same
  codes appear as chips on the relevant section header.

### 8.12 Deleting an S1 industry

The `Delete` action on an S1 industry row is analyst-and-above only and irreversible; the confirmation
dialog states the actual scope. The server applies three tiers:

- **Unused S1 industry.** The industry, its analyses and versions (including quarantined versions),
  external references, run failures, waivers, propagation rows, calibration results, country
  observations/remaps, value-chain/proxy links (retired and legacy rows too), project-industry bindings
  and other S1-owned rows are deleted together in one transaction. An audit row `industry_delete`
  records each table's cascade count.
- **Unpromoted S2/S3 derivative work only.** Opportunities derived from the industry that have not been
  promoted to a project (matched by industry link, legacy market-scope name, or S1 version references)
  and their transitive derivative rows (route decisions, brownfield targets/evaluations, synergy,
  entry market, target scope, sketch, establishment steps, decision/intake rows, simulations) are
  deleted with the industry in the same transaction; the confirmation dialog warns you first and the
  audit row records the counts.
- **Promoted or confirmed usage blocks deletion.** If a promoted opportunity/project, a confirmed
  business-case model, a gate decision baseline, or a promoted entry market uses the industry's S1
  baseline, the request answers 409 `industry_in_use` with a usage list and **nothing is deleted,
  unlinked or nulled** (the promoted opportunity's market scope is no longer detaching the industry).
  The screen shows the refusal message; resolve the downstream usage first (or archive the project
  through the project flow) if deletion is truly intended. An industry with a running analysis or
  protected rerun answers 409 `analysis_running` until the run completes.

## 9. The Deals Board

`/deals` shows every deal — opportunities (S1–S7) and projects (S8–S12) — on one page, grouped by when it
was **registered**.

- **Grouping by registration month.** Cards sit in year → month groups, newest group first, each header a
  button that states the count. Registration is immutable, so a card never moves between groups; grouping
  by an axis that moves would lose your place whenever a group is collapsed. Dates are read in Seoul time;
  a card with no usable date goes into a last `Date unknown` group.
- **Only the newest month with cards is open** on first load; every other group is collapsed, past years
  included. An empty month is not rendered, so a quiet current month opens the month before it.
- **Period selector.** The scope defaults to `This year`; chips switch to all, a year, or a month, and above
  twelve month chips the row becomes year and month selects. A scope with nothing registered offers
  `Show all periods`.
- **Sort** offers newest registered, oldest registered, name, and `Recent activity`. The activity sort
  orders cards **inside** a group by the newest recorded gate decision — the note under it says `Groups
  stay by registration month`, because a group must not shift under a collapsed header. A card with no
  recorded decision sorts after every card that has one.
- Search stays global and opens every group that matches; clearing the query restores your own folds. A
  wide month renders 24 cards and then `Show more ({n} left)`.

## 10. Reading the S8 Business Case Screen

The S8 financial lens reads the case with the following inputs and labels (designs `2026-12-17-s8-working-capital-cash-flows-design` and `2026-12-17-s8-automation-toolkit-design`):

- **Utilization (ramp-up).** Default 40, 70, 75, 80 and 85% in Y1–Y5; later unspecified years stay at 85%. Explicitly saved yearly values are kept, and a blank cell keeps its year position (it is not shifted forward).
- **Profit tax (opt-in).** The `profit_tax_mode` select is off by default. The `2026 Korean schedule` mode applies the 2026 ordinary domestic corporation bands — national 10/20/22/25% and local 1/2/2.2/2.5% at 200 / 20,000 / 300,000 KRW-million thresholds — separately to the positive annual operating-profit proxy. The proxy is operating profit before capex, working capital, financing and exit and omits depreciation, loss carryforwards, tax credits, relief and group allocation; the WACC tax rate is not a cash-tax rate. The custom mode takes one flat national and one flat local rate (0–100 each), saved together with the rationale; it never infers a jurisdiction.
- **Working-capital schedule.** Comma-separated KRW-million amounts (up to 50; the first value is Y1). Positive values are outflows, negative values are explicit releases, zero applies when a year has no amount, and there is no implicit terminal release. The schedule is fixed across simulation draws and shown as its own row in the `재무분석` annual table; profit taxes appear there as separate national and local rows.
- **Deterministic vs stochastic results.** The scenario comparison still shows stochastic `NPV p05`/`p50`/`p95` from the seeded run; the p50 cell also shows `deterministicNpv` when present. Deterministic NPV comes from the deterministic cash flows, and IRR and discounted payback are computed from those deterministic flows. Never read the stochastic p50 as the deterministic NPV or vice versa.
- **Review automation (read-only decision support).** Run from the repository root; the commands never write assumptions, adoptions or gate verdicts:
  - `bun scripts/co-newbiz/s8-compare.ts --project <id> --growth ...` — deterministic NPV/IRR/payback and tax/working-capital rows; add `--sensitivity` (p05 decomposition), `--breakeven` (p05=0 thresholds), `--reconcile` (persisted scenario rows vs current inputs) and `--iterations N` (same seed, another sample size).
  - `bun scripts/co-newbiz/s5-staffing-check.ts --project <id>` (or `--opportunity <id>`) — staffing-plan salary/on-cost/source completeness.
  - `bun scripts/co-newbiz/gate-precheck.ts --project <id> --gate <gate>` — gate blockers, human acknowledgements, unassessed kill criteria and WACC state.
  - `bun scripts/co-newbiz/wacc-tax-check.ts --project <id>` — WACC/hurdle confirmation and tax-rate consistency.
  - `bun scripts/co-newbiz/staleness-report.ts --project <id>` — S2 entry-market chain, S5 pin and S8 reconciliation staleness.
  - `bun scripts/co-newbiz/execution-brief.ts --project <id>` — explicitly marked execution-brief draft.
  A flagged figure or stale row is a prompt to re-run the affected calculation and `--reconcile`, not an automatic correction.

## 11. Related Screens

- `/deals` — the deals board described in section 9.
- `/flows` — stage-flow visualization with a dry-run lane (ADR-0183).
- UI language switch — ko/en message catalogs behind cookie-based locale negotiation (ADR-0184).
- `/wiki` — in-app viewer for the user-manual wiki. **Approved design, implementation pending** — the user manual `/wiki` is to be based on the training demo scenarios in ko/en/ja, subject to the wiki structural detail-floor/no-regression gate (ADR-0236/ADR-0238, `docs/designs/2026-12-19-training-demo-scenarios-design.md`).
- [`mcp-user-guide.md`](mcp-user-guide.md) — connecting an AI client (Connected Apps screen, personal API token).
