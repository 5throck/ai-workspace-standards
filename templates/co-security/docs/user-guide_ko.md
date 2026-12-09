---
lang: ko
lang_reason: source-material
translated_from_hash: a29c7ac343ef4793d03bb796b3b4b1be0236a2df6a99e04cbe7f6513eff8066d
---
# co-security 사용자 가이드

**Language**: [English](user-guide.md) · **한국어**

> 이 AI 에이전트 팀과 함께 보안 인게이지먼트를 진행하기 위한 실무 중심 가이드입니다.
> 팀 개요 및 미션은 [`../README_ko.md`](../README_ko.md)를, 에이전트 역할 정의는 [`../AGENTS.md`](../AGENTS.md)를 참고하세요.

---

## 1. 빠른 시작

모든 인게이지먼트는 **PM (Security PM)**을 통해 시작하고 마무리합니다 — 전문 에이전트를 직접 호출하지 마십시오.

1. **PM에게 요청하세요.** 필요한 작업을 설명합니다 ("결제 API에 대한 위협 모델이 필요합니다", "스테이징 환경에 대한 모의 해킹을 실행해주세요", "지난 인게이지먼트의 요약 보고서를 작성해주세요").
2. **PM이 승인 게이트를 확인합니다.** Phase 1 이상(정찰, 취약점 공격, 패치)의 모든 활동 전에 PM은 `verify-authorization` 스킬을 실행합니다. `docs/authorization.md` 또는 `docs/scope.md`가 없거나 불완전하면, PM이 작업을 차단하고 누락된 항목을 알려줍니다.
3. **PM은 전문 에이전트를 투입하기 전에 실행 계획 표를 표시합니다**:

   | # | 작업 | 에이전트 | 티어 | 모델 |
   |---|------|----------|------|------|
   | 1 | [작업 설명] | [전문가] | High/Medium/Low | [모델] |
   | N | `/sync "type(scope): message"` | automation-engineer | Medium | sonnet |
   | N+1 | 반영 확인 — PR 주소, 브랜치, CI 상태, 커밋된 파일 목록 | pm | Medium | inherit ([모델]) |

4. **사용자가 계획을 승인**(또는 수정을 요청)한 후에만 에이전트가 작업을 시작합니다.
5. **전문가들이 단계별 범위의 작업을 수행**합니다 (어떤 요청에 어떤 전문가가 배정되는지는 아래 §2 참고).
6. **`/sync "security: description"`**은 각 단계를 마무리합니다 — memlog → changelog → audit → commit → push → PR 순서로 실행됩니다. co-security는 최종 시점 한 번이 아니라 **5개의 단계 경계에서** 커밋을 수행합니다 (§3 참고).

---

**지원 플랫폼**(지침 표면, `platform_surfaces` 레지스트리 기준): Claude Code(`CLAUDE.md`), Gemini와 Gemini CLI(레거시 Google 경로), Antigravity(`GEMINI.md`), Codex(`CODEX.md`, `.codex/`), Hermes(`HERMES.md`, `.hermes/`)입니다.

**호스트와 제공자**: **Orca**는 지원 호스트 하네스입니다 — 이 도구들을 실행하고 각 도구의 지침 파일을 그대로 읽으며 자체 지침 파일·스킬 미러·명령 미러·훅 파일은 갖지 않습니다(ADR-0114). 티어 고정 실행은 `bun scripts/orca-dispatch.ts`와 `orca_routes` 레지스트리를 사용합니다. **OpenCode**도 표면이 아니라 호스트입니다 — `OPENCODE.md`나 `.opencode/` 지침 디렉터리가 없고 `AGENTS.md` 단일 출처를 읽으며 `opencode.json`으로 설정합니다. Orca에서는 `opencode-deepseek` / `opencode-zai` 라우트로 이어집니다. **DeepSeek**(`dsh` / `dsh-account` 라우트)과 **Z.AI**(`opencode-zai` 라우트와 `zcode` 하네스)는 별도 플랫폼이 아니라 호스팅 모델 제공자입니다. `zcode`와 `hermes` 라우트는 모델 고정이 불가능하므로 `--allow-unpinned`가 필요합니다. 워크스페이스 가이드: `docs/guides/orca-platform-integration.md`.

## 2. 어떤 종류의 보안 작업이 필요하신가요?

아래 표를 참고하여 요청 내용에 따라 PM이 어떤 에이전트/스킬을 투입하는지 확인하세요.

| 시나리오 | 에이전트 | 스킬 / 트리거 키워드 | 단계 |
|----------|----------|----------------------|------|
| 테스트 시작 전 법적 승인 여부 확인 필요 | PM | `verify-authorization` (자동 실행 게이트) | 0 |
| "공격 표면을 매핑해주세요" / STRIDE 분석 / 데이터 흐름도 | Threat Modeler | "threat modeler", "research", "analyze", "investigate", "threat model" | 1-2 |
| "공격 방법론을 설계해주세요" / MITRE ATT&CK TTP 매핑 / 킬 체인 | Red Team Lead | "red team lead", "threat model", "stride", "attack surface", "red team" | 1-3 |
| "취약점을 찾아주세요" / PoC 구축 / 조치 재검증 | Pentester | "pentester", "security", "pentest", "vulnerability" | 3, 6 |
| "패치를 배포해주세요" / Ansible 플레이북 작성 / Linux·macOS·Windows 전반 CVE 패치 | Patch Engineer | "patch engineer", "patch", "remediate", "fix vulnerability" | 4, 6 |
| "보고서를 작성해주세요" / 요약 보고서 초안 / CVSS 점수 산정 | Report Writer | "report writer", "write", "document", "draft", "security" | 5, 6 |
| 교차 영역 의사 결정을 위한 구조화된 팀 논의 실행 | PM (진행) | `meeting-facilitation` 스킬 | 전체 |

**기본 원칙**: 요청이 공격적 활동(정찰, 취약점 공격, 패치)을 포함하고 아직 승인 문서가 없다면, PM은 작업을 중단하고 먼저 인게이지먼트 범위 설정을 완료하도록 요청합니다 — 이는 선택 사항이 아닙니다.

---

## 3. 인게이지먼트 파이프라인 (Phase 0-6)

co-security는 고정된 순서의 파이프라인을 따릅니다. 각 단계마다 필수 산출물과 다음 단계로 넘어가기 전의 품질 게이트가 있습니다.

```
Phase 0  범위 설정                 → PM 전용
           산출물: 승인 체크리스트, docs/scope.md, Rules of Engagement
           게이트: Phase 1 진행 전 verify-authorization 스킬이 PASS를 반환해야 함

Phase 1-2  정찰 및 위협 모델링      → Red Team Lead + Threat Modeler (병렬)
           산출물: 정찰 결과, STRIDE 표, DFD, 공격 트리, MITRE 매핑

Phase 3  취약점 공격                → Red Team Lead → Pentester (순차)
           산출물: CVSS 점수가 포함된 FIND-NNNN.md 발견 티켓
           게이트: Phase 4 진행 전 Red Team Lead가 PoC를 검토해야 함

Phase 4  조치(Remediation)          → Patch Engineer
           산출물: 발견 건별 Ansible 플레이북(`playbooks/PATCH-NNNN.yml`),
                   `docs/patches/PATCH_LOG.md` 항목
           게이트: 모든 플레이북은 적용 전 `--check`(드라이런)를 실행해야 함

Phase 5  보고                        → Report Writer
           산출물: 모의 해킹 보고서, 요약 보고서

Phase 6  검증                        → Pentester (재검증 루프)
           산출물: 조치 효과를 확인하는 재검증 결과
```

**단계별 실행 방식 — 이 변형은 패치 스크립트를 제공하지 않습니다:**

`scripts/inventory-check.sh`도 `scripts/patch-apply.sh`도 없습니다. 이 저장소의 모든 도구는 Bun으로 실행하는 TypeScript이므로(ADR-0036), 연결성 확인과 패치 배포를 위한 커밋된 셸 진입점은 존재하지 않습니다.

- **Phase 0** — PM이 승인과 범위를 확인합니다. `verify-authorization`이 PASS를 반환하기 전에는 Phase 1 이후 작업을 디스패치하지 않습니다.
- **Phase 4** — `patch-engineer` 에이전트가 조치를 담당합니다. 발견 건마다 `playbooks/PATCH-NNNN.yml` 플레이북을 작성하고, 모든 작업 내용을 `docs/patches/PATCH_LOG.md`에 기록하며, 실제 적용 전에 `--check` 드라이런을 실행합니다([`co-security.context.md`](co-security.context.md)의 도메인 규칙 3). 두 경로 모두 인게이지먼트 시점에 만들어지는 산출물이며, 이 저장소는 두 디렉터리를 제공하지 않습니다. 절차와 제약 사항, 패치 로그 형식은 [`agents/patch-engineer.md`](../agents/patch-engineer.md)에 있습니다.

**다중 커밋 `/sync` 패턴**: 단일 커밋 워크플로와 달리, co-security는 발견-패치-보고서 간의 증거 사슬을 git 이력에 보존하기 위해 **5개의 단계 경계에서** `/sync`를 실행합니다:

1. Phase 0 완료 — 승인 및 범위 확정
2. Phase 1-2 완료 — 위협 모델 승인
3. Phase 3 완료 — 발견 사항 문서화 (**필수** — 증거 사슬을 위한 커밋)
4. Phase 4 완료 — 패치 적용
5. Phase 5 완료 — 최종 보고서 완성

권장 커밋 메시지: `"security: phase3 complete — N findings documented"`

---

## 4. 인게이지먼트 / 프로젝트 단계 구조

위의 단계 번호는 `AGENTS.md`와 `docs/co-security.context.md` 전반에서 참조되는 표준 구조입니다. 빠른 참고:

| 단계 | 이름 | 담당 에이전트 |
|------|------|----------------|
| 0 | 범위 설정 | PM |
| 1-2 | 정찰 및 위협 모델링 | Red Team Lead, Threat Modeler |
| 3 | 취약점 공격 | Red Team Lead, Pentester |
| 4 | 조치 | Patch Engineer |
| 5 | 보고 | Report Writer |
| 6 | 검증 | Pentester (재검증) |

모든 전문 에이전트는 PM을 통해서만 투입되며 — 직접 호출은 도구, 프롬프트, QA 게이트 수준에서 모두 거부됩니다 (`AGENTS.md` §3.1.3 참고).

---

## 5. 산출물 / 결과물 위치

| 경로 | 내용 |
|------|------|
| `docs/scope.md`, `docs/authorization.md` | 서명된 승인 및 범위 문서 (Phase 0 게이트 입력값) |
| `docs/threat-models/` | STRIDE 표, 공격 트리, DFD, MITRE ATT&CK 매핑 |
| `docs/findings/` | CVSS 점수가 포함된 발견 티켓(`FIND-NNNN.md`); 민감 항목은 `.gitignore` 고려 |
| `docs/reports/` | 모의 해킹 보고서 및 요약 보고서 |
| `playbooks/PATCH-NNNN.yml` | 발견 건별 Ansible 플레이북(Patch Engineer가 작성). 인게이지먼트 시점에 만들며, 이 저장소는 `playbooks/` 트리를 제공하지 않음 |
| `docs/patches/PATCH_LOG.md` | 모든 패치 작업의 인게이지먼트 로그: 날짜, 발견 건, 대상, 드라이런 결과, 실제 적용 결과. 첫 패치와 함께 인게이지먼트 시점에 만듦 |
| `memory/` | 세션 로그, 인게이지먼트 로그(`engagement-YYYY-MM-DD.md`), 패치 실행 로그 |

패치 대상은 서명된 승인 범위(`docs/scope.md`)에 명시된 호스트입니다. 호스트 인벤토리는 커밋하지 않습니다.

---

## 6. 승인된 사용 범위에 관한 고지

### 승인 및 배포 결정

`decisions/gates.yaml`은 결정 정의이며 자동 강제 장치나 승인 기록이 아닙니다.
PM은 실제 결정을 DEC 기록에 남깁니다. 프로젝트의 추가 검증과 더 엄격한 승인 규칙도 계속 적용합니다.

DG-AUTH-01은 해당 범위와 기간에 `verify-authorization`을 실행합니다. 승인 증거가
없거나 유효하지 않거나 만료됐거나 범위를 벗어나거나 검증되지 않았다면 재검토합니다.
해당하는 경우 위임된 허브 등록 정보도 검증합니다. 스킬이 요구하는 경우 사람이 신원과
권한을 확인합니다. 프로젝트 전용 검증기의 설치나 서명 진위 확인을 전제하지 않습니다.

DG-NETWORK-01은 변수 치환과 실행 프로필을 반영한 배포 설정을 확인합니다. IPv4와
IPv6 각각의 서비스, 호스트 주소, 공개 호스트 포트를 기록합니다. 루프백 바인딩은
진행할 수 있습니다. 와일드카드, 지정되지 않은 주소 및 다른 비루프백 바인딩은 정확한
서비스와 호스트 포트, 승인 범위, 근거, 통제를 명시한 결정 기록이 필요합니다. 확인되지
않은 변수, 불명확한 바인딩, 없거나 일치하지 않는 예외는 재검토합니다. 공개 호스트
포트가 없다는 증거가 있으면 해당 없음을 이유로 기록하고 진행합니다. 설정이 없거나
읽을 수 없는 것은 포트가 없다는 증거가 아닙니다. 이는 사람이 검토하는 결정이며 자동
네트워크 강제가 아닙니다.

**이 도구는 양날의 검(dual-use) 보안 툴킷입니다.** 이 에이전트 팀이 수행하는 모든 공격적 활동(정찰, 취약점 공격, PoC 개발) 및 패치/조치 작업은 인게이지먼트의 정확한 대상 호스트와 기간을 명시한 서명된 승인 문서에 의해 뒷받침되어야 합니다.

- `verify-authorization` 스킬이 **PASS**를 반환하기 전까지 Phase 1 이상의 어떤 활동도 시작할 수 없습니다.
- 에이전트는 `docs/scope.md`에 명시되지 않은 대상에 대한 작업을 거부해야 하며, 임의로 진행하는 대신 PM에게 재승인을 요청해야 합니다.
- 소유하지 않았거나 명시적인 서면 승인을 받지 않은 시스템에는 이 팀의 기능을 절대 사용하지 마십시오.
- 모든 발견 사항, 자격 증명, 패치 로그는 민감 정보로 취급하십시오 — 비밀 정보를 커밋하지 마십시오; `.gitleaks` 사전 커밋 스캔이 강제됩니다.

인게이지먼트가 적절히 승인되었는지 확신할 수 없다면, 전문 에이전트 투입을 요청하기 전에 먼저 PM과 함께 이를 해결하십시오.
