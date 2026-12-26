---
sync_version: 1
translated_from_hash: 188a2dd5e18ee11d64d0da7453730a9159b2af4f682ee74989c90095b02ab38d
lang: ko
lang_reason: source-material
---

# co-deck

> **언어**: [English](README.md) · **한국어**
> **상태**: ✅ Stable — v0.2.3
> Lecture and presentation material production variant — 11-stage AI workflow from research to print-ready PDF, plus an independent H-Stage handbook pipeline. Includes 14 agents (1 PM orchestrator + 10 slide-pipeline specialists + 2 handbook specialists + 1 i18n-specialist) covering research, source verification, content, design, image curation, diagram/chart generation, HTML build (6 themes), layout measurement, PDF export, and handbook authoring/review.

## 개요

강연 및 발표 자료 제작 변형 — 리서치부터 인쇄용 PDF까지 이어지는 11단계 AI 워크플로우, 그리고 핸드북을 위한 독립적인 H-Stage 파이프라인. 리서치, 출처 검증, 콘텐츠, 디자인, 이미지 큐레이션, 다이어그램/차트 생성, HTML 빌드(6개 테마), 레이아웃 측정, PDF 출력, 핸드북 저작/검토를 아우르는 14개 에이전트(1 PM 오케스트레이터 + 슬라이드 파이프라인 전문가 10개 + 핸드북 전문가 2개 + i18n 전문가 1개)를 포함합니다. 전체 아키텍처와 표준은 docs/context.md를 참고하세요.

## 빠른 시작

이것은 워크스페이스 템플릿의 안정(stable) 변형입니다. `templates/common`을 상속하며 변형별 맞춤 설정을 포함합니다.

### Claude Code 사용자:

자세한 지침은 `CLAUDE.md`를 참고하세요.

### Gemini CLI 사용자:

자세한 지침은 `GEMINI.md`를 참고하세요.

**지원 플랫폼**(지침 표면, `platform_surfaces` 레지스트리 기준): Claude Code(`CLAUDE.md`), Gemini와 Gemini CLI(레거시 Google 경로), Antigravity(`GEMINI.md`), Codex(`CODEX.md`, `.codex/`), Hermes(`HERMES.md`, `.hermes/`)입니다.

**호스트와 제공자**: **Orca**는 지원 호스트 하네스입니다 — 이 도구들을 실행하고 각 도구의 지침 파일을 그대로 읽으며 자체 지침 파일·스킬 미러·명령 미러·훅 파일은 갖지 않습니다(ADR-0114). 티어 고정 실행은 `bun scripts/orca-dispatch.ts`와 `orca_routes` 레지스트리를 사용합니다. **OpenCode**도 표면이 아니라 호스트입니다 — `OPENCODE.md`나 `.opencode/` 지침 디렉터리가 없고 `AGENTS.md` 단일 출처를 읽으며 `opencode.json`으로 설정합니다. Orca에서는 `opencode-deepseek` / `opencode-zai` 라우트로 이어집니다. **DeepSeek**(`dsh` / `dsh-account` 라우트)과 **Z.AI**(`opencode-zai` 라우트와 `zcode` 하네스)는 별도 플랫폼이 아니라 호스팅 모델 제공자입니다. `zcode`와 `hermes` 라우트는 모델 고정이 불가능하므로 `--allow-unpinned`가 필요합니다. 워크스페이스 가이드: `docs/guides/orca-platform-integration.md`.

## 팀 미션

**미션:** 강연 및 발표 자료 제작 변형 — 리서치부터 인쇄용 PDF까지 이어지는 11단계 AI 워크플로우, 그리고 핸드북을 위한 독립적인 H-Stage 파이프라인. 리서치, 출처 검증, 콘텐츠, 디자인, 이미지 큐레이션, 다이어그램/차트 생성, HTML 빌드(6개 테마), 레이아웃 측정, PDF 출력, 핸드북 저작/검토를 아우르는 14개 에이전트(1 PM 오케스트레이터 + 슬라이드 파이프라인 전문가 10개 + 핸드북 전문가 2개 + i18n 전문가 1개)를 포함합니다.

## AI 팀 소개

당신의 파트너는 각기 고유한 역할을 가진 전문 에이전트들입니다. **프로젝트 매니저(PM)**가 유일한 진입점이며 나머지 팀을 조율합니다.

| 에이전트 | 역할 | 티어 | 모델 |
|---------|------|------|------|
| **PM** | 프로젝트 매니저 — 워크플로 오케스트레이션, 디스패치, 품질 게이트 | Medium | inherit |
| **version** | 수정 전 버전 스냅샷 생성; 요청 시 이전 상태 복원 | low | inherit |
| **research** | 웹 소스 수집 및 스토리라인 설계용 콘텐츠 정리 | medium | inherit |
| **source-verifier** | 리서치 URL 검증; source-verification.md + Trust Score 생성 | medium | inherit |
| **storyline** | storyline.md 및 slide_deck.md 작성 | medium | inherit |
| **design** | 색상 팔레트, 폰트, 레이아웃을 design_spec.md로 확정 | medium | inherit |
| **image-curator** | 각 슬라이드용 라이선스 명확 이미지 검색·다운로드 | medium | inherit |
| **diagram-specialist** | visual_spec에서 SVG 컨셉 다이어그램과 데이터 차트 생성 | medium | inherit |
| **html-build** | slide_deck.md와 design_spec.md에서 강의 HTML 생성 | medium | inherit |
| **measure** | 4계층 스펙 병합 검증 및 PDF 레이아웃 준비(Playwright 불필요) | medium | inherit |
| **pdf-export** | slidedata에서 샘플 및 전체 PDF 생성(pdf-lib) | medium | inherit |
| **handbook-writer** | 핸드북 챕터, 코스 개요, 강사 가이드 작성 | medium | inherit |
| **handbook-reviewer** | 품질 게이트 — 검증 스크립트 실행 및 수정 적용 | medium | inherit |
| **i18n-specialist** | 로캘 미러의 현지화 검토, 로캘 구성, 번역 동기화 (common extends-stub; 슬라이드/핸드북 파이프라인 외부) | medium | inherit |

## 스킬

- **version**: 강연 파일의 버전 스냅샷을 관리합니다. 수정 전 자동 백업 및 요청 시 이전 버전 복원.
- **research**: 강연 자료의 소스 수집 및 아이디어 발굴. 주제/청중 확인, 웹 리서치, research_notes.md 작성.
- **storyline**: 강연 스토리라인 및 슬라이드 덱 구성 설계. storyline.md와 slide_deck.md 생성.
- **design**: 시각 디자인 스타일 확정. 레이아웃, 색상 팔레트, 폰트 패밀리를 결정하고 design_spec.md에 저장.
- **html-build**: slide_deck.md와 design_spec.md에서 HTML 슬라이드 생성. 테마 적용, 이미지 바인딩, 특수 페이지 삽입.
- **prep-pdf**: Playwright 불필요 PDF 준비. 4계층 스펙 병합 해석, 폰트 검증, 레이아웃 요약 출력.
- **pdf-export**: slide 데이터에서 pdf-lib로 PDF 생성. slidedata 추출, 샘플 후 전체 PDF 생성 스크립트 실행.
- **slide-layout-gate**: 슬라이드 콘텐츠 적합성 게이트. estimate-layout.ts --lint로 병합 스펙의 콘텐츠 제약 대비 전체 슬라이드 검사; exit 1 시 PDF 내보내기 차단.
- **theme-authoring**: 새 co-deck 테마 또는 스타일 생성 진입점. Style Workflow 또는 T-Stage를 디스패치.
- **handbook**: common 템플릿이 inherits_common으로 제공 (2026-08-30 승격). 문서 제작 워크플로 — 정적 사이트 형태의 검색 가능한 테마 핸드북 생성. H-Stage 파이프라인(H-0 ~ H-7).
- **presenter-mode**: 브라우저 BroadcastChannel API를 사용한 듀얼 윈도우 발표자 상태 동기화.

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
- `meeting-facilitation` — 구조화된 인라인 다중 에이전트 토론 진행 (스킬; 기존 `/meeting` 슬래시 명령어는 폐기됨).

## 변형 유형

**유형**: lecture

이 변형은 강연 및 발표 자료 제작 — 리서치부터 인쇄용 PDF까지, 그리고 정적 사이트 형태의 테마 핸드북에 중점을 둡니다.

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
