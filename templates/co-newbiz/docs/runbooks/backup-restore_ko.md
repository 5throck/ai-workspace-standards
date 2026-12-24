---
lang: ko
lang_reason: source-material
counterpart: backup-restore.md
---

# Runbook — 백업, 복원, 롤백

**Owner**: dba, release-engineer
**Design of record**: ADR-0014 (배포/롤백 규율), ADR-0015 (운영 리듬/SLO), `docs/security/security-baseline.md`
**Status**: Stage 5 Wave 5.9 — 오늘날 실행 가능. 실제 리허설로 검증됨(§4).

## 1. 도구

| 스크립트 | 목적 |
|---|---|
| `bun scripts/co-newbiz/backup.ts [--db-path <path>] [--backup-dir <dir>]` | WAL을 체크포인트(TRUNCATE 모드)하고, 메인 DB 파일을 복사하며, 그 옆에 행 수 매니페스트를 작성합니다. |
| `bun scripts/co-newbiz/restore.ts <backup-file> [--db-path <path>]` | 라이브 DB 위에 백업을 복원하고 모든 테이블의 행 수를 백업의 매니페스트와 대조 검증 — 불일치 시 크게 실패(0이 아닌 종료 코드). |

모든 백업은 두 개의 파일을 생성합니다: `<name>.sqlite.<timestamp>.bak`과 `<name>.sqlite.<timestamp>.bak.manifest.json`. 매니페스트는 복원에 필수입니다 — 매니페스트 없는 백업 파일은 복원할 수 없습니다(ADR-0015: "복원된 적 없는 백업은 검증되지 않은 것" — 이 원칙은 좋은 관행으로 권장되기만 하는 것이 아니라 검증 불가능한 복원의 거부로 시행됨).

## 2. 백업 — 시점

- **모든 마이그레이션 직전** (ADR-0014) — "최근에"가 아니라 "직전"에. 마이그레이션 `0223`(`s1_source_domain`)과 `0224`(`market_external_reference.external_cagr_pct` NULL 허용 테이블 재작성 — 행이 바뀌지 않아도 먼저 백업)도 해당한다.
- **매일** (`docs/governance/ops-cadence.md`의 주기 테이블, Stage 5 자동화 행).
- 라이브 데이터에 의미 있는 영향 반경을 갖는 모든 작업 전 — S1~S12 데모 체인 정리 같은 수동 데이터 정리(운영 매뉴얼 3.5절)도 포함한다. 정리 스크립트는 `--backup-dir`로 자체 `sqlite3 .backup` 스냅샷을 받을 수 있다. 2026-12-15 라이브 정리에는 `db/backups/co-newbiz.sqlite.2026-12-15T10-07-27-977Z.bak`을 썼다.

## 3. 롤백 (마이그레이션) 절차

1. 실행하려는 마이그레이션의 파일 헤더에 `@reversible: true` 태그가 있는지 확인 — `db/migrations/`의 모든 마이그레이션이 이 태그를 가짐(Wave 5.9에서 마이그레이션 0001-0009에 소급 추가; `db-migration-governance`에 따라 모든 신규 마이그레이션에 필수).
2. `bun scripts/co-newbiz/backup.ts` — 이것이 곧 롤백 계획입니다; 이 코드베이스에는 마이그레이션별 DOWN 스크립트가 별도로 없습니다(SQLite + 프로젝트의 forward-only 마이그레이션 러너).
3. 마이그레이션 적용 (`bun scripts/co-newbiz/newbiz.ts db:migrate`).
4. 헬스 체크 실행(API 서버가 시작되고 `/api/health`가 응답하는지 확인, 마이그레이션된 스키마에 대해 `bun test` 통과 확인).
5. **롤백이 필요한 경우**: `bun scripts/co-newbiz/restore.ts <2단계에서 만든 백업>`. 마이그레이션 이전 상태를 복원하고 검증합니다.
6. 되돌릴 수 없는 마이그레이션(`@reversible: false`)은 3단계 이전에 release-engineer + dba 공동 서명 필요 — 기본 검토보다 높은 기준.

### 3.1 마이그레이션 0224 + 외부 CAGR 정리(ADR-0228) — 병합 후 순서

1. **백업**: `bun scripts/co-newbiz/backup.ts --db-path <live.sqlite> --backup-dir <dir>` (Docker: `--backup-dir /backups`).
2. **마이그레이션**: `bun scripts/co-newbiz/newbiz.ts db:migrate`. 0224는 S1 파이프라인이 이 테이블에 동시에 쓰므로 `BEGIN IMMEDIATE … COMMIT` 안에서 테이블을 다시 만듭니다. 실행 중인 S1 분석이 없을 때 적용하는 편이 좋습니다.
3. **확인**: `GET /api/health` 200, `PRAGMA foreign_key_check` 결과 없음, `external_cagr_pct`의 `notnull = 0`, 행 수가 적용 전과 같음.
4. **새 코드 배포**(NULL을 이해하는 저장·조회·화면).
5. **정리 모의 실행**: `bun scripts/co-newbiz/backfill-external-cagr-null.ts --dry-run` 후 건수를 검토합니다.
6. **정리 적용**: `bun scripts/co-newbiz/backfill-external-cagr-null.ts --apply --db-path <live.sqlite> --backup-dir <dir>`. `--apply`(와 `--rollback <manifest> --apply`)는 두 경로를 모두 명시해야 실행되며, Docker에서는 `--backup-dir /backups`가 필요합니다. 스크립트가 자체 백업과 되돌리기 목록을 남깁니다.

## 4. 리허설 로그

**2026-08-20 — Wave 5.9, 첫 실제 리허설** (`deployment-and-release`/`database-operations` 스킬 자체의 규율을 서술에 그치지 않고 실제로 실행):

- **복구 훈련**: 2개 행을 시드한 새로 마이그레이션한 스크래치 DB → 백업 → 라이브 파일 삭제(전체 데이터 손실 시뮬레이션) → 복원 → 행 수와 실제 행 내용 모두 일치 확인. **통과.**
- **롤백 리허설**: 스크래치 DB를 0009까지 마이그레이션 → 백업(마이그레이션-0010 이전 상태) → 마이그레이션 0010(`idx_audit_log_created_at`, 실제로 유용한 인덱스 — 해당 파일 참조) 적용 및 존재 확인 → 0010 이전 백업으로 복원 실행 → 인덱스가 사라지고 `schema_migrations`가 9행으로 돌아온 것 확인. **첫 시도는 실패**(§5 참조); **수정 후 두 번째 시도는 통과.**

## 5. 리허설에서 발견된 결함 (및 리허설 규율이 중요한 이유)

첫 롤백 리허설 시도는 "복원 검증됨"을 보고했지만 마이그레이션의 효과(새 인덱스)가 이후에도 여전히 존재했습니다 — `restore.ts`가 백업의 메인 `.sqlite` 파일을 라이브 경로에 복사했지만 라이브 DB 자체의 `-wal`/`-shm` 사이드카 파일을 그대로 남겨두었습니다. SQLite는 다음 열림 시 남아 있는 WAL 프레임(백업 이후의 마이그레이션-0010 쓰기를 포함)을 재생하여 복원이 되돌리려 했던 바로 그 쓰기를 조용히 다시 적용했습니다 — 행 수 검증조차 통과했는데 검증이 실제로 복사된 파일이 아니라 WAL 재생이 이미 데이터를 다시 추가한 *이후의* DB에 대해 실행되었기 때문입니다.

사이드카 파일을 복원 후에 삭제하는 방식은 피했습니다(테스트 중 Windows 파일 잠금 타이밍 문제도 있었음). 대신 닫기 전에 라이브 연결 자체의 WAL을 제자리에서 체크포인트-절단(`PRAGMA wal_checkpoint(TRUNCATE)`)하고 백업을 그 위에 복사하는 방식으로 수정했습니다. 수정 후 재리허설 — 통과. 이것이 `deployment-and-release` 스킬 파일이 "한 번도 실행된 적 없는 롤백 계획은 검증된 것이 아니라 미증명 상태"라고 말할 때 가리키는 구체적 사례입니다: 이 결함은 코드 리뷰만으로는 발견되지 않았을 것이며 실제 복원 후 검증을 통해서야 드러났습니다.

## 6. 관련 문서

- `db/migrations/0010_audit_log_created_at_index.sql` — 리허설에 사용된 마이그레이션(일회용이 아닌 실제로 유용한 인덱스)
- `tests/unit/backup-restore.test.ts` — 이 동작에 대한 인코딩된 회귀 테스트
- `skills/SKILLS.md`의 `deployment-and-release` 행, `skills/SKILLS.md`의 `database-operations` 행 — 이 runbook이 구현하는 운영 규율
- **첫 훈련 쇼케이스 슬라이스 구현됨** — 전용 훈련 프로필의 훈련 시나리오 적용/제거/초기화는 이제 `scripts/co-newbiz/backup.ts`로 작업 전 백업을 만들고 계획 확인과 비밀번호 재인증을 요구하며 소유 원장을 통해 행을 제거한다. [`docs/runbooks/training-environment_ko.md`](training-environment_ko.md) 참조(ADR-0238, `docs/designs/2026-12-19-training-demo-scenarios-design.md`). 연습 체크포인트, 현지화된 시나리오 콘텐츠·일본어 런타임, 위키 훈련 투영, 훈련 프로필의 작업·연동 전체 차단은 예정이다. 다국어 스키마 마이그레이션/백필은 마이그레이션 백업 규율을 따른다(ADR-0014/ADR-0236, `docs/designs/2026-12-19-multilingual-coverage-design.md`).
