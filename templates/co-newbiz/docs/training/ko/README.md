---
title: "훈련 데모 시나리오 — 한국어 문서 안내"
lang: ko
doc_type: training-index
updated: "2026-12-20"
review_status: draft
---

# 훈련 데모 시나리오 — 한국어 문서 안내

> **현행 구현 안내(2026-12-21)** — 전용 훈련 배포 프로필 가드(`CO_NEWBIZ_DEPLOYMENT_PROFILE=training`), `/admin/training`, 두 **쇼케이스** 시나리오 `bf-s1-s12`·`gf-s1-s12`, 그리고 **연습 체크포인트** 시나리오 7개(`bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`)가 구현되었습니다. 쇼케이스 실행은 `learners`를 1로 고정하고 공유 읽기 전용 쇼케이스 딜 하나를 시드합니다. 연습 실행은 `learners` 1~20로 번호가 붙은 학습자별 계정과 학습자별 독립 딜 복사본(`{idPrefix}-l<nn>-...`, 예: `trn-bf-p4-l01-opportunity`)을 만들며, 멤버십은 각 학습자의 복사본에만 한정됩니다(교차 학습자 접근 없음). 제거·재적용·초기화는 모든 복사본을 정리합니다. 훈련 프로필 차단은 구현되었습니다(스케줄러 틱·작업은 `training_profile_skipped` 반환, 외부 연동은 `training_blocked`로 자동 차단, 시작 시 설정된 연동 환경 변수 이름만 경고). 캡처 파이프라인은 `--scenario`, `--locale`, `--out-dir`, `--manifest`, `--metadata-out`, 반복 가능한 `--actor`를 지원하며, 훈련 엔진을 통해 시나리오를 시드하고 시나리오 페르소나 계정(기본 `analyst`→`lead`, `admin`→훈련 관리자)으로 로그인하며 항목별·매니페스트 수준 `locales` 메타데이터를 적용하고 기존 기본값을 유지합니다. 훈련 캡처 매니페스트는 `training/captures/`에 있습니다. UI 카탈로그는 현재 한국어와 영어만 지원하며(`ja` UI 로케일 비활성) 시나리오 서술은 아직 `localized_content`에 시드되지 않았습니다. 일부 간접 저수준 표면은 보호되지 않으므로 수동 격리를 심층 방어로 계속 권장합니다([setup.md](setup.md) 참조).

## 1. 시나리오 카탈로그

| 시나리오 ID | 트랙 | 모드 | 체크포인트 | 현재 상태 | 트랙 문서 |
|---|---|---|---|---|---|
| `bf-s1-s12` | 브라운필드 | 쇼케이스 | — | 구현됨(v1.0.0, 쇼케이스 전용) | [브라운필드](scenarios/brownfield.md) |
| `gf-s1-s12` | 그린필드 | 쇼케이스 | — | 구현됨(v1.0.0, 쇼케이스 전용) | [그린필드](scenarios/greenfield.md) |
| `bf-practice-s4` | 브라운필드 | 연습 | S4 | 구현됨(학습자별 복사본) | [브라운필드](scenarios/brownfield.md) |
| `bf-practice-s8` | 브라운필드 | 연습 | S8 | 구현됨(학습자별 복사본) | [브라운필드](scenarios/brownfield.md) |
| `bf-practice-s11` | 브라운필드 | 연습 | S11 | 구현됨(학습자별 복사본) | [브라운필드](scenarios/brownfield.md) |
| `gf-practice-s4` | 그린필드 | 연습 | S4 | 구현됨(학습자별 복사본) | [그린필드](scenarios/greenfield.md) |
| `gf-practice-s5` | 그린필드 | 연습 | S5 | 구현됨(학습자별 복사본) | [그린필드](scenarios/greenfield.md) |
| `gf-practice-s8` | 그린필드 | 연습 | S8 | 구현됨(학습자별 복사본) | [그린필드](scenarios/greenfield.md) |
| `gf-practice-s11` | 그린필드 | 연습 | S11 | 구현됨(학습자별 복사본) | [그린필드](scenarios/greenfield.md) |

**구현된 연습 시나리오:** `bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`. 관리자 콘솔에는 쇼케이스 2개와 연습 체크포인트 7개가 모두 표시됩니다.

## 2. 선행 조건

- 전용 훈련 인스턴스와 SQLite 데이터베이스 — 공유·개발·운영 데이터베이스를 쓰지 않습니다. 프로세스 환경 변수에 `CO_NEWBIZ_DEPLOYMENT_PROFILE=training`을 두고 전용 `CO_NEWBIZ_DB_PATH`(권장 `db/data/co-newbiz-training.sqlite`)를 지정합니다.
- 별도 포트(권장 `7750`, `7748`·`7749` 사용 금지).
- 쓰기 가능한 백업 디렉터리를 `CO_NEWBIZ_BACKUP_DIR`로 지정(기본값 `db/backups`).
- 외부 연동 설정은 비우고 스케줄 작업은 비활성 또는 미등록 상태로 둡니다(심층 방어 권장) — 훈련 프로필도 작업·연동을 자동 차단(`training_profile_skipped` / `training_blocked`)하지만 일부 간접 저수준 표면은 보호되지 않습니다.
- 훈련 인스턴스의 관리자 계정(새 훈련 데이터베이스는 첫 부팅 때 데이터베이스 옆 일회용 비밀번호 파일과 함께 초기 `admin` 계정을 만듭니다).

## 3. 문서 구성

| 파일 | 목적 |
|---|---|
| [`setup.md`](setup.md) | 환경 설정, 격리, `/admin/training` 운영, 계정·자격 증명, 백업·복원, 문제 해결, 한계 |
| [`guidelines.md`](guidelines.md) | 강사 가이드라인: 학습 목표, 페르소나 매핑, 일정·시간 배분, 실습, 평가, 초기화, 개인정보·보안, 접근성 |
| [`scenarios/brownfield.md`](scenarios/brownfield.md) | 브라운필드 트랙 안내서: `bf-s1-s12` 시드 상태, 기대 관문, 실습, 매뉴얼·캡처 링크, 구현된 연습 체크포인트 |
| [`scenarios/greenfield.md`](scenarios/greenfield.md) | 그린필드 트랙 안내서: `gf-s1-s12` 시드 상태, 기대 관문, 실습, 매뉴얼·캡처 링크, 구현된 연습 체크포인트 |
| [`../README.md`](../README.md) | 훈련 문서 전체의 영어 진입 색인 |

## 4. SSOT와 문서 책임

- **시나리오 구현(`app/web-next/lib/training/catalog.ts`와 기존 시드)** 이 현재 두 쇼케이스 시나리오(고정 엔티티 ID, 기대 관문, 계정)의 기계 판독 가능한 정의입니다.
- **사용 안내서의 목표는 위키**(`docs/wiki`, `/wiki`에서 렌더링)입니다. 이 문서 묶음은 `scripts/co-newbiz/sync-training-docs-projection.ts`로 `/wiki/training/<locale>/...`에 투영되며, 기존 일반 위키는 한국어 전용이고 훈련 전용 위키 페이지는 향후 단계입니다.
- **`setup.md`** 는 환경 설정, 적용·제거·초기화 작업, 계정·자격 증명 수명주기, 격리 가드, 백업·복원, 문제 해결의 SSOT입니다.
- **`guidelines.md`** 는 강사 진행(학습 목표, 일정·시간 배분, 페르소나 매핑, 평가, 반별 초기화, 흔한 실수, 접근성, 개인정보·보안 규칙)의 SSOT입니다.
- **`scenarios/brownfield.md`·`scenarios/greenfield.md`** 는 시드 엔티티, 기대 상태, 실습과 정답, 매뉴얼·캡처 참조를 다루는 강사·운영자용 안내서입니다. 화면별 클릭 순서를 되풀이하지 않고 위키 페이지로 연결합니다.
- **`docs/manuals/*`** 는 역할별 관리자·운영·업무 매뉴얼이며(사용 안내서가 아님) 관련되는 곳에서만 상호 링크합니다.

## 5. 현재 공백과 예정 단계

- **학습자별 딜 복사본 구현됨.** 쇼케이스 `learners`는 1로 고정되어 공유 읽기 전용 딜 하나를 시드합니다. 연습 실행은 `learners` 1~20과 번호 학습자별 계정을 지원하며, 학습자별 독립 딜 복사본(`{idPrefix}-l<nn>-...`)을 만들고 멤버십을 해당 복사본에만 한정합니다(교차 학습자 접근 없음). 코호트는 제외되었습니다.
- **현지화.** 시나리오 서술은 ko 원본 미러와 작성된 en·ja `human_edited` 행으로 `localized_content`에 시드됩니다(기계 계약 동등성 검증, 런타임 LLM 번역 없음). UI 카탈로그와 위키 트리는 ko·en·ja를 지원합니다.
- **훈련 프로필 차단.** 구현됨: 스케줄러 틱·작업은 부작용 전에 `training_profile_skipped`를 반환하고, 외부 연동 클라이언트(LLM, OTel, 웹 리서치/검색/가져오기, DART, 공공데이터 수집기, 알림 이메일·웹훅)는 `training_blocked`로 자동 차단(fail closed)되며, 시작 시 설정된 연동 환경 변수 이름만 경고합니다. 직접 작업 핸들러 호출, 레거시 `watch-run.ts`, 저수준 기본값 같은 일부 간접 저수준 표면은 보호되지 않으므로 전용 데이터베이스, 외부 키 환경 변수의 명시적 공백 설정, 스케줄 작업 비활성 또는 미등록의 수동 격리를 심층 방어로 계속 권장합니다.
- **시드 출처.** 시드된 사람 행위 행은 소유 원장에 기록되어 gate-integrity KPI에서 제외되며, 시드 감사는 적용 관리자와 `<run_id>:` 대상 접두사를 사용하는 `training.seed.<원본>`으로 귀속됩니다. Seeded 배지는 관문·위원회·waiver·DD 화면에 연결되었습니다.
- **위키·문서 투영.** `docs/training/**`는 `/wiki/training/<locale>/...`에 투영되며, 훈련 전용 일반 위키 페이지 `95-training-getting-started` … `99-training-setup`이 ko/en/ja에 있고 서버 측 훈련 토큰 리졸버가 연결됩니다.
- **실행 범위 ID.** 적용·초기화마다 새 실행 범위 네임스페이스(`trn-<track>-r<seq>[-l<nn>]-<local>`)를 만들며 이전 실행과 잔존 불변 행은 그대로 남습니다.
- **캡처 파이프라인.** `manual-capture.ts`·`capture-training.ts`가 `--scenario`, `--locale`, `--only`, `--out-dir`, `--manifest`, `--metadata-out`과 반복 가능한 `--actor <actor>=<persona>`를 지원합니다. 훈련 캡처는 훈련 엔진을 통해 시드되고 시나리오 페르소나 계정(기본 `analyst`→`lead`, `admin`→훈련 관리자)으로 로그인하며 항목별·매니페스트 수준 `locales` 메타데이터를 적용합니다. 기존 기본값은 유지됩니다. 훈련 캡처 매니페스트는 `training/captures/`에 있습니다(`bf-practice-s4`, `gf-practice-s5`).
- **예외·위원회 범위.** 두 쇼케이스 트랙 모두 보조 안건에 열 가지 예외 경로, 진출방식 위원회(브라운필드는 대상 롱리스트·숏리스트 포함), 프로젝트 법인·그룹 투자심의위원회 세션을 시드합니다.

## 6. 관련 기록

- 설계: 훈련 데모 시나리오 설계
- ADR: ADR-0238 — 훈련 데모 시나리오와 훈련 프로필
- 런북: [훈련 환경](../../runbooks/training-environment.md) · 한국어 대응 문서 `docs/runbooks/training-environment_ko.md`
- 매뉴얼: [관리자 매뉴얼](../../manuals/admin-manual.md) · [운영 매뉴얼](../../manuals/operations-manual.md) · [훈련 인스턴스 매뉴얼](../../manuals/training-instance-manual_ko.md)
- 기존 위키 진입점(한국어): [`docs/wiki/ko/Home.md`](../../wiki/ko/Home.md)
