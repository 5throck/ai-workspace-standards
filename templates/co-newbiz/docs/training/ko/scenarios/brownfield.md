---
title: "브라운필드 훈련 시나리오 — bf-s1-s12 (강사·운영자 안내서)"
lang: ko
doc_type: training-scenario
updated: "2026-12-20"
review_status: draft
---

# 브라운필드 훈련 시나리오 — bf-s1-s12 (강사·운영자 안내서)

> **현행 구현 안내(2026-12-21)** — 전용 훈련 배포 프로필 가드(`CO_NEWBIZ_DEPLOYMENT_PROFILE=training`), `/admin/training`, 두 **쇼케이스** 시나리오 `bf-s1-s12`·`gf-s1-s12`, 그리고 **연습 체크포인트** 시나리오 7개(`bf-practice-s4`, `bf-practice-s8`, `bf-practice-s11`, `gf-practice-s4`, `gf-practice-s5`, `gf-practice-s8`, `gf-practice-s11`)가 구현되었습니다. 쇼케이스 실행은 `learners`를 1로 고정하고 공유 읽기 전용 쇼케이스 딜 하나를 시드합니다. 연습 실행은 `learners` 1~20로 번호가 붙은 학습자별 계정과 학습자별 독립 딜 복사본(`{idPrefix}-l<nn>-...`, 예: `trn-bf-p4-l01-opportunity`)을 만들며, 멤버십은 각 학습자의 복사본에만 한정됩니다(교차 학습자 접근 없음). 제거·재적용·초기화는 모든 복사본을 정리합니다. 훈련 프로필 차단은 구현되었습니다(스케줄러 틱·작업은 `training_profile_skipped` 반환, 외부 연동은 `training_blocked`로 자동 차단, 시작 시 설정된 연동 환경 변수 이름만 경고). 캡처 파이프라인은 `--scenario`, `--locale`, `--out-dir`, `--manifest`, `--metadata-out`, 반복 가능한 `--actor`를 지원하며, 훈련 엔진을 통해 시나리오를 시드하고 시나리오 페르소나 계정(기본 `analyst`→`lead`, `admin`→훈련 관리자)으로 로그인하며 항목별·매니페스트 수준 `locales` 메타데이터를 적용하고 기존 기본값을 유지합니다. 훈련 캡처 매니페스트는 `training/captures/`에 있습니다. UI 카탈로그는 현재 한국어와 영어만 지원하며(`ja` UI 로케일 비활성) 시나리오 서술은 아직 `localized_content`에 시드되지 않았습니다. 일부 간접 저수준 표면은 보호되지 않으므로 수동 격리를 심층 방어로 계속 권장합니다([setup.md](../setup.md) 참조).

## 1. 시나리오 개요 — bf-s1-s12

| 항목 | 값 |
|---|---|
| 시나리오 ID | `bf-s1-s12` |
| 트랙 | 브라운필드(`brownfield`) |
| 모드 | `showcase`(연습 체크포인트는 별도 시나리오로 제공) |
| 버전 | `1.0.0`(카탈로그: `app/web-next/lib/training/catalog.ts`) |
| 체크포인트 | 없음(쇼케이스) |
| 시드 수명주기 | 브라운필드 S1–S4, S6–S12 완료, S5 건너뜀 |
| 기대 관문 | 기회: `screening=go`, `pre_fs=go`, `target_screening=go`. 프로젝트: `fs=go`, `dd=go`, `entity_ic=go`, `group_ic=go` |
| 기대 프로세스 상태 | 기회 단계 S7까지 완료 또는 건너뜀; 프로젝트 현재 단계 `null`; 차단 요인 없음 |
| 원장 모듈 귀속 | `bf-showcase`(적용 시점의 모든 행에 단일 모듈 ID 기록) |
| 엔티티 ID 네임스페이스 | 고정 시드 ID `demo-s1-s12-*`(설계 목표 `trn-bf-r<seq>-...` 실행 범위 ID는 아직 미구현, 재적용·초기화는 잔존 불변 행 재사용) |
| 활성 실행 제약 | 시나리오 ID당 활성 실행 1개(부분 고유 인덱스); 쇼케이스 `learners`는 1로 강제 |
| 적용 로케일 | `requested_locale`와 계정 `preferred_locale` 설정; 현재 `ko`/`en` 등록, `ja`는 예정된 `md_locale` 행 필요; `localized_rows`는 `0`(`localized_content` 시드 없음) |
| 위원회 데모 | 기회에 완료된 턴 엔진 세션 3개: S4 진출방식 결정 2개(하나는 두 회차로 재개된 회의), S7 대상 롱리스트·숏리스트 1개 |

## 2. 계정과 자격 증명

`bf-s1-s12`를 적용하면 계정 10개가 만들어지고 일회용 자격 증명 6개(학습자 페르소나 5개 + 훈련 관리자)가 반환됩니다. 기존 시드 픽스처 4개는 비활성·로그인 불가·사용할 수 없는 비밀번호 해시 계정이며 자격 증명이 발급되지 않습니다.

| 페르소나 | 계정 ID | 종류 | 역할 | 프로젝트 역할 | 사람 역할 부여 | 비고 |
|---|---|---|---|---|---|---|
| 리드 | `trn-bf-s1-s12-lead` | 학습자 | analyst | lead | — | 주 딜 리드 계정; `demo-s1-s12-project` 구성원 |
| 분석가 | `trn-bf-s1-s12-analyst` | 학습자 | analyst | member | — | 실사 체크리스트, 회의록, 근거; 프로젝트 구성원 |
| 조회자 | `trn-bf-s1-s12-viewer` | 학습자 | viewer | member | — | 읽기 전용 둘러보기; 프로젝트 구성원 |
| 법인 리뷰어 | `trn-bf-s1-s12-entity-reviewer` | 학습자 | analyst | member | `entity-ic-reviewer` | 리뷰어 역할 시연; 프로젝트 구성원 |
| 그룹 리뷰어 | `trn-bf-s1-s12-group-reviewer` | 학습자 | analyst | member | `group-ic-reviewer` | 리뷰어 역할 시연; 프로젝트 구성원 |
| 훈련 관리자 | `trn-bf-s1-s12-admin` | 관리자 | admin | — | — | 관리자 콘솔 실습 전용; 업무 화면 차단(ADR-0146) |
| 시드 작성자 픽스처 | `demo-seed` | 시스템 픽스처 | analyst | lead | — | 비활성·로그인 불가 픽스처; 시드 행위의 기존 시드 행위자; 자격 증명 없음 |
| 법인 리뷰어 픽스처 | `demo-entity-reviewer` | 시스템 픽스처 | analyst | member | `entity-ic-reviewer` | 비활성·로그인 불가 픽스처; 자격 증명 없음 |
| 그룹 리뷰어 픽스처 | `demo-group-reviewer` | 시스템 픽스처 | analyst | member | `group-ic-reviewer` | 비활성·로그인 불가 픽스처; 자격 증명 없음 |
| 관리자 픽스처 | `demo-admin` | 시스템 픽스처 | admin | — | — | 비활성·로그인 불가 픽스처; 자격 증명 없음 |

- 모든 학습자·관리자 계정은 `must_change_password = 1`과 함께 `active`로 생성됩니다. 임시 비밀번호는 CSPRNG로 생성되어 자격 증명 대화상자에서 `Cache-Control: no-store` 응답으로 한 번만 반환됩니다(전체 복사 / 클라이언트 측 CSV 다운로드). 대화상자를 닫으면 폐기됩니다.
- 멤버십은 `need_to_know_basis = 'training scenario bf-s1-s12/<run_seq>'`를 쓰며 프로젝트 역할은 리드가 `lead`, 다른 학습자 페르소나는 `member`입니다.
- 기존 시드 픽스처는 훈련 소유 시스템 픽스처로 기록됩니다. 설계의 `system-{scenario_id}-...` 픽스처 명명과 적용 관리자 감사 귀속 재작성은 예정이며, 현재 시드 행의 기록 행위자는 기존 픽스처입니다.
- 재적용·초기화는 학습자·관리자 6개 비밀번호를 모두 초기화하고(이전 관리자 비밀번호를 무효화하는 `trn-bf-s1-s12-admin` 포함) 비활성 계정을 다시 활성화합니다. 제거는 부여와 멤버십을 먼저 해지하고 계정을 비활성화하며 이력으로 남깁니다.

## 3. 시드 엔티티와 기대 상태

| 단계 | 화면·탭·경로 | 시드 엔티티와 고정 ID | 기대 상태·관문 | 실습과 기대 결과 | 위키 매뉴얼 페이지 | 캡처 참조(설계 목표) |
|---|---|---|---|---|---|---|
| S1 | `/deals/demo-s1-s12-opportunity/s1`, `/market`, `/process/S1`, 딜 탭 S1 | `demo-s1-s12-industry`(S1-S12 데모 산업), `demo-s1-s12-company`(대상 회사), 분석 `demo-s1-s12-analysis`, 버전 `demo-s1-s12-analysis-v1`의 전체 규모 산정 행렬(앵커, 세그먼트, 권역, CAGR, 체인 등급 B, 경쟁 구조, 한계) | S1 완료; 분석을 읽을 수 있고 신뢰도 등급 B와 하류 상한을 설명 가능; 규모 보정·S1 근거 검토 예외 행은 이 슬라이스에 시드되지 않음 | S1 탭과 `/market`을 엽니다. 시드 행렬, 한계, 체인 등급 B 신뢰도 상한을 읽습니다. 기대: 분석이 한계와 B 등급 출처 상한과 함께 렌더링되고 차단 요인 없음 | [S1 시장분석](../../../wiki/ko/20-공통-S1-시장분석.md) | `s1-01..04`, `s1-evidence-review`(목표) |
| S2 | `/deals/demo-s1-s12-opportunity/s2`, `/opportunities`, `/process/S2` | `demo-s1-s12-opportunity`(상태 `selected`, 시너지 점수 88, 매력도 82, 대상 유니버스·역량 격차 JSON, 대상 범위와 함께 `demo-s1-s12-analysis-v1` 연결), 기회에서 읽는 진입시장·기회 요인 화면 | S2 완료; 기회가 매력도와 함께 등록; 진입시장이 규모 산정 버전과 연결되고 대상 범위 기록 | `/opportunities`와 S2를 엽니다. 기회, 진입시장 연결, 요인·도출 화면을 추적합니다. 기대: 기회가 대상 범위와 규모 연결과 함께 보이고 차단 요인 없음 | [S2 기회 발굴](../../../wiki/ko/21-공통-S2-기회-발굴.md) | `s2-01..03`(목표) |
| S3 | `/deals/demo-s1-s12-opportunity/s3`, `/synergy`, `/our-company`, `/process/S3` | 기회의 시너지 분석 `demo-s1-s12-synergy`(점수 88, 확정 근거, 확정 시각·확정자), 기회의 역량 격차 행; 자사 참조 화면 | S3 완료; 시너지 점수가 비어 있지 않은 근거와 함께 확정; 역량 격차 등록부 존재; 기회 `selected` | S3, `/synergy`, `/our-company`를 엽니다. 시너지 점수, 연계·근거, 역량 격차를 읽습니다. 기대: 근거가 있는 확정 점수 88; 자사 맥락 접근 가능 | [S3 시너지·전략적 적합성](../../../wiki/ko/22-공통-S3-시너지-전략적-적합성.md) | `s3-01..03`(목표) |
| S4 | `/deals/demo-s1-s12-opportunity/s4`, `/route-decision`, `/process/S4`, 딜 탭 S4 | 진출방식 결정 `demo-s1-s12-route`(`m_and_a`, 의도 `capability_access`)와 점수 행 5개 `demo-s1-s12-route-score-<criterion>`; 딜 형태 판정 `demo-s1-s12-dealshape`(근거가 있는 실행 가능한 `majority_stake` / `capability_access` 형태 1개); 기회의 위원회 세션 3개 | S4 완료; `screening=go`, `pre_fs=go`; 딜 형태 중단 기준이 깨끗함; 위원회 세션 3개(진출방식 2개 — 하나는 두 회차 재개 회의, 대상 롱리스트·숏리스트 1개) 존재 | S4와 `/route-decision`을 엽니다. 진출방식 결정, 점수, 딜 형태 판정을 읽고 위원회 이력·회의록을 엽니다. 기대: 점수 기준 5개가 있는 `m_and_a` 진출, 실행 가능한 형태 1개, 회의록과 함께 위원회 세션 열림 | [S4 진출방식 결정](../../../wiki/ko/23-공통-S4-진출방식-결정.md) | `s4-01..03`, `s4-committee`(목표) |
| S6 | `/deals/demo-s1-s12-opportunity/s6`, 딜 탭 S6 | 브라운필드 대상 3개 `demo-s1-s12-target-1..3`(대상 1 `shortlisted` 순위 1; 대상 2·3 사유가 있는 `excluded`); 발견·스크리닝 근거 행 `demo-s1-s12-target-<n>-discovery`, `demo-s1-s12-target-1-screening`; 스크리닝 체크리스트 상태 | S6는 `pre_fs=go` 뒤 완료; 대상 유니버스 기준, 롱리스트 후보, 근거를 읽을 수 있음; S6 자체 관문 없음 | S6을 엽니다. 대상 유니버스, 후보 3개, 제외 사유·근거를 읽습니다. 기대: 숏리스트 후보 1개(`demo-s1-s12-target-1`)와 사유가 있는 제외 후보 2개 | [S6 브라운필드 대상 후보 발굴](../../../wiki/ko/50-브라운필드-S6-대상-후보-발굴.md) | `s6-01..03`(목표) |
| S7 | `/deals/demo-s1-s12-opportunity/s7`, `/brownfield/targets/demo-s1-s12-target-1`, `/companies`, `/companies/demo-s1-s12-company`, 딜 탭 S7 | 숏리스트 후보 `demo-s1-s12-target-1`, 스크리닝 근거·체크리스트 행, 대상 선정 실행 `demo-s1-s12-selection-run`, 대상 상세 근거; `md_company` `demo-s1-s12-company` | S7 완료; `target_screening=go`; 모든 롱리스트 후보에 순위 또는 제외 사유; 대상 상세 열림 | S7과 대상 상세를 엽니다. 스크리닝 결과를 읽고 생존 대상을 선택·엽니다. 기대: 대상 1이 선정된 숏리스트 대상, 대상 상세와 회사 프로필 읽기 가능, `target_screening=go` | [S7 브라운필드 대상 선정](../../../wiki/ko/51-브라운필드-S7-대상-선정.md) | `s7-01..03`, `bf-target`, `bf-company`(목표) |
| S8 | 프로젝트 개요 `/projects/demo-s1-s12-project`, 사업성 탭(`overview`, `goals`, `technical`, `financial`와 하위 탭, `targets`, `decision`), `/wacc`, `/financial-analysis`, `/charter`, `/milestones`, 프로젝트 S8 탭 | 사업성 모델 `demo-s1-s12-business-case`와 사례 행, 밸류에이션 시뮬레이션 실행 `demo-s1-s12-run`, 선정 실행 `demo-s1-s12-selection-run`, 채택 실행 `demo-s1-s12-adoption-run`, 확정 WACC 세션(`kind=user`, 대상 주체), 차터 초안(`charter_confirmed_at` 설정), 마일스톤(`demo-s1-s12-milestone-loi`, `-spa`, `-pmi-day1`) | S8 완료; `fs=go`; 채택 사례 읽기 가능; WACC 확정; 대상 선정 기록; 대상 비교·선택 탭 존재(브라운필드 전용) | 사업성 탭, `/wacc`, 차터, 마일스톤을 엽니다. 채택 사례와 WACC 확정 근거를 읽고 대상 비교 탭을 찾습니다. 기대: WACC 확정, 채택 사례 읽기 가능, `fs=go`, 브라운필드에서 대상 탭 표시 | [브라운필드 S8 사업성 분석](../../../wiki/ko/52-브라운필드-S8-사업성-분석.md), [공통 S8](../../../wiki/ko/30-공통-S8-사업성-분석.md) | `s8-bf-01`(목표) |
| S9 | `/projects/demo-s1-s12-project/dd`, `/proxy-chain`, 숨김 `/interviews`, `/comp-parity`, `/customer-coc`, `/risk-heatmap`, 프로젝트 S9 탭 | 실사 사용자 항목 `demo-s1-s12-dd-custom`과 상태 행 `demo-s1-s12-dd-*`(사유가 있는 미통과·해당 없음 행 포함), M&A 검증기 기록 6종, 실사 발견·인터뷰(`demo-s1-s12-dd-interview-*`), 보상 벤치마크 행 `demo-s1-s12-comp-1..2`, 고객 CoC 행 `demo-s1-s12-coc-*`, 경영진·보상 행, 위험 히트맵, 상업 실사 체크리스트 항목의 활성 waiver | S9 완료; `dd=go`; M&A 검증기 6종 모두 기록; 활성 waiver 표시; 미통과·NA 행 읽기 가능; 해소되지 않은 면제 불가 실패 없음 | 실사 작업 공간과 숨김 실사 도구 경로를 엽니다. 체크리스트 상태, 검증기 6종, waiver, 실사 발견을 읽습니다. 기대: 검증기 6종 나열, 활성 waiver 표시, 사유가 있는 미통과·NA 행, 숨김 경로 열림 | [브라운필드 S9 실사](../../../wiki/ko/53-브라운필드-S9-실사.md) | `s9-bf-01`, `bf-customer-coc`, `bf-comp-parity`, `bf-interviews`, `risk-heatmap`(목표) |
| S10 | `/projects/demo-s1-s12-project/deal-structure`, `/debt`, 더보기 `/incentives`, `/sites`, `/permits`, 프로젝트 S10 탭 | 거래 구조 가설 `demo-s1-s12-structure`(4축), `evidence_kind`/`evidence_ref`가 있는 자금조달 원천·용도, 부채 일정·재무약정 행, 해당되는 부지·인허가 행 | S10 완료(관문 없음); 4축 구조 기록; 모든 원천에 자금조달 근거 존재; DSCR·여유분 행 읽기 가능 | 거래 구조, 부채, `더보기` 경로를 엽니다. 4축 구조, 근거가 있는 원천·용도, 부채 일정을 읽습니다. 기대: 4축 읽기 가능, 모든 자금조달 원천에 근거 존재, 부채 패널 열림 | [브라운필드 S10 거래 구조](../../../wiki/ko/54-브라운필드-S10-거래-구조.md) | `s10-bf-01..02`(목표) |
| S11 | `/projects/demo-s1-s12-project/ic-review`, 보고서, 숨김 `/share`, `/agent-runs`, `/charter`, 프로젝트 S11 탭 | 스냅샷과 연서가 있는 법인 IC·그룹 IC 관문 결정(픽스처 법인·그룹 리뷰어), 법인 IC에서 생성되어 그룹 리뷰어가 해제한 선행 조건, 완료 표시된 PMI 착수 항목 `demo-s1-s12-pmi-kickoff`, 차터, 프로젝트를 읽는 에이전트 실행·보고서 화면 | S11 완료; `entity_ic=go`, `group_ic=go`; 연서 기록; 선행 조건 해제; IC 위원회 회의록은 이 슬라이스에 시드되지 않음(설계 목표) | 투자심의, 보고서, 공유·에이전트 실행·차터를 엽니다. 법인·그룹 IC 결정, 스냅샷, 연서, 해제된 조건을 읽습니다. 기대: 연서가 있는 두 IC 결정 GO와 해제된 선행 조건; 앞에 `fs=go`·`dd=go` 존재 | [브라운필드 S11 클로징](../../../wiki/ko/55-브라운필드-S11-클로징.md), [공통 S11](../../../wiki/ko/33-공통-S11-투자심의와-실행.md) | `s11-bf-01`, `reports`, `share`, `agent-runs`, `charter`(목표) |
| S12 | `/projects/demo-s1-s12-project/portfolio`, `/pmi`, 더보기 `/partnership`, `/process`, `/timeline`, `/backtest`, `/milestones`, `/portfolio-view`, 프로젝트 S12 탭 | PMI 시너지 인증 행 `demo-s1-s12-syn-cert-1..2`, PMI 인재 행 `demo-s1-s12-talent-1..3`, 마일스톤 등록부(`demo-s1-s12-milestone-loi`, `-spa`, `-pmi-day1`), 백테스트·타임라인 데이터, 전환 결정 `demo-s1-s12-transition`, 포트폴리오 항목 | S12 완료(관문 없음); PMI 탭 표시(M&A에 `pmiKickoffApplies` 참); 전환·스코어카드 기록; 마일스톤 채워짐 | 포트폴리오, `/pmi`, 타임라인, 백테스트, 마일스톤을 엽니다. PMI 시너지·인재, 전환, 백테스트·타임라인을 읽습니다. 기대: PMI 탭 존재, 전환 결정 기록, 마일스톤 3개 표시, 백테스트·타임라인 읽기 가능 | [브라운필드 S12 통합·PMI](../../../wiki/ko/56-브라운필드-S12-통합-PMI.md), [공통 S12](../../../wiki/ko/34-공통-S12-사후-관리.md) | `s12-bf-01`, `backtest`, `timeline`, `portfolio`(목표) |

## 4. 관문과 예외 경로 범위

### 4.1 기대 관문 상태

| 캐리어 | 관문 | 기대 상태 |
|---|---|---|
| 기회(`demo-s1-s12-opportunity`) | `screening` | `go` |
| 기회(`demo-s1-s12-opportunity`) | `pre_fs` | `go` |
| 기회(`demo-s1-s12-opportunity`) | `target_screening` | `go` |
| 프로젝트(`demo-s1-s12-project`) | `fs` | `go` |
| 프로젝트(`demo-s1-s12-project`) | `dd` | `go` |
| 프로젝트(`demo-s1-s12-project`) | `entity_ic` | `go` |
| 프로젝트(`demo-s1-s12-project`) | `group_ic` | `go` |

건너뛴 단계: S5. S6과 S7이 존재합니다. 프로젝트 현재 단계는 `null`이며 차단 요인이 없습니다.

### 4.2 시드된 예외·부정 경로 근거

| 근거 | 시드 상태 | 실습과 기대 결과 |
|---|---|---|
| 학습 기록과 함께 중단된 보조 기회 | `demo-s1-s12-killed-opportunity`가 `screening`의 KILL 결정과 비어 있지 않은 학습 기록을 가진 보조 기회로 존재 | 보조 기회·중단 기록을 엽니다. 근거와 학습 기록을 읽습니다. 기대: 학습 텍스트가 있는 KILL 결정 표시; 주 쇼케이스 체인은 깨끗하게 유지 |
| GO 전 HOLD | 주 기회 사다리에 `screening` GO 전 HOLD가 기록되고, 프로젝트 `dd` 관문에도 `dd` GO 전 HOLD(누락 산출물: 법무 실사 보고서)가 기록 | 해당 관문 이력을 엽니다. HOLD 근거·누락 산출물 목록과 이후 GO를 읽습니다. 기대: HOLD 뒤 GO 이력, 최신 유효 상태 `go` |
| 해제된 선행 조건 | `entity_ic` GO가 조건(`clear_by = group_ic`)을 만들고 그룹 리뷰어가 `group_ic` GO 전에 해제 | 조건·IC 검토를 엽니다. 조건 텍스트, 해제자, 해제 상태를 읽습니다. 기대: 조건이 미해제가 아니라 해제됨으로 표시 |
| 활성 waiver | 상업 실사 체크리스트 항목에 계약 경로로 waiver가 요청·승인되고 체크리스트 항목이 면제됨 | waiver·체크리스트 화면을 엽니다. 상태, 승인자, 만료를 읽습니다. 기대: 활성 waiver 표시 및 면제 항목 연결 |
| M&A 검증기 6종 | `dd` GO 전에 검증기 기록 6종(독과점, 고객 유지, 인센티브, 인력 통합·경영진 인센티브, 인증 승계 가능성, 지역 리드 노무)이 기록됨 | 실사 검증기를 엽니다. 6종 모두 기록되었는지 확인합니다. 기대: 6종 완전성 검사가 완료로 읽힘 |
| 미통과·해당 없음 실사 행 | 실사 작업 공간이 사유가 있는 미통과 행, 메모가 있는 해당 없음 행, 사용자 항목 `demo-s1-s12-dd-custom`을 시드 | 실사 체크리스트를 엽니다. 미통과·NA 행을 찾습니다. 기대: 사유·메모 읽기 가능하며 체크리스트 상태 보존 |
| 위원회 세션 | 기회에 완료된 턴 엔진 세션 3개: 진출방식 결정 2개(최신 하나는 두 회차로 재개), 대상 롱리스트·숏리스트 1개 | S4/S7에서 위원회 이력을 엽니다. 회의록 v2와 발언·전사 기록을 확인합니다. 기대: 완료 상태와 기록된 회의록이 있는 세션 3개 |
| fs의 이견 기록 | `fs` GO가 `briefRecommended = hold`와 DD로 진행하는 이유를 밝힌 명시적 이견 근거와 함께 기록됨 | `fs` 관문 기록·스냅샷을 엽니다. 이견 근거를 읽습니다. 기대: 브리프 권고와 다른 결정에 기록된 사유 존재 |

**이 슬라이스에 시드되지 않음(설계 목표):** 전체 예외 모듈 딜(오래된 관문, 대기 연서, 반려 waiver, 중단 기준 예외, RAG 데이터 신뢰도 상한, S1 근거 수집 검토 상태, 알 수 없는 데이터 신뢰도 등을 위한 별도 무시·조건부·반려·대기·보조 프로젝트), 미확정 회의록이 있는 IC 위원회 세션, 그린필드 위원회 세션. `bf-s1-s12`에 있는 것처럼 제시하지 않습니다.

## 5. 실습 정답

| 실습 ID | 과제 | 기대 정답 / 결과 |
|---|---|---|
| BF-01 | 쇼케이스 딜을 찾고 트랙 단계를 말한다 | 기회 `demo-s1-s12-opportunity`, 프로젝트 `demo-s1-s12-project`(`DEMO-S1-S12`); S1–S4와 S6–S12 완료, S5 건너뜀 |
| BF-02 | S1 신뢰도 등급과 상한 규칙을 말한다 | 체인·데이터 신뢰도 등급 B(통계 홉 없음, LLM 추정 출처 상한); 신뢰도가 하류 RAG 등급을 구조적으로 제한 |
| BF-03 | S3 시너지 근거를 읽는다 | 시너지 점수 88, 비어 있지 않은 근거와 함께 사람이 확정; 역량 격차 등록부 존재; 자사 맥락 접근 가능 |
| BF-04 | S4 결정과 위원회 이력을 설명한다 | 진출 `m_and_a`(의도 `capability_access`)와 기준 점수 행 5개; 딜 형태 판정은 실행 가능한 `majority_stake` 형태 1개; 위원회 세션 3개(진출방식 2개 — 하나는 두 회차 재개 회의, 대상 롱리스트·숏리스트 1개) |
| BF-05 | S6/S7 대상 후보를 설명한다 | 후보 3개 `demo-s1-s12-target-1..3`: 대상 1 숏리스트·순위 1, 대상 2–3 사유가 있는 제외; `target_screening=go`; 대상 상세 열림 |
| BF-06 | S8 사업성 분석과 WACC를 읽는다 | `fs=go`; 채택 사업성 사례 읽기 가능; WACC가 대상 주체로 `kind=user` 확정; 대상 비교·선택 탭 존재(브라운필드 전용) |
| BF-07 | S9 검증기와 waiver를 나열한다 | `dd=go`; M&A 검증기 6종 기록; 활성 waiver 표시; 사유가 있는 미통과·NA 실사 행; 숨김 실사 도구 경로 열림 |
| BF-08 | S10 구조와 자금조달 근거를 읽는다 | 관문 없음; 구조 `demo-s1-s12-structure`에 4축 존재; 모든 자금조달 원천에 `evidence_kind`/`evidence_ref` 존재; 부채·재무약정 패널 열림 |
| BF-09 | S11 IC 결정을 확인한다 | 연서가 있는 `entity_ic=go`, `group_ic=go`; 선행 조건 해제; PMI 착수 항목 `demo-s1-s12-pmi-kickoff` 완료; IC 위원회 회의록은 이 슬라이스에 시드되지 않음 |
| BF-10 | S12 PMI와 모니터링을 확인한다 | PMI 탭 표시; PMI 시너지 인증·인재 행 존재; 전환 결정 `demo-s1-s12-transition`; 마일스톤 LOI/SPA/PMI Day-1; 백테스트·타임라인 읽기 가능 |
| BF-11 | 예외 근거를 찾는다 | 학습 기록이 있는 중단 기회 `demo-s1-s12-killed-opportunity`; screening·dd의 HOLD 뒤 GO 이력; 활성 waiver; 해제된 선행 조건 |
| BF-12 | 출처와 관리자 분리를 설명한다 | 행은 원장 소유(`bf-showcase`)이고 gate-integrity KPI에서 제외; 제거 후 불변·해지 잔존 행이 남음; `trn-bf-s1-s12-admin`은 업무 경로를 열 수 없음(ADR-0146); "Seeded" 배지·API 플래그와 적용 관리자 감사 행위자 재작성은 예정 |

## 6. 매뉴얼·캡처·문서 링크

- **기존 위키 페이지(사용 안내서 목표, 현재 한국어 전용):** 단계 표가 S1–S4, S6–S12, 브라운필드·공통 페이지의 기존 한국어 위키 페이지로 연결하며 용어집·홈 진입점은 [`docs/wiki/ko/Home.md`](../../../wiki/ko/Home.md)입니다. 훈련 전용 위키 페이지, 토큰 링크, `/wiki/training/<locale>/...` 투영은 아직 구현되지 않았고 관리자 페이지는 `docs/training/`을 저장소 문서 텍스트로 안내합니다.
- **캡처 참조:** 단계 표의 캡처 ID(`s1-01..04`, `s4-01..03`, `s6-01..03`, `s7-01..03`, `s8-bf-01`, `s9-bf-01`, `s10-bf-01..02`, `s11-bf-01`, `s12-bf-01`, `bf-customer-coc`, `bf-comp-parity`, `bf-interviews`, `risk-heatmap`, `backtest`, `timeline`, `portfolio`와 관련 `common-*`·`reports`·`share`·`agent-runs`·`charter` 목표)는 설계의 매뉴얼 매핑에서 온 것입니다. 시나리오·로케일 매개변수 캡처 파이프라인(`capture-training.ts`)과 훈련 매니페스트 해석이 구현되었으며, 훈련 캡처 매니페스트는 `training/captures/`에 있고 기존 `docs/wiki/ko/capture-manifest.json`도 계속 지원됩니다.
- **관련 훈련 문서:** [setup.md](../setup.md), [guidelines.md](../guidelines.md), [그린필드 시나리오](greenfield.md), [훈련 문서 색인](../../README.md) / [로케일 색인](../README.md), [런북](../../../runbooks/training-environment.md), 설계, ADR-0238, [관리자 매뉴얼](../../../manuals/admin-manual.md), [훈련 인스턴스 매뉴얼](../../../manuals/training-instance-manual_ko.md).

## 7. 트랙별 한계

- 쇼케이스 `learners`는 1로 고정됩니다. 모든 연습 체크포인트는 `learners` 1~20, 번호 학습자별 계정, 학습자별 독립 딜 복사본(`{idPrefix}-l<nn>-...`)과 학습자별 멤버십으로 적용됩니다. 코호트는 제외되었습니다.
- 고정 ID: 엔티티 행은 실행 범위 `trn-bf-r<seq>-...` ID가 아니라 `demo-s1-s12-*`를 씁니다. 재적용·초기화는 이전 제거 실행의 잔존 원장 행을 복사하고 잔존 불변 행을 재사용합니다.
- 위원회 범위: 기회에 턴 엔진 세션 3개(S4/S7)가 시드됩니다. IC 위원회 세션과 그 회의록은 설계 목표이며 시드되지 않습니다.
- 예외 범위: 보조 중단 기회, GO 전 HOLD, waiver, 해제된 조건, 이견 기록, 미통과·NA 실사 행, 검증기 6종이 시드됩니다. 전체 예외 모듈 카탈로그는 아닙니다.
- 쇼케이스는 관례상 읽기 전용입니다. 소유 트리거는 적용 후 제거되므로 이후 학습자가 수정한 내용은 원장 소유가 아니며 제거로 삭제되지 않습니다. 세션 사이에 초기화하거나 데이터베이스를 복원합니다.
- 현지화는 예정입니다: `localized_content` 행 없음(`localized_rows: 0`), 한국어·영어 UI만, 한국어 전용 위키, 일본어 런타임·위키 예정; 훈련 문서는 ko/en/ja로 제공됩니다.
- "Seeded" API 플래그·UI 배지와 적용 관리자 감사 행위자 재작성은 예정입니다. 출처는 원장과 실행 이력으로 설명합니다.

## 8. 연습 체크포인트

브라운필드 연습 체크포인트 3개가 카탈로그에 구현되어 `/admin/training`에서 적용할 수 있으며, 각각 학습자별 딜 복사본(`{idPrefix}-l<nn>-...`)과 한정된 멤버십을 시드합니다.

### bf-practice-s4

체크포인트 S4: S1–S3가 완료로 시드되고 screening 관문이 열려 있으며 S4 결정이 없습니다. 학습자 개방 행위: 진출방식 결정과 딜 형태 판정 기록, screening·pre_fs 관문 기록. 상태: 학습자별 딜 복사본(`{idPrefix}-l<nn>-...`)과 함께 구현됨.

### bf-practice-s8

체크포인트 S8: S1–S4와 S6–S7 완료, `screening`/`pre_fs`/`target_screening` GO, S8 데이터 준비 완료·WACC 세션 미확정. 학습자 개방 행위: WACC 확정, 사례 채택, 대상 선택, `fs` 관문 기록. 상태: 학습자별 딜 복사본(`{idPrefix}-l<nn>-...`)과 함께 구현됨.

### bf-practice-s11

체크포인트 S11: S1–S10 완료, `dd`까지 관문 GO, IC 위원회 세션이 미확정 회의록으로 소집됨, S11 IC 결정 열림. 학습자 개방 행위: 회의록 확인(분석가, GO 연서자 아님), 법인 IC GO 기록(리드), 연서(법인 리뷰어), 조건 해제, 그룹 IC GO와 연서 기록, 클로징 확인. 상태: 학습자별 딜 복사본(`{idPrefix}-l<nn>-...`)과 함께 구현됨.
