---
sync_version: 1
translated_from_hash: fd8539e7cb74055d38c2dbf0bfbeccb86a21008eaa64ee5216f8b4723722e6e3
lang: ko
lang_reason: source-material
---

# co-export

> **언어**: [English](README.md) · **한국어**
> **상태**: ✅ Stable — v0.1.0
> Import/export trade consulting variant for AI-assisted cross-border trade engagements. Includes specialized agents covering HS classification, FTA/origin determination, export control and sanctions screening, customs duty drawback, foreign regulatory intelligence, halal certification, logistics coordination (Incoterms), trade documentation, and market entry strategy.

## 개요

구조화된 무역 컨설팅 참여 방법론(4단계交付): (1) 규제 정보 수집 및 HS/FTA 분류, (2) 수출 통제 및 해외 규제 스크리닝을 통한 컴플라이언스 교차 검증, (3) 시장 진입 전략 정교화 및 무역 서류 준비, (4) 물류 조정 및 출하 후 관세 환급 청구. 각 단계는 실행으로 진행하기 전에 클라이언트 승인 게이트를 포함합니다.

## 빠른 시작

이것은 워크스페이스 템플릿의 stable 변형입니다. `templates/common`에서 상속받으며 변형별 맞춤 설정을 포함합니다.

### Claude Code 사용자:

자세한 지침은 `CLAUDE.md`를 참고하세요.

### Gemini CLI 사용자:

자세한 지침은 `GEMINI.md`를 참고하세요.

**지원 플랫폼**(지침 표면, `platform_surfaces` 레지스트리 기준): Claude Code(`CLAUDE.md`), Gemini와 Gemini CLI(레거시 Google 경로), Antigravity(`GEMINI.md`), Codex(`CODEX.md`, `.codex/`), Hermes(`HERMES.md`, `.hermes/`)입니다.

**호스트와 제공자**: **Orca**는 지원 호스트 하네스입니다 — 이 도구들을 실행하고 각 도구의 지침 파일을 그대로 읽으며 자체 지침 파일·스킬 미러·명령 미러·훅 파일은 갖지 않습니다(ADR-0114). 티어 고정 실행은 `bun scripts/orca-dispatch.ts`와 `orca_routes` 레지스트리를 사용합니다. **OpenCode**도 표면이 아니라 호스트입니다 — `OPENCODE.md`나 `.opencode/` 지침 디렉터리가 없고 `AGENTS.md` 단일 출처를 읽으며 `opencode.json`으로 설정합니다. Orca에서는 `opencode-deepseek` / `opencode-zai` 라우트로 이어집니다. **DeepSeek**(`dsh` / `dsh-account` 라우트)과 **Z.AI**(`opencode-zai` 라우트와 `zcode` 하네스)는 별도 플랫폼이 아니라 호스팅 모델 제공자입니다. `zcode`와 `hermes` 라우트는 모델 고정이 불가능하므로 `--allow-unpinned`가 필요합니다. 워크스페이스 가이드: `docs/guides/orca-platform-integration.md`.

## 팀 미션

**미션:** HS 분류부터 물류 배송까지, 종합적인 멀티 에이전트 수출입 무역 컴플라이언스 및 컨설팅 파트너십을 제공합니다.

## AI 팀 소개

당신의 파트너는 각기 고유한 역할을 가진 전문 에이전트들입니다. **프로젝트 매니저(PM)**가 유일한 진입점이며 나머지 팀을 조율합니다.

| 에이전트 | 역할 | 티어 | 모델 |
|---------|------|------|------|
| **PM** | Project Manager — workflow orchestration, dispatch, quality gates | high | inherit |
| **customs-duty-drawback-specialist** | Duty drawback specialist for co-export | high | inherit |
| **export-control-compliance-specialist** | Strategic items export control and sanctions screening specialist | high | inherit |
| **foreign-regulatory-intelligence-analyst** | Monitors US/China/EU import regulation, tariff, and trade-defense changes | medium | inherit |
| **fta-origin-analyst** | FTA rules-of-origin analysis and origin certification specialist | high | inherit |
| **halal-certification-specialist** | Halal certification requirement analysis and certification process specialist | medium | inherit |
| **hs-classification-specialist** | HS code classification, customs valuation, and tariff rate specialist | high | inherit |
| **logistics-coordinator** | Incoterms selection, freight/forwarding, and bonded warehouse logistics | low | inherit |
| **market-entry-strategist** | Overseas market entry strategy, buyer discovery, and market research | medium | inherit |
| **trade-documentation-specialist** | Trade documentation and customs clearance paperwork specialist | medium | inherit |
| **i18n-specialist** | 로케일 구성, 로케일별 포매팅, 텍스트 레이아웃 가이던스 담당 | medium | inherit |

## 스킬

- **customs-duty-drawback-workflow**: Guides the Customs Duty Drawback Specialist through refund-eligible raw material determination, individual refund vs. simplified fixed-rate refund method selection, usage-rate calculation support, and refund-application deadline tracking under the Act on Special Cases Concerning the Refund of Customs Duties Levied on Raw Materials for Export. Keeps drawback claims clearly separated from ordinary Customs Act erroneous-payment refunds.
- **export-control-screening**: Guides the Export Control & Sanctions Screening Specialist through strategic-item classification, catch-all end-use/end-user assessment, and denied-party/sanctions screening. The highest-consequence workflow on the team — escalation discipline is mandatory.
- **foreign-regulation-monitoring**: Guides the Foreign Regulatory Intelligence Analyst through tracking US/China/EU import regulation, tariff, and trade-defense changes, with strict source attribution and staleness disclosure so downstream compliance work isn't built on outdated destination-market context.
- **fta-origin-determination**: Guides the FTA/Origin Analyst through determining whether goods qualify for preferential tariff treatment under a specific Free Trade Agreement — origin criterion selection, non-originating material assessment, and origin certification method identification.
- **halal-certification-workflow**: Guides the Halal Certification Specialist through determining whether halal certification is required for a destination market and product category, identifying the recognized certifying body (JAKIM, BPJPH/MUI, ESMA, GSO), and mapping the certification/audit process and renewal cycle.
- **hs-classification-workflow**: Guides the HS Classification Specialist through GRI-ordered Harmonized System classification, customs valuation basis determination, and tariff rate lookup. Ensures classification reasoning is reproducible and defensible under a customs post-clearance audit.
- **landed-cost-calculation**: Defines the landed-cost computation convention for export engagements: a formula ledger decomposing customs value, duty, freight, insurance, and ancillary charges, plus an assumption ledger tracking every input's source and sensitivity. All arithmetic is executed by a bun/TypeScript script in the scaffolded project — never performed by the agent.
- **logistics-coordination**: Guides the Logistics Coordinator through Incoterms term selection (2020 default, with 2000/2010 version recognition for legacy contracts), freight mode/forwarder comparison, and bonded-warehouse/customs clearance logistics planning, ending in final engagement delivery handoff.
- **market-entry-strategy**: Guides the Market Entry Strategist through destination-market demand assessment, competitive landscape analysis, entry channel comparison, and buyer/distributor discovery — synthesized with compliance findings into a single go-to-market recommendation.
- **roo-qualification-worksheet**: Produces a per-shipment Rules of Origin qualification worksheet from the FTA skill's determination — converts origin analysis into an auditable artifact for customs post-clearance audits and FTA retention requirements.
- **trade-documentation-checklist**: Guides the Trade Documentation Specialist through assembling a complete, internally consistent trade document package (invoice, packing list, B/L, certificate of origin) and reviewing letter-of-credit terms against UCP 600 for discrepancy risk.

## 자동화와 스크립트

등록된 TypeScript 스크립트는 Bun으로 실행합니다(`bun scripts/<name>.ts`). 공식 레지스트리는 [`scripts/SCRIPTS.md`](scripts/SCRIPTS.md)입니다. 주요 항목:

- `scripts/audit.ts` — CI에서 실행하는 거버넌스 감사 게이트
- `scripts/dev-sync.ts` — `/sync` 파이프라인(라이프사이클, 감사, 게시, 커밋, PR)
- `scripts/test-runner.ts` — 선언된 테스트 스위트(CI 유닛 테스트 작업 구동)
- `scripts/verify-readme-sync.ts` — README.md ↔ README_ko.md 번역 해시 정합성 게이트
- _(변형별 스크립트 하이라이트 — 이 줄을 교체하세요.)_

## 테스트와 CI

CI(`.github/workflows/ci.yml`)는 PR과 `main` 푸시, 수동 `workflow_dispatch`에서 실행됩니다:

| 작업 | 실행 내용 |
|------|-----------|
| 문서 감사 | `bun scripts/audit.ts` |
| 의존성 감사 | 취약점 감사 + 외부 의존성 매니페스트 게이트 |
| 시크릿 스캔 | gitleaks |
| 유닛 테스트 | `bun scripts/test-runner.ts all` |

로컬 실행: `bun run test:unit`, `bun run test`(통합), `bun run test:e2e`(시나리오).

## 문서 지도

| 경로 | 내용 |
|------|------|
| `docs/context.md` | SSOT 아키텍처, 표준, 워크플로 |
| `docs/user-guide.md` (+ `_ko`) | 작업 중심 안내 |
| `docs/skill-graph.md` / `.json`, `docs/VERSION_MANIFEST.md` | 스킬 간 관계, 스킬/스크립트 SSOT |
| `docs/decisions/`, `docs/designs/`, `docs/governance/`, `docs/lifecycle/`, `docs/specs/`, `docs/standards/` | 거버넌스 및 설계 산출물 |

_(변형별 문서 경로 — 이 표를 확장하세요.)_

## 새 소식

- _(릴리스마다 날짜가 표시된 하이라이트를 추가하세요 — 예: `**vX.Y.Z** (YYYY-MM-DD) — 요약`.)_

## 협업 방법

협업 방식은 품질을 극대화하고 충돌을 방지하도록 구조화되어 있습니다. 표준 워크플로는 다음과 같습니다:

### A. PM 게이트웨이

항상 요청을 시작할 때 **PM**과 먼저 대화하세요. 전문 에이전트를 직접 호출하지 마세요. PM이 요청을 분석하고 적절한 전문가를 불러옵니다.

### B. 표준 워크플로 단계

1. **팀 구성:** PM이 필요한 전문 에이전트/스킬을 생성합니다.
2. **분류:** PM이 요청을 분류하고 읽기 전용 에이전트를 병렬로 배치합니다.
3. **분석:** PM이 조사 결과를 요구사항 + 완료 기준으로 종합합니다.
4. **설계:** 아키텍트가 구현 계획 + ADR을 작성합니다.
5. **구현:** 전문가가 구현하고, PM은 실패 시 최대 3회까지 반복합니다.
6. **마무리:** PM이 결정을 기록하고 `/sync`를 실행한 뒤 PR을 엽니다.

### C. 사용 가능한 명령어

일상적인 작업은 슬래시 명령어(Claude Code 및 Gemini CLI에서 Skill로 등록됨)로 구동됩니다:

- `/sync "feat: ..."` — 전체 파이프라인: memlog → changelog → audit → commit → PR.
- `/changelog "..."` — `CHANGELOG.md`에 항목 추가.
- `/memlog "summary"` — 오늘 세션 로그에 요약 추가.
- `/meeting` — 2026-09-26부로 폐지되었습니다; 구조화된 인라인 다중 에이전트 토론은 `meeting-facilitation` 스킬을 명시적으로 호출하세요.

## 변형 유형

**유형**: consulting

이 변형은 AI 지원 무역 및 규제 컴플라이언스 컨설팅 참여에 중점을 둡니다.

> **✅ 스테이블 변형** — 프로덕션 사용 가능.

2026-11-30에 beta에서 승격되었습니다. 라이프사이클 기록은 `variant.json`를 참조하세요.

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

---

*최근 갱신: 2026-12-26*
