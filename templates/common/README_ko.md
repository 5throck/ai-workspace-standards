---
sync_version: 1
translated_from_hash: e2187fa95c4b774d92488af52e1285aa7f23be03c07790cec996b517fa40ff75
lang: ko
lang_reason: source-material
---

# [Project Name]

> **언어**: [English](README.md) · **한국어**
> **상태**: [✅ Stable — vX.Y.Z 또는 ⚠️ Beta — vX.Y.Z]
> [Project Description]

## 개요

[Project Description — 한 단락. 전체 아키텍처와 표준은 docs/context.md를 참고하세요.]

### 프로젝트 특성

[Project Characteristics]

## 빠른 시작

```bash
# 1. Git Hooks 활성화
git config core.hooksPath .githooks

# 2. 의존성 설치
bun install
```

### Claude Code 사용자:

자세한 지침은 `CLAUDE.md`를 참고하세요.

### Gemini CLI 사용자:

자세한 지침은 `GEMINI.md`를 참고하세요.

**지원 플랫폼**(지침 표면, `platform_surfaces` 레지스트리 기준): Claude Code(`CLAUDE.md`), Gemini와 Gemini CLI(레거시 Google 경로), Antigravity(`GEMINI.md`), Codex(`CODEX.md`, `.codex/`), Hermes(`HERMES.md`, `.hermes/`)입니다.

**호스트와 제공자**: **Orca**는 지원 호스트 하네스입니다 — 이 도구들을 실행하고 각 도구의 지침 파일을 그대로 읽으며 자체 지침 파일·스킬 미러·명령 미러·훅 파일은 갖지 않습니다(ADR-0114). 티어 고정 실행은 `bun scripts/orca-dispatch.ts`와 `orca_routes` 레지스트리를 사용합니다. **OpenCode**도 표면이 아니라 호스트입니다 — `OPENCODE.md`나 `.opencode/` 지침 디렉터리가 없고 `AGENTS.md` 단일 출처를 읽으며 `opencode.json`으로 설정합니다. Orca에서는 `opencode-deepseek` / `opencode-zai` 라우트로 이어집니다. **DeepSeek**(`dsh` / `dsh-account` 라우트)과 **Z.AI**(`opencode-zai` 라우트와 `zcode` 하네스)는 별도 플랫폼이 아니라 호스팅 모델 제공자입니다. `zcode`와 `hermes` 라우트는 모델 고정이 불가능하므로 `--allow-unpinned`가 필요합니다. 워크스페이스 가이드: `docs/guides/orca-platform-integration.md`.

### 스캐폴딩 직후 첫 작업

1. **설정 검토**: `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`를 참고하여 프로젝트의 역할과 목표에 맞게 갱신합니다.
2. **스크립트 갱신**: `scripts/` 내의 스크립트(예: `dev-sync.ts`, `audit.ts`)를 검토하고, 플레이스홀더 로직을 프로젝트 전용 요구사항으로 교체합니다.
3. **메모리 초기화**: `memory/MEMORY.md` 인덱스 파일을 생성하여 세션 이력 관리를 시작합니다.

## 팀 미션

**미션:** [Project Mission — 한두 문장.]

## AI 팀 소개

당신의 파트너는 각기 고유한 역할을 가진 전문 에이전트들입니다. **프로젝트 매니저(PM)**가 유일한 진입점이며 나머지 팀을 조율합니다.

| 에이전트 | 역할 | 티어 | 모델 |
|---------|------|------|------|
| **PM** | Project Manager — workflow orchestration, dispatch, quality gates | high | inherit |
| **[agent-name]** | [에이전트 역할 설명] | [tier] | inherit |

## 스킬

프로젝트 스킬은 `skills/`에 있으며(레지스트리: `skills/SKILLS.md`), 플릿/공용 스킬은 워크스페이스 템플릿에서 상속합니다. 주요 항목:

- **[skill-name]**: [스킬 목적]
- _(프로젝트별 스킬 하이라이트 — 이 줄을 교체하세요.)_

## 자동화와 스크립트

등록된 TypeScript 스크립트는 Bun으로 실행합니다(`bun scripts/<name>.ts`). 공식 레지스트리는 [`scripts/SCRIPTS.md`](scripts/SCRIPTS.md)입니다. 주요 항목:

- `scripts/audit.ts` — CI에서 실행하는 거버넌스 감사 게이트
- `scripts/dev-sync.ts` — `/sync` 파이프라인(라이프사이클, 감사, 게시, 커밋, PR)
- `scripts/test-runner.ts` — 선언된 테스트 스위트(CI 유닛 테스트 작업 구동)
- `scripts/verify-readme-sync.ts` — README.md ↔ README_ko.md 번역 해시 정합성 게이트
- _(프로젝트별 스크립트 하이라이트 — 이 줄을 교체하세요.)_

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
| [`docs/context.md`](docs/context.md) | 프로젝트 컨텍스트 & 아키텍처, 워크스페이스 표준 |
| [`AGENTS.md`](AGENTS.md) | 에이전트 인덱스 |
| [`CHANGELOG.md`](CHANGELOG.md) | 변경 이력 |
| [`CLAUDE.md`](CLAUDE.md) | Claude Code 설정 |
| [`GEMINI.md`](GEMINI.md) | Gemini CLI 설정 |

## 새 소식

- _(릴리스마다 날짜가 표시된 하이라이트를 추가하세요 — 예: `**vX.Y.Z** (YYYY-MM-DD) — 요약`.)_

## 협업 방법

팀과의 협업은 품질을 극대화하고 충돌을 방지하도록 구조화되어 있습니다:

### A. PM 게이트웨이

항상 요청을 시작할 때 **PM**과 먼저 대화하세요. 전문 에이전트를 직접 호출하지 마세요. PM이 요청을 분석하고 적절한 전문가를 불러옵니다.

### B. 사용 가능한 명령어

일상적인 작업은 슬래시 명령어(Claude Code 및 Gemini CLI에서 Skill로 등록됨)로 구동됩니다:

- `/sync "feat: ..."` — 전체 파이프라인: memlog → changelog → audit → commit → PR.
- `/changelog "..."` — `CHANGELOG.md`에 항목 추가.
- `/memlog "summary"` — 오늘 세션 로그에 요약 추가.
- `meeting-facilitation` — 구조화된 인라인 다중 에이전트 토론 진행 (스킬; 기존 `/meeting` 슬래시 명령어는 폐기됨).

## 변형 유형

**유형**: [collaboration | development | security | ...]

[이 프로젝트/변형이 중점을 두는 분야를 한 문장으로 설명합니다.]

## 기여하기

[기여 방법을 설명하거나 - 프로젝트가 비공개/사내용인 경우 이 섹션을 삭제하세요.]

## 라이선스

GNU Affero General Public License v3.0 (AGPL-3.0) - [LICENSE](LICENSE) 파일 참조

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
