---
translated_from_hash: b7ebbf6f59db7f3199acd6d3ade7dd29c4e6c77a14d04e537e002cec18ca9a3f
sync_version: 4
lang: ko
lang_reason: source-material
---

**언어**: [English](README.md) · [한국어](README_ko.md) · [Español](README_es.md) · [日本語](README_ja.md)

---

# AI 워크스페이스 표준 (AI Workspace Standards)

> **모든 AI 코딩 도구를 아우르는 Vibe Coding 및 Harness Engineering 마스터 구성입니다.**

이 저장소는 워크스페이스 루트 아래의 모든 프로젝트에서 공유되는 표준을 정의합니다. 워크스페이스 루트(Windows의 경우 `C:\git`, macOS/Linux의 경우 `~/git`)로 직접 클론하여 모든 프로젝트가 동일한 AI 행동 지침, 워크플로 및 품질 규칙을 자동으로 상속받도록 설계되었습니다.

## 🎥 영상 소개

[![co-workspace — 영상 소개](https://i.ytimg.com/vi/q_creOFes7I/maxresdefault.jpg)](https://www.youtube.com/watch?v=q_creOFes7I)

[SungHyuk Park](https://www.youtube.com/@SungHyukPark1997)이 소개하는 **co-workspace** 영상입니다.

---

## 이게 무엇인가요?

현대적인 AI 지원 개발에는 프롬프트 이상의 것이 필요합니다. 모든 프로젝트에 걸쳐 모든 AI 도구가 따르는 **일관되고 강제된 행동 규약(contract)**이 필요합니다. 이 저장소는 다음을 제공합니다:

| 관심사 | 파일 | 대상 |
|---------|------|----------|
| 공유 워크스페이스 표준 | [`CONSTITUTION.md`](CONSTITUTION.md) | 모든 AI 도구 |
| 공유 에이전트 인덱스 (씬 디스패처) | [`AGENTS.md`](AGENTS.md) | 모든 AI 도구 — Hermes Agent는 이 파일을 네이티브로 읽습니다 |
| Claude Code 행동 지침 | [`CLAUDE.md`](CLAUDE.md) | Claude Code (CLI + Desktop) |
| Gemini / Antigravity 행동 지침 | [`GEMINI.md`](GEMINI.md) | Gemini CLI + Antigravity 엔진 |
| Codex 행동 지침 | [`CODEX.md`](CODEX.md) | Codex (CLI + Desktop App) |
| 운영 워크플로 참조 | [`docs/governance/agents/`](docs/governance/agents/) | 모든 AI 도구 (AGENTS.md의 포인터 대상, ADR-0090) |
| 변경 이력 | [`CHANGELOG.md`](CHANGELOG.md) | 전체 |

### 두 가지 철학, 하나의 표준

**Vibe Coding (바이브 코딩)** - AI가 주도합니다. 개발자가 의도를 설명하면 AI 에이전트(PM → Architect → Designer → Code Writer → Test Runner)가 자율적으로 전체 워크플로를 실행합니다. 이 표준은 자율적인 실행을 안전하고 감사(audit) 가능하게 유지하는 가드레일을 정의합니다.

**Harness Engineering (하네스 엔지니어링)** - 개발자가 프로세스에 참여합니다. AI 도구는 정밀 도구로서 작동합니다: 외과적 편집, 명시적 계획, 필수 검토 게이트. 이 표준은 AI의 결과물을 예측 가능하고 검토할 수 있도록 유지하는 하네스를 정의합니다.

---

### 내장 국가 프로필

한국 관할권 지원이 워크스페이스에 기본 포함되어 있습니다: **KR 국가 프로필**([`templates/co-news/docs/countries/KR.md`](templates/co-news/docs/countries/KR.md) 예시 참고), **KR 스코프 `k-*` 데이터 스킬 6종**(법령 조회 `k-law`, 공시 `k-dart`, 통계 `k-kosis`, 시장 데이터 `k-krx`, 거시경제 `k-ecos`, 공공데이터 `k-opendata`), 프로젝트별 국가 구성(`variant.json` `country_config`). 프로젝트가 대상 국가를 선언하면, KR 프로젝트는 k-* 스킬과 한국 규제 앵커, `.env.sample`의 국가 API 키 블록을 자동으로 받습니다 — 자세한 것은 [`templates/common/docs/country-profiles.md`](templates/common/docs/country-profiles.md)를 참고하세요. 현재 KR 프로필을 포함하는 변형: co-abap, co-architect, co-consult, co-deck, co-export, co-hr, co-newbiz, co-news, co-price, co-safety, co-work.


## 사전 요구 사항 (Prerequisites)

이 워크스페이스를 사용하기 전에 필수 소프트웨어가 설치되어 있는지 확인하세요.

> **📖 상세 가이드**: 전체 설치 지침 및 문제 해결은 [시작 가이드](docs/guides/getting-started.md)를 참조하세요.

### 필수 도구

| 도구 | 버전 | 용도 | 설치 |
|------|------|------|------|
| **Git** | 2.x+ | 버전 관리 및 훅 자동화 | [git-scm.com](https://git-scm.com/downloads) |
| **Bun** ⭐ | 1.x+ | TypeScript 스크립트, 프로젝트 생성 (필수) | `curl -fsSL https://bun.sh/install \| bash` |

**주요 변경사항**: Bun은 이제 프로젝트 생성에 **필수**입니다 (Python/PowerShell 인라인 코드를 대체합니다).

### 선택적 도구

| 도구 | 용도 | 설치 |
|------|------|------|
| **GitHub CLI (gh)** | PR 자동화 | [cli.github.com](https://cli.github.com/) |

### 빠른 확인

```bash
# 필수 도구 확인
git --version    # 2.x.x 이상이어야 합니다
bun --version    # 1.x.x 이상이어야 합니다
gh --version     # 선택 사항: PR 자동화
```

**설치 안내**: 자세한 설치 지침은 [시작 가이드](docs/guides/getting-started.md#-essential-software-must-have)를 참조하세요.

### Windows 사전 요구 사항 (테스트 스위트 실행)

Windows에서 단위 테스트 스위트(`bun scripts/test-runner.ts unit`)를 실행하려면
위의 도구 외에 세 가지 환경 요구 사항이 있습니다 (issue #2192 블로커 5):

| 요구 사항 | 이유 |
|-------------|-----|
| **개발자 모드** (설정 → 시스템 → 개발자용), 또는 관리자 권한 셸 | 10개 이상의 단위 테스트 파일이 `symlinkSync`를 직접 호출하며 기능 가드가 없습니다. 개발자 모드가 없으면 symlink 호출에서 `EPERM`으로 실패합니다. |
| **Git의 `usr\bin` 디렉터리를 PATH에 추가** (예: `C:\Program Files\Git\usr\bin`) | `tests/unit/commit-msg-hook.test.ts`는 `bash`를, `tests/unit/automation-lock.test.ts`는 프로세스 생존 확인용으로 `true`를 spawn합니다. Windows용 Git 설치 관리자는 기본적으로 메인 `Git\bin`만 PATH에 추가합니다. |
| **Bun 1.5.x** | CI는 bun 버전을 `toolchain.json`에서 읽습니다 (`.github/workflows/test.yml`); `package.json` engines는 `bun >= 1.0.0`을 요구합니다. 스위트 실행에 Node.js는 **필요하지 않습니다** — Bun이 유일한 런타임입니다 (CI의 `node-version` 매트릭스 값은 브랜치 보호 체크 컨텍스트 이름 지정용일 뿐입니다). |

---

## 빠른 시작 (Quick Start)

### 0. 사전 요구 사항 설치 (필요한 경우)

```bash
# Bun 설치 (필수) — https://bun.sh/docs/installation
curl -fsSL https://bun.sh/install | bash   # Unix/Linux/macOS
powershell -c "irm bun.sh/install.ps1 | iex"  # Windows

# 설치 확인
git --version
bun --version
```

> **참고**: `scripts/install-bun.sh` 및 `install-bun.ps1`은 제거되었습니다. 워크스페이스 스크립트를 사용하기 전에 [bun.sh](https://bun.sh)에서 직접 Bun을 설치하세요.

### 1. 워크스페이스 루트로 클론

```bash
# Windows
git clone https://github.com/5throck/ai-workspace-standards.git C:\git

# macOS / Linux
git clone https://github.com/5throck/ai-workspace-standards.git ~/git
```

### 2. Claude Code 열기 (또는 선호하는 AI 도구)

```bash
claude
```

> Git 훅 (`.githooks/`)은 `.claude/settings.json`의 `SessionStart` 훅을 통해 첫 Claude 세션 시작 시 자동으로 구성됩니다 — 별도의 `git config`가 필요하지 않습니다.

### 3. 첫 번째 프로젝트 생성

```bash
# 기본값 (최신 템플릿, co-develop variant) — 모든 플랫폼 동일
bun scripts/new-project.ts "my-project-name"

# variant 지정
bun scripts/new-project.ts "my-project-name" --variant co-develop

# 특정 템플릿 버전 사용 (목록 확인: bun scripts/list-template-versions.ts)
bun scripts/new-project.ts "my-project-name" --version 0.33.1
```

#### 지원 플랫폼 (도구 9종, 프로필 4개)

AI 도구 9종은 플랫폼 프로필 4개로 묶입니다. `--platform`으로 프로필을 고릅니다 (ADR-0100). Google 도구 3종(Gemini CLI, Antigravity IDE, Antigravity CLI)은 `antigravity` 프로필을 함께 씁니다 — Gemini CLI는 레거시 Google 경로(레지스트리 계열 `gemini`, `gemini-cli`)이며 Antigravity IDE와 Antigravity CLI가 기본 Google 표면입니다. Codex 도구 3종은 `codex` 프로필을 함께 씁니다.

| 도구 | 프로필 | 지침 파일 |
|------|--------|-----------|
| Claude Code CLI, Claude Code Desktop App | `claude` | `CLAUDE.md` |
| Gemini CLI, Antigravity IDE, Antigravity CLI | `antigravity` | `GEMINI.md` |
| Codex CLI, Codex Desktop App, Codex IDE extension | `codex` | `CODEX.md`, `.codex/` |
| Hermes Agent | `hermes` | `HERMES.md`, `.hermes/` |

**호스트와 제공자** — 위 도구를 실행하거나 모델을 제공하는 계층입니다. 자체 지침 파일을 전달하지 않으므로 표에 행을 추가하지 않고 `platform_surfaces` 항목도 갖지 않습니다:

- **Orca**는 지원 호스트 하네스입니다(ADR-0114). 표의 어느 도구든 실행하고 그 도구의 지침 파일을 그대로 읽습니다. 자체 지침 파일·스킬 미러·명령 미러·훅 파일은 갖지 않습니다. 티어 고정 실행은 `orca_routes` 레지스트리와 `models.<platform>.<tier>`를 통해 `bun scripts/orca-dispatch.ts`가 처리합니다.
- **OpenCode**도 호스트입니다. `OPENCODE.md`도 `.opencode/` 지침 디렉터리도 없습니다. `AGENTS.md` 단일 출처를 읽고 `opencode.json`(`JSON_MERGE` 설정 표면)으로 설정합니다. Orca에서는 `opencode-deepseek`, `opencode-zai` 라우트로 이어집니다.
- **DeepSeek**과 **Z.AI**는 별도 플랫폼이 아니라 호스팅 모델 제공자입니다. DeepSeek은 `dsh`, `dsh-account`, `opencode-deepseek` 라우트로, Z.AI는 `opencode-zai`와 `zcode`(Z.AI 하네스)로 실행됩니다. `zcode`와 `hermes` 라우트는 모델 고정이 불가능하므로 `--allow-unpinned`가 필요합니다.

라우트·effort 규칙: [`docs/guides/orca-platform-integration.md`](docs/guides/orca-platform-integration.md). 표면별 기능의 권위 있는 표는 [`docs/workspace-schema.json`](docs/workspace-schema.json)의 `platform_surfaces`입니다.

```bash
# 모든 프로필 (기본값)
bun scripts/new-project.ts "my-project-name" --platform all

# 프로필 하나
bun scripts/new-project.ts "my-project-name" --platform claude

# 쉼표로 나눈 목록은 고른 프로필들의 파일을 합쳐서 남깁니다
bun scripts/new-project.ts "my-project-name" --platform claude,codex
```

- `--platform`에는 `all`(기본값), 프로필 하나, 또는 쉼표로 나눈 목록을 쓸 수 있습니다. `all`은 다른 값과 함께 쓸 수 없습니다.
- 고른 프로필의 파일은 모두 남고, 고르지 않은 프로필의 파일은 지워집니다. 공용 파일(`AGENTS.md`, `skills/`, `.agents/`)은 늘 남습니다.
- 예전 값 `both`는 `all`로 처리되며 경고가 나옵니다.
- 이제 `--platform codex`만 쓰면 `CLAUDE.md`와 `GEMINI.md`도 지워집니다. 예전 결과가 필요하면 `--platform codex,claude,antigravity`를 쓰세요.
- `adopt-project`와 `migrate-project`도 `hermes`를 받습니다. 고른 목록은 프로젝트 루트의 `template-version.txt`(구버전 경로 `.claude/template-version.txt`도 허용)에 `platform=<목록>`으로 적힙니다.

> **[Breaking Change — 2026-06-11]**: `bash scripts/new-project.sh` 및 `.\scripts\new-project.ps1`은 `bun scripts/new-project.ts`로 대체되었습니다 (ADR-0036). 기존 alias나 CI 파이프라인을 갱신하세요.

각 새 프로젝트는 선택한 template variant를 기반으로 `docs/context.md`, `AGENTS.md`, `agents/pm.md` 및 모든 필수 설정 파일과 함께 생성됩니다. 사용된 템플릿 버전과 variant는 프로젝트 루트의 `template-version.txt`에 기록되고, 전달된 `docs/<variant>.context.md` 푸터가 같은 출처 정보(`Template-Version` / `Template-Variant`)를 함께 담아 추적 가능성을 보장합니다.

### 4. 새 프로젝트로 이동 및 PM 킥오프 시작

**중요 (CRITICAL)**: 프로젝트 생성이 완료되면 반드시 현재 AI 세션을 종료하고, 방금 생성한 프로젝트 폴더 내부로 이동하여 새로운 AI 세션을 시작해야 합니다. 루트 폴더(최상단)에 계속 머물러 있으면, AI가 프로젝트 전용 환경 설정 파일을 읽지 못해 PM 킥오프 미팅이 생략됩니다.

**더 나은 결과를 위한 컨텍스트 제공**

PM 에이전트는 다음 정보를 명확히 제공할 때 가장 잘 작동합니다:
1. **프로젝트 목표** - 무엇을 만들 것인가
2. **에이전트 팀 힌트** (선택 사항) - 제안하는 전문 에이전트
3. **기대 결과물** - 구현 계획, 디자인, 코드

```bash
# 1. 실행 중인 AI 세션 종료
# 2. 새로 생성된 프로젝트 폴더로 이동
cd "my-project-name"

# 3. 새로운 AI 세션을 시작하여 프로젝트 컨텍스트를 로드
claude
# 또는
agy
```

**예시: 테트리스 게임 만들기**

```
> "TypeScript로 테트리스 게임을 만들어 줘. 전문 에이전트 팀을 구성해
> 줘 (game-design은 게임 메카닉, game-logic은 충돌 감지, graphics는
> 렌더링, qa는 테스트 담당). 킥오프 미팅을 시작해서 구현 계획을
> 만들어 줘."
```

이렇게 하면 PM 에이전트가 다음을 명확히 이해할 수 있습니다:
- 요구사항을 분석
- 적절한 에이전트 팀 구성 (기본 또는 커스텀)
- 초점이 맞춰진 킥오프 아젠다 생성
- 승인을 위한 구체적인 계획 제시

---

## 저장소 구조 (Repository Structure)

```
C:\git\ (워크스페이스 루트 - 현재 저장소)
├── CONSTITUTION.md          # 마스터 표준 - 모든 세션에서 가장 먼저 읽어야 함
├── AGENTS.md                # 공유 에이전트 인덱스 (씬 디스패처) - 모든 AI 도구
├── CLAUDE.md                # Claude Code 워크스페이스 동작 설정
├── GEMINI.md                # Gemini CLI / Antigravity 워크스페이스 동작 설정
├── CODEX.md                 # Codex CLI / Desktop App 워크스페이스 동작 설정
├── SECURITY.md              # 표준 GitHub 취약점 보고 정책
├── CHANGELOG.md             # 워크스페이스 레벨 변경 이력
├── README.md                # 영문 README
├── README_ko.md             # 본 파일 (국문)
├── memory/                  # 워크스페이스 레벨 메모리 로그
├── agents/                  # Workspace-level specialist agents
├── skills/                  # Workspace-level reusable skills
├── tests/                   # Integration and unit test suites
├── scripts/                 # 공통 자동화, 템플릿 검증 및 문서 감사 스크립트
├── .githooks/               # PR 산출물 강제 및 시크릿 검사를 위한 Git 훅
├── .claude/ .gemini/ .agents/ .codex/ .hermes/   # AI 툴 플랫폼 디렉터리 (설정, 스킬 미러, 슬래시 명령어)
├── Handbooks/               # 공개 학습 핸드북의 로컬 소스
├── .trail/                  # 저장소 컨텍스트 그래프 인덱스/캐시 (Trail, ADR-0076)
├── schemas/                 # 공유 JSON 스키마
├── tickets/                 # 거버넌스 의사결정 티켓
├── docs/                    # 거버넌스 문서 — 매니페스트 및 생성 기준: docs/README.md
│   ├── governance/agents/   #   운영 워크플로 참조 (AGENTS.md 포인터 대상)
│   └── standards/           #   공통 표준 (LLM 상호작용 표준, ADR-0098)
└── templates/               # 새 프로젝트 스캐폴딩을 위한 버전 관리 템플릿들
    ├── common/              # 모든 템플릿이 공통으로 사용하는 스크립트/스킬/깃훅
    ├── co-develop/          # ✅ Stable — 종합 소프트웨어 개발 에이전트 팀
    ├── co-design/           # ✅ Stable — 특화된 UI/UX 디자인 에이전트 팀
    ├── co-work/             # ✅ Stable — 범용 협업 및 문서화 에이전트 팀
    ├── co-security/         # ✅ Stable — 레드팀 및 위협 모델링 에이전트 팀
    ├── co-consult/          # ✅ Stable — 전략 컨설팅 및 분석 에이전트 팀 (KR 국가 프로필 포함)
    ├── co-deck/             # ✅ Stable — 강연 자료 및 프레젠테이션 제작 에이전트 팀
    ├── co-game/             # ✅ Stable — HTML5 Canvas 게임 개발 에이전트 팀
    ├── co-export/           # ✅ Stable — 수출입 무역 컴플라이언스 에이전트 팀 (KR 국가 프로필 포함)
    ├── co-news/             # ✅ Stable — 경제/금융 저널리즘 에이전트 팀 (KR 국가 프로필 포함)
    ├── co-abap/             # ✅ Stable — SAP ABAP 개발 에이전트 팀
    ├── co-hr/               # ✅ Stable — 노무/HR 컨설팅 에이전트 팀 (KR 국가 프로필 포함)
    ├── co-safety/           # ✅ Stable — EHS/GxP 컴플라이언스 플랫폼 에이전트 팀 (KR 국가 프로필 포함)
    ├── co-price/            # 🔶 Beta — 가격 관리 및 컨설팅 시뮬레이터 (다산업, KR 국가 프로필 포함)
    ├── co-newbiz/           # 🔶 Beta — 실행되는 웹 애플리케이션을 함께 담은 신사업 검토 팀 (KR 국가 프로필 포함)
    ├── co-architect/        # 🔶 Beta — 건축사사무소 협업 에이전트 팀 (KR 국가 프로필 포함)
    ├── co-learning/         # 🔶 Beta — 학습·평가 워크플로 에이전트 팀 (co-develop 파생)
    └── co-utility/          # 🔶 Beta — 독립 유틸리티/도구 앱 에이전트 팀 (adoption-only; QuickDL 도입에서 도출)
```

각 하위 프로젝트는 자체 디렉토리 및 개별 Git 저장소로 관리됩니다:

```
C:\git\
├── my-project\              # 독립적인 git 저장소
│   ├── docs/context.md      # 프로젝트 지식 (모든 AI 도구 공통)
│   ├── AGENTS.md            # 에이전트 인덱스
│   ├── CLAUDE.md            # 프로젝트 레벨 Claude Code 오버라이드
│   └── GEMINI.md            # 프로젝트 레벨 Gemini 오버라이드
└── another-project\         # 또 다른 독립적인 git 저장소
```

> **`Projects/` 디렉토리 (존재하는 경우)**: 일부 워크스페이스 클론에서는 예제/참조용 프로젝트를
> 이 저장소의 작업 트리 안 `Projects/<name>/`에 로컬 편의를 위해 중첩해 둡니다. 각 프로젝트는
> `templates/co-*/`에서 스캐폴딩된, 자체 `.git/`·리모트·히스토리를 가진 완전히 독립적인 git
> 저장소이며 — 여기 중첩되어 있다고 해서 이 저장소의 일부가 되는 것은 아닙니다. 이 저장소 자체의
> 도구(스크립트, 테스트, 감사)는 `Projects/*`를 읽거나 쓰거나 재귀 탐색해서는 안 됩니다 (예:
> 워크스페이스 루트에서 범위를 지정하지 않은 `bun test`를 실행하면 중첩된 모든 프로젝트의
> 테스트 스위트까지 함께 실행됩니다 — `bun run test` → `tests/`처럼 이 저장소 자체 디렉토리로
> 범위를 지정한 명령을 사용하세요).

---

## 세션 시작 체크리스트 (Session Start Checklist)

모든 AI 세션은 다음 체크리스트를 실행하며 시작됩니다 (`CONSTITUTION.md`에 정의됨):

0. `git config core.hooksPath .githooks`
1. `CONSTITUTION.md` (워크스페이스 표준) 읽기
2. 프로젝트의 `docs/context.md` 읽기
3. `AGENTS.md` (공유 에이전트 인덱스 — 씬 디스패처; 포인터 테이블에서 거버넌스 참조 파일로 이동) 읽기
4. 최근 변경 사항 파악을 위해 `memory/MEMORY.md` 확인
5. `docs/context.md ## Session Start Skills`에서 스킬 로드

> **Hermes Agent 사용자**: `hermes config set context_file_max_chars 100000`을 1회 실행하고(AGENTS.md가 기본 20k 컨텍스트 캡 초과) 프로젝트 루트를 `skills.trusted_project_dirs`에 추가하세요 — ADR-0088/0090 참조.

---

## 멀티 에이전트 워크플로 (Multi-Agent Workflow)

이 워크스페이스의 각 템플릿 변형(Variant)은 목적에 맞게 고도로 최적화된 고유의 **다중 에이전트 워크플로와 에이전트 팀**을 제공합니다. 

- **co-develop**: 소프트웨어 개발 및 검증을 위한 6단계 선형 거버넌스 파이프라인
- **co-learning**: 학습·평가 워크플로 — 편향 감사 문항 은행 저작, 개선 대장 검수, 시험 운영 (베타; co-develop 파생)
- **co-utility**: 독립 유틸리티/도구 애플리케이션 워크플로 — 하나의 코어 서비스를 공유하는 다중 인터페이스(웹 UI + 데스크톱 셸 + CLI), 런타임 출력 격리, 로케일 매트릭스 i18n, 외부 입력 보안 감사 (베타; QuickDL 도입에서 도출)
- **co-design**: 빠른 프로토타이핑과 지속적인 사용자 검증에 초점을 맞춘 5단계 반복형(Iterative) 디자인 네이티브 워크플로
- **co-work**: 병렬 작성과 지속적인 이해관계자 검토에 초점을 맞춘 6단계 비동기(Asynchronous) 협업 워크플로
- **co-security**: 레드팀 운영, 위협 모델링, Ansible 기반 패치 자동화를 포함하는 6단계 보안 인게이지먼트 워크플로
- **co-consult**: 리서치, 분석, 산출물 작성, 고객 납품을 아우르는 7단계 전략 컨설팅 워크플로 — 관할권별 리서치 앵커는 docs/countries/의 국가 프로필로 연결됩니다 (KR 프로필 포함)
- **co-deck**: 리서치부터 인쇄 가능한 PDF까지의 11단계 강연 자료 제작 워크플로, 5개의 승인 게이트 포함
- **co-game**: Vanilla TypeScript 기반 HTML5 Canvas 게임 개발 워크플로, 게임 설계, 아케이드/퍼즐 장르, 비주얼 아트, 사운드, 엔진 구현, 디버깅, 테스트 전문 에이전트 포함
- **co-export**: HS 분류, 수출 통제 및 제재 스크리닝, FTA 원산지 결정, 관세 환급, 물류 조정, 시장 진출 전략, 해외 규제 모니터링, 무역 서류를 아우르는 무역/수출 규제 컴플라이언스 워크플로 — 관할권 콘텐츠는 docs/countries/의 국가 프로필로 연결됩니다 (KR 프로필 포함)
- **co-news**: 상장사 보도를 담당하는 경제 기자를 위한 경제/금융 저널리즘 워크플로 — 금융 공시 리서치(DART, KR 국가 프로필의 k-dart), 상법 리서치(k-law, KR 프로필), 인용 레저 기반 팩트체크, AI투 느낌 감소, 금융 인포그래픽 생성. 국가별 데이터 소스·법령은 docs/countries/의 국가 프로필로 연결됩니다 (KR 프로필 기본 포함, 다른 국가는 프로필 추가)
- **co-abap**: PM 주도 오케스트레이션, 6개 SAP 모듈 애널리스트(SD, MM, FI, CO, PP, LE), 기술 실행 에이전트, 자동화된 QA 체인(SyntaxCheck → RunUnitTests → GetCodeCoverage → RunATCCheck)을 갖춘 6단계 SAP ABAP 개발 워크플로
- **co-hr**: 인게이지먼트 인테이크, 대상 관할권의 노동법 컴플라이언스 점검(docs/countries/ 하위 국가 프로필 — KR 프로필 기본 포함), HRM/HRD 설계, 조직 재설계/변화관리를 아우르는 4단계 노무/HR 컨설팅 워크플로 — k-law/k-kosis 규제 리서치 연동(KR 스코프 스킬, KR 국가 프로젝트에만 배포), 12개 에이전트 로스터(PM + 전문가 11인)
- **co-safety**: 한국 산업안전(OSHA-KR, SAPA), 공정안전관리(PSM), GxP 의약품 품질(GMP/GLP/GDP/GCP/GVP), 의료기기 안전(KGMP-MD, ISO 13485), 15개 산업 도메인(화학, 건설, 반도체, 배터리, 조선, 제철 등)을 40명 이상 전문 에이전트로 다루는 6단계 EHS/GxP 컴플라이언스 워크플로 — 관할권 콘텐츠는 docs/countries/의 국가 프로필로 연결됩니다 (KR 프로필 포함)
- **co-price**: 가격 전략, 재무 전략, CPA 감사, 시장 인텔리전스, 인게이지먼트 디렉션을 15개 에이전트 로스터로 아우르는 다산업 가격 관리·컨설팅 시뮬레이터 워크플로 — docs/countries/의 KR 국가 프로필 포함
- **co-newbiz**: 신사업 검토(Green Field, Brown Field) 워크플로입니다. 사람이 결정하는 12단계 게이트와 웹 애플리케이션, MCP 서버, Docker 파일을 담고 있으며, 애플리케이션은 새 프로젝트를 만들 때 한 번 복사합니다. [`templates/co-newbiz/README_ko.md`](templates/co-newbiz/README_ko.md)를 보세요.
- **co-architect**: 디자인(UI/UX, 서비스 디자인, 프로토타이핑), 리서치(분석, 콘텐츠), 프로젝트 코디네이션(일정, 수주), 엔지니어링(SketchUp 3D 모델링, ZWCAD 2D 도면, 구조/MEP 검토)을 23개 에이전트 5팀 로스터로 통합한 건축사사무소 협업 워크플로 — market-research부터 interior-execution까지 6개 이름 워크플로 제공, docs/countries/의 KR 국가 프로필 포함

**💡 Workflow 상세 정보 확인 방법**
구체적인 에이전트 명단(Roster)과 거버넌스 단계는 프로젝트 생성 후 해당 프로젝트 폴더 내의 다음 문서들에서 관리 및 확인할 수 있습니다:
1. `AGENTS.md`: 공유 에이전트 인덱스(씬 디스패처) — 명단과 `docs/governance/agents/` 포인터 테이블 (ADR-0090)
2. `docs/context.md`: 프로젝트의 목표 및 초기 세션 시작을 위한 워크플로 컨텍스트

---

## Template Variants (템플릿 Variant)

새 프로젝트는 버전 관리된 template variant에서 생성됩니다. 템플릿은 Git에서 `template-vX.Y.Z` 태그로 관리됩니다.

| Variant | 상태 | 설명 |
|---------|------|------|
| `co-develop` | ✅ Stable | 소프트웨어 개발 전용 워크플로 — PM, Architect, Designer, Code Writer, Test Runner, Security Monitor |
| `co-design` | ✅ Stable | UI/UX 디자인 워크플로 — PM, Design Lead, UX Researcher, Visual Designer, Prototype Engineer, Storyteller, Service Designer, Typography Expert |
| `co-work` | ✅ Stable | 범용 협업 워크플로 — PM, Analyst, Technical Writer, Content Writer, Project Coordinator, Storyteller, MS365 Expert |
| `co-security` | ✅ Stable | 보안 인게이지먼트 워크플로 — PM, Red Team Lead, Pentester, Threat Modeler, Patch Engineer, Report Writer |
| `co-consult` | ✅ Stable | 전략 컨설팅 워크플로 — Engagement Leader, Strategy Analyst, Industry Expert, Change Management Partner, Communications Lead, Solutions Architect 등. 관할권 리서치 앵커는 국가 프로필로 연결 (KR 프로필 포함) |
| `co-deck` | ✅ Stable | 강연 자료 제작 워크플로 — PM, Version, Research, Storyline, Design, Build, Measure, Export |
| `co-game` | ✅ Stable | HTML5 Canvas 게임 개발 워크플로 — PM, Game Designer, Arcade/Puzzle Designers, Visual Artist, Sound Designer, Game Developer, Game Debugger, Test Runner, Security Monitor |
| `co-export` | ✅ Stable | 수출입 무역 컴플라이언스 워크플로 — PM, HS 분류, 수출 통제, FTA 원산지, 환급, 물류, 시장 진출, 해외 규제 모니터링, 무역 서류. 관할권 콘텐츠는 국가 프로필로 연결 (KR 프로필 포함) |
| `co-news` | ✅ Stable | 경제/금융 저널리즘 워크플로 — PM, Reporter, Fact-Checker, Financial Analyst, Legal Researcher, Style Editor, Visual Editor. 국가별 데이터는 국가 프로필로 연결 (KR 프로필 포함) |
| `co-abap` | ✅ Stable | SAP ABAP 개발 워크플로 — PM, Architect, Code Writer, Test Runner, DBA, DevOps Admin, SAP Investigators, 모듈 애널리스트(SD, MM, FI, CO, PP, LE), Interface/Fiori/Form 전문가, Security Monitor |
| `co-hr` | ✅ Stable | 노무/HR 컨설팅 워크플로 — PM, 노동 컴플라이언스 애널리스트, 노사관계 전문가, 안전보건 담당관, 채용 전문가, 보상·복지 애널리스트, 성과관리 컨설턴트, L&D 전문가, 경력·계승 컨설턴트, 조직설계 컨설턴트, 변화관리 파트너, 데이터 애널리스트. 노동법 적용 범위는 국가 프로필로 연결 (KR 프로필 포함) |
| `co-safety` | ✅ Stable | EHS/GxP 컴플라이언스 플랫폼 워크플로우 — PM/CSO, 40개 이상 전문 에이전트 (비상대응, 컴플라이언스, 법률, 교육, PSM, 리스크, 감사, 15개 산업 도메인, 5개 GxP 도메인), k-law 규제 연구 통합 (KR 전용). 관할권 콘텐츠는 국가 프로필로 연결 (KR 프로필 포함) |
| `co-price` | 🔶 Beta | 다산업 가격 관리·컨설팅 시뮬레이터 — PM, Finance Strategy Lead, CPA Auditor, Pricing Strategist, Market Intelligence Analyst, Engagement Director, KR 국가 프로필 포함 |
| `co-newbiz` | 🔶 Beta | 신사업 검토 — PM, 4개 도메인 리드와 전문 에이전트, 실행되는 웹 애플리케이션 포함 |
| `co-architect` | 🔶 Beta | 건축사사무소 협업 워크플로우 — 디자인·리서치·프로젝트 코디네이션·엔지니어링·플랫폼 엔지니어링 5개 팀 23개 에이전트로 UI/UX 디자인, SketchUp 3D 모델링, ZWCAD 2D 도면, 구조/MEP 검토와 market-research~interior-execution 6개 이름 워크플로를 커버. KR 국가 프로필 포함 |

### 버전 및 Variant 선택

```bash
# 사용 가능한 template 버전 목록 확인
bun scripts/list-template-versions.ts

# 최신 template 사용 (기본값)
bun scripts/new-project.ts my-project

# 특정 버전 지정
bun scripts/new-project.ts my-project --version 0.33.1

# 특정 variant 지정
bun scripts/new-project.ts my-project --variant co-develop
```

### Template 검증

Template 파일을 수정할 때는 라이프사이클 검증기를 실행하여 구조적 문제를 조기에 발견하세요:

```bash
bun scripts/validate-templates.ts
```

검증 항목: 에이전트 frontmatter 완결성, 필수 섹션(`## Meeting Participation`, `## Dispatch Protocol`), AGENTS.md 명단 일치, 공유 파일 동기화 경고. `templates/` 파일이 스테이징될 때 pre-commit을 통해 자동으로 실행됩니다.

---

## 설계 원칙 (Design Principles)

- **`docs/context.md`는 모든 프로젝트의 단일 진실 공급원(SSOT)**입니다 - 모든 AI 도구가 이를 공유합니다.
- **`CLAUDE.md` / `GEMINI.md` (프로젝트 레벨)는 플랫폼 특화 오버라이드만 포함합니다.**
- **PR 전용 워크플로** - 모든 변경 사항은 Pull Request를 통해 `main` 브랜치에 도달합니다. 직접 push는 `.githooks/pre-push`에 의해 차단됩니다.
- **Conventional Commits** - `feat:` / `fix:` / `docs:` / `refactor:` / `chore:` / `test:` / `perf:` / `ci:` / `style:` / `revert:`
- **TypeScript 전용 스크립트** - 모든 `scripts/`는 `bun`으로 실행되는 `.ts` 파일입니다 (ADR-0036). `.sh/.ps1` 파일 없음.
- **코딩 지침 감사** - `docs/context.md`에 `## Coding Guidelines`이 누락된 경우 `audit.ts`가 빌드를 실패 처리합니다.
- **보안 중심 스캐폴드** - 프로젝트에는 자격 증명 유출을 방지하기 위한 시크릿 탐지(`.gitleaks.toml`), `SECURITY.md`, 그리고 안전한 pre-commit 훅이 자동으로 장착됩니다.
- **LLM 상호작용 표준** (ADR-0098) - "정밀한 입력, 직관적인 출력": 지시문은 ASD-STE100 제어 언어를 따르고, 답변은 구현 세부보다 결론과 직관을 먼저 제시합니다 (docs/standards/llm-interaction-standard.md).
- **docs/ 폴더 매니페스트** - docs/의 모든 최상위 폴더는 기록된 목적을 갖습니다 (docs/README.md); 감사 게이트가 미등록 폴더를 차단하고, 새 프로젝트에는 프로젝트용 매니페스트가 함께 제공됩니다.
- **티켓 라이프사이클 아카이브** - 완료 티켓은 7일 경과 후 라이브 스토어를 떠나며(`bun scripts/ticket.ts archive`), 거버넌스 티켓은 tickets/governance/ 아래 git으로 추적됩니다.

---

## 📚 학습 리소스 (Learning Resources)

이 워크스페이스가 처음이라면, 초보자를 위한 입문 과정부터 시작하세요:

**[Claude Code and Multi-Agent Harness](https://5throck.github.io/intro-to-ai-harness/)**

AI 입문자 및 Claude Desktop App 사용자(macOS, Windows, Linux)를 위한 실습 중심 가이드입니다. 4개 파트, 13개 챕터로 구성되어 있으며 — 기초 개념, 두 가지 실습 프로젝트(co-consult, co-deck), 커스텀 에이전트/스킬/팀 구축, 워크플로 자동화를 각 단계별 실습과 함께 다룹니다.

더 깊이 있는 학습을 원하는 실무자를 위해, 종합 교육 핸드북도 제공됩니다:

**[Multi-Agent Harness Engineering 핸드북](https://5throck.github.io/multi-agent-harness-handbook/)**

이 핸드북은 2일간의 집중 커리큘럼으로 구성되어 있습니다:
- **Day 1 — 일반 사용자**: 핵심 AI 개념, Vibe Coding vs. Harness Engineering 원칙, 가드레일, 권한 모델, 기본적인 멀티 에이전트 조작
- **Day 2 — IT 전문가**: 아키텍처 심층 해설 (SSOT 계층 L0→L1→L2), 엔터프라이즈 배포 전략, 커스텀 바리안트 엔지니어링 (Phase A/B), 종합 실습 프로젝트

모든 개념은 지원 플랫폼 세트 — 5개 플랫폼 디렉터리 위의 7개 서페이스 (Claude Code CLI + Claude Desktop App, Gemini CLI, Antigravity, Codex CLI + Codex Desktop, Hermes Agent; CONSTITUTION.md §11 참조) — 에서 시연됩니다.

---

## 기여하기 (Contributing)

이 저장소는 **공개 저장소(Public Repository)**입니다. 누구나 Pull Request를 통해 기여할 수 있습니다.

1. `feat/<slug>`, `fix/<slug>`, `docs/<slug>` 네이밍 규칙을 사용하여 `main`에서 브랜치를 생성합니다.
2. 모든 PR은 `bun scripts/audit.ts`를 통과해야 합니다.
3. 병합(merge)하기 전에 `[Unreleased]` 아래에 `CHANGELOG.md` 항목을 추가합니다.
4. `CONSTITUTION.md §8 - Coding Behavior Guidelines`를 준수합니다.
5. 병합하기 전에 최소 **1명의 승인 검토(approving review)**가 필요합니다.

---

## 프로젝트 사용 통계 공유

이 템플릿으로 만든 프로젝트의 주간 사용 통계를 원하는 사용자가 공유할 수 있도록 지원할 예정입니다. 각자 복제한 저장소에서 만든 프로젝트도 참여할 수 있습니다. 집계한 통계는 템플릿, 스킬, 에이전트를 개선하는 데 쓰입니다.

수집과 전송은 기본으로 꺼져 있으며, 참여자는 공유하기 전에 로컬 요약을 미리 볼 수 있습니다. 공유 보고서에는 스킬과 에이전트 사용 횟수, 완료와 재시도 횟수, 측정한 소요 시간이나 토큰 사용량의 합계를 담을 수 있습니다. 프롬프트, 소스 코드, 파일 경로, Git 원격 저장소 URL은 수집 대상에서 제외됩니다.

---

## 라이선스 (License)

AGPL-3.0 - [LICENSE](LICENSE) 파일 참조

---

*Maintained by [@5throck](https://github.com/5throck) · Last Updated: 2026-12-26*
