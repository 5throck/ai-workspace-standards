---
title: "그린필드 훈련 시나리오 — gf-s1-s12 (강사·운영자 안내서)"
lang: ko
doc_type: training-scenario
updated: "2026-12-20"
review_status: draft
---

# 그린필드 훈련 시나리오 — gf-s1-s12 (강사·운영자 안내서)

> **현행 구현 안내(2026-12-21)** — 전용 훈련 배포 프로필 가드(`CO_NEWBIZ_DEPLOYMENT_PROFILE=training`), `/admin/training`, 두 **쇼케이스** 시나리오 `bf-s1-s12`·`gf-s1-s12`, 그리고 **연습 체크포인트** 시나리오 7개(`bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`)가 구현되었습니다. 쇼케이스 실행은 `learners`를 1로 고정하고 공유 읽기 전용 쇼케이스 딜 하나를 시드합니다. 연습 실행은 `learners` 1~20로 번호가 붙은 학습자별 계정과 학습자별 독립 딜 복사본(`{idPrefix}-l<nn>-...`, 예: `trn-bf-p4-l01-opportunity`)을 만들며, 멤버십은 각 학습자의 복사본에만 한정됩니다(교차 학습자 접근 없음). 제거·재적용·초기화는 모든 복사본을 정리합니다. 훈련 프로필 차단은 구현되었습니다(스케줄러 틱·작업은 `training_profile_skipped` 반환, 외부 연동은 `training_blocked`로 자동 차단, 시작 시 설정된 연동 환경 변수 이름만 경고). 캡처 파이프라인은 `--scenario`, `--locale`, `--out-dir`, `--manifest`, `--metadata-out`, 반복 가능한 `--actor`를 지원하며, 훈련 엔진을 통해 시나리오를 시드하고 시나리오 페르소나 계정(기본 `analyst`→`lead`, `admin`→훈련 관리자)으로 로그인하며 항목별·매니페스트 수준 `locales` 메타데이터를 적용하고 기존 기본값을 유지합니다. 훈련 캡처 매니페스트는 `training/captures/`에 있습니다. UI 카탈로그는 현재 한국어와 영어만 지원하며(`ja` UI 로케일 비활성) 시나리오 서술은 아직 `localized_content`에 시드되지 않았습니다. 일부 간접 저수준 표면은 보호되지 않으므로 수동 격리를 심층 방어로 계속 권장합니다([setup.md](../setup.md) 참조).

## 1. 시나리오 개요 — gf-s1-s12

| 항목 | 값 |
|---|---|
| 시나리오 ID | `gf-s1-s12` |
| 트랙 | 그린필드(`greenfield`) |
| 모드 | `showcase`(연습 체크포인트는 별도 시나리오로 제공) |
| 버전 | `1.0.0`(카탈로그: `app/web-next/lib/training/catalog.ts`) |
| 체크포인트 | 없음(쇼케이스) |
| 시드 수명주기 | 그린필드 S1–S5, S8–S12 완료, S6·S7 건너뜀 |
| 기대 관문 | 기회: `screening=go`, `pre_fs=go`. 프로젝트: `fs=go`, `dd=go`, `entity_ic=go`, `group_ic=go` |
| 기대 프로세스 상태 | 기회 단계 S7까지 완료 또는 건너뜀(S6/S7 건너뜀); 프로젝트 현재 단계 `null`; 차단 요인 없음 |
| 원장 모듈 귀속 | `gf-showcase`(적용 시점의 모든 행에 단일 모듈 ID 기록) |
| 엔티티 ID 네임스페이스 | 고정 시드 ID `demo-gf-*`(설계 목표 `trn-gf-r<seq>-...` 실행 범위 ID는 아직 미구현, 재적용·초기화는 잔존 불변 행 재사용) |
| 활성 실행 제약 | 시나리오 ID당 활성 실행 1개(부분 고유 인덱스); 쇼케이스 `learners`는 1로 강제 |
| 적용 로케일 | `requested_locale`와 계정 `preferred_locale` 설정; 현재 `ko`/`en` 등록, `ja`는 예정된 `md_locale` 행 필요; `localized_rows`는 `0`(`localized_content` 시드 없음) |
| 위원회 데모 | 이 슬라이스에는 그린필드에 시드되지 않음(위원회 세션 생성 없음; 설계의 그린필드 진출방식 결정 세션은 목표이며 시드되지 않음) |

## 2. 계정과 자격 증명

`gf-s1-s12`를 적용하면 계정 10개가 만들어지고 일회용 자격 증명 6개(학습자 페르소나 5개 + 훈련 관리자)가 반환됩니다. 기존 시드 픽스처 4개는 비활성·로그인 불가·사용할 수 없는 비밀번호 해시 계정이며 자격 증명이 발급되지 않습니다.

| 페르소나 | 계정 ID | 종류 | 역할 | 프로젝트 역할 | 사람 역할 부여 | 비고 |
|---|---|---|---|---|---|---|
| 리드 | `trn-gf-s1-s12-lead` | 학습자 | analyst | lead | — | 주 딜 리드 계정; `demo-gf-project` 구성원 |
| 분석가 | `trn-gf-s1-s12-analyst` | 학습자 | analyst | member | — | 실사 체크리스트, 근거, 검토; 프로젝트 구성원 |
| 조회자 | `trn-gf-s1-s12-viewer` | 학습자 | viewer | member | — | 읽기 전용 둘러보기; 프로젝트 구성원 |
| 법인 리뷰어 | `trn-gf-s1-s12-entity-reviewer` | 학습자 | analyst | member | `entity-ic-reviewer` | 리뷰어 역할 시연; 프로젝트 구성원 |
| 그룹 리뷰어 | `trn-gf-s1-s12-group-reviewer` | 학습자 | analyst | member | `group-ic-reviewer` | 리뷰어 역할 시연; 프로젝트 구성원 |
| 훈련 관리자 | `trn-gf-s1-s12-admin` | 관리자 | admin | — | — | 관리자 콘솔 실습 전용; 업무 화면 차단(ADR-0146) |
| 시드 작성자 픽스처 | `demo-seed` | 시스템 픽스처 | analyst | lead | — | 비활성·로그인 불가 픽스처; 시드 행위의 기존 시드 행위자; 자격 증명 없음 |
| 법인 리뷰어 픽스처 | `demo-entity-reviewer` | 시스템 픽스처 | analyst | member | `entity-ic-reviewer` | 비활성·로그인 불가 픽스처; 자격 증명 없음 |
| 그룹 리뷰어 픽스처 | `demo-group-reviewer` | 시스템 픽스처 | analyst | member | `group-ic-reviewer` | 비활성·로그인 불가 픽스처; 자격 증명 없음 |
| 관리자 픽스처 | `demo-admin` | 시스템 픽스처 | admin | — | — | 비활성·로그인 불가 픽스처; 자격 증명 없음 |

- 모든 학습자·관리자 계정은 `must_change_password = 1`과 함께 `active`로 생성됩니다. 임시 비밀번호는 CSPRNG로 생성되어 자격 증명 대화상자에서 `Cache-Control: no-store` 응답으로 한 번만 반환됩니다(전체 복사 / 클라이언트 측 CSV 다운로드). 대화상자를 닫으면 폐기됩니다.
- 멤버십은 `need_to_know_basis = 'training scenario gf-s1-s12/<run_seq>'`를 쓰며 프로젝트 역할은 리드가 `lead`, 다른 학습자 페르소나는 `member`입니다.
- 기존 시드 픽스처는 훈련 소유 시스템 픽스처로 기록됩니다. 설계의 `system-{scenario_id}-...` 픽스처 명명과 적용 관리자 감사 귀속 재작성은 예정이며, 현재 시드 행의 기록 행위자는 기존 픽스처입니다. 브라운필드와 그린필드가 같은 기존 픽스처 ID를 공유하므로, 한 시나리오의 활성 실행만 있어도 픽스처가 훈련 소유로 기록되며, 다른 활성 실행이 아직 소유한 공유 픽스처 계정은 한 실행의 제거로 비활성화되지 않습니다.
- 재적용·초기화는 학습자·관리자 6개 비밀번호를 모두 초기화하고(이전 관리자 비밀번호를 무효화하는 `trn-gf-s1-s12-admin` 포함) 비활성 계정을 다시 활성화합니다. 제거는 부여와 멤버십을 먼저 해지하고 계정을 비활성화하며 이력으로 남깁니다.

## 3. 시드 엔티티와 기대 상태

| 단계 | 화면·탭·경로 | 시드 엔티티와 고정 ID | 기대 상태·관문 | 실습과 기대 결과 | 위키 매뉴얼 페이지 | 캡처 참조(설계 목표) |
|---|---|---|---|---|---|---|
| S1 | `/deals/demo-gf-opportunity/s1`, `/market`, `/process/S1`, 딜 탭 S1 | `demo-gf-industry`(S1-S12 그린필드 데모 산업), `demo-gf-company`(신설 법인 회사), 분석 `demo-gf-analysis`, 버전 `demo-gf-analysis-v1`의 전체 규모 산정 행렬(앵커, 세그먼트, 권역, CAGR, 체인 등급 B, 경쟁 구조, 한계) | S1 완료; 분석을 읽을 수 있고 신뢰도 등급 B와 하류 상한을 설명 가능; 규모 보정·S1 근거 검토 예외 행은 이 슬라이스에 시드되지 않음 | S1 탭과 `/market`을 엽니다. 시드 행렬, 한계, 체인 등급 B 신뢰도 상한을 읽습니다. 기대: 분석이 한계와 B 등급 출처 상한과 함께 렌더링되고 차단 요인 없음 | [S1 시장분석](../../../wiki/ko/20-공통-S1-시장분석.md) | `s1-01..04`, `s1-evidence-review`(목표) |
| S2 | `/deals/demo-gf-opportunity/s2`, `/opportunities`, `/process/S2` | `demo-gf-opportunity`(상태 `selected`, 시너지 점수 55, 대상 유니버스·역량 격차 JSON, 대상 범위와 함께 `demo-gf-analysis-v1` 연결), 기회에서 읽는 진입시장·기회 요인 화면 | S2 완료; 기회 등록; 진입시장이 규모 산정 버전과 연결되고 대상 범위 기록 | `/opportunities`와 S2를 엽니다. 기회, 진입시장 연결, 요인·도출 화면을 추적합니다. 기대: 기회가 대상 범위와 규모 연결과 함께 보이고 차단 요인 없음 | [S2 기회 발굴](../../../wiki/ko/21-공통-S2-기회-발굴.md) | `s2-01..03`(목표) |
| S3 | `/deals/demo-gf-opportunity/s3`, `/synergy`, `/our-company`, `/process/S3` | 기회의 시너지 분석 `demo-gf-synergy`(점수 55, 확정 근거, 확정 시각·확정자), 기회의 역량 격차 행; 자사 참조 화면 | S3 완료; 시너지 점수가 비어 있지 않은 근거와 함께 확정; 역량 격차 등록부 존재; 기회 `selected` | S3, `/synergy`, `/our-company`를 엽니다. 시너지 점수, 연계·근거, 역량 격차를 읽습니다. 기대: 근거가 있는 확정 점수 55; 자사 맥락 접근 가능 | [S3 시너지·전략적 적합성](../../../wiki/ko/22-공통-S3-시너지-전략적-적합성.md) | `s3-01..03`(목표) |
| S4 | `/deals/demo-gf-opportunity/s4`, `/route-decision`, `/process/S4`, 딜 탭 S4 | 진출방식 결정 `demo-gf-route`(자체 설립 진입의 그린필드 진출, 의도·근거 기록)와 기준 점수 행 `demo-gf-route-score-<criterion>`; 딜 형태 판정 `demo-gf-dealshape`; 기회 관문 `screening=go`, `pre_fs=go` | S4 완료; `screening=go`, `pre_fs=go`; 딜 형태 판정 존재; 이 슬라이스에는 그린필드 위원회 세션이 시드되지 않음 | S4와 `/route-decision`을 엽니다. 진출방식 결정, 점수, 딜 형태 판정을 읽습니다. 기대: 점수 기준이 있는 그린필드 진출과 기록된 판정, 기회에 `screening=go`·`pre_fs=go`; 그린필드에는 위원회 이력 없음 | [S4 진출방식 결정](../../../wiki/ko/23-공통-S4-진출방식-결정.md) | `s4-01..03`(목표) |
| S5 | `/deals/demo-gf-opportunity/s5`, `/greenfield`, `/process/S5`, 딜 탭 S5 | 그린필드 평가 `demo-gf-assessment`(진출 전략 build + hire, 검토한 대안, 근거, 역량 격차, 진출방식 결정에 연결된 진입시장 단계); **S6/S7 데이터 없음** | S5 완료; `pre_fs=go`; S6/S7 건너뜀; S6/S7 경로 없음 또는 해당 없음 | S5와 `/greenfield`를 엽니다. 진출 전략, 대안, 역량 격차 표를 읽습니다. 기대: 그린필드 진출 전략이 있는 S5 평가 표시; S6/S7은 건너뜀으로 읽히고 대상 데이터 없음 | [그린필드 S5 자체 진출](../../../wiki/ko/40-그린필드-S5-자체-진출.md) | `s5-01..03`(목표) |
| S8 | 프로젝트 개요 `/projects/demo-gf-project`, 사업성 탭(`overview`, `goals`, `technical`, `financial`와 하위 탭, `decision`; **`targets` 탭 없음**), `/wacc`, `/financial-analysis`, `/charter`, `/milestones`, 프로젝트 S8 탭 | 실제 `generateBusinessCases` 생성기가 만든 사업성 모델(프로젝트 수준 주체, 시장 점유 앵커, `target_id = NULL`의 `market_forward` 변형), 채택 실행 `demo-gf-adoption-run`, 밸류에이션 실행 `demo-gf-run`, 확정 WACC 세션(`kind=user`, 주체 `project_newco`), 부지 공시 `demo-gf-site-announcement`, 차원 입력 `demo-gf-infra-plan-finalized`(`infra.plan_finalized = yes`), 차터 초안(`charter_confirmed_at` 설정), 마일스톤(`demo-gf-milestone-establish`, `demo-gf-milestone-plant`, `demo-gf-milestone-breakeven`) | S8 완료; `fs=go`; 중단 기준 #5와 #10/#11이 깨끗함; `targets` 탭 숨김; WACC 확정 | 사업성 탭, `/wacc`, 차터, 마일스톤을 엽니다. 생성된 사례와 채택을 읽고 `targets` 탭이 숨겨졌는지 확인합니다. 기대: 채택 사례 읽기 가능, WACC 확정, `fs=go`, `targets` 탭 없음, 부지 공시·인프라 근거 존재 | [그린필드 S8 사업성 분석](../../../wiki/ko/41-그린필드-S8-사업성-분석.md), [공통 S8](../../../wiki/ko/30-공통-S8-사업성-분석.md) | `s8-gf-01`(목표) |
| S9 | `/projects/demo-gf-project/dd`, `/proxy-chain`, 숨김 `/interviews`, `/comp-parity`, `/customer-coc`, `/risk-heatmap`, 프로젝트 S9 탭 | 그린필드 실사 사용자 항목 `demo-gf-dd-custom`과 상태 행 `demo-gf-dd-*`(사유가 있는 미통과·해당 없음 행 포함), 그린필드 실사 발견·인터뷰·위험 히트맵, 인프라 평가가 있는 부지 후보 `demo-gf-site-candidate-1`, 환수 조건이 있는 pre-IC 인허가·인센티브 캡처(그린필드 근거 시드로 생성) | S9 완료; `dd=go`; 그린필드 실사 범위(M&A 검증기 6종 없음); 부지·인허가·인센티브 근거 존재 | 실사 작업 공간, `/proxy-chain`, 숨김 경로를 엽니다. 그린필드 실사 체크리스트, 미통과·NA 행, 부지·인허가·인센티브 근거를 읽습니다. 기대: M&A 검증기 6종 없는 그린필드 실사 범위; 부지 후보와 pre-IC 캡처 표시 | [그린필드 S9 실사](../../../wiki/ko/42-그린필드-S9-실사.md) | `s9-gf-01`, `gf-sites`, `gf-permits`, `gf-incentives`(목표) |
| S10 | `/projects/demo-gf-project/deal-structure`, `/debt`, 더보기 `/incentives`, `/sites`, `/permits`, 프로젝트 S10 탭 | 실행 구조 가설 `demo-gf-structure`, 채택 사례 자본지출에 대사된 `evidence_kind`/`evidence_ref`의 자금조달 원천·용도 `demo-gf-fin-*`, 부채·재무약정 일정, 부지 행 `demo-gf-site-1..2`, pre-IC 인허가·인센티브 캡처, 기록된 실행 기준선 항목 | S10 완료(관문 없음); 기준선 항목 기록·대사; 용도가 허용 오차 안에서 채택 투자에 대사; DSCR·여유분 기준 충족 | 거래 구조, `/debt`, 부지, 인허가, 인센티브를 엽니다. 근거가 있는 자금조달 원천·용도와 기준선·트랜치 상태를 읽습니다. 기대: 4축 구조와 자금조달 근거 표시; 부지·인허가·인센티브 근거 연결; S10 관문 없음 | [그린필드 S10 실행 기준선](../../../wiki/ko/43-그린필드-S10-실행-기준선.md) | `s10-gf-01..03`(목표) |
| S11 | `/projects/demo-gf-project/ic-review`, 보고서, 숨김 `/share`, `/agent-runs`, `/charter`, 프로젝트 S11 탭 | 스냅샷과 연서가 있는 법인 IC·그룹 IC 결정, 법인 IC에서 생성되어 그룹 리뷰어가 해제한 선행 조건, 확정된 실행 기준선, 모두 완료된 `demo-gf-est-*` 5개 `entity_establishment_step` 행(기원 internal), 사업부 설립 체크리스트 항목, `greenfield`/`internal` 프로젝트 분류 | S11 완료; `entity_ic=go`, `group_ic=go`; 기준선 확정; 설립 단계 완료; 클로징·PMI 착수 없음(그린필드); IC 위원회 회의록은 이 슬라이스에 시드되지 않음 | 투자심의, 보고서, 공유·에이전트 실행·차터, 설립 패널을 엽니다. 결정, 연서, 해제된 조건, 설립 단계를 읽습니다. 기대: 연서가 있는 두 IC 결정 GO, 해제된 선행 조건, 확정 기준선, 완료된 설립 단계 5개; 앞에 `fs=go`·`dd=go` 존재 | [그린필드 S11 설립 실행](../../../wiki/ko/44-그린필드-S11-설립-실행.md), [공통 S11](../../../wiki/ko/33-공통-S11-투자심의와-실행.md) | `s11-gf-01`(목표) |
| S12 | `/projects/demo-gf-project/portfolio`, 더보기 `/partnership`, `/process`, `/timeline`, `/backtest`, `/milestones`(**`/pmi` 탭 없음**), `/portfolio-view`, 프로젝트 S12 탭 | 승인된 서비스로 기록된 벤처 스코어카드 실행(`revenue_vs_case = 105` 대 목표 100, `headcount_vs_plan = 11` 대 목표 10, 둘 다 `on_target`), 전환 결정 `demo-gf-transition`(`graduate_to_core`), 실행 기준선 차이 행, 마일스톤 등록부(`demo-gf-milestone-establish`, `-plant`, `-breakeven`), 백테스트 데이터, 포트폴리오 항목 | S12 완료(관문 없음); PMI 탭 숨김(`stageTabGroupsFor`); 스코어카드 기록; 실행 기준선 대비 차이 존재 | 포트폴리오, 더보기 메뉴, `/portfolio-view`를 엽니다. PMI 탭이 없는지 확인하고 스코어카드·전환, 마일스톤, 백테스트·타임라인을 읽습니다. 기대: 그린필드에 `/pmi` 탭 없음; 스코어카드·전환 결정 읽기 가능; 마일스톤 채워짐 | [그린필드 S12 사후 관리](../../../wiki/ko/45-그린필드-S12-사후-관리.md), [공통 S12](../../../wiki/ko/34-공통-S12-사후-관리.md) | `s12-gf-01`(목표) |

## 4. 관문과 예외 경로 범위

### 4.1 기대 관문 상태

| 캐리어 | 관문 | 기대 상태 |
|---|---|---|
| 기회(`demo-gf-opportunity`) | `screening` | `go` |
| 기회(`demo-gf-opportunity`) | `pre_fs` | `go` |
| 프로젝트(`demo-gf-project`) | `fs` | `go` |
| 프로젝트(`demo-gf-project`) | `dd` | `go` |
| 프로젝트(`demo-gf-project`) | `entity_ic` | `go` |
| 프로젝트(`demo-gf-project`) | `group_ic` | `go` |

건너뛴 단계: S6과 S7. 프로젝트 현재 단계는 `null`이며 차단 요인이 없습니다.

### 4.2 시드된 예외·부정 경로 근거

| 근거 | 시드 상태 | 실습과 기대 결과 |
|---|---|---|
| 해제된 선행 조건 | `entity_ic` GO가 조건(`clear_by = group_ic`, 부지 인허가 일정 확인서)을 만들고 그룹 리뷰어가 `group_ic` GO 전에 해제 | 조건·IC 검토를 엽니다. 조건 텍스트, 해제자, 해제 상태를 읽습니다. 기대: 조건이 미해제가 아니라 해제됨으로 표시 |
| 연서된 IC 결정(작성자·확인자) | `entity_ic`·`group_ic` GO 결정이 서로 다른 픽스처 부여 보유자(`demo-entity-reviewer`, `demo-group-reviewer`)에 의해 연서됨 | IC 검토·관문 이력을 엽니다. 작성자와 확인자가 다르고 두 연서가 있는지 확인합니다. 기대: 두 IC GO에 연서 표시 |
| 해제된 인프라 최소 기준 | 부지 후보 `demo-gf-site-candidate-1`이 완전한 4플래그 인프라 평가(용수, 전력, 공업용수, 물류 모두 충분)를 가져 `fs`의 이월된 무부지 중단 기준을 해제 | 부지 후보·실사 맥락을 엽니다. 4플래그 평가가 완전한지 확인합니다. 기대: 이월된 인프라 기준이 `fs`에서 해제로 읽힘 |
| 사례 분류 존재 | `greenfield`/`internal` 프로젝트 분류가 기록되어 `entity_ic` 종료 중단 기준(`origin_classification_missing_at_entity_ic_exit`)이 충족됨 | 프로젝트 분류·맥락을 엽니다. 분류가 있는지 확인합니다. 기대: `entity_ic`에서 분류 누락 차단 요인 없음 |
| 미통과·해당 없음 실사 행 | 실사 작업 공간이 사유가 있는 미통과 행, 메모가 있는 해당 없음 행, 사용자 항목 `demo-gf-dd-custom`을 시드 | 그린필드 실사 체크리스트를 엽니다. 미통과·NA 행을 찾습니다. 기대: 사유·메모 읽기 가능하며 체크리스트 상태 보존 |
| 부지·인허가·인센티브 근거 | 그린필드 시드가 부지 공시, `infra.plan_finalized = yes` 차원 입력, 부지 후보, 환수 조건이 있는 pre-IC 인허가·인센티브 캡처를 만들고 S11 기준선이 이를 채택 | S9/S10의 부지·인허가·인센티브 경로를 엽니다. 캡처 근거를 읽습니다. 기대: 환수 조건과 함께 부지·인허가·인센티브 근거 존재 |

**이 슬라이스에 시드되지 않음(설계 목표):** 보조 무시·중단 기회, GO 전 HOLD, waiver 또는 반려 waiver, 이견 기록, 중단 기준 예외, 오래된 관문, 대기 연서 예외 딜, 조건부 승인 예외 딜, RAG 데이터 신뢰도 상한 예외, S1 근거 수집 검토 예외, 알 수 없는 데이터 신뢰도, IC 위원회 세션, `gf-exceptions` 모듈. 그린필드는 이 슬라이스에서 별도 예외 딜과 위원회 세션을 시드하지 않으므로 `gf-s1-s12`에 있는 것처럼 제시하지 않습니다.

## 5. 실습 정답

| 실습 ID | 과제 | 기대 정답 / 결과 |
|---|---|---|
| GF-01 | 쇼케이스 딜을 찾고 트랙 단계를 말한다 | 기회 `demo-gf-opportunity`, 프로젝트 `demo-gf-project`; S1–S5와 S8–S12 완료, S6/S7 건너뜀 |
| GF-02 | S1 신뢰도 등급과 상한 규칙을 말한다 | 체인·데이터 신뢰도 등급 B(통계 홉 없음, LLM 추정 출처 상한); 신뢰도가 하류 RAG 등급을 구조적으로 제한 |
| GF-03 | S3 시너지 근거를 읽는다 | 시너지 점수 55, 비어 있지 않은 근거와 함께 사람이 확정; 역량 격차 등록부 존재; 자사 맥락 접근 가능 |
| GF-04 | S4 진출방식 결정을 설명한다 | 자체 설립 진입의 그린필드 진출 `demo-gf-route`와 기준 점수 행; 딜 형태 판정 `demo-gf-dealshape`; 이 슬라이스에는 그린필드 위원회 세션 미시드 |
| GF-05 | S5 진출 전략을 읽는다 | 그린필드 평가 `demo-gf-assessment`(build + hire, 대안, 근거, 역량 격차); `pre_fs=go`; S6/S7 건너뜀·대상 데이터 없음; S8에서 `targets` 탭 없음 |
| GF-06 | S8 사업성 분석과 WACC를 읽는다 | `fs=go`; 사업성 사례가 프로젝트 수준(`market_forward`, 대상 축 없음)으로 생성·채택됨; WACC가 주체 `project_newco`로 `kind=user` 확정; 부지 공시와 `infra.plan_finalized = yes` 존재; `targets` 탭 숨김 |
| GF-07 | S9 실사 범위와 근거를 확인한다 | `dd=go`; 미통과·NA 행이 있는 그린필드 실사 체크리스트, 6종 검증기 M&A 검사 없음; 4플래그 인프라 평가가 있는 부지 후보; pre-IC 인허가·인센티브 캡처 표시 |
| GF-08 | S10 자금조달·기준선 근거를 읽는다 | 관문 없음; 구조 `demo-gf-structure`; 원천·용도 `demo-gf-fin-*`가 `evidence_kind`/`evidence_ref`를 갖고 채택 사례 자본지출에 대사; 부지·인허가·인센티브 근거와 기준선 항목 읽기 가능 |
| GF-09 | S11 IC 결정과 설립을 확인한다 | 연서가 있는 `entity_ic=go`, `group_ic=go`; 해제된 선행 조건; 실행 기준선 확정; 설립 단계 5개 완료; 클로징·PMI 착수 없음; IC 위원회 회의록은 이 슬라이스에 시드되지 않음 |
| GF-10 | S12 사후 관리를 확인한다 | `/pmi` 탭 없음; 벤처 스코어카드 기록(`105` 대 `100`, `11` 대 `10`, 목표 달성); 전환 결정 `demo-gf-transition`(`graduate_to_core`); 마일스톤 등록부(`establish`, `plant`, `breakeven`); 백테스트·타임라인 읽기 가능 |
| GF-11 | 시드된 예외·부정 경로 근거를 찾는다 | 해제된 선행 조건, 작성자·확인자 IC 연서, 해제된 4플래그 인프라 후보, 기록된 사례 분류, 미통과·NA 실사 행, 부지·인허가·인센티브 근거; 중단 보조 딜·HOLD·waiver·위원회 세션은 시드되지 않음 |
| GF-12 | 출처와 관리자 분리를 설명한다 | 행은 원장 소유(`gf-showcase`)이고 gate-integrity KPI에서 제외; 제거 후 불변·해지 잔존 행이 남음; `trn-gf-s1-s12-admin`은 업무 경로를 열 수 없음(ADR-0146); "Seeded" 배지·API 플래그와 적용 관리자 감사 행위자 재작성은 예정 |

## 6. 매뉴얼·캡처·문서 링크

- **기존 위키 페이지(사용 안내서 목표, 현재 한국어 전용):** 단계 표가 S1–S4, S5, S8–S12, 그린필드·공통 페이지의 기존 한국어 위키 페이지로 연결하며 용어집·홈 진입점은 [`docs/wiki/ko/Home.md`](../../../wiki/ko/Home.md)입니다. 훈련 전용 위키 페이지, 토큰 링크, `/wiki/training/<locale>/...` 투영은 아직 구현되지 않았고 관리자 페이지는 `docs/training/`을 저장소 문서 텍스트로 안내합니다.
- **캡처 참조:** 단계 표의 캡처 ID(`s1-01..04`, `s4-01..03`, `s5-01..03`, `s8-gf-01`, `s9-gf-01`, `gf-sites`, `gf-permits`, `gf-incentives`, `s10-gf-01..03`, `s11-gf-01`, `s12-gf-01`와 관련 `common-*`·`reports`·`share`·`agent-runs`·`charter` 목표)는 설계의 매뉴얼 매핑에서 온 것입니다. 시나리오·로케일 매개변수 캡처 파이프라인(`capture-training.ts`)과 훈련 매니페스트 해석이 구현되었으며, 훈련 캡처 매니페스트는 `training/captures/`에 있고 기존 `docs/wiki/ko/capture-manifest.json`도 계속 지원됩니다.
- **관련 훈련 문서:** [setup.md](../setup.md), [guidelines.md](../guidelines.md), [브라운필드 시나리오](brownfield.md), [훈련 문서 색인](../../README.md) / [로케일 색인](../README.md), [런북](../../../runbooks/training-environment.md), 설계, ADR-0238, [관리자 매뉴얼](../../../manuals/admin-manual.md), [훈련 인스턴스 매뉴얼](../../../manuals/training-instance-manual_ko.md).

## 7. 트랙별 한계

- 연습 체크포인트가 있으며(8절 참조) 학습자별 독립 딜 복사본(`{idPrefix}-l<nn>-...`)과 한정된 멤버십을 제공합니다. 코호트는 제외되었고 쇼케이스 `learners`는 1로 고정됩니다.
- 고정 ID: 엔티티 행은 실행 범위 `trn-gf-r<seq>-...` ID가 아니라 `demo-gf-*`를 씁니다. 재적용·초기화는 이전 제거 실행의 잔존 원장 행을 복사하고 잔존 불변 행을 재사용합니다.
- 위원회 범위: 그린필드는 이 슬라이스에서 위원회 세션을 시드하지 않습니다(카탈로그 `committeeDemo: false`). 시드된 위원회 세션 3개가 있는 트랙은 브라운필드뿐입니다.
- 예외 범위: 해제된 선행 조건, 작성자·확인자 연서 IC 결정, 해제된 인프라 후보, 기록된 분류, 미통과·NA 실사 행, 부지·인허가·인센티브 근거가 시드됩니다. 중단 보조 기회, waiver, GO 전 HOLD, 전체 예외 모듈 딜, 위원회 세션은 없습니다.
- 쇼케이스는 관례상 읽기 전용입니다. 소유 트리거는 적용 후 제거되므로 이후 학습자가 수정한 내용은 원장 소유가 아니며 제거로 삭제되지 않습니다. 세션 사이에 초기화하거나 데이터베이스를 복원합니다.
- 현지화는 예정입니다: `localized_content` 행 없음(`localized_rows: 0`), 한국어·영어 UI만, 한국어 전용 위키, 일본어 런타임·위키 예정; 훈련 문서는 ko/en/ja로 제공됩니다.
- "Seeded" API 플래그·UI 배지와 적용 관리자 감사 행위자 재작성은 예정입니다. 출처는 원장과 실행 이력으로 설명합니다.

## 8. 연습 체크포인트

그린필드 연습 체크포인트 4개가 카탈로그에 구현되어 `/admin/training`에서 적용할 수 있으며, 각각 학습자별 딜 복사본(`{idPrefix}-l<nn>-...`)과 한정된 멤버십을 시드합니다.

### gf-practice-s4

체크포인트 S4: S1–S3가 완료로 시드되고 screening 관문이 열려 있으며 S4 결정이 없습니다. 학습자 개방 행위: 진출방식 결정(그린필드/통합) 기록, screening·pre_fs 관문 기록. 상태: 학습자별 딜 복사본(`{idPrefix}-l<nn>-...`)과 함께 구현됨.

### gf-practice-s5

체크포인트 S5: S1–S4 완료, `screening` GO, S5 평가 열림. 학습자 개방 행위: 그린필드 평가 완료, `pre_fs` 관문 기록. 상태: 학습자별 딜 복사본(`{idPrefix}-l<nn>-...`)과 함께 구현됨.

### gf-practice-s8

체크포인트 S8: S1–S5 완료, `pre_fs` GO, S8 데이터 준비 완료·WACC 세션 미확정. 학습자 개방 행위: WACC 확정, 사례 채택, `fs` 관문 기록. 상태: 학습자별 딜 복사본(`{idPrefix}-l<nn>-...`)과 함께 구현됨.

### gf-practice-s11

체크포인트 S11: S1–S10 완료(S10 기준선 항목 기록, 기준선 확정 대기), `dd`까지 관문 GO, IC 세션이 미확정 회의록으로 소집됨, S11 IC 결정 열림. 학습자 개방 행위: 실행 기준선 확인(리드), 회의록 확인(분석가), 법인 IC·그룹 IC 결정과 연서 기록, 설립 단계 확인. 상태: 학습자별 딜 복사본(`{idPrefix}-l<nn>-...`)과 함께 구현됨.
