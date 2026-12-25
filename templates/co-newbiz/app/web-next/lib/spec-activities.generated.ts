// Generated from process/flow.spec.yaml for Next/Turbopack static server bundling.
// Do not edit by hand; update process/flow.spec.yaml and regenerate this
// projection with: bun scripts/co-newbiz/generate-spec-activities.ts
// (--check mode exits 1 on drift; tests/unit/process-flow.test.ts asserts
// this projection mirrors the spec.)
import type { SpecStage } from "./spec-activities.ts";

export const SPEC_VERSION = "2.23.1";
export const SPEC_STAGES: SpecStage[] = [
  {
    "id": "S1",
    "name": "시장분석",
    "applicableTracks": [
      "greenfield",
      "brownfield"
    ],
    "outputs": [
      "시장 규모·성장 추정 (systematic-market-sizing 매트릭스 — 버전 관리)",
      "경쟁 구조 (시장 집중도·주요 플레이어 — competitive-intelligence 액티비티 산출)",
      "외부 미래 전망 대비 격차 분석 (입수 시 — 신규·강화 드라이버 요인 포함, S2 인사이트로 연동)",
      "가치사슬 구조",
      "사람 보정 이력 (앵커·가중치·믹스·CAGR·밴드 — 새 버전으로 덧붙이고 원본 버전은 바꾸지 않는다)",
      "연계 산업 전파 알림 (반영 필요 / 참고 — 사람의 재분석, 또는 사유를 남긴 무시로 정리된다)",
      "외부 데이터 출처 검색·확보 기록 (검색 질의·제공자 상태·후보 URL·인용 검증·원출처 계보 진단 — data-source-acquisition 액티비티 산출, data_source_required 실패 상세/검색 진단에 기록)"
    ],
    "requiredArtifacts": [
      "시장 규모·성장 추정",
      "경쟁 구조",
      "가치사슬 구조"
    ],
    "activities": [
      {
        "id": "market-research",
        "agent": "market-intelligence-agent",
        "skills": [
          "market-data-pipeline",
          "proxy-industry-chain",
          "systematic-market-sizing",
          "forward-industry-research"
        ],
        "procedure": [
          "greenfield-screening",
          "brownfield-screening"
        ]
      },
      {
        "id": "competitive-intelligence",
        "agent": "market-intelligence-agent",
        "skills": [
          "competitive-intelligence"
        ],
        "procedure": [
          "greenfield-screening",
          "brownfield-screening"
        ]
      },
      {
        "id": "value-chain-analysis",
        "agent": "market-intelligence-agent",
        "skills": [
          "value-chain-linkage-analysis",
          "value-chain-stage-financials"
        ],
        "procedure": [
          "greenfield-screening",
          "brownfield-screening"
        ]
      },
      {
        "id": "data-source-acquisition",
        "agent": "market-intelligence-agent",
        "skills": [
          "market-data-pipeline",
          "research-analysis",
          "systematic-market-sizing"
        ],
        "procedure": [
          "greenfield-screening",
          "brownfield-screening"
        ]
      }
    ]
  },
  {
    "id": "S2",
    "name": "기회 발굴",
    "applicableTracks": [
      "greenfield",
      "brownfield"
    ],
    "outputs": [
      "기회 퍼널(매력도 포함)",
      "진입시장 산정 (기회별 — S1 링크·대상 범위·배율 도출 사슬, ADR-0180)"
    ],
    "requiredArtifacts": [
      "기회 등록(가치사슬 노드·매력도)",
      "진입시장 산정 (S1 링크·대상 범위·도출 사슬)"
    ],
    "activities": [
      {
        "id": "opportunity-discovery",
        "agent": "market-intelligence-agent",
        "skills": [
          "insight-synthesis"
        ],
        "procedure": [
          "opportunity-discovery",
          "greenfield-screening",
          "brownfield-screening"
        ]
      },
      {
        "id": "business-model-sketch",
        "agent": "greenfield-agent",
        "skills": [
          "scenario-planning"
        ],
        "procedure": [
          "opportunity-discovery"
        ]
      },
      {
        "id": "entry-market-sizing",
        "agent": "market-intelligence-agent",
        "skills": [
          "systematic-market-sizing"
        ],
        "procedure": [
          "opportunity-discovery",
          "greenfield-screening",
          "brownfield-screening"
        ]
      }
    ]
  },
  {
    "id": "S3",
    "name": "시너지·전략적 적합성",
    "applicableTracks": [
      "greenfield",
      "brownfield"
    ],
    "outputs": [
      "시너지 점수",
      "전략적 적합성 평가",
      "필요 역량 목록 (시장 요구사항 — S2 스케치 requiredCapabilities·S1 요인에서 도출)",
      "역량 갭 분석 (그룹/계열사 보유 역량 대비; 내부(자사 단독) 역량 평가는 후속 보강)"
    ],
    "requiredArtifacts": [
      "시너지 평가",
      "시너지 점수 확정·근거 (전략적 적합성 판단)"
    ],
    "activities": [
      {
        "id": "strategic-fit-screening",
        "agent": "process-governance-manager",
        "skills": [
          "strategic-fit-screening",
          "portfolio-fit-assessment",
          "brownfield-feasibility",
          "antitrust-screening",
          "site-infrastructure-assessment",
          "regional-incentive-sourcing"
        ],
        "procedure": [
          "greenfield-screening",
          "brownfield-screening"
        ]
      },
      {
        "id": "synergy-analysis",
        "agent": "market-intelligence-agent",
        "skills": [
          "value-chain-linkage-analysis",
          "investment-feasibility-modeling",
          "historical-financial-analysis"
        ],
        "procedure": [
          "greenfield-screening",
          "brownfield-screening"
        ]
      },
      {
        "id": "synergy-red-team",
        "agent": "risk-officer",
        "skills": [
          "assumption-audit"
        ],
        "procedure": [
          "greenfield-screening",
          "brownfield-screening"
        ]
      },
      {
        "id": "capability-register-greenfield",
        "agent": "greenfield-agent",
        "skills": [
          "greenfield-feasibility"
        ],
        "procedure": [
          "greenfield-screening"
        ]
      },
      {
        "id": "capability-register-brownfield",
        "agent": "brownfield-agent",
        "skills": [
          "brownfield-feasibility"
        ],
        "procedure": [
          "brownfield-screening"
        ]
      },
      {
        "id": "our-company-profile",
        "agent": "financial-analyst",
        "skills": [
          "historical-financial-analysis",
          "company-intelligence",
          "competitive-intelligence"
        ],
        "procedure": [
          "company-profile-analysis"
        ]
      }
    ]
  },
  {
    "id": "S4",
    "name": "진출방식 결정",
    "applicableTracks": [
      "greenfield",
      "brownfield"
    ],
    "outputs": [
      "라우트 결정 기록"
    ],
    "requiredArtifacts": [
      "트랙 결정(GF/BF)·근거",
      "Brownfield 선택 시 Route 유형(M&A/JV/전략적 투자/소수점 지분/파트너십/R&BD/CVC)",
      "5criteria 채점 결과(통제 필요도·역량 결정성·시장 불확실성·통합 역량·역량확보 속도 각 20%)",
      "검토한 대안",
      "법무·규제 스크리닝 판정 (chk-legal-regulatory lr-01~lr-07 — regulatory-screening 활동)"
    ],
    "activities": [
      {
        "id": "route-strategy",
        "agent": "pm",
        "skills": [
          "deal-execution-playbook",
          "jv-structuring",
          "partner-sourcing-strategy",
          "brownfield-feasibility",
          "greenfield-feasibility",
          "site-infrastructure-assessment",
          "regional-incentive-sourcing",
          "partner-due-diligence",
          "partnership-health-scorecard",
          "investment-vehicle-structuring"
        ],
        "procedure": [
          "greenfield-pre-fs",
          "brownfield-pre-fs",
          "deal-shape-chain"
        ]
      },
      {
        "id": "route-advisory",
        "agent": "pm",
        "skills": [],
        "procedure": [
          "greenfield-pre-fs",
          "brownfield-pre-fs",
          "deal-shape-chain"
        ]
      },
      {
        "id": "wacc-hurdle-confirmation",
        "agent": "valuation-agent",
        "skills": [
          "wacc-input-session"
        ],
        "procedure": [
          "greenfield-pre-fs",
          "brownfield-pre-fs"
        ]
      },
      {
        "id": "certification-screen",
        "agent": "certification-agent",
        "skills": [
          "certification-roadmap",
          "certification-transferability"
        ],
        "procedure": [
          "greenfield-pre-fs",
          "brownfield-pre-fs"
        ]
      },
      {
        "id": "regulatory-screening",
        "agent": "legal-counsel",
        "skills": [
          "regulatory-screening",
          "permit-pathway-mapping",
          "k-law"
        ],
        "procedure": [
          "greenfield-screening",
          "brownfield-screening"
        ]
      }
    ]
  },
  {
    "id": "S5",
    "name": "자체 진출",
    "applicableTracks": [
      "greenfield"
    ],
    "outputs": [
      "역량 격차 평가",
      "진출전략(Build/Partner/Hire/Invest)",
      "Business Case 라인(비용·수익 구조)"
    ],
    "requiredArtifacts": [
      "역량 격차 평가",
      "진출전략(Build/Partner/Hire/Invest 결정·근거)",
      "그린필드 실현가능성 체크리스트 판정 (chk-greenfield-feasibility gf-01~gf-12)",
      "부지 선정 체크리스트 판정 (chk-site-selection ss-01~ss-09)"
    ],
    "activities": [
      {
        "id": "capability-assessment",
        "agent": "greenfield-agent",
        "skills": [
          "greenfield-feasibility",
          "org-readiness-assessment"
        ],
        "procedure": [
          "greenfield-capability-assessment"
        ]
      },
      {
        "id": "entry-strategy",
        "agent": "greenfield-agent",
        "skills": [
          "scenario-planning",
          "talent-pipeline-planning"
        ],
        "procedure": [
          "greenfield-capability-assessment"
        ]
      },
      {
        "id": "business-case-lines",
        "agent": "financial-analyst",
        "skills": [
          "investment-feasibility-modeling"
        ],
        "procedure": [
          "greenfield-capability-assessment"
        ]
      }
    ]
  },
  {
    "id": "S6",
    "name": "대상 후보 발굴",
    "applicableTracks": [
      "brownfield"
    ],
    "outputs": [
      "Target Universe 정의(선정 기준·커버리지)",
      "Target Company Long List(필수 속성·출처 포함)"
    ],
    "requiredArtifacts": [
      "Target Universe 정의",
      "Target Company Long List"
    ],
    "activities": [
      {
        "id": "target-universe-definition",
        "agent": "brownfield-agent",
        "skills": [
          "brownfield-feasibility",
          "competitive-intelligence"
        ],
        "procedure": [
          "brownfield-target-identification"
        ]
      },
      {
        "id": "target-longlist",
        "agent": "market-intelligence-agent",
        "skills": [
          "company-intelligence",
          "brownfield-feasibility"
        ],
        "procedure": [
          "brownfield-target-identification"
        ]
      }
    ]
  },
  {
    "id": "S7",
    "name": "대상 선정",
    "applicableTracks": [
      "brownfield"
    ],
    "outputs": [
      "Target Company Short List",
      "Target Ranking/Score",
      "Screening Evidence",
      "Exclusion Reasons",
      "Deal Shape Evaluation (overall viability; viable shapes with intent and rationale)"
    ],
    "requiredArtifacts": [
      "Target Company Short List",
      "Target Ranking/Score",
      "Exclusion Reasons",
      "Deal Shape Evaluation (overall viability; viable shapes with intent and rationale)"
    ],
    "activities": [
      {
        "id": "target-screening",
        "agent": "brownfield-agent",
        "skills": [
          "brownfield-feasibility",
          "strategic-fit-screening",
          "peer-benchmarking"
        ],
        "procedure": [
          "brownfield-target-screening"
        ]
      },
      {
        "id": "ownership-regulatory-screening",
        "agent": "antitrust-agent",
        "skills": [
          "antitrust-screening",
          "regulatory-screening"
        ],
        "procedure": [
          "brownfield-target-screening"
        ]
      },
      {
        "id": "target-ranking",
        "agent": "brownfield-agent",
        "skills": [
          "strategic-fit-screening",
          "brownfield-feasibility",
          "peer-benchmarking"
        ],
        "procedure": [
          "brownfield-target-screening"
        ]
      },
      {
        "id": "deal-shape-evaluation",
        "agent": "brownfield-agent",
        "skills": [
          "deal-execution-playbook"
        ],
        "procedure": [
          "brownfield-target-screening"
        ]
      }
    ]
  },
  {
    "id": "S8",
    "name": "사업성 분석",
    "applicableTracks": [
      "greenfield",
      "brownfield"
    ],
    "outputs": [
      "Business Case / 밸류에이션 (brownfield — 대상별)",
      "시뮬레이션 NPV 분포",
      "BEP 시점·물량 (밸류에이션)",
      "시뮬레이션 입력 스냅샷 (job-spec 기록)",
      "Target 비교 분석·권고 (brownfield)",
      "대상 선정 기록 (brownfield — 사람 결정)",
      "채택 Business Case (사람의 채택 기록 s8_case_adopt — S10·S11 투자심의 자료의 정량 축)"
    ],
    "requiredArtifacts": [
      "Business Case(비용·수익 라인 또는 밸류에이션 — brownfield는 대상별)",
      "시뮬레이션 NPV 분위수",
      "BEP 시점과 시뮬레이션 입력 스냅샷",
      "Target 비교 분석 (brownfield)",
      "대상 선정 기록 (brownfield)"
    ],
    "activities": [
      {
        "id": "business-case-modeling",
        "agent": "financial-analyst",
        "skills": [
          "growth-projection-modeling",
          "investment-feasibility-modeling",
          "comparable-case-research",
          "target-costing-analysis",
          "financial-statement-analysis",
          "antitrust-screening",
          "peer-benchmarking",
          "quality-of-earnings",
          "scenario-planning",
          "value-chain-stage-financials",
          "historical-financial-analysis",
          "site-infrastructure-assessment"
        ],
        "procedure": [
          "greenfield-fs",
          "brownfield-fs"
        ]
      },
      {
        "id": "valuation",
        "agent": "valuation-agent",
        "skills": [
          "dd-to-valuation-bridge",
          "monte-carlo-simulation",
          "investment-vehicle-structuring"
        ],
        "procedure": [
          "greenfield-fs",
          "brownfield-fs"
        ]
      },
      {
        "id": "quant-methods",
        "agent": "quant-methodologist",
        "skills": [
          "wacc-input-session",
          "monte-carlo-simulation",
          "proxy-industry-chain",
          "unit-conversion-calibration",
          "value-chain-driver-identification"
        ],
        "procedure": [
          "greenfield-fs",
          "brownfield-fs"
        ]
      },
      {
        "id": "target-comparison",
        "agent": "financial-analyst",
        "skills": [
          "investment-feasibility-modeling"
        ],
        "procedure": [
          "brownfield-fs-comparative"
        ]
      },
      {
        "id": "target-selection",
        "agent": "pm",
        "skills": [],
        "procedure": [
          "brownfield-fs-comparative"
        ]
      }
    ]
  },
  {
    "id": "S9",
    "name": "실사·검증",
    "applicableTracks": [
      "greenfield",
      "brownfield"
    ],
    "outputs": [
      "DD 체크리스트 판정",
      "조사내역(dd_finding)",
      "대상별 DD 비교(선택)",
      "필요 역량 검증 판정 (brownfield, 역량별 해소/부분 해소/미해소 — S8 기술 렌즈 T1의 근거)",
      "기술 렌즈 T2~T5 롤업 근거 (기술·인사·법무 체크리스트 판정 — design 2026-10-20-technical-items-s9)"
    ],
    "requiredArtifacts": [
      "DD 체크리스트 판정(필수 항목 해소)"
    ],
    "activities": [
      {
        "id": "commercial-dd",
        "agent": "commercial-dd-agent",
        "skills": [
          "commercial-due-diligence"
        ],
        "procedure": [
          "greenfield-dd",
          "brownfield-dd"
        ]
      },
      {
        "id": "technical-dd",
        "agent": "technical-dd-agent",
        "skills": [
          "technical-due-diligence",
          "site-infrastructure-assessment",
          "site-visit-protocol",
          "community-partnership-planning"
        ],
        "procedure": [
          "greenfield-dd",
          "brownfield-dd"
        ]
      },
      {
        "id": "legal-dd",
        "agent": "legal-counsel",
        "skills": [
          "legal-due-diligence",
          "regulatory-screening"
        ],
        "procedure": [
          "greenfield-dd",
          "brownfield-dd"
        ]
      },
      {
        "id": "financial-dd",
        "agent": "financial-analyst",
        "skills": [
          "quality-of-earnings",
          "historical-financial-analysis",
          "dd-to-valuation-bridge"
        ],
        "procedure": [
          "greenfield-dd",
          "brownfield-dd"
        ]
      },
      {
        "id": "hr-dd",
        "agent": "hr-integration-agent",
        "skills": [
          "org-readiness-assessment",
          "talent-pipeline-planning",
          "management-incentive-review",
          "compensation-harmonization-analysis"
        ],
        "procedure": [
          "greenfield-dd",
          "brownfield-dd"
        ]
      },
      {
        "id": "market-dd",
        "agent": "market-intelligence-agent",
        "skills": [
          "competitive-intelligence"
        ],
        "procedure": [
          "greenfield-dd",
          "brownfield-dd"
        ]
      },
      {
        "id": "financing-dd",
        "agent": "financing-agent",
        "skills": [
          "financing-plan-review"
        ],
        "procedure": [
          "greenfield-dd",
          "brownfield-dd"
        ]
      },
      {
        "id": "dd-waiver-review",
        "agent": "compliance-officer",
        "skills": [
          "waiver-management",
          "compliance-monitoring"
        ],
        "procedure": [
          "greenfield-dd",
          "brownfield-dd"
        ]
      },
      {
        "id": "capability-dd",
        "agent": "brownfield-agent",
        "skills": [
          "brownfield-feasibility"
        ],
        "procedure": [
          "brownfield-dd"
        ]
      },
      {
        "id": "antitrust-dd",
        "agent": "antitrust-agent",
        "skills": [
          "antitrust-screening"
        ],
        "procedure": [
          "brownfield-dd"
        ]
      },
      {
        "id": "region-labor-review",
        "agent": "region-lead",
        "skills": [
          "regulatory-screening"
        ],
        "procedure": [
          "greenfield-dd",
          "brownfield-dd"
        ]
      },
      {
        "id": "customer-retention-dd",
        "agent": "customer-retention-agent",
        "skills": [
          "customer-attrition-risk"
        ],
        "procedure": [
          "brownfield-dd"
        ]
      },
      {
        "id": "incentive-dd",
        "agent": "incentive-agent",
        "skills": [
          "incentive-clawback-assessment"
        ],
        "procedure": [
          "brownfield-dd"
        ]
      },
      {
        "id": "contingent-liability-dd",
        "agent": "valuation-agent",
        "skills": [
          "debt-and-contingent-liability-simulation"
        ],
        "procedure": [
          "brownfield-dd"
        ]
      },
      {
        "id": "certification-transferability-dd",
        "agent": "legal-counsel",
        "skills": [
          "certification-transferability"
        ],
        "procedure": [
          "brownfield-dd"
        ]
      },
      {
        "id": "ip-fto-dd",
        "agent": "ip-agent",
        "skills": [
          "ip-fto-review"
        ],
        "procedure": [
          "greenfield-dd",
          "brownfield-dd"
        ]
      }
    ]
  },
  {
    "id": "S10",
    "name": "투자구조 설계",
    "applicableTracks": [
      "greenfield",
      "brownfield"
    ],
    "outputs": [
      "투자구조 가설(4축 검토 완료 — deal_structure_review 아티팩트 참조; 그린필드는 설립 구조 결정(신규 법인 설립 또는 신규 사업부 추진) 포함)",
      "자금조달 계획(sources & uses 균형·자금 확정성 증빙)"
    ],
    "requiredArtifacts": [
      "투자구조 가설(4축 검토 완료)",
      "자금조달 계획(sources & uses 균형)"
    ],
    "activities": [
      {
        "id": "deal-structure-hypothesis",
        "agent": "brownfield-agent",
        "skills": [
          "investment-vehicle-structuring"
        ],
        "procedure": [
          "deal-structuring"
        ]
      },
      {
        "id": "financing-plan",
        "agent": "valuation-agent",
        "skills": [
          "financing-plan-review",
          "investment-feasibility-modeling",
          "regional-incentive-sourcing"
        ],
        "procedure": [
          "deal-structuring"
        ]
      }
    ]
  },
  {
    "id": "S11",
    "name": "투자심사·실행",
    "applicableTracks": [
      "greenfield",
      "brownfield"
    ],
    "outputs": [
      "IC 결정",
      "투자 구조 확정(투자 주체·자금 조달 mix·지급 일정)",
      "설립 완료 법인(신설 법인 — 사내벤처·자회사, origin∈{internal,joint})",
      "실행 진입(PMI / 벤처 모니터링 / R&BD 실행)",
      "실행 기준선(greenfield — capex_tranche 연결·인허가/인증 마일스톤·채용·램프업 KPI·인센티브 의무, 사람 확인)"
    ],
    "requiredArtifacts": [
      "투자심의 자료",
      "추진계획(차터) 기준선 — 목적·트랙 근거·진출 범위·KPI 선커밋",
      "사람 최종 승인(reviewer 기록)",
      "설립 실행 기록(신규 법인 설립 — 설립준비·등기·인허가 분류·인력이전·완료확인 — chk-entity-formation 증적, origin∈{internal,joint} / 신규 사업부 추진 — 신설 결의·사업자등록 정리·인허가 명의 확인·인력 배치·완료 확인 — chk-business-unit-formation 증적, origin=internal)"
    ],
    "activities": [
      {
        "id": "ic-preparation",
        "agent": "pm",
        "skills": [
          "executive-presentation",
          "sample-driven-report-writing",
          "dd-to-valuation-bridge",
          "financing-plan-review",
          "insight-synthesis"
        ],
        "procedure": [
          "entity-ic-review",
          "group-investment-review"
        ]
      },
      {
        "id": "charter-baseline",
        "agent": "pm",
        "skills": [],
        "procedure": [
          "entity-ic-review"
        ]
      },
      {
        "id": "investment-structuring",
        "agent": "brownfield-agent",
        "skills": [],
        "procedure": [
          "entity-ic-review"
        ]
      },
      {
        "id": "risk-review",
        "agent": "risk-officer",
        "skills": [
          "legal-risk-register",
          "rag-scoring-framework"
        ],
        "procedure": [
          "entity-ic-review"
        ]
      },
      {
        "id": "group-review",
        "agent": "group-review-agent",
        "skills": [
          "group-level-review",
          "intra-group-transaction-compliance",
          "portfolio-fit-assessment",
          "two-tier-approval-chain"
        ],
        "procedure": [
          "group-investment-review"
        ]
      },
      {
        "id": "entity-establishment-execution",
        "agent": "process-governance-manager",
        "skills": [
          "legal-due-diligence",
          "k-law",
          "certification-transferability",
          "org-readiness-assessment",
          "stage-gate-governance",
          "permit-pathway-mapping"
        ],
        "procedure": [
          "entity-establishment-execution",
          "business-unit-establishment-execution"
        ]
      },
      {
        "id": "pmi-kickoff",
        "agent": "pmi-agent",
        "skills": [
          "pmi-planning",
          "compensation-harmonization-analysis"
        ],
        "procedure": [
          "pmi-integration-execution"
        ]
      },
      {
        "id": "greenfield-execution-baseline",
        "agent": "greenfield-agent",
        "skills": [
          "greenfield-feasibility",
          "talent-pipeline-planning",
          "certification-roadmap",
          "financing-plan-review",
          "incentive-clawback-assessment"
        ],
        "procedure": [
          "greenfield-execution-baseline"
        ]
      }
    ]
  },
  {
    "id": "S12",
    "name": "사후 관리",
    "applicableTracks": [
      "greenfield",
      "brownfield"
    ],
    "outputs": [
      "포트폴리오 스코어카드",
      "사업 성과 리포트",
      "실행 기준선 대비 차이(greenfield)",
      "포트폴리오 전환 결정(어휘 5종: next_tranche_released / held_evidence_incomplete / graduate_to_core / reduce_or_divest / kill_with_learning_captured)"
    ],
    "requiredArtifacts": [
      "벤처 스코어카드 (greenfield — brownfield은 integration/partnership 모니터링, 권장·비차단)",
      "사람 전환 결정 기록(어휘 5종, decided_by=venture-portfolio-ic, rationale 필수 — venture_transition_decision 원장)",
      "전환별 결정 부속 기록: 차기 트랜치 조건(next_tranche_released/held_evidence_incomplete), 핵심사업 인계 기록(graduate_to_core), 매각/청산 계획(reduce_or_divest), 학습 포착 기록(kill_with_learning_captured — group-review-agent 기록, risk-officer가 S1/S2 기본률에 환류)",
      "실행 기준선 대비 차이(greenfield)"
    ],
    "activities": [
      {
        "id": "portfolio-monitoring",
        "agent": "group-review-agent",
        "skills": [
          "portfolio-fit-assessment"
        ],
        "procedure": [
          "portfolio-venture-monitoring"
        ]
      },
      {
        "id": "integration-monitoring",
        "agent": "pmi-agent",
        "skills": [
          "pmi-planning"
        ],
        "procedure": [
          "pmi-integration-execution"
        ]
      },
      {
        "id": "partnership-monitoring",
        "agent": "partnership-agent",
        "skills": [
          "partnership-health-scorecard",
          "jv-structuring",
          "portfolio-fit-assessment"
        ],
        "procedure": [
          "jv-lifecycle-governance"
        ]
      }
    ]
  }
];
