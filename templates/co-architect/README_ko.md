---
sync_version: 1
translated_from_hash: 8f31f5ab013c1b217d702f151c827cebf33f53d3689ee4e1542127bd2a46a24c
lang: ko
lang_reason: source-material
---

# co-architect

> **언어**: [English](README.md) · **한국어**
> **상태**: ⚠️ Beta — v0.1.0
> Architecture firm collaboration variant integrating design (UI/UX, service design, prototyping), research (analysis, content), project coordination (scheduling, acquisition), and engineering (SketchUp, ZWCAD) into a unified 5-team workspace with 6 named workflows.

## 개요

Architecture firm collaboration variant integrating design (UI/UX, service design, prototyping), research (analysis, content), project coordination (scheduling, acquisition), and engineering (SketchUp, ZWCAD) into a unified 5-team workspace with 6 named workflows.. 전체 아키텍처와 표준은 docs/context.md를 참고하세요.

## 빠른 시작

이것은 워크스페이스 템플릿의 beta 변형입니다. `templates/common`에서 상속하며 변형별 맞춤 설정을 포함합니다.

> **설계 게이트 (ADR-0074)**: 코드 변경에는 스펙이 동반되어야 합니다 — `docs/designs/<spec-id>-design.md`를 만들고 등록한(`bun scripts/spec-register.ts --file <설계문서> --source manual`) 뒤 `/sync`하세요. 동기화 시 스펙 검사가 문서 없는 코드 변경을 차단합니다; 사소한 변경은 `--spec-exempt=E1..E5`를 쓸 수 있습니다.

### Claude Code 사용자:

자세한 지침은 `CLAUDE.md`를 참고하세요.

### Gemini CLI 사용자:

자세한 지침은 `GEMINI.md`를 참고하세요.

**지원 플랫폼**(지침 표면, `platform_surfaces` 레지스트리 기준): Claude Code(`CLAUDE.md`), Gemini와 Gemini CLI(레거시 Google 경로), Antigravity(`GEMINI.md`), Codex(`CODEX.md`, `.codex/`), Hermes(`HERMES.md`, `.hermes/`)입니다.

**호스트와 제공자**: **Orca**는 지원 호스트 하네스입니다 — 이 도구들을 실행하고 각 도구의 지침 파일을 그대로 읽으며 자체 지침 파일·스킬 미러·명령 미러·훅 파일은 갖지 않습니다(ADR-0114). 티어 고정 실행은 `bun scripts/orca-dispatch.ts`와 `orca_routes` 레지스트리를 사용합니다. **OpenCode**도 표면이 아니라 호스트입니다 — `OPENCODE.md`나 `.opencode/` 지침 디렉터리가 없고 `AGENTS.md` 단일 출처를 읽으며 `opencode.json`으로 설정합니다. Orca에서는 `opencode-deepseek` / `opencode-zai` 라우트로 이어집니다. **DeepSeek**(`dsh` / `dsh-account` 라우트)과 **Z.AI**(`opencode-zai` 라우트와 `zcode` 하네스)는 별도 플랫폼이 아니라 호스팅 모델 제공자입니다. `zcode`와 `hermes` 라우트는 모델 고정이 불가능하므로 `--allow-unpinned`가 필요합니다. 워크스페이스 가이드: `docs/guides/orca-platform-integration.md`.

## 팀 미션

**미션:** Architecture firm collaboration variant integrating design (UI/UX, service design, prototyping), research (analysis, content), project coordination (scheduling, acquisition), and engineering (SketchUp, ZWCAD) into a unified 5-team workspace with 6 named workflows.

## AI 팀 소개

당신의 파트너는 각기 고유한 역할을 가진 전문 에이전트들입니다. **프로젝트 매니저(PM)**가 유일한 진입점이며 나머지 팀을 조율합니다.

| 에이전트 | 역할 | 티어 | 모델 |
|---------|------|------|------|
| **pm** | Project Manager (PM) — cross-team orchestrator; routes to Design / Research / Project / Engineering team leads at Phase 0 | medium | inherit |
| **technical-writer** | Technical writer - creates API documentation, technical guides, and developer re | medium | inherit |
| **design-lead** | Design system architect - defines visual language, design tokens, and component  | high | inherit |
| **zwcad-drafter** | ZWCAD technical drawing specialist | medium | inherit |
| **content-writer** | Content writer - transforms research into clear, accessible documentation and co | medium | inherit |
| **architect** | Produces implementation plans and design docs for co-architect's software/platfo | high | inherit |
| **analyst** | Research analyst - conducts systematic investigation, data synthesis, and eviden | medium | inherit |
| **project-coordinator** | Project coordinator - manages schedules, stakeholder communication, and delivery | low | inherit |
| **mep-engineer** | Mechanical, Electrical, Plumbing (MEP) and building services specialist | medium | inherit |
| **drafting-architect** | Architectural drafting standards lead and detail drawing specialist | medium | inherit |
| **design-storyteller** | Design storyteller - provides philosophical foundation, meaning, and narrative c | medium | inherit |
| **sketchup-modeler** | Engineering Team lead and 3D architectural modeling specialist | medium | inherit |
| **ux-researcher** | User research specialist - conducts user interviews, usability testing, and rese | medium | inherit |
| **bylaw-expert** | Building code, zoning ordinance, and regulatory compliance specialist | medium | inherit |
| **typography-expert** | Typography expert - specializes in font selection, type systems, and visual hier | medium | inherit |
| **visualization-expert** | Architectural 3D rendering and visual presentation specialist | medium | inherit |
| **storyteller** | Organizational storyteller - shapes organizational culture, manages change narra | medium | inherit |
| **prototype-engineer** | Interactive prototyping specialist - creates functional prototypes for testing a | medium | inherit |
| **interior-designer** | Interior architecture, space planning, and finish material specialist | medium | inherit |
| **visual-designer** | Visual design execution - creates UI designs, mockups, and design specifications | medium | inherit |
| **structural-engineer** | Structural engineering and load-bearing system specialist | medium | inherit |
| **ms365-expert** | Microsoft 365 expert - provides guidance on Outlook, Word, Excel, PowerPoint, Sh | low | inherit |
| **service-designer** | Service designer - designs end-to-end service experiences, customer journeys, an | medium | inherit |

## 스킬

- **zwcad-ai-drawing**: 
- **script-lifecycle-manager**: 
- **explain-me**: 
- **team-builder**: 
- **service-design**: 
- **source-command-commit-push-pr**: 
- **skill-lifecycle-manager**: 
- **ci-triage**: 
- **i18n-formatting**: 
- **project-review**: 
- **translate**: 
- **standup-synthesizer**: 
- **platform-command-lifecycle-manager**: 
- **token-usage-lint**: 
- **cad-svg-preview**: 
- **gateguard**: 
- **finishing-a-development-branch**: 
- **i18n-audit**: 
- **api-documentation**: 
- **handbook**: 
- **i18n-locale-config**: 
- **security-scan**: 
- **decision-record**: 
- **handbook-sync-audit**: 
- **meeting-facilitation**: 
- **platform-skill-lifecycle-manager**: 
- **research-analysis**: 
- **accessibility-audit**: 
- **design-foundation**: 
- **agent-lifecycle-manager**: 
- **ui-ux-design-intelligence**: 
- **update-bun-packages**: 
- **sync**: 
- **cad-space-recognition**: 
- **documentation-writing**: 
- **i18n-layout**: 
- **cad-server-manager**: 
- **evidence-ledger**: 
- **generate-room-elevation**: 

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

**유형**: collaboration

이 변형은 General work, research, documentation, and project coordination에 중점을 둡니다.

> **⚠️ 베타 변형** — 프로덕션 용도가 아닙니다.

- **클라이언트 참여**: 0/2 (변형 거버넌스 규칙 참조)
- **베타 기간**: 0/2개월
- **추가 검증**: 대기 중

승급 기준은 `scripts/helpers/variant-governance-rules.ts`를 참조하세요.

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
