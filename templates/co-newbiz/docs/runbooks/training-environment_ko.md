---
lang: ko
lang_reason: source-material
counterpart: training-environment.md
---

# 런북 — 훈련 환경(전용 훈련 프로필)

**Owner**: platform-lead, release-engineer, sre
**Design of record**: ADR-0238(훈련 데모 시나리오와 훈련 프로필), `docs/designs/2026-12-19-training-demo-scenarios-design.md`, `docs/training/README.md`
**Status**: 구현됨 — 전용 훈련 프로필 가드, `/admin/training`, 쇼케이스 시나리오 `bf-s1-s12`·`gf-s1-s12`(적용·제거·초기화, 소유 원장, KPI 제외, 훈련 계정, 실행 범위 엔티티 ID `trn-<track>-r<seq>[-l<nn>]-<local>`), 연습 체크포인트 7개(`learners` 1~20, 학습자별 딜 복사본), 두 트랙의 열 가지 예외 모듈 카탈로그와 IC 위원회 세션, ko/en/ja 시나리오 서술의 `localized_content` 시드, 훈련 프로필의 스케줄 작업·외부 연동 자동 차단(`training_profile_skipped` / `training_blocked`), 캡처 매개변수화, `/wiki/training/<locale>/...` 문서 투영, 그리고 서버 측 훈련 토큰 리졸버가 있는 훈련 전용 일반 위키 페이지 `95-training-getting-started` … `99-training-setup`이 구현되었습니다. **일부 간접 저수준 표면은 보호되지 않으므로 수동 격리를 심층 방어로 계속 권장합니다.**

## 1. 범위와 지원 토폴로지

지원하는 유일한 훈련 구성은 **자체 SQLite 데이터베이스를 쓰는 전용 훈련 인스턴스**입니다. 공유 개발·스테이징·운영 데이터베이스에 훈련 시나리오를 적용하지 않습니다.

| 항목 | 필수 값 | 비고 |
|---|---|---|
| `CO_NEWBIZ_DEPLOYMENT_PROFILE` | `training` | 프로세스 환경에서 읽습니다(저장소 루트 `.env` 로더는 이 키를 불러오지 않음). 다른 값이나 미설정은 `standard`. 변경 후 재시작합니다. |
| `CO_NEWBIZ_DB_PATH` | 전용 파일, 권장 `db/data/co-newbiz-training.sqlite` | 공유·라이브 데이터베이스를 쓰지 않습니다. 실행 환경에 명시적으로 설정합니다. |
| 포트 | 권장 `7750` | `7748`/`7749` 사용 금지; 훈련 인스턴스를 별도 호스트·포트에 둡니다. |
| `CO_NEWBIZ_BACKUP_DIR` | 쓰기 가능한 훈련 백업 디렉터리, 기본값 `db/backups` | 작업 전 백업을 쓰는 곳입니다. 프로세스 환경에 설정합니다. |
| 외부 연동 키 | 명시적으로 공백(권장) | 훈련 프로필에서는 외부 연동 클라이언트가 `training_blocked`로 자동 차단(fail closed)됩니다. 공백 값은 심층 방어이며 저장소 루트 `.env` 로더가 미설정 키를 채우는 것도 막습니다. |
| 스케줄 작업 / OS 틱 | 비활성 또는 미등록(권장) | 훈련 프로필에서 스케줄러 틱과 작업 실행은 부작용 없이 `training_profile_skipped`를 반환합니다. 그래도 훈련 호스트에 OS 스케줄러 틱을 등록하지 않고 시드된 `schedule_job` 행은 `/admin/schedule`에서 비활성화하는 것을 심층 방어로 유지합니다. |

**애플리케이션이 강제하는 가드:** 훈련 적용·제거·초기화는 `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`을 요구하며, 표준·운영 프로필은 `system_mode`나 DB 경로와 무관하게 `403 training_profile_required`로 거부됩니다. 훈련 프로필에서 `system_mode`는 훈련 작업에 대해 무시되며 프로젝트·기회 DELETE 차단만 계속 지배합니다. 모든 `/api/admin/training/**` 경로는 관리자 전용(`authenticate` + `requireAdmin`)이며 MCP로 노출되지 않고, `Cache-Control: no-store`를 반환하며, 적용·제거·초기화에 현재 관리자 비밀번호를 요구하고(관리자당 15분에 5회 실패, 인메모리, 실패는 `training.reauth_failed` 감사), 적용 시 입력한 시나리오 ID 확인과 계획 해시를 요구합니다. 공유 개발 환경 적용 경로나 시스템 설정 토글은 없습니다.

## 2. 전용 훈련 인스턴스 설정

1. **별도 데이터베이스 경로와 백업 디렉터리를 고릅니다**(예: `db/data/co-newbiz-training.sqlite`, `db/backups/training`). 공유 데이터베이스를 `CO_NEWBIZ_DB_PATH`로 가리키지 않습니다.
2. **실행 셸에서 훈련 환경을 export합니다**(명시적 공백은 허용 목록의 미설정 키만 채우는 저장소 루트 `.env` 로더에 대한 심층 방어이며, 런타임 가드도 자동 차단합니다):

   ```bash
   export CO_NEWBIZ_DEPLOYMENT_PROFILE=training
   export CO_NEWBIZ_DB_PATH="$PWD/db/data/co-newbiz-training.sqlite"
   export CO_NEWBIZ_BACKUP_DIR="$PWD/db/backups/training"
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
   # Also blank every NOTIFY_* transport variable in the shell.
   ```

3. **별도 포트에서 앱을 시작합니다**(Bun 런타임; `bun install` 후 `app/web-next`에서):

   ```bash
   BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next dev -H 127.0.0.1 -p 7750
   ```

   전용 훈련 호스트에서 운영 빌드를 쓸 때는 `app/web-next`에서 `bun run build` 후 같은 환경으로 `BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs" bun --bun next start -p 7750`으로 시작합니다.
4. **새 데이터베이스로 첫 부팅**하면 마이그레이션을 적용(`0230_training_scenarios.sql`은 추가형이며 `@reversible: true`; `0232_training_learners_cap20.sql`은 연습 `learners` CHECK를 1~20으로 확장)하고 초기 `admin` 계정을 만듭니다. 무작위 비밀번호는 확인된 데이터베이스 파일 옆의 `0600` 파일에 한 번만 기록됩니다(로그에는 남지 않음). 첫 로그인에서 비밀번호 변경이 강제됩니다. 실제 운영 자격 증명을 재사용하지 않습니다.
5. **프로필 확인:** 관리자로 `/admin/training`을 엽니다. 프로필 배지가 "트레이닝 프로필"("표준 프로필" 아님)이어야 하고 시나리오 카드에 `bf-s1-s12`와 `gf-s1-s12`가 나와야 합니다. 표준 프로필에서는 경고 배너가 보이고 변경 버튼이 비활성화됩니다.

## 3. 런타임 차단과 심층 방어 격리 점검표

훈련 프로필의 자동 차단은 **구현되어 있습니다**: 훈련 프로필에서 스케줄러 틱(`schedule-tick.ts`)과 작업 실행(`run-job.ts`, `job-worker.ts`)은 heartbeat·점유·`job_run` 쓰기·잠금·핸들러 부작용 없이 `training_profile_skipped`를 반환하고 종료 코드 0으로 끝나며, 외부 연동 클라이언트(LLM 제공자 호출, OTel 스팬 내보내기, 웹 리서치/검색/가져오기, DART, 공공데이터 수집기, 알림 이메일·웹훅)는 네트워크 호출 전에 `training_blocked`로 자동 차단(fail closed)됩니다. 시작 시 설정된 외부 연동 환경 변수 이름만(값은 절대 아님) 경고 로그에 나옵니다. 우회 호출 같은 일부 간접 저수준 표면(직접 작업 핸들러 호출, 레거시 `watch-run.ts`, 저수준 기본값)은 보호되지 않으므로 수동 격리를 심층 방어로 계속 권장합니다. 모든 훈련 세션 전에 다음을 수행하고 적용 후 다시 확인합니다.

- [ ] 실행 프로세스 환경에 `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`, 전용 훈련 DB를 가리키는 `CO_NEWBIZ_DB_PATH`, 훈련 백업 디렉터리를 가리키는 `CO_NEWBIZ_BACKUP_DIR`이 설정되어 있다.
- [ ] 모든 외부 연동 변수가 실행 환경에서 명시적으로 공백으로 export되어 있다(심층 방어): LLM provider/key/model, DART, Tavily/웹 검색(`TAVILY_API_KEY`, `BRAVE_SEARCH_API_KEY`, `SERPER_API_KEY`, `WEB_SEARCH_DDG_ENABLED=false`, `WEB_SEARCH_PLAYWRIGHT_ENABLED=false`), ECOS, KRX, KOSIS, LAW_API_OC, DATA_GO_KR, 모든 `NOTIFY_*` 전송 키. 명시적 공백 값이 저장소 루트 `.env` 값을 덮어쓴다.
- [ ] 훈련 호스트에 OS 스케줄러 틱이 **등록되지 않았다**. 훈련 DB에 `schedule_job` 행이 있으면 `/admin/schedule`에서 비활성화하고 이력에 최근 실행이 없는지 확인한다.
- [ ] `CO_NEWBIZ_KOFIA_COLLECT`이 `on`이 아니며 훈련 인스턴스에 연결된 OAuth 클라이언트가 등록되지 않았다.
- [ ] 시작 로그에 설정된 연동 환경 변수에 대한 훈련 프로필 경고가 없는지 확인한다. 적용 후 `job_run` 활동, 외부 알림 전달 행, 대기 중인 `localization.drain` / `localize_artifact` 작업이 생성되지 않았는지 확인한다.
- [ ] 훈련 인스턴스가 자체 포트(권장 `7750`)를 쓰며 평소 개발·운영 앱으로 접근되지 않는다.

이 가드와 점검표에도 외부 활동이 발생하면 훈련 서버를 즉시 중지하고 인스턴스를 노출된 것으로 간주하며 전용 훈련 데이터베이스를 새로 만듭니다.

## 4. 관리자 콘솔 작업 흐름(`/admin/training`)

1. **카드 검토.** 각 시나리오 카드는 제목, 트랙, 모드, 버전, 상태(`활성`/`제거됨`/`적용된 적 없음`), 카탈로그 최신화 표지, 로케일 등록(현재 `ko`/`en` 등록, `ja` 예정), 활성·최근 실행 정보, 건수, 잔존 건수, 백업 참조, 활성 계정을 보여 줍니다.
2. **계획 미리보기.** 시나리오 카드(`bf-s1-s12`, `gf-s1-s12` 또는 연습 체크포인트)에서 **계획 미리보기**를 누르고 적용 로케일과 `learners`(쇼케이스는 비활성화·1 고정)를 고른 뒤 **계획 계산**을 누릅니다. 읽기 전용 계획은 차단 요인(`training_profile_required`, `locale_not_registered`, `scenario_already_active`, `account_collision`, 잘못된 learners), 경고, 계획 계정과 작업(`생성`/`비밀번호 초기화`/`시스템 픽스처 재사용`/`충돌`), 다음 실행 순번, 이전 실행이 있을 때의 행 수를 보여 줍니다(첫 적용에는 없음). `localized_rows`는 시나리오의 모델 서술 필드에 대한 ko/en/ja 현지화 행 예상 수를 보여 줍니다.
3. **적용.** 시나리오 ID를 정확히 입력하고 현재 관리자 비밀번호를 입력합니다. 적용은 계획 해시를 보냅니다. 그 사이 DB·요청이 바뀌면 `409 plan_stale`이므로 계획을 다시 계산합니다. 성공 응답은 no-store이며 일회용 자격 증명 대화상자를 엽니다.
4. **초기화 또는 제거.** 활성 카드에서 **초기화**(한 트랜잭션으로 제거+적용, 백업 하나, `replaces_run_id`가 있는 새 실행) 또는 **제거**(가변 소유 행 삭제, 불변·해지 행 잔존, 이미 제거된 경우 멱등 무동작)를 누릅니다. 둘 다 정확한 시나리오 ID와 현재 관리자 비밀번호가 필요합니다. 제거는 삭제·잔존·해지 건수, 비활성 계정, 부여·멤버십 해지, FK 위반, 백업 참조가 담긴 요약 대화상자를 열어 두고, 초기화는 새 자격 증명 대화상자를 열며 이전 훈련 관리자 비밀번호가 무효임을 알립니다.
5. **이력과 계정.** 이력 패널은 최근 실행과 활성 계정 요약을 보여 줍니다. 계정 작업은 `/admin/users`를 재사용합니다: `reset_password`, `disable`, `enable`은 정상 동작하고, 훈련 소유 계정의 `delete`는 `409 training_account_disable_only`, `set_role`은 `400 training_account_role_fixed`입니다. 원장 표, 감사 행, 불변 관문 행을 편집하지 않습니다.

## 5. 훈련 계정과 자격 증명 처리

쇼케이스 시나리오를 적용하면 계정 10개가 만들어집니다: 학습자 페르소나 5개(`trn-{scenario_id}-lead|analyst|viewer|entity-reviewer|group-reviewer`), 훈련 관리자 1개(`trn-{scenario_id}-admin`), 비활성·로그인 불가 시스템 픽스처로 기록된 기존 시드 픽스처 4개(`demo-seed`, `demo-entity-reviewer`, `demo-group-reviewer`, `demo-admin`). 일회용 자격 증명은 학습자·관리자 6개 계정에만 발급되며 쇼케이스 `learners`는 1로 고정됩니다. 연습 시나리오를 `learners` N으로 적용하면 번호 페르소나(`-01`..`-NN`)로 학습자·관리자 계정 `5 × N + 1`개가 만들어지고 학습자별 독립 딜 복사본(`{idPrefix}-l<nn>-...`)이 시드됩니다. 각 학습자 페르소나는 자기 복사본의 멤버만 되므로 교차 학습자 접근이 없습니다. 코호트는 제외되었습니다.

- 학습자·훈련 관리자 계정은 `must_change_password = 1`, 적용 로케일의 `preferred_locale`, CSPRNG 임시 비밀번호로 활성 상태가 되며 자격 증명 대화상자에서 한 번만 반환됩니다(전체 복사 / 클라이언트 측 CSV 다운로드). 대화상자를 닫으면 폐기되고 평문은 로그·감사·원장·브라우저 영구 저장소에 저장되지 않습니다.
- 자격 증명은 승인된 안전한 채널로만 배포하고 티켓·채팅 로그·저장소 파일·화면 캡처에 붙여넣지 않습니다. 세션 종료 시 CSV를 회수하거나 삭제합니다.
- 분실 시: 비활성이면 활성화한 뒤 `/admin/users`의 `reset_password`를 쓰거나 시나리오 **초기화**로 6개 계정의 새 세트를 발급하고 `trn-{scenario_id}-admin`을 회전합니다(이전 관리자 비밀번호 무효).
- 관리자 분리(ADR-0146): `trn-{scenario_id}-admin`은 관리자 콘솔 실습 전용이며 업무 화면을 열 수 없습니다. 학습자 페르소나가 업무 화면을 쓰며 실제 운영 계정을 훈련 페르소나로 쓰지 않습니다.
- 제거는 활성 사람 역할 부여와 멤버십을 먼저 해지(`revoked_retained`)하고 세션·API 토큰·OAuth 코드·공유 링크를 해지한 뒤 계정을 비활성화합니다(하드 삭제 없음, 이력 잔존). 재적용·초기화는 계정을 재활성화하고 비밀번호를 초기화하며 빠진 부여·멤버십을 다시 발급합니다.

## 6. 백업, 복원, 롤백

- **자동 작업 전 백업:** `/admin/training`의 모든 적용·제거·초기화는 변경 전에 `scripts/co-newbiz/backup.ts`(WAL 체크포인트 + 복사 + 행 수 매니페스트)를 `CO_NEWBIZ_BACKUP_DIR`로 호출합니다. 실패하면 `500 backup_failed`로 변경 없이 중단됩니다. 파일 경로는 `training_scenario_run.backup_ref`에 저장되고 카드와 자격 증명 대화상자에 표시됩니다.
- **수동 백업:** `CO_NEWBIZ_DB_PATH=<training-db> bun scripts/co-newbiz/backup.ts --db-path <training-db> --backup-dir <dir>`.
- **자동 롤백:** 실패한 적용·제거·초기화는 SQLite 트랜잭션을 롤백합니다. 부분 상태가 커밋되지 않으며 실패 감사 행(`training.scenario.apply_failed` / `remove_failed` / `reset_failed`)이 추가됩니다.
- **전체 복원(CLI):** 훈련 서버를 먼저 중지한 뒤 `bun scripts/co-newbiz/restore.ts <backup-file> --db-path <training-db>`를 실행합니다. 같은 이름의 `.manifest.json`이 필요하며, 복원은 라이브 WAL을 체크포인트해 백업 이후 프레임을 무력화하고 백업을 데이터베이스 위에 복사한 뒤 모든 표의 행 수를 매니페스트와 대조 검증하여 불일치 시 크게 실패합니다. 관리자 콘솔은 서버가 DB를 열고 있는 동안 복원 버튼을 제공하지 않습니다. 기본 절차는 `docs/runbooks/backup-restore.md`.
- **마이그레이션 0230 롤백:** `0230_training_scenarios.sql`은 `@reversible: true`이며 롤백 SQL은 `training_scenario_account`, `training_scenario_owned_row`, `training_scenario_run`을 삭제합니다(인덱스와 트리거도 함께). 공식 롤백은 마이그레이션 이전 백업 복원입니다(ADR-0014). 원장·실행 행은 훈련 감사 기록으로 무기한 보존되며 보존 제외입니다.
- **마이그레이션 0232 롤백:** `0232_training_learners_cap20.sql`은 `training_scenario_run`을 재구축해 `learners` CHECK를 1~8에서 1~20으로 확장하며 모든 행·인덱스·외래 키를 보존합니다. 가드가 붙은 롤백은 `learners > 8`인 행이 없을 때만 1~8 CHECK를 복원하며, 그렇지 않으면 마이그레이션 이전 백업을 복원합니다(ADR-0014).
- **잔존 이력:** 제거는 보호된 불변 표(감사, 관문 결정·스냅샷, waiver, 조건, 아카이브 등)와 FK 부모를 `immutable_retained`, 접근 행을 `revoked_retained`로 남기며 이 행들은 gate-integrity KPI에서 제외됩니다. 고정 ID 재적용·초기화는 이전 제거 실행의 잔존 원장 행을 복사하고 톰스톤 처리된 프로젝트를 복원합니다. 잔존 이력을 완전히 버리려면 적용 전 백업을 복원하거나 전용 훈련 데이터베이스를 새로 만듭니다 — 원장·감사·불변 행을 수동 삭제하지 않습니다.

## 7. 문제 해결

| 증상 / 코드 | 원인 | 조치 |
|---|---|---|
| 버튼 비활성; `403 training_profile_required` | 훈련 프로필로 실행 중이 아니거나 시작 시 환경 변수 미설정 | 실행 환경에 `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`을 export하고 훈련 DB를 가리키게 한 뒤 재시작합니다. `system_mode`로 훈련 작업을 켤 수 없습니다. |
| `409 scenario_already_active` | 이미 활성 실행이 있음 | 먼저 제거하거나 초기화합니다(시나리오 ID당 활성 실행 하나). |
| `409 plan_stale` | 계획 후 DB·요청이 바뀜 | 계획을 다시 계산하고 새 해시로 적용합니다. |
| `403 reauth_failed` / `429 reauth_rate_limited` | 현재 관리자 비밀번호 오류; 15분에 5회 실패(인메모리) | 현재 비밀번호를 다시 입력하거나 창이 지나기를 기다리거나 다른 관리자로 수행합니다. `training.reauth_failed` 감사를 확인합니다. |
| `400 confirmation_mismatch` / `plan_hash_required` / `invalid_request` / `invalid_learners` | 입력 ID 불일치, 계획 해시 누락, 잘못된 본문·learners | 시나리오 ID를 정확히 입력하고 먼저 계획을 계산하며 learners는 1~20(쇼케이스 1)로 보냅니다. |
| `404 scenario_not_found` / `run_not_found` | 알 수 없는 시나리오·실행 ID | 카탈로그: `bf-s1-s12`, `gf-s1-s12`, 연습 ID `bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`. |
| `400 locale_not_registered` | 요청 로케일이 `md_locale`에 없음 | `ko` 또는 `en`을 쓰고, `ja`는 예정된 다국어 레지스트리·`md_locale` 행이 필요합니다. |
| `409 account_collision` | 계획된 `trn-...`·픽스처 ID가 비훈련 계정으로 존재 | `/admin/users`를 확인하고 실제 계정을 덮어쓰지 않습니다. 새 훈련 DB를 쓰거나 절차 밖에서 충돌을 해소합니다. |
| `409 run_not_active` | 시나리오·실행에 활성 실행 없음 | 카드·이력을 확인합니다. 이미 제거된 실행의 제거는 무동작입니다. |
| `422 verification_failed` | 트랜잭션 내 검증 실패, 롤백됨 | 문제 목록과 `training.scenario.apply_failed` 감사 행을 읽고 고친 뒤 다시 시도합니다. |
| `500 backup_failed` | 백업 디렉터리 쓰기 불가 또는 DB 경로 없음 | `CO_NEWBIZ_BACKUP_DIR`·경로 권한을 고칩니다. 변경은 없었습니다. |
| `500 apply_failed` / `remove_failed` / `reset_failed` | 예기치 않은 트랜잭션 오류, 롤백됨 | 실패 감사 행과 서버 로그(오류 코드만)를 확인합니다. |
| 자격 증명 분실 | 비밀번호는 한 번만 표시되고 평문 저장 없음 | `/admin/users`의 `reset_password`(비활성이면 먼저 활성화) 또는 시나리오 초기화. |
| 관리자가 업무 화면을 열 수 없음 | ADR-0146으로 관리자 업무 경로 차단 | 업무 화면은 학습자 페르소나, 훈련 관리자는 관리자 콘솔 전용. |
| 제거 후 데이터가 남음 | 불변·접근 행이 이력으로 남고 KPI에서 제외 | 정상입니다. 버리려면 적용 전 백업 복원 또는 훈련 DB 재생성. |
| 예기치 않은 외부 활동 | 런타임 가드는 `training_profile_skipped` / `training_blocked`를 반환해야 하므로 보호되지 않은 간접 저수준 표면이나 프로필 설정 오류가 원인일 수 있음 | 서버 중지; 시작 시 `CO_NEWBIZ_DEPLOYMENT_PROFILE=training` 확인, 시작 경고와 로그 점검, 외부 환경 명시 공백·작업 비활성·OS 틱 없음 확인; 필요 시 훈련 DB 재생성. |
| `409 training_account_disable_only` / `400 training_account_role_fixed` | 훈련 소유 계정에 삭제·역할 변경 시도 | 계정을 비활성화하세요. 역할은 페르소나로 고정됩니다. |

## 8. 현재 한계와 공백

- **연습 범위:** 쇼케이스 `bf-s1-s12`·`gf-s1-s12`(`learners` 1 고정, 공유 읽기 전용 딜 하나)와 연습 체크포인트 7개(`bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`)가 `learners` 1~20, 학습자별 딜 복사본(`{idPrefix}-l<nn>-...`), 한정된 멤버십으로 제공됩니다. 코호트는 제외되었고 학습자 수를 줄여 재적용하면 빠진 복사본의 잔존 불변 이력은 비활성·톰스톤 상태로 남습니다.
- **현지화:** 시나리오 서술은 ko 원본 미러와 작성된 en·ja `human_edited` 행으로 `localized_content`에 시드되며(기계 계약 동등성 검증, 런타임 LLM 번역 없음), UI 카탈로그와 위키 트리는 `ko`·`en`·`ja`를 지원합니다(모두 활성, 단계 번역은 요청 기반).
- **훈련 프로필 차단 구현됨, 간접 표면 잔존:** 스케줄러 틱과 작업 실행은 부작용 전에 `training_profile_skipped`를 반환하고, 외부 연동 클라이언트(LLM, OTel, 웹 리서치/검색/가져오기, DART, 공공데이터 수집기, 알림 이메일·웹훅)는 `training_blocked`로 자동 차단(fail closed)되며, 시작 시 설정된 연동 환경 변수 이름만 경고합니다. 직접 작업 핸들러 호출, 레거시 `watch-run.ts`, 저수준 기본값 같은 일부 간접 저수준 표면은 보호되지 않으므로 3절의 명시적 공백 키 등 수동 격리를 심층 방어로 계속 권장합니다.
- **시드 출처:** 원장 소유권과 gate-integrity KPI 제외가 구현되었고, 시드 감사는 적용 관리자와 `<run_id>:` 대상 접두사를 쓰는 `training.seed.<원본>`으로 귀속됩니다. Seeded 배지는 관문·위원회·waiver·DD 화면에 연결되었습니다.
- **위키와 투영:** `docs/training/**`는 `/wiki/training/<locale>/...`에 투영되며, 훈련 전용 일반 위키 페이지 `95-training-getting-started` … `99-training-setup`이 ko/en/ja에 있고 서버 측 훈련 토큰 리졸버가 활성 실행의 링크와 미적용 시 글자·안내 문구를 처리합니다.
- **실행 범위 ID:** 적용·초기화마다 새 실행 범위 네임스페이스(`trn-<track>-r<seq>[-l<nn>]-<local>`)를 할당하며 이전 실행의 행과 불변 이력은 그대로 남습니다.
- **예외·위원회 범위:** 두 쇼케이스 트랙 모두 보조 안건에 열 가지 예외 경로를 시드하고(`bf-exceptions` / `gf-exceptions`), 진출방식 위원회(브라운필드는 대상 롱리스트·숏리스트 포함)와 프로젝트 `entity-ic-committee`·`group-ic-committee` 세션을 만듭니다.
- **캡처 파이프라인:** `manual-capture.ts` + `capture-training.ts`가 `--scenario`, `--locale ko|en|ja`, `--only`, `--out-dir`, `--manifest`, `--metadata-out`, 반복 가능한 `--actor <actor>=<persona>`를 지원합니다. 시나리오 캡처는 훈련 엔진을 통해 시드되고 시나리오 페르소나 계정(기본 `analyst`→`lead`, `admin`→훈련 관리자, `password-change`→`lead`)으로 로그인하며 항목별 `locales`와 매니페스트 수준 `locales.<locale>.captures` 메타데이터를 해석합니다. 기존 기본값은 유지됩니다. 훈련 캡처 매니페스트는 `training/captures/`에 있으며(`bf-practice-s4`, `gf-practice-s5`), 기존 `docs/wiki/ko/capture-manifest.json`도 계속 지원됩니다.
- **적용 후 쓰기:** 소유 트리거는 적용 후 제거되므로 이후 학습자 수정은 원장 밖이며 제거로 삭제되지 않습니다. 쇼케이스 데이터는 읽기 전용으로 다루고 세션 사이에 초기화·복원합니다.
- **후속 설계 표면:** 5개 평면 훈련 경로, `/admin/training` 개요·이력 엔드포인트, Seeded 배지, 캡처 파이프라인, 훈련 위키·토큰 리졸버가 구현되었습니다.

## 9. 관련 문서

- `docs/training/README.md`와 `docs/training/{ko,en,ja}/` — 설정, 강사 가이드라인, 트랙 시나리오 안내서.
- `app/web-next/lib/training/` — 프로필 가드, 카탈로그, 계획, 계정, 원장, 재실행·제거·초기화 엔진, row-ref 출처 헬퍼.
- `db/migrations/0230_training_scenarios.sql` — 소유 원장 마이그레이션.
- `docs/runbooks/backup-restore.md` — 백업·복원·롤백 규율(ADR-0014/ADR-0015).
- `docs/designs/2026-12-19-training-demo-scenarios-design.md`, `docs/adr/0238-training-demo-scenarios-and-training-profile.md` — 설계와 결정 기록.
- `docs/manuals/admin-manual.md`, `docs/manuals/operations-manual.md`, `docs/manuals/training-instance-manual_ko.md` — 훈련 상호 링크가 있는 역할 매뉴얼.
