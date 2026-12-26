---
sync_version: 1
translated_from_hash: 056bf66b97b0815faf462c01009036910280c261a5097a228e0b98e252e9bb52
lang: ko
lang_reason: source-material
---

# co-security

> **언어**: [English](README.md) · **한국어**
> **상태**: ✅ Stable — v1.0.0
> Red Team 작업, 위협 모델링, 모의 해킹, 크로스 플랫폼 패치 자동화를 위한 보안 검토 및 엔지니어링 워크플로 변형입니다. 레드팀 리더, 위협 모델링, 모의 해킹, 패치 엔지니어링, 보고서 작성을 다루는 전문 보안 에이전트를 포함합니다.

## 개요

**Co-Security** 워크스페이스에 오신 것을 환영합니다. 이곳은 여러분의 전담 AI 레드팀 및 위협 모델링 에이전트 팀입니다. Claude 및 Gemini AI 어시스턴트와의 협업에 최적화된 이 템플릿은 프로젝트 첫날부터 여러분을 지원할 전문 AI 에이전트 팀을 제공합니다. 전체 아키텍처와 표준은 `docs/context.md`를 참고하세요.

## 빠른 시작

이것은 워크스페이스 템플릿의 stable 변형입니다. `templates/common`에서 상속하며 변형별 맞춤 설정을 포함합니다.

### Claude Code 사용자:

자세한 지침은 `CLAUDE.md`를 참고하세요.

### Gemini CLI 사용자:

자세한 지침은 `GEMINI.md`를 참고하세요.

**지원 플랫폼**(지침 표면, `platform_surfaces` 레지스트리 기준): Claude Code(`CLAUDE.md`), Gemini와 Gemini CLI(레거시 Google 경로), Antigravity(`GEMINI.md`), Codex(`CODEX.md`, `.codex/`), Hermes(`HERMES.md`, `.hermes/`)입니다.

**호스트와 제공자**: **Orca**는 지원 호스트 하네스입니다 — 이 도구들을 실행하고 각 도구의 지침 파일을 그대로 읽으며 자체 지침 파일·스킬 미러·명령 미러·훅 파일은 갖지 않습니다(ADR-0114). 티어 고정 실행은 `bun scripts/orca-dispatch.ts`와 `orca_routes` 레지스트리를 사용합니다. **OpenCode**도 표면이 아니라 호스트입니다 — `OPENCODE.md`나 `.opencode/` 지침 디렉터리가 없고 `AGENTS.md` 단일 출처를 읽으며 `opencode.json`으로 설정합니다. Orca에서는 `opencode-deepseek` / `opencode-zai` 라우트로 이어집니다. **DeepSeek**(`dsh` / `dsh-account` 라우트)과 **Z.AI**(`opencode-zai` 라우트와 `zcode` 하네스)는 별도 플랫폼이 아니라 호스팅 모델 제공자입니다. `zcode`와 `hermes` 라우트는 모델 고정이 불가능하므로 `--allow-unpinned`가 필요합니다. 워크스페이스 가이드: `docs/guides/orca-platform-integration.md`.

## 팀 미션

**미션:** 종합적인 멀티 에이전트 보안 점검 파트너십 제공.

우리는 특정 작업 단계를 전문 에이전트에게 위임하여 컨텍스트 과부하를 줄이도록 설계되었습니다. 전지전능한 단일 AI와 대화하는 대신, 여러분은 전체 제품 팀과 협업하는 사용자 또는 팀 리더 역할을 수행합니다. 여러분이 비전을 제시하는 동안, 우리는 범위 설정, 위협 모델링, 모의 해킹, 패치 단계를 처리하는 것을 목표로 합니다.

## AI 팀 소개

당신의 파트너는 각기 고유한 역할을 가진 전문 에이전트들입니다. **프로젝트 매니저(PM)**가 유일한 진입점이며 나머지 팀을 조율합니다.

| 에이전트 | 역할 | 티어 | 모델 |
|----------|------|------|------|
| **PM** | 프로젝트 매니저 — 워크플로 조율, 디스패치, 품질 게이트 | high | inherit |
| **red-team-lead** | 공격 전략 수립, 취약점 공격 총괄 | high | inherit |
| **threat-modeler** | STRIDE/PASTA 분석, 공격 트리 구성 | high | inherit |
| **pentester** | 실무 모의 해킹, PoC(개념 증명) 개발 | medium | inherit |
| **patch-engineer** | 조치 스크립트 개발, 앤서블(Ansible) 플레이북 작성 | medium | inherit |
| **report-writer** | 기술 및 요약 보고서 작성, CVSS 점수 산정 | medium | inherit |
| **i18n-specialist** | 로캘 미러의 로캘 구성, 로캘별 포맷팅, 텍스트 레이아웃 가이던스 (common extends-stub; 인게이지먼트 파이프라인 외부) | medium | inherit |

## 스킬

- **sarif-exporter**: 보안 스캔 결과, 위협 매트릭스, 취약점 발견 사항을 표준 SARIF v2.1.0(정적 분석 결과 교환 형식) JSON 보고서로 내보냅니다.
- **stride-threat-matrix**: 아키텍처, API 엔드포인트, 데이터 흐름, 인프라 모델을 위한 자동화된 STRIDE 위협 매트릭스 생성 및 DREAD 위험 평가 프레임워크입니다.
- **verify-authorization**: 필수 게이트 — 서명된 승인 문서가 존재하고 모든 필수 필드를 포함하는지 확인한 후에야 Phase 1 이상(정찰, 취약점 공격, 패치) 작업을 진행할 수 있습니다. 승인이 누락되거나 불완전하면 작업을 차단합니다.
- **finding-reconciliation**: 여러 스캔 패스와 도구에서 수집된 중복·중첩 보안 발견 사항을 코드 위치와 규칙 식별자 기준으로 하나의 중복 제거된 발견 세트로 병합하여 보고 및 SARIF 내보내기에 사용합니다.
- **samm-maturity**: OWASP SAMM 성숙도 자가 평가 — 5개 비즈니스 함수 전반의 15개 스트림에 대해 3단계 성숙도 루브릭으로 점수를 산정하고 개선 로드맵을 생성합니다.
- **spdx-sbom**: 의존성 매니페스트에서 SPDX 2.3(ISO/IEC 5962) 소프트웨어 BOM을 생성하여 규정 준수와 취약점 분석에 사용하는 표준 JSON SBOM을 만듭니다.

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

우리와의 작업은 품질을 극대화하고 충돌을 방지하도록 구조화되어 있습니다. 다음은 우리의 표준 워크플로입니다:

### A. PM 게이트웨이

항상 **PM**과 대화하여 요청을 시작하세요. 전문 에이전트를 직접 호출하지 마십시오. PM이 요청을 분석하고 적절한 전문가를 투입합니다.

### B. 표준 워크플로 단계

1. **승인 게이트:** PM이 모든 작업 전에 `verify-authorization` 스킬을 실행하여 권한을 확인합니다.
2. **위협 모델링:** **Threat Modeler**가 공격 표면을 분석하고 모델링합니다.
3. **취약점 공격:** **Red Team Lead**와 **Pentester**가 승인된 모의 해킹을 수행합니다.
4. **조치 및 보고:** **Patch Engineer**가 패치를 배포하고 **Report Writer**가 결과를 문서화합니다.
5. **검토 및 동기화:** `/sync "커밋 메시지"`를 사용하여 안전하게 커밋하고 PR을 엽니다.

### C. 사용 가능한 명령어

일상적인 작업은 슬래시 명령어(Claude Code 및 Gemini CLI에서 Skill로 등록됨)로 구동됩니다:

- `/sync "feat: ..."` — 전체 파이프라인: memlog → changelog → audit → commit → PR.
- `/changelog "..."` — `CHANGELOG.md`에 항목 추가.
- `/memlog "summary"` — 오늘 세션 로그에 요약 추가.
- `meeting-facilitation` — 구조화된 인라인 다중 에이전트 토론 진행 (스킬; 기존 `/meeting` 슬래시 명령어는 폐기됨).

### E. 산출물 위치

- `docs/threat-models/` — STRIDE 표, 공격 트리, MITRE ATT&CK 매핑.
- `docs/findings/` — CVSS 점수가 포함된 취약점 발견 티켓 (`FIND-NNNN.md`).
- `docs/reports/` — 모의 해킹 보고서 및 요약 보고서.
- `playbooks/PATCH-NNNN.yml` — 발견 건별 Ansible 플레이북. **Patch Engineer**가 인게이지먼트 시점에 작성하며, 이 저장소는 `playbooks/` 트리를 제공하지 않습니다.
- `docs/patches/PATCH_LOG.md` — 첫 조치부터 **Patch Engineer**가 유지 관리하는 패치 작업 인게이지먼트 로그. 이 저장소는 저장소 루트 `PATCH_LOG.md`를 제공하지 않습니다.

작업 중심의 사용 안내(시나리오 → 에이전트 조회, 단계 구조, 산출물 경로)는 [`docs/user-guide_ko.md`](docs/user-guide_ko.md)를 참고하세요.

## 변형 유형

**유형**: security

이 변형은 보안 검토, 모의 해킹, 위협 모델링, 패치 엔지니어링에 중점을 둡니다.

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
