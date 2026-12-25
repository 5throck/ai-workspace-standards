---
lang: ko
lang_reason: source-material
counterpart: training-instance-manual.md
---

# 훈련 인스턴스 매뉴얼 — 운영자와 강사

> **언어**: [English](training-instance-manual.md) · **한국어** · [日本語](training-instance-manual_ja.md)

**독자**: 전용 훈련 환경을 운영하는 훈련 인스턴스 운영자, 강사, 시스템 관리자
**대상 아님**: 업무 화면을 사용하는 분석가(`business-manual_ko.md` 참조) 또는 공유 개발·운영 인스턴스를 운영하는 운영자(`operations-manual_ko.md` 참조)

## 이 매뉴얼이 다루는 내용

전용 **훈련 인스턴스**를 끝까지 운영·관리하는 방법: 프로비저닝, 시작·중지, 격리, 훈련 시나리오 적용·초기화·제거, 훈련 계정과 자격 증명, 백업·복원, 업그레이드·마이그레이션, 모니터링, 문제 해결, 세션 종료 후 정리.

화면 동작과 설정의 상세 기준은 상호 대응 런북 [`docs/runbooks/training-environment_ko.md`](../runbooks/training-environment_ko.md), [`docs/training/`](../training/README_ko.md) 아래의 설정·강사 가이드라인 문서, 관리자 매뉴얼에도 함께 정리되어 있다.

## 1. 운영 모델과 전제 조건

- **전용 인스턴스 하나, 절대 공유 데이터베이스가 아니다.** 훈련 인스턴스는 자체 SQLite 파일(권장 `db/data/co-newbiz-training.sqlite`), 자체 백업 디렉터리(권장 `db/backups/training`), 자체 포트(권장 `7750`, `7748`·`7749` 사용 금지)를 사용한다.
- **훈련 배포 프로필은 필수다.** 프로세스 환경에 `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`을 설정한다. 표준·개발·운영 인스턴스는 `system_mode`나 데이터베이스 경로와 무관하게 적용·제거·초기화를 `403 training_profile_required`로 거부한다.
- **전용 훈련 프로필에서만 훈련 변경 작업이 가능하다.** 훈련 프로필에서 `system_mode`는 훈련 작업에 대해 무시되며 프로젝트·기회 DELETE 차단만 계속 지배한다.
- **연습 정원과 쇼케이스 동작.** 두 쇼케이스 시나리오 `bf-s1-s12`·`gf-s1-s12`는 `learners`를 1로 고정하고 공유 읽기 전용 쇼케이스 딜 하나를 시드한다. 연습 체크포인트 7개(`bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`)는 `learners` 1~20을 받아 번호가 붙은 학습자별 페르소나 계정을 만들고, 학습자별 독립 딜 복사본(`{idPrefix}-l<nn>-...`)과 그 복사본에만 한정된 멤버십을 시드한다.
- **시나리오 ID당 활성 실행 1개.** 부분 고유 인덱스로 강제한다. 다른 반을 위해 같은 시나리오를 다시 쓰려면 **초기화**나 **제거**를 쓰거나 다른 체크포인트 시나리오를 사용한다.
- **권장 수동 격리(심층 방어).** 훈련 프로필은 스케줄러 틱·작업을 건너뛰고(`training_profile_skipped`) 외부 연동 클라이언트를 자동 차단(`training_blocked`)하지만, 일부 간접 저수준 표면은 보호되지 않는다. 다음을 유지한다:
  - 전용 데이터베이스와 백업 디렉터리; `CO_NEWBIZ_DB_PATH`를 공유 개발·운영 데이터로 향하게 하지 않는다;
  - 실행 환경의 모든 외부 연동 키를 명시적으로 공백 설정(LLM provider/API key/model/base URL, DART, 웹 검색, ECOS, KRX, KOSIS, LAW_API_OC, DATA_GO_KR, 모든 `NOTIFY_*` 키);
  - 훈련 호스트에 OS 스케줄러 틱을 등록하지 않는다; `schedule_job` 행이 있으면 `/admin/schedule`에서 비활성화하고 최근 실행이 없는지 확인한다;
  - 앱을 루프백(`127.0.0.1`)에 바인딩하고 전용 네트워크·포트를 사용한다;
  - 실제 운영 자격 증명을 재사용하지 않고 실제 LLM 제공자와 연결하지 않는다.

## 2. 훈련 인스턴스 프로비저닝

1. **전용 저장소를 준비한다.** 전용 데이터베이스 경로와 백업 디렉터리를 만든다:
   ```bash
   mkdir -p db/backups/training
   ```
2. **저장소 루트 셸에서 실행 환경을 export한다:**
   ```bash
   export CO_NEWBIZ_DEPLOYMENT_PROFILE=training
   export CO_NEWBIZ_DB_PATH="$PWD/db/data/co-newbiz-training.sqlite"
   export CO_NEWBIZ_BACKUP_DIR="$PWD/db/backups/training"
   export CO_NEWBIZ_LLM_PROVIDER=none
   export CO_NEWBIZ_LLM_API_KEY=
   export CO_NEWBIZ_LLM_MODEL=
   export CO_NEWBIZ_LLM_BASE_URL=
   export DART_API_KEY=
   export TAVILY_API_KEY=
   export BRAVE_SEARCH_API_KEY=
   export SERPER_API_KEY=
   export WEB_SEARCH_DDG_ENABLED=false
   export WEB_SEARCH_PLAYWRIGHT_ENABLED=false
   export ECOS_API_KEY=
   export KRX_API_KEY=
   export KOSIS_API_KEY=
   export LAW_API_OC=
   export DATA_GO_KR_API_KEY=
   export CO_NEWBIZ_KOFIA_COLLECT=off
   ```
   실행 셸에서 모든 `NOTIFY_*` 전송 변수도 공백으로 둔다.
3. **`app/web-next`에서 전용 인스턴스를 시작한다:**
   ```bash
   cd app/web-next
   BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next dev -H 127.0.0.1 -p 7750
   ```
   전용 훈련 호스트에서 운영 빌드를 쓸 때는 `app/web-next`에서 `bun run build` 후 같은 환경으로 `BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next start -H 127.0.0.1 -p 7750`을 실행한다.
4. **새 데이터베이스로 첫 부팅.** 부팅 시 대기 중인 마이그레이션(원장 마이그레이션 `0230_training_scenarios.sql`, 정원 마이그레이션 `0232_training_learners_cap20.sql` 포함)을 적용한 뒤 초기 `admin` 계정을 만든다. 무작위 비밀번호는 확인된 데이터베이스 파일 옆의 `0600` 파일(`bootstrap-admin-password.txt`; `CO_NEWBIZ_BOOTSTRAP_PASSWORD_FILE`로 재정의 가능)에 한 번만 기록되며 로그에는 남지 않는다. 첫 로그인에서 비밀번호 변경이 강제되며, 변경 후 비밀번호 파일을 삭제한다.
5. **프로필을 확인한다.** `GET http://127.0.0.1:7750/api/health`가 `200`을 반환하는지 확인하고, `/admin/training`에서 배지가 **트레이닝 프로필**(**표준 프로필** 아님)인지, 시나리오 카드에 카탈로그가 표시되는지 확인한다. 시작 로그에 설정된 연동 환경 변수 이름을 경고하는 훈련 프로필 메시지가 있는지 점검한다.
6. **의도하지 않은 워커·외부 활동이 없는지 확인한다.** 훈련 프로필의 스케줄러 틱과 작업 실행은 heartbeat·점유·`job_run` 쓰기 전에 `training_profile_skipped`로 종료 코드 0을 반환하고, 외부 연동은 `training_blocked`로 차단된다. 시나리오 적용 후 `job_run` 행, 알림 전달 행, 대기 중인 `localization.drain` / `localize_artifact` 작업이 생성되지 않았는지 확인한다.

## 3. 시작·중지와 상태 확인

- **시작**은 위에서 export한 환경과 전용 포트로 한다. 프로세스를 `127.0.0.1`에만 바인딩한다.
- **중지**는 복원·데이터베이스 복사·호스트 유지보수 전에 훈련 서버를 정상 종료(`Ctrl-C` 또는 프로세스 종료)한다. 진행 중인 쓰기가 없는지 확인한다.
- **상태 확인**: `curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:7750/api/health`가 `200`을 반환해야 한다.
- **간단한 데이터베이스 확인**(읽기 전용):
  ```bash
  sqlite3 db/data/co-newbiz-training.sqlite \
    "SELECT scenario_id, run_seq, status, learners, requested_locale, applied_at FROM training_scenario_run ORDER BY run_seq;"
  sqlite3 db/data/co-newbiz-training.sqlite "PRAGMA foreign_key_check;"
  ```
- **감사와 실행 이력**: `/admin/audit`와 `/admin/training`의 **이력** 패널을 확인한다. 실행 행은 삭제되지 않으며 제거된 실행도 불변 이력을 보존한다.

## 4. 관리자 콘솔(`/admin/training`)에서 시나리오 관리

1. **계획(읽기 전용).** 시나리오 카드에서 **계획 미리보기**를 누르고 적용 로케일과 `learners`(쇼케이스는 비활성·1 고정, 연습 체크포인트는 1~20)를 선택한 뒤 **계획 계산**을 누른다. 계획은 차단 요인, 경고, 계획 계정, 계획 해시를 보여 주며 아무것도 쓰지 않는다.
2. **적용.** 정확한 시나리오 ID를 입력하고 현재 관리자 비밀번호를 입력한 뒤 계획 해시와 함께 **적용**을 누른다. 재인증 실패는 감사(`training.reauth_failed`)되고 관리자당 15분에 5회로 제한된다(`429 reauth_rate_limited`). 계획/데이터베이스가 바뀌면 `409 plan_stale`을 반환하므로 계획을 다시 계산한다. 적용은 작업 전 백업을 만든 뒤 한 트랜잭션에서 계정 생성·초기화, 소유 원장 기록과 함께 시나리오 시드, 한정된 멤버십·역할 부여, 검증을 실행한다. 실패하면 롤백하고 `training.scenario.apply_failed`를 남긴다.
3. **일회용 자격 증명을 즉시 처리한다.** 성공 응답은 `Cache-Control: no-store`이며 일회용 임시 비밀번호를 한 번만 반환한다: 쇼케이스는 6개(학습자 페르소나 5개 + 훈련 관리자), `N`명 연습 시나리오는 `5 × N + 1`개(`N=20`이면 학습자 계정 100개 + 훈련 관리자 1개 = 101개). 복사하거나 CSV로 내려받고, 대화상자를 닫으면 폐기된다. 비밀번호는 PBKDF2 해시로만 저장되며 로그·감사·원장·브라우저 저장소에 기록되지 않는다.
4. **초기화.** 활성 실행을 제거하고 백업 하나와 한 트랜잭션으로 새 실행을 적용한다. 새 실행은 다음 `run_seq`와 `replaces_run_id`를 가지며 모든 학습자·관리자 계정의 새 자격 증명을 발급하고 훈련 관리자 비밀번호를 회전한다(이전 훈련 관리자 비밀번호는 무효). 반 사이 초기화나 분실 자격 증명 복구에 사용한다.
5. **제거.** 접근 행을 먼저 해지(`revoked_retained`)하고 세션·토큰·OAuth 코드·공유 링크를 해지한 뒤 계정을 비활성화한다(계정은 하드 삭제되지 않음). 가변 원장 소유 행을 자식 우선으로 삭제하고 불변 행과 FK 부모는 `immutable_retained`로 남기며 캐리어 프로젝트를 톰스톤 처리하고 FK를 검증하며 `training.scenario.remove`를 감사한다. 이미 제거된 실행의 제거는 새 감사 행 없는 멱등 무동작(`noop: true`)이다.
6. **수업 전·수업 간 점검표.** 수업 전: 훈련 프로필 배지 확인, 백업 확인, 올바른 로케일·`learners`로 계획·적용. 수업 간·수업 후: 필요에 따라 활성 실행 제거·초기화, 내려받은 자격 증명 파일 삭제, 깨끗한 상태가 필요하면 적용 전 백업 복원 또는 전용 훈련 데이터베이스 재생성.

## 5. 계정, 페르소나, 자격 증명

- **훈련 계정**은 훈련 실행의 소유다:
  - 쇼케이스 페르소나: `trn-{scenario}-lead|analyst|viewer|entity-reviewer|group-reviewer`; 훈련 관리자 `trn-{scenario}-admin`.
  - 연습 페르소나: `nn = 01..N`에 대해 `trn-{scenario}-{persona}-{nn}` + `trn-{scenario}-admin`.
  - 기존 시드 픽스처(`demo-seed`, `demo-entity-reviewer`, `demo-group-reviewer`, `demo-admin`)는 비활성·로그인 불가 시스템 픽스처로 기록되며 자격 증명이 발급되지 않는다.
- **페르소나와 분리.** lead/analyst/reviewer 페르소나는 analyst(lead는 프로젝트 역할 `lead`, 나머지는 `member`)이고 viewer는 읽기 전용이며 entity/group reviewer는 해당 사람 역할 부여를 받는다. 훈련 관리자는 `/admin/training`, `/admin/users`, `/admin/audit` 실습 전용이며 ADR-0146에 따라 업무 화면에서 차단된다. 업무 화면 실습에는 학습자 페르소나 계정을 사용한다.
- **자격 증명 수명주기.** 새로 생성·초기화된 학습자·관리자 계정은 `active`, `must_change_password = 1`, 적용 로케일의 `preferred_locale`로 시작한다. 자격 증명은 승인된 안전한 채널로만 배포하며 티켓·채팅 로그·저장소 파일·화면 캡처에 붙여넣지 않는다. 배포 후 CSV를 삭제하고, 분실 시 `/admin/users`의 `reset_password`(비활성 계정은 먼저 활성화) 또는 시나리오 **초기화**를 사용한다.
- **사용자 경로 가드.** 훈련 소유 계정은 비활성화·활성화와 비밀번호 초기화가 가능하지만 `delete`는 `409 training_account_disable_only`, `set_role`은 `400 training_account_role_fixed`를 반환한다.
- **제거 수명주기.** 제거는 계정을 하드 삭제하지 않고 비활성화하며 이력을 유지한다. 재적용·초기화는 계정을 재활성화하고 새 자격 증명을 발급한다.

## 6. 백업, 복원, 롤백

- **자동 작업 전 백업.** `/admin/training`을 통한 모든 적용·제거·초기화는 `scripts/co-newbiz/backup.ts`(WAL 체크포인트 + 파일 복사 + 행 수 매니페스트)를 `CO_NEWBIZ_BACKUP_DIR`로 호출한다. 실패하면 `500 backup_failed`로 중단되고 변경되지 않으며, 결과 백업 경로는 `training_scenario_run.backup_ref`에 저장된다.
- **수동 백업.** 서버를 중지하거나 유휴 상태에서 실행한다:
  ```bash
  CO_NEWBIZ_DB_PATH=<training-db> bun scripts/co-newbiz/backup.ts --db-path <training-db> --backup-dir <dir>
  ```
- **자동 롤백.** 실패한 적용·제거·초기화는 SQLite 트랜잭션을 롤백하고 실패 감사 행(`training.scenario.apply_failed` / `remove_failed` / `reset_failed`)을 남긴다. 부분 상태는 커밋되지 않는다.
- **전체 복원(CLI).** 훈련 서버를 먼저 중지한 뒤 실행한다:
  ```bash
  bun scripts/co-newbiz/restore.ts <backup-file> --db-path <training-db>
  ```
  복원은 일치하는 `.manifest.json`을 요구하고 라이브 WAL을 체크포인트한 뒤 백업을 데이터베이스에 복사하고 모든 표의 행 수를 매니페스트와 대조 검증한다. 불일치 시 크게 실패한다. 서버가 데이터베이스를 열고 있는 동안 관리자 콘솔은 복원 버튼을 제공하지 않는다. 기본 절차는 [`docs/runbooks/backup-restore_ko.md`](../runbooks/backup-restore_ko.md) 참조.
- **마이그레이션 롤백.** `0230_training_scenarios.sql`은 추가형이며 `@reversible: true`이고 롤백 SQL이 원장 표 3개를 삭제한다. `0232_training_learners_cap20.sql`은 행·인덱스·FK를 보존하며 `learners` CHECK를 1~20으로 확장하도록 `training_scenario_run`을 재구축하고, 가드가 붙은 롤백은 `learners > 8`인 행이 없을 때만 1~8 CHECK를 복원한다. 두 마이그레이션 모두 공식 롤백은 마이그레이션 이전 백업 복원이다(ADR-0014).
- **잔존 이력 대 깨끗한 상태.** 제거는 감사·이력을 위해 불변 행과 해지된 접근 행을 의도적으로 보존한다. 원장·감사·불변 행을 수동 삭제하지 않는다. 잔존 이력까지 버리려면 적용 전 백업을 복원하거나 전용 훈련 데이터베이스를 새로 만든다.

## 7. 업데이트, 마이그레이션, 유지보수 창

1. 유지보수 창을 공지하고 강사·학습자의 적용·쓰기를 멈춘다.
2. 훈련 데이터베이스의 수동 백업을 만들고 백업 매니페스트를 확인한다.
3. 프로젝트 관례에 따라 애플리케이션 코드와 의존성을 업데이트한다. 훈련 환경을 공유 개발·운영 자격 증명과 분리한 상태로 유지한다.
4. 같은 훈련 환경으로 훈련 서버를 재시작한다. 기본 `CO_NEWBIZ_BOOTSTRAP_MIGRATIONS=auto`에서는 부팅 시 대기 중인 마이그레이션이 적용된다. 서버를 중지한 상태에서 `bun db/migrate.ts --db-path <training-db>`를 직접 실행할 수도 있다.
5. `/api/health`가 200을 반환하는지, `/admin/training`이 트레이닝 프로필을 표시하는지, `PRAGMA foreign_key_check`가 비어 있는지, 기존 실행 행이 온전한지 확인한다.
6. 테이블 재구축 마이그레이션(`0232` 등) 후에는 `training_scenario_run`, `training_scenario_owned_row`, `training_scenario_account`의 행 수가 마이그레이션 전과 같은지, `sqlite_master`에 기대 인덱스가 있는지 확인한다.

## 8. 모니터링, 문제 해결, 사고 대응

| 증상 / 코드 | 원인 | 조치 |
|---|---|---|
| 버튼 비활성; `403 training_profile_required` | 서버가 `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`으로 시작되지 않았거나 데이터베이스 경로가 잘못됨 | 실행 환경에 훈련 프로필과 전용 DB 경로를 export하고 서버를 재시작한다. |
| `409 scenario_already_active` | 시나리오에 이미 활성 실행이 있음 | 먼저 활성 실행을 초기화하거나 제거한다(시나리오 ID당 활성 실행 1개). |
| `409 plan_stale` | 계획 계산 후 데이터베이스나 요청이 바뀜 | 계획을 다시 계산하고 새 계획 해시로 적용한다. |
| `403 reauth_failed` / `429 reauth_rate_limited` | 현재 관리자 비밀번호 오류; 관리자당 15분에 5회 실패 | 현재 비밀번호를 다시 입력하거나 창이 지나기를 기다린다; `training.reauth_failed` 감사 행을 확인한다. |
| `400 confirmation_mismatch` / `plan_hash_required` / `invalid_request` / `invalid_learners` | 확인 ID 불일치, 계획 해시 누락, 잘못된 요청, learners가 1~20 범위 밖 | 정확한 시나리오 ID를 입력하고 먼저 계획을 계산하며 `learners`는 1~20(쇼케이스는 1 고정)을 보낸다. |
| `404 scenario_not_found` / `run_not_found` | 알 수 없는 시나리오·실행 ID | 카탈로그 ID(`bf-s1-s12`, `gf-s1-s12`, `bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`)를 사용한다. |
| `400 locale_not_registered` | 요청 로케일에 활성 `md_locale` 행이 없음 | 등록된 활성 로케일(예: `ko`, `en`)을 사용한다; `/admin/training`의 로케일 상태를 확인한다. |
| `409 account_collision` | 계획된 `trn-...`·픽스처 ID가 비훈련 계정으로 존재 | `/admin/users`를 확인하고 실제 계정을 덮어쓰거나 이름을 바꾸지 않는다. 새 전용 훈련 DB를 쓰거나 절차 밖에서 충돌을 해소한다. |
| `422 verification_failed` | 트랜잭션 내 시드 후 검증 실패; 모든 변경 롤백됨 | 응답의 문제 목록과 `training.scenario.apply_failed` 감사 행을 읽고 환경·데이터를 고친 뒤 다시 시도한다. |
| `500 backup_failed` | 백업 디렉터리에 쓸 수 없거나 데이터베이스 경로가 없음 | `CO_NEWBIZ_BACKUP_DIR`·경로 권한을 고친다; 변경은 없었다. |
| `500 apply_failed` / `remove_failed` / `reset_failed` | 예기치 않은 트랜잭션 오류; 롤백됨 | 실패 감사 행과 서버 로그(오류 코드만, 비밀 정보 없음)를 확인한다. |
| 제거 후 데이터가 남음 | 불변·접근 행이 이력으로 잔존하고 KPI에서 제외됨 | 정상이다. 이력까지 완전히 버리려면 적용 전 백업을 복원하거나 전용 훈련 DB를 새로 만든다. |
| 로그의 `training_profile_skipped` / `training_blocked` | 예상된 훈련 프로필 억제: 틱·작업은 부작용 없이 건너뛰고 외부 연동은 네트워크 호출 전에 거부 | 조치 불필요. 실제 작업·연동을 실행하려면 표준 프로필 인스턴스를 사용한다. |
| 예기치 않은 외부 수집·알림 활동 | 런타임 가드가 `training_profile_skipped` / `training_blocked`를 반환했어야 하므로 간접 저수준 경로나 프로필 설정 오류 가능 | 훈련 서버를 즉시 중지하고 시작 프로필, 시작 경고·로그, 외부 키 명시 공백, `/admin/schedule` 작업 비활성, OS 틱 미등록을 확인한다; 필요하면 전용 훈련 DB를 새로 만든다. |
| 훈련 관리자가 `/deals`·업무 화면을 열 수 없음 | 관리자는 설계상 업무 경로에서 차단됨(ADR-0146) | 업무 실습은 학습자 페르소나 계정을 쓰고 `trn-{scenario}-admin`은 관리자 콘솔 실습에만 쓴다. |
| `/admin/users`에서 `409 training_account_disable_only` / `400 training_account_role_fixed` | 훈련 소유 계정에 삭제·역할 변경 시도 | 계정을 비활성화한다; 역할은 시나리오 페르소나로 고정된다. |

**운영 점검.** 활성 훈련 세션 중에는 상태를 확인하고 `/admin/training` 이력에서 실패한 적용·제거가 없는지 살피며, 백업 디렉터리가 쓰기 가능하고 여유 공간이 있는지 확인한다. 예기치 않은 외부 활동이 있으면 훈련 인스턴스를 노출된 것으로 간주하고 중지한 뒤 전용 데이터베이스를 새로 만든다.

## 9. 세션 종료와 재프로비저닝

- 필요에 따라 활성 시나리오 실행을 제거하거나 초기화한다; 적용 후 학습자 수정이 제거로 정리되리라 기대하지 않는다(소유 트리거는 적용 커밋 후 제거되므로 적용 후 학습자 쓰기는 원장 밖이다). 쇼케이스 데이터는 읽기 전용으로 다루고 세션 사이에 초기화·복원한다.
- 내려받은 모든 자격 증명과 임시 CSV 파일을 삭제한다. 초기 `admin` 비밀번호 파일이 노출되었으면 부트스트랩 `admin` 비밀번호를 회전하거나 재설정한다; 초기 비밀번호 파일을 남겨 두지 않는다.
- 백업(`CO_NEWBIZ_BACKUP_DIR`)의 접근을 제한한다; 훈련 데이터와 계정 메타데이터(비밀번호 해시만, 평문 비밀번호는 저장되지 않음)를 담는다.
- 완전히 깨끗한 수업을 위해서는 적용 전 백업을 복원하거나 새 경로에 전용 훈련 데이터베이스를 새로 만들고 `CO_NEWBIZ_DB_PATH`를 갱신한다; 훈련용으로 공유 데이터베이스를 정리하지 않는다.

## 10. 관련 문서

- [훈련 환경 런북](../runbooks/training-environment_ko.md) · 영문 대응 문서 `docs/runbooks/training-environment.md`
- [훈련 설정 안내](../training/ko/setup.md) · [강사 가이드라인](../training/ko/guidelines.md) · [훈련 문서 색인](../training/ko/README.md)
- [브라운필드 시나리오](../training/ko/scenarios/brownfield.md) · [그린필드 시나리오](../training/ko/scenarios/greenfield.md)
- [관리자 매뉴얼](admin-manual_ko.md) · [운영 매뉴얼](operations-manual_ko.md)
- [훈련 환경 설정·명령 안내](../training/ko/setup.md) 및 기준 설계: [`docs/designs/2026-12-19-training-demo-scenarios-design.md`](../designs/2026-12-19-training-demo-scenarios-design.md), [ADR-0238](../adr/0238-training-demo-scenarios-and-training-profile.md)
- 마이그레이션 파일: `db/migrations/0230_training_scenarios.sql`, `db/migrations/0232_training_learners_cap20.sql`
