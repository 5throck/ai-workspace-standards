---
sync_version: 1
translated_from_hash: 7277d95fb04d35580cf28f42a6ebb3b8cbf4e3d4147d326c54850785e8426b2b
lang: ko
lang_reason: source-material
---

# co-learning

> **언어**: [English](README.md) · **한국어**
> **상태**: ⚠️ Beta — v0.1.0
> 학습·평가 워크플로 — 답안 길이 편향 검사가 포함된 문항 은행 저작, 개선 대장 검수, 시험 운영(기수·창·활성화·통계 모니터링)

## 개요

학습·평가 워크플로 — 답안 길이 편향 검사가 포함된 문항 은행 저작, 개선 대장 검수, 시험 운영(기수·창·활성화·통계 모니터링). 에이전트 생태계와 거버넌스는 `AGENTS.md`를 참고하세요. `docs/context.md`(아키텍처 및 표준)는 프로젝트 생성 시 `templates/common`에서 상속됩니다.

## 빠른 시작

이것은 워크스페이스 템플릿의 beta 변형입니다. `templates/common`에서 상속하며 변형별 맞춤 설정을 포함합니다.

### 제공되는 지침 파일:

- `AGENTS.md` — 에이전트 생태계, PM 게이트웨이 워크플로, 디스패치 규칙 (모든 플랫폼).

(`CLAUDE.md` / `GEMINI.md` / `HERMES.md`는 프로젝트 생성 시 `templates/common`에서 전달됩니다.)

**지원 플랫폼**(지침 표면, `platform_surfaces` 레지스트리 기준): Claude Code(`CLAUDE.md`), Gemini와 Gemini CLI(레거시 Google 경로), Antigravity(`GEMINI.md`), Codex(`CODEX.md`, `.codex/`), Hermes(`HERMES.md`, `.hermes/`)입니다.

**호스트와 제공자**: **Orca**는 지원 호스트 하네스입니다 — 이 도구들을 실행하고 각 도구의 지침 파일을 그대로 읽으며 자체 지침 파일·스킬 미러·명령 미러·훅 파일은 갖지 않습니다(ADR-0114). 티어 고정 실행은 `bun scripts/orca-dispatch.ts`와 `orca_routes` 레지스트리를 사용합니다. **OpenCode**도 표면이 아니라 호스트입니다 — `OPENCODE.md`나 `.opencode/` 지침 디렉터리가 없고 `AGENTS.md` 단일 출처를 읽으며 `opencode.json`으로 설정합니다. Orca에서는 `opencode-deepseek` / `opencode-zai` 라우트로 이어집니다. **DeepSeek**(`dsh` / `dsh-account` 라우트)과 **Z.AI**(`opencode-zai` 라우트와 `zcode` 하네스)는 별도 플랫폼이 아니라 호스팅 모델 제공자입니다. `zcode`와 `hermes` 라우트는 모델 고정이 불가능하므로 `--allow-unpinned`가 필요합니다. 워크스페이스 가이드: `docs/guides/orca-platform-integration.md`.

## 팀 미션

**미션:** 학습·평가 워크플로 — 답안 길이 편향 검사가 포함된 문항 은행 저작, 개선 대장 검수, 시험 운영(기수·창·활성화·통계 모니터링)

## AI 팀 소개

당신의 파트너는 각기 고유한 역할을 가진 전문 에이전트들입니다. **프로젝트 매니저(PM)**가 유일한 진입점이며 나머지 팀을 조율합니다.

| 에이전트 | 역할 | 티어 | 모델 |
|----------|------|------|------|
| **PM** | 프로젝트 매니저 — 워크플로 조율, 디스패치, 품질 게이트 | medium | inherit |
| **exam-bank-steward** | 시험 문항 은행 큐레이션, 편향 검토, 시험 운영 전담 | medium | inherit |
| **i18n-specialist** | 로케일 문서화 — 번역 존 운영, 언어 정책 준수, 한국어 평이문 출력 (필요 시 호출) | medium | inherit |
| **education-planner** | 교육 프로그램 기획 — 요구 분석, 커리큘럼/프로그램 설계, 평가 매핑, KPI 정의 | high | inherit |
| **content-steward** | 교육 콘텐츠 관리 — 승인된 계획에 맞춘 저작·검수, CMS 초안→검수→발행 워크플로 | medium | inherit |
| **program-operations** | LMS 프로그램 운영 — 기수 생성/종료, 등록 관리, 진행 모니터링, 시험 창 조정, 학습자 지원 | medium | inherit |
| **reporting-analyst** | 프로그램 성과 분석 — KPI 보드, 기수 비교, 문항 분석, 월간 운영 리뷰 팩 | medium | inherit |


## 스킬

- **exam-bank-operations**: 문항 은행 품질·시험 운영 워크플로 — 답안 길이 편향 검사가 포함된 문항 저작, 개선 대장 검수, 시험 창 준비와 통계 모니터링.
- **education-planning**: 교육 프로그램 기획 — 요구 분석, 커리큘럼/프로그램 설계, 평가 매핑, KPI 정의.
- **cms-operations**: 과정 콘텐츠 관리 — 승인된 커리큘럼 기반 저작, 초안→검수→발행 상태 규율, 이중언어 콘텐츠 정책.
- **lms-operations**: 기수 운영 — 기수 생성/종료, 등록 관리, 진행 모니터링, 시험 창 조정, 학습자 지원, 알림.

> 플랫폼 미러에는 common 제공 스킬 3개 — `finishing-a-development-branch`, `platform-command-lifecycle-manager`, `platform-skill-lifecycle-manager` — 가 추가로 포함되며, `templates/common`에서 상속되고 워크스페이스 `VERSION_MANIFEST.md`에 등록됩니다.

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

표준 7단계 모델 (`docs/phase-definitions.md` 참고). co-learning의 전문 작업은 4-5 단계에 집중됩니다:

0. **팀 구성 및 환경 기준선:** PM이 팀을 구성하고 범위를 확정합니다. 프로젝트 셋업은 PM이 직접 처리합니다 (단계 판정, `AGENTS.md §3.5` 참고).
1. **분석 및 계획:** PM이 각 산출물을 분류합니다. 문항 은행·시험 산출물은 `exam-bank-steward`로 라우팅됩니다.
2. **설계 검토 및 승인:** 전문가 디스패치 전에 계획을 명시적 사용자 승인에 제출합니다.
3. **제작 전 준비:** 전담 전문가가 없는 단계는 통과합니다. 로캘 산출물 필요 사항은 `i18n-specialist`(필요 시 투입, 5단계)에 기록해 둡니다.
4. **저작 및 QA 게이트:** `exam-bank-steward`가 답안 길이 편향 검사를 포함해 문항을 저작·검수합니다. 모든 재작성은 개선 대장을 통해 사람이 검수합니다.
5. **시험 운영 및 라이프사이클 마무리:** `exam-bank-steward`가 기수·응시 창·활성화를 준비하고 통계를 모니터링합니다. PM이 PR 전 권고 점검을 실행하고 결정을 기록하며 거버넌스 기록을 갱신합니다.
6. **품질 보증 및 최종 마무리:** PM이 audit을 실행하고 `automation-engineer`에 `/sync`를 배치한 뒤 PR 반영을 확인합니다.

### C. 사용 가능한 명령어

일상적인 작업은 슬래시 명령어(Claude Code 및 Gemini CLI에서 Skill로 등록됨)로 구동됩니다:

- `/sync "feat: ..."` — 전체 파이프라인: memlog → changelog → audit → commit → PR.
- `/changelog "..."` — `CHANGELOG.md`에 항목 추가.
- `/memlog "summary"` — 오늘 세션 로그에 요약 추가.
- `/security-check [--pr]` — 보안 권고 스캔(일일) 또는 PR 전 권고 점검.

## 변형 유형

**유형**: learning

이 변형은 학습·평가 워크플로 — 문항 은행 품질, 시험 운영, 통계 모니터링에 중점을 둡니다.

> **⚠️ Beta 변형** — 프로덕션 사용 금지.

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
