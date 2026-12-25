---
title: "훈련 설정 안내 — 전용 훈련 환경"
lang: ko
doc_type: training-setup
updated: "2026-12-20"
review_status: draft
---

# 훈련 설정 안내 — 전용 훈련 환경

> **현행 구현 안내(2026-12-21)** — 전용 훈련 배포 프로필 가드(`CO_NEWBIZ_DEPLOYMENT_PROFILE=training`), `/admin/training`, 두 **쇼케이스** 시나리오 `bf-s1-s12`·`gf-s1-s12`, 그리고 **연습 체크포인트** 시나리오 7개(`bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`)가 구현되었습니다. 쇼케이스 실행은 `learners`를 1로 고정하고 공유 읽기 전용 쇼케이스 딜 하나를 시드합니다. 연습 실행은 `learners` 1~20로 번호가 붙은 학습자별 계정과 학습자별 독립 딜 복사본(`{idPrefix}-l<nn>-...`, 예: `trn-bf-p4-l01-opportunity`)을 만들며, 멤버십은 각 학습자의 복사본에만 한정됩니다(교차 학습자 접근 없음). 제거·재적용·초기화는 모든 복사본을 정리합니다. 훈련 프로필 차단은 구현되었습니다(스케줄러 틱·작업은 `training_profile_skipped` 반환, 외부 연동은 `training_blocked`로 자동 차단, 시작 시 설정된 연동 환경 변수 이름만 경고). 캡처 파이프라인은 `--scenario`, `--locale`, `--out-dir`, `--manifest`, `--metadata-out`, 반복 가능한 `--actor`를 지원하며, 훈련 엔진을 통해 시나리오를 시드하고 시나리오 페르소나 계정(기본 `analyst`→`lead`, `admin`→훈련 관리자)으로 로그인하며 항목별·매니페스트 수준 `locales` 메타데이터를 적용하고 기존 기본값을 유지합니다. 훈련 캡처 매니페스트는 `training/captures/`에 있습니다. UI 카탈로그는 현재 한국어와 영어만 지원하며(`ja` UI 로케일 비활성) 시나리오 서술은 아직 `localized_content`에 시드되지 않았습니다. 일부 간접 저수준 표면은 보호되지 않으므로 수동 격리를 심층 방어로 계속 권장합니다([setup.md](setup.md) 참조).

## 1. 배포 프로필과 전용 데이터베이스

지원하는 유일한 방식은 **자체 SQLite 데이터베이스를 쓰는 전용 훈련 인스턴스**입니다. 공유 개발 환경 적용 경로는 없으며, 표준·운영 인스턴스는 `system_mode`나 데이터베이스 경로와 무관하게 훈련 작업을 거부합니다.

| 설정 | 값 | 비고 |
|---|---|---|
| `CO_NEWBIZ_DEPLOYMENT_PROFILE` | `training` | 프로세스 환경에 설정합니다(저장소 루트 `.env` 로더는 이 키를 불러오지 않습니다). 다른 값이나 미설정은 `standard`로 취급됩니다. 바꾼 뒤 서버를 재시작합니다. |
| `CO_NEWBIZ_DB_PATH` | 전용 경로, 권장 `db/data/co-newbiz-training.sqlite` | 공유·개발·운영 데이터베이스를 가리키지 않습니다. 저장소 루트 `.env`가 다른 경로를 채우지 못하도록 실행 환경에 명시적으로 설정합니다. |
| 포트 | 권장 `7750`(`7748`/`7749`는 사용 중) | 훈련 인스턴스에 별도 포트를 주고 평소 개발·운영 앱으로 노출하지 않습니다. |
| `CO_NEWBIZ_BACKUP_DIR` | 쓰기 가능한 디렉터리, 기본값 `db/backups` | 적용·제거·초기화가 작업 전 백업을 쓰는 곳입니다. 프로세스 환경에 설정합니다. |
| 외부 연동 키 | 명시적으로 공백(권장) | 훈련 프로필에서는 외부 연동 클라이언트가 `training_blocked`로 자동 차단(fail closed)됩니다. 공백 값은 심층 방어이며 저장소 루트 `.env` 로더가 미설정 키를 채우는 것도 막습니다. |
| 스케줄 작업 / OS 틱 | 비활성 또는 미등록(권장) | 훈련 프로필에서 스케줄러 틱과 작업 실행은 부작용 없이 `training_profile_skipped`를 반환합니다. 그래도 훈련 호스트에 OS 스케줄러 틱을 등록하지 않고 시드된 `schedule_job` 행은 `/admin/schedule`에서 비활성화하는 것을 심층 방어로 유지합니다. |

저장소 루트에서의 실행 예(Bun 런타임, 별도 포트):

```bash
export CO_NEWBIZ_DEPLOYMENT_PROFILE=training
export CO_NEWBIZ_DB_PATH="$PWD/db/data/co-newbiz-training.sqlite"
export CO_NEWBIZ_BACKUP_DIR="$PWD/db/backups/training"
# Explicit blanks shadow any repo-root .env values.
export CO_NEWBIZ_LLM_PROVIDER=none
export CO_NEWBIZ_LLM_API_KEY=
export CO_NEWBIZ_LLM_MODEL=
export DART_API_KEY=
export TAVILY_API_KEY=
export ECOS_API_KEY=
export KRX_API_KEY=
export KOSIS_API_KEY=
export LAW_API_OC=
export DATA_GO_KR_API_KEY=
# Also blank every NOTIFY_* transport variable in your shell before launch.

cd app/web-next
bun install
BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next dev -H 127.0.0.1 -p 7750
```

훈련 호스트에서 운영 빌드를 쓸 때는 `app/web-next`에서 `bun run build`를 실행한 뒤 같은 환경으로 `BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next start -p 7750`으로 시작합니다.

새 훈련 데이터베이스로 첫 부팅하면 서버가 마이그레이션을 적용하고 초기 `admin` 계정을 만듭니다. 무작위 비밀번호는 확인된 데이터베이스 파일 옆의 `0600` 파일에 한 번만 기록됩니다(서버 로그에는 남지 않음). 첫 로그인 때 비밀번호 변경이 강제됩니다. 공유 인스턴스의 실제 운영 계정이나 자격 증명을 재사용하지 않습니다.

## 2. 관리자 콘솔 작업 흐름(`/admin/training`)

`/admin/training`은 독립 관리자 페이지입니다(탐색 항목 "트레이닝 시나리오", 사용자 다음 위치). 모든 훈련 API는 관리자 전용이며 MCP로 노출되지 않습니다. 시나리오와 실행 이력은 모든 프로필에서 읽을 수 있지만 적용·초기화·제거는 `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`일 때만 활성화됩니다. 표준 프로필에서는 페이지에 경고 배너가 나오고 변경 버튼이 비활성화됩니다.

1. **페이지 열기.** 프로필 배지가 "트레이닝 프로필"인지("표준 프로필" 아님) 확인한 뒤 시나리오 카드를 봅니다: 제목, 트랙, 모드, 버전, 상태(`활성`/`제거됨`/`적용된 적 없음`), 카탈로그 최신화 표지, 로케일 등록 상태, 활성·최근 실행 정보, 건수, 잔존 건수, 백업 참조, 활성 계정 목록.
2. **계획 미리보기.** `bf-s1-s12` 또는 `gf-s1-s12` 카드에서 **계획 미리보기**를 누릅니다. 대화상자에서 시나리오, 적용 로케일(`md_locale`에 등록된 로케일), `learners`(쇼케이스 시나리오는 비활성화되고 1로 고정)를 고르고 **계획 계산**을 눌러 읽기 전용 계획 API를 호출합니다. 대화상자에는 차단 요인, 경고, 계획 계정과 작업(`생성`/`비밀번호 초기화`/`시스템 픽스처 재사용`/`충돌`), 다음 실행 순번, 계획 행 수(이전 실행이 있을 때만 제공, 첫 적용에는 없음)가 표시됩니다. 계획 계산은 아무것도 쓰지 않습니다.
3. **확인 및 적용.** 같은 대화상자에서 시나리오 ID를 정확히 입력하고 현재 관리자 비밀번호를 입력합니다. **적용**은 계획이 허용되고 입력 ID가 일치하며 비밀번호가 비어 있지 않을 때만 활성화됩니다. 비밀번호 실패는 `training.reauth_failed`로 감사됩니다. 관리자당 15분 안에 5회 실패하면 `429 reauth_rate_limited`를 반환합니다(인메모리 카운터, 서버 재시작 시 초기화). 적용이 성공한 뒤에도 이후 모든 적용·제거·초기화에서 현재 관리자 비밀번호를 다시 확인합니다.
4. **자격 증명 즉시 처리.** 적용 응답은 일회용 자격 증명 대화상자를 엽니다: 학습자 페르소나마다 임시 비밀번호 하나와 훈련 관리자 계정 하나(쇼케이스 시나리오는 총 6개). 전체 복사 또는 클라이언트 측 CSV 다운로드로 보관한 뒤 대화상자를 닫습니다. 닫으면 사라지며 다시 표시되지 않으므로, 분실하면 `/admin/users`에서 비밀번호를 초기화하거나 시나리오를 초기화합니다.
5. **초기화 또는 제거.** 활성 시나리오 카드에서 **초기화**(한 트랜잭션으로 활성 실행 제거 후 새 실행 적용) 또는 **제거**(활성 실행 제거)를 누릅니다. 둘 다 시나리오 ID 정확 입력과 현재 관리자 비밀번호가 필요합니다. 제거는 삭제·잔존·해지 요약을 보여 주려고 대화상자를 열어 두고, 초기화는 새 실행의 자격 증명 대화상자를 엽니다.
6. **이력과 계정 확인.** 이력 패널은 최근 실행(실행 순번, 시나리오·버전, 상태, 적용·제거한 사람과 시각, 백업 참조, 건수, 잔존 건수)과 활성 계정 요약을 보여 줍니다. 계정 작업은 `/admin/users`를 재사용합니다: `reset_password`, `disable`, `enable`은 평소대로 동작하고, 훈련 소유 계정에 대한 `delete`는 `409 training_account_disable_only`(대신 비활성화), `set_role`은 `400 training_account_role_fixed`를 반환합니다. 페이지는 해시나 저장된 비밀번호를 표시하지 않습니다.

## 3. 훈련 계정과 일회용 자격 증명

쇼케이스 시나리오를 적용하면 계정 10개가 만들어집니다: 학습자 페르소나 5개, 훈련 관리자 1개, 기존 시드 픽스처 계정 4개. 자격 증명은 학습자·관리자 6개 계정에만 발급됩니다.

| 페르소나 | 계정 ID(`{scenario}` = `bf-s1-s12` 또는 `gf-s1-s12`) | 역할 | 프로젝트 역할 | 사람 역할 부여 | 목적 |
|---|---|---|---|---|---|
| 리드 | `trn-{scenario}-lead` | analyst | lead | — | 업무 화면 실습과 쓰기를 맡는 딜 리드 페르소나 |
| 분석가 | `trn-{scenario}-analyst` | analyst | member | — | 데이터 입력, 실사 체크리스트, 위원회 회의록, 검토 |
| 조회자 | `trn-{scenario}-viewer` | viewer | member | — | 읽기 전용 둘러보기와 보고서 |
| 법인 리뷰어 | `trn-{scenario}-entity-reviewer` | analyst | member | `entity-ic-reviewer` | 법인 IC 연서, waiver 결정, 필수 `na` 확인 |
| 그룹 리뷰어 | `trn-{scenario}-group-reviewer` | analyst | member | `group-ic-reviewer` | 그룹 IC 연서, 중단 기준 예외, 그룹 조건 |
| 훈련 관리자 | `trn-{scenario}-admin` | admin | — | — | 관리자 콘솔 실습 전용. 관리자는 ADR-0146에 따라 업무 화면이 차단됩니다 |

- **학습자 계정**은 CSPRNG 임시 비밀번호와 `must_change_password = 1`, 적용 요청 로케일에서 온 `preferred_locale`로 `pending` → `active` 상태로 생성됩니다. 멤버십은 `need_to_know_basis = 'training scenario <scenario_id>/<run_seq>'`를 쓰며 리드 페르소나는 `project_role`이 `lead`, 나머지는 `member`입니다. 두 리뷰어 페르소나는 해당 사람 역할 부여도 받습니다. 훈련 관리자는 프로젝트 멤버십이나 부여를 받지 않습니다.
- **기존 시드 픽스처 계정** — `demo-seed`(작성자), `demo-entity-reviewer`(`entity-ic-reviewer`), `demo-group-reviewer`(`group-ic-reviewer`), `demo-admin` — 은 비활성·로그인 불가·사용할 수 없는 비밀번호 해시로 생성 또는 재사용되며 훈련 소유 시스템 픽스처로 기록됩니다. 기존 결정적 시드가 쓰며 페르소나가 아니므로 자격 증명이 발급되지 않습니다.
- **쇼케이스 실행은 `learners`를 1로 고정합니다.** 페르소나 세트 하나가 시나리오마다 공유 쇼케이스 딜 하나(관례상 읽기 전용)를 담당합니다. 연습 실행은 `learners` 1~20을 받아 번호 페르소나 세트와 학습자별 독립 딜 복사본(`{idPrefix}-l<nn>-...`, 예: `trn-bf-p4-l01-opportunity`, `trn-bf-p4-l01-project`)을 시드합니다. 각 학습자 페르소나는 자기 복사본의 멤버만 되므로 교차 학습자 접근이 없습니다. 코호트는 제외되었습니다. 시나리오 ID마다 활성 실행 하나가 부분 고유 인덱스로 강제됩니다. 브라운필드와 그린필드는 독립 시나리오입니다.
- **자격 증명 보안.** 임시 비밀번호는 CSPRNG로 생성되어 `Cache-Control: no-store` 응답으로 한 번만 반환되며 데이터베이스(해시만 저장), 감사 로그, 원장, 로그, 오류 메시지에 기록되지 않습니다. 자격 증명 대화상자는 복사와 클라이언트 측 CSV 다운로드를 지원하며 브라우저 영구 저장소에 아무것도 쓰지 않습니다. CSV 파일 이름은 `training-<scenario>-run-<seq>-credentials.csv`입니다.
- **재적용·초기화·제거의 계정 수명주기.** 재적용이나 초기화는 비활성 계정을 다시 활성화하고 학습자·관리자 6개 계정 모두에 새 임시 비밀번호를 발급하며, 기존 세션을 해지하고 빠진 멤버십·부여를 다시 발급합니다. 훈련 관리자 비밀번호는 적용·초기화마다 회전하므로 이전 `trn-{scenario}-admin` 비밀번호는 무효입니다 — 자격 증명 대화상자가 이를 알립니다. 제거는 활성 사람 역할 부여와 프로젝트 멤버십을 먼저 해지(`revoked_retained`)하고 세션·API 토큰·OAuth 코드·공유 링크를 해지한 뒤 모든 계정을 비활성화합니다(계정은 하드 삭제되지 않고 이력이 남습니다). 다른 활성 실행이 소유한 픽스처 계정은 이 실행의 제거로 비활성화되지 않습니다.

## 4. 적용·제거·초기화 동작

- **계획 차단 요인**(하나라도 있으면 적용 비활성): `training_profile_required`, `locale_not_registered`(요청 로케일에 활성 `md_locale` 행 없음), `scenario_already_active`, `account_collision`(계획 계정 ID가 이미 비훈련 계정으로 존재), 잘못된 `learners`(1~20 정수여야 하며 쇼케이스는 1로 강제). 경고는 활성 실행보다 새 카탈로그 버전을 알립니다.
- **계획 해시.** 적용은 계획 요청이 돌려준 `plan_hash`를 보내야 합니다. 그 사이 데이터베이스나 요청이 바뀌면 `409 plan_stale`을 반환하므로 계획을 다시 계산합니다. 계획 행 수는 이전 실행의 `counts_json`에서 가져오며 첫 적용에는 행 수 미리보기가 없습니다. `localized_rows`는 시나리오의 모델 서술 필드에 대한 ko/en/ja 현지화 행 예상 수를 보여 줍니다.
- **작업 전 백업.** 적용·제거·초기화는 변경 전에 `scripts/co-newbiz/backup.ts`(WAL 체크포인트 + 파일 복사 + 행 수 매니페스트)로 `CO_NEWBIZ_BACKUP_DIR`에 백업을 만듭니다. 백업 실패는 `500 backup_failed`로 변경 없이 중단됩니다. 백업 파일 경로는 실행의 `backup_ref`에 저장되어 카드와 자격 증명 대화상자에 표시됩니다.
- **적용 트랜잭션.** 적용은 `BEGIN IMMEDIATE` 트랜잭션 하나를 열고 `training_scenario_run` 행을 삽입(`run_seq` 할당)한 뒤 계정을 생성·초기화합니다. 기존 결정적 시드 함수로 시드하면서 임시 소유 트리거가 삽입·수정된 모든 행을 `pk_json`, 정규 `row_ref`, `disposition = 'active'`와 함께 `training_scenario_owned_row`에 기록하고, 이어서 멤버십과 사람 역할을 부여한 뒤 캡처 트리거를 제거합니다. 트랜잭션 안에서 모든 딜 복사본(쇼케이스 1개, 연습 `l01..lNN`)을 검증합니다: 기회·프로젝트 캐리어의 프로세스 평가(쇼케이스는 모든 단계 완료 또는 건너뜀·현재 단계 없음·차단 요인 없음), 복사본별 기대 관문 상태와 캐리어 행, 브라운필드의 보조 중단 기회, 필수 원장 표 비어 있지 않음(`gate_decision`, `gate_decision_snapshot`, `approval_chain`, `project_member`, `app_user_human_role`, `route_decision`, `business_case_model`, `process_run`), 교차 학습자 멤버십 배제를 포함한 계정 상태·역할·로케일·멤버십·부여, `PRAGMA foreign_key_check` 빈 결과. 응답의 `deal_copies`는 검증된 각 복사본을 나열합니다. 실패하면 롤백하고 `training.scenario.apply_failed` 감사 행을 남기며, 응답은 `422 verification_failed`(문제 목록 포함) 또는 `500 apply_failed`입니다.
- **제거 트랜잭션.** 제거는 접근 행(`project_member`, `app_user_human_role`, `insider_list`)을 먼저 해지하고 `revoked_retained`로 표시합니다. 세션·토큰·OAuth 코드·공유 링크를 해지하고 계정을 비활성화하며, 캐리어 `md_project`를 톰스톤 처리합니다. 보호 표(무조건 `BEFORE DELETE` 트리거 표와 명시적 보호 목록 — 감사, 관문 결정·스냅샷, waiver, 조건, 아카이브 등)와 그 FK 부모는 `immutable_retained`로 잔존 집합을 계산합니다. 가변 소유 행을 자식 우선으로 삭제하며 각 삭제가 정확히 1행에 영향을 주는지 확인합니다. 원장 disposition을 갱신하고 실행을 `removed`와 `retained_json`으로 표시한 뒤 `PRAGMA foreign_key_check`를 확인하고 `training.scenario.remove`를 감사합니다. 이미 제거된 실행에 대한 제거는 새 감사 행 없이 멱등 무동작(`noop: true`)입니다.
- **초기화 트랜잭션.** 초기화는 백업 하나와 함께 한 트랜잭션에서 제거와 적용을 수행합니다. 새 실행은 다음 `run_seq`와 `replaces_run_id = 이전 실행 id`를 받습니다. 어느 단계든 실패하면 트랜잭션 전체가 롤백되어 기존 실행이 활성으로 남습니다. 초기화는 제거 요약과 새 실행 및 일회용 자격 증명을 반환합니다.
- **감사 작업.** `training.scenario.apply`, `training.scenario.apply_failed`, `training.scenario.remove`, `training.scenario.remove_failed`, `training.scenario.reset`, `training.scenario.reset_failed`, `training.reauth_failed`와 기존 계정 작업(`account_create`, `account_approve`, `account_enable`, `password_reset`, `account_disable`, `membership_grant`, `membership_revoke`, `grant.issue`, `grant.revoke`)이 남습니다. 시드된 사람 행위에 대한 적용 관리자 감사 귀속 재작성은 아직 남아 있으며, 현재 시드 행은 기존 시드 픽스처 행위자를 기록합니다.
- **출처와 KPI 제외.** 적용 중 삽입·수정된 모든 행(관문 결정, 스냅샷, 승인, 멤버십, 부여, 진출 결정, 사업성 사례, 위원회 세션 포함)은 원장 소유입니다. Gate-integrity KPI는 원장 표가 있을 때 공유 `row_ref` SQL 조건을 통해 원장 소유 행을 제외합니다. 시드 감사는 적용 관리자와 `<run_id>:` 대상 접두사를 쓰는 `training.seed.<원본>`으로 귀속되며 Seeded 배지는 관문·위원회·waiver·DD 화면에 연결되었습니다.
- **실행 범위 ID.** 적용·초기화마다 새 실행 범위 네임스페이스(`trn-<track>-r<seq>[-l<nn>]-<local>`)를 만들며 이전 실행과 잔존 불변 행은 그대로 남습니다.

## 5. 백업, 복원, 롤백

- **자동 백업.** `/admin/training`을 통한 모든 적용·제거·초기화는 훈련 데이터베이스 경로와 `CO_NEWBIZ_BACKUP_DIR`(기본값 `db/backups`)로 `runBackup`을 호출합니다. `<db-file>.<timestamp>.bak`과 `<db-file>.<timestamp>.bak.manifest.json`(표별 행 수)을 만들고 파일 경로를 `training_scenario_run.backup_ref`에 기록합니다.
- **수동 백업.** `CO_NEWBIZ_DB_PATH=<training-db> bun scripts/co-newbiz/backup.ts --db-path <training-db> --backup-dir <dir>`.
- **자동 롤백.** 실패한 적용·제거·초기화는 SQLite 트랜잭션을 롤백합니다. 부분 상태가 커밋되지 않으며 롤백 뒤 실패 감사 행이 추가됩니다.
- **전체 복원(CLI).** 훈련 서버를 먼저 중지한 뒤(또는 쓰기가 없는 상태를 확인한 뒤) `bun scripts/co-newbiz/restore.ts <backup-file> --db-path <training-db>`를 실행합니다. 복원에는 같은 이름의 `.manifest.json`이 필요하고, 라이브 WAL을 체크포인트해 백업 이후 프레임을 무력화하며, 백업을 데이터베이스 위에 복사하고 모든 표의 행 수를 매니페스트와 대조 검증합니다(불일치 시 크게 실패). 관리자 콘솔은 서버가 데이터베이스를 열고 있는 동안 복원 버튼을 제공하지 않습니다. 기본 절차는 백업·복원 런북(`docs/runbooks/backup-restore.md`)을 참고합니다.
- **마이그레이션 0230 롤백.** `0230_training_scenarios.sql`은 `@reversible: true`로 표시되어 있고, 롤백 SQL은 `training_scenario_account`, `training_scenario_owned_row`, `training_scenario_run`을 삭제합니다(인덱스와 트리거도 함께 삭제). 공식 롤백 경로는 마이그레이션 이전 백업 복원입니다(ADR-0014). 원장·실행 행은 훈련 감사 기록으로 무기한 보존되며 보존 제외로 등록됩니다.

## 6. 문제 해결

| 증상 / 오류 코드 | 원인 | 조치 |
|---|---|---|
| 적용·초기화·제거 비활성; `403 training_profile_required` | 서버가 훈련 프로필로 실행 중이 아니거나 시작 시 프로세스 환경에 `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`이 없었음 | 실행 환경에 변수를 export하고 전용 훈련 DB를 가리키게 한 뒤 서버를 재시작합니다. DB 설정 스위치는 없으며 `system_mode`로 훈련 작업을 켤 수 없습니다. |
| `409 scenario_already_active` | 시나리오 ID에 활성 실행이 이미 있음 | 먼저 활성 실행을 제거하거나 초기화합니다(시나리오 ID당 활성 실행 하나). |
| `409 plan_stale` | 계획 계산 뒤 데이터베이스나 요청이 바뀜 | 계획 계산을 다시 누르고 새 계획 해시로 적용합니다. |
| `403 reauth_failed` | 현재 관리자 비밀번호가 틀림 | 현재 관리자 비밀번호를 다시 입력합니다. 예상치 못한 실패라면 `training.reauth_failed` 감사 행을 확인합니다. |
| `429 reauth_rate_limited` | 이 관리자가 15분 안에 재인증에 5회 실패 | 재시도 창을 기다리거나(인메모리 카운터는 서버 재시작 시 초기화) 다른 관리자로 작업합니다. |
| `400 confirmation_mismatch` / `400 plan_hash_required` / `400 invalid_request` / `400 invalid_learners` | 입력한 시나리오 ID 불일치, 계획 해시 누락, 잘못된 본문·learners | 시나리오 ID를 정확히 입력하고 먼저 계획을 계산하며 learners는 1~20(쇼케이스는 1)로 보냅니다. |
| `404 scenario_not_found` / `404 run_not_found` | 알 수 없는 시나리오 ID 또는 실행 ID | 현재 카탈로그에는 `bf-s1-s12`, `gf-s1-s12`와 연습 체크포인트 7개(`bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`)가 있습니다. |
| `400 locale_not_registered` | 요청 로케일에 활성 `md_locale` 행이 없음 | `ko` 또는 `en`을 사용합니다. 일본어(`ja`)는 예정된 다국어 레지스트리·`md_locale` 행이 필요하며 이 슬라이스의 활성 UI 로케일이 아닙니다. |
| `409 account_collision` | 계획된 `trn-...` ID나 기존 픽스처 ID가 비훈련 계정으로 존재 | `/admin/users`를 확인합니다. 적용을 강제하려고 실제 계정을 덮어쓰거나 이름을 바꾸지 않습니다. 새 전용 훈련 데이터베이스를 쓰거나 훈련 절차 밖에서 충돌을 해소합니다. |
| `409 run_not_active` | 시나리오·실행에 활성 실행이 없음(또는 제거된 실행에 초기화 호출) | 카드 상태와 실행 이력을 확인합니다. 이미 제거된 실행에 대한 제거는 오류가 아니라 무동작입니다. |
| `422 verification_failed` | 트랜잭션 안의 시드 후 검증 실패; 전부 롤백됨 | 오류 응답의 문제 목록과 `training.scenario.apply_failed` 감사 행을 읽고 환경·데이터를 고친 뒤 다시 시도합니다. |
| `500 backup_failed` | 백업 디렉터리에 쓸 수 없거나 DB 경로가 없음 | `CO_NEWBIZ_BACKUP_DIR`·데이터베이스 경로 권한을 고칩니다. 변경은 없었습니다. |
| `500 apply_failed` / `500 remove_failed` / `500 reset_failed` | 예기치 않은 트랜잭션 오류; 롤백됨 | 해당 실패 감사 행과 서버 로그(오류 코드만, 비밀 없음)를 확인합니다. |
| 일회용 자격 증명을 배포 전에 분실·만료 | 비밀번호는 한 번만 표시되고 평문으로 저장되지 않음 | `/admin/users`의 `reset_password`(비활성 계정은 먼저 활성화) 또는 시나리오 초기화를 사용합니다. 새 자격 증명이 발급되고 훈련 관리자 비밀번호가 회전합니다. |
| 관리자 계정으로 `/deals`나 프로젝트 업무 화면을 열 수 없음 | 설계상 관리자는 업무 경로가 차단됨(ADR-0146) | 업무 화면은 학습자 페르소나 계정으로, `trn-{scenario}-admin`은 관리자 콘솔 실습에만 사용합니다. |
| 제거 뒤에도 데이터가 남음(관문 결정, 스냅샷, 감사, 해지된 멤버십) | 불변 행과 접근 행이 `immutable_retained`/`revoked_retained` 이력으로 남고 KPI에서 제외됨 | 정상 동작입니다. 원장·감사·불변 행을 삭제하지 않습니다. 잔존 이력까지 완전히 없애려면 적용 전 백업을 복원하거나 전용 훈련 데이터베이스를 새로 만듭니다. |
| 스케줄러·연동 로그에 `training_profile_skipped` / `training_blocked` | 훈련 프로필의 정상 차단: 틱·작업은 부작용 없이 건너뛰고 외부 연동은 네트워크 호출 전에 거부됨 | 조치 없음. 실제 작업·연동을 실행하려면 표준 프로필(비훈련) 인스턴스를 사용합니다. |
| 예기치 않은 외부 수집·알림 활동 | 런타임 가드는 `training_profile_skipped` / `training_blocked`를 반환해야 하므로 보호되지 않은 간접 저수준 표면이나 프로필 설정 오류가 원인일 수 있음 | 서버를 중지하고 시작 시 `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`을 확인하며 시작 경고와 로그를 점검합니다. 프로세스 환경에서 외부 키가 명시적으로 공백인지 확인하고 `/admin/schedule`의 작업을 비활성화하며 훈련 호스트에 OS 스케줄러 틱이 등록되지 않았는지 확인합니다. |
| `/admin/users`에서 `409 training_account_disable_only` / `400 training_account_role_fixed` | 훈련 소유 계정에 삭제나 역할 변경 시도 | 계정을 비활성화하세요. 역할은 시나리오 페르소나로 고정됩니다. |

## 7. 안전 가드와 격리

- **프로필 전용 작업.** 적용·제거·초기화는 `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`일 때만 실행됩니다. 표준·개발·운영 인스턴스는 `system_mode`나 데이터베이스 경로와 무관하게 `403 training_profile_required`로 거부합니다. 훈련 프로필에서 `system_mode`는 훈련 작업에 대해 무시되며 프로젝트·기회 DELETE 차단만 계속 지배합니다.
- **전용 데이터베이스.** 훈련용 별도 SQLite 파일과 백업 디렉터리를 씁니다. 훈련 인스턴스를 공유 개발·운영 데이터베이스로 향하게 하지 않고 공유 환경에 시나리오를 적용하지 않습니다.
- **관리자 전용·재인증·no-store.** 모든 `/api/admin/training/**` 경로는 `authenticate` + `requireAdmin`을 호출하고, 적용·제거·초기화에 현재 관리자 비밀번호를 요구하며, 입력한 시나리오 ID를 확인하고, 15분당 5회 재인증 실패 제한을 적용하며, `Cache-Control: no-store`를 반환합니다. 자격 증명은 한 번만 반환되고 저장·로깅되지 않습니다.
- **원장 기반 소유권.** 제거는 원장 소유 가변 행만(FK 그래프 자식 우선) 대상으로 합니다. 보호·불변 행과 그 FK 부모는 잔존하고, 접근 행은 먼저 해지되어 이력으로 남습니다. 전체 표 텍스트 스캔은 없으며 보호 표에 열을 추가하지 않습니다. 원장 표, 감사 행, 불변 관문 행을 편집하거나 삭제하지 않습니다.
- **시나리오 ID당 활성 실행 하나.** 부분 고유 인덱스로 강제합니다. 기존 비훈련 계정과의 충돌은 실제 사용자를 수정하지 않고 적용을 차단합니다.
- **런타임 차단 구현됨.** 훈련 프로필에서 스케줄러 틱(`schedule-tick.ts`)과 작업 실행(`run-job.ts`, `job-worker.ts`)은 heartbeat·점유·`job_run` 쓰기·잠금·핸들러 부작용 없이 `training_profile_skipped`를 반환하고 종료 코드 0으로 끝나며, 외부 연동 클라이언트(LLM 제공자 호출, OTel 스팬 내보내기, 웹 리서치/검색/가져오기, DART, 공공데이터 수집기, 알림 이메일·웹훅)는 네트워크 호출 전에 `training_blocked`로 자동 차단(fail closed)됩니다. 시작 시 설정된 외부 연동 환경 변수 이름만(값은 절대 아님) 경고 로그에 나옵니다.
- **심층 방어 격리 점검표(권장).** 직접 작업 핸들러 호출, 레거시 `watch-run.ts`, 저수준 기본값 같은 일부 간접 저수준 표면은 보호되지 않으므로 다음 수동 격리를 유지합니다.
  1. 프로세스 환경에 `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`, 전용 훈련 DB를 가리키는 `CO_NEWBIZ_DB_PATH`, 훈련 백업 디렉터리를 가리키는 `CO_NEWBIZ_BACKUP_DIR`을 설정합니다.
  2. 실행 환경에서 모든 외부 연동 변수(LLM provider/key/model, DART, Tavily/웹 검색, ECOS, KRX, KOSIS, LAW_API_OC, DATA_GO_KR, 모든 `NOTIFY_*` 전송 키)를 심층 방어로 명시적으로 공백 export해 저장소 루트 `.env` 로더가 미설정 키를 채우지 못하게 합니다.
  3. 훈련 호스트에 OS 스케줄러 틱을 등록하지 않습니다. `schedule_job` 행이 있으면 `/admin/schedule`에서 비활성화하고 최근 실행이 없는지 확인합니다.
  4. 별도 포트(권장 `7750`)를 쓰고 훈련 인스턴스를 공유 네트워크·자격 증명과 분리합니다.
  5. 시작 로그에 설정된 연동 환경 변수에 대한 훈련 프로필 경고가 없는지, 적용 뒤 `job_run`, 외부 알림 전달, `localization.drain` 작업이 대기되지 않았는지 확인합니다.

## 8. 현재 한계와 예정 설계 단계

- **연습 범위.** `bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`을 `learners` 1~20, 번호 학습자별 계정(`-01`..`-NN`), 학습자별 독립 딜 복사본(`{idPrefix}-l<nn>-...`)과 함께 사용할 수 있으며 멤버십은 학습자별로 한정됩니다(교차 학습자 접근 없음). 코호트는 미구현이고 쇼케이스 `learners`는 1로 고정됩니다.
- **현지화된 시나리오 콘텐츠와 일본어 런타임.** 시나리오 서술은 ko 원본 미러와 작성된 en·ja `human_edited` 행으로 `localized_content`에 시드되며(기계 계약 동등성 검증, 런타임 LLM 번역 없음), UI 카탈로그와 위키 트리는 `ko`·`en`·`ja`를 지원합니다(모두 활성, 단계 번역은 요청 기반).
- **훈련 프로필 차단 구현됨, 간접 표면 잔존.** 스케줄러 틱과 작업 실행은 부작용 전에 `training_profile_skipped`를 반환하고, 외부 연동 클라이언트(LLM, OTel, 웹 리서치/검색/가져오기, DART, 공공데이터 수집기, 알림 이메일·웹훅)는 `training_blocked`로 자동 차단(fail closed)되며, 시작 시 설정된 연동 환경 변수 이름만 경고합니다. 직접 작업 핸들러 호출, 레거시 `watch-run.ts`, 저수준 기본값 같은 일부 간접 저수준 표면은 보호되지 않으므로 7절의 수동 격리를 심층 방어로 계속 권장합니다.
- **시드 출처.** 원장 소유권과 gate-integrity KPI 제외는 구현되었습니다. 시드 행위에 대한 적용 관리자 감사 귀속 재작성은 아직 남아 있고(현재 `demo-seed` 같은 기존 시드 픽스처 행위자가 기록됨), 업무 API `seeded` 플래그와 UI "Seeded" 배지도 연결되지 않았습니다.
- **위키 훈련 페이지와 투영.** `docs/training/**`는 `/wiki/training/<locale>/...`에 투영되고, 훈련 전용 일반 위키 페이지 `95-training-getting-started` … `99-training-setup`이 ko/en/ja에 있으며 서버 측 훈련 토큰 리졸버가 연결됩니다.
- **실행 범위 재시드.** 적용·초기화마다 새 실행 범위 네임스페이스를 만들며 이전 실행과 잔존 불변 행은 그대로 남습니다.
- **예외 모듈과 위원회.** 두 쇼케이스 트랙 모두 보조 안건에 열 가지 예외 경로, 진출방식 위원회(브라운필드는 대상 롱리스트·숏리스트 포함), 프로젝트 법인·그룹 투자심의위원회 세션을 시드합니다.
- **훈련 캡처 파이프라인.** `scripts/co-newbiz/manual-capture.ts`와 `capture-training.ts`가 `--scenario`, `--locale ko|en|ja`, `--only`, `--out-dir`, `--manifest`, `--metadata-out`, 반복 가능한 `--actor <actor>=<persona>`를 지원합니다. 시나리오 캡처는 훈련 엔진을 통해 시드되고 시나리오 페르소나 계정(기본 `analyst`→`lead`, `admin`→훈련 관리자, `password-change`→`lead`; `--actor`로 설정 가능)으로 로그인하며 항목별 `locales` 또는 매니페스트 수준 `locales.<locale>.captures` 재정의로 로케일 메타데이터를 해석합니다. 기존 기본값(`docs/wiki/ko`, `ko-KR`, 쇼케이스 체인 2개, 하네스 분석가·관리자)은 유지됩니다. 훈련 매니페스트는 `training/captures/`에 있으며(`bf-practice-s4`, `gf-practice-s5`), 기존 `docs/wiki/ko/capture-manifest.json`도 계속 지원됩니다.
- **적용 후 쓰기는 원장 소유가 아님.** 소유 트리거는 적용 커밋 뒤 제거됩니다. 적용 후 학습자가 쇼케이스 데이터를 수정하면 소유 원장 밖이므로 제거로 정리되지 않습니다. 쇼케이스 데이터는 읽기 전용으로 다루고 세션 사이에 초기화하거나 데이터베이스를 복원합니다.

## 9. 관련 문서

- [훈련 환경 런북](../../runbooks/training-environment.md)(한국어 대응: `docs/runbooks/training-environment_ko.md`)
- [훈련 인스턴스 매뉴얼](../../manuals/training-instance-manual_ko.md)
- [강사 가이드라인](guidelines.md)
- [브라운필드 시나리오](scenarios/brownfield.md) · [그린필드 시나리오](scenarios/greenfield.md)
- [훈련 문서 색인](../README.md) · [로케일 색인](README.md)
- 설계 · ADR-0238
- 기존 위키 진입점(한국어): [`docs/wiki/ko/Home.md`](../../wiki/ko/Home.md)
