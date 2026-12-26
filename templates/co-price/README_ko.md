---
sync_version: 1
translated_from_hash: 132babace1398bbdd1080b8cf55df683617bb116b5e16a11dcf1907c0e11d48e
lang: ko
lang_reason: source-material
---

# co-price

> 언어: [English](README.md) · **한국어**
> **상태**: ⚠️ Beta — v4.1.0
> 가격 관리 및 커설팅 시뮬레이터 변형. 다중 제품 · 다중 채널 가격 관리, 부격 항목 최의화, 시장 조사 분석, 비용 충격 및 유통 트레이드라인 관리를 제공합니다.

## 개요

**Co-Price** 워크스페이스에 오신 것을 환영합니다. Claude 및 Gemini AI 어시스트와의 협업에 최적화된 이 템플릿은 재무 전략, 비용 엔지니어링, P&L 감사, 가격 진단, 시장 조사 분석, 및 engagement 딜리버리를 아우르는 16개의 전문 AI 에이전트 팀을 제공합니다.

## 빠른 시작

이것은 워크스페이스 템플릿의 beta 변형입니다. `templates/common`에서 상송하며 변형별 맞춤 설정을 포함합니다. 작업 중심 안내 — 특정 가격 질문에 사용할 에이전트/스킬, Harness Engineering 워크플로, Commercial Operating Cycle — 은 [`docs/co-price.context.md`](docs/co-price.context.md)를 참고하세요.

### Claude Code 사용자:

자세한 지침은 `CLAUDE.md`를 참고하세요.

### Gemini CLI 사용자:

자세한 지침은 `GEMINI.md`를 참고하세요.

**지원 플랫폼**(지침 표면, `platform_surfaces` 레지스트리 기준): Claude Code(`CLAUDE.md`), Gemini와 Gemini CLI(레거시 Google 경로), Antigravity(`GEMINI.md`), Codex(`CODEX.md`, `.codex/`), Hermes(`HERMES.md`, `.hermes/`)입니다.

**호스트와 제공자**: **Orca**는 지원 호스트 하네스입니다 — 이 도구들을 실행하고 각 도구의 지침 파일을 그대로 읽으며 자체 지침 파일·스킬 미러·명령 미러·훅 파일은 갖지 않습니다(ADR-0114). 티어 고정 실행은 `bun scripts/orca-dispatch.ts`와 `orca_routes` 레지스트리를 사용합니다. **OpenCode**도 표면이 아니라 호스트입니다 — `OPENCODE.md`나 `.opencode/` 지침 디렉터리가 없고 `AGENTS.md` 단일 출처를 읽으며 `opencode.json`으로 설정합니다. Orca에서는 `opencode-deepseek` / `opencode-zai` 라우트로 이어집니다. **DeepSeek**(`dsh` / `dsh-account` 라우트)과 **Z.AI**(`opencode-zai` 라우트와 `zcode` 하네스)는 별도 플랫폼이 아니라 호스팅 모델 제공자입니다. `zcode`와 `hermes` 라우트는 모델 고정이 불가능하므로 `--allow-unpinned`가 필요합니다. 워크스페이스 가이드: `docs/guides/orca-platform-integration.md`.

## 팀 미션

**미션:** 종합적인 멀티 에이전트 가격 관리 및 커설팅 파트너십 제공.

우리는 특정 작업 단계를 전문 에이전트에게 위임하여 컨텍스트 과부하를 줄이는 것을 목표로 설계되었습니다. 전지전능한 단일 AI와 대화하는 대신, 전체 가격 팀과 협업하는 사용자 또는 팀 리더 역할을 수행하세요.

## AI 팀 소개

여러분의 파트너는 5개 그룹의 16개 전문 에이전트로 구성됩니다. **Project Manager (PM)**만 모든 요청의 단일 진입점입니다.

| 에이전트 | 역할 | 티어 | 모델 |
|---------|------|------|------|
| **pm** | 가격 컨설팅 오케스트레이터 — 이중 라이프사이클 조율, 유일 디스패처 | medium | inherit |
| **finance-strategy-lead** | 다중 산업 가격/P&L LaTeX 스펙 작성, 수익 엔진, 워터폴 | high | inherit |
| **cost-asset-mgmt** | OPEX/CAPEX, 감가상각, BOM 비용 롤업, 노동력 스케일링, 충격 밴드 | high | inherit |
| **cpa-auditor** | 복식 부기 정합성, `[Ref:]` 태그 Vitest 하네스, 하네스 통과 증명서 | high | inherit |
| **pricing-strategist** | 진단/탄력성을 F/T/S 권고사항으로 변환, 할인 사다리, 가격 코리도 | high | inherit |
| **market-intelligence-analyst** | 벤치마크, VW/GG 조사 분석, 경쟁사 가격, 출처 관리 | high | inherit |
| **engagement-director** | 진단 → 설계 → 검증 → 딜리버리 오케스트레이션, 산출물 게이트 | high | inherit |
| **lead-architect** | Prisma 모델링, v10.1 배치 스키마 설계, AI 인프라 계약 | high | inherit |
| **core-engine-dev** | 드리프트 프리 TypeScript 엔진 모듈, 온레일즈 AI 트랜스포트 | high | inherit |
| **security-auditor** | Zod 가드레일, API 경계 감사, PRICE_* env 스키마 | high | inherit |
| **ux-specialist** | Onyx 2.0 컴포넌트, 코파일럿 패널, 이중언어 사용자 가이드 | high | inherit |
| **qa-tester** | 컴포넌트 마운팅, 브라우저 검증, 스트리밍 상태 체크 | high | inherit |
| **devops-admin** | Bun 툴체인, Docker 스테이지, git 훅, 배포 표준 | high | inherit |
| **l10n-auditor** | 16로케일 패리티, 용어 준수, RTL 안전 | medium | inherit |
| **security-monitor** | 취약점/권고 사항, gitleaks, 발견 항목 레지스터, 의존성 정책 | medium | inherit |
| **i18n-specialist** | 로케일 구성, 로케일별 포맷팅, 텍스트 레이아웃 가이던스 | medium | inherit |

## 스킬

- **harness-verification**: 5개스편씼c 엔진 인증 — 사포 → 테스트 → 코드 → CPA 감사 → 증명서.
- **double-entry-reconciliation**: 부격 가격 항목 정무성 검증 (A = L + E).
- **i18n-audit**: 16로케일 번역 페리티 및 용어 줄수 검증.
- **excel-export**: 엔진 데이터로부터 구조화된 Excel 워크북 생성.
- **pdf-export**: 클라이언트 사면 전달릴 PDF 보고서 생성.
- **financial-statement-prep**: 재무 제표 준비 및 포맷팅.
- **math-function-plotter**: 가격 공식 시각화를 위한 수학 함수 보견화.
- **sheet-model**: 스프레드시트 스타일 데이터 모델링 및 시나리오 분석.
- **prisma-7**: Prisma 7 ORM 스키마 관리 및 마이거레이션.
- **ui-component-design**: Onyx 2.0 컴포넌트 설계 패턴.
- **van-westendorp-psm**: Van Westendorp 가격 민감도 미터 조사 분석.
- **gabor-granger**: Gabor-Granger 직접 가격 조사 방법론.
- **competitive-intelligence**: 시장 및 경쟁 분석 스키마.
- **scenario-comparison**: 다중 시나리오 가격 비교 및 평가.
- **insight-synthesis**: 다중 전문가 분석을 통합 전략 인사이트로 통합.
- **executive-presentation**: C-레범 프렌즼테이션 및 의사결정 덱 설계.
- **trade-promotion-roi**: 트레이드 프로모션 ROI 평가 netROI(8주) 게이트.
- **pricing-playbook**: 표준화된 가격 방법론 및 프로세스 가이드.
- **price-waterfall-analysis**: 포켓 마진 분석 및 가격 워터폴 진단.
- **pricing-governance**: 가격 거버넌스 프레임워크, 코리도 관리, 권한 행렬 매트릭스.
- **map-channel-enforcement**: MAP 정책 실행 및 채널 축돌 해결.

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

우리와의 협업은 품질 극대화와 충돌 방지를 위해 구조화됩니다.

### A. PM 게이웨이

모든 요청은 **PM**과 대화하는 것으로 시작하세요. 전문 에이전트를 직접 호출하지 마세요. PM이 요청을 분석하고 적절한 전문가를 호출합니다.

### B. 표준 워크플로 스테이지

1. **트라이에일 & 전략:** PM과 **Finance Strategy Lead** + **Cost & Asset Management**이 폙행로 분석.
2. **기술 설계:** **Lead Architect**가 접근 방식 설계 (DB/코어 변경은 사용자 승인 필요).
3. **구현:** **Core Engine Developer** (직렬), 이후 **UX Specialist** (직렬).
4. **검증:** CPA 감사 → 보안 감사 → L10N 감사 → QA 테스트.
5. **검토 & 심크:** `/sync "커미트 메시지"`로 안전하게 커미트하고 PR을 여는다.

### C. 사용 가능한 캸럫드

다음 슬래시 캸럫드는 Claude Code 및 Gemini CLI에 등록된 스킬로 신료함:

- `/sync "feat: ..."` — 전 파이플라인: memlog → changelog → audit → commit → PR.
- `/changelog "..."` — `CHANGELOG.md`에 엔트리 추가.
- `/memlog "요약"` — 현재 세션 로그에 요약 추가.

## 변형 유형

**유형**: consulting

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
