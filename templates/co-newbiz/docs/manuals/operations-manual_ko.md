---
lang: ko
lang_reason: source-material
counterpart: operations-manual.md
---

# 운영 매뉴얼 — 시스템 운영자

> **언어**: [English](operations-manual.md) · **한국어**

**독자**: dba, sre, release-engineer, infra-automation-engineer(또는 이 역할의 인간 담당자)
**대상 아님**: analyst(`business-manual.md` 참조), 시스템 관리자(`admin-manual.md` 참조)

## 이 매뉴얼이 다루는 것

배치 운영, 백업/복구, 사고 대응, 배포/롤백 — 시스템을 계속 가동 상태로 유지하는 상시 운영 리듬. 이 시스템이 수행하는 비즈니스 프로세스 그 자체와는 구별된다.

## 1. 운영 리듬 (미팅 M7 기준)

| 담당 | 주기 | 업무 |
|---|---|---|
| dba | 매일 | 백업 성공 확인 |
| dba | 매주 | 용량 및 쿼리 성능 검토 |
| dba | 매월 | **복구 훈련** — 한 번도 복원해 본 적 없는 백업은 검증된 백업이 아니다. 첫 훈련: 가동 1개월 후. |
| sre | 매일 | 수집 실패 분류(triage) |
| sre | 상시 | 알림 파이프라인 — (project, trigger_type) 쌍별 24시간 쿨다운, 히스테리시스는 RAG 7일 홀드와 동일하게 |
| sre | 사고 발생 시 | 사고 대응 + 사후 분석 |
| security-engineer | 매주/분기 | `docs/security/security-baseline.md` 참조 *(Stage 4)* |

## 2. 배포 및 롤백

1. 모든 마이그레이션은 작성 시점에 **reversible 여부가 태깅**된다 — 사후에 추론하지 않는다.
2. 마이그레이션 직전에 백업을 실행한다.
3. 직후에 헬스체크를 실행한다.
4. 롤백은 릴리스 주기당 최소 1회, reversible 태그 마이그레이션으로 리허설한다.
5. **되돌릴 수 없는(irreversible) 마이그레이션은 출시 전에 release-engineer + dba 공동 서명이 필요** — 기본 리뷰보다 높은 기준이며 의도된 것이다.

## 3. 배치 운영

예약 작업은 OS 레벨에서 실행한다. **인프로세스 타이머가 아니다** — 인프로세스 타이머는 앱과 함께 죽고 그러면 예약 모니터링의 목적 자체가 사라진다. 환경마다 OS 등록 하나(macOS는 launchd LaunchAgent. systemd와 Task Scheduler 방식은 문서로만 있고 자동 설치되지 않는다)가 스케줄러 tick을 1분마다 깨운다(ADR-0189). tick은 `schedule_job` 행(켜짐 여부와 cron. `/admin/schedule`에서 고친다)을 읽어 때가 된 작업을 시작한다. 설치와 확인은 `docs/runbooks/scheduler_ko.md`에, 작업 목록은 [관리자 매뉴얼](admin-manual_ko.md) 6.3절에 있다.

파이프라인: `collect.*` 작업이 외부 자료를 수집(cache-first)하고, `watch.evaluate` 작업이 영향 탐지 → 자동 재실행 → RAG 재평가 → 알림을 하며, `notify.deliver`와 `notify.digest`가 알림을 보낸다. `job_run`이 이 파이프라인의 운영 감사 기록이다 — 예약 실행이 발화하지 않은 것처럼 보이면 가장 먼저 확인할 것.

수동 대안: `bun scripts/co-newbiz/newbiz.ts watch:run`은 tick 밖에서 감시 주기를 한 번 손으로 돌린다. 한 번 확인할 때 쓰고 스케줄 대신으로는 쓰지 않는다.

### 3.1 위원회 회의 방식 (`CO_NEWBIZ_COMMITTEE_ENGINE`)

위원회 사전 검토의 진행 방식은 새 회의마다 정해진다(ADR-0204). 2026-11-21 소유자 결정부터 대화형(turn 방식) 회의가 기본이다.

| 설정 | 새 회의에 미치는 효과 |
|---|---|
| 비어 있음(기본) | `turns` - 대화형 회의 |
| `CO_NEWBIZ_COMMITTEE_ENGINE=turns` | 기본과 같다(분명히 적은 것) |
| `CO_NEWBIZ_COMMITTEE_ENGINE=rounds` | 이전 방식으로 되돌림 - 위원이 라운드마다 입장문을 한 편씩 쓰는 방식 |
| 그 밖의 값 | 회의를 열 때 오류로 거부한다. 다른 값으로 바꿔 읽지 않는다 |

- **이전 방식으로 되돌리기**: 서버 환경에 `CO_NEWBIZ_COMMITTEE_ENGINE=rounds`를 넣고(`.env.sample` 참조) 다시 시작한다. CLI는 `scripts/co-newbiz/committee-deliberation.ts`에 `--engine rounds`를 준다. 명시한 플래그가 환경 변수보다 앞선다.
- **이미 연 회의**는 세션 메타에 저장된 방식 그대로다. 변수를 바꿔도 이미 연 회의는 바뀌지 않고, 저장된 행은 고쳐 쓰지 않는다.
- **조용한 대체 없음**: LLM 호출이 실패하면 회의 열기가 멈춘다. `rounds`로 몰래 바꾸지 않는다. LLM 공급자가 설정되지 않으면 `llm_required`로 거부한다.
- **되돌리기(롤백)**: 위처럼 `rounds`로 정한다. 이미 쌓인 turn 행은 이력으로 그대로 읽힌다.

### 3.2 외부 자료 출처 키

앱 수집과 예약 수집 작업은 키(`DART_API_KEY`, `KRX_API_KEY`, `ECOS_API_KEY`, `LAW_API_OC`, `KOSIS_API_KEY`, `DATA_GO_KR_API_KEY`)를 서버가 시작할 때 저장소 맨 위 `.env`에서 읽습니다. 바꾼 뒤에는 서버를 다시 시작합니다. 키가 없으면 앱 수집은 `503 <출처>_api_key_missing`을 돌려 주고 예약 작업은 `credential_missing`으로 건너뜁니다. 키가 있어도 출처가 계정이나 데이터셋을 승인하지 않았으면 실패할 수 있습니다. 출처별 신청 방법, 승인 안내, data.go.kr 데이터셋 등록부는 [관리자 매뉴얼](admin-manual_ko.md) 6절에 있습니다.

S1 검색은 별도로 관리 콘솔 `/admin/source-domains`에서 관리하는 신뢰 출처 도메인 레지스트리를 씁니다(환경변수 키가 아닙니다). 마이그레이션 `0223`이 `s1_source_domain` 표를 만들고 101건을 시드하며, 관리자의 변경은 서버를 다시 시작하지 않아도 다음 검색부터 반영됩니다. 레지스트리는 힌트로만 쓰이고 배제 필터가 아닙니다. [관리자 매뉴얼](admin-manual_ko.md) 6.4절을 보십시오.

### 3.3 몬테카를로 엔진 GPU 가속 (`CO_NEWBIZ_SIM_GPU`)

S8 몬테카를로 엔진(`python/sim_engine`)은 언제나 CPU(numpy)로 돌아갑니다. GPU는 선택 사항이며 큰 시뮬레이션에서만 이득이 있습니다. `반복 횟수 x 케이스 수`가 **200,000**(`GPU_WORK_THRESHOLD`) 이상일 때만 엔진이 GPU를 쓰고, 그보다 작으면 GPU가 있어도 데이터 옮기는 비용 때문에 CPU가 더 빠릅니다. 그래서 `bc.iterations`를 기본값보다 훨씬 크게 올릴 때에만 GPU가 도움이 됩니다.

**설치는 자동입니다.** `bun run setup:python`(`scripts/co-newbiz/setup-python-env.ts`)이 저장소 맨 위 `.venv`를 만들거나 갱신하고, `python/requirements.txt`를 설치한 뒤, 가속기를 알아내어 맞는 `python/requirements-gpu-<cuda|mps|rocm|xpu>.txt`를 설치합니다. 앱의 `bun run dev`가 시작 전에 이 단계를 먼저 실행합니다(`predev`, 부드러운 모드: 실패해도 개발 서버는 막히지 않으며, 실패한 시도는 6시간 동안 다시 하지 않습니다). 바뀐 것이 없으면 파이썬을 한 번 켜는 비용만 드는 빈 동작입니다(`.venv/.co-newbiz-setup.json`의 도장이 요구 사항 파일, 가속기, 인터프리터의 해시를 담습니다). `sudo`는 쓰지 않으며 모든 것이 `.venv` 안에 머뭅니다.

| 호스트에서 찾은 것 | 가속기 |
|---|---|
| Apple Silicon 맥 | `mps` (float32만) |
| PATH의 `nvidia-smi` (Linux/Windows) | `cuda` |
| 인텔 `xpu-smi` / `sycl-ls` / `ONEAPI_ROOT` (Linux/Windows) | `xpu` |
| PATH의 `rocminfo` / `rocm-smi` (Linux) | `rocm` |
| 위에 하나도 없음 | CPU만 |

우선순위는 엔진 자신의 순서(cuda, mps, xpu, rocm)와 같습니다.

- **강제 또는 끄기**: `bun run setup:python --gpu=cuda|mps|rocm|xpu`는 하나를 강제하고, `--gpu=none`은 CPU 패키지만 설치합니다. `.env`에 `CO_NEWBIZ_SIM_GPU=auto|none|cuda|mps|rocm|xpu`를 두면 선택이 계속 유지됩니다(플래그가 변수보다 먼저입니다). 가속기를 바꾸면 설치된 torch 빌드를 교체합니다. 이 변수는 **설치할** 패키지만 정합니다. 실행할 때 쓸 장치를 CPU로 못 박지는 않습니다. 엔진은 일마다(job-spec의 `device`, 그리고 200,000 이상일 때만 GPU) 스스로 고르므로, `none`이거나 변수가 비어 있어도 이미 GPU용 torch가 깔린 호스트의 GPU 작업을 막지 않습니다.
- **미리 보기 / 확인**: `--dry-run`은 계획만 출력하고 아무것도 바꾸지 않습니다. `--check`도 바꾸지 않으며, 고른 가속기를 `.venv`의 torch가 쓸 수 없으면 종료 코드 1을 돌려줍니다. 끝에는 엔진 자신의 점검 결과(`python -m sim_engine --device-info`)가 나옵니다.
- **잘못된 설정 경고**: `CO_NEWBIZ_SIM_GPU`가 GPU를 요청했는데 torch가 없어 엔진이 CPU라고 알리면, 서버가 `bun run setup:python`을 안내하는 경고를 한 번 남깁니다.
- **Docker**: 운영 이미지는 기본적으로 CPU 전용이며 파이썬이 없습니다. 빌드 인자 `SIM_GPU`(`none` 기본, `cpu`, `cuda`, `rocm`, `xpu`)가 엔진 층을 더합니다: `docker build -f docker/Dockerfile --build-arg SIM_GPU=cuda -t co-newbiz-web:cuda .`. GPU 이미지는 따로 만들어야 하며 실행할 때 GPU를 넘겨 주어야 합니다.

### 3.4 예약 작업: 날마다 하는 점검

스케줄러 tick은 열한 개 작업(자료 수집, 알림, 보존, 감시 평가)을 돌립니다. 작업 목록, 기본 스케줄, 작업마다 필요한 키, 켜는 순서는 [관리자 매뉴얼](admin-manual_ko.md) 6.3절에 있습니다. OS 등록, 심장박동, 실패 점검은 `docs/runbooks/scheduler_ko.md`에 있습니다.

`/admin/schedule`에서 하루에 한 번 다음을 확인합니다(운영 리듬 표의 sre 수집 실패 점검과 같은 범위입니다).

1. **`스케줄러가 발화하지 않습니다` 배너.** 심장박동이 3분보다 오래되었다는 뜻입니다. `docs/runbooks/scheduler_ko.md` 9절을 따릅니다. 운영 환경에서는 tick이 `co-newbiz-web` 컨테이너 안에서 돌기 때문에 컨테이너가 멈추면 여기에 나타납니다.
2. **실패와 시간 초과 실행.** `N회 연속 실패`, `예정보다 지연` 표지를 찾고 그 작업의 `이력`을 엽니다. 연달아 세 번 실패하면 높은 등급 경보입니다.
3. **건너뜀 실행.** `건너뜀`이 늘 고장은 아닙니다. 사유는 화면이 아니라 `job_run.detail_json`에 있습니다.
   - `credential_missing`: 그 작업의 출처 키가 서버에 없습니다. `.env`에 넣고(키 목록은 관리자 매뉴얼 6.1절) 서버를 다시 시작합니다.
   - `kofia_collect_off`: 스위치 `CO_NEWBIZ_KOFIA_COLLECT`가 `on`이 아닙니다. 금투협이 자동 수집을 허용한다고 서면으로 확인해 줄 때까지 `collect.kofia`의 의도된 기본값입니다. 건너뜀을 없애려고 스위치를 켜지 않습니다.
   - 알림 상세의 전달 건(작업 실행이 아닙니다)에 `skipped: channel_unconfigured`가 보이면 그 채널의 SMTP 호스트나 웹훅 주소가 없다는 뜻입니다.
4. **최근의 성공이 아닌 실행**을 한 번에 봅니다.

   ```bash
   sqlite3 db/data/co-newbiz.sqlite "SELECT job_key, started_at, status, substr(COALESCE(error,''),1,120) FROM job_run WHERE env IS NOT NULL AND status <> 'success' ORDER BY started_at DESC LIMIT 20;"
   ```

**승인된 설계, 구현 예정** — 다국어 지원 설계(ADR-0237, `docs/designs/2026-12-19-multilingual-coverage-design.md`)는 `localization.drain`을 단일 ADR-0189 분 tick 아래 `schedule_job` 핸들러로 등록한다(개발 환경에는 비활성으로 시드). 아직 구현되지 않았다.

### 3.5 데모 데이터 정리

`scripts/co-newbiz/cleanup-demo-data.ts`(v1.0.0)는 라이브 데이터베이스에서 S1~S12 데모 체인(`demo-s1-s12-*`)을 정리한다. 저장소 맨 위에서 실행한다.

```bash
bun scripts/co-newbiz/cleanup-demo-data.ts [--db-path <path>] [--apply] [--backup-dir <dir>] [--json]
```

- **기본은 드라이런.** `--apply` 없이 실행하면 데이터베이스를 읽기 전용으로 열어 표별 계획을 출력한다. `--apply`는 톰스톤·삭제·감사 행 삽입을 **한 트랜잭션**에서 실행한다.
- **먼저 백업.** 적용 전에 백업을 받는다(평소 백업 시점은 `docs/runbooks/backup-restore_ko.md` §2). `--backup-dir <dir>`를 주면 적용 전에 스크립트가 그 디렉터리로 `sqlite3 .backup` 스냅샷을 만든다. 주지 않으면 백업이 있는지 확인하라는 안내만 출력한다. `--db-path <path>`는 기본 데이터베이스가 아닌 다른 파일을 대상으로 한다.
- **안전 거절.** 대상 데이터베이스에 기대하는 정확한 `demo-s1-s12-*` 식별자가 없으면 스크립트는 실행을 거부한다.
- **바꾸는 것.** `md_project`의 `demo-s1-s12-project`를 톰스톤 처리하고(`deleted_at`·`deleted_by`·`delete_reason` 설정, 기회·회사 연결 해제) 가변 데모 행(기회, 산업, 분석·버전, 회사와 파생 행)을 삭제한다. 2026-12-15 라이브 실행에서는 50개 표에서 502행이 삭제되었다. 추가 전용 표(`audit_log`, `gate_decision`, `gate_decision_snapshot`, `gate_brief_record`, `gate_decision_s1_reference`, `condition_precedent`, `s5_plan_pin`)와 그 표가 참조하는 행은 보존된다.
- **검증과 멱등성.** 커밋 전에 `PRAGMA foreign_key_check`가 비어 있는지 확인하고 위반이 있으면 롤백한다. 감사 로그에 `demo_cleanup` 한 행을 남긴다. 두 번째 실행은 바꿀 것이 없어 감사 행을 더 남기지 않고 빈 동작으로 끝난다.
- **라이브 정리 기록.** 라이브 정리는 2026-12-15에 백업 `db/backups/co-newbiz.sqlite.2026-12-15T10-07-27-977Z.bak`과 함께 실행했다. `[시연] 발전소 OT 보안` 산업은 의도적으로 남겼다. 백업에서 되돌리는 절차는 백업·복원 런북(`docs/runbooks/backup-restore_ko.md`)을 따른다.
- **시드 CLI 보호.** v1.17.3부터 `scripts/co-newbiz/seed-s1-s12-demo.ts`의 CLI는 `--db-path <path>` 또는 `--allow-live`를 주지 않으면 기본 라이브 데이터베이스에 시드하지 않도록 거부한다. 라이브러리 함수는 그대로다.

**훈련 시나리오 소유 원장 슬라이스 구현됨(쇼케이스 전용)** — `/admin/training`이 전용 훈련 프로필·데이터베이스(`CO_NEWBIZ_DEPLOYMENT_PROFILE=training`)에서 소유 원장 엔진(ADR-0238, `docs/designs/2026-12-19-training-demo-scenarios-design.md`)으로 쇼케이스 시나리오 `bf-s1-s12`·`gf-s1-s12`를 적용·제거·초기화한다. 표준·운영 인스턴스는 훈련 작업을 거부한다. 제거는 모든 텍스트 열을 스캔하지 않고 원장 소유 행을 대상으로 하며, 접근 행을 먼저 해지하고 불변 행은 잔존시킨다. 위 CLI 명령은 비훈련 개발 데이터베이스용 수동 정리 도구를 계속 설명한다. 훈련 프로필은 스케줄러 틱·작업을 건너뛰고(`training_profile_skipped`) 외부 연동을 자동 차단(`training_blocked`)하며 시작 시 설정된 환경 변수 이름만 경고한다. 일부 간접 저수준 표면에는 공백 키 등 수동 격리를 심층 방어로 계속 권장한다. 연습 체크포인트 시나리오, 현지화된 시나리오 콘텐츠·일본어 런타임, 위키 훈련 투영, "Seeded" 배지·적용 관리자 감사 행위자 재작성은 예정이다. 런북: [`docs/runbooks/training-environment.md`](../runbooks/training-environment.md); 설정·가이드라인: [`docs/training/`](../training/README.md).

### 3.6 S8 읽기 전용 검토 자동화

S8 검토 도구 묶음은 운영자와 검토자를 위한 읽기 전용 결정 지원이다. 데이터베이스를 읽는 명령은 SQLite를 읽기 전용으로 열며 가정·채택·게이트 판정·정산을 쓰지 않는다. 저장소 루트에서 실행한다.

| 명령 | 보고 내용 |
|---|---|
| `bun scripts/co-newbiz/s8-compare.ts --project <id> --growth 0.094,0.128,0.179` | 확정 NPV/IRR/할인 회수기간, 세금·운전자본 행. `--sensitivity`는 p05를 성장 분산과 환율로 분해하고, `--breakeven`은 p05=0 조건을, `--reconcile`은 저장된 시나리오 행과 현재 입력을 비교하며, `--iterations N`은 같은 시드를 다른 표본 수로 다시 확인한다. |
| `bun scripts/co-newbiz/s5-staffing-check.ts --project <id>`(또는 `--opportunity <id>`) | 인력 계획 점검: 급여·부대비용·출처 누락, 값 없는 인원, 인원 감소, 중복 라벨, 수작업 인건비 중복. |
| `bun scripts/co-newbiz/gate-precheck.ts --project <id> --gate <gate>` | 하드 차단 요인, 사람이 남겨야 할 확인 항목, 미평가 중단 기준, 누락 검증자, 면제 불가 미해소 항목, WACC 상태. `--actor`를 생략하면 활성 프로젝트 구성원을 자동 선택한다. |
| `bun scripts/co-newbiz/wacc-tax-check.ts --project <id>` | WACC·허들 확정, CAPM 구성요소 재계산 차이, 한국 법정 세율 구간 합치, WACC 세율 가정 점검. |
| `bun scripts/co-newbiz/staleness-report.ts --project <id>` | S2 진입시장 체인 해시·미러 정합성, S5 고정 참조 오래됨, S8 시나리오 재계산 정합성. |
| `bun scripts/co-newbiz/execution-brief.ts --project <id>` | 읽기 전용 프로젝트 스냅샷으로 만든 표시가 붙은 실행 브리프 초안. |

점검에서 문제를 찾으면 명령은 0이 아닌 종료 코드를 낸다. 출력은 보고서이며 자동 수정이 아니다. 게이트 결정·채택·가정 변경은 사람이 기록한다. 입력과 시드가 같으면 같은 백분위가 나오므로 결과를 인용할 때 시드와 반복 수를 함께 적는다.

### 3.7 감사 로그 체인 검증

`audit_log` 해시 체인(마이그레이션 0235, ADR-0240)은 읽기 전용 스크립트로 검증합니다. 데이터베이스를 `{ readonly: true }`로 열며 쓰기나 생성을 하지 않습니다:

```bash
bun scripts/co-newbiz/verify-audit-chain.ts [--db-path <path>] [--json] [--require-hmac]
```

- 기본 DB 경로: `CO_NEWBIZ_DB_PATH` 또는 `db/data/co-newbiz.sqlite`.
- 종료 코드: `0` 검증됨(키 없는 체인은 정보 메시지 출력); `1` 무결성/변조/공백/헤드/레거시 개수 실패; `2` 사용법/설정/키/스키마 오류(마이그레이션 0235 스키마 누락 또는 참조된 HMAC 키 id 누락 포함).
- 출력에는 레거시 접두사 개수, 체인 행 수, 첫/마지막 seq, 헤드 해시, 키 없는 행 수, 불일치 목록이 포함됩니다. `--json`은 JSON 객체 하나를 출력하며, 검증된 `head_hash`(`last_seq` + `last_hash`)를 외부 로그/WORM 저장소에 복사해 오프호스트 앵커로 남길 수 있습니다. 자동 SIEM/WORM 내보내기는 구축되어 있지 않습니다.
- **끝부분 잘라내기와 외부 앵커**: 소프트웨어 검증만으로는 `audit_log_chain_head`를 일관되게 다시 쓰면서 체인 끝부분을 삭제한 경우를 탐지할 수 없습니다. `verify-audit-chain.ts --json`의 `head_seq`/`head_hash`를 주기적으로 오프호스트에 보관해 두면 나중에 잘라내기를 비교로 탐지할 수 있습니다.
- **HMAC 키 설정/순환**: 운영 환경에서는 `CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY`(단일 키, 기본 id `k1`; `CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY_ID`로 이름 지정)를 설정합니다. 순환 시 `CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS`에 이전·새 비밀값을 함께 넣고(`{"k1":"<old>","k2":"<new>"}`), 새 쓰기에는 `CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY_ID=k2`를 사용하며, 같은 전체 맵으로 검증해 이전 `k1` 행도 계속 검증합니다. 잘못되거나 부분적인 HMAC 설정은 fail closed입니다(append 오류, 검증 종료 2). 키가 전혀 없으면 1회 경고와 함께 키 없는 SHA-256으로 폴백하므로 운영 환경에서는 키를 설정하고 `--require-hmac`로 검증할 것을 권장합니다(키 없는 행이 있거나 키가 설정되지 않으면 종료 2). 0235 이전 행은 NULL로 남고 개수로만 레거시 접두사 검증됩니다.

## 4. 접근 제어 (운영자 대상)

인간 운영자가 실행하는 CLI도 여전히 실제 `project_member` 컨텍스트로 해석된다(운영자 계정 또는 감사되는 `--as-user` 플래그) — **need-to-know에 면제되는 신뢰된 운영자는 존재하지 않는다**(미팅 M7-1 D-M7-1... / M7 D-M7-1). 로컬 CLI 접근을 우회로 취급하지 말 것.

### 일회용 계정으로 계정 잠금 검증 (T-20261208-012)

계정 잠금은 **강제 잠금이 아니라 카운터와 감사 표식**이다. 연속 다섯 번 틀린 비밀번호를 넣으면 계정 행에 `failed_attempts = 5`와 30분짜리 `locked_until`이 기록되고, 감사 로그에는 다섯 번째 `login_failed` 행 **에 더해** `account_locked` 행 하나가 남는다. 인증 경로는 `locked_until`을 읽지 않는다: 잠금 창 안에서도 올바른 비밀번호는 인증에 성공하고 카운터를 지운다(`failed_attempts = 0`, `locked_until = NULL`, `status = 'active'`). 이것이 DoS 저항성이며 — 사용자 id만 아는 공격자가 카운터를 태워 소유자의 서비스를 막을 수 없다 — 로그인 라우트가 423이나 해제 시각을 절대 반환하지 않는 이유다.

실제 계정을 임계값까지 몰아넣지 말 것. 일회용 계정으로 검증한다:

1. **계정 생성** — 미리 아는 일회용 비밀번호로 만든다(관리자 세션 필요, 응답이 비밀번호를 한 번 돌려준다):

   ```bash
   BASE=http://127.0.0.1:7749          # 또는 https://newbiz.example.org
   ADMIN_TOKEN=<관리자 세션 토큰>
   PW=$(openssl rand -hex 16)

   curl -sS -X POST "$BASE/api/admin/users" \
     -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' \
     -d "{\"user_id\":\"lockout-probe\",\"display_name\":\"Lockout probe\",\"role\":\"viewer\",\"password\":\"$PW\"}"
   ```

   계정은 `active` 상태로 생성된다(한 호출에서 `createUser` + `approveUser`) 그리고 `must_change_password = 1`이다.

2. **틀린 비밀번호 다섯 번** — 같은 클라이언트에서 보낸다:

   ```bash
   for i in 1 2 3 4 5; do
     curl -sS -o /dev/null -w "%{http_code}\n" -X POST "$BASE/api/auth/login" \
       -H 'Content-Type: application/json' \
       -d '{"userId":"lockout-probe","password":"wrong-password"}'
   done
   ```

   **401 다섯 번**, 모두 같은 본문 — `{"data":null,...,"error":{"code":"invalid_credentials","message":"Invalid credentials."}}`. 423도, 잠금 안내도, 해제 시각도 없다. (다섯 번은 호출자 신원당 10회/15분인 로그인 스로틀 아래다. origin에 직접 붙는 모든 호출자는 `untrusted-direct` 버킷을 공유하므로 그 버킷이 이미 한도에 가까우면 다섯 번째 전에 429가 올 수 있다 — 15분 창이 지나기를 기다리거나 엣지를 통해 실행한다.)

3. **감사 기록 확인** — 관리자 API로 읽는다(`action`은 접두 매칭, `actor`는 정확한 사용자 id):

   ```bash
   curl -sS "$BASE/api/admin/audit-log?action=account_locked&actor=lockout-probe" -H "Authorization: Bearer $ADMIN_TOKEN"
   curl -sS "$BASE/api/admin/audit-log?action=login_failed&actor=lockout-probe&limit=20" -H "Authorization: Bearer $ADMIN_TOKEN"
   ```

   `account_locked` 행 **정확히 하나**, `login_failed` 행 **다섯 개**를 기대합니다. 행위자는 `(anonymous)`이고, 시도한 id는 `attempted_user_id`와 `target`에 있습니다. `?actor=` 필터는 여전히 해당 행을 찾습니다(`actor_user_id` 또는 `attempted_user_id`와 일치).

4. **카운터 자체 확인** (API는 노출하지 않는다; 컨테이너 안에서 읽기 전용 조회):

   ```bash
   docker exec co-newbiz-web bun -e 'import { Database } from "bun:sqlite"; const db = new Database("/repo/db/data/co-newbiz.sqlite", { readonly: true }); console.log(JSON.stringify(db.query("SELECT user_id, failed_attempts, locked_until, status FROM app_user WHERE user_id=?").get("lockout-probe")));'
   ```

   `failed_attempts: 5`, `locked_until`은 약 30분 뒤.

5. **창이 강제되지 않음을 증명** — 창 안에서 올바른 일회용 비밀번호로 로그인한다.

   ```bash
   curl -sS -i -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
     -d "{\"userId\":\"lockout-probe\",\"password\":\"$PW\"}" | head -1
   ```

   `200`을 기대한다(본문의 `mustChangePassword: true`는 강제 변경 흐름이지 잠금이 아니다). 4단계를 다시 실행하면 `failed_attempts`가 `0`, `locked_until`이 `NULL`이고, 세션 발급에 따른 `login` 행이 감사 로그에 있다.

6. **계정 제거** (삭제; 기록된 이력이 삭제를 막으면 비활성화로 대체):

   ```bash
   curl -sS -X PUT "$BASE/api/admin/users/lockout-probe" \
     -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' -d '{"action":"delete"}'
   ```

   `account_delete`가 감사된다. 검증 계정의 `login_failed`/`account_locked` 행은 남는다 — `audit_log.actor_user_id`는 FK가 없는 텍스트다 — 이것이 의도된 포렌식 기록이다.

테스트 전용 임계값 스위치는 의도적으로 두지 않는다: 임계값을 낮추는 것은 또 하나의 운영 인증 표면이 되기 때문이다. 이 경계 있는 절차가 실제 임계값에 도달하고, 끝나면 일회용 계정을 제거한다.

## 5. 사고 대응

1. sre가 분류하고 심각도를 매긴다.
2. 사고가 MNPI 플래그가 붙은 프로젝트에 닿아 있으면, `data_access_log`와 `insider_list` 기록은 부수 정보가 아니라 사고 기록의 일부다.
3. 사후 분석은 모든 프로덕션 사고에 필수이며 운영 전용 포스트모템과 함께 거버넌스 KPI 세트(해당하는 경우 재작업률)에 투입된다.

## 6. 관련 문서

- `docs/governance/governance-operations.md` — 이 문서의 *시스템* 운영과 구별되는 *비즈니스* 거버넌스 운영(컴플라이언스, waiver).
- `docs/security/security-baseline.md` *(Stage 4)*.
- [`mcp-admin-guide_ko.md`](mcp-admin-guide_ko.md) — MCP 패키지 릴리스와 90일마다 하는 `NPM_TOKEN` 순환.

- **훈련 환경 운영** — 전용 훈련 인스턴스의 수명주기와 관리 절차는 [훈련 인스턴스 매뉴얼](training-instance-manual_ko.md)에 있다.

## 7. 관련 화면

- `/flows` — 스테이지 플로우 시각화 및 드라이런 레인 (ADR-0183).
- UI 언어 전환 — 쿠키 기반 로케일 협상으로 ko/en 메시지 카탈로그 지원 (ADR-0184).
- `/wiki` — 사용자 안내서 위키의 인앱 뷰어.
