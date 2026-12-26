---
sync_version: 1
translated_from_hash: f57905a5346c3de476edab437454eedfa6caa6360dbbb55d13ac52efabb45aeb
lang: ko
lang_reason: source-material
---

# co-design

> **언어**: [English](README.md) · **한국어**
> **상태**: ✅ Stable — v1.0.1
> UI/UX 디자인, 디자인 시스템, 프로토타이핑 및 디자인 핸드오프를 위한 디자인/UX 워크플로 변형입니다. 시각 디자인, 서비스 디자인, UX 리서치, 프로토타이핑을 다루는 전문 디자인 에이전트를 포함합니다.

## 개요

**co-design** 워크스페이스에 오신 것을 환영합니다. 여러분의 전담 AI UI/UX 디자인 에이전트 팀입니다. Claude 및 Gemini AI 어시스턴트와의 협업에 최적화된 이 템플릿은 프로젝트 첫날부터 여러분을 지원할 전문 AI 에이전트 팀을 제공합니다. 전체 아키텍처와 표준은 `docs/co-design.context.md`를 참고하세요.

## 빠른 시작

이것은 워크스페이스 템플릿의 안정적인 변형입니다. `templates/common`에서 상속하며 변형별 맞춤 설정을 포함합니다.

### Claude Code 사용자:

자세한 지침은 `CLAUDE.md`를 참고하세요.

### Gemini CLI 사용자:

자세한 지침은 `GEMINI.md`를 참고하세요.

**지원 플랫폼**(지침 표면, `platform_surfaces` 레지스트리 기준): Claude Code(`CLAUDE.md`), Gemini와 Gemini CLI(레거시 Google 경로), Antigravity(`GEMINI.md`), Codex(`CODEX.md`, `.codex/`), Hermes(`HERMES.md`, `.hermes/`)입니다.

**호스트와 제공자**: **Orca**는 지원 호스트 하네스입니다 — 이 도구들을 실행하고 각 도구의 지침 파일을 그대로 읽으며 자체 지침 파일·스킬 미러·명령 미러·훅 파일은 갖지 않습니다(ADR-0114). 티어 고정 실행은 `bun scripts/orca-dispatch.ts`와 `orca_routes` 레지스트리를 사용합니다. **OpenCode**도 표면이 아니라 호스트입니다 — `OPENCODE.md`나 `.opencode/` 지침 디렉터리가 없고 `AGENTS.md` 단일 출처를 읽으며 `opencode.json`으로 설정합니다. Orca에서는 `opencode-deepseek` / `opencode-zai` 라우트로 이어집니다. **DeepSeek**(`dsh` / `dsh-account` 라우트)과 **Z.AI**(`opencode-zai` 라우트와 `zcode` 하네스)는 별도 플랫폼이 아니라 호스팅 모델 제공자입니다. `zcode`와 `hermes` 라우트는 모델 고정이 불가능하므로 `--allow-unpinned`가 필요합니다. 워크스페이스 가이드: `docs/guides/orca-platform-integration.md`.

## 팀 미션

**미션:** 종합적인 멀티 에이전트 UI/UX 디자인 파트너십 제공.

우리는 특정 작업 단계를 전문 에이전트에게 위임하여 컨텍스트 과부하를 줄이도록 설계되었습니다. 전지전능한 단일 AI와 대화하는 대신, 여러분은 전체 제품 팀과 협업하는 사용자 또는 팀 리더 역할을 수행합니다. 여러분이 비전을 제시하는 동안, 우리는 리서치, 프로토타이핑, 시각 디자인 단계를 처리하는 것을 목표로 합니다.

## AI 팀 소개

여러분의 파트너는 각자 고유한 역할을 가진 전문 에이전트들로 구성됩니다. **프로젝트 매니저(PM)**가 유일한 진입점이며 나머지 팀을 조율합니다.

| 에이전트 | 역할 | 티어 | 모델 |
|---------|------|------|------|
| **PM** | 프로젝트 매니저 — 워크플로 조율, 디스패치, 품질 게이트 | high | inherit |
| **design-lead** | 디자인 시스템 아키텍트 — 시각 언어, 토큰, 컴포넌트 아키텍처 | high | inherit |
| **i18n-specialist** | 로케일 구성, 로케일별 포매팅, 텍스트 레이아웃 가이던스 담당 | medium | inherit |
| **prototype-engineer** | 인터랙티브 프로토타이핑 전문가 — 테스트용 기능적 프로토타입 구축 | medium | inherit |
| **service-designer** | 서비스 디자이너 — 엔드투엔드 서비스 경험, 여정, 블루프린트 | medium | inherit |
| **storyteller** | 브랜드 내러티브 리드 — 디자인 원칙, 브랜드 보이스, 패턴 일관성 감사 | medium | inherit |
| **typography-expert** | 타이포그래피 전문가 — 서체 선택, 타입 시스템, 시각적 계층 구조 | medium | inherit |
| **ux-researcher** | 사용자 리서치 전문가 — 인터뷰, 사용성 테스트, 인사이트 종합 | medium | inherit |
| **visual-designer** | 시각 디자인 실행 — UI 디자인, 목업, 명세 | medium | inherit |

## 스킬

- **accessibility-audit**: UI 컴포넌트, 템플릿, 웹 애플리케이션을 위한 자동화된 WCAG 2.1 Level AA 접근성 평가 규칙, DOM 감사 패턴, axe-core 기반 수정 가이드를 정의합니다.
- **design-foundation**: 도메인 증거에서 디자인 원칙, 기록된 디자인 결정, 3계층 토큰 아키텍처(Primitive → Semantic ← [data-theme] → Component)로 이어지는 스타일 중립적 디자인 시스템 도출 절차입니다. 사용 시점: 신규 프로젝트의 디자인 원칙 수립, 프로젝트 디자인 가이드 작성, 디자인 토큰 시스템 구축, 디자인 파운데이션 완성도 검토.
- **design-review**: 구현된 UI(프로토타입 또는 출시 화면)를 프로젝트의 디자인 SSOT과 사용자 여정에 대조하여 문제를 검토하고 수정을 주도합니다 — 디자인 시스템 컨포먼스, 인터랙션 어포던스, 사용자 여정 워크스루, 공유 증거 기반 이슈 로그가 있는 전 에이전트 UI/UX 크리티크 세션. 사용 시점: 구현된 UI의 디자인 컨포먼스 검토 또는 게이트 기반 UI/UX 수정 루프 실행.
- **service-design**: 고객 여정, 서비스 블루프린트, 운영 프로세스를 포함한 엔드투엔드 서비스 경험을 디자인합니다. 사용 시점: 고객 경험 매핑, 터치포인트 최적화, 프론트스테이지/백스테이지 운영 정렬, 서비스 전달 개선.
- **token-usage-lint**: tokens.json SSOT을 우회하는 하드코딩된 디자인 값(원시 hex 색상, rgb()/hsl() 리터럴, 원시 px 간격)을 co-design UI 코드에서 검사하는 린트 절차입니다. 사용 시점: 생성된 UI 코드 검토, 하드코딩된 디자인 값 감사, 플레이그라운드 데모 및 핸드오프 아티팩트의 디자인 토큰 컴플라이언스 확인.
- **ui-ux-design-intelligence**: 디자인 시스템 생성, 컴포넌트 디자인, 시각적 계층 구조, 사용자 중심 디자인 원칙을 포함한 종합적인 UI/UX 디자인 역량을 제공합니다. 사용 시점: 디자인 시스템 구축, 시각 디자인 생성, UI 컴포넌트 디자인, 디자인 명세 수립.

각 에이전트와 스킬을 언제 사용해야 하는지, 워크플로 단계, 산출물 저장 위치에 대한 실용적인 작업 중심 안내는 [docs/user-guide_ko.md](docs/user-guide_ko.md)를 참고하세요.

### 디자인 토큰 & 플레이그라운드

- **`tokens.json`** — 디자인 토큰 SSOT(color, typography, spacing, borderRadius, shadow). `scripts/compile-tokens.ts`가 CSS 커스텀 프로퍼티와 타입 지정 TS 상수로 컴파일합니다. 테마 프리셋(`dark`, `high-contrast`)은 예약된 `themes` 키 아래에 두면 `[data-theme="<name>"]` CSS 블록으로 컴파일됩니다 — 사용자는 `data-theme` 속성으로 테마를 전환하며, 레이아웃 토큰은 테마 불변입니다([DESIGN-R2]).
- **`playground/`** — 컴파일된 토큰에 연결된 최소 구성의 Vite 개발 서버로, 디자인 단계에서 라이브 미리보기를 제공합니다. 퀵스타트와 토큰 연결 구조는 [playground/README.md](playground/README.md)(영문)를 참고하세요. 스캐폴딩된 co-design 프로젝트 내부에서 실행됩니다. 빌드, 시험, 배포, 되돌리기는 [docs/operations.md](docs/operations.md)를 참고하세요.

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
| [docs/operations.md](docs/operations.md) | 운영 안내서 - 빌드, 시험, 배포, 되돌리기, 알려진 한계 |
| [docs/accessibility.md](docs/accessibility.md) | 접근성 기준 - WCAG 2.1 AA 목표, 감사 절차, 국제화 방침 |
| [docs/third-party-notices.md](docs/third-party-notices.md) | 포함된 의존성 및 자산 고지 |
| `docs/skill-graph.md` / `.json`, `docs/VERSION_MANIFEST.md` | 스킬 간 관계, 스킬/스크립트 SSOT |
| `docs/decisions/`, `docs/designs/`, `docs/governance/`, `docs/lifecycle/`, `docs/specs/`, `docs/standards/` | 거버넌스 및 설계 산출물 |

_(변형별 문서 경로 — 이 표를 확장하세요.)_

## 새 소식

- _(릴리스마다 날짜가 표시된 하이라이트를 추가하세요 — 예: `**vX.Y.Z** (YYYY-MM-DD) — 요약`.)_

## 협업 방법

우리와의 작업은 품질을 극대화하고 충돌을 방지하도록 구조화되어 있습니다. 다음은 우리의 표준 워크플로입니다:

### A. PM 게이트웨이

항상 요청을 시작할 때 **PM**과 먼저 대화하세요. 전문 에이전트를 직접 호출하지 마세요. PM이 요청을 분석하고 적절한 전문가를 불러옵니다.

### B. 표준 워크플로 단계

1. **디스커버리 및 리서치:** PM이 **ux-researcher**를 호출하여 인사이트를 도출합니다.
2. **디자인 전략:** **design-lead**가 크리에이티브 방향성과 디자인 시스템을 정의합니다.
3. **제작:** **visual-designer**와 **service-designer**가 컴포넌트와 사용자 여정을 구축합니다.
4. **프로토타이핑:** **prototype-engineer**가 인터랙티브 결과물과 핸드오프 자료를 생성합니다.
5. **검토 및 동기화:** `/sync "커밋 메시지"`를 사용하여 안전하게 커밋하고 PR을 엽니다.

### C. 사용 가능한 명령어

일상적인 작업은 슬래시 명령어(Claude Code 및 Gemini CLI에서 Skill로 등록됨)로 구동됩니다:

- `/sync "feat: ..."` — 전체 파이프라인: memlog → changelog → audit → commit → PR.
- `/changelog "..."` — `CHANGELOG.md`에 항목을 추가합니다.
- `/memlog "summary"` — 오늘 세션 로그에 요약을 추가합니다.
- `/meeting-facilitation` — 구조화된 인라인 다중 에이전트 토론을 실행합니다 (스킬; 레거시 `/meeting` 슬래시 명령어는 폐기되었습니다).

## 변형 유형

**유형**: design

이 변형은 UI/UX 디자인, 디자인 시스템, 프로토타이핑, 디자인 핸드오프에 중점을 두며 시각 디자인, 서비스 디자인, UX 리서치, 프로토타이핑을 위한 전문 에이전트를 포함합니다.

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
