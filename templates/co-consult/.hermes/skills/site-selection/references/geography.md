# Geography Handling

This file holds the geography rules of the `site-selection` skill: the Korea default, the verification route for six Korean points, the mapping of Korean data feeds to criteria, and the overseas source-pack template. Read `SKILL.md` first.

## 1. Korea as the default

- Geography is an intake field at S0. The default value is Korea (`KR`).
- Start from the country profile `docs/countries/KR.md`. The profile is advisory. Verify its content before relying on it.
- A Korea-only run skips S1. National-level criteria become the jurisdiction profile (constant rule in `SKILL.md`).
- The `k-*` skills are Korea-scoped. The workspace registry lists them as country-scoped assets, and a scaffold prunes them from non-Korean projects. Treat them as optional feeds. Never treat them as hard prerequisites.
- The `k-*` skills cover Korean sources only. They hold no overseas data. Do not use them for overseas countries. Do not claim they cover overseas data.
- Operating rule: the `strategy-analyst` states the data need. The PM dispatches the `public-data-analyst` agent. That agent operates the gateways and returns cited data. It makes no domain judgement. The analyst interprets the result.
- The gateway skills need API keys in environment variables: `LAW_API_OC` (`k-law`), `KOSIS_API_KEY` (`k-kosis`), `DATA_GO_KR_API_KEY` (`k-opendata`), `ECOS_API_KEY` (`k-ecos`), `DART_API_KEY` (`k-dart`), and `KRX_API_KEY` (`k-krx`). When a key is missing, mark the input "unavailable". Fall back to a cited public report. Tag the fallback unverified. An unverified item never closes a gate.

## 2. Korean feeds mapped to criteria

| Feed | Criteria it can feed | What it holds | What it does not hold |
|------|----------------------|---------------|-----------------------|
| `k-law` | `LND-02`, `LND-03`, `LND-06`, `INF-03`, `INF-04`, `INF-06`, `INF-10`, `ENV-01`, `ENV-05`, `PRK-01`, `BEN-01` to `BEN-07`, `CST-03`, `CST-06`, `ESG-01`, `JUR-01`, `JUR-03`, `JUR-04`, `JUR-08`, `TAL-07` | Statute, decree, ordinance, administrative rule, precedent, and official interpretation text, with effective dates | Pending bills. Facts about one parcel, one park, or one program budget |
| `k-kosis` | `TAL-01` to `TAL-06`, `TAL-07` (statistics), `MKT-01`, `MKT-03` | National statistics tables found at run time with the search service | A verified regional labour, wage, or industrial table. Cite table IDs found at run time |
| `k-opendata` | `LOG-05` | Customs trade-statistics endpoints verified in the repo | Other portal datasets, which are not verified |
| `k-ecos` | `JUR-02` (FX series), cost normalisation | Bank of Korea macro series, exchange rates, interest rates | Power tariffs, land prices |
| `k-dart` | `PRK-02`, `PRK-03`, `MKT-03` | Corporate disclosures, financial statements | Unlisted operators with no filing |
| `k-krx` | `MKT-03` (listed peers) | Exchange market data | Unlisted companies |

`k-law` exposes the targets `law`, `eflaw`, `admrul`, `ordin`, `prec`, `expc`, `detc`, `trty`, `licbyl`, and `lstrm`. It covers enacted law, not pending bills. `k-kosis` has no verified regional labour, wage, or industrial table. Find the tables at run time and cite their IDs. `k-opendata` has verified customs trade endpoints only.

## 3. Six Korean points: verification routes

The routes below name the feed and the target. The facts themselves are not verified here. The statute names are search seeds written from memory. Treat each as unverified until `k-law` confirms it.

⚠️ Unverified: every statute name in this file. Recommend manual verification through `k-law` (`law` and `eflaw`) before citing.

| # | Point | Criterion | Repo route | What the repo can confirm | Gap and fallback |
|---|-------|-----------|------------|---------------------------|------------------|
| 1 | Land-use zoning rules | `LND-02` | `k-law`: `law` and `eflaw` for statute and decree text at a given effective date, `ordin` for local ordinances, `admrul` for administrative rules. Search seed (unverified): `국토의 계획 및 이용에 관한 법률`. | Statute, decree, and ordinance text and effective date. | The zoning of one parcel is not a statute. Get the authority's land-use certificate (`AU`). No verified land-register dataset exists in `k-opendata`. |
| 2 | Factory establishment approval | `LND-03` | `k-law`: `law`, `eflaw`, `admrul`. Search seed (unverified): `산업집적활성화 및 공장설립에 관한 법률`. | Procedure, thresholds, and article text. | The actual lead time comes from the permit authority (`AU`) and precedent cases (`V6`). |
| 3 | Industrial-complex entry eligibility | `PRK-01` | `k-law`: `law`, `admrul`, `ordin`. Search seed (unverified): `산업입지 및 개발에 관한 법률`. | Statutory entry rules and local ordinances. | Park-specific tenant criteria sit in the operator's notices. Get them in writing (`AU`). |
| 4 | Grid connection and power-supply capacity | `INF-04`, `INF-05` | `k-law` for the licensing and tariff rules. Search seed (unverified): `전기사업법`. | Rules and tariff structure. | Capacity at a substation is a utility fact, not a statute. Get the utility's written reply (`AU`). `k-opendata` has no verified power endpoint. |
| 5 | Local investment subsidy schemes | `BEN-01` to `BEN-07` | `k-law`: `law` and `eflaw` for national tax and subsidy statutes, `ordin` for municipal investment-attraction ordinances. Search seeds (unverified): `조세특례제한법`, `지방세특례제한법`, `외국인투자 촉진법`. | Statutory basis, duration, eligibility text, and clawback text. | Negotiated packages and current budgets are not in `k-law`. Get the municipal letter (`AU`). Score negotiated items low on `BEN-07` until signed. |
| 6 | Metropolitan-area location restrictions | `LND-06` | `k-law`: `law`, `eflaw`. Search seed (unverified): `수도권정비계획법`. | Restricted-zone rules and effective dates. | Local exceptions and quotas may sit in decrees or ordinances. Check `ordin` and ask the authority. |

### Labour-law search seeds for `TAL-07`

Verify each through `k-law`. All are unverified here.

⚠️ Unverified: the statute names below. Recommend manual verification through `k-law` (`law`, `eflaw`, `prec`, `expc`).

| Sub-factor | Search seed (unverified) |
|------------|--------------------------|
| a Hiring and dismissal | `근로기준법`; use `prec` for dismissal precedents |
| b Fixed-term and agency work | `기간제 및 단시간근로자 보호 등에 관한 법률`, `파견근로자 보호 등에 관한 법률` |
| c Hours and overtime | `근로기준법` |
| d Minimum wage | `최저임금법` |
| e Bargaining and unions | `노동조합 및 노동관계조정법`; statistics from `k-kosis` |
| f Severance | `근로자퇴직급여 보장법` |
| g Foreign staff | `외국인근로자의 고용 등에 관한 법률`, `출입국관리법` |
| h Change risk | `eflaw` for enacted changes not yet effective. Pending bills are not in `k-law`: cite an official legislature notice or mark the item unverified and grade C. |

## 4. Marking unverified data

Use this format:

`⚠️ Unverified: [claim]. Recommend manual verification at [source].`

- Apply it to every overseas figure without a source in the source pack.
- Apply it to every Korean statute name, program, or figure not confirmed through `k-law`, `k-kosis`, or an authority document.
- Mark single-source figures "single source".
- An unverified score is grade C at most. An AI estimate is grade D and labelled "approximate".
- An unverified item never closes a knock-out. It leaves the gate open.

## 5. Overseas sites

### Rules

- The target country is an intake field. S1 runs when at least one non-Korean country is in the long list.
- Limit one run to three countries. Split a larger long list into separate runs.
- Build one source pack per country at S1.
- Do not use a Korean value as an overseas default. Do not carry a rule from one country to another.
- Use the `k-*` skills for no overseas data.
- Normalise currency and units by code. State the exchange-rate source and the date. Use `k-ecos` for KRW series. Use the country's central bank for others.
- Keep local-language terms in the original, with English in parentheses. They do not enter the glossary.
- Counsel confirms legal and tax facts before the report is final. Say so in the report.
- Do not give legal advice. Flag each regulatory finding as an item to verify with a qualified local adviser.

### Source classes in priority order

1. Official ministries, regulators, tax authorities, central banks, investment promotion agencies, and statutory databases.
2. Multilateral databases.
3. Authoritative media and research firms.

Use the source-priority ladder of `industry-research-pack` for ranking and cross-validation. Coverage of any class for a given country is unverified until checked.

### Source-pack template

Write one source pack per overseas country. Keep the header short.

| Header field | Content |
|--------------|---------|
| Country and code | Name and code |
| Compiler and date | Who built the pack, and the date |
| Currency and reference rate | Local currency, the reference currency of the report, and the conversion source and date |
| Local-language notes | Terms kept in the original, with English in parentheses |
| Counsel needed | Which legal or tax points need counsel confirmation |
| Gaps | Each gap with the unverified marker |

Then one row per criterion that the country level or the region level scores.

| Criterion ID | Fact or value | Unit | Official source | Document or dataset | Access date | Grade | Verification status |
|--------------|---------------|------|-----------------|---------------------|-------------|-------|---------------------|
| `<ID>` | `<value>` | `<unit>` | `<authority>` | `<name or ID>` | `<YYYY-MM-DD>` | `<A to D>` | verified, unverified, or assumed |

Rules for the pack:

- Fill every country-level criterion in the S1 gates first: `JUR-05`, `JUR-04`, `JUR-02`, `TAL-07` (a to d, f to h).
- Fill region-level criteria at S2: `TAL-01` to `TAL-06`, `TAL-07e`, `ENV-04`, and regional benefit programs.
- Cross-check each key figure against a second source, or mark it "single source".
- Where a source is missing, apply the unverified marker and cap the grade at C.
- Do not fill a gap with an AI estimate presented as fact. An AI estimate is grade D and "approximate".

### Country checklist by stage

Run this checklist in every country. Mark each item "verified" with a source, or "unverified".

| Stage | What changes by country |
|-------|-------------------------|
| S1 | Sanctions and export control. Foreign-ownership and screening rules. Repatriation and currency convertibility. Tax treaties and withholding. National labour rules (`TAL-07`). Data rules. National benefit programs. |
| S2 | Regional labour pool, wage level, and union context. Talent institutions. Regional hazards. Regional benefit programs. Regional location restrictions. |
| S3 | Park or district rules and operator practice. Trade-area data availability (retail). Entity-form options and substance rules (type E). |
| S4 | Land rights for foreign holders. Zoning documents. Utility connection practice. Permit lead times. |
| S5 | Counsel confirmation of legal and tax facts. Currency conversion of all costs, with source and date. |
