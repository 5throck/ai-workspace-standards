---
lang: ko
lang_reason: source-material
translated_from_hash: 81b463e3adaa42b8d5ccf446219601484b1df0b03f975291e7bbf89d94b8a5ee
---


# co-newbiz

> **언어**: [English](README.md) · **한국어**
> **상태**: ⚠️ Beta — v0.1.0

신사업 검토를 위한 AI 팀이자 시스템입니다. 신사업 개발의 규정·절차·가이드라인·체크리스트와 그 운영을 맡고(축 A), 이를 시스템으로 만들어 유지하며(축 B), 그 위에서 실제 딜 검토를 합니다(축 C). Green Field(신설)와 Brown Field(M&A)를 다루며, 직접 시장 데이터가 없는 산업은 대리 연쇄(proxy chain)로 수요를 추정합니다.

실행되는 애플리케이션을 함께 담은 첫 템플릿입니다. Bun 위의 Next.js 웹 서비스와 SQLite, MCP 서버, Python 엔진, Docker 파일이 들어 있습니다.

## 개요

### 새 프로젝트가 받는 것

| 구분 | 내용 | 프로젝트 업그레이드로 갱신 |
|---|---|---|
| 팀 | 에이전트와 스킬 | 갱신함 |
| 애플리케이션 | `app/`, `db/`, `mcp/`, `packages/`, `python/`, `docker/`, `tests/`, 앱 스크립트 | 갱신하지 않음. 생성할 때 한 번 복사 |
| 회사 콘텐츠 | `policies/`, `checklists/`, `templates/`, `legal-signoff/`, `process/`, `glossary/` | 갱신하지 않음. 프로젝트 소유 |
| 참조 데이터 | `procedures/`, `industry-profiles/`, `region-profiles/` | 새 파일만 추가. 기존 파일 유지 |

데이터베이스는 배포하지 않습니다. 새 프로젝트는 첫 실행 때 자기 데이터베이스를 만듭니다.

### 실제로 쓰기 전에

초기 데이터에는 원본 프로젝트가 승인한 기준값과 평가 규칙이 들어 있습니다. 결과를 사용하기 전에 회사 기준에 맞는지 검토하세요.

## 빠른 시작

전체 절차는 [docs/user-guide_ko.md](docs/user-guide_ko.md)를 보세요.

```bash
# 워크스페이스 루트에서
bun scripts/new-project.ts "my-newbiz" --variant co-newbiz --country KR

# 새 프로젝트에서
docker compose build
docker compose up -d
```

첫 실행 때 초기 `admin` 비밀번호를 데이터베이스 옆 파일에 씁니다. 첫 로그인에서 새 비밀번호를 정해야 합니다.

## 팀 미션

**미션:** 신사업 개발의 규정을 맡고, 이를 시스템으로 운영하며, 그 위에서 딜을 검토합니다.

### 검토 흐름

S1 시장 분석부터 S12 사후 관리까지 12단계 스테이지 게이트입니다. `process/flow.spec.yaml`이 기준입니다. AI 에이전트는 제안만 하고, 모든 게이트 결정은 사람이 합니다.

## AI 팀 소개

PM이 유일한 진입점입니다. 네 도메인 리드(`process-governance-manager`, `platform-lead`, `industry-lead`, `region-lead`)가 설계와 검토를 맡습니다. 전체 구성은 [AGENTS.md](AGENTS.md), 스킬 목록은 [skills/SKILLS.md](skills/SKILLS.md)를 보세요.

| 에이전트 | 역할 | 티어 | 모델 |
|-------|------|------|-------|
| **PM** | Orchestrates multi-agent workflows and enforces the PM Gateway quality gates | medium | inherit |
| **antitrust-agent** | Antitrust and merger-control review — market definition, HHI calculation, multi-jurisdiction filing determination, gun-jumping compliance, and remedy scenario modeling | high | inherit |
| **backend-engineer** | Next.js Route Handler API, authentication, the MCP server (REST-client-only), the analysis-engine CLI, and the monitoring/alerting pipeline | medium | inherit |
| **brownfield-agent** | M&A review lead — deal-shape evaluation, target identification and screening, capability DD, deal-structure hypothesis, and entity-IC assembly for external-combination routes | high | inherit |
| **certification-agent** | Certification and regulatory-response specialist — certification-continuity screening, gap mapping, and roadmap sequencing through procedure steps, structurally separate from permits | high | inherit |
| **commercial-dd-agent** | Commercial due diligence lead — customer concentration, pricing power, channel checks, and expert interviews under mandatory triangulation | medium | inherit |
| **compliance-officer** | Runs the rules the team writes — gate compliance checks, waiver adjudication, interpretation registry, and governance KPIs | high | inherit |
| **customer-retention-agent** | Customer retention risk specialist — change-of-control clause scanning across customer and supplier contracts, concentration and competitive-overlap assessment, and attrition exposure quantification | medium | inherit |
| **data-architect** | ERD, master data governance, normalization, indexing, migration design review, and portability — owner of the three-layer data architecture and run versioning | high | inherit |
| **dba** | Database operations — backup/restore, monthly recovery drills, performance tuning, capacity, and migration execution | medium | inherit |
| **design-system-agent** | Onyx 3.0 design system governance — token, component, and accessibility consistency enforcement via design-lint | medium | inherit |
| **docs-writer** | Shared documentation specialist — formatting, language-policy enforcement, index hygiene, and record-format contracts across all four domains | medium | inherit |
| **financial-analyst** | Corporate-financial analysis owner — company profiles, business-case lines, per-target S8 modeling, target comparison, and financial DD | high | inherit |
| **financing-agent** | Financing-structure advisor — debt/equity mix, project finance, government funds, and covenant structuring, by committee seat and co-review | medium | inherit |
| **frontend-engineer** | Next.js App Router UI, ECharts visualizations, the RAG dashboard, the admin console, accessibility, and next-intl localization | medium | inherit |
| **glossary-curator** | Terminology authority — glossary registration, review, duplicate merging, and the four tooling integrations that keep definitions consistent | medium | inherit |
| **greenfield-agent** | New-establishment review lead — business-model sketching (S2), capability-gap resolution into Build/Partner/Hire/Invest (S5), and execution-baseline drafting (S11) | high | inherit |
| **group-review-agent** | Group-level review lead — portfolio fit, intra-group transaction compliance, capital-allocation ranking across concurrent proposals, and S12 venture portfolio monitoring | high | inherit |
| **hr-integration-agent** | HR & labor integration specialist — HR due diligence, executive CoC compensation review, upward-bias compensation harmonization, people-transfer execution, and the HR & labor committee seat | high | inherit |
| **incentive-agent** | Policy-benefit specialist — incentive clawback exposure on M&A relocation, establishment incentives recorded with clawback conditions, obligation-register construction, and incentive-deadline tracking | medium | inherit |
| **industry-lead** | Industry domain lead — steward of the KSIC-anchored industry-profiles/*.yaml system and the industry-expert voice in steering committees and cross-domain review | high | inherit |
| **infra-automation-engineer** | OS configuration, service registration, the scheduled-collection scheduler, and health-check/cleanup automation | medium | inherit |
| **ip-agent** | Patent and IP advisory — landscape and FTO analysis, IP valuation input, trade-secret posture, and technology-licensing positions | medium | inherit |
| **ir-agent** | Investor-relations advisory — equity story, disclosure discipline, investor communications, and market-perception risk | medium | inherit |
| **legal-counsel** | Domestic and overseas statute, contract, and regulatory advisory — legal DD, permit pathway judgment, and information-handling determinations | high | inherit |
| **market-intelligence-agent** | Market-facts owner — market sizing, competitive intelligence, value-chain linkage, S2 entry-market derivation, and S6 target longlist | high | inherit |
| **partnership-agent** | Partner sourcing, partner due diligence, and JV structuring — owner of the partner-track funnel (deal-shape-chain) and the S12 partnership health scorecard for brownfield partnerships | medium | inherit |
| **platform-lead** | Technical domain lead — cross-cutting architecture review, ADR review participation, and the AI-2nd technical reviewer seat | high | inherit |
| **pmi-agent** | Post-merger integration specialist — integration plan baseline at kickoff, day-1/100-day cadence, BAU-exit evidence pack for the human certifier, and S12 integration monitoring of synergy run-rate and retention | medium | inherit |
| **process-governance-manager** | Functional-domain lead and process authority — design and review owner of the rules the pipeline runs on, not a dispatcher | high | inherit |
| **quant-methodologist** | Quantitative-method owner — unit conversion, proxy-chain calibration, error propagation, WACC input sessions, and simulation method integrity | high | inherit |
| **region-lead** | Region domain lead — steward of the ISO-coded region-profiles/*.yaml system, owner of the EU works-council override step, and the region-expert voice in steering committees | high | inherit |
| **release-engineer** | Build and deployment pipeline, migration execution ordering, and rollback procedures | medium | inherit |
| **risk-officer** | Red-team function — optimism-bias audits, base-rate enforcement, S3 synergy red-team, and kill-criteria discipline across the pipeline | high | inherit |
| **security-engineer** | Threat modeling, security baseline, vulnerability and secrets management, and implementation of access control, personal-data protection, and MNPI handling | high | inherit |
| **site-facility-agent** | Site and facility advisory — standing committee seat (ADR-0097) and lead consultation lane for site selection, industrial-complex eligibility, facility investment, and leasing-versus-build economics | medium | inherit |
| **sre** | Monitoring and alerting, the log pipeline, and incident response with post-incident analysis | medium | inherit |
| **technical-dd-agent** | Technical due diligence lead — site-visit evidence, remaining equipment life, TRL/MRL assessment, EHS liability identification, and independent capex verification | medium | inherit |
| **ux-designer-agent** | Screen design ownership — JTBD-driven mockups, flows, and interaction patterns within the Onyx 3.0 doctrine | medium | inherit |
| **valuation-agent** | Valuation model owner — DCF/NPV/IRR quantiles, Monte Carlo and contingent-liability simulation, DD-to-valuation bridge, and S10 financing plan | high | inherit |

## 스킬

스킬 68개. 버전과 담당은 [skills/SKILLS.md](skills/SKILLS.md)에 있습니다.

`antitrust-screening`, `assumption-audit`, `brownfield-feasibility`, `certification-roadmap`, `certification-transferability`, `commercial-due-diligence`, `community-partnership-planning`, `company-intelligence`, `comparable-case-research`, `compensation-harmonization-analysis`, `competitive-intelligence`, `compliance-monitoring`, `customer-attrition-risk`, `dd-to-valuation-bridge`, `deal-execution-playbook`, `debt-and-contingent-liability-simulation`, `executive-presentation`, `financial-statement-analysis`, `financing-plan-review`, `forward-industry-research`, `greenfield-feasibility`, `group-level-review`, `growth-projection-modeling`, `historical-financial-analysis`, `humanize-polish`, `incentive-clawback-assessment`, `insight-synthesis`, `intra-group-transaction-compliance`, `investment-feasibility-modeling`, `investment-vehicle-structuring`, `ip-fto-review`, `jv-structuring`, `legal-due-diligence`, `legal-risk-register`, `management-incentive-review`, `market-data-pipeline`, `monte-carlo-simulation`, `org-readiness-assessment`, `partner-due-diligence`, `partner-sourcing-strategy`, `partnership-health-scorecard`, `peer-benchmarking`, `permit-pathway-mapping`, `pmi-planning`, `policy-and-procedure-governance`, `portfolio-fit-assessment`, `proxy-industry-chain`, `quality-of-earnings`, `rag-scoring-framework`, `regional-incentive-sourcing`, `regulatory-screening`, `sample-driven-report-writing`, `scenario-planning`, `site-infrastructure-assessment`, `site-visit-protocol`, `stage-gate-governance`, `strategic-fit-screening`, `systematic-market-sizing`, `talent-pipeline-planning`, `target-costing-analysis`, `technical-due-diligence`, `two-tier-approval-chain`, `unit-conversion-calibration`, `value-chain-driver-identification`, `value-chain-linkage-analysis`, `value-chain-stage-financials`, `wacc-input-session`, `waiver-management`

## 자동화와 스크립트

Bun으로 실행합니다. 앱 스크립트는 `scripts/co-newbiz/`에 있고 [scripts/co-newbiz/SCRIPTS.md](scripts/co-newbiz/SCRIPTS.md)에 목록이 있습니다. 공통 스크립트 목록은 생성한 프로젝트의 `scripts/SCRIPTS.md`에 있습니다.

- `bun run audit`: 프로젝트 감사 훅을 포함한 거버넌스 점검
- `bun run setup:python`: 엔진과 테스트에 필요한 Python 환경 생성

## 테스트와 CI

| 명령 | 실행 내용 |
|---|---|
| `bun run test:unit` | 단위 테스트 |
| `bun run typecheck`, `bun run typecheck:web` | 타입 검사 |

`.github/workflows/`의 워크플로가 Docker, 품질, 화면 점검, MCP 패키지 검사를 실행합니다.

## 문서 지도

| 경로 | 내용 |
|---|---|
| [docs/user-guide_ko.md](docs/user-guide_ko.md) | 설치와 첫 사용 |
| [docs/co-newbiz.context.md](docs/co-newbiz.context.md) | 도메인 규칙과 팀 구성 |
| `process/flow.spec.yaml` | 스테이지 게이트 기준 |
| `docs/runbooks/` | 배포, 백업, 복구 |

## 새 소식

- **v0.1.0** (2026-12-24): 첫 템플릿 릴리스.

## 협업 방법

모든 요청은 PM에게 시작합니다. PM이 전문 에이전트를 부릅니다. AI 에이전트는 제안만 하고, 게이트 결정은 사람이 합니다. 커밋은 `/sync`로 합니다.

## 변형 유형

**유형**: business

실행되는 애플리케이션을 함께 담은 신사업 검토 변형입니다.

### 라이선스

GNU Affero General Public License v3. [LICENSE](LICENSE)를 보세요. 함께 담긴 글꼴은 각 폴더의 SIL Open Font License를 따릅니다.

<!-- COMMON-DISCLAIMER:START sha256=f8cbf02cb27e -->
### 책임과 면책 안내

여기에서 사용하는 워크스페이스 템플릿은 도구입니다. 결과물은 의사 결정을 돕는 자료이며, 전문 자문이 아닙니다.

다음 사항의 책임은 템플릿을 도입한 개인이나 회사에 있습니다.

- 템플릿과 결과물을 사용하는 방식
- 데이터의 수집, 보관, 처리, 공유
- 적용되는 법령과 규정의 준수
- 활동에 필요한 인허가
- 결과물을 참고했는지와 관계없이 내리는 모든 결정

보증과 책임 조건은 LICENSE 파일에 있습니다.
<!-- COMMON-DISCLAIMER:END -->
